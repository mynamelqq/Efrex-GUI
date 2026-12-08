import test from 'node:test'
import assert from 'node:assert/strict'
import { applyWordHighlightsToHtml, highlightLines, resolveLanguage } from '../src/utils/codeHighlight.js'
import { buildHunkRows, countLines, createAddedFilePatch, createReplacePatch, summarizeHunks, truncateHunks } from '../src/utils/structuredDiff.js'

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
