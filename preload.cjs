const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('windowControls', {
  minimize: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized')
})

contextBridge.exposeInMainWorld('fileDialog', {
  pickFiles: () => ipcRenderer.invoke('dialog:pick-attachment', 'file'),
  pickFolder: () => ipcRenderer.invoke('dialog:pick-attachment', 'folder')
})
contextBridge.exposeInMainWorld('agent', {
  start: payload => ipcRenderer.invoke('agent:start', payload),
  send: payload => ipcRenderer.invoke('agent:send', payload),
  cancel: () => ipcRenderer.invoke('agent:cancel'),
  clear: () => ipcRenderer.invoke('agent:clear'),
  resume: payload => ipcRenderer.invoke('agent:resume', payload),
  history: () => ipcRenderer.invoke('agent:history'),
  stop: () => ipcRenderer.invoke('agent:stop'),
  permission: value => ipcRenderer.invoke('agent:permission', value),
  answer: value => ipcRenderer.invoke('agent:answer', value),
  readSettings: payload => ipcRenderer.invoke('agent:settings:read', payload),
  saveSettings: payload => ipcRenderer.invoke('agent:settings:save', payload),
  openExternal: url => ipcRenderer.invoke('link:open-external', url),
  onEvent: callback => {
    const listener = (_event, value) => callback(value)
    ipcRenderer.on('agent:event', listener)
    return () => ipcRenderer.removeListener('agent:event', listener)
  }
})

