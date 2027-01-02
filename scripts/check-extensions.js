import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { extensions } from '../src/extensions.js'
import { items } from '../src/catalog.js'

const repo = process.argv[2]
const used = new Set(items.flatMap(item => [item.name, item.id]))
for (const item of extensions) {
  assert.equal(item.name, item.id)
  for (const name of new Set([item.id, item.alias])) {
    assert.match(name, /^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    assert.ok(!used.has(name), '名称冲突 ' + name)
    used.add(name)
  }
  assert.match(item.revision, /^[a-f0-9]{40}$/)
  assert.ok(item.files['SKILL.md'])
  // Registry validation already restricts paths, nested Markdown references and hashes.
  if (!repo) continue
  const git = (...args) => execFileSync('git', ['-C', repo, ...args])
  const tree = `${item.revision}:skills/${item.name}`
  const names = git('ls-tree', '-rz', '--name-only', tree).toString().split('\0').filter(Boolean)
  const installable = names.filter(path => path !== 'metadata.json' && !/^cases\/\d{3}\.json$/.test(path))
  assert.deepEqual(installable.sort(), Object.keys(item.files).sort())
  for (const name of installable) {
    const data = git('cat-file', 'blob', tree + '/' + name)
    assert.equal(createHash('sha256').update(data).digest('hex'), item.files[name], name)
  }
  console.log(item.name, item.revision, installable.length, 'files OK')
}
