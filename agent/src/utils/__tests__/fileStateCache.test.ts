import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { join } from 'node:path'
import type { Message } from '../../package/message.js'
import {
  createFileStateCacheWithSizeLimit,
  restoreReadFileState,
} from '../fileStateCache.js'

function makeAssistantToolUse(
  id: string,
  name: string,
  input: Record<string, unknown>,
): Message {
  return {
    type: 'assistant',
    uuid: '11111111-1111-1111-1111-111111111111',
    timestamp: '2026-12-12T16:54:00.000Z',
    message: {
      role: 'assistant',
      content: [{ type: 'tool_use', id, name, input }],
    },
  } as unknown as Message
}

function makeUserToolResult(
  toolUseId: string,
  toolUseResult: Record<string, unknown>,
  timestamp: string,
  isError = false,
): Message {
  return {
    type: 'user',
    uuid: '22222222-2222-2222-2222-222222222222',
    timestamp,
    toolUseResult,
    message: {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: toolUseId,
          content: 'ok',
          ...(isError ? { is_error: true } : {}),
        },
      ],
    },
  } as unknown as Message
}

describe('utils/fileStateCache restoreReadFileState', () => {
  const baseDir = join('E:', 'test', 'code')
  const indexHtml = join(baseDir, 'index.html')

  test('restores Write (create/update) tool results and clears previous entries', () => {
    const cache = createFileStateCacheWithSizeLimit(100)
    cache.set(join(baseDir, 'stale.txt'), {
      content: 'old session',
      timestamp: 1000,
      offset: undefined,
      limit: undefined,
    })

    const messages: Message[] = [
      makeAssistantToolUse('call_w1', 'Write', {
        file_path: indexHtml,
        content: '<h1>v1</h1>\r\n',
      }),
      makeUserToolResult(
        'call_w1',
        {
          type: 'create',
          filePath: indexHtml,
          content: '<h1>v1</h1>\r\n',
          structuredPatch: [],
          originalFile: null,
        },
        '2026-12-12T16:55:58.874Z',
      ),
    ]

    restoreReadFileState(cache, messages, baseDir)

    assert.equal(cache.has(join(baseDir, 'stale.txt')), false)
    assert.deepEqual(cache.get(indexHtml), {
      content: '<h1>v1</h1>\n',
      timestamp: Math.floor(Date.parse('2026-12-12T16:55:58.874Z')),
      offset: undefined,
      limit: undefined,
    })
  })

  test('restores Read full and partial reads using matching tool_use input', () => {
    const cache = createFileStateCacheWithSizeLimit(100)
    const partialPath = join(baseDir, 'partial.ts')

    const messages: Message[] = [
      makeAssistantToolUse('call_r1', 'Read', { file_path: 'index.html' }),
      makeUserToolResult(
        'call_r1',
        {
          type: 'text',
          file: {
            filePath: 'index.html',
            content: 'line1\nline2',
            numLines: 2,
            startLine: 1,
            totalLines: 2,
          },
        },
        '2026-12-16T08:48:50.987Z',
      ),
      makeAssistantToolUse('call_r2', 'Read', {
        file_path: partialPath,
        offset: 10,
        limit: 20,
      }),
      makeUserToolResult(
        'call_r2',
        {
          type: 'text',
          file: {
            filePath: partialPath,
            content: 'slice',
            numLines: 20,
            startLine: 10,
            totalLines: 100,
          },
        },
        '2026-12-16T08:49:00.000Z',
      ),
    ]

    restoreReadFileState(cache, messages, baseDir)

    assert.deepEqual(cache.get(indexHtml), {
      content: 'line1\nline2',
      timestamp: Math.floor(Date.parse('2026-12-16T08:48:50.987Z')),
      offset: undefined,
      limit: undefined,
    })
    assert.deepEqual(cache.get(partialPath), {
      content: 'slice',
      timestamp: Math.floor(Date.parse('2026-12-16T08:49:00.000Z')),
      offset: 10,
      limit: 20,
    })
  })

  test('replays Edit results (single and replaceAll) and skips errored results', () => {
    const cache = createFileStateCacheWithSizeLimit(100)

    const messages: Message[] = [
      makeAssistantToolUse('call_e1', 'Edit', { file_path: indexHtml }),
      makeUserToolResult(
        'call_e1',
        {
          type: 'update',
          filePath: indexHtml,
          originalFile: 'foo bar foo',
          oldString: 'foo',
          newString: 'baz',
          replaceAll: true,
        },
        '2026-12-16T08:50:00.000Z',
      ),
      makeAssistantToolUse('call_w_err', 'Write', { file_path: indexHtml }),
      makeUserToolResult(
        'call_w_err',
        {
          type: 'update',
          filePath: indexHtml,
          content: 'should be ignored',
        },
        '2026-12-16T08:51:00.000Z',
        true,
      ),
    ]

    restoreReadFileState(cache, messages, baseDir)

    assert.deepEqual(cache.get(indexHtml), {
      content: 'baz bar baz',
      timestamp: Math.floor(Date.parse('2026-12-16T08:50:00.000Z')),
      offset: undefined,
      limit: undefined,
    })
  })
})
