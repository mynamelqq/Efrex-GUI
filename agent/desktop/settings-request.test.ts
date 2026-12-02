import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sendAgent, stopAgent } from '../../desktop-agent.js'

test('settings cache invalidation changes the next model endpoint', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-settings-request-test-'))
  const settingsFile = path.join(configDir, 'settings.json')
  const requests = [0, 0]
  const authHeaders: string[] = []
  const serve = (index: number) => Bun.serve({
    port: 0,
    fetch(request) {
      requests[index]++
      if (index === 1) authHeaders.push(request.headers.get('authorization') || '')
      return new Response(
        `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: `model-${index}`, choices: [{ index: 0, delta: { role: 'assistant', content: `Endpoint ${index}` }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: `model-${index}`, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
        { headers: { 'Content-Type': 'text/event-stream' } }
      )
    }
  })
  const firstServer = serve(0)
  const secondServer = serve(1)
  const save = (port: number, model: string) => writeFileSync(settingsFile, JSON.stringify({ env: { AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${port}/v1`, MODEL: model, Provider: 'OPENAI' } }))
  save(firstServer.port, 'model-0')
  const previous = process.env.Efrex_CONFIG_DIR
  const previousBaseUrl = process.env.BASE_URL
  const previousModel = process.env.MODEL
  const previousToken = process.env.AUTH_TOKEN
  process.env.Efrex_CONFIG_DIR = configDir
  process.env.BASE_URL = `http://127.0.0.1:${secondServer.port}/v1`
  process.env.MODEL = 'baseline-model'
  process.env.AUTH_TOKEN = 'baseline-token'
  let finishFirst: (event: any) => void
  let finishSettings: (event: any) => void
  let finishSecond: (event: any) => void
  let finishThird: (event: any) => void
  let finishBaseline: (event: any) => void
  const firstDone = new Promise<any>(resolve => { finishFirst = resolve })
  const settingsChanged = new Promise<any>(resolve => { finishSettings = resolve })
  const secondDone = new Promise<any>(resolve => { finishSecond = resolve })
  const thirdDone = new Promise<any>(resolve => { finishThird = resolve })
  const baselineRestored = new Promise<any>(resolve => { finishBaseline = resolve })
  let doneCount = 0
  const webContents = {
    id: 123460, isDestroyed: () => false, once: () => {},
    send: (_channel: string, event: any) => {
      if (event.type === 'done') {
        doneCount++
        if (doneCount === 1) finishFirst(event)
        if (doneCount === 2) finishSecond(event)
        if (doneCount === 3) finishThird(event)
      }
      if (event.type === 'settings' && event.model === 'model-1') finishSettings(event)
      if (event.type === 'settings' && event.model === 'baseline-model') finishBaseline(event)
    }
  }
  const deadline = <T>(promise: Promise<T>, label: string) => Promise.race([promise, Bun.sleep(12000).then(() => { throw new Error(`${label} timeout`) })])
  try {
    await sendAgent(webContents, 'First request', process.cwd())
    expect((await deadline(firstDone, 'first request')).type).toBe('done')
    expect(requests[0]).toBeGreaterThan(0)
    await Bun.sleep(1000)
    save(secondServer.port, 'model-1')
    await sendAgent(webContents, 'Second request', process.cwd())
    expect((await deadline(settingsChanged, 'settings change')).model).toBe('model-1')
    expect((await deadline(secondDone, 'second request')).type).toBe('done')
    expect(requests[1]).toBeGreaterThan(0)
    writeFileSync(settingsFile, JSON.stringify({ env: { Provider: 'OPENAI' } }))
    await sendAgent(webContents, 'After removing settings overrides', process.cwd())
    expect((await deadline(baselineRestored, 'restored baseline settings')).model).toBe('baseline-model')
    expect((await deadline(thirdDone, 'third request')).type).toBe('done')
    expect(requests[1]).toBeGreaterThanOrEqual(2)
    expect(authHeaders.at(-1)).toBe('Bearer baseline-token')
  } finally {
    await stopAgent(webContents.id)
    firstServer.stop()
    secondServer.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    if (previousBaseUrl === undefined) delete process.env.BASE_URL
    else process.env.BASE_URL = previousBaseUrl
    if (previousModel === undefined) delete process.env.MODEL
    else process.env.MODEL = previousModel
    if (previousToken === undefined) delete process.env.AUTH_TOKEN
    else process.env.AUTH_TOKEN = previousToken
    rmSync(configDir, { recursive: true, force: true })
  }
})
