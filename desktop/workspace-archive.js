import { execFile } from 'node:child_process'
import path from 'node:path'
import { promisify } from 'node:util'
import { fromBufferPromise } from 'yauzl'

// 每组共享预览组件，校验仍按实际文件格式进行。
const officeFormats = new Map()
function registerFormat(extensions, kind, part) {
  for (const ext of extensions) officeFormats.set(ext, { kind, part })
}
registerFormat(['docx', 'docm', 'dotx', 'dotm'], 'docx', 'word/document.xml')
registerFormat(['xlsx', 'xlsm', 'xltx', 'xltm'], 'xlsx', 'xl/workbook.xml')
registerFormat(['xlsb'], 'xlsx', 'xl/workbook.bin')
registerFormat(['ods'], 'xlsx', 'content.xml')
registerFormat(['xls'], 'xlsx', null)
registerFormat(['pptx'], 'pptx', 'ppt/presentation.xml')

export const officeFormat = ext => officeFormats.get(ext)

// 在交给渲染器前检查 Office 包目录，限制声明的解压体积。
export async function checkOfficeDocument(data, format) {
  if (!format.part) {
    // 旧版 Excel 使用 OLE 容器，早期版本也有直接保存的 BIFF 文件。
    const ole = data.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1'
    const biff = data[0] === 9 && [0, 2, 4, 8].includes(data[1])
    if (!ole && !biff) throw new Error('文件内容与 Excel 格式不匹配')
    return
  }
  const archive = await fromBufferPromise(data).catch(() => null)
  if (!archive) throw new Error('文档已加密或格式不正确')
  let size = 0
  let found = false
  try {
    if (archive.entryCount > 20000) throw new Error('文档包含过多资源，无法预览')
    for await (const item of archive.eachEntry()) {
      if (item.isEncrypted()) throw new Error('无法预览加密文档')
      size += item.uncompressedSize
      if (size > 256 * 1024 * 1024) throw new Error('文档解压后超过 256 MiB，无法预览')
      if (item.fileName === format.part) found = true
    }
  } finally {
    archive.close()
  }
  if (!found) throw new Error('文件内容与文档格式不匹配')
}

const run = promisify(execFile)
const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/tar'

export const isArchive = name => /\.(zip|7z|rar|tar|tgz|tbz2?|txz|tzst|tar\.(gz|bz2|xz|zst)|jar|war|aar|apk|apks|xapk|whl|vsix|epub|cbz|cbr)$/i.test(name)

export async function listArchive(target) {
  // 只列出条目，压缩包内的路径不参与工作区路径解析。
  let stdout
  try {
    const result = await run(tar, ['-tf', target], {
      windowsHide: true,
      timeout: 15000,
      maxBuffer: 4 * 1024 * 1024
    })
    stdout = result.stdout
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('未找到系统归档工具 tar')
    if (error.killed || error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') throw new Error('压缩包目录过大或读取超时')
    throw new Error('无法读取压缩包，文件可能损坏、加密或格式不受支持')
  }
  const entries = stdout.split(/\r?\n/).map(name => name.replace(/^(\.\/)+/, '')).filter(Boolean)
  if (entries.length > 50000) throw new Error('压缩包条目超过 50,000 个，无法预览')
  return entries
}
