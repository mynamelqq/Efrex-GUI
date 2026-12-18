import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sendAgent, commandAgent, stopAgent } from './test-client.ts'

test('desktop plan mode restricts tools and reviews the saved plan before execution', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'efrex-plan-test-'))
  const bodies: any[] = []
  let requests = 0
  const chunk = (delta: unknown, finish_reason: string | null) => `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta, finish_reason }] })}\n\n`
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const input = await request.json() as any
      bodies.push(input)
      const prompt = input.messages.map(m => JSON.stringify(m.content)).join('\n')
      const file = prompt.match(/only file you may write or edit is (.+?)\\n/)?.[1]?.replaceAll('\\\\', '\\')
      const tool = ['EnterPlanMode', 'Write', 'ExitPlanMode', 'ExitPlanMode'][requests++]
      const args = tool === 'Write' ? { file_path: file, content: 'Review these steps' } : {}
      const body = tool
        ? chunk({ role: 'assistant', tool_calls: [{ index: 0, id: 'call_' + requests, type: 'function', function: { name: tool, arguments: JSON.stringify(args) } }] }, null) + chunk({}, 'tool_calls')
        : chunk({ role: 'assistant', content: 'Approved' }, null) + chunk({}, 'stop')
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
    id: 123488, isDestroyed: () => false, once: () => {},
    send: (_channel: string, event: any) => {
      events.push(event)
      if (event.type === 'permission_request') commandAgent(123488, 'permission', { id: event.id, allowed: requests !== 3, feedback: 'Include tests' })
      if (event.type === 'done' || event.type === 'error' || event.type === 'exit') finish(event)
    }
  }
  try {
    await sendAgent(webContents, 'Create generated.txt', workspace)
    const result = await Promise.race([completed, Bun.sleep(10000).then(() => { throw new Error('plan review timeout') })])
    expect(result.type).toBe('done')
    const names = bodies.map(body => body.tools.map(t => t.function.name))
    expect(names[1]).toContain('ExitPlanMode')
    expect(names[1]).not.toContain('powershell')
    expect(events.filter(e => e.type === 'permission_request').map(e => e.tool)).toEqual(['EnterPlanMode', 'ExitPlanMode', 'ExitPlanMode'])
    expect(events.find(e => e.tool === 'ExitPlanMode' && e.type === 'permission_request').input.plan).toBe('Review these steps')
    expect(JSON.stringify(bodies[3].messages)).toContain('Include tests')
    expect(names[3]).not.toContain('powershell')
    expect(names[4]).toContain('powershell')
    await commandAgent(webContents.id, 'resume')
    const history = events.find(e => e.type === 'resumed').messages
    const reviews = history.filter(item => item.name === 'ExitPlanMode').map(item => item.planReview)
    expect(reviews).toHaveLength(2)
    expect(reviews[0]).toMatchObject({ plan: 'Review these steps', declined: true, feedback: 'Include tests' })
    expect(reviews[1].plan).toBe('Review these steps')
    expect(events.filter(e => e.type === 'permission_mode').map(e => e.mode)).toEqual(['plan', 'default'])
  } finally {
    await stopAgent(webContents.id)
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(workspace, { recursive: true, force: true })
  }
})
