import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { validateRegistry, registryURL } from '../src/registry.js'

const cli = fileURLToPath(new URL('../bin/inhai.js', import.meta.url))
const id = 'story-editor'
const alias = 'story'
const read = path => readFileSync(path, 'utf8')
const versions = [
  {'SKILL.md':'第一版', 'references/part/one.md':'示例一', 'references/old.md':'旧示例'},
  {'SKILL.md':'第二版', 'references/part/one.md':'示例一', 'references/new.md':'新示例'}
]

function registry(index) {
  const revision = String(index).repeat(40)
  const files = Object.fromEntries(Object.entries(versions[index]).map(([path,value]) =>
    [path, createHash('sha256').update(value).digest('hex')]))
  return { schema:'inhai-skills-v1', revision, items:[{
    name:id, id, alias, title:'故事编辑', description:'整理故事分镜',
    example:'把文字变成分镜', revision, files
  }] }
}

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'inhai-registry-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const cwd = join(root, 'project')
  mkdirSync(cwd)
  const stub = join(root, 'fetch.mjs')
  const catalog = join(root, 'registry.json')
  const requests = join(root, 'requests')
  writeFileSync(stub, `
    import { appendFileSync, readFileSync } from 'node:fs'
    const files = ${JSON.stringify(versions)}
    globalThis.fetch = async (url, options) => {
      if (url === 'https://registry.npmjs.org/@inhai%2fcli/latest') return Response.json({name:'@inhai/cli',version:'0.0.0'})
      appendFileSync(${JSON.stringify(requests)}, url + '\\n')
      if (process.env.UNAVAILABLE || options.redirect !== 'error') throw new Error('Unavailable')
      if (url === ${JSON.stringify(registryURL)}) return new Response(readFileSync(${JSON.stringify(catalog)}))
      const prefix = 'https://raw.githubusercontent.com/inhai-wiki/skills/' + process.env.REVISION + '/skills/${id}/'
      if (!url.startsWith(prefix)) throw new Error('Unexpected request')
      const name = url.slice(prefix.length)
      const text = files[process.env.REVISION[0]][name]
      if (!text) throw new Error('Unexpected file')
      return new Response(process.env.CORRUPT === name ? 'wrong' : text)
    }
  `)
  function run(args, {v=0,fail=false,unavailable=false,corrupt='',data=registry(v)}={}) {
    writeFileSync(catalog, JSON.stringify(data))
    writeFileSync(requests, '')
    const result = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, cli, ...args.split(' '), '--json'], {
      cwd, encoding:'utf8', timeout:5000, input:'',
      env:{ HOME:root, USERPROFILE:root, REVISION:data.revision, UNAVAILABLE:unavailable?'1':'', CORRUPT:corrupt }
    })
    assert.ifError(result.error)
    assert.equal(result.status, fail ? 1 : 0, result.stderr || result.stdout)
    assert.equal(fail ? result.stdout : result.stderr, '')
    return JSON.parse(fail ? result.stderr : result.stdout)
  }
  return { root, cwd, run, requests, dir:join(cwd, '.agents','skills',id) }
}

test('search and show discover new entries, search stays local and built-ins work offline', t => {
  const {run,cwd,requests} = fixture(t)
  assert.deepEqual(run('list').items.map(item=>item.id),['writing','context',id])
  assert.deepEqual(run('search 分镜').items.map(item=>item.id), [id])
  assert.equal(read(requests), registryURL+'\n')
  assert.equal(run('search STORY').items[0].id,id)
  assert.equal(run('show story').content, versions[0]['SKILL.md'])
  assert.equal(run('show context').item.id,'context')
  assert.equal(read(requests),'')
  assert.equal(run('search 动画',{unavailable:true}).registry,'offline')
  assert.equal(run('search 动画 --offline').registry,'offline')
  assert.equal(read(requests),'')
  for (const args of ['show animation', 'add animation', 'update --apply']) {
    run(args+' --offline',{fail:true})
    assert.equal(read(requests),'')
  }
  assert.equal(run('add story --dry-run').status,'would-add')
  assert.deepEqual(readdirSync(cwd),[])
  run('search',{fail:true})
  run('add story --apply',{fail:true})
  run('update',{unavailable:true,fail:true})
  assert.deepEqual(readdirSync(cwd),[])
})

