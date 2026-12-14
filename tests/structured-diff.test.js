import test from 'node:test'
import assert from 'node:assert/strict'
import { applyRangesToHtml, applyWordHighlightsToHtml, highlightLines, resolveLanguage } from '../src/utils/codeHighlight.js'
import {
  buildContextRows,
  buildDiffBlocks,
  buildHunkRows,
  countLines,
  createAddedFilePatch,
  createReplacePatch,
  splitContentLines,
  summarizeHunks,
  truncateHunks
} from '../src/utils/structuredDiff.js'

test('resolveLanguage maps common extensions and filenames', () => {
  assert.equal(resolveLanguage('src/components/ToolCallCard.vue'), 'xml')
  assert.equal(resolveLanguage('src/utils/codeHighlight.js'), 'javascript')
  assert.equal(resolveLanguage('agent/desktop/worker.ts'), 'typescript')
  assert.equal(resolveLanguage('scripts/deploy.ps1'), 'powershell')
  assert.equal(resolveLanguage('Dockerfile'), 'dockerfile')
  assert.equal(resolveLanguage('unknown.xyzabc'), '')
})

test('highlightLines preserves multi-line spans across newlines', () => {
  const code = '/* line one\nline two */\nconst x = 1'
  const lines = highlightLines(code, 'demo.js')
  assert.equal(lines.length, 3)
  assert.ok(lines[0].includes('hljs-comment'))
  assert.ok(lines[1].includes('hljs-comment'))
  assert.ok(lines[2].includes('hljs-keyword'))
})

test('applyWordHighlightsToHtml wraps ranges without breaking span tags', () => {
  const html = '<span class="hljs-keyword">const</span> <span class="hljs-variable">oldName</span> = 1'
  const out = applyWordHighlightsToHtml(html, [{ start: 6, end: 13 }], 'diff-word-removed')
  assert.ok(out.includes('<mark class="diff-word-removed">oldName</mark>'))
  assert.ok(out.includes('<span class="hljs-keyword">const</span>'))
})

test('createAddedFilePatch and countLines handle trailing newlines', () => {
  const content = 'const a = 1\nconst b = 2\n'
  assert.equal(countLines(content), 2)
  const patch = createAddedFilePatch(content)
  assert.equal(patch.oldLines, 0)
  assert.equal(patch.newLines, 2)
  assert.deepEqual(patch.lines, ['+const a = 1', '+const b = 2'])
})

test('buildHunkRows generates syntax-highlighted diff rows with word-level marks', () => {
  const hunks = createReplacePatch(
    'function oldName(param) {\n  return param.oldValue\n}\n',
    'function newName(param) {\n  return param.newValue\n}\n',
    'demo.js'
  )
  assert.equal(hunks.length, 1)
  const stats = summarizeHunks(hunks)
  assert.equal(stats.additions, 2)
  assert.equal(stats.removals, 2)

  const rows = buildHunkRows(hunks[0], 'demo.js')
  const removed = rows.find(row => row.type === 'remove')
  const added = rows.find(row => row.type === 'add')
  assert.ok(removed)
  assert.ok(added)
  assert.equal(removed.sigil, '-')
  assert.equal(added.sigil, '+')
  assert.ok(removed.html.includes('hljs-keyword'))
  assert.ok(removed.html.includes('diff-word-removed'))
  assert.ok(added.html.includes('diff-word-added'))
})

test('truncateHunks caps rendered lines and reports omitted count', () => {
  const patch = createAddedFilePatch('a\nb\nc\nd\ne\n')
  const { hunks, omitted } = truncateHunks([patch], 3)
  assert.equal(hunks[0].lines.length, 3)
  assert.equal(omitted, 2)
})

test('buildDiffBlocks inserts unmodified-line gaps before, between, and after hunks', () => {
  const beforeLines = Array.from({ length: 40 }, (_, i) => `const line${i + 1} = ${i + 1}`)
  const afterLines = [...beforeLines]
  afterLines[9] = 'const line10 = 100'
  afterLines[29] = 'const line30 = 300'

  const before = `${beforeLines.join('\n')}\n`
  const after = `${afterLines.join('\n')}\n`
  const hunks = createReplacePatch(before, after, 'sample.js')
  const blocks = buildDiffBlocks(hunks, 'sample.js', after)

  const gaps = blocks.filter(block => block.type === 'gap')
  assert.equal(gaps.length, 3)
  assert.equal(gaps[0].position, 'top')
  assert.equal(gaps[0].startLine, 1)
  assert.equal(gaps[0].count, 6)
  assert.equal(gaps[1].position, 'middle')
  assert.equal(gaps[1].count, 13)
  assert.equal(gaps[2].position, 'bottom')
  assert.equal(gaps[2].count, 7)
  assert.equal(gaps[0].canExpand, true)

  const ctxRows = buildContextRows(splitContentLines(after), gaps[0].startLine, gaps[0].endLine, 'sample.js')
  assert.equal(ctxRows.length, 6)
  assert.equal(ctxRows[0].lineNumber, 1)
  assert.equal(ctxRows[0].code, 'const line1 = 1')
  assert.ok(ctxRows[0].html.includes('hljs-keyword'))
})

test('applyRangesToHtml highlights multiple search matches across nested tags', () => {
  const html = '<span class="hljs-keyword">const</span> <mark class="diff-word-added">fooBar</mark> = foo'
  const out = applyRangesToHtml(html, [
    { start: 6, end: 9, className: 'diff-search-match is-current' },
    { start: 15, end: 18, className: 'diff-search-match' }
  ])
  assert.ok(out.includes('<mark class="diff-search-match is-current">foo</mark>Bar'))
  assert.ok(out.includes('<mark class="diff-search-match">foo</mark>'))
})
