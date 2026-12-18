import { constants, createReadStream, realpathSync } from 'node:fs'
import type { Stats } from 'node:fs'
import { lstat, open, readdir, stat, unlink } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import { readDesktopSettings } from './settings/desktopConnection.js'
import { join, resolve, sep } from 'node:path'
import { getEfrexConfigHomeDir } from './envUtils.js'
import { cleanImageAttachmentMetaText } from './imagePastePortable.js'
import { parseCommandUserText } from './commandTextPortable.js'
import { validateUuid } from './sessionStoragePortable.js'
import { projectDesktopMessages } from './desktopMessages.js'
import type { TurnDurationEntry } from '../types/logs.js'

export type DesktopSession = {
  id: string
  workspace: string
  title: string
  date: string
}

const scanDesktopSessionHeader = async (filePath: string) => {
  const stream = createReadStream(filePath, { encoding: 'utf8' })
  const rl = createInterface({ input: stream, crlfDelay: Infinity })
  let workspace = ''
  let title = ''
  let customTitle = ''
  try {
    for await (const line of rl) {
      if (!line.trim()) continue
      // 发现工作目录和首条提问后，只有改名记录还会影响标题。
      if (workspace && title && !line.includes('custom-title') && !line.includes('\\u')) continue
      let entry: Record<string, any>
      try { entry = JSON.parse(line) } catch { continue }
      if (entry.type === 'custom-title' && typeof entry.customTitle === 'string') customTitle = entry.customTitle
      if (!workspace && typeof entry.cwd === 'string') workspace = resolve(entry.cwd)
      if (title) continue
      if (entry.type !== 'user' || entry.isMeta || entry.isVisibleInTranscriptOnly) continue
      const content = entry.message?.content
      if (Array.isArray(content) && content.some(block => block.type === 'tool_result')) continue
      const rawText = typeof content === 'string'
        ? content
        : Array.isArray(content)
          ? content.filter(block => block.type === 'text').map(block => block.text || '').join('')
          : ''
      const cleaned = parseCommandUserText(cleanImageAttachmentMetaText(rawText)).text
      const hasImage = Array.isArray(content) && content.some(block => block.type === 'image')
      title = customTitle || cleaned.split('\n')[0].trim().slice(0, 80) || (hasImage ? '图片分析' : '')
    }
    return { workspace, title: customTitle || title }
  } finally {
    rl.close()
    stream.destroy()
  }
}

// 仅缓存索引信息。CLI 追加消息、改名或替换文件都会使对应条目失效。
const headerIndex = new Map<string, {
  version: string
  result: ReturnType<typeof scanDesktopSessionHeader>
}>()

export async function readDesktopSessionHeader(filePath: string, info?: Stats) {
  const file = info ?? await stat(filePath)
  const version = `${file.ino}:${file.size}:${file.mtimeMs}:${file.ctimeMs}`
  const cached = headerIndex.get(filePath)
  headerIndex.delete(filePath)
  if (cached?.version === version) {
    headerIndex.set(filePath, cached)
    return cached.result
  }
  const result = scanDesktopSessionHeader(filePath)
  headerIndex.set(filePath, { version, result })
  if (headerIndex.size > 512) headerIndex.delete(headerIndex.keys().next().value!)
  try {
    return await result
  } catch (error) {
    if (headerIndex.get(filePath)?.result === result) headerIndex.delete(filePath)
    throw error
  }
}

/** Read project transcripts without initializing the Agent runtime. */
export async function loadDesktopHistory(limitPerProject = 20, maxSessions = 100): Promise<DesktopSession[]> {
  const projectsDir = join(getEfrexConfigHomeDir(), 'projects')
  let projects
  try { projects = await readdir(projectsDir, { withFileTypes: true }) }
  catch { return [] }
  const candidates: Array<{ id: string; filePath: string; modified: number; info: Stats }> = []
  for (const project of projects) {
    if (!project.isDirectory()) continue
    const projectDir = join(projectsDir, project.name)
    let files
    try { files = await readdir(projectDir, { withFileTypes: true }) }
    catch { continue }
    const projectSessions = (await Promise.all(files.filter(file => file.isFile() && file.name.endsWith('.jsonl')).map(async file => {
      const id = validateUuid(file.name.slice(0, -6))
      if (!id) return null
      const filePath = join(projectDir, file.name)
      try {
        const info = await stat(filePath)
        return { id, filePath, modified: info.mtimeMs, info }
      }
      catch { return null }
    }))).filter(Boolean) as typeof candidates
    projectSessions.sort((left, right) => right.modified - left.modified)
    candidates.push(...projectSessions.slice(0, limitPerProject))
  }
  candidates.sort((left, right) => right.modified - left.modified)
  const sessions: DesktopSession[] = []
  const seen = new Set<string>()
  for (const candidate of candidates) {
    if (sessions.length >= maxSessions) break
    let header
    try { header = await readDesktopSessionHeader(candidate.filePath, candidate.info) }
    catch { continue }
    if (!header.workspace || !header.title) continue
    const key = `${process.platform === 'win32' ? header.workspace.toLowerCase() : header.workspace}:${candidate.id}`
    if (seen.has(key)) continue
    seen.add(key)
    sessions.push({ id: candidate.id, workspace: header.workspace, title: header.title, date: new Date(candidate.modified).toISOString() })
  }
  return sessions
}

