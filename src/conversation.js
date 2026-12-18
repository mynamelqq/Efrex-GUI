const emptyStep = () => ({ reasoning: '', content: '', tools: [], startedAt: null })

const controlTexts = ['No response requested.', '[Request interrupted by user]', '[Request interrupted by user for tool use]']
const cleanMessageText = text => controlTexts.includes(String(text || '').trim()) ? '' : text

export const createAssistant = (now = Date.now()) => ({
  role: 'assistant', content: '', steps: [], currentStep: emptyStep(),
  thinkingExpanded: false, attachmentLoading: false, status: 'running',
  runStartedAt: now, runEndedAt: null, durationMs: null, usage: null
})

const hasStepContent = step => !!(step.reasoning || step.content || step.tools.length)

export const archiveStep = (assistant, now = Date.now()) => {
  const step = assistant.currentStep
  if (!hasStepContent(step)) return
  assistant.steps.push({
    reasoning: step.reasoning,
    content: step.content,
    tools: step.tools,
    durationMs: step.startedAt == null ? null : Math.max(0, now - step.startedAt)
  })
  assistant.currentStep = emptyStep()
}

export const startStep = (assistant, now = Date.now()) => {
  if (assistant.content) {
    assistant.currentStep.content += assistant.content
    assistant.content = ''
  }
  archiveStep(assistant, now)
}

export const appendReasoning = (assistant, text, now = Date.now()) => {
  if (!text) return
  if (assistant.currentStep.startedAt == null) assistant.currentStep.startedAt = now
  assistant.currentStep.reasoning += text
  assistant.attachmentLoading = false
  if (assistant.compaction === 'running') assistant.compaction = null
}

export const appendText = (assistant, text) => {
  if (!text) return
  assistant.attachmentLoading = false
  // 一旦前缀已确定是正文，后续增量无需反复 trim 整篇回复。
  if (assistant.content) {
    assistant.content += text
    return
  }
  const content = (assistant.pendingControlText || '') + text
  const prefix = content.trim()
  if (controlTexts.some(value => value.startsWith(prefix))) {
    assistant.pendingControlText = content
  } else {
    assistant.pendingControlText = ''
    assistant.content = content
  }
}

export const addTool = (assistant, value) => {
  const id = value.toolCallId || value.id
  const existing = findTool(assistant, id)
  if (existing) {
    existing.name = value.name || existing.name
    existing.input = value.input ?? existing.input
    return existing
  }
  if (assistant.content) {
    assistant.currentStep.content += assistant.content
    assistant.content = ''
  }
  const tool = { id, name: value.name || '工具调用', input: value.input, result: null, toolUseResult: null, status: 'running', expanded: false }
  assistant.currentStep.tools.push(tool)
  assistant.attachmentLoading = false
  return tool
}

export const findTool = (assistant, id) => {
  if (!id) return null
  for (const step of [...assistant.steps, assistant.currentStep]) {
    const tool = step.tools.find(item => item.id === id)
    if (tool) return tool
  }
  return null
}

const readImage = (tool, result) => {
  if (tool.status !== 'done' || !/^(Read|FileReadTool)$/i.test(tool.name)) return null
  const structured = tool.toolUseResult
  const file = structured?.type === 'image' ? structured.file : null
  let mediaType = file?.type
  let data = file?.base64
  // 旧会话可能只保留了序列化的 tool_result 内容块。
  if (!data && structured?.type !== 'text') {
    let blocks = result
    if (typeof blocks === 'string' && blocks.startsWith('[')) {
      try { blocks = JSON.parse(blocks) } catch { return null }
    }
    if (!Array.isArray(blocks)) return null
    const image = blocks.find(block => block?.type === 'image' && block.source?.type === 'base64')
    mediaType = image?.source.media_type
    data = image?.source.data
  }
  if (!/^image\/(png|jpeg|gif|webp)$/.test(mediaType) || typeof data !== 'string' || !data) return null
  const path = tool.input?.file_path || tool.input?.path || file?.filePath || ''
  const name = String(path).split(/[\\/]/).pop() || '图片'
  return { name, mediaType, dataUrl: `data:${mediaType};base64,${data}` }
}

