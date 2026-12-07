import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import type { ContentBlockParam, ImageBlockParam } from '@anthropic-ai/sdk/resources/messages.mjs'
import type { PastedContent } from '../config.js'
import { createImageMetadataText, maybeResizeAndDownsampleImageBlock } from '../imageResizer.js'
import { storeImages } from '../imageStore.js'
import { createUserMessage } from '../messages.js'
import { cleanImageAttachmentMetaText } from '../imagePastePortable.js'

const IMAGE_MIME_TYPES: Record<string, 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp'
}
const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const TEXT_EXTENSIONS = new Set([
  '.txt', '.md', '.json', '.jsonc', '.ts', '.tsx', '.js', '.jsx', '.vue', '.css',
  '.html', '.xml', '.yaml', '.yml', '.toml', '.py', '.java', '.go', '.rs', '.c',
  '.cpp', '.h', '.hpp', '.sh', '.ps1', '.sql', '.csv'
])

export type DesktopPastedImage = {
  data: string
  mediaType: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
  name?: string
}

export type PreparedDesktopAttachments = {
  prompt: string
  imageBlocks: ImageBlockParam[]
  imagePasteIds: number[]
  imageMetadataTexts: string[]
}

let nextImagePasteId = 1

export function resetImagePasteCounter(): void {
  nextImagePasteId = 1
}

export async function prepareAttachmentInput(
  text: string,
  attachments: string[],
  pastedImages: DesktopPastedImage[] = []
): Promise<PreparedDesktopAttachments> {
  const rawImages: Array<{ block: ImageBlockParam; sourcePath?: string }> = []
  const references: string[] = []
  const imageMetadataTexts: string[] = []
  const imagePasteIds: number[] = []

  for (const file of attachments) {
    const details = await stat(file)
    if (details.isDirectory()) {
      references.push(`工作目录：${file}`)
      continue
    }
    const extension = path.extname(file).toLowerCase()
    const mime = IMAGE_MIME_TYPES[extension]
    if (mime && details.size <= 10 * 1024 * 1024) {
      rawImages.push({
        block: {
          type: 'image',
          source: {
            type: 'base64',
            media_type: mime,
            data: (await readFile(file)).toString('base64')
          }
        },
        sourcePath: file
      })
    } else if (TEXT_EXTENSIONS.has(extension) && details.size <= 128 * 1024) {
      const content = await readFile(file, 'utf8')
      references.push(`已附加文件：${file}\n<file-content path="${file}">\n${content}\n</file-content>`)
    } else {
      references.push(`文件路径：${file}（内容未预读，可使用读取工具）`)
    }
  }

  const pastedContents: Record<number, PastedContent> = {}
  const validPastedImages = pastedImages.filter(
    img => img && typeof img.data === 'string' && img.data.length > 0 && ALLOWED_IMAGE_MIME_TYPES.has(img.mediaType)
  )
  for (const img of validPastedImages) {
    const pasteId = nextImagePasteId++
    imagePasteIds.push(pasteId)
    pastedContents[pasteId] = {
      id: pasteId,
      type: 'image',
      content: img.data,
      mediaType: img.mediaType,
      filename: img.name || 'Pasted image'
    }
  }

  const storedPaths = Object.keys(pastedContents).length
    ? await storeImages(pastedContents)
    : new Map<number, string>()

  for (const pasteId of imagePasteIds) {
    const item = pastedContents[pasteId]
    if (!item || item.type !== 'image') continue
    rawImages.push({
      block: {
        type: 'image',
        source: {
          type: 'base64',
          media_type: (item.mediaType || 'image/png') as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp',
          data: item.content
        }
      },
      sourcePath: storedPaths.get(pasteId)
    })
  }

  const imageBlocks: ImageBlockParam[] = []
  for (const { block, sourcePath } of rawImages) {
    const resized = await maybeResizeAndDownsampleImageBlock(block)
    imageBlocks.push(resized.block)
    const metadataText = resized.dimensions
      ? createImageMetadataText(resized.dimensions, sourcePath)
      : sourcePath
        ? `[Image: source: ${sourcePath}]`
        : null
    if (metadataText) imageMetadataTexts.push(metadataText)
  }

  const trimmedText = text.trim()
  const prompt = references.length
    ? (trimmedText ? `${text}\n\n${references.join('\n\n')}` : references.join('\n\n'))
    : text
  return { prompt, imageBlocks, imagePasteIds, imageMetadataTexts }
}

export function createImageMetadataMessage(imageMetadataTexts: string[]) {
  if (!imageMetadataTexts.length) return null
  return createUserMessage({
    content: imageMetadataTexts.map(text => ({ type: 'text' as const, text })),
    isMeta: true
  })
}

export function cleanResumedUserText(text: string): string {
  return cleanImageAttachmentMetaText(text)
}

export function extractDisplayImagesFromBlocks(blocks: ContentBlockParam[]) {
  return blocks
    .filter((block): block is ImageBlockParam => block.type === 'image' && block.source?.type === 'base64')
    .map((block, index) => ({
      name: `图片 ${index + 1}`,
      mediaType: block.source.type === 'base64' ? block.source.media_type : 'image/png',
      dataUrl: block.source.type === 'base64' ? `data:${block.source.media_type};base64,${block.source.data}` : ''
    }))
    .filter(img => img.dataUrl)
}
