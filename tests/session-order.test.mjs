import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { SessionProcessManager } from '../desktop/session-manager.js'
import { buildSessionProjects } from '../src/session-order.js'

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
