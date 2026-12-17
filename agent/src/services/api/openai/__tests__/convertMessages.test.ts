import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import type { AssistantMessage, UserMessage } from 'src/package/message.js'
import { asSystemPrompt } from 'src/prompt.js'
import { messagesToOpenAI } from '../convertMessages.js'

function makeUserMessage(content: unknown): UserMessage {
  return {
    type: 'user',
    uuid: '123e4567-e89b-12d3-a456-426614174000',
    message: {
      role: 'user',
      content,
    },
  } as UserMessage
}

function makeAssistantMessage(content: unknown): AssistantMessage {
  return {
    type: 'assistant',
    uuid: '223e4567-e89b-12d3-a456-426614174000',
    message: {
      role: 'assistant',
      content,
    },
  } as AssistantMessage
}

describe('services/api/openai/convertMessages', () => {
  test('hoists image from a single tool_result into a trailing user message', () => {
    const messages = [
      makeAssistantMessage([
        {
          type: 'tool_use',
          id: 'call_1',
          name: 'Read',
          input: { file_path: 'E:\\test\\preview.png' },
        },
      ]),
      makeUserMessage([
        {
          type: 'tool_result',
          tool_use_id: 'call_1',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: 'iVBORw0KGgo=',
              },
            },
          ],
        },
      ]),
    ]

    const converted = messagesToOpenAI(messages, asSystemPrompt([]))

    assert.deepEqual(converted, [
      {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'call_1',
            type: 'function',
            function: {
              name: 'Read',
              arguments: '{"file_path":"E:\\\\test\\\\preview.png"}',
            },
          },
        ],
      },
      {
        role: 'tool',
        tool_call_id: 'call_1',
        content: '[Image content attached in the following user message]',
      },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'The tool returned the following image(s):' },
          {
            type: 'image_url',
            image_url: { url: 'data:image/png;base64,iVBORw0KGgo=' },
          },
        ],
      },
    ])
  })

  test('keeps parallel tool_result messages contiguous before flushing hoisted images', () => {
    const messages = [
      makeAssistantMessage([
        {
          type: 'tool_use',
          id: 'call_desktop',
          name: 'Read',
          input: { file_path: 'preview-desktop.png' },
        },
        {
          type: 'tool_use',
          id: 'call_mobile',
          name: 'Read',
          input: { file_path: 'preview-mobile.png' },
        },
      ]),
      makeUserMessage([
        {
          type: 'tool_result',
          tool_use_id: 'call_desktop',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: 'DESKTOP_B64',
              },
            },
          ],
        },
      ]),
      makeUserMessage([
        {
          type: 'tool_result',
          tool_use_id: 'call_mobile',
          content: [
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/png',
                data: 'MOBILE_B64',
              },
            },
          ],
        },
      ]),
    ]

    const converted = messagesToOpenAI(messages, asSystemPrompt([]))

    assert.deepEqual(
      converted.map(m => m.role),
      ['assistant', 'tool', 'tool', 'user'],
    )
    assert.deepEqual(converted[3], {
      role: 'user',
      content: [
        { type: 'text', text: 'The tool returned the following image(s):' },
        {
          type: 'image_url',
          image_url: { url: 'data:image/png;base64,DESKTOP_B64' },
        },
        {
          type: 'image_url',
          image_url: { url: 'data:image/png;base64,MOBILE_B64' },
        },
      ],
    })
  })

  test('preserves text alongside image in tool_result and merges with following user text', () => {
    const messages = [
      makeAssistantMessage([
        {
          type: 'tool_use',
          id: 'call_1',
          name: 'Screenshot',
          input: {},
        },
      ]),
      makeUserMessage([
        {
          type: 'tool_result',
          tool_use_id: 'call_1',
          content: [
            { type: 'text', text: 'Captured viewport 1600x1000' },
            {
              type: 'image',
              source: {
                type: 'base64',
                media_type: 'image/jpeg',
                data: 'JPEG_B64',
              },
            },
          ],
        },
      ]),
      makeUserMessage('Check alignment please'),
    ]

    const converted = messagesToOpenAI(messages, asSystemPrompt([]))

    assert.deepEqual(
      converted.map(m => m.role),
      ['assistant', 'tool', 'user'],
    )
    assert.equal(converted[1]?.content, 'Captured viewport 1600x1000')
    assert.deepEqual(converted[2], {
      role: 'user',
      content: [
        { type: 'text', text: 'The tool returned the following image(s):' },
        {
          type: 'image_url',
          image_url: { url: 'data:image/jpeg;base64,JPEG_B64' },
        },
        { type: 'text', text: 'Check alignment please' },
      ],
    })
  })

  test('flushes tool images before the next assistant message in history', () => {
    const messages = [
      makeAssistantMessage([
        { type: 'tool_use', id: 'call_1', name: 'Read', input: {} },
      ]),
      makeUserMessage([
        {
          type: 'tool_result',
          tool_use_id: 'call_1',
          content: [
            {
              type: 'image',
              source: {
                type: 'url',
                url: 'https://example.com/a.png',
              },
            },
          ],
        },
      ]),
      makeAssistantMessage([{ type: 'text', text: 'Looks good.' }]),
    ]

    const converted = messagesToOpenAI(messages, asSystemPrompt([]))

    assert.deepEqual(
      converted.map(m => m.role),
      ['assistant', 'tool', 'user', 'assistant'],
    )
    assert.deepEqual(converted[2], {
      role: 'user',
      content: [
        { type: 'text', text: 'The tool returned the following image(s):' },
        {
          type: 'image_url',
          image_url: { url: 'https://example.com/a.png' },
        },
      ],
    })
  })

  test('emits an explicit notice when tool_result contains an unsupported document block', () => {
    const messages = [
      makeAssistantMessage([
        { type: 'tool_use', id: 'call_pdf', name: 'Read', input: {} },
      ]),
      makeUserMessage([
        {
          type: 'tool_result',
          tool_use_id: 'call_pdf',
          content: [
            {
              type: 'document',
              source: {
                type: 'base64',
                media_type: 'application/pdf',
                data: 'JVBERi0=',
              },
            },
          ],
        },
      ]),
    ]

    const converted = messagesToOpenAI(messages, asSystemPrompt([]))

    assert.equal(
      converted[1]?.content,
      '[Document (application/pdf) omitted: unsupported in OpenAI chat completions]',
    )
  })

  test('keeps plain text tool_result and direct user image unchanged', () => {
    const messages = [
      makeUserMessage([
        { type: 'text', text: 'Build this UI' },
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: 'image/png',
            data: 'DIRECT_IMG',
          },
        },
      ]),
      makeAssistantMessage([
        { type: 'tool_use', id: 'call_w', name: 'Write', input: {} },
      ]),
      makeUserMessage([
        {
          type: 'tool_result',
          tool_use_id: 'call_w',
          content: 'File created successfully',
        },
      ]),
    ]

    const converted = messagesToOpenAI(messages, asSystemPrompt(['sys']))

    assert.deepEqual(
      converted.map(m => m.role),
      ['system', 'user', 'assistant', 'tool'],
    )
    assert.deepEqual(converted[1], {
      role: 'user',
      content: [
        { type: 'text', text: 'Build this UI' },
        {
          type: 'image_url',
          image_url: { url: 'data:image/png;base64,DIRECT_IMG' },
        },
      ],
    })
    assert.equal(converted[3]?.content, 'File created successfully')
  })
})
