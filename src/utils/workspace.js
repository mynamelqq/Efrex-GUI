// Windows 路径比较忽略大小写，展示和实际访问仍保留原路径。
export function workspaceKey(workspace) {
  const value = typeof workspace === 'string' ? workspace : ''
  if (/^[a-z]:[\\/]|^[\\/]{2}/i.test(value)) {
    return value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  }
  return value.replace(/\/+$/, '') || value
}

export function workspaceLinkPath(href, workspace) {
  if (!workspace) return ''
  let path
  try {
    path = decodeURIComponent(href.split(/[?#]/, 1)[0]).replace(/\\/g, '/')
  } catch {
    return ''
  }
  if (/^\/[a-z]:\//i.test(path)) path = path.slice(1)
  if (/^(?:[a-z]:)?\//i.test(path)) {
    const root = workspaceKey(workspace).replace(/\/$/, '') + '/'
    if (!workspaceKey(path).startsWith(root)) return ''
    path = path.slice(root.length)
  }
  if (path.includes(':') || path.includes('\0') || path.startsWith('/')) return ''
  const parts = path.split('/')
  if (parts.includes('..')) return ''
  return parts.filter(part => part && part !== '.').join('/')
}

export function uniqueWorkspaces(workspaces) {
  const seen = new Set()
  return workspaces.filter(workspace => {
    if (typeof workspace !== 'string' || !workspace.trim()) return false
    const key = workspaceKey(workspace)
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
