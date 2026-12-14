import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildToolActivitySummary,
  classifyToolActivity,
  getToolGroupIcon
} from '../src/utils/toolActivitySummary.js'

test('single file read includes filename and explicit line range', () => {
  const summary = buildToolActivitySummary([
    {
      name: 'Read',
      status: 'done',
      input: { file_path: 'E:\\efrex\\src\\components\\Sidebar.vue', offset: 1, limit: 405 }
    }
  ])
  assert.equal(summary, '查看了 Sidebar.vue #L1-405')
})

test('multiple file reads deduplicate filenames and list key files', () => {
  const summary = buildToolActivitySummary([
    { name: 'Read', status: 'done', input: { file_path: 'src/components/Sidebar.vue' } },
    { name: 'Read', status: 'done', input: { file_path: 'styles.css', offset: 1, limit: 60 } },
    { name: 'Read', status: 'done', input: { file_path: 'styles.css', offset: 350, limit: 140 } },
    { name: 'Read', status: 'done', input: { file_path: 'src/components/Icon.vue' } }
  ])
  assert.equal(summary, '查看了 Sidebar.vue、styles.css 等 3 个文件')
})

test('grep and glob are distinguished from file reads', () => {
  assert.equal(
    buildToolActivitySummary([
      { name: 'Grep', status: 'done', input: { pattern: 'project-link' } }
    ]),
    '搜索了代码 “project-link”'
  )
  assert.equal(
    buildToolActivitySummary([
      { name: 'Glob', status: 'done', input: { pattern: 'src/**/*.vue' } }
    ]),
    '查找了文件 src/**/*.vue'
  )
  assert.equal(
    getToolGroupIcon([{ name: 'Grep', input: { pattern: 'foo' } }]),
    'search'
  )
})

test('same file read and edit merges cleanly without repeating filename', () => {
  const summary = buildToolActivitySummary([
    { name: 'Read', status: 'done', input: { file_path: 'src/components/ToolActivityGroup.vue' } },
    {
      name: 'Edit',
      status: 'done',
      input: { file_path: 'src/components/ToolActivityGroup.vue', old_string: 'a', new_string: 'b' },
      toolUseResult: { originalFile: 'a' }
    }
  ])
  assert.equal(summary, '查看并编辑了 ToolActivityGroup.vue')
})

test('screenshot 1 scenario: commands plus single edited file', () => {
  const tools = [
    { name: 'powershell', status: 'done', input: { command: 'rg -n "destroyed" index.js' } },
    { name: 'powershell', status: 'done', input: { command: '$verifyPath = Join-Path $env:TEMP "x.mjs"\n@\'...\'' } },
    { name: 'powershell', status: 'done', input: { command: 'node --input-type=module -e "1"' } },
    {
      name: 'Edit',
      status: 'done',
      input: { file_path: 'E:\\efrex\\index.js', old_string: 'a', new_string: 'b' },
      toolUseResult: { originalFile: 'a' }
    },
    { name: 'powershell', status: 'done', input: { command: 'git diff --check' } },
    { name: 'powershell', status: 'done', input: { command: 'npm run build' } }
  ]
  assert.equal(buildToolActivitySummary(tools), '运行了 5 条命令，编辑了 index.js')
  assert.equal(getToolGroupIcon(tools), 'pencil')
})

test('screenshot 2 scenario: search, multiple reads, commands, and edit', () => {
  const tools = [
    { name: 'Grep', status: 'done', input: { pattern: 'project-link' } },
    { name: 'Read', status: 'done', input: { file_path: 'src/components/Sidebar.vue' } },
    { name: 'Read', status: 'done', input: { file_path: 'styles.css' } },
    { name: 'Read', status: 'done', input: { file_path: 'src/components/Icon.vue' } },
    { name: 'powershell', status: 'done', input: { command: 'rg focus-visible styles.css', description: '检查 focus-visible 样式' } },
    {
      name: 'Edit',
      status: 'done',
      input: { file_path: 'src/components/Sidebar.vue', old_string: 'x', new_string: 'y' },
      toolUseResult: { originalFile: 'x' }
    }
  ]
  assert.equal(
    buildToolActivitySummary(tools),
    '搜索并查看了 3 个文件，运行了“检查 focus-visible 样式”，编辑了 Sidebar.vue'
  )
})

