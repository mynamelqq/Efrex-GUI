import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { commandAgent, startAgent, stopAgent } from './test-client.ts'

test('project MCP config changes refresh desktop tools', async () => {
  const workspace = mkdtempSync(path.join(tmpdir(), 'efrex-mcp-reload-test-'))
  const script = path.join(workspace, 'server.mjs')
  const serverModule = import.meta.resolve('@modelcontextprotocol/sdk/server/index.js')
  const stdioModule = import.meta.resolve('@modelcontextprotocol/sdk/server/stdio.js')
  const typesModule = import.meta.resolve('@modelcontextprotocol/sdk/types.js')
  writeFileSync(script, `import { Server } from ${JSON.stringify(serverModule)}\nimport { StdioServerTransport } from ${JSON.stringify(stdioModule)}\nimport { ListToolsRequestSchema } from ${JSON.stringify(typesModule)}\nconst server = new Server({ name: 'fixture', version: '1.0.0' }, { capabilities: { tools: {} } })\nserver.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: process.env.FIXTURE_TOOL || 'ping', description: 'Fixture tool', inputSchema: { type: 'object', properties: {} } }] }))\nawait server.connect(new StdioServerTransport())\n`)
  const mcpFile = path.join(workspace, '.mcp.json')
  writeFileSync(mcpFile, JSON.stringify({ mcpServers: {} }))
  const previous = process.env.Efrex_CONFIG_DIR
  const previousGlobal = process.env.CONFIG_DIR
  process.env.CONFIG_DIR = workspace
  process.env.Efrex_CONFIG_DIR = workspace
  const events: any[] = []
  let finishAdded: () => void
  let finishRemoved: () => void
  let finishUpdated: () => void
  const added = new Promise<void>(resolve => { finishAdded = resolve })
  const updated = new Promise<void>(resolve => { finishUpdated = resolve })
  const removed = new Promise<void>(resolve => { finishRemoved = resolve })
  let toolSeen = false
  let updatedSeen = false
  const webContents = {
    id: 123461, isDestroyed: () => false, once: () => {},
    send: (_channel: string, event: any) => {
      events.push(event)
      if (event.type !== 'mcp_snapshot') return
      const hasPing = event.tools.some((name: string) => name.includes('ping'))
      if (hasPing && !toolSeen) { toolSeen = true; finishAdded() }
      const hasPong = event.tools.some((name: string) => name.includes('pong'))
      if (toolSeen && hasPong && !updatedSeen) { updatedSeen = true; finishUpdated() }
      if (updatedSeen && !event.tools.some((name: string) => name.startsWith('mcp__fixture__'))) finishRemoved()
    }
  }
  const deadline = (promise: Promise<void>, label: string) => Promise.race([promise, Bun.sleep(12000).then(() => { throw new Error(`${label} timeout: ${JSON.stringify(events.filter(event => event.type === 'mcp_error' || event.type === 'mcp_snapshot'))}`) })])
  try {
    await startAgent(webContents, workspace)
    writeFileSync(mcpFile, JSON.stringify({ mcpServers: { fixture: { command: process.execPath, args: [script] } } }))
    await deadline(added, 'MCP added')
    expect(events.some(event => event.type === 'mcp_snapshot' && event.tools.some((name: string) => name.includes('ping')))).toBe(true)
    for (const action of ['disable', 'enable', 'reconnect']) {
      const start = events.length
      await commandAgent(webContents.id, 'mcp_action', { name: 'fixture', action })
      const snapshot = events.slice(start).findLast(event => event.type === 'mcp_snapshot')
      expect(events.slice(start).filter(event => event.type === 'error')).toEqual([])
      expect(snapshot?.servers.find((server: any) => server.name === 'fixture')?.status).toBe(action === 'disable' ? 'disabled' : 'connected')
      expect(snapshot.tools.some((name: string) => name.includes('ping'))).toBe(action !== 'disable')
    }
    writeFileSync(mcpFile, JSON.stringify({ mcpServers: { fixture: { command: process.execPath, args: [script], env: { FIXTURE_TOOL: 'pong' } } } }))
    await deadline(updated, 'MCP updated')
    expect(events.filter(event => event.type === 'mcp_snapshot').at(-1).tools.some((name: string) => name.includes('pong'))).toBe(true)
    writeFileSync(mcpFile, JSON.stringify({ mcpServers: {} }))
    await deadline(removed, 'MCP removed')
    expect(events.filter(event => event.type === 'mcp_snapshot').at(-1).tools.some((name: string) => name.startsWith('mcp__fixture__'))).toBe(false)
  } finally {
    await stopAgent(webContents.id)
    if (previousGlobal === undefined) delete process.env.CONFIG_DIR
    else process.env.CONFIG_DIR = previousGlobal
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(workspace, { recursive: true, force: true })
  }
}, 30000)
