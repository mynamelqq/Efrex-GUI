import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { sendAgent, startAgent, commandAgent, stopAgent, loadHistory } from './desktop-agent.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const selectedPaths = new Map()
const selectedWorkspaces = new Map()
const historySessions = new Map()

const createWindow = () => {
  const win = new BrowserWindow({
    width: 1400,
    height: 850,
    minWidth: 1280,
    minHeight: 760,
    backgroundColor: '#f3efe7',
    frame: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs')
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', event => event.preventDefault())
  win.webContents.once('destroyed', () => { selectedPaths.delete(win.webContents.id); selectedWorkspaces.delete(win.webContents.id); historySessions.delete(win.webContents.id) })
  if (process.env.NODE_ENV === 'development') win.webContents.openDevTools()
  if (process.env.NODE_ENV === 'development') {
    win.loadURL('http://localhost:5173')
  } else {
    win.loadFile(path.join(__dirname, 'dist', 'index.html'))
  }
}

app.whenReady().then(() => {
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

ipcMain.handle('window:is-maximized', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  return win?.isMaximized() ?? false
})

ipcMain.handle('window:minimize', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.minimize()
})

ipcMain.handle('window:toggle-maximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win) {
    return false
  }

  if (win.isMaximized()) {
    win.unmaximize()
    return false
  }

  win.maximize()
  return true
})

ipcMain.handle('window:close', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.close()
})
ipcMain.handle('link:open-external', async (_event, value) => {
  if (typeof value !== 'string') return false
  let url
  try { url = new URL(value) } catch { return false }
  if (!['https:', 'http:'].includes(url.protocol)) return false
  await shell.openExternal(url.href)
  return true
})
ipcMain.handle('agent:send', (event, payload) => {
  if (typeof payload?.text !== 'string' || !payload.text.trim() || payload.text.length > 50000) throw new Error('无效的任务描述')
  if (typeof payload.workspace !== 'string' || !selectedWorkspaces.get(event.sender.id)?.has(path.resolve(payload.workspace))) throw new Error('请先选择工作目录')
  const authorized = selectedPaths.get(event.sender.id)
  if (payload.attachments && (!Array.isArray(payload.attachments) || payload.attachments.some(filePath => typeof filePath !== 'string' || !authorized?.has(path.resolve(filePath))))) throw new Error('附件路径未经过文件选择器授权')
  return sendAgent(event.sender, payload.text, payload.workspace, payload.attachments || [])
})
ipcMain.handle('agent:start', (event, payload = {}) => {
  const workspace = payload?.workspace
  if (typeof workspace !== 'string' || !selectedWorkspaces.get(event.sender.id)?.has(path.resolve(workspace))) throw new Error('请先选择工作目录')
  return startAgent(event.sender, workspace)
})
ipcMain.handle('agent:cancel', event => commandAgent(event.sender.id, 'cancel'))
ipcMain.handle('agent:clear', event => commandAgent(event.sender.id, 'clear'))
ipcMain.handle('agent:history', async event => {
  const sessions = await loadHistory()
  historySessions.set(event.sender.id, new Map(sessions.map(session => [session.id, path.resolve(session.workspace)])))
  return sessions
})
ipcMain.handle('agent:resume', async (event, payload = {}) => {
  const { workspace, sessionId } = payload
  if (typeof workspace !== 'string') throw new Error('请先选择工作目录')
  const resolved = path.resolve(workspace)
  const selected = selectedWorkspaces.get(event.sender.id)?.has(resolved)
  const indexed = typeof sessionId === 'string' && historySessions.get(event.sender.id)?.get(sessionId) === resolved
  if (!selected && !indexed) throw new Error('请先选择工作目录')
  if (indexed) {
    const workspaces = selectedWorkspaces.get(event.sender.id) || new Set()
    workspaces.add(resolved)
    selectedWorkspaces.set(event.sender.id, workspaces)
  }
  await startAgent(event.sender, workspace)
  commandAgent(event.sender.id, 'resume', { sessionId }, workspace)
})
ipcMain.handle('agent:stop', event => stopAgent(event.sender.id))
ipcMain.handle('agent:permission', (event, value) => {
  if (typeof value?.id !== 'string' || typeof value.allowed !== 'boolean') return
  commandAgent(event.sender.id, 'permission', value)
})
ipcMain.handle('agent:answer', (event, value) => {
  if (typeof value?.id !== 'string' || (value.answers !== null && typeof value.answers !== 'object')) return
  commandAgent(event.sender.id, 'answer', value)
})
ipcMain.handle('agent:settings:read', async (event, payload = {}) => {
  const workspace = payload?.workspace
  if (typeof workspace !== 'string' || !selectedWorkspaces.get(event.sender.id)?.has(path.resolve(workspace))) throw new Error('请先选择工作目录')
  await startAgent(event.sender, workspace)
  commandAgent(event.sender.id, 'get_settings', {}, workspace)
})
ipcMain.handle('agent:settings:save', async (event, payload = {}) => {
  const { workspace, provider, model, baseUrl, apiKey } = payload
  if (typeof workspace !== 'string' || !selectedWorkspaces.get(event.sender.id)?.has(path.resolve(workspace))) throw new Error('请先选择工作目录')
  if (!['openai', 'anthropic'].includes(provider) || typeof model !== 'string' || typeof baseUrl !== 'string' || typeof apiKey !== 'string') throw new Error('无效的连接设置')
  await startAgent(event.sender, workspace)
  commandAgent(event.sender.id, 'save_settings', { value: { provider, model, baseUrl, apiKey } }, workspace)
})
ipcMain.handle('dialog:pick-attachment', async (event, type) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  const isFolder = type === 'folder'
  const result = await dialog.showOpenDialog(win, {
    title: isFolder ? '选择文件夹' : '选择文件',
    properties: isFolder ? ['openDirectory'] : ['openFile', 'multiSelections']
  })

  if (!result.canceled) {
    const selected = selectedPaths.get(event.sender.id) || new Set()
    result.filePaths.forEach(filePath => selected.add(path.resolve(filePath)))
    selectedPaths.set(event.sender.id, selected)
    if (isFolder) {
      const workspaces = selectedWorkspaces.get(event.sender.id) || new Set()
      result.filePaths.forEach(filePath => workspaces.add(path.resolve(filePath)))
      selectedWorkspaces.set(event.sender.id, workspaces)
    }
  }

  return result.canceled ? [] : result.filePaths
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
