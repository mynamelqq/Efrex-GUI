import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { effectScope } from 'vue'
import { loadDesktopHistory } from '../dist/agent-host.mjs'
import { SessionProcessManager } from '../desktop/session-manager.js'
import { SessionRepository } from '../desktop/session-repository.js'
import { useSessionStore } from '../src/composables/useSessionStore.js'
import { createSessionState } from '../src/session-state.js'
import { createMarkdownStream, renderMarkdown } from '../src/markdown.js'
import { messageRange } from '../src/composables/useMessageWindow.js'

test('virtual window accounts for both spacer gaps and keeps both ends reachable', () => {
  const offsets = Array.from({ length: 1001 }, (_, i) => i * 100)
  assert.equal(messageRange(offsets, 0, 800).before, 0)
  assert.equal(messageRange(offsets, 99200, 800).after, 0)
  const { start, end, before, after } = messageRange(offsets, 50000, 800)
  assert.ok(start < 500 && end > 508 && end - start < 30)
  assert.equal(before + after + 48 + (end - start) * 100, offsets.at(-1))
  assert.equal(messageRange(offsets.slice(0, 11), 0, 800).virtual, false)
})

test('streamed Markdown matches full parsing at every prefix and after replacement', () => {
  const stream = createMarkdownStream()
  let fixed = ''
  const check = text => {
    const patch = stream(text)
    fixed = (patch.reset ? '' : fixed) + patch.stable
    assert.equal(fixed + patch.tail, renderMarkdown(text), text)
  }
  const sample = [
    '# Title', 'A **bold** [link][ref]', '- a\n\n  - nested\n\n- b',
    '> quote\n>\n> body', '~~~js\nconst a = 2\n\n// x\n~~~',
    '| A | B |\n|---|---|\n|1|2|', 'Title\n===', 'end\nnext'
  ].join('\n\n')
  for (let i = 1; i <= sample.length; i++) check(sample.slice(0, i))
  assert.ok(fixed.includes('md-code-block'))
  check(sample + '\n\n[ref]: https://example.org')
  check('new\r\n\r\ntext\r\n')
  assert.ok(fixed.includes('new'))
  check('new\r\n\r\ntext\r\nmore')
  check('')
})
import { createAssistant, appendText, finishAssistant } from '../src/conversation.js'
import { createDiffView } from '../src/utils/structuredDiff.js'

function fixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'efrex-performance-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  return directory
}

test('typing only saves the changed draft and reuses acknowledged image assets', async t => {
  const repo = new SessionRepository(fixture(t))
  const calls = []
  const scope = effectScope()
  t.after(() => scope.stop())
  const store = scope.run(() => useSessionStore({
    snapshot: async () => ({
      sessions: ['a', 'b'].map(id => createSessionState({ id, sessionKey: id, workspace: 'test', title: id })),
      drafts: {}
    }),
    saveDraft: ({ key, draft }) => {
      calls.push({ key, draft })
      return repo.saveDraft(key, draft)
    }
  }))
  await store.initialize()
  const a = store.entries.get('a')
  const b = store.entries.get('b')
  a.attachments.push({ id: 'image', kind: 'image', base64: 'aW1hZ2U=' })
  await store.flushDrafts()
  const sidebar = store.sessions.value
  a.draft = 'one'
  a.draft = 'two'
  b.scrollTop = 10
  b.seq++
  await store.flushDrafts()
  assert.equal(store.sessions.value, sidebar)
  assert.deepEqual(calls.map(item => item.key), ['a', 'a'])
  const saved = calls[1].draft
  assert.equal(saved.text, 'two')
  assert.equal(saved.attachments[0].base64, undefined)
  assert.match(saved.attachments[0].assetId, /^[a-f0-9]{64}$/)
  assert.equal(new SessionRepository(repo.directory).recoverDrafts().a.attachments[0].base64, 'aW1hZ2U=')
  a.attachments[0].base64 = 'bmV3'
  await store.flushDrafts()
  assert.equal(calls[2].draft.attachments[0].base64, 'bmV3')
})

