import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { newerRelease } from '../src/cli-update.js'

test('stable release ordering is numeric and never accepts npm options', () => {
  assert.ok(newerRelease('0.2.9','0.2.10'))
  assert.ok(newerRelease('0.99.1','1.0.0'))
  for (const candidate of ['0.3.0-rc.1','0.03.0','0.4.0;echo','latest','0.9.0\n','--force',null,1]) {
    assert.equal(newerRelease('0.2.1', candidate),false)
  }
})

// This harness provides a terminal and an isolated npm/child process double.
// Neither the test process nor the CLI under test contacts the registry or runs npm.
function fixture(t, global = true) {
  const root = mkdtempSync(join(tmpdir(),'inhai-prompt-'))
  t.after(() => rmSync(root,{recursive:true,force:true}))
  const project = join(root,'project')
  const prefix = join(root,'custom prefix')
  const dir = global ? join(prefix,process.platform === 'win32' ? '' : 'lib','node_modules/@inhai/cli') : join(root,'source')
  const entry = join(dir,'bin/inhai.js')
  const log = join(root,'calls')
  mkdirSync(project)
  mkdirSync(dir,{recursive:true})
  for (const item of ['src','bin','content']) {
    cpSync(new URL('../'+item,import.meta.url),join(dir,item),{recursive:true})
  }
  const config = join(dir,'package.json')
  const pkg = JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
  writeFileSync(config,JSON.stringify({...pkg,version:'0.2.1'}))
  if (global && process.platform === 'win32') {
    writeFileSync(join(prefix,'inhai.cmd'),'node_modules\\@inhai\\cli\\bin\\inhai.js')
  } else if (global) {
    mkdirSync(join(prefix,'bin'))
    symlinkSync(entry,join(prefix,'bin/inhai'))
  }
  const mock = join(root,'stub.mjs')
  writeFileSync(mock,`
    import process from 'node:process'
    import { syncBuiltinESMExports } from 'node:module'
    import child from 'node:child_process'
    import { EventEmitter } from 'node:events'
    import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs'
    import { join } from 'node:path'
    for (const stream of [process.stdin,process.stdout,process.stderr]) {
      Object.defineProperty(stream,'isTTY',{value:true})
    }
    globalThis.fetch = async () => Response.json({name:'@inhai/cli',version:'0.2.10'})
    child.spawn = (bin,args,options) => {
      const npm = args.includes('install')
      appendFileSync(${JSON.stringify(log)},JSON.stringify({
        args,npm,shell:options.shell,skip:options.env?.INHAI_NO_UPDATE_CHECK
      })+'\\n')
      const child = new EventEmitter()
      if (npm && !+process.env.NPM_EXIT) {
        const dest = args.includes('--global') ? ${JSON.stringify(dir)} : join(options.cwd,'node_modules/@inhai/cli')
        mkdirSync(dest,{recursive:true})
        writeFileSync(join(dest,'package.json'),JSON.stringify({name:'@inhai/cli',version:'0.2.10'}))
      }
      queueMicrotask(() => child.emit('exit',npm ? +process.env.NPM_EXIT : 7))
      return child
    }
    syncBuiltinESMExports()
  `)
  function run(input, { npm=0, ci='', args=['add','writing'] }={}) {
    writeFileSync(log,'')
    const result = spawnSync(process.execPath,['--import',pathToFileURL(mock).href,entry,...args],{
      cwd:project,encoding:'utf8',input,timeout:5000,
      env:{HOME:root,USERPROFILE:root,TMPDIR:root,TEMP:root,TMP:root,NO_COLOR:'1',CI:ci,NPM_EXIT:String(npm)}
    })
    assert.ifError(result.error)
    const calls=readFileSync(log,'utf8').trim().split('\n').filter(Boolean).map(line=>JSON.parse(line))
    const wrote = existsSync(join(project,'.agents/skills/inhai-writing/SKILL.md'))
    return {...result,calls,wrote}
  }
  return { run, prefix }
}

test('default, negative and unrecognized answers continue the current command without upgrading', t=>{
  const {run}=fixture(t)
  for (const answer of ['\n','n\n','maybe\n']) {
    const result=run(answer)
    assert.equal(result.status,0,result.stderr)
    assert.match(result.stderr,/\[y\/N\]/)
    assert.deepEqual(result.calls,[])
    assert.equal(result.wrote,true)
  }
})

for (const global of [true,false]) {
  test(global ? 'confirmed update targets the exact global prefix' : 'temporary launch never installs globally', t=>{
    const {run,prefix}=fixture(t,global)
    const result=run('y\n')
    // The simulated new CLI fails. Its status must propagate without replaying add.
    assert.equal(result.status,7,result.stderr)
    assert.equal(result.wrote,false)
    assert.equal(result.calls.length,2)
    const [npm,next]=result.calls
    assert.ok(npm.npm && !next.npm)
    assert.ok(npm.args.includes('--ignore-scripts') && npm.args.includes('--engine-strict'))
    assert.ok(npm.args.includes('@inhai/cli@0.2.10'))
    assert.equal(npm.args.includes('--global'),global)
    const dest=npm.args[npm.args.indexOf('--prefix')+1]
    if (global) assert.equal(dest,realpathSync(prefix))
    else assert.ok(!existsSync(dest))
    assert.equal(npm.shell,false)
    assert.equal(next.shell,false)
    assert.equal(next.skip,'1')
    assert.deepEqual(next.args.slice(1),['add','writing'])
  })
}

test('Ctrl+C cancels the requested action, while npm errors allow it to proceed',t=>{
  const {run}=fixture(t)
  for (const result of [run('\x03'),run('y\n',{npm:130})]) {
    assert.equal(result.status,130,result.stderr)
    assert.equal(result.wrote,false)
  }
  const failed=run('yes\n',{npm:1})
  assert.equal(failed.status,0,failed.stderr)
  assert.match(failed.stderr,/升级未完成/)
  assert.match(failed.stderr,/--prefix '.*custom prefix'/)
  assert.equal(failed.wrote,true)
})

test('CI and dry run never install a new CLI even with affirmative terminal input',t=>{
  const {run}=fixture(t)
  for (const result of [run('yes\n',{ci:'true',args:['--help']}),run('y\n',{args:['add','writing','--dry-run']})]) {
    assert.equal(result.status,0,result.stderr)
    assert.equal(result.wrote,false)
    assert.equal(result.calls.length,0)
    assert.doesNotMatch(result.stderr,/\[y\/N\]/)
  }
})
