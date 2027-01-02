import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'

const id = 'animation-prompt-optimizer'
const names = ['SKILL.md', 'agents/openai.yaml', 'references/continuity.md', 'references/example.md',
  'references/motion.md', 'references/styles.md']
const read = path => readFileSync(path, 'utf8')
const data = Object.fromEntries(names.map(name => [name, name === 'SKILL.md'
  ? `---\nname: ${id}\ndescription: 动画测试\n---\n# 动画测试\n` : `测试文件 ${name}\n`]))

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'inhai-extension-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, 'project')
  mkdirSync(cwd)
  for (const name of ['package.json', 'src', 'bin', 'content']) {
    cpSync(new URL('../' + name, import.meta.url), join(root, name), { recursive: true })
  }
  const manifest = join(root, 'src', 'extensions.json')
  const catalog = JSON.parse(read(manifest))
  const entry = catalog.find(e => e.id === id)
  assert.match(entry.revision, /^[a-f0-9]{40}$/)
  assert.deepEqual(Object.keys(entry.files).sort(), names)
  for (const name of names) {
    assert.match(entry.files[name], /^[a-f0-9]{64}$/)
    entry.files[name] = createHash('sha256').update(data[name]).digest('hex')
  }
  writeFileSync(manifest, JSON.stringify(catalog))
  const stub = join(root, 'fetch.mjs')
  const calls = join(root, 'calls')
  const prefix = `https://raw.githubusercontent.com/inhai-wiki/skills/${entry.revision}/skills/${id}/`
  writeFileSync(stub, `
    import { appendFileSync } from 'node:fs'
    const data = ${JSON.stringify(data)}
    const prefix = ${JSON.stringify(prefix)}
    globalThis.fetch = async input => {
      const url = String(input.url ?? input)
      if (url === 'https://registry.npmjs.org/@inhai%2fcli/latest') return Response.json({name:'@inhai/cli',version:'0.0.0'})
      if (url === 'https://inhai.wiki/skills/registry.json') return Response.json({
        schema:'inhai-skills-v1', revision:${JSON.stringify(entry.revision)}, items:${JSON.stringify(catalog)}
      })
      appendFileSync(${JSON.stringify(calls)}, url + '\\n')
      const name = url.slice(prefix.length)
      if (!url.startsWith(prefix) || !Object.hasOwn(data, name)) throw Error('Unexpected URL')
      return new Response(process.env.CORRUPT === name ? 'modified' : data[name])
    }
  `)
  function run(args, { online = false, fail = false, corrupt = '' } = {}) {
    writeFileSync(calls, '')
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href,
      join(root, 'bin', 'inhai.js'), ...args, '--json'], {
      cwd, encoding: 'utf8', timeout: 5000, input: '',
      env: { HOME: root, USERPROFILE: root, CORRUPT: corrupt }
    })
    assert.ifError(result.error)
    assert.equal(result.signal, null)
    assert.equal(result.status, fail ? 1 : 0, result.stderr || result.stdout)
    assert.equal(fail ? result.stdout : result.stderr, '')
    const urls = read(calls)
    if (online) assert.ok(urls.startsWith(prefix))
    else assert.equal(urls, '')
    return JSON.parse(fail ? result.stderr : result.stdout)
  }
  return { cwd, run }
}

test('discover the extension offline and verify its preview before showing it', t => {
  const { cwd, run } = fixture(t)
  const { items = [], extensions = [] } = run(['list', '--offline'])
  assert.ok([...items, ...extensions].some(item => item.id === id && item.name === id))
  const { item, content } = run(['show', 'animation'], { online: true })
  assert.equal(item.id, id)
  assert.equal(content, data['SKILL.md'])
  run(['show', id], { online: true, fail: true, corrupt: 'SKILL.md' })
  assert.deepEqual(readdirSync(cwd), [])
})

for (const [agent, base] of [['codex', '.agents'], ['claude', '.claude']]) {
  test(`${agent} installs all files, repairs missing references and preserves local edits`, t => {
    const { cwd, run } = fixture(t)
    const folder = join(base, 'skills', id)
    const path = name => join(cwd, folder, name)
    function change(action, status, files, ...flags) {
      const result = run([action, action === 'add' ? id : 'animation', '--agent', agent, ...flags],
        { online: status === 'added' })
      assert.equal(result.status, status)
      assert.equal(result.path, join(folder, 'SKILL.md'))
      assert.deepEqual(result.files.sort(), files.map(name => join(folder, name)).sort())
    }
    change('add', 'would-add', names, '--dry-run')
    assert.deepEqual(readdirSync(cwd), [])
    change('add', 'added', names)
    for (const name of names) assert.equal(read(path(name)), data[name])
    change('add', 'unchanged', [])
    const ref = 'references/styles.md'
    rmSync(path(ref))
    change('add', 'added', [ref])
    assert.equal(read(path(ref)), data[ref])
    writeFileSync(path(ref), 'custom')
    for (const action of ['remove', 'add']) run([action, id, '--agent', agent], { fail: true })
    assert.equal(read(path('SKILL.md')), data['SKILL.md'])
    assert.equal(read(path(ref)), 'custom')
    writeFileSync(path(ref), data[ref])
    writeFileSync(path('notes.md'), 'keep')
    change('remove', 'would-remove', names, '--dry-run')
    change('remove', 'removed', names)
    assert.equal(read(path('notes.md')), 'keep')
    for (const name of names) assert.ok(!existsSync(path(name)))
    change('remove', 'unchanged', [])
  })
}

test('reject corrupt downloads and linked reference directories without partial writes', t => {
  const { cwd, run } = fixture(t)
  const folder = join(cwd, '.agents', 'skills', id)
  run(['add', 'animation'], { online: true, fail: true, corrupt: 'references/styles.md' })
  for (const name of names) assert.ok(!existsSync(join(folder, name)))
  mkdirSync(folder, { recursive: true })
  symlinkSync(cwd, join(folder, 'references'), 'junction')
  for (const action of ['add', 'remove']) run([action, id], { fail: true })
  assert.deepEqual(readdirSync(folder), ['references'])
  assert.deepEqual(readdirSync(cwd), ['.agents'])
})
