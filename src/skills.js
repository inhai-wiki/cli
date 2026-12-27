import { lstatSync, mkdirSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { lookup } from './catalog.js'

export const agents = new Map([['codex', '.agents'], ['claude', '.claude']])

export function readSkill(id) {
  const item = lookup(id)
  return readFileSync(new URL(`../content/skills/${item.name}/SKILL.md`, import.meta.url), 'utf8')
}

function inspect(path, directory) {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (!stat) return false
  if (stat.isSymbolicLink() || !(directory ? stat.isDirectory() : stat.isFile())) {
    throw new Error(`路径包含链接或类型不匹配，已停止操作。请检查 ${path}`)
  }
  return true
}

export function changeSkill(action, id, { agent = 'codex', dryRun = false } = {}) {
  const item = lookup(id)
  const base = agents.get(agent)
  if (!base) throw new Error('请选择 --agent codex 或 --agent claude。')
  if (!['add', 'remove'].includes(action)) throw new Error('不支持的操作。')
  if (resolve(process.cwd()) === resolve(homedir())) {
    throw new Error('当前位于用户主目录。请先进入项目目录，以免更改全局技能。')
  }

  const content = readSkill(id)
  const parts = [base, 'skills', item.name]
  const path = join(...parts, 'SKILL.md')
  let dir = ''
  for (const part of parts) {
    dir = join(dir, part)
    if (!inspect(dir, true) && action === 'add' && !dryRun) {
      mkdirSync(dir)
    }
  }

  const exists = inspect(path, false)
  if (exists && readFileSync(path, 'utf8') !== content) {
    throw new Error(`${path} 已有不同内容。请先对比并备份，CLI 会保留原文件。`)
  }

  let status = 'unchanged'
  if (action === 'add' && !exists) {
    status = dryRun ? 'would-add' : 'added'
    if (!dryRun) writeFileSync(path, content, { flag: 'wx' })
  }
  if (action === 'remove' && exists) {
    status = dryRun ? 'would-remove' : 'removed'
    if (!dryRun) {
      unlinkSync(path)
      // Only remove an empty skill directory. Keep all sibling files.
      try { rmdirSync(dir) } catch (err) {
        if (!['ENOTEMPTY', 'EEXIST'].includes(err.code)) throw err
      }
    }
  }

  const example = (agent === 'claude' ? '/' : '$') + item.name + ' ' + item.example
  return { id: item.id, action, agent, path, dryRun, status, ...(action === 'add' && { example }) }
}
