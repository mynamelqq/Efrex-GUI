import { app, BrowserWindow, clipboard, dialog, ipcMain, protocol, shell, Tray, Menu, nativeImage, Notification } from 'electron'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SessionProcessManager, canonicalWorkspace } from './desktop/session-manager.js'
import { SessionRepository } from './desktop/session-repository.js'
import { registerWorkspaceFilesIpc } from './desktop/workspace-files-ipc.js'
import { registerTerminalIpc } from './desktop/terminal-ipc.js'
import { compareSessionDates } from './src/session-order.js'
import {
  MAX_DESKTOP_IMAGE_FILE_BYTES,
  MAX_DESKTOP_PASTED_IMAGES,
  isDesktopWorkspaceTrusted,
  trustDesktopWorkspace,
  inspectDesktopAttachmentPath,
  createDesktopBranch,
  findDesktopPlan,
  loadDesktopHistory,
  loadDesktopSession,
  renameDesktopSession,
  deleteDesktopSession,
  readDesktopConnection,
  readDesktopProjectContext,
  listDesktopSkills,
  readDesktopImageFileMeta,
  saveDesktopConnection,
  validateDesktopPastedImages
} from './dist/agent-host.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const selectedPaths = new Map()
const selectedWorkspaces = new Map()
const historySessions = new Map()
let historyRevision = 0
const rememberedWorkspaces = new Set()
let repository
let tray
let quitting = false
let pendingFocus = null
const draftFlushWaiters = new Map()
// Bypass 只在本次应用运行中生效，不能从快照或历史记录自动开启。
const restoredPermissionMode = mode => mode === 'bypassPermissions' ? 'default' : mode
const manager = new SessionProcessManager({
  loadHistory: async session => {
    const history = await loadDesktopSession(session.workspace, session.id)
    return {
      ...history,
      permissionMode: restoredPermissionMode(history.permissionMode),
      model: readDesktopConnection(session.workspace).model
    }
  },
  onChange: (session, event) => {
    if (['submitted', 'status', 'done', 'cancelled', 'error', 'exit', 'session_active', 'permission_mode'].includes(event.type)) {
      repository?.checkpoint([...manager.sessions.values()]).catch(error => {
        manager.emit(session, { type: 'storage_error', message: `会话状态保存失败：${error.message}` })
      })
    }
    if (tray && ['status', 'done', 'cancelled', 'error', 'exit'].includes(event.type)) {
      let running = 0
      let waiting = 0
      for (const item of manager.sessions.values()) {
        if (item.status === 'waiting') waiting++
        if (item.status === 'starting' || item.status === 'running' || item.status === 'waiting') running++
      }
      tray.setToolTip(`Efrex · ${running} 个任务${waiting ? ` · ${waiting} 个待处理` : ''}`)
    }
    if (['permission_request', 'question_request', 'done'].includes(event.type)) {
      const visible = BrowserWindow.getAllWindows().some(win => win.isVisible() && win.isFocused())
      if (!visible && Notification.isSupported()) {
        const notification = new Notification({ title: event.type === 'done' ? '任务已完成' : '任务需要处理', body: session.title || 'Efrex' })
        notification.on('click', () => showWindow(session.sessionKey))
        notification.show()
      }
    }
  }
})
manager.subscribe(envelope => {//manager 以后产生事件时，才会执行这里  主进程向 manager 订阅事件
  //之后 manager 产生事件，才会调用这个回调；回调再遍历当时存在的窗口，用 webContents.send() 发出去  接收方是各窗口的 renderer
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.webContents.isDestroyed()) win.webContents.send('agent:event', envelope)
  }
})

const showWindow = key => {//打开应用窗口，并在提供会话 key 时定位到那个会话
  let win = BrowserWindow.getAllWindows()[0]
  if (!win) { pendingFocus = key; win = createWindow() }
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
  if (key) {
    pendingFocus = key
    if (!win.webContents.isLoading()) win.webContents.send('agent:focus', key)
  }
}

