import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sendAgent, commandAgent, stopAgent } from './test-client.ts'

test('desktop agent reads then edits an existing file', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'efrex-edit-test-'))
  const filePath = path.join(workspace, 'existing.txt')
  writeFileSync(filePath, 'before\n')
  let requests = 0
  const chunk = (delta: unknown, finish_reason: string | null) => `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta, finish_reason }] })}\n\n`
  const toolCall = (id: string, name: string, args: unknown) => chunk({ role: 'assistant', tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, null) + chunk({}, 'tool_calls')
  const server = Bun.serve({
    port: 0,
    fetch() {
      requests++
      const body = requests === 1
        ? toolCall('call_read', 'Read', { file_path: filePath })
        : requests === 2
          ? toolCall('call_edit', 'Edit', { file_path: filePath, old_string: 'before', new_string: 'after' })
          : chunk({ role: 'assistant', content: 'File updated' }, null) + chunk({}, 'stop')
      return new Response(`${body}data: [DONE]\n\n`, { headers: { 'Content-Type': 'text/event-stream' } })
    }
  })
  writeFileSync(path.join(workspace, 'settings.json'), JSON.stringify({ env: { AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL: 'test-model', Provider: 'OPENAI' } }))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = workspace
  let finish: (event: any) => void
  const completed = new Promise<any>(resolve => { finish = resolve })
  let finishContinued: (event: any) => void
  const continued = new Promise<any>(resolve => { finishContinued = resolve })
  let finishResume: (event: any) => void
  const resumed = new Promise<any>(resolve => { finishResume = resolve })
  let doneCount = 0
  const webContents = {
    id: 123463, isDestroyed: () => false, once: () => {},
    send: (_channel: string, event: any) => {
      if (event.type === 'permission_request') commandAgent(123463, 'permission', { id: event.id, allowed: true })
      if (event.type === 'done') {
        doneCount++
        if (doneCount === 2) finishContinued(event)
      }
      if (event.type === 'done' || event.type === 'error' || event.type === 'exit') finish(event)
      if (event.type === 'resumed') finishResume(event)
    }
  }
  try {
    await sendAgent(webContents, 'Change before to after', workspace)
    const result = await Promise.race([completed, Bun.sleep(10000).then(() => { throw new Error('file edit timeout') })])
    expect(result.type).toBe('done')
    expect(readFileSync(filePath, 'utf8')).toBe('after\n')
    expect(requests).toBeGreaterThanOrEqual(3)
    commandAgent(webContents.id, 'resume')
    const restored = await Promise.race([resumed, Bun.sleep(10000).then(() => { throw new Error('file edit resume timeout') })])
    const toolMessages = restored.messages.filter((message: any) => message.role === 'tool')
    expect(toolMessages.map((message: any) => message.name)).toEqual(['Read', 'Edit'])
    expect(toolMessages.every((message: any) => message.status === 'done' && message.result)).toBe(true)
    expect(toolMessages[1].input.new_string).toBe('after')
    expect(restored.messages.some((message: any) => message.role === 'assistant' && message.content.includes('File updated'))).toBe(true)
    await sendAgent(webContents, 'Confirm the change', workspace)
    const continuation = await Promise.race([continued, Bun.sleep(10000).then(() => { throw new Error('resumed conversation timeout') })])
    expect(continuation.type).toBe('done')
    const resumedAgain = new Promise<any>(resolve => { finishResume = resolve })
    commandAgent(webContents.id, 'resume')
    const finalHistory = await Promise.race([resumedAgain, Bun.sleep(10000).then(() => { throw new Error('continued history timeout') })])
    expect(finalHistory.messages.filter((message: any) => message.role === 'user').map((message: any) => message.content)).toEqual(['Change before to after', 'Confirm the change'])
    expect(finalHistory.messages.filter((message: any) => message.role === 'tool').length).toBe(2)
    expect(finalHistory.messages.filter((message: any) => message.role === 'user')
      .map((message: any) => message.turnTiming.durationMs)).toEqual([result.durationMs, continuation.durationMs])
  } finally {
    await stopAgent(webContents.id)
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(workspace, { recursive: true, force: true })
  }
})
