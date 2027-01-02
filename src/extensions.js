import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { agents } from './skills.js'
import { fetchBytes, maxBytes, validateExtension, validName } from './registry.js'

export { extensions, findExtension } from './registry.js'
const digest = data => createHash('sha256').update(data).digest('hex')
const receipt = '.inhai-install.json'

async function download(item, file) {
  const path = `skills/${item.id}/${file}`
  const urls = [
    `https://raw.githubusercontent.com/inhai-wiki/skills/${item.revision}/${path}`,
    `https://api.github.com/repos/inhai-wiki/skills/contents/${path}?ref=${item.revision}`
  ]
  for (const url of urls) {
    let data
    try { data = await fetchBytes(url, 12000, 'application/vnd.github.raw+json') } catch { continue }
    if (digest(data) !== item.files[file]) throw new Error(`${file} 校验失败，已停止操作。`)
    return data
  }
  throw new Error(`无法从 GitHub 获取 ${file}，请检查网络后重试。`)
}

export async function showExtension(item) {
  return (await download(item, 'SKILL.md')).toString('utf8')
}

function inspect(path, directory = false) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && !(directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1 && stat.size <= maxBytes)) {
    throw new Error(`请检查 ${path}，路径包含链接、类型不匹配或文件过大。`)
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

function project(agent) {
  if (!agents.has(agent)) throw new Error('请选择 --agent codex 或 --agent claude。')
  const cwd = process.cwd()
  if (cwd === dirname(cwd) || cwd === realpathSync.native(homedir())) {
    throw new Error('请先进入项目目录，以免更改全局技能。')
  }
  const base = agents.get(agent)
  const parent = join(base, 'skills')
  inspect(base, true)
  inspect(parent, true)
  return { base, parent }
}

function installed(dir, id) {
  if (!inspect(dir, true)) return
  const path = join(dir, receipt)
  if (!inspect(path)) return
  try {
    const saved = JSON.parse(readFileSync(path, 'utf8'))
    if (saved.schema === 'inhai-install-v1' && saved.item.id === id) return validateExtension(saved.item)
  } catch {}
  throw new Error(`请检查 ${path}，安装记录无效。`)
}

// Resolve previous IDs and aliases without depending on a network connection.
export function installedExtension(id, agent = 'codex') {
  if (!validName(id)) return
  const { parent } = project(agent)
  if (!inspect(parent, true)) return
  const direct = installed(join(parent, id), id)
  if (direct) return direct
  const matches = []
  for (const entry of readdirSync(parent, { withFileTypes: true })) {
    if (!entry.isDirectory() || !validName(entry.name)) continue
    const item = installed(join(parent, entry.name), entry.name)
    if (item?.alias === id) matches.push(item)
  }
  if (matches.length > 1) throw new Error('短名重复，请使用完整扩展名称。')
  return matches[0]
}

function planChange(action, item, agent) {
  const { base, parent } = project(agent)
  const dir = join(parent, item.id)
  const old = installed(dir, item.id)
  if (action === 'update' && !old) return null
  const before = old?.files ?? {}
  const after = action === 'remove' ? {} : item.files
  const dirs = new Set([base, parent, dir])
  const changes = []
  const names = new Set([...Object.keys(before), ...Object.keys(item.files)])
  for (const name of names) {
    const path = join(dir, name)
    let folder = dir
    for (const segment of name.split('/').slice(0, -1)) {
      folder = join(folder, segment)
      if (!dirs.has(folder)) inspect(folder, true)
      dirs.add(folder)
    }
    const hash = inspect(path) ? digest(readFileSync(path)) : null
    const expected = before[name] ?? null
    const target = after[name] ?? null
    if (old && action === 'add' && expected !== target) {
      throw new Error(`扩展版本有变化，请运行 inhai update ${item.id} --agent ${agent} 查看。`)
    }
    // An update never adopts a user's existing file at a newly introduced path.
    const conflict = old ? hash !== expected && !(hash === null && action !== 'update')
      : hash && hash !== item.files[name]
    if (conflict) throw new Error(`${path} 存在本地改动，请先对比并备份。`)
    if (hash !== target) changes.push({ name, path, hash, target })
  }
  if (!old && action === 'add' && changes.length && changes.length !== names.size) {
    throw new Error(`${dir} 已有未托管的文件，请先备份。`)
  }
  const receiptPath = join(dir, receipt)
  const receiptHash = old ? digest(readFileSync(receiptPath)) : null
  return { dirs: [...dirs], changes, dir, old, receiptPath, receiptHash }
}

// Stage all verified bytes before touching project files. Keep untracked siblings in place.
async function commit(plan, action, item, agent) {
  const changes = plan.changes.map(change => ({ ...change }))
  const queue = changes.filter(change => change.target)
  async function worker() {
    while (queue.length) {
      const change = queue.shift()
      change.data = await download(item, change.name)
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, worker))
  changes.sort((a, b) => Number(a.name === 'SKILL.md') - Number(b.name === 'SKILL.md'))
  if (plan.old || action === 'add') {
    const path = plan.receiptPath
    const data = action === 'remove' ? null : Buffer.from(JSON.stringify({schema:'inhai-install-v1', item}, null, 2) + '\n')
    changes.push({ path, hash:plan.receiptHash, data, target:data && digest(data) })
  }
  const current = planChange(action, item, agent)
  if (JSON.stringify(plan) !== JSON.stringify(current)) throw new Error('下载期间项目文件有变化，请重新预览。')
  const created = []
  const rollback = []
  try {
    if (action !== 'remove') {
      for (const folder of plan.dirs) {
        if (inspect(folder, true)) continue
        mkdirSync(folder)
        created.push(folder)
      }
    }
    for (const {path, hash, data, target} of changes) {
      if (hash) {
        if (!inspect(path)) throw new Error(`${path} 已被移动。`)
        const original = readFileSync(path)
        if (digest(original) !== hash) throw new Error(`${path} 已被修改。`)
        unlinkSync(path)
        rollback.push(() => writeFileSync(path, original, {flag:'wx'}))
      }
      if (data) {
        writeFileSync(path, data, {flag:'wx'})
        rollback.push(() => {
          if (inspect(path) && digest(readFileSync(path)) === target) unlinkSync(path)
        })
      }
    }
  } catch (error) {
    for (const undo of rollback.reverse()) undo()
    removeEmpty(created)
    throw error
  }
  if (action === 'remove') removeEmpty(plan.dirs.slice(2))
}

export async function changeExtension(action, item, {agent = 'codex', dryRun = false} = {}) {
  if (!['add', 'remove', 'update'].includes(action)) throw new Error('不支持的操作。')
  const plan = planChange(action, item, agent)
  if (!plan) return null
  const result = {
    id:item.id, action, agent, dryRun, path:join(plan.dir, 'SKILL.md'), files:plan.changes.map(e => e.path),
    source:`https://github.com/inhai-wiki/skills/tree/${item.revision}/skills/${item.name}`,
    ...(action === 'add' && {example:(agent === 'claude' ? '/' : '$') + item.name + ' ' + item.example})
  }
  if (!plan.changes.length && !(action === 'remove' && plan.old)) return { ...result, status:'unchanged' }
  if (dryRun) return { ...result, status:'would-' + action }
  await commit(plan, action, item, agent)
  return { ...result, status: {add:'added', remove:'removed', update:'updated'}[action] }
}

export async function updateExtensions(items, id, options) {
  const selected = id ? items.filter(item => id === item.id || id === item.alias) : items
  const results = []
  // Catch existing conflicts across all selected skills before the first write.
  const managed = selected.filter(item => planChange('update', item, options.agent))
  for (const item of managed) {
    const result = await changeExtension('update', item, options)
    if (result) results.push(result)
  }
  if (id && !results.length) throw new Error('未找到此项目中由 inhai 安装且仍在目录中的扩展。')
  return results
}