const exitApplication = async () => {
  if (quitting) return
  quitting = true
  await Promise.all(BrowserWindow.getAllWindows().map(win => new Promise(resolve => {
    const id = win.webContents.id
    const timer = setTimeout(() => { draftFlushWaiters.delete(id); resolve() }, 1500)
    draftFlushWaiters.set(id, () => { clearTimeout(timer); draftFlushWaiters.delete(id); resolve() })
    win.webContents.send('agent:flush-drafts')
  })))
  try { await repository?.checkpoint([...manager.sessions.values()]) } catch (error) { console.error('Session checkpoint failed:', error.message) }
  try { await manager.shutdown() }
  finally {
    try {
      await repository?.checkpoint([...manager.sessions.values()])
      repository?.collectAssets()
    } catch (error) { console.error('Session persistence failed:', error.message) }
    app.quit()
  }
}

const workspacesStorePath = () => path.join(app.getPath('userData'), 'workspaces.json')

const loadRememberedWorkspaces = () => {
  try {
    const raw = fs.readFileSync(workspacesStorePath(), 'utf8')
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      parsed
        .filter(item => typeof item === 'string' && item.trim())
        .forEach(item => { try { rememberedWorkspaces.add(canonicalWorkspace(item)) } catch {} })
    }
  } catch {}
}

const persistWorkspace = resolved => {//持久化工作区 ，保存到workspaces.json中，最多保存30个工作区
  if (!resolved) return
  rememberedWorkspaces.add(resolved)
  try {
    fs.writeFileSync(workspacesStorePath(), JSON.stringify([...rememberedWorkspaces].slice(-30)), 'utf8')
  } catch {}
}

const resolveWorkspaceCandidate = (senderId, workspace) => {
  if (typeof workspace !== 'string' || !workspace.trim()) throw new Error('请先选择工作目录')
  const resolved = canonicalWorkspace(workspace)
  const selected = selectedWorkspaces.get(senderId)?.has(resolved)
  const remembered = rememberedWorkspaces.has(resolved)
  const indexed = [...(historySessions.get(senderId)?.values() || [])].includes(resolved)
  const restored = [...manager.sessions.values()].some(session => session.workspace === resolved)
  if (!selected && !remembered && !indexed && !restored) throw new Error('请先选择工作目录')
  return resolved
}

const authorizeWorkspace = (senderId, workspace) => {
  const resolved = resolveWorkspaceCandidate(senderId, workspace)
  if (!isDesktopWorkspaceTrusted(resolved)) throw new Error('请先信任此项目')
  const workspaces = selectedWorkspaces.get(senderId) || new Set()
  workspaces.add(resolved)
  selectedWorkspaces.set(senderId, workspaces)
  return resolved
}

registerTerminalIpc(authorizeWorkspace)

ipcMain.handle('workspace:trust-status', (event, workspace) => {
  const resolved = resolveWorkspaceCandidate(event.sender.id, workspace)
  return { workspace: resolved, trusted: isDesktopWorkspaceTrusted(resolved) }
})
ipcMain.handle('workspace:trust', (event, workspace) => {
  const resolved = resolveWorkspaceCandidate(event.sender.id, workspace)
  trustDesktopWorkspace(resolved)
  persistWorkspace(resolved)
  return resolved
})
protocol.registerSchemesAsPrivileged([
  { scheme: 'efrex-media', privileges: { standard: true, secure: true, stream: true } }
])
const workspaceMedia = registerWorkspaceFilesIpc(ipcMain, authorizeWorkspace, shell)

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
  const contents = win.webContents
  const contentsId = contents.id
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', event => event.preventDefault())
  win.on('close', event => {
    if (!quitting) {
      event.preventDefault();
      win.webContents.send('agent:flush-drafts');
      win.hide() }
  })
  contents.once('destroyed', () => {
    selectedPaths.delete(contentsId)
    selectedWorkspaces.delete(contentsId)
    workspaceMedia.clear(contentsId)
    historySessions.delete(contentsId)
    draftFlushWaiters.get(contentsId)?.()
  })
  if (process.env.NODE_ENV === 'development') win.webContents.openDevTools()
  if (process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL)
  } else {
    win.loadFile(path.join(__dirname, 'dist', 'index.html'))
  }
  return win
}

