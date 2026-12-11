import test from 'node:test'
import assert from 'node:assert/strict'
import { realpathSync } from 'node:fs'
import { canonicalWorkspace, sessionKey } from '../desktop/session-manager.js'
import { uniqueWorkspaces, workspaceKey } from '../src/utils/workspace.js'

test('Windows 项目去重保留首条路径大小写并兼容分隔符', () => {
  assert.deepEqual(uniqueWorkspaces(['F:\\KOOK', 'f:/kook/', 'F:\\Other']), ['F:\\KOOK', 'F:\\Other'])
  assert.equal(workspaceKey('F:\\KOOK'), workspaceKey('f:/kook'))
  assert.deepEqual(uniqueWorkspaces(['/home/KOOK', '/home/kook']), ['/home/KOOK', '/home/kook'])
})

test('项目保留磁盘大小写，会话标识保持兼容', () => {
  const actual = realpathSync.native(process.cwd())
  assert.equal(canonicalWorkspace(process.cwd()), actual)
  assert.equal(sessionKey(process.cwd(), 'id'), JSON.stringify([
    process.platform === 'win32' ? actual.toLowerCase() : actual,
    'id'
  ]))
  if (process.platform === 'win32') {
    assert.equal(canonicalWorkspace(actual.toUpperCase()), actual)
    assert.equal(sessionKey(actual.toUpperCase(), 'id'), sessionKey(actual.toLowerCase(), 'id'))
  }
})
