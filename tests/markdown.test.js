import test from 'node:test'
import assert from 'node:assert/strict'
import { renderMarkdown } from '../src/markdown.js'

test('assistant Markdown renders structure while escaping active content', () => {
  const html = renderMarkdown([
    '# 标题',
    '',
    '- 列表',
    '',
    '```ts',
    'const answer = 42',
    '```',
    '',
    '<script>alert(1)</script>',
    '',
    '[unsafe](javascript:alert(1))',
    '',
    '![remote image](https://example.com/tracker.png)'
  ].join('\n'))

  assert.match(html, /<h1>标题<\/h1>/)
  assert.match(html, /<ul>/)
  assert.match(html, /<pre>/)
  assert.doesNotMatch(html, /<script>/)
  assert.doesNotMatch(html, /href="javascript:/)
  assert.doesNotMatch(html, /<img/)
})
