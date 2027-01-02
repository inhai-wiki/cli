#!/usr/bin/env node
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { parseArgs } from 'node:util'
import { items as builtins, tools, version, homepage } from '../src/catalog.js'
import { checkCliUpdate, offerCliUpdate } from '../src/cli-update.js'
import { agents, changeSkill, readSkill } from '../src/skills.js'
import { catalog, findExtension, validName } from '../src/registry.js'
import { showExtension, changeExtension, installedExtension, updateExtensions } from '../src/extensions.js'

const preview = item => item.files ? showExtension(item) : readSkill(item.id)
const argv = process.argv.slice(2)
const color = stdout.isTTY && !('NO_COLOR' in process.env) && process.env.TERM !== 'dumb'
const accent = text => color ? `\x1b[1;36m${text}\x1b[0m` : text
const heading = `${accent('✦  inhai')}   v${version}   ·   ${homepage}`
const intro = '你好，我是银海。这里有我的写作、产品设计和动画提示词工具。'
const usage = `${heading}
${intro}

  inhai list                     查看内置 Skill 和在线扩展
  inhai search 动画               搜索名称、说明和示例
  inhai show writing             阅读完整内容
  inhai add animation --dry-run  预览动画提示词扩展
  inhai add writing              安装到当前项目的 Codex
  inhai add context --agent claude
                                 安装到当前项目的 Claude Code
  inhai update [名称]             检查项目中已安装扩展的更新
  inhai update animation --apply 更新指定扩展，保留本地改动
  inhai remove writing           移除内容未改动的文件
  inhai tools                    查看第三方工具的官方安装说明

  --agent codex|claude           指定操作目标，默认 codex
  --dry-run                      预览变更，不写文件
  --offline                      用随包快照列出、搜索或预览安装计划
  --json                         以 JSON 输出，适合 Agent
  -h, --help                     显示帮助
  -v, --version                  显示版本

CLI 在线时自动检查版本。设置 INHAI_NO_UPDATE_CHECK=1 可跳过。`

const labels = {
  added: '已安装', removed: '已移除', updated: '已更新', unchanged: '无须更改',
  'would-add': '将安装', 'would-remove': '将移除', 'would-update': '可更新'
}

function formatChange(result) {
  const paths = result.files?.length ? result.files.join('\n  ') : result.path
  const line = `${accent(labels[result.status])}  ${paths}`
  if (result.action !== 'add' || result.dryRun) return line
  return `${line}\n\n在当前项目中试试\n  ${result.example}`
}

function formatTools() {
  return ['工具箱 · 按需打开官方文档，以下命令不会自动执行。', ...tools.map(
    t => [accent(t.title) + ' · ' + t.description, '  ' + t.url,
      t.install && '  ' + t.install].filter(Boolean).join('\n')
  )].join('\n\n')
}

function label(item) {
  if (!item.files) return item.id
  const names = item.alias === item.id ? item.id : `${item.alias} · ${item.id}`
  return `${names}（GitHub 扩展）`
}

function formatList(items) {
  if (!items.length) return '没有匹配的 Skill。'
  return [heading, ...items.map(item => `  ${accent(label(item).padEnd(10))} ${item.title} · ${item.description}`),
    '\n查看  inhai show <名称>    预览安装  inhai add <名称> --dry-run'].join('\n')
}

