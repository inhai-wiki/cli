import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { items } from '../src/catalog.js'
import { agents } from '../src/skills.js'

const path = process.argv[2]
if (!path) throw new Error('请提供网站 llms.txt 的文件路径。')
const text = readFileSync(path, 'utf8')
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const block = text.match(/```json\s+([\s\S]*?)\s*```/)
assert.ok(block, '缺少 Agent 使用的 JSON 元数据')
const guide = JSON.parse(block[1])
assert.equal(guide.package, pkg.name)
assert.equal(guide.version, pkg.version)
assert.equal(guide.node, pkg.engines.node)
assert.equal(guide.registry, pkg.publishConfig.registry)
assert.equal(guide.repository, pkg.repository.url.replace(/^git\+/, '').replace(/\.git$/, ''))
assert.deepEqual(Object.keys(pkg.bin), [guide.bin])
assert.deepEqual(guide.skills.sort(), items.map(item => item.id).sort())
assert.deepEqual(guide.agents.sort(), [...agents.keys()].sort())
const spec = pkg.name + '@' + pkg.version
const pins = text.match(/@inhai\/cli@[^\s`]+/g) || []
assert.ok(pins.length >= 2 && pins.every(pin => pin === spec), '请同步所有固定版本的命令')
assert.ok(text.includes('npm install -g ' + spec))
assert.ok(text.includes(spec + ' list --json'))
console.log('Guide OK ·', spec, '·', guide.docs)
