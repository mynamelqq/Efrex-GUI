import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { SessionProcessManager, sessionKey } from '../desktop/session-manager.js'

const tick = () => new Promise(resolve => setImmediate(resolve))
const payload = text => ({ text, submissionId: randomUUID() })

function fixture({ workerReady = Promise.resolve(), ...options } = {}) {
  const processes = new Map()
  let live = 0
  let peak = 0
  const manager = new SessionProcessManager({
    idleMs: 10000,
    loadHistory: async () => ({ messages: [{ role: 'user', content: 'history' }] }),
    transport: (session, emit, crash) => {
      live++
      peak = Math.max(peak, live)
      const process = {
        emit, crash, commands: [], ready: typeof workerReady === 'function' ? workerReady() : workerReady, stopped: false,
        async command(type, data) {
          this.commands.push({ type, data })
          if (type === 'cancel') emit({ type: 'cancelled' })
        },
        async stop() { if (!this.stopped) { this.stopped = true; live-- } }
      }
      processes.set(session.sessionKey, process)
      return process
    },
    ...options
  })
  return { manager, processes, peak: () => peak }
}

import { createProjectContextCache } from '../src/project-context-cache.js'

test('visible projects preload before selection and share pending and completed reads', async () => {
  const requests = []
  const cache = createProjectContextCache({
    workspaceTrustStatus: async path => ({ trusted: path !== 'private' }),
    projectContext: async path => {
      requests.push(path)
      return { path }
    }
  })
  cache.preload(['first', 'second', 'private'].map(workspace => ({ workspace })))
  await Promise.resolve()
  assert.deepEqual(requests, ['first', 'second'])
  const result = await cache.read('second')
  assert.equal(cache.peek('second'), result)
  assert.equal(await cache.read('second'), result)
  assert.equal(await cache.read('private'), null)
  assert.equal(requests.length, 2)
})

test('deletion rejects running sessions and retires only the selected idle worker', async () => {
  const { manager, processes } = fixture()
  try {
    const target = manager.create(process.cwd(), randomUUID(), true)
    const other = manager.create(process.cwd())
    await manager.warmup(target.sessionKey)
    await manager.send(other.sessionKey, payload('keep working'))
    await assert.rejects(manager.remove(other.sessionKey, () => assert.fail()), /结束当前任务/)
    await assert.rejects(manager.remove(target.sessionKey, async () => { throw new Error('locked') }), /locked/)
    assert.equal(manager.get(target.sessionKey), target)
    assert.equal(processes.get(target.sessionKey).stopped, true)
    await manager.remove(target.sessionKey, async (workspace, id) => assert.equal(id, target.id))
    assert.ok(!manager.sessions.has(target.sessionKey))
    assert.equal(manager.get(other.sessionKey), other)
  } finally { await manager.shutdown() }
})

test('one unfinished conversation per project is reused until its first submission', async () => {
  const { manager, processes } = fixture()
  try {
    const first = manager.openDraft(process.cwd())
    const other = manager.create(process.cwd())
    assert.equal(manager.openDraft(process.cwd(), key => key === first.sessionKey).sessionKey, first.sessionKey)
    assert.equal(processes.size, 0)
    await manager.send(first.sessionKey, payload('first task'))
    const next = manager.openDraft(process.cwd())
    assert.notEqual(next.sessionKey, first.sessionKey)
    assert.equal(manager.openDraft(process.cwd()).sessionKey, next.sessionKey)
    assert.equal(other.status, 'idle')
  } finally { await manager.shutdown() }
})

test('four isolated workers, FIFO queue, waiting occupies a slot and navigation creates no process', async () => {
  const { manager, processes, peak } = fixture({ maxWorkers: 4 })
  try {
    const sessions = Array.from({ length: 6 }, () => manager.create(process.cwd()))
    await manager.load(sessions[0].sessionKey)
    assert.equal(processes.size, 0)
    for (const session of sessions) await manager.send(session.sessionKey, payload(session.id))
    await tick()
    assert.equal(manager.workers.size, 4)
    assert.equal(sessions[4].status, 'queued')
    const first = processes.get(sessions[0].sessionKey)
    first.emit({ type: 'permission_request', id: 'p' })
    assert.equal(sessions[0].status, 'waiting')
    assert.equal(sessions[4].status, 'queued')
    await manager.cancel(sessions[5].sessionKey, sessions[5].runId)
    first.emit({ type: 'text', text: 'Only A' })
    assert.equal(sessions[1].messages.at(-1).content, '')
    first.emit({ type: 'done' })
    await tick()
    await tick()
    assert.equal(sessions[4].status, 'running')
    assert.equal(sessions[5].status, 'idle')
    assert.equal(peak(), 4)
    assert.ok(first.stopped)
  } finally { await manager.shutdown() }
})

