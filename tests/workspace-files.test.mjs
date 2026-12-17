import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { createOfficeFixtures } from './office-fixtures.mjs'
import { execFileSync } from 'node:child_process'
import { readPreview, readText, listDirectory, registerWorkspaceFilesIpc } from '../desktop/workspace-files-ipc.js'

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
  const limit = 8 * 1024 * 1024
  assert.equal((await read(Buffer.alloc(limit, 65))).length, limit)
  await assert.rejects(read(Buffer.alloc(limit + 1)), /8 MiB/)
})

test('压缩文本、中文日志和 SVGZ 按解压后的大小限制读取', async t => {
  const root = await fixture(t)
  const gbk = Buffer.from('d6d0cec4', 'hex')
  await writeFile(path.join(root, 'app.log'), gbk)
  await writeFile(path.join(root, 'app.log.gz'), gzipSync(gbk))
  assert.equal((await readPreview(root, 'app.log')).data, '中文')
  assert.equal((await readPreview(root, 'app.log.gz')).data, '中文')
  await writeFile(path.join(root, 'huge.gz'), gzipSync(Buffer.alloc(8 * 1024 * 1024 + 1, 65)))
  await assert.rejects(readPreview(root, 'huge.gz'), /解压后超过 8 MiB/)
  await writeFile(path.join(root, 'invalid.gz'), 'oops')
  await assert.rejects(readPreview(root, 'invalid.gz'), /压缩文件/)
  await writeFile(path.join(root, 'sample.svgz'), gzipSync('<svg/>'))
  assert.equal((await readPreview(root, 'sample.svgz')).data, 'data:image/svg+xml;base64,PHN2Zy8+')
  for (const [name, mime] of [['photo.JFIF', 'jpeg'], ['anim.apng', 'apng']]) {
    await writeFile(path.join(root, name), Buffer.from([0, 255]))
    assert.equal((await readPreview(root, name)).data, 'data:image/' + mime + ';base64,AP8=')
  }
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

test('按文件类型读取预览，资源管理器只能定位工作区内的文件', async t => {
  const root = await fixture(t)
  await writeFile(path.join(root, 'note.MD'), '# Hello')
  await writeFile(path.join(root, 'image.png'), Buffer.from([0, 255]))
  assert.deepEqual(await readPreview(root, 'note.MD'), { kind: 'markdown', data: '# Hello' })
  assert.equal((await readPreview(root, 'image.png')).data, 'data:image/png;base64,AP8=')
  await assert.rejects(readPreview(root, '../outside.pdf'), /路径/)
  const handlers = new Map()
  const revealed = []
  registerWorkspaceFilesIpc({ handle: (key, fn) => handlers.set(key, fn) }, () => root, {
    showItemInFolder: target => revealed.push(target)
  })
  const sender = { mainFrame: {} }
  const reveal = relativePath => handlers.get('workspace-files:reveal')({ sender, senderFrame: sender.mainFrame }, { relativePath })
  await reveal('note.MD')
  await assert.rejects(reveal('../outside.pdf'), /路径/)
  assert.deepEqual(revealed, [path.join(root, 'note.MD')])
})

test('CSV 预览支持 UTF-8、UTF-16 和 GBK 中文', async t => {
  const root = await fixture(t)
  const data = '中文,001'
  for (const bytes of [Buffer.from(data), Buffer.from('\ufeff' + data, 'utf16le'), Buffer.from('d6d0cec42c303031', 'hex')]) {
    await writeFile(path.join(root, 'data.CSV'), bytes)
    assert.deepEqual(await readPreview(root, 'data.CSV'), { kind: 'csv', data })
  }
})

test('Office 预览校验文档类型和工作区边界', async t => {
  const root = await fixture(t)
  await createOfficeFixtures(root)
  assert.equal((await readPreview(root, 'notes.tsv')).kind, 'tsv')
  for (const file of ['legacy.xls', 'binary.xlsb', 'macros.xlsm', 'calc.ods']) {
    assert.equal((await readPreview(root, file)).kind, 'xlsx')
  }
  await writeFile(path.join(root, 'invalid.xls'), 'not a workbook')
  await assert.rejects(readPreview(root, 'invalid.xls'), /Excel/)
  for (const file of ['报告.pptx', 'note.docx', 'table.xlsx']) {
    const { kind, data } = await readPreview(root, file)
    assert.equal(kind, file.split('.')[1])
    assert.ok(data instanceof Uint8Array)
    await writeFile(path.join(root, 'wrong.xlsx'), data)
    if (kind !== 'xlsx') await assert.rejects(readPreview(root, 'wrong.xlsx'), /格式/)
  }
  await writeFile(path.join(root, 'empty.pptx'), '')
  await assert.rejects(readPreview(root, 'empty.pptx'), /格式/)
  await assert.rejects(readPreview(root, '../other.docx'), /路径/)
})

test('归档只读列出中文路径、拒绝损坏的压缩包', async t => {
  const root = await fixture(t)
  await mkdir(path.join(root, '资料'))
  await writeFile(path.join(root, '资料', '说明.md'), '# example')
  const formats = process.platform === 'win32' ? ['zip', '7z', 'tar'] : ['tar']
  for (const format of formats) {
    const name = 'sample.' + format
    execFileSync('tar', ['-acf', name, '资料'], { cwd: root, windowsHide: true })
    const result = await readPreview(root, name)
    assert.equal(result.kind, 'archive')
    assert.ok(result.data.includes('资料/说明.md'), JSON.stringify(result.data))
  }
  await writeFile(path.join(root, 'broken.zip'), 'bad archive')
  await assert.rejects(readPreview(root, 'broken.zip'), /压缩包/)
})

test('媒体按请求范围返回字节，切换文件后旧地址失效', async t => {
  const root = await fixture(t)
  await writeFile(path.join(root, '片段.mp4'), '0123456789')
  await writeFile(path.join(root, 'song.mp3'), 'audio')
  const handlers = new Map()
  const media = registerWorkspaceFilesIpc({ handle: (key, fn) => handlers.set(key, fn) }, () => root)
  const sender = { mainFrame: {}, id: 3 }
  const preview = relativePath => handlers.get('workspace-files:preview')({ sender, senderFrame: sender.mainFrame }, { relativePath })
  const video = await preview('片段.mp4')
  assert.equal(video.kind, 'video')
  const read = range => media.handle(new Request(video.data, { headers: { range } }))
  const chunk = await read('bytes=3-5')
  assert.equal(chunk.status, 206)
  assert.equal(chunk.headers.get('content-range'), 'bytes 3-5/10')
  assert.equal(chunk.headers.get('content-type'), 'video/mp4')
  assert.equal(await chunk.text(), '345')
  assert.equal(await (await read('bytes=-2')).text(), '89')
  assert.equal(await (await read('bytes=8-')).text(), '89')
  assert.equal((await read('bytes=20-')).status, 416)
  assert.equal((await preview('song.mp3')).kind, 'audio')
  assert.equal((await read('bytes=0-')).status, 404)
  await assert.rejects(preview('../outside.mp4'), /路径/)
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
