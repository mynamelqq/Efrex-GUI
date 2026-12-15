import test from 'node:test'
import assert from 'node:assert/strict'
import { effectScope } from 'vue'
import { useSessionStore } from '../src/composables/useSessionStore.js'
import { createSessionState } from '../src/session-state.js'
import { nextTick } from 'vue'

test('permission changes stay pending until confirmed and failures stay with the initiating session', async () => {
  const scope = effectScope()
  let rejectChange
  let calls = 0
  const store = scope.run(() => useSessionStore({
    snapshot: async () => ({
      sessions: ['a', 'b'].map(id => ({ ...createSessionState({ sessionKey: id, id }), loaded: true })),
      drafts: {}
    }),
    setPermissionMode: () => {
      calls++
      return new Promise((resolve, reject) => { rejectChange = reject })
    }
  }))
  try {
    await store.initialize()
    await store.select({ sessionKey: 'a' })
    const first = store.current.value
    const pending = store.setPermissionMode('plan')
    assert.equal(first.permissionMode, 'default')
    assert.equal(store.changingPermissionMode.value, true)
    await store.setPermissionMode('acceptEdits')
    assert.equal(calls, 1)
    await store.select({ sessionKey: 'b' })
    assert.equal(store.changingPermissionMode.value, false)
    store.onEvent({ sessionKey: 'b', seq: 1, event: { type: 'permission_mode', mode: 'plan' } })
    rejectChange(new Error('worker failed'))
    await pending
    assert.equal(store.current.value.permissionMode, 'plan')
    assert.equal(store.current.value.error, '')
    assert.equal(first.permissionMode, 'default')
    assert.match(first.error, /worker failed/)
    await store.select(first)
    assert.equal(store.changingPermissionMode.value, false)
  } finally { scope.stop() }
})

test('switching sessions cancels Bypass and ignores a late confirmation', async () => {
  const scope = effectScope()
  const decisions = []
  const store = scope.run(() => useSessionStore({
    snapshot: async () => ({
      sessions: ['a', 'b'].map(id => ({ ...createSessionState({ sessionKey: id, id }), loaded: true })),
      drafts: {}
    }),
    setPermissionMode: async () => ({ requestId: 'token', workspace: 'project' }),
    confirmBypass: async decision => decisions.push(decision)
  }))
  try {
    await store.initialize()
    await store.select({ sessionKey: 'a' })
    const pending = store.setPermissionMode('bypassPermissions')
    await nextTick()
    assert.equal(store.bypassRequest.value.workspace, 'project')
    await store.select({ sessionKey: 'b' })
    assert.equal(store.bypassRequest.value, null)
    store.decideBypass(true)
    await pending
    assert.deepEqual(decisions, [{ sessionKey: 'a', requestId: 'token', allowed: false }])
    assert.equal(store.entries.get('a').permissionMode, 'default')
    assert.equal(store.current.value.permissionMode, 'default')
  } finally { scope.stop() }
})

test('image submissions clone reactive attachments before crossing IPC', async () => {
  const scope = effectScope()
  const calls = []
  const store = scope.run(() => useSessionStore({
    snapshot: async () => ({ sessions: [createSessionState({ sessionKey: 'a', id: 'a', workspace: 'project' })], drafts: {} }),
    saveDraft: async () => {},
    send: async payload => { calls.push(structuredClone(payload)) }
  }))
  try {
    await store.initialize()
    const target = store.entries.get('a')
    target.attachments = [{ id: 'image', kind: 'image', base64: 'aGVsbG8=', mediaType: 'image/png' }]
    const images = target.attachments.map(item => ({ data: item.base64, mediaType: item.mediaType }))
    assert.throws(() => structuredClone([...target.attachments]))
    assert.equal(await store.send(target, { text: '', images, rawAttachments: [...target.attachments] }), true)
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0].images, images)
    assert.equal(calls[0].rawDraft.attachments[0].base64, 'aGVsbG8=')
    assert.equal('rawAttachments' in calls[0], false)
    assert.equal(target.attachments.length, 0)
  } finally { await store.flushDrafts(); scope.stop() }
})

test('selection persistence follows navigation and ignores background events', async () => {
  const scope = effectScope()
  const selected = []
  const store = scope.run(() => useSessionStore({
    snapshot: async () => ({ sessions: ['a', 'b'].map(id => ({ ...createSessionState({ sessionKey: id, id, workspace: 'project' }), loaded: true })), drafts: {}, focus: 'a' }),
    saveDraft: async () => {},
    saveSelection: async payload => selected.push(payload.sessionKey)
  }))
  try {
    assert.equal(await store.initialize(), 'a')
    assert.deepEqual(selected, [])
    await store.select({ sessionKey: 'a' })
    await store.select({ sessionKey: 'b' })
    store.onEvent({ sessionKey: 'a', seq: 1, event: { type: 'done' } })
    assert.deepEqual(selected, ['a', 'b'])
    store.selectedKey.value = 'home'
    assert.deepEqual(selected, ['a', 'b', 'home'])
  } finally { await store.flushDrafts(); scope.stop() }
})

