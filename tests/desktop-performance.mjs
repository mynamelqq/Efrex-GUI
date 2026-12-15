import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { effectScope, nextTick } from 'vue'
import { useSessionStore } from '../src/composables/useSessionStore.js'
import { createAssistant, appendText } from '../src/conversation.js'
import { createMarkdownStream, renderMarkdown } from '../src/markdown.js'
import { createSessionState } from '../src/session-state.js'
import { SessionRepository } from '../desktop/session-repository.js'
import { loadDesktopHistory } from '../dist/agent-host.mjs'

const root = mkdtempSync(path.join(tmpdir(), 'efrex-perf-'))
process.env.Efrex_CONFIG_DIR = root
const sessions = Array.from({ length: 100 }, (_, i) => createSessionState({
  id: randomUUID(), sessionKey: String(i), title: 'Session ' + i, workspace: root, persisted: true
}))
const scope = effectScope()
const store = scope.run(() => useSessionStore({
  snapshot: async () => ({ sessions, drafts: {} }),
  saveDraft: async () => {}
}))
const measure = async (label, count, task) => {
  const samples = []
  for (let i = 0; i < count; i++) {
    const start = performance.now()
    await task(i)
    samples.push(performance.now() - start)
  }
  samples.sort((a, b) => a - b)
  const median = samples[Math.floor(count / 2)]
  console.log(label, median.toFixed(3), 'ms (median of ' + count + ')')
}

try {
  await store.initialize()
  store.selectedKey.value = '0'
  const current = store.current.value
  const image = { id: 'test', kind: 'image', base64: 'a'.repeat(4 * 1024 * 1024) }
  for (const key of [null, '99', '0']) {
    if (key) store.entries.get(key).attachments = [image]
    await measure('typing (image in ' + (key ?? 'none') + ')', 40, async () => {
      current.draft += 'x'
      await nextTick()
    })
    if (key) store.entries.get(key).attachments = []
  }
  await store.flushDrafts()
  await measure('10,000 text chunks', 7, () => {
    const assistant = createAssistant()
    for (let i = 0; i < 10000; i++) appendText(assistant, 'abcdefg ')
    return assistant.content.length
  })
  const repository = new SessionRepository(path.join(root, 'state'))
  const paragraphs = Array.from({ length: 200 }, (_, i) =>
    '## Section ' + i + '\n\n**Result** with [link](src/index.js) and `inline code`.\n\n')
  for (const mode of ['full', 'incremental']) {
    await measure('Markdown ' + mode + ' / 200 updates', 5, () => {
      const stream = createMarkdownStream()
      const fences = new Map()
      let text = ''
      for (const paragraph of paragraphs) {
        text += paragraph
        if (mode === 'full') renderMarkdown(text, fences)
        else stream(text)
      }
    })
  }
  await measure('30 checkpoints / 100 sessions', 5, async () => {
    await Promise.all(Array.from({ length: 30 }, () => repository.checkpoint(sessions)))
  })
  const directory = path.join(root, 'projects', 'sample')
  mkdirSync(directory, { recursive: true })
  const line = JSON.stringify({ type: 'assistant', message: { content: 'x'.repeat(4096) } })
  for (const session of sessions.slice(0, 20)) {
    const first = JSON.stringify({ type: 'user', cwd: root, message: { content: session.title } })
    writeFileSync(path.join(directory, session.id + '.jsonl'), first + '\n' + (line + '\n').repeat(128))
  }
  await measure('first history scan (20 transcripts)', 1, () => loadDesktopHistory())
  await measure('unchanged history refresh', 7, () => loadDesktopHistory())
} finally {
  scope.stop()
  rmSync(root, { recursive: true, force: true })
}
