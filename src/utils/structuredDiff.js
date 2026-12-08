import { diffWordsWithSpace, structuredPatch } from 'diff'
import { applyWordHighlightsToHtml, escapeHtml, highlightLines, normalizeLeadingTabs } from './codeHighlight.js'

const CHANGE_THRESHOLD = 0.4

/**
 * Count visible lines in file content. A trailing newline acts as a terminator
 * rather than an extra empty line, matching editor line numbering.
 */
export function countLines(content = '') {
  const text = String(content ?? '').replace(/\r\n/g, '\n')
  if (!text) return 0
  const parts = text.split('\n')
  return text.endsWith('\n') ? parts.length - 1 : parts.length
}

/**
 * Create a single all-additions hunk for newly created files, matching
 * FileWriteTool/UI.tsx createAddedFilePatch.
 */
export function createAddedFilePatch(content = '') {
  const text = String(content ?? '').replace(/\r\n/g, '\n')
  const lines = text.length === 0 ? [] : text.split('\n')
  if (text.endsWith('\n')) lines.pop()

  return {
    oldStart: 1,
    oldLines: 0,
    newStart: 1,
    newLines: lines.length,
    lines: lines.map(line => `+${line}`)
  }
}

/**
 * Build structured diff hunks from old/new text when no structuredPatch was supplied.
 */
export function createReplacePatch(oldText = '', newText = '', filePath = '') {
  const oldNormalized = String(oldText ?? '').replace(/\r\n/g, '\n')
  const newNormalized = String(newText ?? '').replace(/\r\n/g, '\n')
  const patch = structuredPatch(filePath || 'file', filePath || 'file', oldNormalized, newNormalized, '', '', { context: 3 })
  return patch.hunks || []
}

export function summarizeHunks(hunks = []) {
  let additions = 0
  let removals = 0
  for (const hunk of hunks || []) {
    for (const line of hunk.lines || []) {
      if (line.startsWith('+')) additions++
      else if (line.startsWith('-')) removals++
    }
  }
  return { additions, removals }
}

export function truncateHunks(hunks = [], maxLines = 50) {
  if (!maxLines || maxLines <= 0) return { hunks: hunks || [], omitted: 0 }
  let remaining = maxLines
  let omitted = 0
  const result = []

  for (const hunk of hunks || []) {
    const lines = hunk.lines || []
    if (remaining <= 0) {
      omitted += lines.length
      continue
    }
    if (lines.length <= remaining) {
      result.push(hunk)
      remaining -= lines.length
      continue
    }
    result.push({
      ...hunk,
      lines: lines.slice(0, remaining)
    })
    omitted += lines.length - remaining
    remaining = 0
  }

  return { hunks: result, omitted }
}

function parseHunkLines(hunk) {
  let oldLine = hunk.oldStart || 1
  let newLine = hunk.newStart || 1
  const items = []

  for (const raw of hunk.lines || []) {
    if (raw.startsWith('\\')) continue
    if (raw.startsWith('+')) {
      const code = normalizeLeadingTabs(raw.slice(1))
      items.push({ type: 'add', code, oldLine: null, newLine, lineNumber: newLine })
      newLine++
    } else if (raw.startsWith('-')) {
      const code = normalizeLeadingTabs(raw.slice(1))
      items.push({ type: 'remove', code, oldLine, newLine: null, lineNumber: oldLine })
      oldLine++
    } else {
      const code = normalizeLeadingTabs(raw.startsWith(' ') ? raw.slice(1) : raw)
      items.push({ type: 'nochange', code, oldLine, newLine, lineNumber: newLine })
      oldLine++
      newLine++
    }
  }

  return items
}

function computeWordDiffRanges(oldCode, newCode) {
  const totalLength = oldCode.length + newCode.length
  if (!totalLength) return null
  const parts = diffWordsWithSpace(oldCode, newCode, { ignoreCase: false })
  const changedLength = parts
    .filter(part => part.added || part.removed)
    .reduce((sum, part) => sum + part.value.length, 0)
  if (changedLength / totalLength > CHANGE_THRESHOLD) return null

  const removedRanges = []
  const addedRanges = []
  let oldPos = 0
  let newPos = 0

  for (const part of parts) {
    const len = part.value.length
    if (part.removed) {
      if (len > 0) removedRanges.push({ start: oldPos, end: oldPos + len })
      oldPos += len
    } else if (part.added) {
      if (len > 0) addedRanges.push({ start: newPos, end: newPos + len })
      newPos += len
    } else {
      oldPos += len
      newPos += len
    }
  }

  return { removedRanges, addedRanges }
}

function attachWordDiffRanges(items) {
  let i = 0
  while (i < items.length) {
    if (items[i].type !== 'remove') {
      i++
      continue
    }
    const removeStart = i
    while (i < items.length && items[i].type === 'remove') i++
    const addStart = i
    while (i < items.length && items[i].type === 'add') i++

    const removeCount = addStart - removeStart
    const addCount = i - addStart
    const pairCount = Math.min(removeCount, addCount)

    for (let k = 0; k < pairCount; k++) {
      const removeItem = items[removeStart + k]
      const addItem = items[addStart + k]
      const ranges = computeWordDiffRanges(removeItem.code, addItem.code)
      if (ranges) {
        removeItem.wordRanges = ranges.removedRanges
        addItem.wordRanges = ranges.addedRanges
      }
    }
  }
}

export function buildHunkRows(hunk, filePath = '', hunkIndex = 0) {
  const items = parseHunkLines(hunk)
  attachWordDiffRanges(items)

  // Highlight old-side and new-side streams separately so multi-line tokens stay intact.
  const oldSideIndices = []
  const oldSideLines = []
  const newSideIndices = []
  const newSideLines = []

  items.forEach((item, index) => {
    if (item.type !== 'add') {
      oldSideIndices.push(index)
      oldSideLines.push(item.code)
    }
    if (item.type !== 'remove') {
      newSideIndices.push(index)
      newSideLines.push(item.code)
    }
  })

  const highlightedOld = oldSideLines.length ? highlightLines(oldSideLines.join('\n'), filePath) : []
  const highlightedNew = newSideLines.length ? highlightLines(newSideLines.join('\n'), filePath) : []

  const htmlByIndex = new Array(items.length)
  oldSideIndices.forEach((itemIndex, sideIndex) => {
    if (items[itemIndex].type === 'remove') {
      htmlByIndex[itemIndex] = highlightedOld[sideIndex] ?? escapeHtml(items[itemIndex].code)
    }
  })
  newSideIndices.forEach((itemIndex, sideIndex) => {
    htmlByIndex[itemIndex] = highlightedNew[sideIndex] ?? escapeHtml(items[itemIndex].code)
  })

  return items.map((item, idx) => {
    let html = htmlByIndex[idx] ?? escapeHtml(item.code)
    if (item.wordRanges?.length) {
      const markClass = item.type === 'add' ? 'diff-word-added' : 'diff-word-removed'
      html = applyWordHighlightsToHtml(html, item.wordRanges, markClass)
    }
    const sigil = item.type === 'add' ? '+' : item.type === 'remove' ? '-' : ' '
    return {
      key: `${hunkIndex}-${idx}-${item.type}-${item.lineNumber}`,
      type: item.type,
      sigil,
      lineNumber: item.lineNumber,
      html: html || ' '
    }
  })
}
