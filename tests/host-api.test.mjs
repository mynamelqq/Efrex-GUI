import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { findDesktopPlan, createDesktopBranch, readDesktopProjectContext, renameDesktopSession, deleteDesktopSession } from '../dist/agent-host.mjs'

test('project preview reads instructions and base prompt without session state', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'efrex-preview-'))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = root
  try {
    const project = path.join(root, 'app')
    mkdirSync(path.join(project, '.efrex', 'skills', 'demo'), { recursive: true })
    mkdirSync(path.join(project, '.efrex', 'skills', 'hidden'), { recursive: true })
    mkdirSync(path.join(project, '.efrex', 'skills', 'manual'), { recursive: true })
    mkdirSync(path.join(project, '.efrex', 'skills', 'cond'), { recursive: true })
    writeFileSync(path.join(root, 'Efrex.md'), 'User')
    writeFileSync(path.join(root, 'AGENTS.md'), 'Parent')
    writeFileSync(path.join(project, 'AGENTS.md'), '---\ntitle: note\n---\n# Project\n<!--hidden-->')
    writeFileSync(path.join(project, '.efrex', 'AGENTS.md'), 'Nested')
    writeFileSync(path.join(project, 'AGENTS.local.md'), 'Local')
    writeFileSync(path.join(project, '.efrex', 'skills', 'demo', 'SKILL.md'), '---\ndescription: Demo skill\n---\nBody')
    writeFileSync(path.join(project, '.efrex', 'skills', 'hidden', 'SKILL.md'), '---\ndescription: Model only\nuser-invocable: false\n---\nBody')
    writeFileSync(path.join(project, '.efrex', 'skills', 'manual', 'SKILL.md'), '---\ndescription: Manual only\ndisable-model-invocation: true\n---\nBody')
    writeFileSync(path.join(project, '.efrex', 'skills', 'cond', 'SKILL.md'), '---\ndescription: Conditional\npaths: src/**\n---\nBody')
    const result = await readDesktopProjectContext(project)
    assert.deepEqual(result.files.filter(file => file.path.startsWith(root)).map(file => file.preview),
      ['User', 'Parent', 'Project', 'Nested', 'Local'])
    assert.equal(result.instructions, result.files.reduce((sum, file) => sum + file.tokens, 0))
    assert.equal(result.skills, result.skillItems.reduce((sum, skill) => sum + skill.tokens, 0))
    assert.ok(result.skillItems.some(skill => skill.name === 'verify' && skill.source === 'bundled'))
    assert.ok(result.skillItems.some(skill => skill.name === 'demo' && skill.source === 'projectSettings'))
    assert.ok(result.skillItems.some(skill => skill.name === 'hidden'))
    assert.ok(!result.skillItems.some(skill => skill.name === 'manual'))
    assert.ok(!result.skillItems.some(skill => skill.name === 'cond'))
    assert.ok(result.prompt > 0)
    assert.equal(result.capacity, undefined)
    assert.equal(result.model, undefined)
  } finally {
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(root, { recursive: true, force: true })
  }
})
import { restoreConversation } from '../src/conversation.js'
import { loadDesktopHistory, loadDesktopSession, readDesktopConnection, saveDesktopConnection, isDesktopWorkspaceTrusted, trustDesktopWorkspace } from '../dist/agent-host.mjs'

