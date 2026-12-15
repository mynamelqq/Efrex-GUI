import { expect, test } from 'bun:test'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { sendAgent, commandAgent, stopAgent } from './test-client.ts'

test.each([true, false])('Delete respects approval (%s) and keeps snapshots local', async allowed => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'efrex-delete-'))
  const filePath = path.join(workspace, 'obsolete.txt')
  const originalFile = 'desktop-only-snapshot\nsecond line\n'
  writeFileSync(filePath, originalFile)
  const requests: string[] = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      requests.push(await request.text())
      const calling = requests.length === 1
      const delta = calling
        ? { role: 'assistant', tool_calls: [{ index: 0, id: 'del', type: 'function', function: { name: 'Delete', arguments: JSON.stringify({ file_path: filePath }) } }] }
        : { role: 'assistant', content: 'Finished' }
      const chunk = (delta: unknown, finish_reason: string | null) =>
        'data: ' + JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta, finish_reason }] }) + '\n\n'
      return new Response(chunk(delta, null) + chunk({}, calling ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n',
        { headers: { 'Content-Type': 'text/event-stream' } })
    }
  })
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = workspace
  writeFileSync(path.join(workspace, 'settings.json'), JSON.stringify({ env: {
    AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL: 'test-model', Provider: 'OPENAI'
  } }))
  const history = Promise.withResolvers<any>()
  const id = 123498
  const client = {
    id, isDestroyed: () => false, once: () => {},
    send: (_channel: string, event: any) => {
      if (event.type === 'permission_request') commandAgent(id, 'permission', { id: event.id, allowed })
      if (event.type === 'done') commandAgent(id, 'resume')
      if (event.type === 'resumed') history.resolve(event.messages)
      if (event.type === 'error' || event.type === 'exit') history.reject(new Error(JSON.stringify(event)))
    }
  }
  try {
    await sendAgent(client, 'Delete obsolete.txt', workspace)
    const messages = await history.promise
    const tool = messages.find((message: any) => message.role === 'tool')
    if (!allowed) {
      expect(existsSync(filePath)).toBe(true)
      expect(tool.toolUseResult?.originalFile).toBeUndefined()
      return
    }
    expect(tool.result).toContain('Deleted')
    expect(existsSync(filePath)).toBe(false)
    expect(tool.toolUseResult).toEqual({ type: 'delete', filePath, originalFile })
    expect(requests[1]).toContain('Deleted')
    expect(requests[1]).not.toContain('desktop-only-snapshot')
  } finally {
    await stopAgent(id)
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(workspace, { recursive: true, force: true })
  }
})
