import test from 'node:test'
import assert from 'node:assert/strict'
import { createReplacePatch } from '../src/utils/structuredDiff.js'
import {
  applyHunksToText,
  collectTurnFileChanges,
  computeAggregatedFileDiff,
  formatRelativeFilePath,
  groupToolsForDisplay,
  summarizeMessageFileChanges,
  summarizeMessagesFileChanges
} from '../src/utils/fileDiffAggregate.js'

const makeEditTool = (id, filePath, before, after, oldString, newString, status = 'done') => ({
  id,
  name: 'Edit',
  status,
  input: { file_path: filePath, old_string: oldString, new_string: newString },
  result: status === 'done' ? `The file ${filePath} has been updated successfully.` : 'Error',
  toolUseResult: status === 'done'
    ? {
        filePath,
        oldString,
        newString,
        originalFile: before,
        structuredPatch: createReplacePatch(before, after, filePath),
        replaceAll: false
      }
    : null
})

test('applyHunksToText reconstructs post-edit snapshot accurately', () => {
  const v0 = 'a = 1\nb = 2\nc = 3\n'
  const v1 = 'a = 10\nb = 2\nc = 30\n'
  const hunks = createReplacePatch(v0, v1, 'demo.py')
  assert.equal(applyHunksToText(v0, hunks), v1)
})

test('computeAggregatedFileDiff computes net Diff(V0, V5) across 5 edits', () => {
  const filePath = 'e:\\test\\code\\user_service.py'
  const v0 = [
    '# service',
    '',
    'MAX_USERS = 100',
    'DEFAULT_ROLE = "guest"',
    '',
    '# section 1',
    '# padding 1',
    '# padding 2',
    '# padding 3',
    '# padding 4',
    '# padding 5',
    '# padding 6',
    'def create_user(name):',
    '    return {',
    '        "name": name,',
    '        "role": "guest",',
    '    }',
    '',
    '# section 2',
    '# padding 1',
    '# padding 2',
    '# padding 3',
    '# padding 4',
    '# padding 5',
    '# padding 6',
    'def get_user_limit():',
    '    return 100',
    '',
    '# section 3',
    '# padding 1',
    '# padding 2',
    '# padding 3',
    '# padding 4',
    '# padding 5',
    '# padding 6',
    'def is_default_user(user):',
    '    return user["role"] == "guest"',
    ''
  ].join('\n')

  const v1 = v0.replace('MAX_USERS = 100', 'MAX_USERS = 200')
  const v2 = v1.replace('DEFAULT_ROLE = "guest"', 'DEFAULT_ROLE = "member"')
  const v3 = v2.replace('"role": "guest",', '"role": DEFAULT_ROLE,')
  const v4 = v3.replace('return 100', 'return MAX_USERS')
  const v5 = v4.replace('return user["role"] == "guest"', 'return user["role"] == DEFAULT_ROLE')

  const tools = [
    makeEditTool('e1', filePath, v0, v1, 'MAX_USERS = 100', 'MAX_USERS = 200'),
    makeEditTool('e2', filePath, v1, v2, 'DEFAULT_ROLE = "guest"', 'DEFAULT_ROLE = "member"'),
    makeEditTool('e3', filePath, v2, v3, '"role": "guest",', '"role": DEFAULT_ROLE,'),
    makeEditTool('e4', filePath, v3, v4, 'return 100', 'return MAX_USERS'),
    makeEditTool('e5', filePath, v4, v5, 'return user["role"] == "guest"', 'return user["role"] == DEFAULT_ROLE')
  ]

  const result = computeAggregatedFileDiff(tools, filePath)
  assert.equal(result.isNetDiff, true)
  assert.equal(result.finalContent, v5)
  assert.deepEqual(result.stats, { additions: 5, removals: 5 })
  assert.ok(result.hunks.length >= 2)
})