async function findDesktopTranscript(workspace: string, sessionId: string) {
  if (!validateUuid(sessionId)) throw new Error('无效的会话 ID')
  const normalized = (value: string) => {
    let canonical = resolve(value)
    try { canonical = realpathSync.native(canonical) } catch {}
    return process.platform === 'win32' ? canonical.toLowerCase() : canonical
  }
  const projectsDir = join(getEfrexConfigHomeDir(), 'projects')
  const projects = await readdir(projectsDir, { withFileTypes: true })
  for (const project of projects) {
    if (!project.isDirectory()) continue
    const filePath = join(projectsDir, project.name, `${sessionId}.jsonl`)
    let header
    try {
      const info = await lstat(filePath)
      if (!info.isFile()) continue
      header = await readDesktopSessionHeader(filePath, info)
    } catch { continue }
    if (!header.workspace || normalized(header.workspace) !== normalized(workspace)) continue
    return { filePath, header, directory: join(projectsDir, project.name) }
  }
  throw new Error('找不到该项目的会话记录')
}

export function desktopPlansDirectory(workspace: string) {
  const configured = readDesktopSettings(workspace).plansDirectory
  const root = resolve(workspace)
  const custom = typeof configured === 'string' && configured ? resolve(root, configured) : ''
  return custom === root || custom.startsWith(root + sep)
    ? custom : join(getEfrexConfigHomeDir(), 'plans')
}

export async function findDesktopPlan(workspace: string, sessionId: string) {
  const { filePath } = await findDesktopTranscript(workspace, sessionId)
  const stream = createReadStream(filePath, { encoding: 'utf8' })
  try {
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      let entry
      try { entry = JSON.parse(line) } catch { continue }
      if (entry?.sessionId === sessionId && !entry.isSidechain &&
          typeof entry.slug === 'string' && /^[a-zA-Z0-9_-]+$/.test(entry.slug)) {
        return join(desktopPlansDirectory(workspace), entry.slug + '.md')
      }
    }
  } finally { stream.destroy() }
}

export async function deleteDesktopSession(workspace: string, sessionId: string) {
  const { filePath } = await findDesktopTranscript(workspace, sessionId)
  await unlink(filePath)
  headerIndex.delete(filePath)
}

export async function renameDesktopSession(workspace: string, sessionId: string, value: string) {
  const title = typeof value === 'string' ? value.trim() : ''
  if (!title || title.length > 120 || /[\r\n\0]/.test(title)) throw new Error('请输入 1 至 120 个字符的会话名称')
  const { filePath } = await findDesktopTranscript(workspace, sessionId)
  // 仅追加标题记录，保留原消息链。文件已被移除时禁止重新创建。
  const file = await open(filePath, constants.O_RDWR | constants.O_APPEND | (constants.O_NOFOLLOW || 0))
  try {
    const entry = { type: 'custom-title', sessionId, customTitle: title }
    const { size } = await file.stat()
    const last = Buffer.alloc(1)
    if (size) await file.read(last, 0, 1, size - 1)
    const separator = size && last[0] !== 10 ? '\n' : ''
    await file.writeFile(separator + JSON.stringify(entry) + '\n')
    headerIndex.delete(filePath)
    return { title, date: (await file.stat()).mtime.toISOString() }
  } finally {
    await file.close()
  }
}

