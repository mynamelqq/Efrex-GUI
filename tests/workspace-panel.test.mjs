import test from 'node:test'
import assert from 'node:assert/strict'
import { reactive, ref, nextTick, effectScope } from 'vue'
import { useChatWorkspaces } from '../src/composables/useChatWorkspaces.js'

test('工作区按会话隔离，同目录、首页和快照切换不影响标签', async t => {
  const scope = effectScope()
  t.after(() => scope.stop())
  const entries = reactive(new Map(['home', 'A', 'B'].map(key => [key, { workspace: 'shared' }])))
  const selectedKey = ref('A')
  const { currentPanel, panels } = scope.run(() => useChatWorkspaces({ entries, selectedKey }))
  const first = currentPanel.value
  first.open = true
  first.split = 0
  first.tabs.push({ type: 'terminal', id: 'term' })
  first.activeTabId = 'term'
  first.files.expandedPaths.add('src')
  first.files.scrollPositions.set('src/file', { top: 20 })
  selectedKey.value = 'B'
  assert.equal(currentPanel.value.open, false)
  assert.equal(currentPanel.value.split, 0.5)
  assert.equal(currentPanel.value.activeTabId, '')
  assert.equal(currentPanel.value.files.expandedPaths.has('src'), false)
  assert.equal(currentPanel.value.files.scrollPositions.size, 0)
  selectedKey.value = 'home'
  assert.equal(panels.value.length, 2)
  entries.set('A', { workspace: 'shared', messages: [] })
  selectedKey.value = 'A'
  assert.equal(currentPanel.value, first)
  assert.equal(currentPanel.value.activeTabId, 'term')
  assert.equal(currentPanel.value.files.scrollPositions.get('src/file').top, 20)
  selectedKey.value = 'B'
  entries.delete('A')
  await nextTick()
  assert.deepEqual(panels.value.map(panel => panel.key), ['B'])
})
