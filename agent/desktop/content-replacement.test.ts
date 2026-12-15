import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { createWorkerTransport } from '../../desktop/worker-transport.js'

test('desktop resume replays the persisted tool preview across turns', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'efrex-replacement-test-'))
  const sessionId = randomUUID()
  const toolUseId = 'call_restored_read'
  const preview = '<persisted-output>saved preview</persisted-output>'
  const requests: any[] = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      requests.push(await request.json())
      const chunk = (delta: unknown, finish_reason: string | null) =>
        `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta, finish_reason }] })}\n\n`
      return new Response(`${chunk({ role: 'assistant', content: 'Continued' }, null)}${chunk({}, 'stop')}data: [DONE]\n\n`, {
        headers: { 'Content-Type': 'text/event-stream' }
      })
    }
  })
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = workspace
  writeFileSync(path.join(workspace, 'settings.json'), JSON.stringify({ env: {
    AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL: 'test-model', Provider: 'OPENAI'
  } }))
  const projectDir = path.join(workspace, 'projects', workspace.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(projectDir, { recursive: true })
  const entries: any[] = []
  let parentUuid: string | null = null
  const append = (type: string, content: unknown) => {
    const uuid = randomUUID()
    entries.push({ type, uuid, parentUuid, sessionId, cwd: workspace, timestamp: new Date().toISOString(), isSidechain: false,
      message: { role: type, ...(type === 'assistant' ? { id: 'history', model: 'test-model', stop_reason: 'tool_use', usage: { input_tokens: 0, output_tokens: 0 } } : {}), content } })
    parentUuid = uuid
  }
  append('user', 'Read the file')
  entries.push({ type: 'turn_duration', isMeta: true, sessionId, userMessageUuid: parentUuid,
    runId: 'timing-only-marker', startedAt: 1000, endedAt: 3500, durationMs: 2500, status: 'done' })
  append('assistant', [{ type: 'tool_use', id: toolUseId, name: 'Read', input: { file_path: path.join(workspace, 'example.txt') } }])
  append('user', [{ type: 'tool_result', tool_use_id: toolUseId, content: 'original output\n'.repeat(20000) }])
  entries.push({ type: 'content-replacement', sessionId, replacements: [{ kind: 'tool-result', toolUseId, replacement: preview }] })
  writeFileSync(path.join(projectDir, `${sessionId}.jsonl`), entries.map(entry => JSON.stringify(entry)).join('\n') + '\n')
  const events: any[] = []
  const worker = createWorkerTransport({ workspace, id: sessionId }, event => events.push(event), error => events.push({ type: 'error', message: error.message }))
  try {
    await worker.ready
    await worker.command('initialize', { sessionId, resume: true })
    for (const text of ['Continue', 'Continue again']) {
      const start = events.length
      await worker.command('send', { text, runId: randomUUID() })
      const deadline = Date.now() + 10000
      while (!events.slice(start).some(event => ['done', 'error'].includes(event.type)) && Date.now() < deadline) await Bun.sleep(20)
      expect(events.slice(start).find(event => ['done', 'error'].includes(event.type))?.type).toBe('done')
    }
    expect(requests).toHaveLength(2)
    for (const request of requests) {
      expect(JSON.stringify(request.messages)).not.toMatch(/turn_duration|timing-only-marker|desktopRunId/)
      expect(request.messages.find((message: any) => message.role === 'tool' && message.tool_call_id === toolUseId)?.content).toBe(preview)
    }
  } finally {
    await worker.stop()
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(workspace, { recursive: true, force: true })
  }
})