test('self-cancelling edits yield empty net diff rather than concatenated diffs', () => {
  const filePath = 'e:\\test\\code\\a.js'
  const v0 = 'const limit = 100\n'
  const v1 = 'const limit = 200\n'
  const tools = [
    makeEditTool('e1', filePath, v0, v1, '100', '200'),
    makeEditTool('e2', filePath, v1, v0, '200', '100')
  ]

  const result = computeAggregatedFileDiff(tools, filePath)
  assert.equal(result.isNetDiff, true)
  assert.equal(result.hunks.length, 0)
  assert.deepEqual(result.stats, { additions: 0, removals: 0 })
})

test('create via Write followed by Edit yields all-additions net diff of final content', () => {
  const filePath = 'e:\\test\\code\\new.py'
  const v1 = 'x = 1\ny = 2\n'
  const v2 = 'x = 1\ny = 3\n'
  const tools = [
    {
      id: 'w1',
      name: 'Write',
      status: 'done',
      input: { file_path: filePath, content: v1 },
      result: 'created',
      toolUseResult: { type: 'create', filePath, content: v1, originalFile: null, structuredPatch: [] }
    },
    makeEditTool('e1', filePath, v1, v2, 'y = 2', 'y = 3')
  ]

  const result = computeAggregatedFileDiff(tools, filePath)
  assert.equal(result.isNetDiff, true)
  assert.equal(result.finalContent, v2)
  assert.deepEqual(result.stats, { additions: 2, removals: 0 })
})

test('failed edits are skipped in net diff calculation', () => {
  const filePath = 'e:\\test\\code\\a.py'
  const v0 = 'a = 1\n'
  const v1 = 'a = 2\n'
  const tools = [
    makeEditTool('e1', filePath, v0, v1, 'a = 1', 'a = 2', 'done'),
    makeEditTool('e2', filePath, v1, v1, 'missing', 'nope', 'error')
  ]

  const result = computeAggregatedFileDiff(tools, filePath)
  assert.equal(result.isNetDiff, true)
  assert.deepEqual(result.stats, { additions: 1, removals: 1 })
})

test('groupToolsForDisplay aggregates multi-edit files with path normalization and preserves order', () => {
  const tools = [
    { id: 'r1', name: 'Read', input: { file_path: 'e:\\test\\a.py' }, status: 'done' },
    { id: 'e1', name: 'Edit', input: { file_path: 'e:\\test\\a.py', old_string: '1', new_string: '2' }, status: 'done' },
    { id: 'e2', name: 'Edit', input: { file_path: 'E:/test/a.py', old_string: '2', new_string: '3' }, status: 'done' },
    { id: 'w1', name: 'Write', input: { file_path: 'e:\\test\\single.py', content: 'ok' }, status: 'done' }
  ]

  const entries = groupToolsForDisplay(tools)
  assert.equal(entries.length, 3)
  assert.equal(entries[0].type, 'tool')
  assert.equal(entries[1].type, 'file-group')
  assert.equal(entries[1].tools.length, 2)
  assert.equal(entries[2].type, 'tool')
  assert.equal(entries[2].tool.id, 'w1')
})

