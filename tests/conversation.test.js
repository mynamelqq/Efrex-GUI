import test from 'node:test'
import assert from 'node:assert/strict'
import { applyAgentEvent, createAssistant, finishAssistant, restoreConversation } from '../src/conversation.js'

test('Read exposes the same image for live results and serialized history', () => {
  const assistant = createAssistant()
  const input = { file_path: 'C:/demo/photo.webp' }
  const file = { type: 'image/webp', base64: 'YWJj' }
  const content = [{ type: 'image', source: { type: 'base64', media_type: file.type, data: file.base64 } }]
  applyAgentEvent(assistant, { type: 'tool_call', toolCallId: 'r', toolName: 'Read', args: input })
  applyAgentEvent(assistant, {
    type: 'user', toolUseResult: { type: 'image', file },
    message: { content: [{ type: 'tool_result', tool_use_id: 'r', content }] }
  })
  const tool = assistant.currentStep.tools[0]
  assert.deepEqual(tool.image, { name: 'photo.webp', mediaType: file.type, dataUrl: 'data:image/webp;base64,YWJj' })
  assert.equal(tool.result, '')
  const [restored] = restoreConversation([{ role: 'tool', name: 'Read', input, result: JSON.stringify(content) }])
  assert.deepEqual(restored.steps[0].tools[0].image, tool.image)
})

test('streaming turn keeps reasoning, steps, tools and final text together', () => {
  const assistant = createAssistant(1000)
  applyAgentEvent(assistant, { type: 'attachment_loading' }, 1001)
  assert.equal(assistant.attachmentLoading, true)
  applyAgentEvent(assistant, { type: 'attachment_loaded' }, 1002)
  applyAgentEvent(assistant, { type: 'reasoning', content: '先查看文件。' }, 1100)
  applyAgentEvent(assistant, { type: 'text', content: '正在查看项目。' }, 1200)
  applyAgentEvent(assistant, { type: 'tool_call', toolCallId: 'tool-1', toolName: 'Read', args: { file_path: 'a.ts' } }, 1300)
  assert.equal(assistant.content, '')
  assert.equal(assistant.currentStep.content, '正在查看项目。')
  applyAgentEvent(assistant, { type: 'step_start' }, 1400)
  applyAgentEvent(assistant, { type: 'tool_result', toolCallId: 'tool-1', result: 'file contents' }, 1500)
  applyAgentEvent(assistant, { type: 'reasoning', content: '已经找到入口。' }, 1600)
  applyAgentEvent(assistant, { type: 'text', content: '完成。' }, 1700)
  finishAssistant(assistant, 'done', 1800, { inputTokens: 10, outputTokens: 5, cachedTokens: 2 })
  assert.equal(assistant.steps.length, 2)
  assert.equal(assistant.steps[0].tools[0].result, 'file contents')
  assert.equal(assistant.steps[1].reasoning, '已经找到入口。')
  assert.equal(assistant.content, '完成。')
  assert.equal(assistant.status, 'done')
  assert.equal(assistant.usage.outputTokens, 5)
})

test('CLI events and restored transcript use the same hierarchy', () => {
  const assistant = createAssistant(1000)
  applyAgentEvent(assistant, { type: 'event', event: { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: '分析' } } } }, 1100)
  applyAgentEvent(assistant, { type: 'event', event: { type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: '查看中' } } } }, 1200)
  applyAgentEvent(assistant, { type: 'event', event: { type: 'assistant', message: { content: [{ type: 'text', text: '查看中' }, { type: 'tool_use', id: 'read-1', name: 'Read', input: { file_path: 'a.ts' } }] } } }, 1300)
  applyAgentEvent(assistant, { type: 'event', event: { type: 'user', toolUseResult: { type: 'update', filePath: 'a.ts', structuredPatch: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: ['-a', '+b'] }] }, message: { content: [{ type: 'tool_result', tool_use_id: 'read-1', content: 'result' }] } } }, 1400)
  applyAgentEvent(assistant, { type: 'event', event: { type: 'stream_event', event: { type: 'message_start' } } }, 1500)
  applyAgentEvent(assistant, { type: 'event', event: { type: 'assistant', message: { content: [{ type: 'text', text: '答案' }] } } }, 1600)
  finishAssistant(assistant, 'done', 1700)
  assert.equal(assistant.steps[0].content, '查看中')
  assert.equal(assistant.steps[0].tools[0].result, 'result')
  assert.equal(assistant.steps[0].tools[0].toolUseResult.type, 'update')
  assert.equal(assistant.content, '答案')

  const restored = restoreConversation([
    { role: 'user', content: '任务' },
    { role: 'assistant', content: '查看中', reasoning: '分析' },
    { role: 'tool', id: 'read-1', name: 'Read', input: { file_path: 'a.ts' }, result: 'result', toolUseResult: { type: 'create', filePath: 'a.ts', structuredPatch: [] }, status: 'done' },
    { role: 'assistant', content: '答案' }
  ], 1700)
  assert.equal(restored.length, 2)
  assert.equal(restored[1].steps[0].tools[0].result, 'result')
  assert.equal(restored[1].steps[0].tools[0].toolUseResult.type, 'create')
  assert.equal(restored[1].steps[0].reasoning, '分析')
  assert.equal(restored[1].content, '答案')
})

test('restoreConversation preserves user and assistant message timestamps', () => {
  const restored = restoreConversation([
    { role: 'user', content: '你好', createdAt: 1700000000000 },
    { role: 'assistant', content: '你好！', createdAt: 1700000005000 }
  ])
  assert.equal(restored[0].createdAt, 1700000000000)
  assert.equal(restored[1].createdAt, 1700000005000)
})
