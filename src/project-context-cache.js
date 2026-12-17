import { workspaceKey } from './utils/workspace.js'

// 在应用内复用快照，过期时保留上次结果，后台刷新。
export function createProjectContextCache(api) {
  const entries = new Map()

  function read(path, force = false) {
    const key = workspaceKey(path)
    const entry = entries.get(key) || {}
    if (entry.pending) return entry.pending
    if (!force && Date.now() < entry.expires) return Promise.resolve(entry.value)
    entries.set(key, entry)
    entry.pending = api.workspaceTrustStatus(path).then(status => {
      if (!status.trusted) return null
      return api.projectContext(path)
    }).then(value => {
      entry.value = value
      entry.expires = value ? Date.now() + 60000 : 0
      return value
    }).finally(() => {
      entry.pending = null
    })
    return entry.pending
  }

  return {
    read,
    peek: path => entries.get(workspaceKey(path))?.value,
    clear: () => entries.clear(),
    preload(projects) {
      for (const { workspace } of projects) void read(workspace).catch(() => {})
    }
  }
}
