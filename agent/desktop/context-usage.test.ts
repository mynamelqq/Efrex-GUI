import { expect, test } from 'bun:test'
import { adaptOpenAIStream } from '../src/services/api/openai/streamAdapter.js'
import { getTokenCountFromUsage, tokenCountFromLastAPIResponse, tokenCountWithEstimation } from '../src/utils/tokens.js'
import type { Message } from '../src/package/message.js'

function assistant(id: string, usage: unknown) {
  return { type: 'assistant', message: { id, model: 'test', content: [], usage } } as Message
}

test('OpenAI cached reads remain visible without inflating context usage', async () => {
  async function* chunks() {
    yield { choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] } as any
    yield { choices: [], usage: {
      prompt_tokens: 35724, completion_tokens: 249, prompt_tokens_details: { cached_tokens: 32640 }
    } } as any
  }
  const events = await Array.fromAsync(adaptOpenAIStream(chunks(), 'test'))
  const usage = events.find(event => event.type === 'message_delta')?.usage
  expect(usage).toMatchObject({ input_tokens: 35724, cache_read_input_tokens: 32640 })
  expect(tokenCountWithEstimation([assistant('provider-id', usage)])).toBe(35973)
})

test('legacy desktop records count cached input once, then estimate new messages', () => {
  const previous = assistant('msg_1234567890abcdef12345678', {
    input_tokens: 35724, output_tokens: 249, cache_read_input_tokens: 32640, cache_creation_input_tokens: 0
  })
  const next = { type: 'user', message: { content: 'abcdefgh' } } as Message
  expect(tokenCountFromLastAPIResponse([previous, next])).toBe(35973)
  expect(tokenCountWithEstimation([previous, next])).toBe(35975)
})

test('separately reported cache reads and writes contribute to the context', () => {
  expect(getTokenCountFromUsage({
    input_tokens: 3084, cache_read_input_tokens: 32640, cache_creation_input_tokens: 100, output_tokens: 249
  } as Parameters<typeof getTokenCountFromUsage>[0])).toBe(36073)
})
