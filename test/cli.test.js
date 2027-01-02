import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../bin/inhai.js', import.meta.url))
const read = file => readFileSync(file, 'utf8')
const skill = id => read(new URL(`../content/skills/inhai-${id}/SKILL.md`, import.meta.url))

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'inhai-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, '示例 project')
  const home = join(root, 'home')
  mkdirSync(cwd)
  mkdirSync(home)

  function run(args) {
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd, encoding: 'utf8', timeout: 5000, input: '',
      env: {
        HOME: home, USERPROFILE: home, CODEX_HOME: join(home, '.codex'),
        CLAUDE_CONFIG_DIR: join(home, '.claude'), NO_COLOR: '1', INHAI_OFFLINE:'1',
      },
    })
    assert.ifError(result.error)
    assert.equal(result.signal, null)
    return result
  }
  function ok(...args) {
    const result = run(args)
    assert.equal(result.status, 0, result.stderr)
    return result.stdout
  }
  function reject(...args) {
    const { status, stdout, stderr } = run([...args, '--json'])
    assert.notEqual(status, 0, `Expected failure for ${args.join(' ')}`)
    assert.equal(stdout.trim(), '')
    assert.ok(Object.keys(JSON.parse(stderr)).length > 0)
  }
  return { cwd, home, ok, reject }
}

test('version matches the package and non-interactive help exits without prompting', t => {
  const { ok } = fixture(t)
  const { version } = JSON.parse(read(new URL('../package.json', import.meta.url)))
  assert.equal(ok('--version').trim(), version)
  assert.match(ok('--help'), /inhai/i)
  assert.match(ok(), /inhai/i)
})

test('agents get machine-readable catalogs and users can inspect the bundled skill', t => {
  const { cwd, home, ok } = fixture(t)
  const { items } = JSON.parse(ok('list', '--json'))
  const ids = items.map(item => item.id)
  assert.ok(ids.includes('writing') && ids.includes('context'))
  assert.equal(ids.length, new Set(ids).size)
  const { tools } = JSON.parse(ok('tools', '--json'))
  assert.ok(Array.isArray(tools) && tools.length > 0)
  assert.ok(ok('show', 'writing').includes(skill('writing').trim()))
  assert.deepEqual(readdirSync(cwd), [])
  assert.deepEqual(readdirSync(home), [])
})

test('a dry run reports a plan and leaves the project untouched', t => {
  const { cwd, home, ok } = fixture(t)
  const plan = JSON.parse(ok('add', 'writing', '--dry-run', '--json'))
  assert.ok(Object.keys(plan).length > 0)
  assert.deepEqual(readdirSync(cwd), [])
  assert.deepEqual(readdirSync(home), [])
})

for (const [agent, dir, id, flags] of [
  ['Codex by default', '.agents', 'writing', []],
  ['Codex', '.agents', 'context', ['--agent', 'codex']],
  ['Claude Code', '.claude', 'writing', ['--agent', 'claude']],
]) {
  test(`installs locally for ${agent}, is repeatable and preserves edits`, t => {
    const { cwd, home, ok, reject } = fixture(t)
    const file = join(cwd, dir, 'skills', 'inhai-' + id, 'SKILL.md')
    JSON.parse(ok('add', id, ...flags, '--json'))
    assert.equal(read(file), skill(id))
    ok('add', id, ...flags)
    assert.equal(read(file), skill(id))
    writeFileSync(file, 'Local edits')
    reject('add', id, ...flags)
    assert.equal(read(file), 'Local edits')
    assert.deepEqual(readdirSync(home), [])
  })
}

test('rejects unknown commands, IDs, agents and flags without writing', t => {
  const { cwd, home, reject } = fixture(t)
  reject('unknown')
  reject('add')
  reject('add', '../home')
  reject('show', '../../package.json')
  reject('add', 'writing', '--agent', 'unknown')
  reject('add', 'writing', '--unknown-flag')
  assert.deepEqual(readdirSync(cwd), [])
  assert.deepEqual(readdirSync(home), [])
})

test('refuses to follow a symlinked skills directory', t => {
  const { cwd, home, reject } = fixture(t)
  mkdirSync(join(cwd, '.agents'))
  symlinkSync(home, join(cwd, '.agents', 'skills'), 'junction')
  reject('add', 'writing')
  assert.deepEqual(readdirSync(home), [])
})

test('rejects a linked SKILL.md even when its content is identical', t => {
  const { cwd, home, reject } = fixture(t)
  const dir = join(cwd, '.agents', 'skills', 'inhai-writing')
  const target = join(home, 'linked.md')
  mkdirSync(dir, { recursive: true })
  writeFileSync(target, skill('writing'))
  try {
    symlinkSync(target, join(dir, 'SKILL.md'), 'file')
  } catch (error) {
    if (process.platform === 'win32' && error.code === 'EPERM') {
      return t.skip('Windows requires permission to create a file symlink')
    }
    throw error
  }
  reject('add', 'writing')
  assert.equal(read(target), skill('writing'))
})

test('removal supports dry runs, preserves sibling files and is idempotent', t => {
  const { cwd, ok, reject } = fixture(t)
  const path = join(cwd, '.agents', 'skills', 'inhai-context', 'SKILL.md')
  const notes = join(path, '..', 'notes.md')
  ok('add', 'context')
  writeFileSync(notes, 'keep')
  assert.equal(JSON.parse(ok('remove', 'context', '--json', '--dry-run')).status, 'would-remove')
  assert.equal(read(path), skill('context'))
  writeFileSync(path, 'modified')
  reject('remove', 'context')
  assert.equal(read(path), 'modified')
  writeFileSync(path, skill('context'))
  assert.equal(JSON.parse(ok('remove', 'context', '--json')).status, 'removed')
  assert.deepEqual(readdirSync(join(path, '..')), ['notes.md'])
  assert.equal(JSON.parse(ok('remove', 'context', '--json')).status, 'unchanged')
})

test('installing keeps both existing agent instruction files intact', t => {
  const { cwd, ok } = fixture(t)
  const paths = ['CLAUDE.md', 'AGENTS.md'].map(file => join(cwd, file))
  for (const file of paths) writeFileSync(file, 'custom')
  for (const agent of ['codex', 'claude']) ok('add', 'context', '--agent', agent)
  for (const file of paths) assert.equal(read(file), 'custom')
})
