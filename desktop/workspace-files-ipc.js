import { open, readdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { gunzip } from 'node:zlib'
import { checkOfficeDocument, officeFormat, isArchive, listArchive } from './workspace-archive.js'
import { mediaType, streamMedia } from './workspace-media.js'

const MiB = 1024 * 1024
const textLimit = 8 * MiB
const imageLimit = 16 * MiB
const documentLimit = 64 * MiB
const decompress = promisify(gunzip)
const imageTypes = new Map(Object.entries({
  png: 'png', apng: 'apng', jpg: 'jpeg', jpeg: 'jpeg', jfif: 'jpeg', jpe: 'jpeg',
  gif: 'gif', webp: 'webp', bmp: 'bmp', ico: 'x-icon', avif: 'avif',
  svg: 'svg+xml', svgz: 'svg+xml'
}))
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })

async function resolveEntry(root, relativePath) {
  if (typeof relativePath !== 'string' || /[:\\\0]/.test(relativePath) ||
      path.isAbsolute(relativePath) || relativePath.split('/').includes('..')) {
    throw new Error('无效的文件路径')
  }
  const target = await realpath(path.join(root, relativePath))
  const relative = path.relative(root, target)
  if (relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error('路径超出工作目录')
  }
  return target
}

export async function listDirectory(root, relativePath) {
  const directory = await resolveEntry(root, relativePath)
  const entries = await readdir(directory, { withFileTypes: true })
  const result = []
  for (const entry of entries) {
    let directory = entry.isDirectory()
    let blocked = false
    if (entry.isSymbolicLink()) {
      try {
        const child = relativePath ? relativePath + '/' + entry.name : entry.name
        directory = (await stat(await resolveEntry(root, child))).isDirectory()
      } catch {
        blocked = true
      }
    }
    result.push({ name: entry.name, directory, blocked })
  }
  return result.sort((a, b) => Number(b.directory) - Number(a.directory) || collator.compare(a.name, b.name))
}

async function readBytes(root, relativePath, limit) {
  const target = await resolveEntry(root, relativePath)
  if (!(await stat(target)).isFile()) throw new Error('只能预览普通文件')
  const handle = await open(target, 'r')
  try {
    const { size } = await handle.stat()
    if (size > limit) throw new Error(`文件超过 ${limit / 1024 / 1024} MiB，无法预览`)
    const buffer = Buffer.alloc(size)
    let offset = 0
    while (offset < size) {
      const { bytesRead } = await handle.read(buffer, offset, size - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    return buffer.subarray(0, offset)
  } finally {
    await handle.close()
  }
}

async function readCompressed(root, relativePath, limit) {
  const buffer = await readBytes(root, relativePath, limit)
  try {
    return await decompress(buffer, { maxOutputLength: limit })
  } catch (error) {
    if (error.code === 'ERR_BUFFER_TOO_LARGE') throw new Error(`解压后超过 ${limit / MiB} MiB，无法预览`)
    throw new Error('压缩文件损坏或格式不正确')
  }
}

export async function readText(root, relativePath) {
  const compressed = /\.gz$/i.test(relativePath)
  const buffer = compressed
    ? await readCompressed(root, relativePath, textLimit)
    : await readBytes(root, relativePath, textLimit)
  const bom = buffer.subarray(0, 2).toString('hex')
  const encoding = bom === 'fffe' ? 'utf-16le' : bom === 'feff' ? 'utf-16be' : 'utf-8'
  // 只为常见文本类型尝试 Windows 中文编码，避免将任意二进制文件当作文本。
  const legacy = /\.(csv|tsv|txt|log|ini|conf|cfg|srt|ass|lrc|sql|bat|cmd|md|html?|xml|jsonl?)(\.gz)?$/i.test(relativePath)
  const encodings = legacy && encoding === 'utf-8' ? ['utf-8', 'gb18030'] : [encoding]
  for (const charset of encodings) {
    let text
    try {
      text = new TextDecoder(charset, { fatal: true }).decode(buffer)
    } catch {
      continue
    }
    if (/[\x00-\x08\x0e-\x1a]/.test(text)) throw new Error('无法预览二进制文件')
    return text
  }
  throw new Error('无法预览二进制文件或不支持的编码')
}

export async function readPreview(root, relativePath, mediaUrl) {
  const ext = path.extname(relativePath).toLowerCase().slice(1)
  if (ext === 'csv' || ext === 'tsv') return { kind: ext, data: await readText(root, relativePath) }
  const format = officeFormat(ext)
  if (format) {
    const data = await readBytes(root, relativePath, documentLimit)
    await checkOfficeDocument(data, format)
    return { kind: format.kind, data }
  }
  const type = mediaType(ext)
  if (type || isArchive(relativePath)) {
    const target = await resolveEntry(root, relativePath)
    if (!(await stat(target)).isFile()) throw new Error('只能预览普通文件')
    if (type) return { kind: type.split('/')[0], data: mediaUrl }
    return { kind: 'archive', data: await listArchive(target) }
  }
  if (ext === 'pdf') return { kind: 'pdf', data: await readBytes(root, relativePath, documentLimit) }
  if (/^(ttf|otf|woff2?)$/.test(ext)) return { kind: 'font', data: await readBytes(root, relativePath, 32 * MiB) }
  if (imageTypes.has(ext)) {
    const mime = imageTypes.get(ext)
    const bytes = ext === 'svgz'
      ? await readCompressed(root, relativePath, imageLimit)
      : await readBytes(root, relativePath, imageLimit)
    return { kind: 'image', data: `data:image/${mime};base64,${bytes.toString('base64')}` }
  }
  if (ext === 'ipynb') return { kind: 'notebook', data: await readText(root, relativePath) }
  const kind = /^(md|mdx|markdown|mdown|mkd)$/.test(ext) ? 'markdown' : 'text'
  return { kind, data: await readText(root, relativePath) }
}

export function registerWorkspaceFilesIpc(ipcMain, authorizeWorkspace, shell) {
  const playback = new Map()
  const register = (channel, operation) => {
    ipcMain.handle(channel, async (event, payload) => {
      if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) throw new Error('无权访问工作区')
      try {
        const root = authorizeWorkspace(event.sender.id, payload?.workspace)
        return await operation(root, payload?.relativePath, event.sender.id)
      } catch (error) {
        if (['EACCES', 'EPERM'].includes(error.code)) throw new Error('没有读取权限')
        if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw new Error('文件或目录已不存在')
        if (error.code) throw new Error('读取失败，请刷新重试')
        throw error
      }
    })
  }
  register('workspace-files:list', listDirectory)
  register('workspace-files:read', readText)
  register('workspace-files:preview', (root, relativePath, senderId) => {
    playback.delete(senderId)
    const type = mediaType(path.extname(relativePath).slice(1).toLowerCase())
    if (!type) return readPreview(root, relativePath)
    const url = 'efrex-media://local/' + randomUUID()
    playback.set(senderId, { url, root, relativePath, type })
    return readPreview(root, relativePath, url)
  })
  register('workspace-files:reveal', async (root, relativePath) => {
    shell.showItemInFolder(await resolveEntry(root, relativePath))
  })

  return {
    clear: senderId => playback.delete(senderId),
    async handle(request) {
      for (const [senderId, item] of playback) {
        if (request.url !== item.url) continue
        try {
          const root = authorizeWorkspace(senderId, item.root)
          const target = await resolveEntry(root, item.relativePath)
          return await streamMedia(request, target, item.type)
        } catch {
          return new Response(null, { status: 403 })
        }
      }
      return new Response(null, { status: 404 })
    }
  }
}