if (!app.requestSingleInstanceLock()) app.quit()//获取应用单例锁 失败直接退出
else {
  app.on('second-instance', () => { if (app.isReady()) showWindow() })
  app.whenReady().then(() => {
    protocol.handle('efrex-media', workspaceMedia.handle)
    if (process.platform === 'win32') app.setAppUserModelId('com.efrex.code')
    loadRememberedWorkspaces()
    repository = new SessionRepository(path.join(app.getPath('userData'), 'session-state'))
    repository.drafts = repository.recoverDrafts({ decode: false })
    for (const saved of repository.sessions) {
      try {
        const session = manager.create(saved.workspace, saved.id, saved.persisted)
        Object.assign(session, { title: saved.title, date: saved.date, permissionMode: restoredPermissionMode(saved.permissionMode) || 'default' })
        if (['queued', 'starting', 'running', 'waiting'].includes(saved.status)) {
          session.status = 'interrupted'
          session.error = '上次任务已中断，可继续发送'
        }
      } catch { /* A removed workspace remains available through disk history if restored. */ }
    }
    repository.checkpoint([...manager.sessions.values()]).catch(error => console.error('Session recovery failed:', error.message))
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'desktop', 'tray.png')))
    tray.setToolTip('Efrex')
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '打开 Efrex', click: () => showWindow() },
      { label: '退出', click: () => { void exitApplication() } }
    ]))
    tray.on('double-click', () => showWindow())
    createWindow()
    app.on('activate', () => showWindow())
  })
}
app.on('before-quit', event => {
  if (!quitting) { event.preventDefault(); void exitApplication() }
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
ipcMain.handle('workspace:open-folder', async (event, workspace) => {
  const resolved = authorizeWorkspace(event.sender.id, workspace)
  const errorMessage = await shell.openPath(resolved)
  return !errorMessage
})
const targetSession = (event, payload) => {
  const session = manager.get(payload?.sessionKey)
  if (manager.deleting.has(session.sessionKey)) throw new Error('会话正在删除')
  authorizeWorkspace(event.sender.id, session.workspace)
  return session
}
ipcMain.handle('agent:create', async (event, payload = {}) => {
  if (quitting) throw new Error('应用正在退出')
  const workspace = authorizeWorkspace(event.sender.id, payload.workspace)
  const session = manager.openDraft(workspace, key => {
    const draft = repository.drafts[key]
    return !!(draft?.text || draft?.attachments?.length)
  })
  await repository.checkpoint([...manager.sessions.values()])
  return structuredClone(session)
})
ipcMain.handle('agent:load', async (event, payload) => {
  const session = targetSession(event, payload)
  return manager.load(session.sessionKey)
})
ipcMain.handle('agent:delete-session', async (event, payload) => {
  if (quitting) throw new Error('应用正在退出')
  const { sessionKey } = targetSession(event, payload)
  await manager.remove(sessionKey, deleteDesktopSession)
  historyRevision++
  for (const index of historySessions.values()) index.delete(sessionKey)
  if (pendingFocus === sessionKey) pendingFocus = null
  if (repository.selectedKey === sessionKey) repository.selectedKey = 'home'
  delete repository.drafts[sessionKey]
  await repository.checkpoint([...manager.sessions.values()])
})
ipcMain.handle('agent:rename', async (event, payload) => {
  if (quitting) throw new Error('应用正在退出')
  const session = targetSession(event, payload)
  if (!session.persisted) throw new Error('会话尚未保存，请稍后重试')
  const metadata = await renameDesktopSession(session.workspace, session.id, payload.title)
  manager.emit(session, { type: 'metadata', ...metadata })
  await repository.checkpoint([...manager.sessions.values()])
})
ipcMain.handle('agent:branch', async (event, payload) => {
  if (quitting) throw new Error('应用正在退出')
  const source = targetSession(event, payload)
  if (['queued', 'starting', 'running', 'waiting'].includes(source.status)) throw new Error('请等待当前任务完成')
  if (!source.persisted || typeof payload?.assistantUuid !== 'string') throw new Error('该消息无法创建分支')
  const metadata = await createDesktopBranch(source.workspace, source.id, payload.assistantUuid)
  const session = manager.registerHistory(metadata)
  historySessions.get(event.sender.id)?.set(session.sessionKey, session.workspace)
  await repository.checkpoint([...manager.sessions.values()])
  return structuredClone(session)
})
ipcMain.handle('agent:mcp-action', (event, payload) => {
  const session = targetSession(event, payload)
  return manager.manageMcp(session.sessionKey, payload.name, payload.action)
})
ipcMain.handle('agent:project-context', (event, workspace) => {
  const resolved = authorizeWorkspace(event.sender.id, workspace)
  return readDesktopProjectContext(resolved)
})
ipcMain.handle('agent:skills', (event, workspace) => {
  if (!workspace) return listDesktopSkills()
  try {
    const resolved = authorizeWorkspace(event.sender.id, workspace)
    return listDesktopSkills(resolved, true)
  } catch {
    return listDesktopSkills()
  }
})
ipcMain.handle('agent:open-plan', async (event, payload) => {
  const session = targetSession(event, payload)
  const file = await manager.currentPlanPath(session.sessionKey) ||
    (session.persisted && await findDesktopPlan(session.workspace, session.id))
  if (!file || path.extname(file) !== '.md' || !fs.lstatSync(file, { throwIfNoEntry: false })?.isFile()) return false
  const error = await shell.openPath(file)
  if (error) throw new Error(error)
  return true
})
ipcMain.handle('agent:warmup', (event, payload) => {
  const session = targetSession(event, payload)
  return manager.warmup(session.sessionKey)
})
ipcMain.handle('agent:snapshot', () => (
  { sessions: manager.snapshot({ lazy: true }), focus: pendingFocus || (repository.selectedKey === 'home' || manager.sessions.has(repository.selectedKey) ? repository.selectedKey : null), drafts: repository.snapshotDrafts() }
))
ipcMain.handle('agent:selection', (event, payload) => {
  if (payload?.sessionKey !== 'home') targetSession(event, payload)
  return repository.saveSelection(payload.sessionKey, [...manager.sessions.values()])
})
ipcMain.handle('agent:focus-ack', () => { pendingFocus = null })
ipcMain.handle('agent:drafts-flushed', event => { draftFlushWaiters.get(event.sender.id)?.() })
ipcMain.handle('agent:draft', (event, payload) => {
  if (payload.key !== 'home') targetSession(event, { sessionKey: payload.key })
  return repository.saveDraft(payload.key, payload.draft)
})
ipcMain.handle('agent:send', async (event, payload) => {
  if (quitting) throw new Error('应用正在退出')
  const session = targetSession(event, payload)
  const text = typeof payload?.text === 'string' ? payload.text : ''
  const attachments = Array.isArray(payload?.attachments) ? payload.attachments : []
  const images = validateDesktopPastedImages(payload?.images)
  const skills = Array.isArray(payload?.skills)
    ? payload.skills.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim())
    : []
  if ((!text.trim() && !attachments.length && !images.length && !skills.length) || text.length > 50000) throw new Error('无效的任务描述')
  const authorized = selectedPaths.get(event.sender.id)
  if (attachments.some(filePath => typeof filePath !== 'string' || !authorized?.has(path.resolve(filePath)))) throw new Error('附件需重新选择授权')
  const displayImages = images.map((image, index) => ({ name: image.name || `图片 ${index + 1}`, mediaType: image.mediaType, dataUrl: `data:${image.mediaType};base64,${image.data}` }))
  for (const filePath of attachments) {
    const meta = readDesktopImageFileMeta(filePath)
    if (meta?.dataUrl) displayImages.push({ name: meta.name, mediaType: meta.mediaType, dataUrl: meta.dataUrl })
  }
  return manager.send(session.sessionKey, { text, attachments, images, skills, displayImages, submissionId: payload.submissionId, rawDraft: payload.rawDraft })
})
ipcMain.handle('agent:cancel', (event, payload) => {
  const session = targetSession(event, payload)
  return manager.cancel(session.sessionKey, payload.runId)
})
ipcMain.handle('agent:history', async event => {
  // 删除与历史扫描并发时，旧索引不能重新注册已删除的会话。
  let history
  let revision
  do {
    revision = historyRevision
    history = await loadDesktopHistory()
  } while (revision !== historyRevision)
  historySessions.set(event.sender.id, new Map())
  return history.map(item => {
    try {
      const session = manager.registerHistory(item)
      historySessions.get(event.sender.id).set(session.sessionKey, session.workspace)
      return { ...item, date: session.date, workspace: session.workspace, sessionKey: session.sessionKey }
    } catch { return item }
  }).sort(compareSessionDates)
})
ipcMain.handle('agent:permission', (event, payload) => {
  const session = targetSession(event, payload)
  if (typeof payload.id !== 'string' || typeof payload.allowed !== 'boolean') throw new Error('无效的授权回复')
  const feedback = typeof payload.feedback === 'string' ? payload.feedback.trim() : ''
  return manager.reply(session.sessionKey, payload.runId, 'permission', { id: payload.id, allowed: payload.allowed, feedback })
})
const DESKTOP_PERMISSION_MODES = new Set(['default', 'plan', 'acceptEdits', 'bypassPermissions'])
const bypassRequests = new WeakMap()
ipcMain.handle('agent:permission-mode', (event, payload) => {
  const session = targetSession(event, payload)
  if (!DESKTOP_PERMISSION_MODES.has(payload.mode)) throw new Error('无效的权限模式')
  bypassRequests.delete(event.sender)
  if (payload.mode === session.permissionMode) return
  if (payload.mode === 'bypassPermissions') {
    const requestId = randomUUID()
    bypassRequests.set(event.sender, { requestId, session, mode: session.permissionMode })
    return { requestId, workspace: session.workspace }
  }
  return manager.setPermissionMode(session.sessionKey, payload.mode)
})
ipcMain.handle('agent:confirm-bypass', (event, payload) => {
  // 确认仅限发起请求的窗口和会话，取消后旧请求也不能复用。
  const request = bypassRequests.get(event.sender)
  if (!request || request.requestId !== payload?.requestId) throw new Error('确认请求已失效')
  bypassRequests.delete(event.sender)
  if (payload.allowed !== true || quitting) return
  const session = targetSession(event, payload)
  if (request.session !== session || request.mode !== session.permissionMode) throw new Error('会话权限已变更，请重新选择')
  return manager.setPermissionMode(session.sessionKey, 'bypassPermissions')
})
ipcMain.handle('agent:answer', (event, payload) => {
  const session = targetSession(event, payload)
  if (typeof payload.id !== 'string' || (payload.answers !== null && typeof payload.answers !== 'object')) throw new Error('无效的回答')
  return manager.reply(session.sessionKey, payload.runId, 'answer', { id: payload.id, answers: payload.answers })
})
ipcMain.handle('agent:settings:read', async (event, payload = {}) => {
  const workspace = payload?.workspace
  authorizeWorkspace(event.sender.id, workspace)
  try {
    event.sender.send('agent:event', { ...readDesktopConnection(workspace), workspace })
  } catch (error) {
    event.sender.send('agent:event', { type: 'settings_error', message: error.message, workspace })
  }
})
ipcMain.handle('agent:settings:save', async (event, payload = {}) => {
  const { workspace, provider, model, baseUrl, apiKey } = payload
  authorizeWorkspace(event.sender.id, workspace)
  if (!['openai', 'anthropic'].includes(provider) || typeof model !== 'string' || typeof baseUrl !== 'string' || typeof apiKey !== 'string') throw new Error('无效的连接设置')
  try {
    const snapshot = saveDesktopConnection({ provider, model, baseUrl, apiKey }, workspace)
    event.sender.send('agent:event', { ...snapshot, workspace })
    event.sender.send('agent:event', { type: 'settings_saved', workspace })
  } catch (error) {
    event.sender.send('agent:event', { type: 'settings_error', message: error.message, workspace })
  }
})
const authorizePastedFile = (senderId, rawPath) => {
  const meta = inspectDesktopAttachmentPath(rawPath)
  if (!meta) return null
  const selected = selectedPaths.get(senderId) || new Set()
  selected.add(meta.path)
  selectedPaths.set(senderId, selected)
  return meta
}

ipcMain.handle('dialog:save-plan', async (event, title, text) => {
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || typeof title !== 'string' || typeof text !== 'string') throw new Error('无效的计划')
  const name = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '-').trim().slice(0, 80) || '实施计划'
  const result = await dialog.showSaveDialog(win, {
    title: '保存计划',
    defaultPath: path.join(app.getPath('downloads'), name + '.md'),
    filters: [{ name: 'Markdown', extensions: ['md'] }]
  })
  if (result.canceled || !result.filePath) return false
  if (path.extname(result.filePath).toLowerCase() !== '.md') throw new Error('请保存为 .md 文件')
  await fs.promises.writeFile(result.filePath, text, 'utf8')
  return true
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
      result.filePaths.forEach(filePath => {
        const resolved = path.resolve(filePath)
        workspaces.add(canonicalWorkspace(resolved))
      })
      selectedWorkspaces.set(event.sender.id, workspaces)
    }
  }

  return result.canceled ? [] : result.filePaths
})

