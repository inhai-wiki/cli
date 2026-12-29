import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { agents } from './skills.js'

// Only this local, reviewed catalog determines paths and bytes. No remote code is loaded.
export const extensions = JSON.parse(readFileSync(new URL('./extensions.json', import.meta.url), 'utf8'))
export const findExtension = id => extensions.find(item => item.id === id || item.alias === id)
const digest = data => createHash('sha256').update(data).digest('hex')

async function download(item, file) {
  const path = `skills/${item.id}/${file}`
  const urls = [
    `https://raw.githubusercontent.com/inhai-wiki/skills/${item.revision}/${path}`,
    `https://api.github.com/repos/inhai-wiki/skills/contents/${path}?ref=${item.revision}`
  ]
  for (const url of urls) {
    let data
    try {
      const response = await fetch(url, {
        signal: AbortSignal.timeout(12000), redirect: 'error',
        headers: { Accept: 'application/vnd.github.raw+json' }
      })
      if (!response.ok) {
        await response.body?.cancel()
        continue
      }
      data = Buffer.from(await response.arrayBuffer())
    } catch { continue }
    if (digest(data) !== item.files[file]) throw new Error(`${file} 校验失败，已停止操作。`)
    return data
  }
  throw new Error(`无法从 GitHub 获取 ${file}，请检查网络后重试。`)
}

export async function showExtension(item) {
  return (await download(item, 'SKILL.md')).toString('utf8')
}

function inspect(path, directory) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && !(directory ? stat.isDirectory() : stat.isFile())) {
    throw new Error(`路径包含链接或类型不匹配，已停止操作。请检查 ${path}`)
  }
  return !!stat
}

function removeEmpty(dirs) {
  for (const dir of [...dirs].reverse()) {
    try { rmdirSync(dir) } catch (err) {
      if (!['ENOENT', 'ENOTEMPTY', 'EEXIST', 'EPERM', 'EACCES'].includes(err.code)) throw err
    }
  }
}

export async function changeExtension(action, item, {agent = 'codex', dryRun = false} = {}) {
  if (!agents.has(agent)) throw new Error('请选择 --agent codex 或 --agent claude。')
  if (!['add', 'remove'].includes(action)) throw new Error('不支持的操作。')
  const cwd = process.cwd()
  if (cwd === dirname(cwd) || cwd === realpathSync.native(homedir())) {
    throw new Error('请先进入项目目录，以免更改全局技能。')
  }
  const base = agents.get(agent)
  const parent = join(base, 'skills')
  const dir = join(parent, item.name)
  const dirs = new Set([base, parent, dir])
  const entries = Object.entries(item.files).map(([name, hash]) => {
    const path = join(dir, name)
    dirs.add(dirname(path))
    return { name, path, hash }
  })
  // Check every parent and file before changing anything, including unchanged references.
  function pending() {
    for (const folder of dirs) inspect(folder, true)
    return entries.filter(({path, hash}) => {
      const exists = inspect(path, false)
      if (exists && digest(readFileSync(path)) !== hash) {
        throw new Error(`${path} 已有不同内容。请先对比并备份，CLI 会保留原文件。`)
      }
      return action === 'add' ? !exists : exists
    })
  }
  const plan = pending()
  const result = {
    id:item.id, action, agent, dryRun, path:join(dir, 'SKILL.md'), files:plan.map(e => e.path),
    source:`https://github.com/inhai-wiki/skills/tree/${item.revision}/skills/${item.name}`,
    ...(action === 'add' && {example:(agent === 'claude' ? '/' : '$') + item.name + ' ' + item.example})
  }
  if (!plan.length) return { ...result, status:'unchanged' }
  if (dryRun) return { ...result, status:'would-' + action }
  if (action === 'remove') {
    for (const {path} of plan) unlinkSync(path)
    removeEmpty([...dirs].slice(2))
    return { ...result, status:'removed' }
  }

  // Download and verify the complete plan first. Publish SKILL.md last.
  const payload = await Promise.all(plan.map(async entry => ({
    ...entry, data:await download(item, entry.name)
  })))
  const current = pending()
  if (plan.length !== current.length || plan.some((entry, i) => entry !== current[i])) {
    throw new Error('下载期间项目文件有变化，请重新预览安装。')
  }
  const created = []
  const written = []
  try {
    for (const folder of dirs) {
      if (!inspect(folder, true)) {
        mkdirSync(folder)
        created.push(folder)
      }
    }
    for (const entry of payload.reverse()) {
      writeFileSync(entry.path, entry.data, { flag:'wx' })
      written.push(entry)
    }
  } catch (error) {
    for (const {path, hash} of written) {
      if (inspect(path, false) && digest(readFileSync(path)) === hash) unlinkSync(path)
    }
    removeEmpty(created)
    throw error
  }
  return { ...result, status:'added' }
}
