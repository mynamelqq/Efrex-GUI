const timestamp = value => {
  const parsed = Date.parse(value || '')
  return Number.isFinite(parsed) ? parsed : 0
}

export const latestSessionDate = (left, right) => timestamp(right) > timestamp(left) ? right : left || right || ''

export const compareSessionDates = (left, right) => timestamp(right.date) - timestamp(left.date)

const normalizeWorkspaceKey = workspace => {
  const value = typeof workspace === 'string' ? workspace : ''
  if (/^[a-z]:[\\/]|^[\\/]{2}/i.test(value)) {
    return value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  }
  return value.replace(/\/+$/, '') || value
}

export function buildSessionProjects(history, live, currentWorkspace = '', pinnedSessions = []) {
  const ranks = new Map(pinnedSessions.map((key, index) => [key, index]))
  const projects = new Map()
  for (const entry of [...history, ...live]) {
    const workspace = entry.workspace || currentWorkspace
    if (!workspace || !entry.id) continue
    if (!projects.has(workspace)) projects.set(workspace, new Map())
    const sessions = projects.get(workspace)
    const previous = sessions.get(entry.id)
    // 草稿可能带有旧版本写入的创建时间；只有提交后的活动才参与排序。
    const date = entry.persisted === false && !entry.runId && !entry.messages?.length ? '' : entry.date
    sessions.set(entry.id, { ...previous, ...entry, workspace, date: latestSessionDate(previous?.date, date) })
  }
  if (currentWorkspace && !projects.has(currentWorkspace)) projects.set(currentWorkspace, new Map())
  return [...projects].map(([workspace, sessions]) => {
    const ordered = [...sessions.values()].sort(compareSessionDates)
    // 先记录项目最近活动，再在项目内部排列置顶会话。
    const date = ordered[0]?.date || ''
    if (ranks.size) {
      for (const session of ordered) session.pinned = ranks.has(session.sessionKey)
      ordered.sort((a, b) => (ranks.get(a.sessionKey) ?? ranks.size) - (ranks.get(b.sessionKey) ?? ranks.size))
    }
    return {
      workspace,
      name: workspace.split(/[\\/]/).filter(Boolean).pop() || workspace,
      sessions: ordered,
      date
    }
  }).sort(compareSessionDates)
}

/**
 * Lock project order once discovered so session updates and branches only reorder sessions inside a project.
 */
export function syncProjectOrder(projects, savedOrder = [], keyOf = normalizeWorkspaceKey) {
  const existingKeys = new Set()
  const order = []
  for (const workspace of savedOrder) {
    const key = keyOf(workspace)
    if (!key || existingKeys.has(key)) continue
    existingKeys.add(key)
    order.push(workspace)
  }

  const added = []
  const addedKeys = new Set()
  for (const project of projects) {
    const key = keyOf(project?.workspace)
    if (!key || existingKeys.has(key) || addedKeys.has(key)) continue
    addedKeys.add(key)
    added.push(project.workspace)
  }

  const nextOrder = [...added, ...order]
  const indexByKey = new Map(nextOrder.map((workspace, index) => [keyOf(workspace), index]))
  const orderedProjects = [...projects].sort((left, right) => {
    const leftIndex = indexByKey.get(keyOf(left.workspace)) ?? Number.MAX_SAFE_INTEGER
    const rightIndex = indexByKey.get(keyOf(right.workspace)) ?? Number.MAX_SAFE_INTEGER
    return leftIndex - rightIndex
  })

  return { projects: orderedProjects, order: nextOrder }
}

export function buildRecentSessions(projects, isExcluded = () => false) {
  const seen = new Set()
  const items = []
  for (const project of projects) {
    for (const session of project.sessions || []) {
      if (isExcluded(session)) continue
      const key = session.sessionKey || `${normalizeWorkspaceKey(project.workspace)}:${session.id}`
      if (seen.has(key)) continue
      seen.add(key)
      items.push({ project, session })
    }
  }
  return items.sort((left, right) => compareSessionDates(left.session, right.session))
}
