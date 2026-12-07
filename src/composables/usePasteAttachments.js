import { ref } from 'vue'
import {
  buildSendAttachmentPayload,
  collectFilesFromList,
  createAttachmentFromMeta,
  createInlineImageAttachment,
  createInlineImageFromMeta,
  enrichPickedPaths,
  mergeAttachments
} from '../utils/attachments.js'
import { insertAtSelection, parsePastedImagePaths } from '../utils/imagePaste.js'

const extractPastePayload = async event => {
  const clipboardData = event?.clipboardData
  if (!clipboardData) return { handled: false, items: [], remainingText: '' }

  // Capture clipboard data synchronously before any await
  const fileList = []
  if (clipboardData.files?.length) {
    fileList.push(...Array.from(clipboardData.files))
  } else if (clipboardData.items?.length) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === 'file') {
        const file = item.getAsFile()
        if (file) fileList.push(file)
      }
    }
  }
  const plainText = clipboardData.getData('text/plain') || ''

  if (fileList.length) {
    event.preventDefault()
    const items = await collectFilesFromList(fileList)
    return items.length
      ? { handled: true, items, remainingText: '' }
      : { handled: true, items: [], remainingText: plainText }
  }

  if (plainText) {
    const parsed = parsePastedImagePaths(plainText)
    if (parsed?.imagePaths?.length && window.fileDialog?.authorizePastedPaths) {
      event.preventDefault()
      const authorized = (await window.fileDialog.authorizePastedPaths(parsed.imagePaths))
        .filter(meta => meta?.isImage && meta.dataUrl)
        .map(createInlineImageFromMeta)
        .filter(Boolean)
      return authorized.length
        ? { handled: true, items: authorized, remainingText: parsed.remainingText }
        : { handled: true, items: [], remainingText: plainText }
    }
    return { handled: false, items: [], remainingText: '' }
  }

  if (window.fileDialog?.readClipboard) {
    event.preventDefault()
    const nativeItem = await window.fileDialog.readClipboard()
    if (nativeItem?.kind === 'image' && nativeItem.base64) {
      return {
        handled: true,
        items: [createInlineImageAttachment(nativeItem)],
        remainingText: ''
      }
    }
    if (nativeItem?.kind === 'file' && nativeItem.file) {
      const item = createAttachmentFromMeta(nativeItem.file)
      if (item) return { handled: true, items: [item], remainingText: '' }
    }
  }

  return { handled: false, items: [], remainingText: '' }
}

export function usePasteAttachments({ isDisabled = () => false, itemsRef, getTarget = () => null } = {}) {
  const attachments = itemsRef || ref([])

  const commit = (target, additions) => {
    if (target) target.attachments = mergeAttachments(target.attachments, additions)
    else attachments.value = mergeAttachments(attachments.value, additions)
  }

  const addPickedPaths = async (paths, target = getTarget()) => {
    const additions = await enrichPickedPaths(paths)
    if (additions.length) commit(target, additions)
  }

  const reselectAttachment = async (item, target = getTarget()) => {
    const paths = await window.fileDialog?.pickFiles() || []
    if (!paths.length) return
    const replacements = await enrichPickedPaths(paths.slice(0, 1))
    if (!replacements.length) return
    const replace = attachments => attachments.map(existing => existing.id === item.id ? replacements[0] : existing)
    if (target) target.attachments = replace(target.attachments)
    else attachments.value = replace(attachments.value)
  }

  const handlePaste = async (event, getText, setText) => {
    if (isDisabled()) return
    const target = getTarget()
    const result = await extractPastePayload(event)
    if (!result.handled) return
    if (result.items.length) {
      commit(target, result.items)
    }
    if (result.remainingText && getText && setText) {
      if (target) target.draft = insertAtSelection(event.target, target.draft, result.remainingText)
      else setText(insertAtSelection(event.target, getText(), result.remainingText))
    }
  }

  const handleDrop = async event => {
    if (isDisabled()) return
    const target = getTarget()
    const files = Array.from(event?.dataTransfer?.files || [])
    if (!files.length) return
    const additions = await collectFilesFromList(files)
    if (additions.length) {
      commit(target, additions)
    }
  }

  const removeAttachment = id => {
    attachments.value = attachments.value.filter(item => item.id !== id)
  }

  const clearAttachments = () => {
    attachments.value = []
  }

  const buildPayload = () => buildSendAttachmentPayload(attachments.value)

  return {
    attachments,
    addPickedPaths,
    reselectAttachment,
    handlePaste,
    handleDrop,
    removeAttachment,
    clearAttachments,
    buildPayload
  }
}
