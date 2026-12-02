import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('desktop worker uses the original query pipeline and streams a reply', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-desktop-test-'))
  let requests = 0
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      requests++
      expect(new URL(request.url).pathname).toBe('/v1/chat/completions')
      const chunks = [
        { id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta: { role: 'assistant', content: 'Hello from core' }, finish_reason: null }] },
        { id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }
      ]
      return new Response(`${chunks.map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`, {
        headers: { 'Content-Type': 'text/event-stream' }
      })
    }
  })
  writeFileSync(path.join(configDir, 'settings.json'), JSON.stringify({ env: { AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL: 'test-model', Provider: 'OPENAI' } }))
  const child = Bun.spawn([process.execPath, 'desktop/worker.ts', process.cwd()], {
    cwd: process.cwd(), stdin: 'pipe', stdout: 'pipe', stderr: 'pipe',
    env: { ...process.env, Efrex_CONFIG_DIR: configDir, AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL: 'test-model', Provider: 'OPENAI' }
  })
  try {
    const reader = child.stdout.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    const events: any[] = []
    const deadline = Date.now() + 15000
    while (Date.now() < deadline) {
      const next = await Promise.race([reader.read(), Bun.sleep(15000).then(() => { throw new Error('worker timeout') })])
      if (next.done) break
      buffer += decoder.decode(next.value)
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line) continue
        const event = JSON.parse(line)
        events.push(event)
        if (event.type === 'ready') {
          expect(event.model).toBe('test-model')
          child.stdin.write(`${JSON.stringify({ type: 'send', text: 'Say hello' })}\n`)
        }
        if (event.type === 'done' || event.type === 'error') {
          expect(event.type).toBe('done')
          const assistant = events.find(item => item.type === 'event' && item.event?.type === 'assistant')?.event
          expect(assistant?.message?.content?.some((block: any) => block.type === 'text' && block.text.includes('Hello from core'))).toBe(true)
          expect(requests).toBeGreaterThan(0)
          return
        }
      }
    }
    throw new Error('worker ended without a response')
  } finally {
    child.kill()
    server.stop()
    rmSync(configDir, { recursive: true, force: true })
  }
})
