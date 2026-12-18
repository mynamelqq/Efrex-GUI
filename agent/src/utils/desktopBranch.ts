import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { copyFile, readdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { getEfrexConfigHomeDir } from './envUtils.js'
import { validateUuid } from './sessionStoragePortable.js'
import { desktopPlansDirectory, readDesktopSessionHeader } from './sessionHistory.js'

type TranscriptEntry = Record<string, any>

const workspaceKey = (value: string) => {
  const path = resolve(value)
  return process.platform === 'win32' ? path.toLowerCase() : path
}

async function forkPlan(workspace: string, entries: TranscriptEntry[], id: string) {
  const source = entries.find(entry => entry.slug)?.slug
  if (typeof source !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(source)) return
  const directory = desktopPlansDirectory(workspace)
  try {
    await copyFile(join(directory, source + '.md'), join(directory, id + '.md'), constants.COPYFILE_EXCL)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return id
}

let pendingBranch: Promise<unknown> = Promise.resolve()

// 序列化命名和写入，避免连续点击或多个窗口抢到相同编号。
export function createDesktopBranch(workspace: string, sessionId: string, assistantUuid: string) {
  const branch = pendingBranch.then(() => writeDesktopBranch(workspace, sessionId, assistantUuid))
  pendingBranch = branch.catch(() => {})
  return branch
}

async function writeDesktopBranch(workspace: string, sessionId: string, assistantUuid: string) {
  if (!validateUuid(sessionId) || !validateUuid(assistantUuid)) throw new Error('无效的分支位置')
  const projectsDir = join(getEfrexConfigHomeDir(), 'projects')
  let entries: TranscriptEntry[] | undefined
  let projectDir = ''
  for (const project of await readdir(projectsDir, { withFileTypes: true })) {
    if (!project.isDirectory()) continue
    const directory = join(projectsDir, project.name)
    let text: string
    try { text = await readFile(join(directory, `${sessionId}.jsonl`), 'utf8') } catch { continue }
    const parsed = text.split('\n').flatMap(line => {
      try { return [JSON.parse(line)] } catch { return [] }
    })
    if (!parsed.some(entry => entry.sessionId === sessionId && typeof entry.cwd === 'string' && workspaceKey(entry.cwd) === workspaceKey(workspace))) continue
    entries = parsed
    projectDir = directory
    break
  }
  if (!entries) throw new Error('找不到当前会话记录')

  const main = entries.filter(entry => entry.uuid && !entry.isSidechain && (entry.type === 'user' || entry.type === 'assistant'))
  const byId = new Map(main.map(entry => [entry.uuid, entry]))
  const target = byId.get(assistantUuid)
  if (target?.type !== 'assistant') throw new Error('该消息无法创建分支')
  const chain: TranscriptEntry[] = []
  const seen = new Set<string>()
  for (let cursor: TranscriptEntry | undefined = target; cursor && !seen.has(cursor.uuid); cursor = byId.get(cursor.parentUuid)) {
    seen.add(cursor.uuid)
    chain.push(cursor)
  }
  chain.reverse()
  if (chain[0]?.type !== 'user') throw new Error('会话消息链不完整')

  // 工具结果有时与下一条主链消息共享 parentUuid，需要按 tool_use_id 补齐。
  const toolResults = new Map<string, TranscriptEntry>()
  for (const entry of main) {
    if (entry.type !== 'user' || !Array.isArray(entry.message?.content)) continue
    for (const block of entry.message.content) {
      if (block?.type === 'tool_result' && block.tool_use_id) toolResults.set(block.tool_use_id, entry)
    }
  }
  const selected: TranscriptEntry[] = []
  const selectedIds = new Set<string>()
  for (const entry of chain) {
    if (!selectedIds.has(entry.uuid)) { selected.push(entry); selectedIds.add(entry.uuid) }
    if (entry.type !== 'assistant' || !Array.isArray(entry.message?.content)) continue
    for (const block of entry.message.content) {
      if (block?.type !== 'tool_use') continue
      const result = toolResults.get(block.id)
      if (result && !selectedIds.has(result.uuid)) { selected.push(result); selectedIds.add(result.uuid) }
    }
  }

  const firstContent = chain[0].message?.content
  const firstText = typeof firstContent === 'string' ? firstContent : Array.isArray(firstContent)
    ? firstContent.find(block => block?.type === 'text')?.text || '' : ''
  const source = await readDesktopSessionHeader(join(projectDir, `${sessionId}.jsonl`))
  const baseTitle = source.title || firstText.replace(/\s+/g, ' ').trim().slice(0, 70) || '新聊天'
  const usedTitles = new Set<string>()
  for (const filename of await readdir(projectDir)) {
    if (!filename.endsWith('.jsonl')) continue
    try { usedTitles.add((await readDesktopSessionHeader(join(projectDir, filename))).title) } catch {}
  }
  let number = 1
  while (usedTitles.has(`${baseTitle} (${number})`)) number++
  const title = `${baseTitle} (${number})`
  const id = randomUUID()
  const replacements = entries
    .filter(entry => entry.type === 'content-replacement' && entry.sessionId === sessionId)
    .flatMap(entry => entry.replacements || [])
    .filter(record => selected.some(entry => Array.isArray(entry.message?.content) && entry.message.content.some((block: any) => block.type === 'tool_use' && block.id === record.toolUseId)))
  let parentUuid: string | null = null
  const slug = await forkPlan(workspace, selected, id)
  const forked = selected.map(entry => {
    const copy = { ...entry, slug, sessionId: id, parentUuid, isSidechain: false,
      forkedFrom: { sessionId, messageUuid: entry.uuid } }
    parentUuid = entry.uuid
    return copy
  })
  const lines = [
    { type: 'custom-title', sessionId: id, customTitle: title },
    ...forked,
    ...entries.filter(entry => entry.type === 'turn_duration' && entry.sessionId === sessionId &&
      selectedIds.has(entry.userMessageUuid) && (!entry.lastAssistantUuid || selectedIds.has(entry.lastAssistantUuid)))
      .map(entry => ({ ...entry, sessionId: id, isMeta: true })),
    ...(replacements.length ? [{ type: 'content-replacement', sessionId: id, replacements }] : [])
  ]
  await writeFile(join(projectDir, `${id}.jsonl`), lines.map(entry => JSON.stringify(entry)).join('\n') + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 })
  return { id, workspace, title, date: new Date().toISOString() }
}