ipcMain.handle('file:authorize-pasted', (event, rawPaths) => {
  if (!Array.isArray(rawPaths)) return []
  return rawPaths
    .slice(0, MAX_DESKTOP_PASTED_IMAGES)
    .map(rawPath => authorizePastedFile(event.sender.id, rawPath))
    .filter(Boolean)
})

ipcMain.handle('file:read-image-preview', (event, filePath) => {
  if (typeof filePath !== 'string' || !filePath.trim()) return null
  const resolved = path.resolve(filePath)
  if (!selectedPaths.get(event.sender.id)?.has(resolved)) return null
  return readDesktopImageFileMeta(resolved)
})

ipcMain.handle('clipboard:read', event => {
  const image = clipboard.readImage()//读取剪切板图片
  if (image && !image.isEmpty()) {
    const pngBuffer = image.toPNG()//toPNG() 方法将图像转换为 PNG 格式的 Buffer 对象
    if (pngBuffer.length && pngBuffer.length <= MAX_DESKTOP_IMAGE_FILE_BYTES) {
      const base64 = pngBuffer.toString('base64')
      return {
        kind: 'image',
        name: '剪贴板图片.png',
        mediaType: 'image/png',
        base64,
        dataUrl: `data:image/png;base64,${base64}`
      }
    }
  }
  if (process.platform === 'win32') {
    const rawBuffer = clipboard.readBuffer('FileNameW')
    if (rawBuffer && rawBuffer.length > 0) {
      const decoded = rawBuffer.toString('utf16le').split('\0')[0]?.trim()
      const file = decoded ? authorizePastedFile(event.sender.id, decoded) : null
      if (file) return { kind: 'file', file }
    }
  }
  return null
})

// 托盘拥有使用寿命；关上窗户永远不会阻止worker的脚步。
app.on('window-all-closed', () => {})
