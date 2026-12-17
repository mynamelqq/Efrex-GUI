import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { SessionProcessManager } from '../desktop/session-manager.js'
import { buildRecentSessions, buildSessionProjects, syncProjectOrder } from '../src/session-order.js'
import { isUnstartedSession } from '../src/session-state.js'
import { workspaceKey } from '../src/utils/workspace.js'

test('pins stay inside their own project and unpinning restores activity order', () => {
  const history = [
    { id: 'old', sessionKey: 'a-old', workspace: 'a', date: '2026-12-01' },
    { id: 'other', sessionKey: 'a-other', workspace: 'a', date: '2026-12-02' },
    { id: 'new', sessionKey: 'a-new', workspace: 'a', date: '2026-12-05' },
    { id: 'old', sessionKey: 'b-old', workspace: 'b', date: '2026-12-01' },
    { id: 'new', sessionKey: 'b-new', workspace: 'b', date: '2026-12-04' }
  ]
  const [a, b] = buildSessionProjects(history, [], '', ['a-old', 'a-other'])
  assert.equal(a.workspace, 'a')
  assert.equal(a.date, '2026-12-05')
  assert.deepEqual(a.sessions.map(item => item.id), ['old', 'other', 'new'])
  assert.deepEqual(b.sessions.map(item => item.id), ['new', 'old'])
  assert.deepEqual(buildSessionProjects(history, [], '', ['a-other'])[0].sessions.map(item => item.id), ['other', 'new', 'old'])
})

test('projects and sessions use newest activity after merging disk history with stale live metadata', () => {
  const history = [
    { id: 'old', workspace: 'a', date: '2026-12-01T00:00:00Z' },
    { id: 'recent', workspace: 'a', date: '2026-12-05T03:00:00Z' },
    { id: 'other', workspace: 'b', date: '2026-12-04T00:00:00Z' }
  ]
  const projects = buildSessionProjects(history, [
    { id: 'recent', workspace: 'a', date: '2026-12-02T00:00:00Z', status: 'running' }
  ])
  assert.deepEqual(projects.map(project => project.workspace), ['a', 'b'])
  assert.deepEqual(projects[0].sessions.map(session => session.id), ['recent', 'old'])
  assert.equal(projects[0].sessions[0].status, 'running')
  assert.equal(projects[0].date, history[1].date)
})

test('sorts timestamps by actual time across formats and places missing dates last', () => {
  const projects = buildSessionProjects([
    { id: 'offset', workspace: 'a', date: '2026-12-05T10:00:00+08:00' },
    { id: 'utc', workspace: 'a', date: '2026-12-05T03:00:00Z' },
    { id: 'missing', workspace: 'a' }
  ], [])
  assert.deepEqual(projects[0].sessions.map(session => session.id), ['utc', 'offset', 'missing'])
})

test('draft editing and opening another project do not change project order before submission', () => {
  const history = [
    { id: 'a-old', workspace: 'a', date: '2026-12-01T00:00:00Z' },
    { id: 'b-recent', workspace: 'b', date: '2026-12-02T00:00:00Z' }
  ]
  const draft = { id: 'a-draft', workspace: 'a', persisted: false, runId: null, messages: [], draft: '草稿', date: '2026-12-08T00:00:00Z' }
  const before = buildSessionProjects(history, [draft])
  assert.deepEqual(before.map(project => project.workspace), ['b', 'a'])
  assert.equal(before[1].date, history[0].date)
  const submitted = buildSessionProjects(history, [{ ...draft, runId: 'run-1', date: '2026-12-08T01:00:00Z' }])
  assert.deepEqual(submitted.map(project => project.workspace), ['a', 'b'])
  assert.equal(submitted[0].date, '2026-12-08T01:00:00Z')
})

test('history registration uses disk time; actual completion promotes the session without browsing changing recency', () => {
  const manager = new SessionProcessManager()
  const metadata = { id: randomUUID(), workspace: process.cwd(), title: 'old task', date: '2026-01-01T00:00:00Z' }
  const session = manager.registerHistory(metadata)
  assert.equal(session.date, metadata.date)
  // Correct metadata written by the previous implementation during app startup.
  session.date = '2099-01-01T00:00:00Z'
  manager.registerHistory(metadata)
  assert.equal(session.date, metadata.date)
  assert.equal(manager.workers.size, 0)
  manager.emit(session, { type: 'submitted', text: 'continue', date: '2026-12-04T00:00:00Z' }, 'run')
  manager.emit(session, { type: 'done', date: '2026-12-05T00:00:00Z' })
  manager.registerHistory({ ...metadata, date: '2026-12-04T00:00:00Z' })
  assert.equal(session.date, '2026-12-05T00:00:00Z')
  const projects = buildSessionProjects([{ id: 'b', workspace: 'b', date: '2026-12-04T00:00:00Z' }], manager.snapshot())
  assert.equal(projects[0].workspace, session.workspace)
})

