import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(fileURLToPath(import.meta.url))
const workers = new Map()
const registeredContents = new WeakSet()

function bunExecutable() {
  if (process.env.EFREX_BUN_PATH) return process.env.EFREX_BUN_PATH
  if (process.platform !== 'win32') return 'bun'
  for (const directory of (process.env.Path || process.env.PATH || '').split(path.delimiter)) {
    for (const candidate of [path.join(directory, 'bun.exe'), path.join(directory, 'node_modules', 'bun', 'bin', 'bun.exe')]) {
      if (existsSync(candidate)) return candidate
    }
  }
  throw new Error('未找到 Bun 可执行文件。请安装 Bun 或设置 EFREX_BUN_PATH。')
}

function workerCommand() {
  const filename = process.platform === 'win32' ? 'desktop-worker.exe' : 'desktop-worker'
  const override = process.env.EFREX_WORKER_PATH
  if (override) {
    if (!existsSync(override)) throw new Error(`找不到指定的工作进程：${override}`)
    return { executable: override, args: [] }
  }
  const packaged = process.resourcesPath && path.join(process.resourcesPath, 'agent-worker', filename)
  if (packaged && existsSync(packaged)) return { executable: packaged, args: [] }
  try {
    return { executable: bunExecutable(), args: [path.join(root, 'agent', 'desktop', 'worker.ts')] }
  } catch (error) {
    const localCompiled = path.join(root, 'agent', 'dist', 'package', filename)
    if (existsSync(localCompiled)) return { executable: localCompiled, args: [] }
    throw error
  }
}

export function startAgent(webContents, workspace) {
  const existing = workers.get(webContents.id)
  const selectedWorkspace = workspace || existing?.workspace || process.cwd()
  if (existing?.workspace === selectedWorkspace) return existing.ready
  if (existing) stopAgent(webContents.id)
  const { executable, args } = workerCommand()
  const child = spawn(executable, args, { cwd: selectedWorkspace, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  let resolveReady
  let rejectReady
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
  const worker = { child, ready, rejectReady, workspace: selectedWorkspace }
  workers.set(webContents.id, worker)
  let buffer = ''
  let stderr = ''
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000) })
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    buffer += chunk
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (!line) continue
      if (workers.get(webContents.id) !== worker) continue
      try {
        const event = JSON.parse(line)
        if (event.type === 'ready') resolveReady(event)
        if (!webContents.isDestroyed()) webContents.send('agent:event', event)
      } catch (error) {
        if (!webContents.isDestroyed()) webContents.send('agent:event', { type: 'error', message: error.message })
      }
    }
  })
  child.once('error', error => {
    if (workers.get(webContents.id) === worker) workers.delete(webContents.id)
    rejectReady(error)
  })
  child.once('exit', code => {
    if (workers.get(webContents.id) !== worker) return
    workers.delete(webContents.id)
    rejectReady(new Error(`Agent exited (${code})${stderr ? `: ${stderr}` : ''}`))
    if (!webContents.isDestroyed()) webContents.send('agent:event', { type: 'exit', code })
  })
  if (!registeredContents.has(webContents)) {
    registeredContents.add(webContents)
    webContents.once('destroyed', () => stopAgent(webContents.id))
  }
  return ready
}

export async function sendAgent(webContents, text, workspace, attachments = []) {
  const selectedWorkspace = workspace || workers.get(webContents.id)?.workspace || process.cwd()
  const ready = startAgent(webContents, selectedWorkspace)
  await ready
  const worker = workers.get(webContents.id)
  if (!worker || worker.ready !== ready || worker.workspace !== selectedWorkspace) throw new Error('工作目录已切换，请重新发送')
  worker.child.stdin.write(`${JSON.stringify({ type: 'send', text, attachments })}\n`)
}

export function commandAgent(id, type, payload = {}, workspace) {
  const worker = workers.get(id)
  if (workspace && worker?.workspace !== workspace) throw new Error('工作目录已切换，请重试')
  worker?.child.stdin.write(`${JSON.stringify({ type, ...payload })}\n`)
}

export function stopAgent(id) {
  const worker = workers.get(id)
  if (!worker) return Promise.resolve()
  const exited = worker.child.exitCode !== null
    ? Promise.resolve()
    : new Promise(resolve => worker.child.once('exit', resolve))
  worker.rejectReady(new Error('Agent stopped'))
  worker.child.kill()
  workers.delete(id)
  return exited
}

export function loadHistory() {
  const { executable, args } = workerCommand()
  return new Promise((resolve, reject) => {
    const child = spawn(executable, [...args, '--history'], { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { stdout += chunk })
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000) })
    child.once('error', reject)
    child.once('exit', code => {
      if (code !== 0) return reject(new Error(stderr || `历史记录加载失败 (${code})`))
      try {
        const history = stdout.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line)).find(event => event.type === 'history')
        resolve(history?.sessions || [])
      } catch (error) { reject(error) }
    })
  })
}
