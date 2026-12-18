import { cleanImageAttachmentMetaText } from './imagePastePortable.js'
import { parseCommandUserText } from './commandTextPortable.js'
import type { TurnDurationEntry } from '../types/logs.js'

const cleanResumedUserText = cleanImageAttachmentMetaText
const textOf = (entry: any): string => typeof entry.message?.content === 'string'
  ? entry.message.content
  : (entry.message?.content || []).filter((block: any) => block.type === 'text').map((block: any) => block.text || '').join('')
const extractDisplayImagesFromBlocks = (blocks: any[]) => blocks
  .filter(block => block.type === 'image' && block.source?.type === 'base64')
  .map((block, index) => ({ name: `图片 ${index + 1}`, mediaType: block.source.media_type, dataUrl: `data:${block.source.media_type};base64,${block.source.data}` }))

const parseTimestamp = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return undefined
}

/** Pure transcript-to-desktop projection; no runtime, cwd or module state. */
export function projectDesktopMessages(records: any[], timings = new Map<string, TurnDurationEntry>()) {
  const displayMessages: Array<Record<string, any>> = []
  const toolsById = new Map<string, Record<string, unknown>>()
  const selectedIds = new Set(records.map(record => record.uuid))
  let legacyUser: Record<string, any> | undefined
  let startedAt = NaN
  for (const message of records) {
    if (message.type === 'system' && message.subtype === 'compact_boundary') {
      displayMessages.push({ role: 'compact', manual: message.compactMetadata?.trigger === 'manual' })
      continue
    }
    if (message.type !== 'user' && message.type !== 'assistant') continue
    if (message.isMeta || message.isVisibleInTranscriptOnly || message.isCompactSummary) continue
    const blocks = Array.isArray(message.message?.content) ? message.message.content : []
    if (message.type === 'user') {
      for (const block of blocks) {
        if (block.type !== 'tool_result') continue//工具结果
        const result = typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? '')
        const tool = toolsById.get(block.tool_use_id)
        if (tool) {
          tool.result = result
          if (message.desktopPlanReview?.toolUseId === block.tool_use_id) tool.planReview = message.desktopPlanReview
          if (message.toolUseResult != null) tool.toolUseResult = message.toolUseResult
          tool.status = block.is_error ? 'error' : 'done'
        } else {
          displayMessages.push({
            role: 'tool',
            name: '工具结果',
            result,
            ...(message.toolUseResult != null ? { toolUseResult: message.toolUseResult } : {}),
            status: block.is_error ? 'error' : 'done',
            expanded: false
          })
        }
      }
      if (blocks.some(block => block.type === 'tool_result')) continue
      const parsed = parseCommandUserText(cleanResumedUserText(textOf(message) || ''))
      const content = parsed.text
      const images = extractDisplayImagesFromBlocks(blocks)
      if (content || images.length) {
        const user: Record<string, any> = {
          role: 'user',
          content,
          images,
          ...(parsed.skills.length ? { skills: parsed.skills } : {})
        }
        const timing = timings.get(message.uuid)
        if (timing && (!message.desktopRunId || timing.runId === message.desktopRunId) &&
          (!timing.lastAssistantUuid || selectedIds.has(timing.lastAssistantUuid))) {
          const { startedAt, endedAt, durationMs, status } = timing
          user.turnTiming = { startedAt, endedAt, durationMs, status }
        }
        startedAt = Date.parse(message.timestamp)
        const userCreatedAt = parseTimestamp(message.timestamp) ?? user.turnTiming?.startedAt
        if (userCreatedAt !== undefined) user.createdAt = userCreatedAt
        legacyUser = !timing && !message.desktopRunId && Number.isFinite(startedAt) ? user : undefined
        displayMessages.push(user)
      }
      continue
    }
    const content = textOf(message)
    const assistantCreatedAt = parseTimestamp(message.timestamp)
    // 旧记录只用同一轮最后的文本回复估算，工具请求不能当作结束时间。
    if (legacyUser) {
      const endedAt = Date.parse(message.timestamp)
      if (content && endedAt > startedAt && !blocks.some(block => block.type === 'tool_use')) {
        legacyUser.turnTiming = { startedAt, endedAt, durationMs: endedAt - startedAt, status: 'done', estimated: true }
      } else {
        delete legacyUser.turnTiming
      }
    }
    const reasoning = blocks.filter(block => block.type === 'thinking').map(block => block.thinking || '').join('')
    if (content || reasoning) {
      displayMessages.push({
        role: 'assistant',
        content,
        reasoning,
        usage: message.message?.usage,
        sourceUuid: message.uuid,
        ...(assistantCreatedAt !== undefined ? { createdAt: assistantCreatedAt } : {})
      })
    }
    for (const block of blocks) {
      if (block.type !== 'tool_use') continue//工具使用
      const tool = {
        role: 'tool',
        id: block.id,
        name: block.name,
        input: block.input,
        result: '',
        status: 'running',
        expanded: false,
        sourceUuid: message.uuid,
        ...(assistantCreatedAt !== undefined ? { createdAt: assistantCreatedAt } : {})
      }
      displayMessages.push(tool)
      toolsById.set(block.id, tool)
    }
  }
  for (const tool of toolsById.values()) {
    if (tool.status === 'running') tool.status = 'cancelled'
  }
  return displayMessages
}
