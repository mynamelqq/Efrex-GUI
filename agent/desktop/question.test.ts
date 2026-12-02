import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sendAgent, commandAgent, stopAgent } from '../../desktop-agent.js'

test('AskUserQuestion returns desktop answers to the original tool', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-question-test-'))
  let requests = 0
  const chunk = (delta: unknown, finish_reason: string | null) => `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta, finish_reason }] })}\n\n`
  const server = Bun.serve({
    port: 0,
    fetch() {
      requests++
      const body = requests === 1
        ? chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'AskUserQuestion', arguments: JSON.stringify({ questions: [{ question: 'Choose one?', header: 'Choice', options: [{ label: 'A', description: 'First' }, { label: 'B', description: 'Second' }], multiSelect: false }] }) } }] }, null) + chunk({}, 'tool_calls')
        : chunk({ role: 'assistant', content: 'You chose A' }, null) + chunk({}, 'stop')
      return new Response(`${body}data: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } })
    }
  })
  writeFileSync(path.join(configDir, 'settings.json'), JSON.stringify({ env: { AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL: 'test-model', Provider: 'OPENAI' } }))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = configDir
  const events: any[] = []
  let finish: (event: any) => void
  const completed = new Promise<any>(resolve => { finish = resolve })
  const webContents = {
    id: 123457, isDestroyed: () => false, once: () => {},
    send: (_channel: string, event: any) => {
      events.push(event)
      if (event.type === 'question_request') commandAgent(123457, 'answer', { id: event.id, answers: { 'Choose one?': 'A' } })
      if (event.type === 'done' || event.type === 'error' || event.type === 'exit') finish(event)
    }
  }
  try {
    await sendAgent(webContents, 'Ask me a question', process.cwd())
    const result = await Promise.race([completed, Bun.sleep(10000).then(() => { throw new Error('question timeout') })])
    expect(result.type).toBe('done')
    expect(events.some(event => event.type === 'question_request')).toBe(true)
    expect(events.some(event => event.type === 'event' && event.event?.type === 'assistant' && event.event.message?.content?.some((block: any) => block.type === 'text' && block.text.includes('You chose A')))).toBe(true)
    expect(requests).toBeGreaterThan(1)
  } finally {
    stopAgent(webContents.id)
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(configDir, { recursive: true, force: true })
  }
})
