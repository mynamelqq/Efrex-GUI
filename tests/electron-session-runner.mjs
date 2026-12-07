import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const electron = require('electron')
async function run(script, environment = {}) {
  let output = ''
  const child = spawn(electron, [script], { windowsHide: true, env: { ...process.env, ...environment }, stdio: ['ignore', 'pipe', 'pipe'] })
  child.stdout.on('data', chunk => { output += chunk; process.stdout.write(chunk) })
  child.stderr.on('data', chunk => process.stderr.write(chunk))
  const code = await new Promise((resolve, reject) => { child.once('exit', resolve); child.once('error', reject) })
  if (code !== 0) throw new Error(`Electron smoke failed (${code})`)
  return output
}
const output = await run('tests/electron-session-smoke.mjs', { EFREX_SMOKE_HOLD: '' })
const profile = output.match(/SMOKE_PROFILE=([^\r\n]+)/)?.[1]
if (!profile) throw new Error('Smoke profile was not produced')
await run('tests/electron-draft-restart.mjs', { EFREX_SMOKE_PROFILE: profile })
