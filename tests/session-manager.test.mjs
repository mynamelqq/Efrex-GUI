import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { SessionProcessManager, sessionKey } from '../desktop/session-manager.js'

const tick = () => new Promise(resolve => setImmediate(resolve))
const payload = text => ({ text, submissionId: randomUUID() })

function fixture(options = {}) {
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
        emit, crash, commands: [], ready: Promise.resolve(), stopped: false,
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
  const { manager, processes, peak } = fixture()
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
