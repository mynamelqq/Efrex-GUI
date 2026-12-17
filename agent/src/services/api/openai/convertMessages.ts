import type {
  ChatCompletionAssistantMessageParam,
  ChatCompletionContentPart,
  ChatCompletionMessageParam,
  ChatCompletionSystemMessageParam,
  ChatCompletionToolMessageParam,
  ChatCompletionUserMessageParam,
} from 'openai/resources/chat/completions/completions.mjs'
import type { AssistantMessage, UserMessage } from 'src/package/message.js'
import type { SystemPrompt } from 'src/prompt.js'

type OpenAIImagePart = { type: 'image_url'; image_url: { url: string } }

const TOOL_IMAGE_PLACEHOLDER =
  '[Image content attached in the following user message]'
const TOOL_IMAGE_USER_PREFIX = 'The tool returned the following image(s):'

export function messagesToOpenAI(
  messages: (UserMessage | AssistantMessage)[],
  systemPrompt: SystemPrompt,
): ChatCompletionMessageParam[] {
  const result: ChatCompletionMessageParam[] = []
  const systemText = systemPrompt.filter(Boolean).join('\n\n')

  if (systemText) {
    result.push({
      role: 'system',
      content: systemText,
    } satisfies ChatCompletionSystemMessageParam)
  }

  let pendingToolImages: OpenAIImagePart[] = []

  const flushPendingToolImages = () => {
    if (pendingToolImages.length === 0) return
    result.push({
      role: 'user',
      content: [
        { type: 'text', text: TOOL_IMAGE_USER_PREFIX },
        ...pendingToolImages,
      ],
    } satisfies ChatCompletionUserMessageParam)
    pendingToolImages = []
  }

  for (const msg of messages) {
    if (msg.type === 'user') {
      const { toolMessages, toolImages, userMessage } = convertUserMessage(msg)

      if (toolMessages.length > 0) {
        result.push(...toolMessages)
        if (toolImages.length > 0) {
          pendingToolImages.push(...toolImages)
        }
      }

      if (userMessage) {
        if (pendingToolImages.length > 0) {
          result.push(prependToolImagesToUserMessage(userMessage, pendingToolImages))
          pendingToolImages = []
        } else {
          result.push(userMessage)
        }
      }
    } else if (msg.type === 'assistant') {
      flushPendingToolImages()
      result.push(...convertAssistantMessage(msg))
    }
  }

  flushPendingToolImages()

  return result
}

function prependToolImagesToUserMessage(
  userMessage: ChatCompletionUserMessageParam,
  toolImages: OpenAIImagePart[],
): ChatCompletionUserMessageParam {
  const prefixParts: ChatCompletionContentPart[] = [
    { type: 'text', text: TOOL_IMAGE_USER_PREFIX },
    ...toolImages,
  ]

  if (typeof userMessage.content === 'string') {
    return {
      role: 'user',
      content: [
        ...prefixParts,
        ...(userMessage.content
          ? [{ type: 'text' as const, text: userMessage.content }]
          : []),
      ],
    }
  }

  return {
    role: 'user',
    content: [...prefixParts, ...userMessage.content],
  }
}

function convertUserMessage(msg: UserMessage): {
  toolMessages: ChatCompletionToolMessageParam[]
  toolImages: OpenAIImagePart[]
  userMessage: ChatCompletionUserMessageParam | null
} {
  const content = msg.message.content
  if (typeof content === 'string') {
    return {
      toolMessages: [],
      toolImages: [],
      userMessage: {
        role: 'user',
        content,
      } satisfies ChatCompletionUserMessageParam,
    }
  }
  if (!Array.isArray(content)) {
    return { toolMessages: [], toolImages: [], userMessage: null }
  }

  const toolMessages: ChatCompletionToolMessageParam[] = []
  const toolImages: OpenAIImagePart[] = []
  const textParts: string[] = []
  const imageParts: OpenAIImagePart[] = []

  for (const rawBlock of content) {
    const block = rawBlock as unknown as Record<string, unknown>
    if (typeof rawBlock === 'string') {
      textParts.push(rawBlock)
    } else if (block.type === 'text' && typeof block.text === 'string') {
      textParts.push(block.text)
    } else if (block.type === 'tool_result') {
      const converted = convertToolResult(block)
      toolMessages.push(converted.toolMessage)
      if (converted.images.length > 0) {
        toolImages.push(...converted.images)
      }
    } else if (block.type === 'image') {
      const image = convertImageBlock(block)
      if (image) imageParts.push(image)
    }
  }

  let userMessage: ChatCompletionUserMessageParam | null = null
  if (imageParts.length > 0) {
    userMessage = {
      role: 'user',
      content: [
        ...(textParts.length > 0
          ? [{ type: 'text' as const, text: textParts.join('\n') }]
          : []),
        ...imageParts,
      ],
    } satisfies ChatCompletionUserMessageParam
  } else if (textParts.length > 0) {
    userMessage = {
      role: 'user',
      content: textParts.join('\n'),
    } satisfies ChatCompletionUserMessageParam
  }

  return { toolMessages, toolImages, userMessage }
}

