import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

test('desktop worker observes CLI settings cache invalidation', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-settings-test-'))
  const settingsFile = path.join(configDir, 'settings.json')
  writeFileSync(settingsFile, JSON.stringify({ model: 'before', env: { AUTH_TOKEN: 'test', BASE_URL: 'http://127.0.0.1:1/v1', MODEL: 'before' } }))
  const child = Bun.spawn([process.execPath, 'desktop/worker.ts', process.cwd()], {
    cwd: process.cwd(), stdin: 'pipe', stdout: 'pipe', stderr: 'pipe',
    env: { ...process.env, Efrex_CONFIG_DIR: configDir, MODEL: 'before' }
  })
  try {
    const reader = child.stdout.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let sawReady = false
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      const next = await Promise.race([reader.read(), Bun.sleep(10000).then(() => { throw new Error('settings timeout') })])
      if (next.done) break
      buffer += decoder.decode(next.value)
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line) continue
        const event = JSON.parse(line)
        if (event.type === 'ready' && !sawReady) {
          sawReady = true
          expect(event.settingsModel).toBe('before')
          await Bun.sleep(1000)
          writeFileSync(settingsFile, JSON.stringify({ model: 'after', env: { AUTH_TOKEN: 'test', BASE_URL: 'http://127.0.0.1:1/v1', MODEL: 'after' } }))
        }
        if (event.type === 'settings' && event.settingsModel === 'after') {
          expect(event.model).toBe('after')
          return
        }
      }
    }
    throw new Error('settings change was not observed')
  } finally {
    child.kill()
    rmSync(configDir, { recursive: true, force: true })
  }
})
