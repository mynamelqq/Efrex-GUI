import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sendAgent, commandAgent, stopAgent } from '../../desktop-agent.js'

test('approved desktop tool call executes through the CLI tool pipeline', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-permission-allow-test-'))
  let requests = 0
  const chunk = (delta: unknown, finish_reason: string | null) => `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta, finish_reason }] })}\n\n`
  const server = Bun.serve({
    port: 0,
    fetch() {
      requests++
      const body = requests === 1
        ? chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'powershell', arguments: JSON.stringify({ command: 'Write-Output desktop-allowed-marker', description: 'Test approved tool' }) } }] }, null) + chunk({}, 'tool_calls')
        : chunk({ role: 'assistant', content: 'Tool completed' }, null) + chunk({}, 'stop')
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
    id: 123459, isDestroyed: () => false, once: () => {},
    send: (_channel: string, event: any) => {
      events.push(event)
      if (event.type === 'permission_request') commandAgent(123459, 'permission', { id: event.id, allowed: true })
      if (event.type === 'done' || event.type === 'error' || event.type === 'exit') finish(event)
    }
  }
  try {
    await sendAgent(webContents, 'Run the test command', process.cwd())
    const result = await Promise.race([completed, Bun.sleep(10000).then(() => { throw new Error('permission allow timeout') })])
    expect(result.type).toBe('done')
    expect(events.some(event => event.type === 'permission_request' && event.tool === 'powershell')).toBe(true)
    expect(events.some(event => event.type === 'event' && event.event?.type === 'user' && JSON.stringify(event.event.message?.content).includes('desktop-allowed-marker'))).toBe(true)
    expect(requests).toBeGreaterThan(1)
  } finally {
    await stopAgent(webContents.id)
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(configDir, { recursive: true, force: true })
  }
})
