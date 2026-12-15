import { createAddedFilePatch, createReplacePatch, summarizeHunks } from './structuredDiff.js'

export function parseToolInput(input) {
  if (!input) return {}
  if (typeof input === 'object') return input
  try {
    const parsed = JSON.parse(input)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function getFileToolKind(tool) {
  const name = String(tool?.name || '')
  if (name === 'Delete') return 'delete'
  if (/edit/i.test(name)) return 'edit'
  if (/write/i.test(name)) return 'write'
  return null
}

export function getToolFilePath(tool) {
  const input = parseToolInput(tool?.input)
  return String(input.file_path || input.path || input.fileName || tool?.toolUseResult?.filePath || '').trim()
}

export function normalizeFileKey(filePath = '') {
  const trimmed = String(filePath || '').trim().replace(/\\/g, '/')
  if (/^[a-zA-Z]:\//.test(trimmed)) return trimmed.toLowerCase()
  return trimmed
}

export function splitDisplayPath(filePath = '') {
  const raw = String(filePath || '').trim()
  if (!raw) return { fileName: '', dirPath: '' }
  const sepIndex = Math.max(raw.lastIndexOf('/'), raw.lastIndexOf('\\'))
  if (sepIndex === -1) return { fileName: raw, dirPath: '' }
  return {
    fileName: raw.slice(sepIndex + 1),
    dirPath: raw.slice(0, sepIndex)
  }
}

/**
 * Apply structuredPatch hunks onto originalFile text to reconstruct the exact
 * post-edit snapshot (V_k) from the pre-edit snapshot (V_{k-1}).
 */
export function applyHunksToText(originalText, hunks) {
  if (typeof originalText !== 'string' || !Array.isArray(hunks) || !hunks.length) return null
  const normalized = originalText.replace(/\r\n/g, '\n')
  const hadTrailingNewline = normalized.endsWith('\n')
  const sourceLines = normalized.length === 0 ? [] : normalized.split('\n')
  if (hadTrailingNewline) sourceLines.pop()

  const output = []
  let sourceIdx = 0

  for (const hunk of hunks) {
    const targetIdx = Math.max(0, (hunk.oldStart || 1) - 1)
    if (targetIdx < sourceIdx || targetIdx > sourceLines.length) return null
    while (sourceIdx < targetIdx) {
      output.push(sourceLines[sourceIdx++])
    }
    for (const rawLine of hunk.lines || []) {
      if (rawLine.startsWith('\\')) continue
      const prefix = rawLine[0]
      const content = rawLine.slice(1)
      if (prefix === ' ') {
        if (sourceIdx >= sourceLines.length) return null
        output.push(sourceLines[sourceIdx++])
      } else if (prefix === '-') {
        if (sourceIdx >= sourceLines.length) return null
        sourceIdx++
      } else if (prefix === '+') {
        output.push(content)
      }
    }
  }

  while (sourceIdx < sourceLines.length) {
    output.push(sourceLines[sourceIdx++])
  }

  if (output.length === 0) return ''
  return hadTrailingNewline ? `${output.join('\n')}\n` : output.join('\n')
}

function reconstructAfterTool(tool) {
  const kind = getFileToolKind(tool)
  const structured = tool?.toolUseResult
  const input = parseToolInput(tool?.input)

  if (kind === 'write') {
    if (typeof structured?.content === 'string') return structured.content
    if (typeof input.content === 'string') return input.content
    return null
  }

  if (kind === 'edit') {
    const before = typeof structured?.originalFile === 'string' ? structured.originalFile : null
    if (before === null) {
      if (input.old_string === '' && typeof input.new_string === 'string') return input.new_string
      return null
    }
    if (Array.isArray(structured?.structuredPatch) && structured.structuredPatch.length > 0) {
      const applied = applyHunksToText(before, structured.structuredPatch)
      if (applied !== null) return applied
    }
    const oldStr = typeof structured?.oldString === 'string' ? structured.oldString : input.old_string
    const newStr = typeof structured?.newString === 'string' ? structured.newString : input.new_string
    if (typeof oldStr === 'string' && typeof newStr === 'string') {
      if (oldStr === '') return newStr
      const replaceAll = Boolean(structured?.replaceAll ?? input.replace_all)
      return replaceAll ? before.replaceAll(oldStr, newStr) : before.replace(oldStr, newStr)
    }
  }

  return null
}

function getFallbackToolHunks(tool, filePath) {
  const kind = getFileToolKind(tool)
  const structured = tool?.toolUseResult
  const input = parseToolInput(tool?.input)

  if (Array.isArray(structured?.structuredPatch) && structured.structuredPatch.length > 0) {
    return structured.structuredPatch
  }
  if (kind === 'write') {
    const content = typeof structured?.content === 'string' ? structured.content : input.content
    if (typeof content !== 'string') return []
    const patch = createAddedFilePatch(content)
    return patch.lines.length > 0 ? [patch] : []
  }
  const oldStr = typeof structured?.oldString === 'string' ? structured.oldString : input.old_string
  const newStr = typeof structured?.newString === 'string' ? structured.newString : input.new_string
  if (oldStr === '' && typeof newStr === 'string') {
    const patch = createAddedFilePatch(newStr)
    return patch.lines.length > 0 ? [patch] : []
  }
  if (oldStr != null || newStr != null) {
    return createReplacePatch(oldStr || '', newStr || '', filePath)
  }
  return []
}

/**
 * Compute net file diff from the earliest pre-edit snapshot (V0) to the
 * latest post-edit snapshot (Vn), ignoring failed/cancelled edits.
 */
export function computeAggregatedFileDiff(tools = [], filePath = '') {
  const effectiveTools = tools.filter(tool => tool?.status !== 'error' && tool?.status !== 'cancelled')
  const completedTools = effectiveTools.filter(tool => tool?.status === 'done')
  const sourceTools = completedTools.length ? completedTools : effectiveTools

  if (!sourceTools.length) {
    return { hunks: [], stats: { additions: 0, removals: 0 }, isNetDiff: false, initialContent: undefined, finalContent: null }
  }

  const firstTool = sourceTools[0]
  const lastTool = sourceTools[sourceTools.length - 1]
  const firstResult = firstTool?.toolUseResult
  const firstInput = parseToolInput(firstTool?.input)

  const hasInitialSnapshot = (
    firstResult?.originalFile !== undefined
    || (getFileToolKind(firstTool) === 'edit' && firstInput.old_string === '')
  )
  const initialContent = firstResult?.type === 'create' ? null : firstResult?.originalFile !== undefined
    ? firstResult.originalFile
    : (getFileToolKind(firstTool) === 'edit' && firstInput.old_string === '' ? null : undefined)

  const deleted = getFileToolKind(lastTool) === 'delete' && lastTool.status === 'done'
  const finalContent = deleted ? null : reconstructAfterTool(lastTool)

  if (hasInitialSnapshot && (deleted || finalContent !== null)) {
    let hunks = []
    if (deleted) {
      hunks = createReplacePatch(initialContent ?? '', '', filePath)
    } else if (initialContent === null) {
      const patch = createAddedFilePatch(finalContent)
      hunks = patch.lines.length > 0 ? [patch] : []
    } else {
      hunks = createReplacePatch(initialContent, finalContent, filePath)
    }
    return {
      hunks,
      stats: summarizeHunks(hunks),
      isNetDiff: true,
      deleted,
      initialContent,
      finalContent
    }
  }

  // Fallback when snapshots are unavailable (e.g. still running or legacy records).
  const fallbackHunks = sourceTools.flatMap(tool => getFallbackToolHunks(tool, filePath))
  return {
    hunks: fallbackHunks,
    stats: summarizeHunks(fallbackHunks),
    isNetDiff: false,
    initialContent,
    finalContent
  }
}

/**
 * Group tools in a ToolActivityGroup: multiple Edit/Write calls to the same file
 * are aggregated into a single file-group item while preserving order.
 */
export function groupToolsForDisplay(tools = []) {
  const entries = []
  const fileGroupsByKey = new Map()

  for (const tool of tools || []) {
    const fileKind = getFileToolKind(tool)
    const filePath = fileKind ? getToolFilePath(tool) : ''
    if (!fileKind || !filePath) {
      entries.push({ type: 'tool', key: tool.id || `tool-${entries.length}`, tool })
      continue
    }

    const fileKey = normalizeFileKey(filePath)
    let group = fileGroupsByKey.get(fileKey)
    if (!group) {
      group = {
        type: 'file-group',
        key: `file-${fileKey}`,
        filePath,
        tools: []
      }
      fileGroupsByKey.set(fileKey, group)
      entries.push(group)
    }
    group.tools.push(tool)
  }

  return entries.map(entry => {
    if (entry.type === 'file-group' && entry.tools.length === 1) {
      return { type: 'tool', key: entry.tools[0].id || entry.key, tool: entry.tools[0] }
    }
    return entry
  })
}

function collectMessageFileBuckets(message, fileBuckets) {
  if (!message || message.role !== 'assistant') return
  const allSteps = [...(message.steps || [])]
  if (message.currentStep) allSteps.push(message.currentStep)

  for (const step of allSteps) {
    for (const tool of step?.tools || []) {
      if (!getFileToolKind(tool)) continue
      if (getFileToolKind(tool) === 'delete' && tool.status !== 'done') continue
      if (tool.status === 'error' || tool.status === 'cancelled') continue
      const filePath = getToolFilePath(tool)
      if (!filePath) continue
      const key = normalizeFileKey(filePath)
      let bucket = fileBuckets.get(key)
      if (!bucket) {
        bucket = { key, filePath, tools: [] }
        fileBuckets.set(key, bucket)
      }
      bucket.tools.push(tool)
    }
  }
}

function summarizeFileBuckets(fileBuckets) {
  const files = []
  let createdCount = 0
  let modifiedCount = 0
  let deletedCount = 0
  let totalAdditions = 0
  let totalRemovals = 0

  for (const bucket of fileBuckets.values()) {
    const { hunks, stats, isNetDiff, initialContent, finalContent, deleted } = computeAggregatedFileDiff(bucket.tools, bucket.filePath)
    if (deleted && initialContent === null) continue
    if (!deleted && isNetDiff && stats.additions === 0 && stats.removals === 0) continue
    const firstTool = bucket.tools[0]
    const firstResult = firstTool?.toolUseResult
    const firstInput = parseToolInput(firstTool?.input)
    const firstKind = getFileToolKind(firstTool)
    const isCreated = (
      firstResult?.type === 'create'
      || firstResult?.originalFile === null
      || (firstKind === 'edit' && firstResult?.type !== 'update' && firstInput.old_string === '')
      || (firstKind === 'write' && firstResult?.type !== 'update' && firstResult?.originalFile == null && stats.removals === 0)
    )
    const changeType = deleted ? 'deleted' : isCreated ? 'created' : 'modified'
    if (deleted) deletedCount++
    else if (isCreated) createdCount++
    else modifiedCount++

    const { fileName, dirPath } = splitDisplayPath(bucket.filePath)
    files.push({
      key: bucket.key,
      filePath: bucket.filePath,
      fileName: fileName || bucket.filePath,
      dirPath,
      changeType,
      editCount: bucket.tools.length,
      additions: stats.additions,
      removals: stats.removals,
      hunks,
      isNetDiff,
      initialContent,
      finalContent
    })
    totalAdditions += stats.additions
    totalRemovals += stats.removals
  }

  return { files, createdCount, modifiedCount, deletedCount, totalAdditions, totalRemovals }
}

/**
 * Aggregate all modified files across every step of an assistant message turn,
 * computing net Diff(V0, Vn) per file and total additions/removals.
 */
export function summarizeMessageFileChanges(message) {
  if (!message || message.role !== 'assistant') {
    return summarizeFileBuckets(new Map())
  }
  const fileBuckets = new Map()
  collectMessageFileBuckets(message, fileBuckets)
  return summarizeFileBuckets(fileBuckets)
}

/**
 * Aggregate all modified files across multiple assistant messages,
 * computing net Diff(V0, Vn) per file across the whole conversation.
 */
export function summarizeMessagesFileChanges(messages = []) {
  const fileBuckets = new Map()
  for (const message of messages || []) {
    collectMessageFileBuckets(message, fileBuckets)
  }
  return summarizeFileBuckets(fileBuckets)
}

/**
 * Collect per-turn file change summaries from a conversation's message stream.
 */
export function collectTurnFileChanges(messages = []) {
  const turns = []
  let lastUserPrompt = ''
  let turnIndex = 0

  ;(messages || []).forEach((message, messageIndex) => {
    if (message?.role === 'user') {
      const line = String(message.content || '').replace(/\s+/g, ' ').trim()
      if (line) lastUserPrompt = line
      else if (message.images?.length) lastUserPrompt = '图片输入'
      return
    }
    if (message?.role !== 'assistant') return
    const summary = summarizeMessageFileChanges(message)
    if (!summary.files.length) return
    turnIndex++
    turns.push({
      id: `turn-${messageIndex}`,
      turnNumber: turnIndex,
      messageIndex,
      message,
      prompt: lastUserPrompt,
      summary
    })
  })

  return turns
}

/**
 * Format an absolute file path relative to the active workspace for clean UI display.
 */
export function formatRelativeFilePath(filePath = '', workspace = '') {
  const raw = String(filePath || '').trim()
  if (!raw) return { dirPath: '', relativeDir: '', fileName: '', displayPath: '' }
  const normalizedPath = raw.replace(/\\/g, '/').replace(/^\.\//, '')
  let relative = normalizedPath
  let matchedWorkspace = false

  if (workspace) {
    const normalizedWorkspace = String(workspace).trim().replace(/\\/g, '/').replace(/\/+$/, '')
    if (normalizedWorkspace) {
      const comparePath = /^[a-zA-Z]:\//.test(normalizedPath) ? normalizedPath.toLowerCase() : normalizedPath
      const compareWs = /^[a-zA-Z]:\//.test(normalizedWorkspace) ? normalizedWorkspace.toLowerCase() : normalizedWorkspace
      if (comparePath.startsWith(`${compareWs}/`)) {
        relative = normalizedPath.slice(normalizedWorkspace.length + 1)
        matchedWorkspace = true
      }
    }
  }

  const slashIndex = relative.lastIndexOf('/')
  if (slashIndex === -1) {
    return {
      dirPath: '',
      relativeDir: relative,
      fileName: relative,
      displayPath: relative
    }
  }
  const relativeDir = relative.slice(0, slashIndex)
  return {
    dirPath: `${relativeDir}/`,
    relativeDir,
    fileName: relative.slice(slashIndex + 1),
    displayPath: relative
  }
}
