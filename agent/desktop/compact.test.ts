import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { createWorkerTransport } from '../../desktop/worker-transport.js'
import { loadDesktopSession } from '../../dist/agent-host.mjs'
import { restoreConversation } from '../../src/conversation.js'

test('desktop compaction keeps visible history and resumes from the summary', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'efrex-compact-'))
  const id = randomUUID()
  const requests: string[] = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      requests.push(await request.text())
      const content = requests.at(-1)?.includes('keep-api-marker') ? 'manual-summary'
        : requests.length === 1 ? 'summary-marker' : 'answer-marker'
      const chunk = (delta: object, finish_reason: string | null) =>
        'data: ' + JSON.stringify({ id: 'test', object: 'chat.completion.chunk', model: 'test-model', choices: [{ index: 0, delta, finish_reason }] }) + '\n\n'
      return new Response(chunk({ role: 'assistant', content }, null) + chunk({}, 'stop') + 'data: [DONE]\n\n', {
        headers: { 'Content-Type': 'text/event-stream' }
      })
    }
  })
  const previous = process.env.Efrex_CONFIG_DIR
  const previousGlobal = process.env.CONFIG_DIR
  process.env.CONFIG_DIR = workspace
  process.env.Efrex_CONFIG_DIR = workspace
  writeFileSync(path.join(workspace, 'settings.json'), JSON.stringify({ env: {
    AUTH_TOKEN: 'test', BASE_URL: 'http://127.0.0.1:' + server.port + '/v1', MODEL: 'test-model', Provider: 'OPENAI'
  } }))
  async function turn(text: string, resume: boolean, compactInstructions?: string) {
    const events: any[] = []
    const worker = createWorkerTransport({ workspace, id }, event => events.push(event), error => events.push({ type: 'error', message: error.message }))
    try {
      await worker.ready
      await worker.command('initialize', { sessionId: id, resume })
      await worker.command('send', { text, runId: randomUUID(), compactInstructions })
      const deadline = Date.now() + 9000
      while (!events.some(event => ['done', 'error'].includes(event.type)) && Date.now() < deadline) await Bun.sleep(20)
      expect(events.find(event => ['done', 'error'].includes(event.type))).toMatchObject({ type: 'done' })
      return events
    } finally {
      await worker.stop()
    }
  }
  const override = process.env.AUTOCOMPACT_PCT_OVERRIDE
  try {
    process.env.AUTOCOMPACT_PCT_OVERRIDE = '0.00001'
    const events = await turn('original-marker', false)
    expect(events.some(e => e.event?.type === 'compact_start')).toBe(true)
    expect(events.some(e => e.event?.subtype === 'compact_boundary')).toBe(true)
    expect(events.findLast(e => e.type === 'context_usage').used).toBeGreaterThan(0)
    expect(requests[1]).toContain('summary-marker')
    const history = await loadDesktopSession(workspace, id)
    const messages = restoreConversation(history.messages)
    expect(messages.map(m => m.content)).toEqual(['original-marker', 'answer-marker'])
    expect(messages[1].compaction).toBe('done')
    delete process.env.AUTOCOMPACT_PCT_OVERRIDE
    await turn('continue', true)
    expect(requests.at(-1)).toContain('summary-marker')
    expect(requests.at(-1)).not.toContain('original-marker')
    const before = requests.length
    const manual = await turn('/compact keep-api-marker', true, 'keep-api-marker')
    expect(requests).toHaveLength(before + 1)
    expect(requests.at(-1)).toContain('keep-api-marker')
    expect(requests.at(-1)).not.toContain('/compact keep-api-marker')
    expect(manual.some(event => event.event?.type === 'compact_start')).toBe(true)
    const restored = restoreConversation((await loadDesktopSession(workspace, id)).messages)
    expect(restored.at(-1)).toEqual({ role: 'compact', status: 'done' })
    expect(restored[0].content).toBe('original-marker')
    await turn('after-manual', true)
    expect(requests.at(-1)).toContain('manual-summary')
    expect(requests.at(-1)).not.toContain('summary-marker')
  } finally {
    server.stop()
    if (previousGlobal === undefined) delete process.env.CONFIG_DIR
    else process.env.CONFIG_DIR = previousGlobal
    if (override === undefined) delete process.env.AUTOCOMPACT_PCT_OVERRIDE
    else process.env.AUTOCOMPACT_PCT_OVERRIDE = override
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    for (let attempt = 0; ; attempt++) {
      try { rmSync(workspace, { recursive: true, force: true }); break }
      catch (error) { if (attempt === 5) throw error; await Bun.sleep(150) }
    }
  }
}, 30000)
