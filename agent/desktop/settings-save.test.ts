import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { commandAgent, sendAgent, startAgent, stopAgent } from '../../desktop-agent.js'

test('desktop saves CLI user settings and uses them for the next request', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-settings-save-test-'))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = configDir
  const requests: Array<{ authorization: string; body: string }> = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      requests.push({ authorization: request.headers.get('authorization') || '', body: await request.text() })
      return new Response(
        `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'desktop-model', choices: [{ index: 0, delta: { role: 'assistant', content: 'Configured' }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'desktop-model', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
        { headers: { 'Content-Type': 'text/event-stream' } }
      )
    }
  })
  const events: any[] = []
  let finishSaved: (event: any) => void
  let finishDone: (event: any) => void
  const saved = new Promise<any>(resolve => { finishSaved = resolve })
  const done = new Promise<any>(resolve => { finishDone = resolve })
  const webContents = {
    id: 123466, isDestroyed: () => false, once: () => {},
    send: (_channel: string, event: any) => {
      events.push(event)
      if (event.type === 'settings_saved' || event.type === 'settings_error') finishSaved(event)
      if (event.type === 'done' || event.type === 'error' || event.type === 'exit') finishDone(event)
    }
  }
  try {
    await startAgent(webContents, configDir)
    commandAgent(webContents.id, 'save_settings', { value: { provider: 'openai', model: 'desktop-model', baseUrl: `http://127.0.0.1:${server.port}/v1`, apiKey: 'desktop-secret' } })
    expect((await Promise.race([saved, Bun.sleep(10000).then(() => { throw new Error('settings save timeout') })])).type).toBe('settings_saved')
    const written = JSON.parse(readFileSync(path.join(configDir, 'settings.json'), 'utf8'))
    expect(written.env.AUTH_TOKEN).toBe('desktop-secret')
    expect(written.model).toBe('desktop-model')
    expect(events.some(event => event.type === 'settings_snapshot' && event.model === 'desktop-model' && event.hasToken === true)).toBe(true)
    expect(JSON.stringify(events)).not.toContain('desktop-secret')
    await sendAgent(webContents, 'Use saved connection', configDir)
    expect((await Promise.race([done, Bun.sleep(10000).then(() => { throw new Error(`saved connection request timeout: ${JSON.stringify(events.filter(event => ['error', 'exit', 'settings', 'settings_error', 'mcp_error'].includes(event.type)))}`) })])).type).toBe('done')
    expect(requests.length).toBeGreaterThan(0)
    expect(requests[0].authorization).toBe('Bearer desktop-secret')
    expect(requests[0].body).toContain('desktop-model')
  } finally {
    await stopAgent(webContents.id)
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    for (let attempt = 0; attempt < 5; attempt++) {
      try { rmSync(configDir, { recursive: true, force: true }); break }
      catch (error) { if (attempt === 4) throw error; await Bun.sleep(100) }
    }
  }
})