test('update defaults to preview and applies only verified differences, removal uses local receipt', t => {
  const {run,dir,requests}=fixture(t)
  run('add story')
  const note=join(dir,'note.txt')
  writeFileSync(note,'personal')
  assert.equal(run('update').items[0].status,'unchanged')
  for (const args of ['update','update story','update story --apply --dry-run']) {
    const result=run(args,{v:1})
    assert.equal(result.dryRun,true)
    assert.equal(result.items[0].status,'would-update')
    assert.equal(read(requests),registryURL+'\n')
    assert.equal(read(join(dir,'SKILL.md')),versions[0]['SKILL.md'])
  }
  run('update story --apply',{v:1,fail:true,corrupt:'references/new.md'})
  assert.equal(read(join(dir,'SKILL.md')),versions[0]['SKILL.md'])
  assert.equal(run('update story --apply',{v:1}).items[0].status,'updated')
  assert.ok(!read(requests).includes('references/part/one.md'))
  assert.ok(!existsSync(join(dir,'references/old.md')))
  for (const [name,text] of Object.entries(versions[1])) assert.equal(read(join(dir,name)),text)
  assert.equal(run('update --apply',{v:1}).items[0].status,'unchanged')
  assert.equal(read(note),'personal')
  assert.equal(run('remove story',{unavailable:true}).status,'removed')
  assert.equal(read(requests),'')
  assert.deepEqual(readdirSync(dir),['note.txt'])
})

test('update respects agent and preserves local edits, missing files and untracked conflicts', t=>{
  const {run,cwd}=fixture(t)
  assert.deepEqual(run('update').items,[])
  run('update story --apply',{v:1,fail:true})
  run('add story --agent claude')
  assert.deepEqual(run('update --apply',{v:1}).items,[])
  const dir=join(cwd,'.claude','skills',id)
  const old=join(dir,'references/old.md')
  const first=join(dir,'SKILL.md')
  const update=()=>run('update --apply --agent claude',{v:1,fail:true})
  writeFileSync(old,'custom')
  update()
  assert.equal(read(old),'custom')
  rmSync(old)
  update()
  assert.ok(!existsSync(old))
  writeFileSync(old,versions[0]['references/old.md'])
  const next=join(dir,'references/new.md')
  writeFileSync(next,'local note')
  update()
  assert.equal(read(next),'local note')
  assert.equal(read(first),versions[0]['SKILL.md'])
  rmSync(next)
  assert.equal(run('update --apply --agent claude',{v:1}).items[0].status,'updated')
})

test('an update stops at nested symlinks and malformed receipts',t=>{
  const {run,root,dir}=fixture(t)
  run('add story')
  const ref=join(dir,'references/part')
  rmSync(ref,{recursive:true})
  symlinkSync(root,ref,'junction')
  run('update story --apply',{v:1,fail:true})
  assert.equal(read(join(dir,'SKILL.md')),versions[0]['SKILL.md'])
  writeFileSync(join(dir,'.inhai-install.json'),'{}')
  run('update story --apply',{v:1,fail:true})
  run('remove story',{fail:true})
  assert.equal(read(join(dir,'SKILL.md')),versions[0]['SKILL.md'])
})

test('catalog rejects unsafe inputs while supporting optional aliases and per-skill revisions',t=>{
  const data=registry(0)
  const [entry]=data.items
  const validate=changes=>validateRegistry({...data,items:[{...entry,...changes}]})
  assert.equal(validate({alias:undefined,revision:undefined})[0].alias,id)
  assert.throws(()=>validateRegistry({...data,items:[entry,entry]}))
  for (const changes of [
    {alias:'context'}, {alias:'inhai-writing'}, {name:'../outside'}, {id:'aux',name:'aux'},
    {revision:'latest'}, {title:'\x1b[33m'}, {files:{}}, {files:{'SKILL.md':'abc'}}
  ]) assert.throws(()=>validate(changes))
  for (const path of ['references/../.env','references/a/skill.md','metadata.json','cases/x.json',
    'scripts/test.sh', '/SKILL.md', 'agents/other.yaml', 'references/com2.md', 'references\\test.md']) {
    assert.throws(()=>validate({files:{...entry.files,[path]:'a'.repeat(64)}}))
  }
  const {run,cwd}=fixture(t)
  run('add story',{fail:true,data:{...data,schema:'corrupt'}})
  assert.deepEqual(readdirSync(cwd),[])
})
