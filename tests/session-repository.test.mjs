import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { SessionRepository } from '../desktop/session-repository.js'

test('restart retains the last selected session despite background activity and draft writes', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'efrex-selection-'))
  try {
    const repository = new SessionRepository(directory)
    const sessions = [
      { sessionKey: 'older', id: 'older', title: 'Selected history', status: 'idle' },
      { sessionKey: 'recent', id: 'recent', title: 'Background task', status: 'running' }
    ]
    const selection = repository.saveSelection('older', sessions)
    sessions[1].status = 'idle'
    sessions[1].date = new Date().toISOString()
    await Promise.all([
      selection, repository.checkpoint(sessions),
      repository.saveDraft('recent', { text: 'background draft', attachments: [], revision: 1 })
    ])
    const restored = new SessionRepository(directory)
    assert.equal(restored.selectedKey, 'older')
    assert.equal(restored.sessions.find(session => session.sessionKey === restored.selectedKey).title, 'Selected history')
    await restored.saveSelection('home', restored.sessions)
    assert.equal(new SessionRepository(directory).selectedKey, 'home')
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('draft restart restores cached inline images and requires new authorization for external paths', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'efrex-drafts-'))
  try {
    const repository = new SessionRepository(directory)
    const image = Buffer.from('image bytes').toString('base64')
    await repository.saveDraft('s', { text: 'draft', revision: 2, attachments: [
      { id: 'inline', kind: 'image', base64: image, mediaType: 'image/png' },
      { id: 'external', kind: 'file', path: 'C:\\selected.txt' }
    ] })
    await repository.saveDraft('s', { text: 'older', revision: 1 })
    assert.equal(readFileSync(repository.file, 'utf8').includes(image), false)
    const restored = new SessionRepository(directory).recoverDrafts().s
    assert.equal(restored.text, 'draft')
    assert.equal(restored.attachments[0].base64, image)
    assert.equal(restored.attachments[1].needsReauthorize, true)
    await repository.saveDraft('s', { text: '', revision: 3, attachments: [] })
    repository.collectAssets()
    assert.equal(readdirSync(repository.assets).length, 0)
  } finally { rmSync(directory, { force: true, recursive: true }) }
})

test('queued submission recovers as draft once, preserves newer input and does not auto-run', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'efrex-recovery-'))
  try {
    const repository = new SessionRepository(directory)
    await repository.saveDraft('s', { text: 'newer', revision: 2, attachments: [] })
    await repository.checkpoint([{ sessionKey: 's', status: 'queued', pendingSubmission: { text: 'queued' } }])
    const restored = new SessionRepository(directory)
    assert.equal(restored.recoverDrafts().s.text, 'queued\nnewer')
    assert.equal(restored.snapshotDrafts().s.text, 'newer')
    // Persist startup recovery and clear pending runtime metadata.
    await restored.saveDraft('s', restored.recoverDrafts().s)
    await restored.checkpoint([{ sessionKey: 's', status: 'interrupted' }])
    assert.equal(new SessionRepository(directory).recoverDrafts().s.text, 'queued\nnewer')
  } finally { rmSync(directory, { force: true, recursive: true }) }
})

test('missing cached image survives startup as an invalid attachment instead of preventing launch', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'efrex-missing-image-'))
  try {
    const repository = new SessionRepository(directory)
    await repository.saveDraft('s', { text: 'keep', attachments: [{ id: 'i', kind: 'image', base64: 'aW1hZ2U=' }] })
    unlinkSync(path.join(repository.assets, readdirSync(repository.assets)[0]))
    const restored = repository.recoverDrafts().s
    assert.equal(restored.attachments[0].missing, true)
    await assert.doesNotReject(repository.saveDraft('s', restored))
    assert.equal(repository.recoverDrafts().s.text, 'keep')
  } finally { rmSync(directory, { recursive: true, force: true }) }
})
