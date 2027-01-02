import http from 'node:http'
import { readFileSync } from 'node:fs'
import { items as builtins } from './catalog.js'

export const registryURL = 'https://inhai.wiki/skills/registry.json'
export const maxBytes = 1024 * 1024
const revisionPattern = /^[0-9a-f]{40}$/
const reserved = new Set([
  ...builtins.flatMap(item => [item.name, item.id]),
  'help','version','list','show','search','update','add','remove','tools'
])
export const validName = name => typeof name === 'string' && name.length <= 64 &&
  /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) && !/^(con|aux|prn|nul|com\d|lpt\d)$/.test(name)
const text = (value, limit) => typeof value === 'string' && value.length <= limit &&
  value.trim() && !/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(value)
const revisionOK = value => typeof value === 'string' && revisionPattern.test(value)

// This same allowlist applies to remote entries and on-disk installation receipts.
export function validateExtension(entry, fallback) {
  const { id, name, alias = id, revision = fallback, files, title, description, example } = entry
  if (!validName(id) || id !== name || !validName(alias) || reserved.has(id) || reserved.has(alias) ||
      !revisionOK(revision) || !text(title, 256) || !text(description, 4096) || !text(example, 8192) ||
      !files || !Object.hasOwn(files, 'SKILL.md') || Object.keys(files).length > 64) {
    throw new Error('扩展条目格式无效。')
  }
  for (const [path, hash] of Object.entries(files)) {
    const reference = /^references\/(?:[a-z0-9-]+\/){0,4}[a-z0-9-]+\.md$/.test(path) &&
      path.split('/').slice(1).every(part => validName(part.replace(/\.md$/, '')) && part !== 'skill.md')
    if (path.length > 200 || (!reference && !['SKILL.md', 'agents/openai.yaml'].includes(path)) ||
        typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) throw new Error('扩展路径或校验值无效。')
  }
  return { id, name, alias, revision, files, title, description, example }
}

export function validateRegistry(data) {
  if (data?.schema !== 'inhai-skills-v1' || !revisionOK(data.revision) ||
      !Array.isArray(data.items) || data.items.length > 1000) throw new Error('扩展目录格式无效。')
  const seen = new Set()
  return data.items.map(entry => {
    const item = validateExtension(entry, data.revision)
    if (seen.has(item.id) || seen.has(item.alias)) throw new Error('扩展名称重复。')
    seen.add(item.alias)
    seen.add(item.id)
    return item
  })
}

export const extensions = JSON.parse(readFileSync(new URL('./extensions.json', import.meta.url), 'utf8'))
  .map(entry => validateExtension(entry))
export const findExtension = (id, items = extensions) => items.find(item => item.id === id || item.alias === id)

let proxyReady = false
export async function fetchBytes(url, timeout, accept) {
  if (!proxyReady) {
    http.setGlobalProxyFromEnv?.()
    proxyReady = true
  }
  const res = await fetch(url, { headers: { Accept: accept }, signal: AbortSignal.timeout(timeout), redirect: 'error' })
  if (!res.ok || Number(res.headers.get('content-length')) > maxBytes) {
    await res.body?.cancel()
    throw new Error('下载失败或文件过大。')
  }
  const chunks = []
  let size = 0
  for await (const chunk of res.body) {
    size += chunk.length
    if (size > maxBytes) throw new Error('下载超过文件大小上限。')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

export async function catalog({ offline = false, requireLive = false } = {}) {
  let bytes
  if (!offline) {
    try { bytes = await fetchBytes(registryURL, 4500, 'application/json') } catch {}
  }
  if (!bytes) {
    if (requireLive) throw new Error('无法获取在线目录，请检查网络后重试更新。')
    return { registry: 'offline', items: extensions }
  }
  try {
    return { registry: 'live', items: validateRegistry(JSON.parse(bytes.toString('utf8'))) }
  } catch {
    throw new Error('在线目录校验失败，已停止操作。')
  }
}
