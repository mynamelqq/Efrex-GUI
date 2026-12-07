// Test-only adapter: existing tool regression fixtures still consume flat events.
// Production uses only the explicit SessionProcessManager session API.
import { randomUUID } from 'node:crypto'
import { SessionProcessManager } from '../../desktop/session-manager.js'
import { createWorkerTransport } from '../../desktop/worker-transport.js'
import { loadDesktopSession } from '../../dist/agent-host.mjs'

const clients = new Map<number, any>()

export async function startAgent(contents: any, workspace: string) {
  const session = { workspace, id: randomUUID() }
  const worker = createWorkerTransport(session, (event: any) => contents.send('agent:event', event), (error: Error) => contents.send('agent:event', { type: 'exit', message: error.message }))
  clients.set(contents.id, { worker, session, contents })
  const ready = await worker.ready
  await worker.command('initialize', { sessionId: session.id, resume: false })
  return ready
}

export async function sendAgent(contents: any, text: string, workspace: string, attachments = []) {
  let client = clients.get(contents.id)
  if (!client) {
    const manager = new SessionProcessManager({ loadHistory: (session: any) => loadDesktopSession(session.workspace, session.id) })
    const session = manager.create(workspace)
    manager.subscribe((envelope: any) => contents.send('agent:event', envelope.event))
    client = { manager, session, contents }
    clients.set(contents.id, client)
  }
  if (client.worker) return client.worker.command('send', { text, attachments, runId: randomUUID() })
  return client.manager.send(client.session.sessionKey, { text, attachments, submissionId: randomUUID() })
}

export function commandAgent(id: number, type: string, payload: any = {}) {
  const client = clients.get(id)
  const execute = async () => {
    if (client.worker) return client.worker.command(type, payload)
    if (type === 'resume') {
      const result = await loadDesktopSession(client.session.workspace, client.session.id)
      client.contents.send('agent:event', { type: 'resumed', ...result })
      return
    }
    return client.manager.reply(client.session.sessionKey, client.session.runId, type, payload)
  }
  return execute().catch(error => client.contents.send('agent:event', { type: 'error', message: error.message }))
}

export async function stopAgent(id: number) {
  const client = clients.get(id)
  if (!client) return
  clients.delete(id)
  if (client.worker) await client.worker.stop()
  else await client.manager.shutdown()
}