test('summarizeMessageFileChanges aggregates edits across multiple steps and distinguishes created vs modified', () => {
  const fileA = 'e:\\efrex\\src\\components\\FileDiffGroupCard.vue'
  const fileB = 'e:\\efrex\\src\\components\\NewHelper.js'
  const fileRevert = 'e:\\efrex\\src\\components\\Reverted.vue'
  const fileFailed = 'e:\\efrex\\src\\components\\Failed.vue'

  const a0 = 'line1\nline2\n'
  const a1 = 'line1-new\nline2\n'
  const a2 = 'line1-new\nline2-new\n'
  const b1 = 'export const x = 1\n'
  const b2 = 'export const x = 2\nexport const y = 3\n'
  const r0 = 'keep\n'
  const r1 = 'temp\n'

  const message = {
    role: 'assistant',
    steps: [
      {
        tools: [
          makeEditTool('a1', fileA, a0, a1, 'line1', 'line1-new'),
          {
            id: 'w1',
            name: 'Write',
            status: 'done',
            input: { file_path: fileB, content: b1 },
            result: 'created',
            toolUseResult: { type: 'create', filePath: fileB, content: b1, originalFile: null, structuredPatch: [] }
          },
          makeEditTool('r1', fileRevert, r0, r1, 'keep', 'temp'),
          makeEditTool('f1', fileFailed, 'old\n', 'new\n', 'old', 'new', 'error')
        ]
      },
      {
        tools: [
          makeEditTool('a2', fileA, a1, a2, 'line2', 'line2-new'),
          makeEditTool('r2', fileRevert, r1, r0, 'temp', 'keep')
        ]
      }
    ],
    currentStep: {
      tools: [
        makeEditTool('b2', fileB, b1, b2, 'export const x = 1', 'export const x = 2\nexport const y = 3')
      ]
    }
  }

  const summary = summarizeMessageFileChanges(message)
  assert.equal(summary.files.length, 2)
  assert.equal(summary.createdCount, 1)
  assert.equal(summary.modifiedCount, 1)
  assert.equal(summary.files[0].fileName, 'FileDiffGroupCard.vue')
  assert.equal(summary.files[0].changeType, 'modified')
  assert.equal(summary.files[0].dirPath, 'e:\\efrex\\src\\components')
  assert.equal(summary.files[0].additions, 2)
  assert.equal(summary.files[0].removals, 2)
  assert.equal(summary.files[1].fileName, 'NewHelper.js')
  assert.equal(summary.files[1].changeType, 'created')
  assert.equal(summary.files[1].additions, 2)
  assert.equal(summary.files[1].removals, 0)
  assert.equal(summary.totalAdditions, 4)
  assert.equal(summary.totalRemovals, 2)
  assert.ok(Array.isArray(summary.files[0].hunks) && summary.files[0].hunks.length > 0)
  assert.equal(summary.files[0].finalContent, a2)
})

test('collectTurnFileChanges and summarizeMessagesFileChanges aggregate across turns', () => {
  const fileA = 'e:\\efrex\\src\\components\\ChatSideTabs.vue'
  const v0 = 'line1\nline2\nline3\n'
  const v1 = 'line1-edited\nline2\nline3\n'
  const v2 = 'line1-edited\nline2\nline3-edited\n'

  const messages = [
    { role: 'user', content: '第一轮修改' },
    {
      role: 'assistant',
      steps: [{ tools: [makeEditTool('e1', fileA, v0, v1, 'line1', 'line1-edited')] }]
    },
    { role: 'user', content: '第二轮修改' },
    {
      role: 'assistant',
      steps: [{ tools: [makeEditTool('e2', fileA, v1, v2, 'line3', 'line3-edited')] }]
    }
  ]

  const turns = collectTurnFileChanges(messages)
  assert.equal(turns.length, 2)
  assert.equal(turns[0].prompt, '第一轮修改')
  assert.equal(turns[1].prompt, '第二轮修改')

  const all = summarizeMessagesFileChanges(messages)
  assert.equal(all.files.length, 1)
  assert.equal(all.files[0].additions, 2)
  assert.equal(all.files[0].removals, 2)
  assert.equal(all.files[0].finalContent, v2)
})

test('formatRelativeFilePath strips workspace prefix cleanly on Windows paths', () => {
  const formatted = formatRelativeFilePath('E:\\efrex\\src\\components\\ChatSideTabs.vue', 'e:\\efrex\\')
  assert.deepEqual(formatted, {
    dirPath: 'src/components/',
    relativeDir: 'src/components',
    fileName: 'ChatSideTabs.vue',
    displayPath: 'src/components/ChatSideTabs.vue'
  })

  const rootFile = formatRelativeFilePath('e:\\efrex\\styles.css', 'e:\\efrex')
  assert.deepEqual(rootFile, {
    dirPath: '',
    relativeDir: 'styles.css',
    fileName: 'styles.css',
    displayPath: 'styles.css'
  })
})
