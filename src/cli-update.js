import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { fetchBytes } from './registry.js'

const registry = 'https://registry.npmjs.org/'
const latestURL = registry + '@inhai%2fcli/latest'
const packageRoot = fileURLToPath(new URL('..', import.meta.url))
const windows = process.platform === 'win32'

// Only compare stable npm releases. An arbitrary registry string must never reach npm.
function stableParts(value) {
  if (typeof value !== 'string' || !/^(0|[1-9]\d{0,15})\.(0|[1-9]\d{0,15})\.(0|[1-9]\d{0,15})$/.test(value)) return
  const parts = value.split('.').map(Number)
  if (parts.every(Number.isSafeInteger)) return parts
}

export function newerRelease(current, latest) {
  const a = stableParts(current)
  const b = stableParts(latest)
  if (!a || !b) return false
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return b[i] > a[i]
  }
  return false
}

// npm's configured prefix may differ from the installation that launched this process.
export function globalPrefix(root = packageRoot) {
  const modules = resolve(root, '../..')
  const prefix = resolve(modules, windows ? '..' : '../..')
  const expected = join(prefix, windows ? '' : 'lib', 'node_modules', '@inhai', 'cli')
  if (expected !== resolve(root) || /[\x00-\x1f\x7f]/.test(prefix)) return
  try {
    if (windows) {
      const shim = readFileSync(join(prefix,'inhai.cmd'),'utf8')
      if (shim.includes('node_modules\\@inhai\\cli\\bin\\inhai.js')) return prefix
    } else if (realpathSync(join(prefix,'bin/inhai')) === realpathSync(join(root,'bin/inhai.js'))) {
      return prefix
    }
  } catch { /* No matching npm global launcher. */ }
}

// A CLI invocation makes one bounded request. Fail open on slow or unavailable networks.
export async function checkCliUpdate(current) {
  try {
    const bytes = await fetchBytes(latestURL, 2800, 'application/json')
    const { name, version: latest } = JSON.parse(bytes.toString('utf8'))
    if (name !== '@inhai/cli' || !newerRelease(current, latest)) return
    const spec = `@inhai/cli@${latest}`
    const prefix = globalPrefix()
    // The manual command targets the same prefix, including spaces (POSIX shell or PowerShell).
    const quoted = prefix?.replaceAll("'", windows ? "''" : "'\"'\"'")
    const command = prefix
      ? `npm install -g ${spec} --prefix '${quoted}' --ignore-scripts --engine-strict --@inhai:registry=${registry}`
      : `npx --ignore-scripts --@inhai:registry=${registry} ${spec}`
    return { current, latest, command }
  } catch { /* Checking the CLI must not prevent the requested command. */ }
}

async function ask(question) {
  const rl = createInterface({input:process.stdin, output:process.stderr})
  const abort = new AbortController()
  rl.once('SIGINT', () => abort.abort())
  rl.once('close', () => abort.abort())
  try {
    const answer = await rl.question(question, {signal:abort.signal})
    return /^(y|yes|是|确认)$/i.test(answer.trim())
  } catch (error) {
    if (error.name === 'AbortError') return null
    throw error
  } finally { rl.close() }
}

function run(executable, args, options) {
  return new Promise((resolveExit, reject) => {
    const child = spawn(executable, args, {shell:false, ...options})
    child.once('error', reject)
    child.once('exit', (code, signal) => resolveExit(code ?? (signal === 'SIGINT' ? 130 : 1)))
  })
}

async function install(latest, prefix, temp) {
  const npm = join(dirname(process.execPath), windows ? '' : '../lib', 'node_modules/npm/bin/npm-cli.js')
  const args = ['install', prefix ? '--global' : '--global=false', '--prefix', prefix ?? temp,
    '--registry='+registry, '--@inhai:registry='+registry, '--ignore-scripts', '--no-audit',
    '--engine-strict', '--no-update-notifier', '--no-fund', '--no-save', '--no-package-lock', '--fetch-retries=1', '--fetch-timeout=15000',
    '@inhai/cli@'+latest]
  const options = {cwd:temp, stdio:['ignore','ignore','inherit']}
  const code = existsSync(npm) ? await run(process.execPath,[npm,...args],options)
    : await run('npm',args,options)
  if (code === 130) return null
  if (code !== 0) throw new Error('npm install failed')
  const dir = prefix ? packageRoot : join(temp,'node_modules/@inhai/cli')
  const pkg = JSON.parse(readFileSync(join(dir,'package.json'),'utf8'))
  if (pkg.name !== '@inhai/cli' || pkg.version !== latest) throw new Error('Unexpected installed version')
  return join(dir,'bin/inhai.js')
}

// Return an exit code only if the invocation was cancelled or handed to a new process.
export async function offerCliUpdate(update, argv, dryRun) {
  const { stdin, stdout, stderr, env } = process
  const { current, latest, command } = update
  const notice = `发现新版 @inhai/cli  ${current} → ${latest}`
  if (dryRun || !stdin.isTTY || !stdout.isTTY || !stderr.isTTY || (env.CI && env.CI !== 'false')) {
    console.error(`${notice}\n${command}`)
    return
  }
  const prefix = globalPrefix()
  const question = prefix ? '现在升级全局 CLI 并继续吗？' : '用新版运行本次命令吗？不会改动全局安装和项目依赖。'
  const confirmed = await ask(`${notice}\n${question} [y/N] `)
  if (confirmed === null) return 130
  if (!confirmed) return

  let temp
  try {
    let entry
    try {
      temp = mkdtempSync(join(tmpdir(),'inhai-upgrade-'))
      entry = await install(latest,prefix,temp)
      if (entry === null) return 130
    } catch {
      console.error(`升级未完成，继续使用 ${current}。稍后可重试\n${command}`)
      return
    }
    console.error(prefix ? `已升级到 ${latest}` : `本次使用 ${latest}`)
    // Never retry the original command after the child starts, even if it fails.
    return await run(process.execPath, [entry, ...argv], {
      stdio:'inherit', env:{...env, INHAI_NO_UPDATE_CHECK:'1'}
    })
  } finally {
    if (temp) rmSync(temp,{recursive:true,force:true})
  }
}