test('turn durations survive history and branching without leaking across turns', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'efrex-turns-'))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = root
  try {
    const sessionId = randomUUID()
    const directory = path.join(root, 'projects', 'test')
    mkdirSync(directory, { recursive: true })
    const records = []
    let parentUuid = null
    const add = (type, content, timestamp, extra = {}) => {
      const uuid = randomUUID()
      records.push({ type, uuid, parentUuid, sessionId, cwd: root, message: { content }, timestamp, ...extra })
      parentUuid = uuid
      return uuid
    }
    const user = add('user', 'first')
    const answer = add('assistant', 'answer', undefined, { slug: 'original' })
    mkdirSync(path.join(root, 'plans'))
    writeFileSync(path.join(root, 'plans', 'original.md'), 'original plan')
    records.push({ type: 'turn_duration', sessionId, userMessageUuid: user, lastAssistantUuid: answer,
      runId: randomUUID(), startedAt: 1000, endedAt: 73000, durationMs: 72000, status: 'done' })
    for (const status of ['cancelled', 'error']) {
      const userMessageUuid = add('user', status)
      records.push({ type: 'turn_duration', sessionId, userMessageUuid, runId: randomUUID(),
        startedAt: 80000, endedAt: 80250, durationMs: 250, status })
    }
    add('user', 'legacy', '2026-01-01T00:00:00Z')
    add('assistant', 'reply', '2026-01-01T00:00:09Z')
    add('user', 'interrupted', '2026-01-01T00:00:10Z', { desktopRunId: randomUUID() })
    add('assistant', 'partial', '2026-01-01T00:00:12Z')
    add('user', 'unknown')
    add('assistant', 'no timestamps')
    writeFileSync(path.join(directory, sessionId + '.jsonl'), records.map(record => JSON.stringify(record)).join('\n') + '\n')
    const load = async id => restoreConversation((await loadDesktopSession(root, id)).messages)
      .filter(message => message.role === 'assistant')
    const turns = await load(sessionId)
    assert.deepEqual(turns.map(turn => turn.durationMs), [72000, 250, 250, 9000, null, null])
    assert.equal(turns[1].status, 'cancelled')
    assert.equal(turns[2].status, 'error')
    assert.equal(turns[3].durationEstimated, true)
    const branch = await createDesktopBranch(root, sessionId, answer)
    assert.equal(await findDesktopPlan(root, branch.id), path.join(root, 'plans', branch.id + '.md'))
    const fork = readFileSync(path.join(directory, branch.id + '.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert.equal(fork.find(entry => entry.uuid === answer).slug, branch.id)
    assert.equal(readFileSync(path.join(root, 'plans', branch.id + '.md'), 'utf8'), 'original plan')
    assert.deepEqual((await load(branch.id)).map(turn => turn.durationMs), [72000])
  } finally {
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(root, { recursive: true, force: true })
  }
})

test('workspace trust requires explicit approval and persists separately from project history', () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-host-trust-'))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = configDir
  const workspace = path.join(configDir, 'workspace')
  const other = path.join(workspace, 'child')
  mkdirSync(other, { recursive: true })
  mkdirSync(path.join(configDir, 'projects', 'workspace'), { recursive: true })
  const cwd = process.cwd()
  try {
    assert.equal(isDesktopWorkspaceTrusted(workspace), false)
    trustDesktopWorkspace(workspace)
    assert.equal(isDesktopWorkspaceTrusted(workspace), true)
    assert.equal(isDesktopWorkspaceTrusted(other), false)
    assert.equal(isDesktopWorkspaceTrusted(path.join(workspace, '.')), true)
    trustDesktopWorkspace(workspace)
    assert.equal(JSON.parse(readFileSync(path.join(configDir, 'trusted-workspaces.json'), 'utf8')).length, 1)
    assert.equal(process.cwd(), cwd)
    writeFileSync(path.join(configDir, 'trusted-workspaces.json'), 'invalid')
    assert.throws(() => isDesktopWorkspaceTrusted(workspace))
  } finally {
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(configDir, { recursive: true, force: true })
  }
})

test('main-process history reads CLI project transcripts without a worker', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-host-history-'))
  const previous = process.env.Efrex_CONFIG_DIR
  const sessionId = '123e4567-e89b-42d3-a456-426614174000'
  const workspace = path.join(configDir, 'workspace')
  const projectDir = path.join(configDir, 'projects', 'test-project')
  mkdirSync(projectDir, { recursive: true })
  process.env.Efrex_CONFIG_DIR = configDir
  try {
    const transcript = [
      { type: 'user', cwd: workspace, isMeta: true, message: { content: 'hidden' } },
      { type: 'user', cwd: workspace, message: { content: [{ type: 'tool_result', content: 'ignore' }] } },
      { type: 'user', cwd: workspace, message: { content: [{ type: 'text', text: '检查项目\n更多内容' }] } }
    ]
    writeFileSync(path.join(projectDir, `${sessionId}.jsonl`), transcript.map(item => JSON.stringify(item)).join('\n'))
    writeFileSync(path.join(projectDir, 'invalid.jsonl'), JSON.stringify(transcript[2]))
    const history = await loadDesktopHistory()
    assert.equal(history.length, 1)
    assert.equal(history[0].id, sessionId)
    assert.equal(history[0].workspace, workspace)
    assert.equal(history[0].title, '检查项目')
    await assert.rejects(renameDesktopSession(workspace, sessionId, '  '), /会话名称/)
    await assert.rejects(renameDesktopSession(configDir, sessionId, '其他项目'), /找不到/)
    await renameDesktopSession(workspace, sessionId, '第一次改名')
    await renameDesktopSession(workspace, sessionId, '  第二次改名  ')
    assert.equal((await loadDesktopHistory())[0].title, '第二次改名')
    const lines = readFileSync(path.join(projectDir, `${sessionId}.jsonl`), 'utf8').trimEnd().split('\n')
    assert.deepEqual(lines.map(line => JSON.parse(line)).slice(0, 3), transcript)
    assert.equal(lines.length, 5)
    await assert.rejects(deleteDesktopSession(configDir, sessionId), /找不到/)
    await assert.rejects(deleteDesktopSession(workspace, '../invalid'), /无效/)
    assert.equal((await loadDesktopHistory()).length, 1)
    await deleteDesktopSession(workspace, sessionId)
    assert.deepEqual(await loadDesktopHistory(), [])
    assert.equal(readFileSync(path.join(projectDir, 'invalid.jsonl'), 'utf8'), JSON.stringify(transcript[2]))
  } finally {
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(configDir, { recursive: true, force: true })
  }
})

