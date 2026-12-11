import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function workerCommand() {
  const filename = process.platform === 'win32' ? 'desktop-worker.exe' : 'desktop-worker'
  //直接把bun编译的可执行文件放在agent-worker目录下，windows下是.exe
  const override = process.env.EFREX_WORKER_PATH
  if (override) {
    if (!existsSync(override)) throw new Error(`找不到指定的工作进程：${override}`)
    return [override, []]
  }
  const packaged = process.resourcesPath && path.join(process.resourcesPath, 'agent-worker', filename)
  if (packaged && existsSync(packaged)) return [packaged, []]
  let bun = process.env.EFREX_BUN_PATH
  if (!bun && process.platform !== 'win32') bun = 'bun'
  if (!bun) {
    for (const directory of (process.env.Path || process.env.PATH || '').split(path.delimiter)) {
      bun = [path.join(directory, 'bun.exe'), path.join(directory, 'node_modules', 'bun', 'bin', 'bun.exe')].find(existsSync)
      if (bun) break
    }
  }
  if (bun) return [bun, [path.join(root, 'agent', 'desktop', 'worker.ts')]]
  const compiled = path.join(root, 'agent', 'dist', 'package', filename)
  if (existsSync(compiled)) return [compiled, []]
  throw new Error('未找到 Bun，请安装 Bun 或设置 EFREX_BUN_PATH')
}

export function createWorkerTransport(session, onEvent, onExit) {
  const [executable, args] = workerCommand()
  const child = spawn(executable, args, {
    cwd: session.workspace, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, EFREX_DESKTOP_SESSION_ID: session.id }
  })
  const pending = new Map()
  let resolveReady
  let rejectReady
  let stopped = false
  let exited = false
  let buffer = ''
  let stderr = ''
  const ready = new Promise((resolve, reject) => { resolveReady = resolve; rejectReady = reject })
  const readyTimer = setTimeout(() => rejectReady(new Error('Agent 启动超时')), 60000)
  readyTimer.unref?.()
  // A process can fail before its caller starts awaiting readiness.
  ready.catch(() => {})
  const exit = new Promise(resolve => {
    child.once('close', code => {
      exited = true
      clearTimeout(readyTimer)
      const error = new Error(`Agent exited (${code})${stderr ? `: ${stderr}` : ''}`)
      rejectReady(error)
      for (const request of pending.values()) request.reject(error)
      pending.clear()
      if (!stopped) onExit(error)
      resolve()
    })
  })
  child.once('error', error => {
    clearTimeout(readyTimer)
    rejectReady(error)
  })
  child.stdin.on('error', error => {
    for (const request of pending.values()) request.reject(error)
    pending.clear()
  })
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000) })
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', chunk => {
    buffer += chunk
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop() || ''
    for (const line of lines) {
      if (!line || stopped) continue
      let event
      try { event = JSON.parse(line) } catch { continue }
      if (event.type === 'ready') { clearTimeout(readyTimer); resolveReady(event) }
      if (event.type === 'ack' && pending.has(event.requestId)) {
        const request = pending.get(event.requestId)
        pending.delete(event.requestId)
        if (event.error) request.reject(new Error(event.error))
        else request.resolve(event)
        continue
      }
      onEvent(event)
    }
  })
  const write = command => {
    if (stopped || exited || !child.stdin.writable) throw new Error('Agent 已停止')
    child.stdin.write(`${JSON.stringify(command)}\n`)
  }
  return {
    child, ready,
    command(type, payload = {}) {
      const requestId = randomUUID()
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId)
          reject(new Error(`Agent ${type} 超时`))
        }, 60000)
        pending.set(requestId, {
          resolve: value => { clearTimeout(timer); resolve(value) },
          reject: error => { clearTimeout(timer); reject(error) }
        })
        try { write({ type, ...payload, requestId }) }
        catch (error) { pending.get(requestId).reject(error); pending.delete(requestId) }
      })
    },
    async stop() {
      if (stopped) return exit
      stopped = true
      clearTimeout(readyTimer)
      rejectReady(new Error('Agent stopped'))
      for (const request of pending.values()) request.reject(new Error('Agent stopped'))
      pending.clear()
      // Kill only this worker's tree, including shell and MCP children.
      if (!exited && child.pid) {
        if (process.platform === 'win32') {
          await new Promise(resolve => {
            const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
            killer.once('error', () => { child.kill(); resolve() })
            killer.once('exit', resolve)
          })
        } else child.kill('SIGKILL')
      }
      let timer
      try {
        await Promise.race([exit, new Promise(resolve => { timer = setTimeout(resolve, 2000) })])
      } finally { clearTimeout(timer) }
    }
  }
}