test('command summaries prefer description or recognizable concise commands', () => {
  assert.equal(
    buildToolActivitySummary([
      { name: 'powershell', status: 'done', input: { command: 'npm run build' } }
    ]),
    '运行了 npm run build'
  )
  assert.equal(
    buildToolActivitySummary([
      { name: 'powershell', status: 'done', input: { command: '$x = 1\n$y = 2' } },
      { name: 'powershell', status: 'done', input: { command: 'git diff --check' } },
      { name: 'powershell', status: 'done', input: { command: 'npm run build' } }
    ]),
    '运行了 npm run build 等 3 条命令'
  )
})

test('create vs edit file detection', () => {
  assert.equal(
    buildToolActivitySummary([
      {
        name: 'Write',
        status: 'done',
        input: { file_path: 'src/utils/toolActivitySummary.js', content: 'export {}' },
        toolUseResult: { type: 'create' }
      }
    ]),
    '新建了 toolActivitySummary.js'
  )
  assert.equal(
    buildToolActivitySummary([
      {
        name: 'Write',
        status: 'done',
        input: { file_path: 'src/utils/toolActivitySummary.js', content: 'export {}' },
        toolUseResult: { type: 'create' }
      },
      {
        name: 'Edit',
        status: 'done',
        input: { file_path: 'src/components/ToolActivityGroup.vue', old_string: 'a', new_string: 'b' },
        toolUseResult: { originalFile: 'a' }
      }
    ]),
    '新建了 toolActivitySummary.js，编辑了 ToolActivityGroup.vue'
  )
})

test('running state focuses on active tools and handles errors cleanly', () => {
  assert.equal(
    buildToolActivitySummary([
      { name: 'Read', status: 'done', input: { file_path: 'src/App.vue' } },
      { name: 'powershell', status: 'running', input: { command: 'npm run build' } }
    ]),
    '正在运行 npm run build…'
  )
  assert.equal(
    buildToolActivitySummary([
      {
        name: 'powershell',
        status: 'running',
        input: {
          command: './mvnw test',
          description: 'Run Maven tests and show per-class report details'
        }
      }
    ]),
    '正在运行 Run Maven tests and show per-class re…'
  )
  assert.equal(
    buildToolActivitySummary([
      { name: 'powershell', status: 'error', input: { command: 'npm run build' } }
    ]),
    '运行了 npm run build'
  )
  assert.equal(
    buildToolActivitySummary([
      { name: 'Read', status: 'done', input: { file_path: 'src/App.vue' } },
      { name: 'powershell', status: 'error', input: { command: 'npm run build' } }
    ]),
    '查看了 App.vue，运行了 npm run build'
  )
})

test('web, mcp, task, and question classifications work properly', () => {
  assert.equal(classifyToolActivity({ name: 'WebScrape' }), 'web')
  assert.equal(classifyToolActivity({ name: 'AskUserQuestion' }), 'question')
  assert.equal(classifyToolActivity({ name: 'TaskCreate' }), 'task')
  assert.equal(classifyToolActivity({ name: 'mcp__github__list_issues' }), 'mcp')
  assert.equal(
    buildToolActivitySummary([
      { name: 'WebFetch', status: 'done', input: { url: 'https://vuejs.org/guide/essentials/computed.html' } }
    ]),
    '查阅了 vuejs.org'
  )
  assert.equal(
    buildToolActivitySummary([
      { name: 'mcp__github__list_issues', status: 'done', input: {} }
    ]),
    '调用了 github.list_issues'
  )
})