test('main-process settings use the CLI config file and refresh after an external edit', () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-host-settings-'))
  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = configDir
  const file = path.join(configDir, 'settings.json')
  try {
    writeFileSync(file, JSON.stringify({ permissions: { allow: ['Bash(git status)'] }, env: { OTHER: 'keep' } }))
    const saved = saveDesktopConnection({ provider: 'openai', model: 'model-a', baseUrl: 'https://example.com/v1', apiKey: 'test-key' })
    assert.equal(saved.model, 'model-a')
    assert.equal(saved.hasToken, true)
    const stored = JSON.parse(readFileSync(file, 'utf8'))
    assert.deepEqual(stored.permissions, { allow: ['Bash(git status)'] })
    assert.equal(stored.env.OTHER, 'keep')
    writeFileSync(file, JSON.stringify({ ...stored, model: 'model-b', env: { ...stored.env, MODEL: 'model-b' } }))
    assert.equal(readDesktopConnection().model, 'model-b')
    const workspace = path.join(configDir, 'workspace')
    mkdirSync(path.join(workspace, '.efrex'), { recursive: true })
    writeFileSync(path.join(workspace, '.efrex', 'settings.json'), JSON.stringify({ model: 'project-model', env: { MODEL: 'project-model' } }))
    assert.equal(readDesktopConnection(workspace).model, 'project-model')
    writeFileSync(path.join(workspace, '.efrex', 'settings.local.json'), JSON.stringify({ model: 'local-model', env: { MODEL: 'local-model' } }))
    assert.equal(readDesktopConnection(workspace).model, 'local-model')
  } finally {
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(configDir, { recursive: true, force: true })
  }
})

test('read-only loading follows the latest branch, joins tool results, preserves images and ignores truncated writes', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-host-projection-'))
  const previous = process.env.Efrex_CONFIG_DIR
  const sessionId = '123e4567-e89b-42d3-a456-426614174001'
  const workspace = path.join(configDir, 'workspace')
  const projectDir = path.join(configDir, 'projects', 'project')
  mkdirSync(workspace, { recursive: true })
  mkdirSync(projectDir, { recursive: true })
  process.env.Efrex_CONFIG_DIR = configDir
  const originalCwd = process.cwd()
  try {
    const records = [
      { uuid: 'u', parentUuid: null, type: 'user', cwd: workspace, message: { content: [{ type: 'text', text: 'inspect' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aW1hZ2U=' } }] } },
      { uuid: 'abandoned', parentUuid: 'u', type: 'assistant', message: { content: 'old branch' } },
      { uuid: 'tool', parentUuid: 'u', type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'Read', input: { file_path: 'a.txt' } }] } },
      { uuid: 'result', parentUuid: 'tool', type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: 'contents' }] } },
      { uuid: 'system', parentUuid: 'result', type: 'system', subtype: 'boundary' },
      { uuid: 'end', parentUuid: 'system', type: 'assistant', message: { content: 'latest answer' } }
    ]
    writeFileSync(path.join(projectDir, `${sessionId}.jsonl`), records.map(record => JSON.stringify(record)).join('\n') + '\n{"type":')
    const loaded = await loadDesktopSession(workspace, sessionId)
    assert.equal(process.cwd(), originalCwd)
    assert.ok(!loaded.messages.some(message => message.content === 'old branch'))
    assert.equal(loaded.messages[0].images.length, 1)
    assert.equal(loaded.messages.find(message => message.role === 'tool').result, 'contents')
    assert.equal(loaded.messages.at(-1).content, 'latest answer')
    await assert.rejects(loadDesktopSession(configDir, sessionId), /找不到/)
  } finally {
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(configDir, { recursive: true, force: true })
  }
})
