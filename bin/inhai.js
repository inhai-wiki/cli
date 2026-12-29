#!/usr/bin/env node
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { parseArgs } from 'node:util'
import { items as builtins, tools, version, homepage, lookup } from '../src/catalog.js'
import { changeSkill, readSkill } from '../src/skills.js'
import { extensions, findExtension, showExtension, changeExtension } from '../src/extensions.js'

const items = [...builtins, ...extensions]
const preview = item => findExtension(item.id) ? showExtension(item) : readSkill(item.id)
function changeItem(command, id, options) {
  const extension = findExtension(id)
  return extension ? changeExtension(command, extension, options) : changeSkill(command, id, options)
}
const argv = process.argv.slice(2)
const color = stdout.isTTY && !('NO_COLOR' in process.env) && process.env.TERM !== 'dumb'
const accent = text => color ? `\x1b[1;36m${text}\x1b[0m` : text
const heading = `${accent('✦  inhai')}   v${version}   ·   ${homepage}`
const intro = '你好，我是银海。这里有我的写作、产品设计和动画提示词工具。'
const usage = `${heading}
${intro}

  npx --yes --ignore-scripts github:inhai-wiki/cli     打开本版交互菜单
  在命令末尾追加子命令，例如 add animation

  inhai list                     查看内置 Skill 和可选扩展
  inhai show writing             阅读完整内容
  inhai add animation --dry-run  预览动画提示词扩展的 6 个文件
  inhai add writing              安装到当前项目的 Codex
  inhai add context --agent claude
                                 安装到当前项目的 Claude Code
  inhai remove writing           移除本版安装且内容未改动的文件
  inhai tools                    查看第三方工具的官方安装说明

  GitHub 扩展仅在阅读和安装缺失文件时联网，预览和移除可离线执行。

  --agent codex|claude           指定 add 或 remove 的目标，默认 codex
  --dry-run                      预览变更，不写文件
  --json                         以 JSON 输出，适合 Agent
  -h, --help                     显示帮助
  -v, --version                  显示版本`

const labels = {
  added: '已安装', removed: '已移除', unchanged: '无须更改',
  'would-add': '将安装', 'would-remove': '将移除'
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
  return item.alias ? `${item.alias} · ${item.id}（GitHub 扩展）` : item.id
}

function formatList() {
  return [heading, ...items.map(item => `  ${accent(label(item).padEnd(10))} ${item.title} · ${item.description}`),
    '\n查看扩展  inhai show animation    预览安装  inhai add animation --dry-run'].join('\n')
}

async function menu() {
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
    if (!item) throw new Error('未识别的选项。运行 npx @inhai/cli list 查看内置 Skill 和可选扩展。')
    console.log('\n' + (await preview(item)))
    console.log('项目目录  ' + process.cwd())
    const target = (await rl.question('安装到  [1] Codex  [2] Claude Code  [回车] 仅查看 › ')).trim()
    if (!target || target === 'q') return
    const agent = target === '1' ? 'codex' : target === '2' ? 'claude' : null
    if (!agent) throw new Error('请选择 1 或 2。文件保持不变。')
    console.log(formatChange(await changeItem('add', item.id, { agent })))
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
      json: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' }
    }
  })
  function output(object, text) {
    console.log(values.json ? JSON.stringify({ version, ...object }, null, 2) : text)
  }
  if (values.version) return output({}, version)
  if (values.help) return output({ usage }, usage)
  if (!argv.length && stdin.isTTY && stdout.isTTY) return menu()
  const [command = 'list', id] = positionals
  const change = command === 'add' || command === 'remove'
  if (!change && (values['dry-run'] || values.agent !== undefined)) {
    throw new Error('--agent 和 --dry-run 只适用于 add 和 remove。')
  }
  if (positionals.length > (change || command === 'show' ? 2 : 1)) {
    throw new Error('参数过多。运行 npx @inhai/cli --help 查看示例。')
  }
  if (change) {
    const result = await changeItem(command, id, { agent: values.agent, dryRun: values['dry-run'] })
    return output(result, formatChange(result))
  }
  switch (command) {
    case 'help': return output({ usage }, usage)
    case 'list': return output({ items }, formatList())
    case 'tools': return output({ tools }, formatTools())
    case 'show': {
      const item = findExtension(id) ?? lookup(id)
      const content = await preview(item)
      return output({ item, content }, content.trimEnd())
    }
    default: throw new Error('未知命令。运行 npx @inhai/cli --help 查看用法。')
  }
}

main().catch(err => {
  const message = err.message || '运行失败'
  console.error(argv.includes('--json') ? JSON.stringify({ error: message }) : 'inhai · ' + message)
  process.exitCode = 1
})
