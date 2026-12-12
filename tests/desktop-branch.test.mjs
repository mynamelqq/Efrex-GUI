import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createDesktopBranch, loadDesktopHistory, loadDesktopSession } from '../dist/agent-host.mjs'

test('branching an assistant message keeps only that completed turn', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'efrex-branch-test-'))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = root
  const workspace = path.join(root, 'workspace')
  const projectDir = path.join(root, 'projects', 'workspace')
  mkdirSync(workspace)
  mkdirSync(projectDir, { recursive: true })
  const sessionId = randomUUID()
  const userOne = randomUUID()
  const assistantTool = randomUUID()
  const toolResult = randomUUID()
  const assistantOne = randomUUID()
  const userTwo = randomUUID()
  const assistantTwo = randomUUID()
  const entry = (type, uuid, parentUuid, content) => ({ type, uuid, parentUuid, sessionId, cwd: workspace, timestamp: new Date().toISOString(), message: { role: type, content } })
  const records = [
    entry('user', userOne, null, 'First question'),
    entry('assistant', assistantTool, userOne, [{ type: 'tool_use', id: 'tool-1', name: 'Read', input: {} }]),
    entry('user', toolResult, assistantTool, [{ type: 'tool_result', tool_use_id: 'tool-1', content: 'full output' }]),
    entry('assistant', assistantOne, toolResult, [{ type: 'text', text: 'First answer' }]),
    entry('user', userTwo, assistantOne, 'Second question'),
    entry('assistant', assistantTwo, userTwo, [{ type: 'text', text: 'Second answer' }]),
    { type: 'content-replacement', sessionId, replacements: [{ kind: 'tool-result', toolUseId: 'tool-1', replacement: 'preview' }] }
  ]
  const source = path.join(projectDir, `${sessionId}.jsonl`)
  writeFileSync(source, records.map(record => JSON.stringify(record)).join('\n') + '\n')
  try {
    const branch = await createDesktopBranch(workspace, sessionId, assistantOne)
    const forked = readFileSync(path.join(projectDir, `${branch.id}.jsonl`), 'utf8').trim().split('\n').map(JSON.parse)
    assert.deepEqual(forked.filter(record => record.uuid).map(record => record.forkedFrom.messageUuid), [userOne, assistantTool, toolResult, assistantOne])
    assert.equal(forked.find(record => record.type === 'content-replacement').replacements[0].replacement, 'preview')
    assert.equal((await loadDesktopSession(workspace, branch.id)).messages.some(message => message.content === 'Second answer'), false)
    assert.equal((await loadDesktopSession(workspace, sessionId)).messages.some(message => message.content === 'Second answer'), true)
    assert.equal((await loadDesktopHistory()).find(item => item.id === branch.id)?.title, 'First question (分支 1)')
    const loaded = await loadDesktopSession(workspace, branch.id)
    assert.equal(loaded.title, branch.title)
    assert.deepEqual(loaded.branchOrigin, { sessionId, title: 'First question', messageUuid: assistantOne })
    const [second, third] = await Promise.all([
      createDesktopBranch(workspace, sessionId, assistantOne),
      createDesktopBranch(workspace, sessionId, assistantTwo)
    ])
    assert.equal(second.title, 'First question (分支 2)')
    assert.equal(third.title, 'First question (分支 3)')
    // CLI 在文件末尾追加改名记录，重载后仍应使用最新名称。
    appendFileSync(source, JSON.stringify({ type: 'custom-title', sessionId, customTitle: '已改名的原会话' }) + '\n')
    assert.equal((await loadDesktopHistory()).find(item => item.id === sessionId)?.title, '已改名的原会话')
    assert.equal((await loadDesktopSession(workspace, branch.id)).branchOrigin.title, '已改名的原会话')
    const continuedUser = randomUUID()
    const continuedAssistant = randomUUID()
    appendFileSync(path.join(projectDir, `${branch.id}.jsonl`), [
      { ...entry('user', continuedUser, assistantOne, 'Continue branch'), sessionId: branch.id },
      { ...entry('assistant', continuedAssistant, continuedUser, [{ type: 'text', text: 'New answer' }]), sessionId: branch.id }
    ].map(record => JSON.stringify(record)).join('\n') + '\n')
    const continued = await loadDesktopSession(workspace, branch.id)
    assert.equal(continued.title, branch.title)
    assert.equal(continued.branchOrigin.messageUuid, assistantOne)
    assert.equal(continued.messages.at(-1).content, 'New answer')
    await assert.rejects(createDesktopBranch(workspace, sessionId, randomUUID()), /无法创建分支/)
  } finally {
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(root, { recursive: true, force: true })
  }
})