test('same session sends are serialized, submission retries deduplicate and old run replies are rejected', async () => {
  const { manager, processes } = fixture()
  try {
    const session = manager.create(process.cwd())
    const input = payload('first')
    const [a, b] = await Promise.all([manager.send(session.sessionKey, input), manager.send(session.sessionKey, input)])
    assert.equal(a.runId, b.runId)
    await assert.rejects(manager.send(session.sessionKey, payload('duplicate')), /正在执行/)
    await tick()
    const worker = processes.get(session.sessionKey)
    worker.emit({ type: 'permission_request', id: 'one' })
    await assert.rejects(manager.reply(session.sessionKey, 'old', 'permission', { id: 'one', allowed: true }), /失效/)
    assert.equal(session.permissionQueue.length, 1)
    await manager.reply(session.sessionKey, session.runId, 'permission', { id: 'one', allowed: false })
    assert.equal(session.status, 'running')
    assert.equal(session.permissionQueue.length, 0)
    const snapshot = manager.snapshot()[0]
    snapshot.messages.length = 0
    assert.equal(session.messages.length, 2)
    worker.emit({ type: 'done' })
    await manager.send(session.sessionKey, payload('second'))
    await tick()
    worker.emit({ type: 'text', text: 'stale', runId: a.runId })
    assert.equal(session.messages.at(-1).content, '')
    assert.equal(worker.commands.filter(command => command.type === 'initialize').length, 1)
  } finally { await manager.shutdown() }
})

test('cancel during cold start never sends; crash affects only its session and frees queue', async () => {
  const { manager, processes } = fixture({ maxWorkers: 1 })
  try {
    const a = manager.create(process.cwd())
    const b = manager.create(process.cwd())
    await manager.send(a.sessionKey, payload('a'))
    const worker = processes.get(a.sessionKey)
    // Initialization is still between awaits when cancellation arrives.
    await manager.cancel(a.sessionKey, a.runId)
    await tick()
    assert.equal(worker.commands.some(command => command.type === 'send'), false)
    await manager.send(b.sessionKey, payload('b'))
    await tick()
    assert.equal(b.status, 'running')
    processes.get(b.sessionKey).crash(new Error('broken'))
    assert.equal(b.status, 'interrupted')
    assert.equal(a.status, 'idle')
  } finally { await manager.shutdown() }
})

test('permission and question queues are scoped to the session and support multiple pending questions', async () => {
  const { manager, processes } = fixture()
  try {
    const a = manager.create(process.cwd())
    const b = manager.create(process.cwd())
    await Promise.all([manager.send(a.sessionKey, payload('a')), manager.send(b.sessionKey, payload('b'))])
    await tick()
    const workerA = processes.get(a.sessionKey)
    const workerB = processes.get(b.sessionKey)
    workerA.emit({ type: 'question_request', id: 'q1', questions: [] })
    workerA.emit({ type: 'question_request', id: 'q2', questions: [] })
    workerB.emit({ type: 'permission_request', id: 'p' })
    assert.equal(a.question.id, 'q1')
    assert.equal(a.questionQueue.length, 2)
    await assert.rejects(manager.reply(b.sessionKey, b.runId, 'answer', { id: 'q1', answers: {} }), /失效/)
    await manager.reply(a.sessionKey, a.runId, 'answer', { id: 'q1', answers: {} })
    assert.equal(a.question.id, 'q2')
    assert.equal(a.status, 'waiting')
    assert.equal(b.permissionQueue.length, 1)
    await manager.reply(a.sessionKey, a.runId, 'answer', { id: 'q2', answers: null })
    assert.equal(a.question, null)
    assert.equal(a.status, 'running')
    assert.equal(b.status, 'waiting')
  } finally { await manager.shutdown() }
})

test('history loading and resumed worker initialization finish before send; canonical paths share identity', async () => {
  const order = []
  const { manager, processes } = fixture({ loadHistory: async () => { order.push('history'); return { messages: [] } } })
  try {
    const session = manager.create(process.cwd(), randomUUID(), true)
    assert.equal(sessionKey(process.cwd(), session.id), sessionKey(`${process.cwd()}/.`, session.id))
    await manager.send(session.sessionKey, payload('continue'))
    await tick()
    const commands = processes.get(session.sessionKey).commands
    assert.deepEqual(order, ['history'])
    assert.deepEqual(commands.map(command => command.type), ['initialize', 'set_permission_mode', 'send'])
    assert.equal(commands[0].data.resume, true)
  } finally { await manager.shutdown() }
})

