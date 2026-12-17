import { app, BrowserWindow } from 'electron'
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFileSync } from 'node:fs'

const directory = process.env.EFREX_SMOKE_PROFILE
if (!directory) throw new Error('Missing isolated smoke profile')
app.setPath('userData', path.join(directory, 'profile'))
process.env.Efrex_CONFIG_DIR = path.join(directory, 'config')
process.env.CONFIG_DIR = path.join(directory, 'config')
delete process.env.NODE_ENV
await import('../index.js')

void (async () => {
  await app.whenReady()
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
  const deadline = Date.now() + 20000
  let win
  while (Date.now() < deadline) {
    win = BrowserWindow.getAllWindows()[0]
    if (win && !win.webContents.isLoading()) {
      const ready = await win.webContents.executeJavaScript(`document.querySelector('.shell')?.dataset.sessionReady === 'true' && document.querySelector('.chat-compose textarea')?.value === '历史草稿'`)
      if (ready) break
    }
    await delay(50)
  }
  assert.ok(win)
  const restored = await win.webContents.executeJavaScript(`(async () => {
    const snapshot = await window.agent.snapshot()
    const draft = Object.values(snapshot.drafts).find(item => item.text === '历史草稿')
    return { draft, text: document.querySelector('.chat-compose textarea')?.value, invalidCount: document.querySelectorAll('.attachment-chip .attachment-reselect').length, active: snapshot.sessions.some(session => ['queued', 'starting', 'running', 'waiting'].includes(session.status)) }
  })()`)
  assert.equal(restored.text, '历史草稿')
  assert.equal(await win.webContents.executeJavaScript("document.querySelector('.chat-header-title h2')?.textContent"), '更名后的会话')
  assert.equal(restored.draft.attachments[0].kind, 'image')
  assert.ok(restored.draft.attachments[0].base64)
  assert.equal(restored.draft.attachments[1].needsReauthorize, true)
  assert.equal(restored.invalidCount, 1)
  assert.equal(restored.active, false)
  const expected = JSON.parse(readFileSync(path.join(directory, 'timing.json'), 'utf8'))
  const timedSession = await win.webContents.executeJavaScript(`window.agent.load({sessionKey: ${JSON.stringify(expected.timedKey)}})`)
  const turn = timedSession.messages.at(-1)
  assert.equal(turn.durationMs, expected.durationMs)
  assert.equal(turn.runStartedAt, expected.runStartedAt)
  assert.equal(turn.runEndedAt, expected.runEndedAt)
  assert.equal(turn.durationEstimated, false)
  console.log('PASS Electron restart: exact turn timing restored')
  console.log('PASS Electron restart: text and inline image restored, external attachment requires authorization, no automatic execution')
  app.quit()
})().catch(error => {
  console.error(error)
  app.once('will-quit', () => app.exit(1))
  app.quit()
})
