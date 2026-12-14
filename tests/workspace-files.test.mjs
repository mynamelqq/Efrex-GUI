import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { readText, listDirectory, registerWorkspaceFilesIpc } from '../desktop/workspace-files-ipc.js'

async function fixture(t) {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), 'efrex-files-')))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const root = path.join(dir, 'workspace')
  await mkdir(root)
  return root
}

test('只列一层，包括隐藏目录，文件按数字顺序排列', async t => {
  const root = await fixture(t)
  await mkdir(path.join(root, '.git'))
  await writeFile(path.join(root, '.git', 'config'), 'test')
  for (const name of ['a10', 'a2']) await writeFile(path.join(root, name), '')
  assert.deepEqual((await listDirectory(root, '')).map(entry => entry.name), ['.git', 'a2', 'a10'])
  assert.equal((await listDirectory(root, '.git'))[0].name, 'config')
})

test('UTF-8、UTF-16、空文件、二进制及大小边界', async t => {
  const root = await fixture(t)
  const read = async bytes => {
    await writeFile(path.join(root, 'file'), bytes)
    return readText(root, 'file')
  }
  assert.equal(await read(''), '')
  assert.equal(await read('示例'), '示例')
  const le = Buffer.from('\ufeff示例', 'utf16le')
  assert.equal(await read(le), '示例')
  assert.equal(await read(le.swap16()), '示例')
  await assert.rejects(read('abc\0def'), /二进制/)
  await assert.rejects(read(Buffer.from([0xff])), /编码/)
  const limit = 2 * 1024 * 1024
  assert.equal((await read(Buffer.alloc(limit, 65))).length, limit)
  await assert.rejects(read(Buffer.alloc(limit + 1)), /2 MiB/)
})

test('拒绝绝对路径、父级、外部链接和目录联接', async t => {
  const root = await fixture(t)
  const outside = path.join(root, '..', 'external')
  await mkdir(outside)
  await writeFile(path.join(outside, 'note'), 'outside')
  await symlink(outside, path.join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir')
  for (const name of ['../external/note', '..\\external\\note', '/file', 'C:/file', 'file:stream', 'link/note']) {
    await assert.rejects(readText(root, name), /路径/)
  }
  await assert.rejects(listDirectory(root, 'link'), /路径/)
  assert.equal((await listDirectory(root, ''))[0].blocked, true)
})

test('文件 IPC 只允许主框架和已授权的工作目录', async () => {
  const handlers = new Map()
  registerWorkspaceFilesIpc({ handle: (key, fn) => handlers.set(key, fn) }, (id, workspace) => {
    assert.equal(id, 5)
    assert.equal(workspace, 'test')
    throw new Error('未授权')
  })
  const sender = { mainFrame: {}, id: 5 }
  for (const fn of handlers.values()) {
    await assert.rejects(fn({ sender, senderFrame: {} }), /无权/)
    await assert.rejects(fn({ sender, senderFrame: sender.mainFrame }, { workspace: 'test' }), /未授权/)
  }
})
