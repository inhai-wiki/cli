import './check-extensions.js'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, statSync } from 'node:fs'
import { items } from '../src/catalog.js'
import { readSkill } from '../src/skills.js'

const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
const args = ['pack', '--dry-run', '--json', '--offline', '--ignore-scripts']
const packed = process.env.npm_execpath
  ? execFileSync(process.execPath, [process.env.npm_execpath, ...args])
  : execFileSync('npm', args)
const [pkg] = JSON.parse(packed)
assert.equal(pkg.name, '@inhai/cli')
assert.deepEqual(pkg.files.map(file => file.path).sort(), [
  ...manifest.files, 'package.json', 'README.md'
].sort())
assert.ok(statSync(manifest.bin.inhai).isFile())
assert.equal(new Set(items.map(item => item.id)).size, items.length)
for (const item of items) {
  assert.match(item.name, /^inhai-[a-z0-9-]+$/)
  assert.ok(manifest.files.includes(`content/skills/${item.name}/SKILL.md`))
  assert.ok(readSkill(item.id).replaceAll('\r\n', '\n').startsWith(`---\nname: ${item.name}\ndescription: `))
}
console.log(pkg.id, pkg.files.length, 'files', pkg.size, 'bytes')
for (const file of pkg.files) console.log(' ·', file.path)
