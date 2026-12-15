import assert from 'node:assert/strict'
import test from 'node:test'
import { renderMarkdown } from '../src/markdown.js'
import { workspaceLinkPath } from '../src/utils/workspace.js'

test('Markdown links support escaped delimiters without changing code or unsafe URLs', () => {
  const escaped = String.raw`[Material Icon Theme]\(https\://www\.npmjs.com/package/material-icon-theme\)`
  assert.ok(renderMarkdown(escaped).includes('<a href="https://www.npmjs.com/package/material-icon-theme">Material Icon Theme</a>'))
  assert.ok(!renderMarkdown('`' + escaped + '`').includes('<a '))
  assert.ok(!renderMarkdown(String.raw`[x]\(javascript:alert\)`).includes('<a '))
})

test('file links resolve inside the current workspace', () => {
  const resolve = href => workspaceLinkPath(href, 'E:\\efrex')
  assert.equal(resolve('./src/%E6%96%87%20%E4%BB%B6.vue#L12'), 'src/文 件.vue')
  assert.equal(resolve('e:%5Cefrex%5Csrc%5CApp.vue'), 'src/App.vue')
  assert.equal(workspaceLinkPath('/project/src/App.vue', '/project'), 'src/App.vue')
  for (const href of ['E:/efrex-other/App.vue', '%2e%2e/file', 'src/../file', 'file:///tmp/a', 'bad%xx', '#heading']) {
    assert.equal(resolve(href), '')
  }
})
