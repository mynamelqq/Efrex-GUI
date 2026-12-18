const { contextBridge, ipcRenderer, webUtils } = require('electron')

contextBridge.exposeInMainWorld('windowControls', {
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized')
})

contextBridge.exposeInMainWorld('workspaceFiles', {
  listDirectory: payload => ipcRenderer.invoke('workspace-files:list', payload),
  readText: payload => ipcRenderer.invoke('workspace-files:read', payload),
  preview: payload => ipcRenderer.invoke('workspace-files:preview', payload),
  reveal: payload => ipcRenderer.invoke('workspace-files:reveal', payload)
})

contextBridge.exposeInMainWorld('sidebarTerminal', {
  start: payload => ipcRenderer.invoke('terminal:start', payload),
  write: (id, data) => ipcRenderer.send('terminal:write', { id, data }),
  resize: (id, size) => ipcRenderer.send('terminal:resize', { id, ...size }),
  close: id => ipcRenderer.send('terminal:close', { id }),
  onEvent: callback => {
    const listener = (_event, payload) => callback(payload)
    ipcRenderer.on('terminal:event', listener)
    return () => ipcRenderer.removeListener('terminal:event', listener)
  }
})

contextBridge.exposeInMainWorld('fileDialog', {
  savePlan: (title, text) => ipcRenderer.invoke('dialog:save-plan', title, text),
  pickFiles: () => ipcRenderer.invoke('dialog:pick-attachment', 'file'),
  pickFolder: () => ipcRenderer.invoke('dialog:pick-attachment', 'folder'),
  getPathForFile: file => {
    try {
      return webUtils.getPathForFile(file) || ''
    } catch {
      return ''
    }
  },
  authorizePastedPaths: paths => ipcRenderer.invoke('file:authorize-pasted', paths),
  readImagePreview: filePath => ipcRenderer.invoke('file:read-image-preview', filePath),
  readClipboard: () => ipcRenderer.invoke('clipboard:read')
})
contextBridge.exposeInMainWorld('agent', {
  workspaceTrustStatus: workspace => ipcRenderer.invoke('workspace:trust-status', workspace),
  trustWorkspace: workspace => ipcRenderer.invoke('workspace:trust', workspace),
  create: payload => ipcRenderer.invoke('agent:create', payload),
  load: payload => ipcRenderer.invoke('agent:load', payload),
  deleteSession: payload => ipcRenderer.invoke('agent:delete-session', payload),
  renameSession: payload => ipcRenderer.invoke('agent:rename', payload),
  branch: payload => ipcRenderer.invoke('agent:branch', payload),
  projectContext: workspace => ipcRenderer.invoke('agent:project-context', workspace),
  listSkills: workspace => ipcRenderer.invoke('agent:skills', workspace),
  openPlan: payload => ipcRenderer.invoke('agent:open-plan', payload),
  warmup: payload => ipcRenderer.invoke('agent:warmup', payload),
  manageMcp: payload => ipcRenderer.invoke('agent:mcp-action', payload),
  snapshot: () => ipcRenderer.invoke('agent:snapshot'),
  saveSelection: payload => ipcRenderer.invoke('agent:selection', payload),
  saveDraft: payload => ipcRenderer.invoke('agent:draft', payload),
  focusAck: () => ipcRenderer.invoke('agent:focus-ack'),
  onFocus: callback => {
    const listener = (_event, key) => callback(key)
    ipcRenderer.on('agent:focus', listener)
    return () => ipcRenderer.removeListener('agent:focus', listener)
  },
  onFlushDrafts: callback => {
    const listener = async () => {
      try { await callback() }
      finally { await ipcRenderer.invoke('agent:drafts-flushed') }
    }
    ipcRenderer.on('agent:flush-drafts', listener)
    return () => ipcRenderer.removeListener('agent:flush-drafts', listener)
  },
  send: payload => ipcRenderer.invoke('agent:send', payload),
  cancel: payload => ipcRenderer.invoke('agent:cancel', payload),
  history: () => ipcRenderer.invoke('agent:history'),
  permission: value => ipcRenderer.invoke('agent:permission', value),
  setPermissionMode: payload => ipcRenderer.invoke('agent:permission-mode', payload),
  confirmBypass: payload => ipcRenderer.invoke('agent:confirm-bypass', payload),
  answer: value => ipcRenderer.invoke('agent:answer', value),
  readSettings: payload => ipcRenderer.invoke('agent:settings:read', payload),
  saveSettings: payload => ipcRenderer.invoke('agent:settings:save', payload),
  openExternal: url => ipcRenderer.invoke('link:open-external', url),
  openWorkspaceFolder: workspace => ipcRenderer.invoke('workspace:open-folder', workspace),
  onEvent: callback => {
    const listener = (_event, value) => callback(value)
    ipcRenderer.on('agent:event', listener)//监听主进程发来的agent事件
    return () => ipcRenderer.removeListener('agent:event', listener)//同样返回取消的回调
  }
})