async function menu(items, offline) {
  const rl = createInterface({ input: stdin, output: stdout })
  rl.on('SIGINT', () => rl.close())
  try {
    console.log(`\n${heading}\n${intro}\n`)
    items.forEach((item, i) => console.log(`  ${accent(i + 1)}  ${item.title}    ${label(item)}`))
    console.log(`  ${accent('t')}  常用工具与安装说明\n  ${accent('?')}  命令帮助\n`)
    const choice = (await rl.question('输入序号查看，直接回车退出 › ')).trim()
    if (!choice || choice === 'q') return
    if (choice === 't') return console.log(formatTools())
    if (choice === '?') return console.log(usage)
    const item = items.find((entry, index) => choice === String(index + 1) || choice === entry.id || choice === entry.alias)
    if (!item) throw new Error('未识别的选项。运行 inhai list 查看内置 Skill 和可选扩展。')
    if (offline && item.files) throw new Error('离线模式不下载扩展文件。')
    console.log('\n' + (await preview(item)))
    console.log('项目目录  ' + process.cwd())
    const target = (await rl.question('安装到  [1] Codex  [2] Claude Code  [回车] 仅查看 › ')).trim()
    if (!target || target === 'q') return
    const agent = target === '1' ? 'codex' : target === '2' ? 'claude' : null
    if (!agent) throw new Error('请选择 1 或 2。文件保持不变。')
    const result = item.files ? await changeExtension('add', item, {agent}) : changeSkill('add', item.id, {agent})
    console.log(formatChange(result))
  } finally {
    rl.close()
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true,
    options: {
      agent: { type: 'string' },
      'dry-run': { type: 'boolean' },
      apply: { type: 'boolean' },
      offline: { type: 'boolean' },
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' }
    }
  })
  const [command = 'list', id] = positionals
  const change = command === 'add' || command === 'remove'
  const update = command === 'update'
  const agent = values.agent ?? 'codex'
  const dryRun = !!values['dry-run']
  const offline = values.offline || process.env.INHAI_OFFLINE === '1'
  // Start ordinary catalog reads alongside the version query to avoid two round trips.
  let discovery
  const load = () => discovery ??= catalog({ offline, requireLive:update })
  if (!values.version && !values.help && (command === 'list' || (command === 'search' && id?.trim()))) {
    load().catch(() => {}) // discover() will surface failures if we continue with this version.
  }
  const cliUpdate = offline || process.env.INHAI_NO_UPDATE_CHECK === '1'
    ? undefined : await checkCliUpdate(version)
  if (cliUpdate && !values.json) {
    const exitCode = await offerCliUpdate(cliUpdate, argv, dryRun)
    if (exitCode !== undefined) {
      process.exitCode = exitCode
      return
    }
  }

  let registry
  function output(object, text) {
    console.log(values.json ? JSON.stringify({ version, cliUpdate, registry, ...object }, null, 2) : text)
  }
  async function discover() {
    const result = await load()
    registry = result.registry
    if (!values.json && registry === 'offline') console.error('使用随包扩展快照，可能缺少最新内容。')
    return result.items
  }
  if (values.version) return output({}, version)
  if (values.help) return output({ usage }, usage)
  if (values.apply && !update) throw new Error('--apply 只适用于 update。')
  if (!change && !update && (dryRun || values.agent !== undefined)) throw new Error('--agent 和 --dry-run 仅适用于 add、remove 和 update。')
  if (!agents.has(agent)) throw new Error('请选择 --agent codex 或 --agent claude。')
  if (positionals.length > (change || update || command === 'show' || command === 'search' ? 2 : 1)) {
    throw new Error('参数过多。运行 inhai --help 查看示例。')
  }
  if (command === 'help') return output({ usage }, usage)
  if (command === 'tools') return output({ tools }, formatTools())
  if (command === 'list' || command === 'search') {
    if (command === 'search' && !id?.trim()) throw new Error('请指定搜索词，例如 inhai search 动画。')
    const items = [...builtins, ...await discover()]
    if (!argv.length && stdin.isTTY && stdout.isTTY) return menu(items, offline)
    const terms = id?.trim().toLowerCase().split(/\s+/) ?? []
    const hits = items.filter(item => {
      const text = [item.id, item.alias, item.name, item.title, item.description, item.example].join(' ').toLowerCase()
      return terms.every(term => text.includes(term))
    })
    return output({items:hits}, formatList(hits))
  }
  if (!change && !update && command !== 'show') throw new Error('未知命令。运行 inhai --help 查看用法。')
  if (!(update && id === undefined) && !validName(id)) throw new Error('请提供有效 Skill 名称。')
  const builtin = builtins.find(item => item.id === id || item.name === id)
  if (update) {
    if (builtin) throw new Error('内置 Skill 随 CLI 版本发布，请先核对 CLI 版本。')
    const options = {agent, dryRun:dryRun || !values.apply}
    const results = await updateExtensions(await discover(), id, options)
    return output({action:command, ...options, items:results},
      results.map(formatChange).join('\n') || '没有可检查的已安装扩展。')
  }
  // Built-in commands and removals always work locally. Installed aliases come from the receipt.
  const local = command === 'remove' && !builtin
    ? installedExtension(id, agent) ?? findExtension(id) : undefined
  const item = builtin ?? local ?? (command !== 'remove' ? findExtension(id, await discover()) : undefined)
  if (!item) throw new Error('未知 Skill。运行 inhai list 查看可用名称。')
  if (offline && item.files && (command === 'show' || (command === 'add' && !dryRun))) {
    throw new Error('离线模式不下载扩展文件。')
  }
  if (command === 'show') {
    const content = await preview(item)
    return output({ item, content }, content.trimEnd())
  }
  const options = { agent, dryRun }
  const result = item.files ? await changeExtension(command, item, options) : changeSkill(command, id, options)
  output(result, formatChange(result))
}

main().catch(err => {
  const message = err.message || '运行失败'
  console.error(argv.includes('--json') ? JSON.stringify({ error: message }) : 'inhai · ' + message)
  process.exitCode = 1
})