test('writes coalesce, serialize across batches and recover after a failed write', async t => {
  const repo = new SessionRepository(fixture(t))
  const write = repo.writeSnapshot.bind(repo)
  let count = 0
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  repo.writeSnapshot = async () => {
    count++
    if (count === 1) {
      started.resolve()
      await release.promise
      throw new Error('simulated write failure')
    }
    await write()
  }
  const first = Promise.all([repo.checkpoint([]), repo.saveDraft('a', { text: 'old', revision: 1 })])
  await started.promise
  const next = repo.saveDraft('a', { text: 'new', revision: 2 })
  release.resolve()
  await assert.rejects(first, /simulated write failure/)
  await next
  assert.equal(count, 2)
  assert.equal(new SessionRepository(repo.directory).drafts.a.text, 'new')
})

test('lazy snapshots keep active turns and fetch idle messages only when selected', async () => {
  const manager = new SessionProcessManager()
  const session = manager.create(process.cwd())
  manager.emit(session, { type: 'submitted', text: 'hello' }, 'run')
  session.pendingSubmission = { text: 'hello', rawDraft: {} }
  const running = manager.snapshot({ lazy: true })[0]
  assert.equal(running.messages.length, 2)
  assert.equal('pendingSubmission' in running, false)
  manager.emit(session, { type: 'done' }, 'run')
  const idle = manager.snapshot({ lazy: true })[0]
  assert.equal(idle.loaded, false)
  assert.equal(idle.messages.length, 0)
  assert.equal((await manager.load(session.sessionKey)).messages[0].content, 'hello')
})

test('history index observes CLI renames and deletion', async t => {
  const root = fixture(t)
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = root
  t.after(() => {
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
  })
  const project = path.join(root, 'projects', 'sample')
  mkdirSync(project, { recursive: true })
  const file = path.join(project, randomUUID() + '.jsonl')
  writeFileSync(file, JSON.stringify({ cwd: root, type: 'user', message: { content: 'initial' } }) + '\n')
  const first = await loadDesktopHistory()
  assert.equal(first[0].title, 'initial')
  assert.deepEqual(await loadDesktopHistory(), first)
  appendFileSync(file, JSON.stringify({ type: 'custom-title', customTitle: 'updated' }) + '\n')
  assert.equal((await loadDesktopHistory())[0].title, 'updated')
  rmSync(file)
  assert.deepEqual(await loadDesktopHistory(), [])
})

test('streaming text distinguishes split control messages from ordinary prefixes', () => {
  const hidden = createAssistant()
  for (const part of [' [Request ', 'interrupted by user]', '\n']) appendText(hidden, part)
  finishAssistant(hidden)
  assert.equal(hidden.content, '')
  const visible = createAssistant()
  for (const part of [' No ', 'response', ' needed', ' today.']) appendText(visible, part)
  finishAssistant(visible)
  assert.equal(visible.content, ' No response needed today.')
})

test('streaming Markdown reuses unchanged fences and invalidates changed content', () => {
  const cache = new Map()
  const code = '~~~js\nconst answer = 42\n~~~\n'
  renderMarkdown(code, cache)
  const entry = cache.get(0)
  assert.ok(entry)
  assert.equal(renderMarkdown(code + 'more', cache), renderMarkdown(code + 'more'))
  assert.equal(cache.get(0), entry)
  const changed = code.replace('42', '99')
  assert.equal(renderMarkdown(changed, cache), renderMarkdown(changed))
  assert.notEqual(cache.get(0), entry)
})

test('diff rows are built lazily and reused after expanding a file', () => {
  let reads = 0
  const view = createDiffView({
    filePath: 'test.js', finalContent: 'let x = 1\n',
    get hunks() {
      reads++
      return [{ oldStart: 1, newStart: 1, lines: ['+let x = 1'] }]
    }
  })
  assert.equal(reads, 0)
  assert.equal(view.blocks[0].rows[0].code, 'let x = 1')
  assert.equal(view.blocks, view.blocks)
  assert.equal(reads, 1)
})
