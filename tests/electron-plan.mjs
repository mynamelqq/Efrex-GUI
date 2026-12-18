import assert from 'node:assert/strict'
import { app, BrowserWindow, dialog, shell } from 'electron'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { tmpdir } from 'node:os'
const directory = mkdtempSync(path.join(tmpdir(), 'efrex-electron-smoke-'))
const profile = path.join(directory, 'profile')
const config = path.join(directory, 'config')
const workspace = path.join(directory, 'workspace')
for (const folder of [profile, config, workspace]) mkdirSync(folder, { recursive: true })
writeFileSync(path.join(workspace, 'AGENTS.md'), 'Use two spaces for indentation.')
app.setPath('userData', profile)
process.env.Efrex_CONFIG_DIR = config
process.env.CONFIG_DIR = config
delete process.env.NODE_ENV
writeFileSync(path.join(profile, 'workspaces.json'), JSON.stringify([workspace]))

dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [workspace] })
const exported = path.join(directory, 'export.md')
dialog.showSaveDialog = async () => ({ canceled: false, filePath: exported })
const project = path.join(config, 'projects', workspace.replace(/[^a-zA-Z0-9]/g, '-'))
mkdirSync(project, { recursive: true })
const sessionId = randomUUID()
const savedPlan = '# 历史计划\n\n- **保留原文**'
let parentUuid = null
const records = [
  { type: 'user', message: { content: '历史预览测试' } },
  { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'saved', name: 'ExitPlanMode', input: {} }] } },
  { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'saved', content: 'approved' }] },
    desktopPlanReview: { toolUseId: 'saved', plan: savedPlan } },
  { type: 'assistant', message: { content: '完成' } }
].map(item => {
  const record = { ...item, sessionId, cwd: workspace, uuid: randomUUID(), parentUuid }
  parentUuid = record.uuid
  return JSON.stringify(record)
})
writeFileSync(path.join(project, sessionId + '.jsonl'), records.join('\n') + '\n')
let openedFile
shell.openPath = async file => {
  openedFile = file
  return ''
}
let modelInput
let reviewNumber = 0
const server = createServer(async (request, response) => {
  let body = ''
  for await (const chunk of request) body += chunk
  if (!body) {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ data: [{ id: 'local-smoke' }] }))
    return
  }
  modelInput = JSON.parse(body)
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const chunk = (content, finish_reason = null) => `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', model: 'local-smoke', choices: [{ index: 0, delta: content ? { content } : {}, finish_reason }] })}\n\n`
  if (reviewNumber > 0 && reviewNumber <= 2) {
    const delta = { role: 'assistant', tool_calls: [{ index: 0, id: 'review_' + reviewNumber++, type: 'function', function: { name: 'ExitPlanMode', arguments: '{}' } }] }
    response.write('data: ' + JSON.stringify({ id: 'test', object: 'chat.completion.chunk', model: 'local-smoke', choices: [{ index: 0, delta, finish_reason: null }] }) + '\n\n')
    response.end(chunk('', 'tool_calls') + 'data: [DONE]\n\n')
    return
  }
  response.write(chunk('Done'))
  setTimeout(() => { response.end(chunk('', 'stop') + 'data: [DONE]\n\n') }, 100)
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
writeFileSync(path.join(config, 'settings.json'), JSON.stringify({ env: { AUTH_TOKEN: 'fixture', BASE_URL: `http://127.0.0.1:${server.address().port}/v1`, MODEL: 'local-smoke', Provider: 'OPENAI' } }))

