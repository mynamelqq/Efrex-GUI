const IMAGE_EXTENSIONS = /\.(png|jpe?g|gif|webp)$/i
export const SUPPORTED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024

export const getNameFromPath = filePath =>
  String(filePath || '').split(/[\\/]/).filter(Boolean).pop() || String(filePath || '')

const stripOuterQuotes = value => {
  if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
    return value.slice(1, -1)
  }
  return value
}

export const isImageFilePath = value => IMAGE_EXTENSIONS.test(stripOuterQuotes(String(value || '').trim()))

export const normalizeImageMime = mime => {
  if (mime === 'image/jpg') return 'image/jpeg'
  return SUPPORTED_IMAGE_MIMES.has(mime) ? mime : 'image/png'
}

export const parsePastedImagePaths = rawText => {
  if (!rawText || !rawText.trim()) return null
  const parts = rawText
    .split(/ (?=\/|[A-Za-z]:\\)/)
    .flatMap(part => part.split(/\r?\n/))
    .map(part => stripOuterQuotes(part.trim()))
    .filter(Boolean)
  if (!parts.length) return null
  const imagePaths = parts.filter(part => isImageFilePath(part))
  if (!imagePaths.length) return null
  const nonImageParts = parts.filter(part => !isImageFilePath(part))
  return { imagePaths, remainingText: nonImageParts.join('\n') }
}

const readBlobAsDataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result || ''))
  reader.onerror = () => reject(reader.error || new Error('读取图片失败'))
  reader.readAsDataURL(blob)
})

export const convertImageBlobToPngDataUrl = async blob => {
  const dataUrl = await readBlobAsDataUrl(blob)
  if (SUPPORTED_IMAGE_MIMES.has(blob.type)) {
    const mediaType = normalizeImageMime(blob.type)
    const base64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : ''
    return { dataUrl, base64, mediaType }
  }
  const image = await new Promise((resolve, reject) => {
    const el = new Image()
    el.onload = () => resolve(el)
    el.onerror = () => reject(new Error('无法解析剪贴板图片'))
    el.src = dataUrl
  })
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth || image.width
  canvas.height = image.naturalHeight || image.height
  canvas.getContext('2d')?.drawImage(image, 0, 0)
  const pngUrl = canvas.toDataURL('image/png')
  return {
    dataUrl: pngUrl,
    base64: pngUrl.slice(pngUrl.indexOf(',') + 1),
    mediaType: 'image/png'
  }
}

export const insertAtSelection = (textarea, currentValue, text) => {
  if (!text) return currentValue
  const start = textarea?.selectionStart ?? currentValue.length
  const end = textarea?.selectionEnd ?? currentValue.length
  return `${currentValue.slice(0, start)}${text}${currentValue.slice(end)}`
}