/** Load a single transcript for viewing, without changing Agent session state. */
export async function loadDesktopSession(workspace: string, sessionId: string) {
  const { filePath, header, directory } = await findDesktopTranscript(workspace, sessionId)
  const stream = createReadStream(filePath, { encoding: 'utf8' })
  const rl = createInterface({ input: stream, crlfDelay: Infinity })
  const records: any[] = []
  const timings = new Map<string, TurnDurationEntry>()
  let permissionMode: string | undefined
  try {
    for await (const line of rl) {
      try {
        const record = JSON.parse(line)
        if (record.type === 'turn_duration') {
          if (record.sessionId === sessionId && typeof record.userMessageUuid === 'string' &&
            ['done', 'cancelled', 'error'].includes(record.status) &&
            Number.isSafeInteger(record.startedAt) && record.startedAt >= 0 &&
            Number.isSafeInteger(record.endedAt) && record.endedAt >= record.startedAt &&
            record.durationMs === record.endedAt - record.startedAt) {
            timings.set(record.userMessageUuid, record)
          }
          continue
        }
        if (record.type === 'mode' && typeof record.mode === 'string') permissionMode = record.mode
        if (record.uuid && !record.isSidechain) records.push(record)
      } catch { /* An interrupted write may leave an incomplete final line. */ }
    }
  } finally { rl.close(); stream.destroy() }
  // Follow the latest leaf, rather than rendering abandoned branches twice.
  const indexed = new Map(records.filter(record => record.uuid).map(record => [record.uuid, record]))
  const removed = new Map<string, string | null>()
  for (const record of records) {
    for (const id of record.snipMetadata?.removedUuids || []) {
      removed.set(id, indexed.get(id)?.parentUuid || null)
      indexed.delete(id)
    }
  }
  for (const record of indexed.values()) {
    const seen = new Set()
    while (record.parentUuid && removed.has(record.parentUuid) && !seen.has(record.parentUuid)) {
      seen.add(record.parentUuid)
      record.parentUuid = removed.get(record.parentUuid)
    }
  }
  let selected = records
  const last = [...indexed.values()].findLast(record => record.type === 'user' || record.type === 'assistant')
  if (last?.uuid && records.some(record => 'parentUuid' in record)) {
    const chain: any[] = []
    const seen = new Set<string>()
    let cursor = last
    while (cursor && !seen.has(cursor.uuid)) {
      seen.add(cursor.uuid)
      chain.push(cursor)
      cursor = indexed.get(cursor.subtype === 'compact_boundary' ? cursor.logicalParentUuid ?? cursor.parentUuid : cursor.parentUuid)
    }
    const activeChain = chain.reverse()

    // Multiple tool_result user records from the same assistant turn share the
    // same parentUuid; re-attach sibling tool_result records for active tool_use blocks.
    const siblingsByToolUseId = new Map<string, any>()
    for (const record of indexed.values()) {
      if (record.type !== 'user' || !Array.isArray(record.message?.content)) continue
      for (const block of record.message.content) {
        if (block?.type === 'tool_result' && block.tool_use_id) {
          siblingsByToolUseId.set(block.tool_use_id, record)
        }
      }
    }

    const expanded: any[] = []
    const emitted = new Set<string>()
    for (const record of activeChain) {
      if (emitted.has(record.uuid)) continue
      emitted.add(record.uuid)
      expanded.push(record)
      if (record.type === 'assistant' && Array.isArray(record.message?.content)) {
        for (const block of record.message.content) {
          if (block?.type !== 'tool_use' || !block.id) continue
          const sibling = siblingsByToolUseId.get(block.id)
          if (sibling && !emitted.has(sibling.uuid)) {
            emitted.add(sibling.uuid)
            expanded.push(sibling)
          }
        }
      }
    }
    selected = expanded
  }
  const forked = selected.findLast(record => record.type === 'assistant' && record.forkedFrom?.sessionId)
  let branchOrigin
  if (forked && validateUuid(forked.forkedFrom.sessionId)) {
    const sourceId = forked.forkedFrom.sessionId
    let sourceTitle = sourceId
    try {
      const source = await readDesktopSessionHeader(join(directory, `${sourceId}.jsonl`))
      sourceTitle = source.title || sourceId
    } catch { /* Source may have been deleted; retain its ID. */ }
    branchOrigin = { sessionId: sourceId, title: sourceTitle, messageUuid: forked.uuid }
  }
  return { messages: projectDesktopMessages(selected, timings), permissionMode, title: header.title, branchOrigin }
}
