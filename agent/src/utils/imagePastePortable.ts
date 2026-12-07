import { readFileSync, statSync } from 'node:fs'
import { basename, extname, resolve } from 'node:path'

const IMAGE_MIME_TYPES: Record<string, 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp'
}
const ALLOWED_IMAGE_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])

export const MAX_DESKTOP_IMAGE_FILE_BYTES = 10 * 1024 * 1024
export const MAX_DESKTOP_PASTED_IMAGES = 20
const MAX_PASTED_IMAGE_BASE64_LENGTH = 20 * 1024 * 1024

export type DesktopAttachmentMeta =
  | {
      path: string
      name: string
      isImage: true
      mediaType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
      dataUrl: string
    }
  | {
      path: string
      name: string
      isImage: false
    }

export type ValidatedDesktopPastedImage = {
  data: string
  mediaType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
  name: string
}

export function readDesktopImageFileMeta(resolvedPath: string): DesktopAttachmentMeta | null {
  const ext = extname(resolvedPath).toLowerCase()
  const mediaType = IMAGE_MIME_TYPES[ext]
  if (!mediaType) return null
  try {
    const details = statSync(resolvedPath)
    if (!details.isFile() || details.size > MAX_DESKTOP_IMAGE_FILE_BYTES) return null
    const base64 = readFileSync(resolvedPath).toString('base64')
    return {
      path: resolvedPath,
      name: basename(resolvedPath),
      isImage: true,
      mediaType,
      dataUrl: `data:${mediaType};base64,${base64}`
    }
  } catch {
    return null
  }
}

export function inspectDesktopAttachmentPath(rawPath: string): DesktopAttachmentMeta | null {
  if (typeof rawPath !== 'string' || !rawPath.trim()) return null
  const resolvedPath = resolve(rawPath.trim())
  try {
    const details = statSync(resolvedPath)
    if (!details.isFile()) return null
  } catch {
    return null
  }
  const imageMeta = readDesktopImageFileMeta(resolvedPath)
  if (imageMeta) return imageMeta
  return {
    path: resolvedPath,
    name: basename(resolvedPath),
    isImage: false
  }
}

export function validateDesktopPastedImages(images: unknown): ValidatedDesktopPastedImage[] {
  if (!Array.isArray(images)) return []
  if (images.length > MAX_DESKTOP_PASTED_IMAGES) {
    throw new Error(`单次最多发送 ${MAX_DESKTOP_PASTED_IMAGES} 张图片`)
  }
  return images.map(item => {
    if (!item || typeof item !== 'object') throw new Error('无效的图片数据')
    const record = item as Record<string, unknown>
    if (typeof record.mediaType !== 'string' || !ALLOWED_IMAGE_MEDIA_TYPES.has(record.mediaType)) {
      throw new Error('不支持的图片格式')
    }
    if (
      typeof record.data !== 'string'
      || !record.data.length
      || record.data.length > MAX_PASTED_IMAGE_BASE64_LENGTH
    ) {
      throw new Error('图片体积超出限制')
    }
    return {
      data: record.data,
      mediaType: record.mediaType as ValidatedDesktopPastedImage['mediaType'],
      name: typeof record.name === 'string' ? record.name.slice(0, 120) : '剪贴板图片.png'
    }
  })
}

export function cleanImageAttachmentMetaText(text: string): string {
  if (!text) return ''
  return text
    .replace(/\n\n已附加图片：[^\n]+/g, '')
    .replace(/^已附加图片：[^\n]+\n*/g, '')
    .replace(/\n\n\[Image:?\s+[^\]]+\]/g, '')
    .replace(/^\[Image:?\s+[^\]]+\]\n*/g, '')
    .trim()
}
