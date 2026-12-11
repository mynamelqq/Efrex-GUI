// Windows 路径比较忽略大小写，展示和实际访问仍保留原路径。
export function workspaceKey(workspace) {
  const value = typeof workspace === 'string' ? workspace : ''
  if (/^[a-z]:[\\/]|^[\\/]{2}/i.test(value)) {
    return value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  }
  return value.replace(/\/+$/, '') || value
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
