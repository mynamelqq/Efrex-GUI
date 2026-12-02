import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sendAgent, startAgent, commandAgent, stopAgent } from '../../desktop-agent.js'

test('Electron bridge starts the core worker and forwards events', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-bridge-test-'))
  const requests: string[] = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      requests.push(await request.text())
      return new Response(
        `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta: { role: 'assistant', content: 'Bridge works' }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
        { headers: { 'Content-Type': 'text/event-stream' } }
      )
    }
  })
  writeFileSync(path.join(configDir, 'settings.json'), JSON.stringify({ env: { AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL: 'test-model', Provider: 'OPENAI' } }))
  const skillDir = path.join(configDir, '.efrex', 'skills', 'desktop-test')
  mkdirSync(skillDir, { recursive: true })
  writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: desktop-test\ndescription: Desktop bridge skill test\n---\nSkill expansion marker $ARGUMENTS')
  const attachmentPath = path.join(configDir, 'selected.txt')
  writeFileSync(attachmentPath, 'Selected file marker')
  const imagePath = path.join(configDir, 'selected.png')
  writeFileSync(imagePath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2Xf3sAAAAASUVORK5CYII=', 'base64'))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = configDir
  const events: any[] = []
  let finish: (event: any) => void
  const completed = new Promise<any>(resolve => { finish = resolve })
  let finishResume: (event: any) => void
  const resumed = new Promise<any>(resolve => { finishResume = resolve })
  let finishSecond: (event: any) => void
  const secondCompleted = new Promise<any>(resolve => { finishSecond = resolve })
  let doneCount = 0
  const webContents = {
    id: 123456,
    isDestroyed: () => false,
    once: () => {},
    send: (_channel: string, event: any) => {
      events.push(event)
      if (event.type === 'done') {
        doneCount++
        if (doneCount === 2) finishSecond(event)
      }
      if (event.type === 'done' || event.type === 'error' || event.type === 'exit') finish(event)
      if (event.type === 'resumed') finishResume(event)
    }
  }
  try {
    await sendAgent(webContents, 'Say hello', process.cwd())
    const result = await Promise.race([completed, Bun.sleep(10000).then(() => { throw new Error('bridge timeout') })])
    expect(result.type).toBe('done')
    expect(events.some(event => event.type === 'event' && event.event?.type === 'assistant')).toBe(true)
    expect(events.some(event => event.type === 'sessions' && event.sessions.length > 0)).toBe(true)
    expect(events.filter(event => event.type === 'sessions').at(-1).sessions.some((session: any) => session.title.includes('Say hello'))).toBe(true)
    commandAgent(webContents.id, 'resume')
    const restored = await Promise.race([resumed, Bun.sleep(10000).then(() => { throw new Error(`resume timeout: ${JSON.stringify(events.filter(event => event.type === 'error' || event.type === 'resumed'))}`) })])
    expect(restored.messages.some((message: any) => message.role === 'assistant' && message.content.includes('Bridge works'))).toBe(true)
    const beforeSwitch = events.length
    const switched = await startAgent(webContents, configDir)
    expect(switched.workspace).toBe(configDir)
    await sendAgent(webContents, '/desktop-test abc', undefined, [attachmentPath, imagePath])
    const secondResult = await Promise.race([secondCompleted, Bun.sleep(10000).then(() => { throw new Error('workspace switch timeout') })])
    expect(secondResult.type).toBe('done')
    expect(events.slice(beforeSwitch).some(event => event.type === 'sessions' && event.sessions.length === 0)).toBe(true)
    expect(events.some(event => event.type === 'command' && event.name === 'desktop-test')).toBe(true)
    expect(requests.at(-1)).toContain('Skill expansion marker abc')
    expect(requests.at(-1)).toContain('Selected file marker')
    expect(requests.at(-1)).toContain('data:image/png;base64,')
  } finally {
    await stopAgent(webContents.id)
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(configDir, { recursive: true, force: true })
  }
})
