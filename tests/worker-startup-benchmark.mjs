// Uses a temporary workspace and localhost model; no real model requests.
// npm run benchmark:worker -- agent/dist/package/desktop-worker.exe
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createWorkerTransport } from '../desktop/worker-transport.js'
import { SessionProcessManager } from '../desktop/session-manager.js'

const directory = mkdtempSync(path.join(tmpdir(), 'efrex-worker-benchmark-'))
const config = path.join(directory, 'config')
const workspace = path.join(directory, 'workspace')
for (const folder of [config, workspace]) mkdirSync(folder)
if (process.argv[2]) process.env.EFREX_WORKER_PATH = path.resolve(process.argv[2])
process.env.Efrex_CONFIG_DIR = config
process.env.CONFIG_DIR = config

let requestAt
const server = createServer(async (request, response) => {
  for await (const chunk of request) { /* Consume request before replying. */ }
  requestAt ??= performance.now()
  const chunk = (delta, finish_reason) => `data: ${JSON.stringify({ id: 'benchmark', object: 'chat.completion.chunk', model: 'benchmark', choices: [{ index: 0, delta, finish_reason }] })}\n\n`
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  response.end(chunk({ content: 'ok' }, null) + chunk({}, 'stop') + 'data: [DONE]\n\n')
})
let worker
let manager
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ env: {
    AUTH_TOKEN: 'benchmark', BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, MODEL: 'benchmark', Provider: 'OPENAI'
  } }))
  const id = randomUUID()
  const started = performance.now()
  let resolveRun
  let rejectRun
  worker = createWorkerTransport({ id, workspace }, event => {
    if (event.type === 'done') resolveRun?.()
    if (event.type === 'error') rejectRun?.(new Error(event.message))
  }, error => rejectRun?.(error))
  await worker.ready
  const readyAt = performance.now()
  await worker.command('initialize', { sessionId: id, resume: false })
  await worker.command('set_permission_mode', { mode: 'default' })
  const initializedAt = performance.now()
  for (const run of ['cold', 'reused']) {
    requestAt = undefined
    const runStarted = performance.now()
    let timer
    const completed = new Promise((resolve, reject) => {
      resolveRun = resolve
      rejectRun = reject
      timer = setTimeout(() => reject(new Error('Benchmark request timed out')), 30000)
    })
    try {
      await Promise.all([
        worker.command('send', { text: 'Reply ok', runId: randomUUID() }),
        completed
      ])
      assert.ok(requestAt, 'Worker must reach the localhost model')
      const from = run === 'cold' ? started : runStarted
      console.log(JSON.stringify({
        run,
        ...(run === 'cold' ? { readyMs: Math.round(readyAt - started), initializeMs: Math.round(initializedAt - readyAt) } : {}),
        sendToRequestMs: Math.round(requestAt - runStarted),
        totalToRequestMs: Math.round(requestAt - from)
      }))
    } finally { clearTimeout(timer) }
  }
  await worker.stop()
  manager = new SessionProcessManager({ loadHistory: async () => ({ messages: [] }) })
  const session = manager.create(workspace)
  requestAt = undefined
  const warmupStarted = performance.now()
  assert.equal(await manager.warmup(session.sessionKey), true)
  const warmupMs = Math.round(performance.now() - warmupStarted)
  assert.equal(requestAt, undefined, 'Warmup must not send a model request')
  let timer
  const completed = new Promise((resolve, reject) => {
    manager.subscribe(({ event }) => {
      if (event.type === 'done') resolve()
      if (event.type === 'error' || event.type === 'exit') reject(new Error(event.message))
    })
    timer = setTimeout(() => reject(new Error('Prewarmed send timed out')), 30000)
  })
  const sendStarted = performance.now()
  try {
    await Promise.all([manager.send(session.sessionKey, { text: 'Reply ok', submissionId: randomUUID() }), completed])
    assert.ok(requestAt, 'Prewarmed worker must reach the localhost model')
    console.log(JSON.stringify({ run: 'prewarmed', warmupMs, sendToRequestMs: Math.round(requestAt - sendStarted) }))
  } finally { clearTimeout(timer) }
} finally {
  await manager?.shutdown()
  await worker?.stop()
  await new Promise(resolve => server.close(resolve))
  rmSync(directory, { recursive: true, force: true })
}
