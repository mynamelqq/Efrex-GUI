import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sendAgent, commandAgent, stopAgent } from '../../desktop-agent.js'

test('desktop agent can write a file in its selected workspace', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'efrex-write-test-'))
  const filePath = path.join(workspace, 'generated.txt')
  let requests = 0
  const chunk = (delta: unknown, finish_reason: string | null) => `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta, finish_reason }] })}\n\n`
  const server = Bun.serve({
    port: 0,
    fetch() {
      requests++
      const body = requests === 1
        ? chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_write', type: 'function', function: { name: 'Write', arguments: JSON.stringify({ file_path: filePath, content: 'Created by desktop agent\n' }) } }] }, null) + chunk({}, 'tool_calls')
        : chunk({ role: 'assistant', content: 'File created' }, null) + chunk({}, 'stop')
      return new Response(`${body}data: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } })
    }
  })
  writeFileSync(path.join(workspace, 'settings.json'), JSON.stringify({ env: { AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL: 'test-model', Provider: 'OPENAI' } }))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = workspace
  const events: any[] = []
  let finish: (event: any) => void
  const completed = new Promise<any>(resolve => { finish = resolve })
  const webContents = {
    id: 123462, isDestroyed: () => false, once: () => {},
    send: (_channel: string, event: any) => {
      events.push(event)
      if (event.type === 'permission_request') commandAgent(123462, 'permission', { id: event.id, allowed: true })
      if (event.type === 'done' || event.type === 'error' || event.type === 'exit') finish(event)
    }
  }
  try {
    await sendAgent(webContents, 'Create generated.txt', workspace)
    const result = await Promise.race([completed, Bun.sleep(10000).then(() => { throw new Error('file write timeout') })])
    expect(result.type).toBe('done')
    expect(existsSync(filePath)).toBe(true)
    expect(readFileSync(filePath, 'utf8')).toBe('Created by desktop agent\n')
    expect(events.some(event => event.type === 'event' && event.event?.type === 'user' && JSON.stringify(event.event.message?.content).includes('generated.txt'))).toBe(true)
  } finally {
    await stopAgent(webContents.id)
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(workspace, { recursive: true, force: true })
  }
})
