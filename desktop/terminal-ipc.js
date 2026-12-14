import { ipcMain } from 'electron'
import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const maxTerminals = 10

function defaultShell() {
  if (process.platform !== 'win32') return process.env.SHELL || '/bin/sh'
  const candidates = [
    ...[process.env.ProgramFiles, process.env.ProgramW6432].filter(Boolean).map(folder => path.join(folder, 'PowerShell', '7', 'pwsh.exe')),
    path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  ]
  return candidates.find(existsSync)
}

const validSize = ({ cols, rows }) =>
  Number.isInteger(cols) && cols >= 2 && cols <= 500 &&
  Number.isInteger(rows) && rows >= 1 && rows <= 300

export function registerTerminalIpc(authorizeWorkspace) {
  const windows = new WeakMap()

  const close = (sessions, id) => {
    const session = sessions?.get(id)
    if (!session) return
    sessions.delete(id)
    session.dispose()
    try { session.pty.kill() } catch {}
  }

  const getSessions = sender => {
    if (windows.has(sender)) return windows.get(sender)
    const sessions = new Map()
    windows.set(sender, sessions)
    const cleanup = () => {
      for (const id of sessions.keys()) close(sessions, id)
    }
    sender.on('render-process-gone', cleanup)
    sender.once('destroyed', cleanup)
    sender.on('did-start-navigation', details => {
      if (details.isMainFrame && !details.isSameDocument) cleanup()
    })
    return sessions
  }

  ipcMain.handle('terminal:start', (event, payload = {}) => {
    const { id, workspace, cols, rows } = payload
    const sender = event.sender
    if (event.senderFrame !== sender.mainFrame || typeof id !== 'string' ||
        !/^[\da-f-]{36}$/i.test(id) || !validSize(payload)) {
      throw new Error('无效的终端参数')
    }
    const sessions = getSessions(sender)
    if (sessions.has(id) || sessions.size >= maxTerminals) throw new Error('最多打开 10 个终端')

    const cwd = workspace ? authorizeWorkspace(sender.id, workspace) : os.homedir()
    const shell = defaultShell()
    if (!shell) throw new Error('找不到 PowerShell')
    const { spawn } = require('node-pty')
    const windowsShell = process.platform === 'win32'
    const args = windowsShell ? ['-NoLogo', '-NoProfile'] : []
    const pty = spawn(shell, args, {
      name: 'xterm-256color',
      cwd,
      cols,
      rows,
      env: { ...process.env },
      useConptyDll: windowsShell
    })
    const notify = payload => {
      if (!sender.isDestroyed()) sender.send('terminal:event', { id, ...payload })
    }
    const output = pty.onData(data => notify({ data }))
    const exit = pty.onExit(({ exitCode }) => {
      sessions.delete(id)
      dispose()
      notify({ exitCode })
    })
    const dispose = () => {
      output.dispose()
      exit.dispose()
    }
    sessions.set(id, { pty, dispose })
    return { title: windowsShell ? 'PowerShell' : path.basename(shell), cwd }
  })

  const onTerminal = (action, handle) => {
    ipcMain.on(`terminal:${action}`, (event, payload = {}) => {
      if (event.senderFrame !== event.sender.mainFrame) return
      const sessions = windows.get(event.sender)
      const session = sessions?.get(payload.id)
      if (!session) return
      try { handle(session.pty, payload, sessions) } catch {}
    })
  }

  onTerminal('write', (pty, { data }) => {
    if (typeof data === 'string' && data.length <= 1024 * 1024) pty.write(data)
  })
  onTerminal('resize', (pty, size) => {
    if (validSize(size)) pty.resize(size.cols, size.rows)
  })
  onTerminal('close', (_pty, { id }, sessions) => close(sessions, id))
}
