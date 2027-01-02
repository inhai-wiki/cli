import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { registryURL } from '../src/registry.js'

const npmURL = 'https://registry.npmjs.org/@inhai%2fcli/latest'
const current = '0.9.12'
const latest = '0.10.0'
const release = version => ({ name: '@inhai/cli', version })

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'inhai-version-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, 'project')
  mkdirSync(cwd)
  for (const dir of ['bin','src','content']) {
    cpSync(new URL('../' + dir, import.meta.url), join(root,dir), { recursive:true })
  }
  // Fixed versions exercise numeric comparison even after the real package advances.
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  writeFileSync(join(root,'package.json'), JSON.stringify({...pkg, version:current}))
  const stub = join(root,'fetch.mjs')
  const log = join(root,'requests')
  writeFileSync(stub, `
    import { appendFileSync } from 'node:fs'
    import childProcess from 'node:child_process'
    import { syncBuiltinESMExports } from 'node:module'
    childProcess.spawn = () => { throw new Error('Non-interactive updates must never spawn npm') }
    syncBuiltinESMExports()
    globalThis.fetch = async (input, options = {}) => {
      const url = String(input.url ?? input)
      appendFileSync(${JSON.stringify(log)}, url + '\\n')
      if (url === ${JSON.stringify(registryURL)}) {
        return Response.json({schema:'inhai-skills-v1', revision:'a'.repeat(40), items:[]})
      }
      if (url !== ${JSON.stringify(npmURL)} || (options.method || 'GET') !== 'GET') {
        throw new Error('Unexpected request')
      }
      if (process.env.REPLY === 'offline') throw new Error('Unavailable')
      return new Response(process.env.REPLY, {status:Number(process.env.STATUS)})
    }
  `)
  return (args, { reply = release(latest), status = 200, env = {}, code = 0 } = {}) => {
    writeFileSync(log, '')
    const result = spawnSync(process.execPath, [
      '--import', pathToFileURL(stub).href, join(root,'bin','inhai.js'), ...args
    ], {
      cwd, encoding:'utf8', timeout:5000, input:'y\n',
      // No npm binary in PATH. Piped input must never authorize an upgrade.
      env:{ HOME:root, USERPROFILE:root, PATH:cwd, NO_COLOR:'1', STATUS:String(status),
        REPLY:typeof reply === 'string' ? reply : JSON.stringify(reply), ...env }
    })
    assert.ifError(result.error)
    assert.equal(result.status, code, result.stderr || result.stdout)
    assert.deepEqual(readdirSync(cwd), [])
    const requests = readFileSync(log,'utf8').split('\n').filter(Boolean)
    return { ...result, requests }
  }
}

test('every online invocation checks npm, without prompting or mixing notices into JSON', t => {
  const run = fixture(t)
  for (const args of [['list'], ['list'], ['--help'], ['--version'], ['show','writing'], ['add','writing','--dry-run'], ['update']]) {
    const {stdout, stderr, requests} = run([...args, '--json'])
    assert.equal(stderr,'')
    const data = JSON.parse(stdout)
    assert.equal(data.version,current)
    assert.equal(data.cliUpdate.current,current)
    assert.equal(data.cliUpdate.latest,latest)
    assert.ok(data.cliUpdate.command.includes('@inhai/cli@'+latest))
    const access = ['list','update'].includes(args[0]) ? [npmURL,registryURL] : [npmURL]
    assert.deepEqual(requests.sort(),access.sort())
    if (args[0] === 'list') assert.equal(data.registry,'live')
    if (args[0] === 'add') assert.equal(data.dryRun,true)
    if (args[0] === 'update') assert.deepEqual(data.items,[])
  }
})

test('piped input cannot accept an upgrade and stdout stays usable by scripts', t => {
  const run = fixture(t)
  const {stdout, stderr, requests} = run(['--version'])
  assert.deepEqual(requests,[npmURL])
  assert.equal(stdout.trim(),current)
  assert.ok(stderr.includes(current) && stderr.includes(latest))
  assert.ok(stderr.includes('@inhai/cli@'+latest))
  const failed = run(['add','--json'], {code:1})
  assert.equal(failed.stdout,'')
  assert.ok(JSON.parse(failed.stderr).error)
})

test('equal, older, malformed and unavailable npm releases are silent', t => {
  const run = fixture(t)
  for (const scenario of [
    {reply:release(current)}, {reply:release('0.9.9')}, {reply:release('0.11.0-beta.1')},
    {reply:release('0.11.0 && echo wrong')}, {reply:{name:'other',version:latest}},
    {reply:'not json'}, {reply:'offline'}, {status:503}
  ]) {
    const {stdout,stderr,requests} = run(['--version','--json'],scenario)
    assert.deepEqual(requests,[npmURL])
    assert.equal(stderr,'')
    assert.deepEqual(JSON.parse(stdout), {version:current})
  }
  const {stdout,stderr} = run(['--version'], {reply:release(current)})
  assert.equal(stdout.trim(),current)
  assert.equal(stderr,'')
})

test('offline skips all fetches and disabling only the notifier leaves online Skills enabled', t => {
  const run = fixture(t)
  for (const [args,env] of [[['--offline'],{}],[[],{INHAI_OFFLINE:'1'}]]) {
    const {stdout,stderr,requests} = run(['list','--json',...args],{env})
    assert.equal(stderr,'')
    assert.deepEqual(requests,[])
    assert.equal(JSON.parse(stdout).registry,'offline')
    assert.ok(!('cliUpdate' in JSON.parse(stdout)))
  }
  const {stdout,stderr,requests} = run(['list','--json'],{env:{INHAI_NO_UPDATE_CHECK:'1'}})
  assert.equal(stderr,'')
  assert.deepEqual(requests,[registryURL])
  assert.equal(JSON.parse(stdout).registry,'live')
  assert.ok(!('cliUpdate' in JSON.parse(stdout)))
})