test('warmup follows the selected session, merges quick navigation and stops with the store', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const scope = effectScope()
  const calls = []
  const store = scope.run(() => useSessionStore({
    snapshot: async () => ({ sessions: ['a', 'b'].map(id => createSessionState({ sessionKey: id, id, workspace: 'project' })), drafts: {} }),
    saveDraft: async () => {},
    warmup: async payload => { calls.push(payload.sessionKey); return true }
  }))
  try {
    await store.initialize()
    for (const session of store.entries.values()) session.loaded = true
    await store.select({ sessionKey: 'a' })
    await store.select({ sessionKey: 'b' })
    await nextTick()
    t.mock.timers.tick(200)
    assert.deepEqual(calls, ['b'])
    store.entries.get('a').draft = 'background edit'
    await nextTick()
    t.mock.timers.tick(200)
    assert.deepEqual(calls, ['b'])
    store.current.value.draft = 'first input'
    await nextTick()
    store.current.value.status = 'running'
    t.mock.timers.tick(200)
    assert.deepEqual(calls, ['b'])
    await store.select({ sessionKey: 'a' })
    await nextTick()
    scope.stop()
    t.mock.timers.tick(200)
    assert.deepEqual(calls, ['b'])
  } finally { await store.flushDrafts(); scope.stop() }
})

test('message queue preserves attachment snapshots, drains in order in background and keeps new draft', async () => {
  const scope = effectScope()
  const calls = []
  let store
  let seq = 0
  const event = (type, extra = {}) => store.onEvent({ sessionKey: 'a', runId: 'run-' + calls.length, seq: ++seq, event: { type, ...extra } })
  store = scope.run(() => useSessionStore({
    snapshot: async () => ({ sessions: [createSessionState({ sessionKey: 'a', id: 'a', workspace: 'project' })], drafts: {} }),
    saveDraft: async () => {},
    send: async payload => { structuredClone(payload); calls.push(payload); event('submitted', { text: payload.text }) }
  }))
  try {
    await store.initialize()
    const target = store.entries.get('a')
    target.draft = 'first'
    await store.send(target, { text: 'first' })
    target.draft = 'second'
    target.attachments = [{ id: 'image', kind: 'image', base64: 'snapshot' }]
    await store.send(target, { text: 'second', images: [{ base64: 'snapshot' }] })
    assert.equal(target.draft, '')
    assert.equal(target.attachments.length, 0)
    target.draft = 'third'
    await store.send(target, { text: 'third' })
    target.draft = 'second'
    event('done')
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls.map(call => call.text), ['first', 'second'])
    assert.equal(calls[1].rawDraft.attachments[0].base64, 'snapshot')
    assert.equal(target.draft, 'second')
    event('done')
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls.map(call => call.text), ['first', 'second', 'third'])
    assert.equal(target.queuedMessages.length, 0)
  } finally { await store.flushDrafts(); scope.stop() }
})

test('send now prioritizes chosen entry and waits for cancellation event before sending', async () => {
  const scope = effectScope()
  const calls = []
  const cancellations = []
  let store
  let seq = 0
  const event = (type, extra = {}) => store.onEvent({ sessionKey: 'a', runId: 'run-' + calls.length, seq: ++seq, event: { type, ...extra } })
  store = scope.run(() => useSessionStore({
    snapshot: async () => ({ sessions: [createSessionState({ sessionKey: 'a', id: 'a', workspace: 'project' })], drafts: {} }),
    saveDraft: async () => {},
    send: async payload => { calls.push(payload); event('submitted', { text: payload.text }) },
    cancel: async payload => { cancellations.push(payload) }
  }))
  try {
    await store.initialize()
    const target = store.entries.get('a')
    await store.send(target, { text: 'first' })
    await store.send(target, { text: 'second' })
    await store.send(target, { text: 'urgent' })
    await store.sendQueuedNow(target, target.queuedMessages[1].id)
    assert.equal(cancellations.length, 1)
    assert.equal(calls.length, 1)
    event('cancelled')
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls.map(call => call.text), ['first', 'urgent'])
    event('done')
    await new Promise(resolve => setImmediate(resolve))
    assert.deepEqual(calls.map(call => call.text), ['first', 'urgent', 'second'])
  } finally { await store.flushDrafts(); scope.stop() }
})

test('failed queued send stays available without retrying in a loop', async () => {
  const scope = effectScope()
  let attempts = 0
  const store = scope.run(() => useSessionStore({
    snapshot: async () => ({ sessions: [createSessionState({ sessionKey: 'a', id: 'a', workspace: 'project' })], drafts: {} }),
    saveDraft: async () => {},
    send: async () => { attempts++; throw new Error('offline') }
  }))
  try {
    await store.initialize()
    const target = store.entries.get('a')
    store.onEvent({ sessionKey: 'a', runId: 'r', seq: 1, event: { type: 'submitted', text: 'first' } })
    await store.send(target, { text: 'second' })
    store.onEvent({ sessionKey: 'a', runId: 'r', seq: 2, event: { type: 'done' } })
    await new Promise(resolve => setImmediate(resolve))
    await nextTick()
    assert.equal(attempts, 1)
    assert.equal(target.queuedMessages.length, 1)
    assert.equal(target.error, 'offline')
    await store.sendQueuedNow(target, target.queuedMessages[0].id)
    assert.equal(attempts, 2)
  } finally { await store.flushDrafts(); scope.stop() }
})

