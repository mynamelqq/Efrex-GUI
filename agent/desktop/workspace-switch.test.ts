import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { SessionProcessManager } from '../../desktop/session-manager.js'
import { loadDesktopSession } from '../../dist/agent-host.mjs'
import { randomUUID } from 'node:crypto'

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
  const manager = new SessionProcessManager({ loadHistory: session => loadDesktopSession(session.workspace, session.id) })
  manager.subscribe(envelope => events.push(envelope))
  const waitDone = async (key: string) => {
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      const terminal = events.find(event => event.sessionKey === key && ['done', 'error', 'exit'].includes(event.event.type))
      if (terminal) { expect(terminal.event.type).toBe('done'); return }
      await Bun.sleep(20)
    }
    throw new Error('workspace timeout')
  }
  try {
    const a = manager.create(workspaceA)
    const b = manager.create(workspaceB)
    await Promise.all([
      manager.send(a.sessionKey, { text: 'Task in project A', submissionId: randomUUID() }),
      manager.send(b.sessionKey, { text: 'Task in project B', submissionId: randomUUID() })
    ])
    await Promise.all([waitDone(a.sessionKey), waitDone(b.sessionKey)])
    expect(requests).toEqual([1, 1])
    expect(a.id).not.toBe(b.id)
    const loadedA = await loadDesktopSession(a.workspace, a.id)
    expect(loadedA.messages.some((message: any) => message.content === 'Task in project A')).toBe(true)
    expect(loadedA.messages.some((message: any) => message.content === 'Task in project B')).toBe(false)
    await manager.retire(a.sessionKey)
    const before = events.length
    await manager.send(a.sessionKey, { text: 'Continue A', submissionId: randomUUID() })
    const deadline = Date.now() + 10000
    while (!events.slice(before).some(event => event.sessionKey === a.sessionKey && ['done', 'error'].includes(event.event.type)) && Date.now() < deadline) await Bun.sleep(20)
    expect(events.slice(before).some(event => event.event.type === 'done')).toBe(true)
    expect(requests).toEqual([2, 1])
    expect(a.id).toBe(events.filter(event => event.sessionKey === a.sessionKey && event.event.type === 'session_active').at(-1).event.id)
  } finally {
    await manager.shutdown()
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
