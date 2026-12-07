const timestamp = value => {
  const parsed = Date.parse(value || '')
  return Number.isFinite(parsed) ? parsed : 0
}

export const latestSessionDate = (left, right) => timestamp(right) > timestamp(left) ? right : left || right || ''

export const compareSessionDates = (left, right) => timestamp(right.date) - timestamp(left.date)

export function buildSessionProjects(history, live, currentWorkspace = '') {
  const projects = new Map()
  for (const entry of [...history, ...live]) {
    const workspace = entry.workspace || currentWorkspace
    if (!workspace || !entry.id) continue
    if (!projects.has(workspace)) projects.set(workspace, new Map())
    const sessions = projects.get(workspace)
    const previous = sessions.get(entry.id)
    // Live state owns status and drafts; neither source may replace a newer date.
    sessions.set(entry.id, { ...previous, ...entry, workspace, date: latestSessionDate(previous?.date, entry.date) })
  }
  if (currentWorkspace && !projects.has(currentWorkspace)) projects.set(currentWorkspace, new Map())
  return [...projects].map(([workspace, sessions]) => {
    const ordered = [...sessions.values()].sort(compareSessionDates)
    return {
      workspace,
      name: workspace.split(/[\\/]/).filter(Boolean).pop() || workspace,
      sessions: ordered,
      date: ordered[0]?.date || ''
    }
  }).sort(compareSessionDates)
}