test('locks project order across branching and submissions while keeping per-project sessions sorted', () => {
  const initialHistory = [
    { id: 'a-1', workspace: 'F:\\Alpha', date: '2026-12-05T00:00:00Z' },
    { id: 'b-1', workspace: 'F:\\Beta', date: '2026-12-02T00:00:00Z' },
    { id: 'b-2', workspace: 'F:\\Beta', date: '2026-12-04T00:00:00Z' }
  ]
  const first = syncProjectOrder(buildSessionProjects(initialHistory, []), [], workspaceKey)
  assert.deepEqual(first.projects.map(project => project.workspace), ['F:\\Alpha', 'F:\\Beta'])
  assert.deepEqual(first.order, ['F:\\Alpha', 'F:\\Beta'])

  // Branching or completing a session in Beta promotes that session inside Beta without moving Beta above Alpha.
  const afterBranch = syncProjectOrder(
    buildSessionProjects(
      [...initialHistory, { id: 'b-branch', workspace: 'F:\\Beta', date: '2026-12-09T00:00:00Z' }],
      []
    ),
    ['F:\\Alpha', 'f:/beta/'],
    workspaceKey
  )
  assert.deepEqual(afterBranch.projects.map(project => project.workspace), ['F:\\Alpha', 'F:\\Beta'])
  assert.deepEqual(afterBranch.projects[1].sessions.map(session => session.id), ['b-branch', 'b-2', 'b-1'])
  assert.deepEqual(afterBranch.order, ['F:\\Alpha', 'f:/beta/'])

  // Adding a brand-new workspace puts it first while keeping existing projects in their locked order.
  const afterNewProject = syncProjectOrder(
    buildSessionProjects(initialHistory, [], 'F:\\Gamma'),
    afterBranch.order,
    workspaceKey
  )
  assert.deepEqual(afterNewProject.projects.map(project => project.workspace), ['F:\\Gamma', 'F:\\Alpha', 'F:\\Beta'])
  assert.deepEqual(afterNewProject.order, ['F:\\Gamma', 'F:\\Alpha', 'f:/beta/'])

  // Temporary empty history during startup does not wipe the locked order.
  const duringReload = syncProjectOrder([], afterNewProject.order, workspaceKey)
  assert.deepEqual(duringReload.order, afterNewProject.order)
})

test('builds recent sessions across all projects by newest activity while preserving live status', () => {
  const history = [
    { id: 'a-old', sessionKey: 'a:old', workspace: 'F:\\Alpha', date: '2026-12-01T00:00:00Z', title: 'Alpha Old', persisted: true },
    { id: 'a-new', sessionKey: 'a:new', workspace: 'F:\\Alpha', date: '2026-12-06T00:00:00Z', title: 'Alpha New', persisted: true },
    { id: 'b-mid', sessionKey: 'b:mid', workspace: 'F:\\Beta', date: '2026-12-05T00:00:00Z', title: 'Beta Mid', persisted: true }
  ]
  const live = [
    { id: 'b-mid', sessionKey: 'b:mid', workspace: 'F:\\Beta', date: '2026-12-07T00:00:00Z', status: 'running', runId: 'run-1', persisted: true },
    { id: 'a-draft', sessionKey: 'a:draft', workspace: 'F:\\Alpha', date: '2026-12-08T00:00:00Z', status: 'idle', runId: null, messages: [], persisted: false }
  ]
  // Pinning a-old in Alpha must not promote it ahead of newer sessions in the cross-project recent list.
  const projects = buildSessionProjects(history, live, 'F:\\Alpha', ['a:old'])
  const recent = buildRecentSessions(projects, isUnstartedSession)

  assert.deepEqual(recent.map(item => item.session.sessionKey), ['b:mid', 'a:new', 'a:old'])
  assert.equal(recent[0].project.workspace, 'F:\\Beta')
  assert.equal(recent[0].session.status, 'running')
  const projectBeta = projects.find(project => project.workspace === 'F:\\Beta')
  assert.equal(recent[0].session, projectBeta.sessions[0])
})