function convertToolResult(block: Record<string, unknown>): {
  toolMessage: ChatCompletionToolMessageParam
  images: OpenAIImagePart[]
} {
  const rawContent = block.content
  const images: OpenAIImagePart[] = []
  let content = ''

  if (Array.isArray(rawContent)) {
    const textParts: string[] = []
    for (const item of rawContent) {
      if (typeof item === 'string') {
        if (item) textParts.push(item)
        continue
      }
      if (!item || typeof item !== 'object') continue

      const record = item as Record<string, unknown>
      if (record.type === 'image') {
        const image = convertImageBlock(record)
        if (image) images.push(image)
      } else if ('text' in record) {
        const text = String(record.text ?? '')
        if (text) textParts.push(text)
      } else if (record.type === 'document') {
        const source = record.source as Record<string, unknown> | undefined
        const mediaType =
          typeof source?.media_type === 'string'
            ? source.media_type
            : 'document'
        textParts.push(
          `[Document (${mediaType}) omitted: unsupported in OpenAI chat completions]`,
        )
      }
    }
    content = textParts.join('\n')
  } else {
    content = String(rawContent ?? '')
  }

  if (!content && images.length > 0) {
    content = TOOL_IMAGE_PLACEHOLDER
  }

  return {
    toolMessage: {
      role: 'tool',
      tool_call_id: String(block.tool_use_id ?? ''),
      content,
    },
    images,
  }
}

function convertAssistantMessage(
  msg: AssistantMessage,
): ChatCompletionMessageParam[] {
  const content = msg.message.content
  if (typeof content === 'string') {
    return [
      { role: 'assistant', content } satisfies ChatCompletionAssistantMessageParam,
    ]
  }
  if (!Array.isArray(content)) {
    return [{ role: 'assistant', content: '' }]
  }

  const textParts: string[] = []
  const reasoningParts: string[] = []
  const toolCalls: NonNullable<
    ChatCompletionAssistantMessageParam['tool_calls']
  > = []

  for (const rawBlock of content) {
    const block = rawBlock as unknown as Record<string, unknown>
    if (typeof rawBlock === 'string') {
      textParts.push(rawBlock)
    } else if (block.type === 'text' && typeof block.text === 'string') {
      textParts.push(block.text)
    } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
      reasoningParts.push(block.thinking)
    } else if (block.type === 'tool_use') {
      toolCalls.push({
        id: String(block.id ?? ''),
        type: 'function',
        function: {
          name: String(block.name ?? ''),
          arguments:
            typeof block.input === 'string'
              ? block.input
              : JSON.stringify(block.input ?? {}),
        },
      })
    }
  }

  return [
    {
      role: 'assistant',
      content: textParts.length > 0 ? textParts.join('\n') : null,
      ...(toolCalls.length > 0 && { tool_calls: toolCalls }),
      ...(reasoningParts.length > 0 && {
        reasoning_content: reasoningParts.join('\n'),
      }),
    } satisfies ChatCompletionAssistantMessageParam,
  ]
}

function convertImageBlock(
  block: Record<string, unknown>,
): { type: 'image_url'; image_url: { url: string } } | null {
  const source = block.source as Record<string, unknown> | undefined
  if (!source) return null

  if (source.type === 'base64' && typeof source.data === 'string') {
    return {
      type: 'image_url',
      image_url: {
        url: `data:${source.media_type || 'image/png'};base64,${source.data}`,
      },
    }
  }

  if (source.type === 'url' && typeof source.url === 'string') {
    return { type: 'image_url', image_url: { url: source.url } }
  }

  return null
}