const assignToolResult = (tool, result, status, toolUseResult, review) => {
  if (tool.name === 'ExitPlanMode') {
    if (review) tool.planReview = review
    else if (!tool.planReview && status === 'done') {
      // 旧版记录可能只在工具结果的 Markdown 中保留批准时的正文。
      const plan = toolUseResult?.plan ?? (typeof result === 'string'
        ? result.match(/^## Approved Plan(?: \(edited by user\))?:\r?\n([\s\S]+)/m)?.[1]
        : undefined)
      if (typeof plan === 'string') tool.planReview = { plan }
    }
  }
  tool.status = status
  if (toolUseResult !== undefined) tool.toolUseResult = toolUseResult
  tool.image = readImage(tool, result)
  if (tool.image) tool.expanded = true
  tool.result = tool.image ? '' : result
}

export const setToolResult = (assistant, id, result, isError = false, toolUseResult, review) => {
  const tool = findTool(assistant, id)
  if (!tool) return false
  assignToolResult(tool, result, isError ? 'error' : 'done', toolUseResult, review)
  if (typeof tool.result !== 'string') tool.result = JSON.stringify(tool.result ?? '')
  return true
}

export const mergeUsage = (assistant, usage) => {
  if (!usage || typeof usage !== 'object') return
  const number = value => Number.isFinite(Number(value)) ? Number(value) : 0
  const current = assistant.usage || { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }
  assistant.usage = {
    inputTokens: current.inputTokens + number(usage.input_tokens ?? usage.prompt_tokens ?? usage.inputTokens),
    outputTokens: current.outputTokens + number(usage.output_tokens ?? usage.completion_tokens ?? usage.outputTokens),
    cachedTokens: current.cachedTokens + number(usage.cache_read_input_tokens ?? usage.cached_tokens ?? usage.cachedTokens)
  }
}

export const finishAssistant = (assistant, status = 'done', now = Date.now(), usage, timing) => {
  assistant.pendingControlText = ''
  assistant.content = cleanMessageText(assistant.content)
  archiveStep(assistant, now)
  assistant.attachmentLoading = false
  assistant.status = status
  assistant.runStartedAt = timing?.startedAt ?? assistant.runStartedAt
  assistant.runEndedAt = timing?.endedAt ?? now
  assistant.durationMs = timing?.durationMs ?? (assistant.runStartedAt != null && assistant.runEndedAt != null
    ? Math.max(0, assistant.runEndedAt - assistant.runStartedAt)
    : null)
  assistant.durationEstimated = !!timing?.estimated
  if (usage) assistant.usage = usage
  for (const step of assistant.steps) {
    for (const tool of step.tools) {
      if (tool.status === 'running') tool.status = status === 'done' ? 'error' : 'cancelled'
    }
  }
}

export const applyAgentEvent = (assistant, payload, now = Date.now()) => {
  const event = payload.type === 'event' ? payload.event : payload
  if (!event) return
  if (event.type === 'attachment_loading') assistant.attachmentLoading = true
  if (event.type === 'attachment_loaded') assistant.attachmentLoading = false
  if (event.type === 'compact_start') assistant.compaction = 'running'
  if (event.type === 'compact_end') assistant.compaction = event.failed ? 'failed' : null
  if (event.type === 'system' && event.subtype === 'compact_boundary') assistant.compaction = 'done'
  if (event.type === 'reasoning') appendReasoning(assistant, event.content || event.text || '', now)
  if (event.type === 'text') appendText(assistant, event.content || event.text || '')
  if (event.type === 'step_start') startStep(assistant, now)
  if (event.type === 'tool_call') addTool(assistant, { toolCallId: event.toolCallId, name: event.toolName, input: event.args })
  if (event.type === 'tool_result') setToolResult(assistant, event.toolCallId, event.result, event.isError, event.toolUseResult)
  if (event.type === 'stream_event') {
    const stream = event.event
    if (stream?.type === 'message_start' && assistant.currentStep.tools.length) startStep(assistant, now)
    if (stream?.type === 'content_block_delta') {
      if (stream.delta?.type === 'thinking_delta') appendReasoning(assistant, stream.delta.thinking, now)
      if (stream.delta?.type === 'text_delta') appendText(assistant, stream.delta.text)
    }
    if (stream?.type === 'message_delta') mergeUsage(assistant, stream.usage)
  }
  if (event.type === 'assistant') {
    if (event.uuid) assistant.sourceUuid = event.uuid
    const blocks = Array.isArray(event.message?.content) ? event.message.content : []
    const text = blocks.filter(block => block.type === 'text').map(block => block.text || '').join('')
    if (text) {
      assistant.pendingControlText = ''
      assistant.content = cleanMessageText(text)
    }
    const reasoning = blocks.filter(block => block.type === 'thinking').map(block => block.thinking || '').join('')
    if (reasoning && !assistant.currentStep.reasoning) appendReasoning(assistant, reasoning, now)
    for (const block of blocks.filter(block => block.type === 'tool_use')) addTool(assistant, { id: block.id, name: block.name, input: block.input })
  }
  if (event.type === 'user' && Array.isArray(event.message?.content)) {
    for (const block of event.message.content.filter(block => block.type === 'tool_result')) {
      setToolResult(assistant, block.tool_use_id, block.content, block.is_error, event.toolUseResult,
        event.desktopPlanReview?.toolUseId === block.tool_use_id ? event.desktopPlanReview : undefined)
    }
  }
}

export const restoreConversation = (flat, now = Date.now()) => {
  const result = []
  let assistant = null
  let timing
  const finishTurn = () => {
    if (assistant) finishAssistant(assistant, timing?.status ?? 'done', timing?.endedAt ?? null, undefined, timing)
    assistant = null
  }
  for (const item of flat || []) {
    if ((item.role === 'user' || item.role === 'assistant') && item.content && !cleanMessageText(item.content) && !item.reasoning) continue
    if (item.role === 'user') {
      finishTurn()
      const createdAt = item.createdAt ?? item.turnTiming?.startedAt ?? null
      result.push({
        role: 'user',
        content: item.content || '',
        attachments: item.attachments || [],
        skills: item.skills || [],
        images: item.images || [],
        ...(createdAt != null ? { createdAt } : {})
      })
      timing = item.turnTiming
      // 取消或失败可能发生在模型返回第一条消息之前。
      if (timing) {
        assistant = createAssistant(timing.startedAt)
        result.push(assistant)
      }
      continue
    }
    if (item.role === 'compact' && item.manual) {
      finishTurn()
      result.push({ role: 'compact', status: 'done' })
      continue
    }
    if (!assistant) { assistant = createAssistant(null); result.push(assistant) }
    if (item.role === 'compact') assistant.compaction = 'done'
    if (item.role === 'tool') {
      if (item.sourceUuid) assistant.sourceUuid = item.sourceUuid
      if (item.createdAt != null) assistant.createdAt = item.createdAt
      const tool = addTool(assistant, { id: item.id, name: item.name, input: item.input })
      const status = item.status || (item.result == null ? 'cancelled' : 'done')
      assignToolResult(tool, item.result ?? null, status, item.toolUseResult, item.planReview)
      continue
    }
    if (item.role === 'assistant') {
      if (item.sourceUuid) assistant.sourceUuid = item.sourceUuid
      if (item.createdAt != null) assistant.createdAt = item.createdAt
      if (assistant.currentStep.tools.length && (item.content || item.reasoning)) startStep(assistant, now)
      if (item.reasoning) appendReasoning(assistant, item.reasoning, now)
      if (item.content) appendText(assistant, item.content)
      if (item.usage) mergeUsage(assistant, item.usage)
    }
  }
  finishTurn()
  return result
}
