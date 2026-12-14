import { open, readdir, realpath, stat } from 'node:fs/promises'
import path from 'node:path'

const maxBytes = 2 * 1024 * 1024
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

export async function readText(root, relativePath) {
  const target = await resolveEntry(root, relativePath)
  if (!(await stat(target)).isFile()) throw new Error('只能预览普通文件')
  const handle = await open(target, 'r')
  try {
    const { size } = await handle.stat()
    if (size > maxBytes) throw new Error('文件超过 2 MiB，无法预览')
    const buffer = Buffer.alloc(size)
    let offset = 0
    while (offset < size) {
      const { bytesRead } = await handle.read(buffer, offset, size - offset, offset)
      if (!bytesRead) break
      offset += bytesRead
    }
    const bom = buffer.subarray(0, 2).toString('hex')
    const encoding = bom === 'fffe' ? 'utf-16le' : bom === 'feff' ? 'utf-16be' : 'utf-8'
    let text
    try {
      text = new TextDecoder(encoding, { fatal: true }).decode(buffer.subarray(0, offset))
    } catch {
      throw new Error('无法预览二进制文件或不支持的编码')
    }
    if (/[\x00-\x08\x0e-\x1a]/.test(text)) throw new Error('无法预览二进制文件')
    return text
  } finally {
    await handle.close()
  }
}

export function registerWorkspaceFilesIpc(ipcMain, authorizeWorkspace) {
  const register = (channel, operation) => {
    ipcMain.handle(channel, async (event, payload) => {
      if (!event.senderFrame || event.senderFrame !== event.sender.mainFrame) throw new Error('无权访问工作区')
      try {
        const root = authorizeWorkspace(event.sender.id, payload?.workspace)
        return await operation(root, payload?.relativePath)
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
}
