import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { SessionProcessManager } from '../../desktop/session-manager.js'
import { loadDesktopSession } from '../../dist/agent-host.mjs'
import { randomUUID } from 'node:crypto'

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
  const manager = new SessionProcessManager({ loadHistory: session => loadDesktopSession(session.workspace, session.id) })
  manager.subscribe(envelope => events.push({ ...envelope.event, sessionKey: envelope.sessionKey }))
  const waitFor = async (key: string, type: string, after = 0) => {
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      const event = events.slice(after).find(event => event.sessionKey === key && (event.type === type || event.type === 'error' || event.type === 'exit'))
      if (event) { expect(event.type).toBe(type); return event }
      await Bun.sleep(20)
    }
    throw new Error(`Timeout: ${JSON.stringify(events.filter(event => ['error', 'exit'].includes(event.type)))}`)
  }
  try {
    const first = manager.create(process.cwd())
    await manager.send(first.sessionKey, { text: 'Say hello', submissionId: randomUUID() })
    const completed = await waitFor(first.sessionKey, 'done')
    expect(events.some(event => event.type === 'event' && event.event?.type === 'assistant')).toBe(true)
    expect(first.id).toBe(events.find(event => event.type === 'session_active').id)
    const restored = await loadDesktopSession(first.workspace, first.id)
    const timing = restored.messages.find(message => message.role === 'user')?.turnTiming
    expect(timing).toEqual({
      startedAt: Date.parse(events.find(event => event.type === 'submitted').date),
      endedAt: completed.endedAt,
      durationMs: completed.durationMs,
      status: 'done'
    })
    expect(first.messages.at(-1).durationMs).toBe(timing.durationMs)
    expect(timing.durationMs).toBeGreaterThan(0)
    expect(restored.messages.some((message: any) => message.role === 'assistant' && message.content.includes('Bridge works'))).toBe(true)
    const second = manager.create(configDir)
    await manager.send(second.sessionKey, { text: '/desktop-test abc', attachments: [attachmentPath, imagePath], submissionId: randomUUID() })
    await waitFor(second.sessionKey, 'done')
    expect(events.some(event => event.type === 'command' && event.name === 'desktop-test')).toBe(true)
    expect(requests.at(-1)).toContain('Skill expansion marker abc')
    expect(requests.at(-1)).toContain('Selected file marker')
    expect(requests.at(-1)).toContain('data:image/png;base64,')
  } finally {
    await manager.shutdown()
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(configDir, { recursive: true, force: true })
  }
})