test('warmup restores history once without submitting, changing activity or creating messages', async () => {
  const { manager, processes } = fixture()
  try {
    const session = manager.create(process.cwd(), randomUUID(), true)
    session.date = '2020-01-01T00:00:00Z'
    session.title = 'History'
    assert.deepEqual(await Promise.all([manager.warmup(session.sessionKey), manager.warmup(session.sessionKey)]), [true, true])
    const worker = processes.get(session.sessionKey)
    assert.equal(processes.size, 1)
    assert.deepEqual(worker.commands.map(command => command.type), ['initialize'])
    assert.equal(worker.commands[0].data.resume, true)
    assert.equal(session.messages.length, 1)
    assert.equal(session.runId, null)
    assert.equal(session.status, 'idle')
    assert.equal(session.date, '2020-01-01T00:00:00Z')
    assert.equal(session.title, 'History')
    await manager.send(session.sessionKey, payload('continue'))
    await tick()
    assert.equal(worker.commands.filter(command => command.type === 'initialize').length, 1)
    assert.equal(worker.commands.at(-1).type, 'send')
  } finally { await manager.shutdown() }
})

test('sending during warmup shares startup and applies the latest permission mode', async () => {
  let ready
  const { manager, processes } = fixture({ workerReady: new Promise(resolve => { ready = resolve }) })
  try {
    const session = manager.create(process.cwd())
    const warming = manager.warmup(session.sessionKey)
    await tick()
    const worker = processes.get(session.sessionKey)
    await manager.send(session.sessionKey, payload('first'))
    await manager.setPermissionMode(session.sessionKey, 'plan')
    assert.equal(session.status, 'starting')
    assert.equal(worker.commands.length, 0)
    ready()
    await warming
    await tick()
    assert.equal(processes.size, 1)
    assert.deepEqual(worker.commands.map(command => command.type), ['initialize', 'set_permission_mode', 'send'])
    assert.equal(worker.commands[1].data.mode, 'plan')
  } finally { ready(); await manager.shutdown() }
})

test('cancelling a submission during warmup prevents a late send', async () => {
  let ready
  const { manager, processes } = fixture({ workerReady: new Promise(resolve => { ready = resolve }) })
  try {
    const session = manager.create(process.cwd())
    const warming = manager.warmup(session.sessionKey)
    await tick()
    const worker = processes.get(session.sessionKey)
    await manager.send(session.sessionKey, payload('cancel me'))
    await manager.cancel(session.sessionKey, session.runId)
    ready()
    assert.equal(await warming, false)
    await tick()
    assert.equal(worker.stopped, true)
    assert.equal(worker.commands.some(command => command.type === 'send'), false)
    assert.equal(session.status, 'idle')
  } finally { ready(); await manager.shutdown() }
})

test('warmup replaces only speculative workers and respects running tasks and the worker limit', async () => {
  const { manager, processes, peak } = fixture({ maxWorkers: 1 })
  try {
    const a = manager.create(process.cwd())
    const b = manager.create(process.cwd())
    await manager.warmup(a.sessionKey)
    const first = processes.get(a.sessionKey)
    await manager.warmup(b.sessionKey)
    assert.equal(first.stopped, true)
    const second = processes.get(b.sessionKey)
    await manager.send(b.sessionKey, payload('working'))
    await tick()
    assert.equal(await manager.warmup(a.sessionKey), false)
    assert.equal(second.stopped, false)
    await manager.send(a.sessionKey, payload('queued'))
    assert.equal(a.status, 'queued')
    second.emit({ type: 'done' })
    await tick()
    await tick()
    assert.equal(a.status, 'running')
    assert.equal(peak(), 1)
  } finally { await manager.shutdown() }
})

test('failed speculative startup leaves the draft usable and the next submission retries', async () => {
  let rejectReady
  let attempts = 0
  const failedReady = new Promise((_resolve, reject) => { rejectReady = reject })
  const { manager, processes } = fixture({ workerReady: () => ++attempts === 1 ? failedReady : Promise.resolve() })
  try {
    const session = manager.create(process.cwd())
    const warming = manager.warmup(session.sessionKey)
    await tick()
    const worker = processes.get(session.sessionKey)
    rejectReady(new Error('startup failed'))
    assert.equal(await warming, false)
    assert.equal(worker.stopped, true)
    assert.equal(session.error, '')
    assert.equal(session.status, 'idle')
    await manager.send(session.sessionKey, payload('retry'))
    await tick()
    assert.notEqual(processes.get(session.sessionKey), worker)
    assert.equal(session.status, 'running')
  } finally { await manager.shutdown() }
})

test('unused warmup workers are reclaimed after the idle timeout', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { manager, processes } = fixture({ idleMs: 100 })
  try {
    const session = manager.create(process.cwd())
    await manager.warmup(session.sessionKey)
    const worker = processes.get(session.sessionKey)
    t.mock.timers.tick(100)
    await tick()
    assert.equal(worker.stopped, true)
    assert.equal(manager.workers.size, 0)
    assert.equal(session.status, 'idle')
  } finally { await manager.shutdown() }
})
