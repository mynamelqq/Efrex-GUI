import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('cancelled desktop request releases the worker for the next prompt', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-cancel-test-'))
  let requests = 0
  const response = (text: string) => new Response(
    `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta: { role: 'assistant', content: text }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
    { headers: { 'Content-Type': 'text/event-stream' } }
  )
  const server = Bun.serve({
    port: 0,
    async fetch() {
      requests++
      if (requests === 1) {
        setTimeout(() => send('cancel'), 50)
        await Bun.sleep(3000)
      }
      return response(requests === 1 ? 'First response' : 'Second response')
    }
  })
  writeFileSync(path.join(configDir, 'settings.json'), JSON.stringify({ env: { AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL: 'test-model', Provider: 'OPENAI' } }))
  const child = Bun.spawn([process.execPath, 'desktop/worker.ts', process.cwd()], {
    cwd: process.cwd(), stdin: 'pipe', stdout: 'pipe', stderr: 'pipe',
    env: { ...process.env, Efrex_CONFIG_DIR: configDir }
  })
  const send = (type: string, text?: string) => child.stdin.write(`${JSON.stringify({ type, text })}\n`)
  try {
    const reader = child.stdout.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let firstTerminal = false
    let sessionId = ''
    let secondSent = false
    const deadline = Date.now() + 12000
    while (Date.now() < deadline) {
      const next = await Promise.race([reader.read(), Bun.sleep(12000).then(() => { throw new Error('cancel timeout') })])
      if (next.done) break
      buffer += decoder.decode(next.value)
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line) continue
        const event = JSON.parse(line)
        if (event.type === 'session_active') sessionId = event.id
        if (event.type === 'ready') send('send', 'First prompt')
        if (event.type === 'cancelled' && !firstTerminal) {
          const file = path.join(configDir, 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-'), sessionId + '.jsonl')
          const turns = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line))
            .filter(entry => entry.type === 'turn_duration')
          expect(turns).toHaveLength(1)
          expect(turns[0]).toMatchObject({ isMeta: true, status: 'cancelled', durationMs: event.durationMs })
          expect(turns[0].uuid).toBeUndefined()
          firstTerminal = true
          send('send', 'Second prompt')
          secondSent = true
        } else if ((event.type === 'done' || event.type === 'error') && secondSent) {
          expect(event.type).toBe('done')
          expect(requests).toBeGreaterThan(1)
          return
        }
      }
    }
    throw new Error('second request did not complete')
  } finally {
    child.kill()
    server.stop()
    rmSync(configDir, { recursive: true, force: true })
  }
})
