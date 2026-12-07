import {
  MAX_IMAGE_BYTES,
  convertImageBlobToPngDataUrl,
  getNameFromPath,
  isImageFilePath,
  normalizeImageMime
} from './imagePaste.js'

let attachmentSeed = 0
export const nextAttachmentId = () => `att-${Date.now()}-${++attachmentSeed}`

export const createAttachmentFromMeta = meta => {
  if (!meta) return null
  if (meta.isImage && meta.dataUrl) {
    return {
      id: nextAttachmentId(),
      kind: 'image',
      name: meta.name || getNameFromPath(meta.path),
      path: meta.path,
      dataUrl: meta.dataUrl,
      base64: null,
      mediaType: normalizeImageMime(meta.mediaType)
    }
  }
  return {
    id: nextAttachmentId(),
    kind: 'file',
    name: meta.name || getNameFromPath(meta.path),
    path: meta.path,
    dataUrl: '',
    base64: null,
    mediaType: ''
  }
}

export const createInlineImageAttachment = ({ name, dataUrl, base64, mediaType }) => ({
  id: nextAttachmentId(),
  kind: 'image',
  name: name || '剪贴板图片.png',
  path: null,
  dataUrl,
  base64,
  mediaType: normalizeImageMime(mediaType)
})

export const createInlineImageFromMeta = meta => createInlineImageAttachment({
  name: '粘贴的图片',
  dataUrl: meta.dataUrl,
  base64: meta.dataUrl?.split(',')[1],
  mediaType: meta.mediaType
})

export const enrichPickedPaths = async paths => {
  const items = []
  for (const filePath of paths || []) {
    if (isImageFilePath(filePath) && window.fileDialog?.readImagePreview) {
      const preview = await window.fileDialog.readImagePreview(filePath)
      if (preview?.dataUrl) {
        items.push(createAttachmentFromMeta(preview))
        continue
      }
    }
    items.push({
      id: nextAttachmentId(),
      kind: 'file',
      name: getNameFromPath(filePath),
      path: filePath,
      dataUrl: '',
      base64: null,
      mediaType: ''
    })
  }
  return items
}

export const mergeAttachments = (current, additions) => {
  const existingPaths = new Set(current.filter(item => item.path).map(item => item.path))
  const next = [...current]
  for (const item of additions || []) {
    if (!item) continue
    if (item.path && existingPaths.has(item.path)) {
      const index = next.findIndex(existing => existing.path === item.path)
      if (next[index]?.needsReauthorize || next[index]?.missing) next[index] = item
      continue
    }
    if (item.path) existingPaths.add(item.path)
    next.push(item)
  }
  return next
}

export const collectFilesFromList = async files => {
  const diskPaths = []
  const inlineImages = []

  for (const file of files || []) {
    if (!file) continue
    // 粘贴的图片可能只是聊天软件的临时文件；保存内容才能在重启后恢复。
    if ((file.type?.startsWith('image/') || isImageFilePath(file.name)) && file.size > 0 && file.size <= MAX_IMAGE_BYTES) {
      const converted = await convertImageBlobToPngDataUrl(file)
      if (converted.base64) {
        inlineImages.push(createInlineImageAttachment({
          name: '粘贴的图片',
          dataUrl: converted.dataUrl,
          base64: converted.base64,
          mediaType: converted.mediaType
        }))
        continue
      }
    }
    const diskPath = window.fileDialog?.getPathForFile?.(file) || ''
    if (diskPath) {
      diskPaths.push(diskPath)
      continue
    }
  }

  const authorized = diskPaths.length && window.fileDialog?.authorizePastedPaths
    ? (await window.fileDialog.authorizePastedPaths(diskPaths)).map(createAttachmentFromMeta).filter(Boolean)
    : []

  return [...authorized, ...inlineImages]
}

export const buildSendAttachmentPayload = items => {
  const attachments = []
  const images = []
  const displayImages = []

  for (const item of items || []) {
    if (!item) continue
    if (item.kind === 'image') {
      if (item.dataUrl) {
        displayImages.push({
          name: item.name || '图片',
          dataUrl: item.dataUrl,
          mediaType: item.mediaType || 'image/png'
        })
      }
      if (item.path) {
        attachments.push(item.path)
      } else if (item.base64) {
        images.push({
          data: item.base64,
          mediaType: item.mediaType || 'image/png',
          name: item.name || '剪贴板图片.png'
        })
      }
    } else if (item.path) {
      attachments.push(item.path)
    }
  }

  return { attachments, images, displayImages }
}
