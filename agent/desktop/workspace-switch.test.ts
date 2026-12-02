import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { commandAgent, sendAgent, startAgent, stopAgent } from '../../desktop-agent.js'

test('switching workspaces keeps project settings and sessions isolated', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'efrex-workspace-switch-test-'))
  const workspaceA = path.join(root, 'project-a')
  const workspaceB = path.join(root, 'project-b')
  mkdirSync(path.join(workspaceA, '.efrex'), { recursive: true })
  mkdirSync(path.join(workspaceB, '.efrex'), { recursive: true })
  const requests = [0, 0]
  const serve = (index: number) => Bun.serve({
    port: 0,
    fetch() {
      requests[index]++
      return new Response(
        `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: `project-${index}`, choices: [{ index: 0, delta: { role: 'assistant', content: `Project ${index}` }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: `project-${index}`, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
        { headers: { 'Content-Type': 'text/event-stream' } }
      )
    }
  })
  const serverA = serve(0)
  const serverB = serve(1)
  writeFileSync(path.join(root, 'settings.json'), JSON.stringify({ env: { AUTH_TOKEN: 'test', Provider: 'OPENAI', MODEL: 'default-model' } }))
  writeFileSync(path.join(workspaceA, '.efrex', 'settings.json'), JSON.stringify({ env: { BASE_URL: `http://127.0.0.1:${serverA.port}/v1`, MODEL: 'project-0' } }))
  writeFileSync(path.join(workspaceB, '.efrex', 'settings.json'), JSON.stringify({ env: { BASE_URL: `http://127.0.0.1:${serverB.port}/v1`, MODEL: 'project-1' } }))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = root
  const events: any[] = []
  let finishDone: (event: any) => void = () => {}
  let finishResume: (event: any) => void = () => {}
  const webContents = {
    id: 123467, isDestroyed: () => false, once: () => {},
    send: (_channel: string, event: any) => {
      events.push(event)
      if (event.type === 'done' || event.type === 'error' || event.type === 'exit') finishDone(event)
      if (event.type === 'resumed') finishResume(event)
    }
  }
  const deadline = <T>(promise: Promise<T>, label: string) => Promise.race([promise, Bun.sleep(10000).then(() => { throw new Error(`${label} timeout`) })])
  try {
    let done = new Promise<any>(resolve => { finishDone = resolve })
    await sendAgent(webContents, 'Task in project A', workspaceA)
    expect((await deadline(done, 'project A')).type).toBe('done')
    expect(requests[0]).toBe(1)
    const sessionA = events.filter(event => event.type === 'sessions').at(-1).sessions[0].id
    done = new Promise<any>(resolve => { finishDone = resolve })
    await sendAgent(webContents, 'Task in project B', workspaceB)
    expect((await deadline(done, 'project B')).type).toBe('done')
    expect(requests[1]).toBe(1)
    const sessionB = events.filter(event => event.type === 'sessions').at(-1).sessions[0].id
    expect(sessionB).not.toBe(sessionA)
    const pending = sendAgent(webContents, 'Do not run in project A', workspaceA).then(() => 'sent', () => 'stopped')
    await startAgent(webContents, workspaceB)
    expect(await deadline(pending, 'interrupted start')).toBe('stopped')
    expect(requests[0]).toBe(1)
    await startAgent(webContents, workspaceA)
    const resumed = new Promise<any>(resolve => { finishResume = resolve })
    commandAgent(webContents.id, 'resume', { sessionId: sessionA }, workspaceA)
    const history = await deadline(resumed, 'project A history')
    expect(history.messages.some((message: any) => message.role === 'user' && message.content === 'Task in project A')).toBe(true)
    expect(history.messages.some((message: any) => message.role === 'user' && message.content === 'Task in project B')).toBe(false)
  } finally {
    await stopAgent(webContents.id)
    serverA.stop()
    serverB.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    for (let attempt = 0; attempt < 5; attempt++) {
      try { rmSync(root, { recursive: true, force: true }); break }
      catch (error) { if (attempt === 4) throw error; await Bun.sleep(100) }
    }
  }
})