await import('../index.js')
async function run() {
  await app.whenReady()
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
  async function until(predicate, label) {
    const deadline = Date.now() + 20000
    while (Date.now() < deadline) { if (await predicate()) return; await delay(50) }
    throw new Error(`Timeout: ${label}`)
  }
  const errors = []
  try {
    await until(() => BrowserWindow.getAllWindows().length === 1, 'window')
    const win = BrowserWindow.getAllWindows()[0]
    win.webContents.setBackgroundThrottling(false)
    win.webContents.on('console-message', details => { if (details.level === 'error') { errors.push(details.message); console.error('RENDERER:', details.message) } })
    const evaluate = source => win.webContents.executeJavaScript(source).catch(error => { console.error('Failed smoke step:', source.slice(0, 160)); throw error })
    await until(() => evaluate("document.querySelector('.shell')?.dataset.sessionReady === 'true'"), 'ready')
    const click = selector => evaluate(`document.querySelector('${selector}').click()`)
    const checkMenu = async selector => {
      await click(selector + ' .square-button')
      await until(() => evaluate("!!document.querySelector('.attachment-menu')"), 'menu')
      await delay(250)
      assert.ok(await evaluate(`(() => {
        const composer = document.querySelector('${selector}').getBoundingClientRect()
        const menu = document.querySelector('.attachment-menu').getBoundingClientRect()
        return Math.abs(composer.width - menu.width) <= 2 && menu.bottom < composer.top
      })()`))
      await click('.attachment-menu [role=menuitemcheckbox]')
    }
    await checkMenu('.composer')
    await until(() => evaluate("!!document.querySelector('.composer .command-editor .plan-token')"), 'home plan')
    assert.equal(await evaluate("document.querySelector('.command-editor').textContent"), '计划模式')
    await evaluate("document.querySelector('.plan-token').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))")
    await until(() => evaluate("document.querySelector('.editor-token-hint:popover-open')?.textContent.includes('/plan')"), 'plan hint')
    assert.equal(await evaluate("!!document.querySelector('.permission-pill')"), false)
    await click('.plan-token')
    await delay(80)
    assert.ok(await evaluate(`(() => {
      const token = document.querySelector('.plan-token')
      const editor = token.parentNode
      window.getSelection().collapse(editor, 0)
      const blocked = !editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
      token.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      return blocked && token.isConnected && window.getSelection().anchorOffset === 1
    })()`))
    await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }))")
    await until(() => evaluate("!document.querySelector('.plan-token')"), 'delete token')
    await delay(250)
    await checkMenu('.composer')
    await evaluate(`(() => {
      const editor = document.querySelector('.command-editor')
      editor.focus()
      document.execCommand('insertText', false, 'Explore this workspace')
    })()`)
    assert.equal(await evaluate("document.querySelector('.command-editor').textContent"), '计划模式Explore this workspace')
    await click('.composer .send-button')
    await until(() => evaluate("!!document.querySelector('.workspace-trust-dialog[open]')"), 'trust')
    await click('.workspace-trust-dialog .settings-save')
    await until(() => !!modelInput, 'first request')
    assert.ok(modelInput.tools.some(t => t.function.name === 'ExitPlanMode'))
    assert.ok(!modelInput.tools.some(t => t.function.name === 'powershell'))
    await until(() => evaluate("!!document.querySelector('.chat-compose .command-editor .plan-token')"), 'chat plan')
    assert.equal(await evaluate("!!document.querySelector('.permission-pill')"), false)
    assert.ok(!JSON.stringify(modelInput.messages).includes('计划模式Explore'))
    await checkMenu('.chat-compose')
    await until(() => evaluate("!!document.querySelector('.chat-compose .is-default')"), 'exit')
    const enter = async text => {
      await evaluate(`(() => {
        const editor = document.querySelector('.command-editor')
        editor.focus()
        document.execCommand('selectAll')
        document.execCommand('insertText', false, ${JSON.stringify(text)})
      })()`)
      await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))")
    }
    await until(() => evaluate("!document.querySelector('.stop-button')"), 'idle')
    await enter('/plan open')
    await until(() => evaluate("document.querySelector('.command-popup')?.textContent.includes('尚未生成')"), 'missing plan')
    const file = JSON.stringify(modelInput.messages).match(/only file you may write or edit is (.+?)\\n/)[1].replaceAll('\\\\', '\\')
    assert.equal(path.dirname(file), path.join(config, 'plans'))
    writeFileSync(file, 'Plan')
    await enter('/plan open')
    await until(() => openedFile === file, 'open current plan')
    await enter('/plan')
    await until(() => evaluate("!!document.querySelector('.chat-compose .command-editor .plan-token')"), 'bare plan')
    await checkMenu('.chat-compose')
    await until(() => evaluate("!!document.querySelector('.chat-compose .is-default')"), 'exit again')
    writeFileSync(file, '## `RedisKeyUtil` 单元测试\n\n- **用户点赞键** 应为 `thumb:42`')
    reviewNumber = 1
    modelInput = null
    await enter('/plan 为 RedisKeyUtil 添加简单单元测试')
    await until(() => !!modelInput, 'plan task')
    assert.ok(modelInput.tools.some(t => t.function.name === 'ExitPlanMode'))
    assert.ok(JSON.stringify(modelInput.messages).includes('为 RedisKeyUtil 添加简单单元测试'))
    assert.ok(!JSON.stringify(modelInput.messages).includes('/plan 为 RedisKeyUtil 添加简单单元测试'))
    const inline = '.chat-message.assistant .plan-review'
    await until(() => evaluate(`document.querySelector('${inline} li strong')?.textContent === '用户点赞键'`), 'inline markdown')
    assert.equal(await evaluate("!!document.querySelector('.chat-footer .tool-permission')"), false)
    assert.equal(await evaluate("document.querySelector('.plan-heading strong').title"), 'RedisKeyUtil 单元测试')
    await click('.plan-heading')
    assert.equal(await evaluate("!!document.querySelector('.plan-body')"), false)
    await click('.plan-heading')
    await evaluate(`(() => {
      const input = document.querySelector('.plan-actions input')
      input.value = '补充测试'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    writeFileSync(file, '## 点赞键测试（修订版）\n\n- 验证 `thumb:42`\n- 验证 `thumb:temp:1200`')
    await click('.plan-revise')
    await until(() => evaluate("document.querySelector('.plan-review h2')?.textContent === '点赞键测试（修订版）'"), 'second plan')
    const states = () => evaluate("[...document.querySelectorAll('.plan-heading')].map(el => el.ariaExpanded)")
    assert.deepEqual(await states(), ['false', 'true'])
    await click('.plan-approve')
    await until(() => evaluate("document.querySelectorAll('.plan-review [role=status]')[1]?.textContent === '已批准'"), 'approval')
    assert.deepEqual(await states(), ['false', 'false'])
    assert.equal(await evaluate("document.querySelectorAll('.plan-body').length"), 0)
    await evaluate("document.querySelectorAll('.plan-heading')[1].click()")
    assert.equal(await evaluate("document.querySelector('.plan-review li:last-child code').textContent"), 'thumb:temp:1200')
    await click('.plan-heading')
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.plan-review h2')].map(el => el.textContent)"), ['RedisKeyUtil 单元测试', '点赞键测试（修订版）'])
    assert.equal(await evaluate("document.querySelector('.plan-review .plan-note')?.textContent"), '补充测试')
    assert.equal(await evaluate("!!document.querySelector('.plan-actions')"), false)
    await until(() => evaluate("[...document.querySelectorAll('.recent-link')].some(el => el.textContent.includes('历史预览测试'))"), 'history entry')
    await evaluate("[...document.querySelectorAll('.recent-link')].find(el => el.textContent.includes('历史预览测试')).click()")
    await until(() => evaluate("document.querySelector('.plan-heading strong')?.textContent === '历史计划'"), 'collapsed history')
    assert.deepEqual(await states(), ['false'])
    await click('.plan-heading')
    assert.equal(await evaluate("document.querySelector('.plan-body li strong').textContent"), '保留原文')
    await click('[aria-label="放大阅读"]')
    await until(() => evaluate("!!document.querySelector('.plan-reader[open] h1')"), 'reader')
    await click('.plan-reader button')
    await click('[aria-label="下载 Markdown"]')
    await until(() => evaluate("document.querySelector('.plan-toolbar small')?.textContent === '已保存'"), 'save plan')
    assert.equal(readFileSync(exported, 'utf8'), savedPlan)
    assert.deepEqual(errors, [])
    console.log('PASS plan menus, first request and exit')
  } finally {
    server.close()
  }
}
run().then(() => app.quit()).catch(error => { console.error(error); app.exit(1) })
