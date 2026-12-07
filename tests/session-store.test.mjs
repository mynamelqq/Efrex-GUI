import test from 'node:test'
import assert from 'node:assert/strict'
import { effectScope } from 'vue'
import { useSessionStore } from '../src/composables/useSessionStore.js'
import { createSessionState } from '../src/session-state.js'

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
