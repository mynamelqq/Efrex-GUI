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
    return { hunks: [], stats: { additions: 0, removals: 0 }, isNetDiff: false, finalContent: null }
  }

  const firstTool = sourceTools[0]
  const lastTool = sourceTools[sourceTools.length - 1]
  const firstResult = firstTool?.toolUseResult
  const firstInput = parseToolInput(firstTool?.input)

  const hasInitialSnapshot = (
    firstResult?.originalFile !== undefined
    || (getFileToolKind(firstTool) === 'edit' && firstInput.old_string === '')
  )
  const initialContent = firstResult?.originalFile !== undefined
    ? firstResult.originalFile
    : (getFileToolKind(firstTool) === 'edit' && firstInput.old_string === '' ? null : undefined)

  const finalContent = reconstructAfterTool(lastTool)

  if (hasInitialSnapshot && finalContent !== null) {
    let hunks = []
    if (initialContent === null) {
      const patch = createAddedFilePatch(finalContent)
      hunks = patch.lines.length > 0 ? [patch] : []
    } else {
      hunks = createReplacePatch(initialContent, finalContent, filePath)
    }
    return {
      hunks,
      stats: summarizeHunks(hunks),
      isNetDiff: true,
      finalContent
    }
  }

  // Fallback when snapshots are unavailable (e.g. still running or legacy records).
  const fallbackHunks = sourceTools.flatMap(tool => getFallbackToolHunks(tool, filePath))
  return {
    hunks: fallbackHunks,
    stats: summarizeHunks(fallbackHunks),
    isNetDiff: false,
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

/**
 * Aggregate all modified files across every step of an assistant message turn,
 * computing net Diff(V0, Vn) per file and total additions/removals.
 */
export function summarizeMessageFileChanges(message) {
  if (!message || message.role !== 'assistant') {
    return { files: [], totalAdditions: 0, totalRemovals: 0 }
  }

  const allSteps = [...(message.steps || [])]
  if (message.currentStep) allSteps.push(message.currentStep)

  const fileBuckets = new Map()
  for (const step of allSteps) {
    for (const tool of step?.tools || []) {
      if (!getFileToolKind(tool)) continue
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

  const files = []
  let createdCount = 0
  let modifiedCount = 0
  let totalAdditions = 0
  let totalRemovals = 0

  for (const bucket of fileBuckets.values()) {
    const { stats, isNetDiff } = computeAggregatedFileDiff(bucket.tools, bucket.filePath)
    if (isNetDiff && stats.additions === 0 && stats.removals === 0) continue
    const firstTool = bucket.tools[0]
    const firstResult = firstTool?.toolUseResult
    const firstInput = parseToolInput(firstTool?.input)
    const firstKind = getFileToolKind(firstTool)
    const isCreated = (
      firstResult?.type === 'create'
      || firstResult?.originalFile === null
      || (firstKind === 'edit' && firstInput.old_string === '')
      || (firstKind === 'write' && firstResult?.type !== 'update' && firstResult?.originalFile == null && stats.removals === 0)
    )
    const changeType = isCreated ? 'created' : 'modified'
    if (isCreated) createdCount++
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
      removals: stats.removals
    })
    totalAdditions += stats.additions
    totalRemovals += stats.removals
  }

  return { files, createdCount, modifiedCount, totalAdditions, totalRemovals }
}