test('history refresh and loading do not mark untouched sessions unread after another task completes', async () => {
  const scope = effectScope()
  const metadata = key => createSessionState({ sessionKey: key, id: key, workspace: 'project' })
  const store = scope.run(() => useSessionStore({
    snapshot: async () => ({ sessions: [metadata('active'), metadata('untouched')], drafts: {} }),
    saveDraft: async () => {}
  }))
  try {
    await store.initialize()
    store.selectedKey.value = 'active'
    store.onEvent({ sessionKey: 'active', seq: 1, runId: 'run', event: { type: 'submitted', text: 'start' } })
    store.onEvent({ sessionKey: 'active', seq: 2, runId: 'run', event: { type: 'done' } })
    store.onEvent({ sessionKey: 'untouched', seq: 1, event: { type: 'metadata', title: 'History', date: '2026-12-05T00:00:00Z' } })
    store.onEvent({ sessionKey: 'untouched', seq: 2, event: { type: 'history_loaded', messages: [] } })
    store.onEvent({ sessionKey: 'untouched', seq: 3, event: { type: 'tasks', tasks: [] } })
    assert.equal(store.entries.get('untouched').unread, false)
    assert.equal(store.entries.get('untouched').status, 'idle')
    store.onEvent({ sessionKey: 'untouched', seq: 4, runId: 'background', event: { type: 'submitted', text: 'actual task' } })
    store.onEvent({ sessionKey: 'untouched', seq: 5, runId: 'background', event: { type: 'done' } })
    assert.equal(store.entries.get('untouched').unread, true)
    assert.equal(store.entries.get('untouched').status, 'idle')
  } finally { scope.stop() }
})

test('background events, per-session drafts and navigation stay isolated', async () => {
  const scope = effectScope()
  const saved = []
  const metadata = key => createSessionState({ sessionKey: key, id: key, workspace: 'project' })
  const api = {
    snapshot: async () => ({ sessions: [metadata('a'), metadata('b')], drafts: {}, focus: null }),
    saveDraft: async value => saved.push(value),
    load: async ({ sessionKey }) => ({ ...metadata(sessionKey), loaded: true })
  }
  const store = scope.run(() => useSessionStore(api))
  try {
    await store.initialize()
    await store.select(metadata('a'))
    store.current.value.draft = 'A draft'
    await store.select(metadata('b'))
    store.current.value.draft = 'B draft'
    store.onEvent({ sessionKey: 'a', runId: 'run-a', seq: 1, event: { type: 'submitted', text: 'A' } })
    store.onEvent({ sessionKey: 'a', runId: 'run-a', seq: 2, event: { type: 'text', text: 'A result' } })
    assert.equal(store.current.value.messages.length, 0)
    assert.equal(store.entries.get('a').messages.at(-1).content, 'A result')
    await store.select(metadata('a'))
    assert.equal(store.current.value.draft, 'A draft')
    assert.equal(store.entries.get('b').draft, 'B draft')
    store.onEvent({ sessionKey: 'a', runId: 'old', seq: 3, event: { type: 'done' } })
    assert.equal(store.current.value.status, 'queued')
    await store.flushDrafts()
    assert.ok(saved.some(value => value.key === 'a' && value.draft.text === 'A draft'))
  } finally { scope.stop() }
})

test('accepted send clears only its draft snapshot; send failure retains attachments', async () => {
  const scope = effectScope()
  let resolveSend
  const api = {
    snapshot: async () => ({ sessions: [createSessionState({ sessionKey: 'a', id: 'a', workspace: 'project' })], drafts: {} }),
    saveDraft: async () => {},
    send: () => new Promise(resolve => { resolveSend = resolve })
  }
  const store = scope.run(() => useSessionStore(api))
  try {
    await store.initialize()
    const target = store.entries.get('a')
    target.draft = 'submitted'
    target.attachments = [{ id: 'one', path: 'selected.txt' }]
    const sending = store.send(target, { text: 'submitted' })
    target.draft = 'new input'
    target.attachments.push({ id: 'two', path: 'new.txt' })
    resolveSend({ runId: 'r' })
    await sending
    assert.equal(target.draft, 'new input')
    assert.deepEqual(target.attachments.map(item => item.id), ['two'])
    api.send = async () => { throw new Error('failed') }
    await store.send(target, { text: 'new input' })
    assert.equal(target.draft, 'new input')
    assert.equal(target.attachments.length, 1)
    target.attachments[0].needsReauthorize = true
    assert.equal(await store.send(target, { text: 'new input' }), false)
    assert.match(target.error, /重新选择/)
  } finally { await store.flushDrafts(); scope.stop() }
})
