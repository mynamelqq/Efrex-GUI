// Run with: npm run test:electron (uses only a temporary profile and localhost model).
import { app, BrowserWindow } from 'electron'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { SessionRepository } from '../desktop/session-repository.js'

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

const id = randomUUID()
const promptId = randomUUID()
const readId = randomUUID()
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const project = path.join(config, 'projects', workspace.replace(/[^a-zA-Z0-9]/g, '-'))
mkdirSync(project, { recursive: true })
writeFileSync(path.join(project, `${id}.jsonl`), [
  { type: 'mode', mode: 'bypassPermissions' },
  { uuid: promptId, parentUuid: null, type: 'user', cwd: workspace, message: { content: '示例历史' } },
  { uuid: readId, parentUuid: promptId, type: 'assistant', cwd: workspace, message: { content: [
    { type: 'tool_use', id: 'read-image', name: 'Read', input: { file_path: 'preview.png' } }
  ] } },
  { uuid: randomUUID(), parentUuid: readId, type: 'user', cwd: workspace, message: { content: [
    { type: 'tool_result', tool_use_id: 'read-image', content: [
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: png } }
    ] }
  ] } }
].map(item => JSON.stringify(item)).join('\n') + '\n')
const historyDate = new Date('2020-01-01T00:00:00Z')
utimesSync(path.join(project, `${id}.jsonl`), historyDate, historyDate)

let modelRequests = 0
const server = createServer(async (request, response) => {
  let body = ''
  for await (const chunk of request) body += chunk
  if (!body) {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ data: [{ id: 'local-smoke' }] }))
    return
  }
  modelRequests++
  const input = JSON.parse(body)
  const lastUser = input.messages.filter(message => message.role === 'user').at(-1)
  // 项目路径中的 efrex-electron-smoke- 随机后缀也可能以数字开头。
  const marker = JSON.stringify(lastUser?.content || '').match(/(?<!-)smoke-\d\b/)?.[0] || 'smoke'
  response.writeHead(200, { 'Content-Type': 'text/event-stream' })
  const chunk = (content, finish_reason = null) => `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', model: 'local-smoke', choices: [{ index: 0, delta: content ? { content } : {}, finish_reason }] })}\n\n`
  response.write(chunk(`result-${marker}`))
  setTimeout(() => { response.end(chunk('', 'stop') + 'data: [DONE]\n\n') }, 2500)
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
    await until(() => evaluate(`document.querySelector('.shell')?.dataset.sessionReady === 'true' && !!document.querySelector('.recent-link')`), 'history index')
    const typeCommand = value => evaluate(`(() => {
      const input = document.querySelector('.composer textarea, .chat-compose textarea')
      input.focus()
      input.value = ${JSON.stringify(value)}
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    const press = key => evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true, cancelable: true }))`)
    await typeCommand('/')
    await until(() => evaluate("document.querySelectorAll('.command-popup [role=option]').length === 5"), 'slash suggestions')
    assert.deepEqual(await evaluate("[...document.querySelectorAll('.command-popup [role=option]')].map(item => item.textContent.trim())"), ['上下文用量', 'MCP 服务器', '压缩上下文', '计划模式', '创建新分支'])
    await typeCommand('/branch')
    await press('Enter')
    await until(() => evaluate("document.querySelector('.command-popup')?.textContent.includes('暂无可创建分支')"), 'empty branch')
    await press('Escape')
    await typeCommand('/comapct')
    await press('Enter')
    await until(() => evaluate("document.querySelector('.command-popup')?.textContent.includes('暂无可压缩')"), 'empty context')
    await press('Escape')
    await typeCommand('/')
    await press('ArrowDown')
    await press('Tab')
    assert.equal(await evaluate('document.activeElement.value'), '/mcp')
    await press('Escape')
    await typeCommand('')
  const initial = await evaluate('window.agent.snapshot()')
  assert.equal(initial.sessions.find(session => session.id === id).date, historyDate.toISOString())
    assert.equal(await evaluate(`document.querySelectorAll('.recent-link .session-indicator').length`), 0)
    const historyKey = initial.sessions.find(session => session.id === id).sessionKey
    assert.equal(await evaluate(`window.agent.workspaceTrustStatus(${JSON.stringify(workspace)}).then(value => value.trusted)`), false)
    assert.equal(await evaluate(`window.agent.projectContext(${JSON.stringify(workspace)}).then(() => false, () => true)`), true)
    assert.equal(await evaluate(`window.agent.warmup({ sessionKey: ${JSON.stringify(historyKey)} }).then(() => false, () => true)`), true)
    assert.equal(await evaluate(`window.agent.create({ workspace: ${JSON.stringify(workspace)} }).then(() => false, () => true)`), true)
    await evaluate(`document.querySelector('.recent-link').click()`)
    await until(() => evaluate(`!!document.querySelector('.workspace-trust-dialog[open]')`), 'workspace trust prompt')
    await evaluate(`document.querySelector('.workspace-trust-dialog .secondary-button').click()`)
    await until(() => evaluate(`!document.querySelector('.workspace-trust-dialog')`), 'workspace trust cancelled')
    assert.equal(await evaluate(`window.agent.workspaceTrustStatus(${JSON.stringify(workspace)}).then(value => value.trusted)`), false)
    assert.equal(await evaluate(`!!document.querySelector('.chat-compose textarea')`), false)
    await evaluate(`document.querySelector('.recent-link').click()`)
    await until(() => evaluate(`!!document.querySelector('.workspace-trust-dialog[open]')`), 'workspace trust prompt again')
    await evaluate(`document.querySelector('.workspace-trust-dialog .settings-save').click()`)
    await until(() => evaluate(`!!document.querySelector('.chat-compose textarea')`), 'read-only history')
    const preview = await evaluate(`window.agent.projectContext(${JSON.stringify(workspace)})`)
    assert.ok(preview.files.some(file => file.preview.includes('Use two spaces')))
    await checkPermissionModes(win, evaluate, until)
    assert.equal(await evaluate(`window.agent.workspaceTrustStatus(${JSON.stringify(workspace)}).then(value => value.trusted)`), true)
    assert.equal(await evaluate(`window.agent.warmup({ sessionKey: ${JSON.stringify(initial.sessions.find(session => session.id === id).sessionKey)} })`), true)
    await evaluate("document.querySelector('.sidebar-profile').click()")
    assert.equal(await evaluate("document.querySelectorAll('#profile-menu:popover-open button').length"), 4)
    await evaluate("document.querySelector('#profile-menu button').click()")
    await until(() => evaluate("!!document.querySelector('.preferences .settings-form')"), 'general settings')
    assert.equal(await evaluate("document.querySelector('.sidebar').getClientRects().length"), 0)
    await evaluate("document.querySelector('.preferences .project-list button').click()")
    assert.equal(await evaluate("!!document.querySelector('.preferences .loading')"), false, 'preloaded before first project click')
    await until(() => evaluate("!!document.querySelector('.preferences .meter')"), 'project context')
    assert.ok(await evaluate("document.querySelector('.preferences .total').textContent.includes((50000).toLocaleString())"))
    assert.equal(await evaluate("document.querySelector('.preferences .breakdown:last-child small').textContent"), (preview.prompt / 500).toFixed(2) + '%')
    assert.ok(await evaluate("document.querySelector('.preferences .page').textContent.includes('AGENTS.md')"))
    assert.ok(await evaluate("document.querySelector('.preferences .preview').textContent.includes('Use two spaces')"))
    assert.equal(await evaluate("document.querySelector('.preferences .page').textContent.includes('local-smoke')"), false)
    await evaluate("document.querySelector('.window-bar-left .window-bar-toggle').click()")
    assert.equal(await evaluate("document.querySelector('.preferences nav').getClientRects().length"), 0)
    await evaluate("document.querySelector('.window-bar-toggle').click()")
    await evaluate("document.querySelector('.window-nav-btn').click()")
    assert.ok(await evaluate("document.querySelector('.preferences .settings-form').getClientRects().length"))
    await evaluate("document.querySelector('.window-nav-btn:last-child').click()")
    assert.equal(await evaluate("!!document.querySelector('.preferences .loading')"), false)
    await until(() => evaluate("!!document.querySelector('.preferences .meter')"), 'forward to project')
    await evaluate("document.querySelector('.preferences nav button').click()")
    await until(() => evaluate("!document.querySelector('.preferences')"), 'return to chat')
    const thumbnail = '.agent-run > .accordion-panel .tool-activity-group > .accordion-panel .step-tool .message-image img'
    await typeCommand('/st')
    await press('Enter')
    await until(() => evaluate("!!document.querySelector('.command-popup progress')"), 'context usage')
    await press('Escape')
    await typeCommand('/mcp')
    await evaluate("document.querySelector('.chat-compose .send-button').click()")
    await until(() => evaluate("document.querySelector('.command-popup')?.textContent.includes('未配置')"), 'MCP list')
    await press('Escape')
    assert.equal(modelRequests, 0)
    await until(() => evaluate(`!!document.querySelector('${thumbnail}')?.closest('[inert]')`), 'collapsed read image history')
    await evaluate(`document.querySelector('.agent-run-toggle').click()`)
    await evaluate(`document.querySelector('.tool-activity-toggle').click()`)
    await until(() => evaluate(`document.querySelector('${thumbnail}')?.naturalWidth === 1 && !document.querySelector('${thumbnail}').closest('[inert]')`), 'read image thumbnail')
    assert.equal(await evaluate(`document.querySelector('.agent-run').textContent.includes('iVBOR')`), false)
    await evaluate(`document.querySelector('.agent-run .message-image').click()`)
    await until(() => evaluate(`document.querySelector('.image-lightbox-title')?.textContent === 'preview.png'`), 'read image lightbox')
    await evaluate(`document.querySelector('.image-lightbox-close').click()`)
    await evaluate(`document.querySelector('.agent-run-toggle').click()`)
    await until(() => evaluate(`!!document.querySelector('.agent-run > .accordion-panel[inert]:not(.is-open) .message-image') && !document.querySelector('.agent-run > .message-images')`), 'collapsed run hides read images')
    assert.equal(await evaluate(`(() => {
      const panel = document.querySelector('.agent-run > .accordion-panel')
      for (const transition of panel.getAnimations()) transition.finish()
      return panel.offsetHeight
    })()`), 0)
    assert.equal(modelRequests, 0)
    const warmed = (await evaluate('window.agent.snapshot()')).sessions.find(session => session.id === id)
    assert.equal(warmed.status, 'idle')
    assert.equal(warmed.date, historyDate.toISOString())
    await evaluate(`(() => { const input = document.querySelector('.chat-compose textarea'); input.value = '历史草稿'; input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await evaluate(`document.querySelector('.new-task').click()`)
    await until(() => evaluate(`!!document.querySelector('.hero textarea')`), 'new task')
    await evaluate(`[...document.querySelectorAll('.recent-link')].find(link => link.textContent.includes('示例历史')).click()`)
    await until(() => evaluate(`document.querySelector('.chat-compose textarea')?.value === '历史草稿'`), 'draft restored')
    await until(() => evaluate(`window.agent.snapshot().then(snapshot => Object.values(snapshot.drafts).some(draft => draft.text === '历史草稿'))`), 'draft saved before reload')

    const toggleHistoryPin = async label => {
      await evaluate(`[...document.querySelectorAll('.recent-link')].find(link => link.textContent.includes('示例历史')).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 110, clientY: 150 }))`)
      await until(() => evaluate(`!!document.querySelector('.project-context-menu[aria-label="会话操作"]')`), 'pin menu')
      await evaluate(`[...document.querySelectorAll('.project-context-item')].find(item => item.querySelector('.project-context-item-main').textContent.trim() === '${label}').click()`)
    }
    await toggleHistoryPin('置顶')
    await until(() => evaluate("!!document.querySelector('.recent-link .session-pin')"), 'pin history')
    const sessions = await evaluate(`(async () => {
      const sessions = []
      for (let index = 0; index < 7; index++) {
        const session = await window.agent.create({ workspace: ${JSON.stringify(workspace)} })
        await window.agent.send({ sessionKey: session.sessionKey, submissionId: crypto.randomUUID(), text: 'smoke-' + index })
        sessions.push(session)
      }
      return sessions
    })()`)
    await until(() => evaluate(`window.agent.snapshot().then(snapshot => snapshot.sessions.filter(session => ['starting', 'running', 'waiting'].includes(session.status)).length === 6)`), 'six tasks after reclaiming the warmup worker')
    const snapshot = await evaluate('window.agent.snapshot()')
    assert.equal(snapshot.sessions.filter(session => ['starting', 'running', 'waiting'].includes(session.status)).length, 6)
    assert.equal(snapshot.sessions.find(session => session.id === sessions.at(-1).id).status, 'queued')
    const attached = new Promise(resolve => win.webContents.once('did-finish-load', resolve))
    win.reload()
    await attached
    const checkMotion = async (selector, animation) => {
      await until(() => evaluate(`!!document.querySelector('${selector}')`), selector)
      const actual = await evaluate(`getComputedStyle(document.querySelector('${selector}')).animationName`)
      const reduced = await evaluate(`matchMedia('(prefers-reduced-motion: reduce)').matches`)
      const forced = await evaluate(`matchMedia('(forced-colors: active)').matches`)
      assert.equal(actual, reduced || (forced && animation === 'thinking-shimmer') ? 'none' : animation)
    }
    await checkMotion('.recent-link .session-indicator.is-running .icon:has(.loader-arc)', 'session-spin')
    assert.equal(await evaluate(`[...document.querySelectorAll('.session-indicator.is-running')].every(item =>
      item.getBoundingClientRect().left >= item.previousElementSibling.getBoundingClientRect().right)`), true)
    await win.webContents.capturePage().then(image => writeFileSync(path.join(directory, 'sidebar-running.png'), image.toPNG())).catch(error => console.warn('Optional screenshot:', error.message))
    await evaluate('windowControls.close()')
    assert.equal(win.isVisible(), false)
    await until(async () => {
      const current = await evaluate('window.agent.snapshot()')
      return sessions.every(session => current.sessions.find(item => item.id === session.id)?.status === 'idle')
    }, 'hidden-window execution and queue')
    const timedKey = sessions.at(-1).sessionKey
    const timedSession = await evaluate(`window.agent.load({sessionKey: ${JSON.stringify(timedKey)}})`)
    const { durationMs, runStartedAt, runEndedAt } = timedSession.messages.at(-1)
    assert.ok(durationMs >= 2500)
    assert.equal(runEndedAt - runStartedAt, durationMs)
    writeFileSync(path.join(directory, 'timing.json'), JSON.stringify({ timedKey, durationMs, runStartedAt, runEndedAt }))
    win.show()
    const loaded = new Promise(resolve => win.webContents.once('did-finish-load', resolve))
    win.reload()
    await loaded
    await until(() => evaluate("!!document.querySelector('.sidebar-show-more')"), 'session list')
    assert.equal(await evaluate("document.querySelector('.recent-link .session-link-title').textContent"), '示例历史')
    await toggleHistoryPin('取消置顶')
    await until(() => evaluate("!document.querySelector('.recent-link .session-pin') && !document.querySelector('.recent-link').textContent.includes('示例历史')"), 'restore date order')
    await evaluate(`document.querySelector('.sidebar-show-more[aria-expanded=false]')?.click()`)
    await until(() => evaluate(`[...document.querySelectorAll('.recent-link')].some(link => link.textContent.includes('smoke-0'))`), 'renderer reattachment')
    await evaluate(`[...document.querySelectorAll('.recent-link')].find(link => link.textContent.includes('smoke-0')).click()`)
    await until(() => evaluate(`document.querySelector('.chat-stream')?.textContent.includes('result-smoke-0')`), 'session-specific output')
    assert.equal(await evaluate(`[...document.querySelectorAll('.recent-link')].some(link => link.disabled)`), false)
    const typeMessage = text => evaluate(`(() => { const input = document.querySelector('.chat-compose textarea'); input.value = ${JSON.stringify(text)}; input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await typeMessage('smoke-6')
    await evaluate(`document.querySelector('.chat-compose .send-button').click()`)
    await until(() => evaluate(`!!document.querySelector('.chat-compose .stop-button')`), 'stop button after send')
    await checkMotion('.agent-run-toggle.running .run-label', 'thinking-shimmer')
    await typeMessage('smoke-7')
    await until(() => evaluate(`!!document.querySelector('.chat-compose .send-button') && !document.querySelector('.chat-compose .stop-button')`), 'send button while agent runs')
    await evaluate(`document.querySelector('.chat-compose .send-button').click()`)
    await until(() => evaluate(`document.querySelectorAll('.queued-message').length === 1 && document.querySelector('.chat-compose textarea').value === ''`), 'queued message preview')
    await typeMessage('smoke-8')
    await evaluate(`document.querySelector('.chat-compose .send-button').click()`)
    await until(() => evaluate(`document.querySelectorAll('.queued-message').length === 2`), 'second queued message')
    await typeMessage('smoke-9')
    await evaluate(`document.querySelector('.chat-compose .send-button').click()`)
    await until(() => evaluate(`document.querySelectorAll('.queued-message').length === 3`), 'message to undo')
    await typeMessage('覆盖前的草稿')
    await evaluate(`document.querySelectorAll('.queued-message-edit')[2].click()`)
    await until(() => evaluate(`document.querySelectorAll('.queued-message').length === 2 && document.querySelector('.chat-compose textarea').value === 'smoke-9' && document.activeElement === document.querySelector('.chat-compose textarea')`), 'edit removes queued message and replaces focused draft')
    await evaluate(`document.querySelector('.chat-compose .send-button').click()`)
    await until(() => evaluate(`document.querySelectorAll('.queued-message').length === 3`), 'requeue edited message')
    await evaluate(`document.querySelectorAll('.queued-message-undo')[2].click()`)
    await until(() => evaluate(`document.querySelectorAll('.queued-message').length === 2 && !document.querySelector('.queued-messages').textContent.includes('smoke-9')`), 'undo queued message')
    await win.webContents.capturePage().then(image => writeFileSync(path.join(directory, 'message-queue.png'), image.toPNG())).catch(error => console.warn('Optional screenshot:', error.message))
    await evaluate(`document.querySelectorAll('.queued-message-send')[1].click()`)
    await until(() => evaluate(`document.querySelector('.chat-stream')?.textContent.includes('result-smoke-8')`), 'immediate interrupt and send')
    await until(() => evaluate(`document.querySelector('.chat-stream')?.textContent.includes('result-smoke-7') && !document.querySelector('.queued-messages')`), 'automatic queue continuation')
    assert.deepEqual(await evaluate(`[...document.querySelectorAll('.chat-message.user .chat-text')].map(item => item.textContent).slice(-3)`), ['smoke-6', 'smoke-8', 'smoke-7'])
    await until(() => evaluate("!document.querySelector('.chat-compose .stop-button')"), 'idle before compact')
    const beforeCompact = modelRequests
    await typeCommand('/br')
    await press('Enter')
    await until(() => evaluate("!!document.querySelector('.branch-origin-title.is-link')"), 'branch from latest reply')
    const branchKey = await evaluate("window.agent.snapshot().then(snapshot => snapshot.sessions.find(item => item.branchOrigin).sessionKey)")
    const requestDelete = async () => {
      await evaluate("document.querySelector('.recent-link.is-active').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 110, clientY: 150 }))")
      await until(() => evaluate("!!document.querySelector('.project-context-item.is-danger')"), 'delete menu item')
      await evaluate("document.querySelector('.project-context-item.is-danger').click()")
      await until(() => evaluate("!!document.querySelector('.delete-session[open]')"), 'confirm delete')
    }
    await requestDelete()
    assert.ok(await evaluate("document.activeElement.matches('.delete-session .secondary-button')"))
    await evaluate("document.querySelector('.delete-session .secondary-button').click()")
    assert.ok(await evaluate(`window.agent.history().then(items => items.some(item => item.sessionKey === ${JSON.stringify(branchKey)}))`))
    assert.ok(await evaluate("document.querySelector('.chat-stream').textContent.includes('result-smoke-7')"))
    assert.equal(modelRequests, beforeCompact)
    await evaluate("document.querySelector('.branch-origin-title.is-link').click()")
    await until(() => evaluate("!document.querySelector('.branch-origin') && document.querySelector('.chat-compose textarea')?.value === ''"), 'back to original chat')
    await evaluate("document.querySelector('.window-nav-btn').click()")
    await until(() => evaluate("!!document.querySelector('.branch-origin')"), 'reopen branch')
    await typeCommand('删除分支草稿')
    await requestDelete()
    await evaluate("document.querySelector('.delete-session .confirm-delete').click()")
    await until(() => evaluate("!document.querySelector('.delete-session') && !!document.querySelector('.composer textarea')"), 'deleted active branch')
    assert.equal(await evaluate(`window.agent.history().then(items => items.some(item => item.sessionKey === ${JSON.stringify(branchKey)}))`), false)
    assert.equal(await evaluate(`window.agent.snapshot().then(snapshot => !!snapshot.drafts[${JSON.stringify(branchKey)}])`), false)
    await evaluate("document.querySelector('.window-nav-btn').click()")
    await until(() => evaluate("document.querySelector('.chat-stream')?.textContent.includes('result-smoke-7') && !document.querySelector('.branch-origin')"), 'source preserved after branch deletion')
    await typeCommand('/comp')
    await press('Enter')
    await until(() => evaluate("document.querySelector('.chat-message.compact')?.textContent.includes('正在压缩')"), 'manual compaction')
    await until(() => evaluate("document.querySelector('.chat-message.compact')?.textContent.includes('已压缩')"), 'manual compact complete')
    assert.equal(modelRequests, beforeCompact + 1)
    assert.equal(await evaluate("document.querySelector('.chat-compose textarea').value"), '')
    assert.equal(await evaluate("document.querySelector('.chat-stream').textContent.includes('/compact')"), false)
    await evaluate(`document.querySelector('.sidebar-show-more[aria-expanded=false]')?.click()`)
    await until(() => evaluate(`[...document.querySelectorAll('.recent-link')].some(link => link.textContent.includes('示例历史'))`), 'expanded history')
    assert.equal(await evaluate(`!![...document.querySelectorAll('.recent-link')].find(link => link.textContent.includes('示例历史')).querySelector('.session-indicator')`), false)
    await evaluate(`[...document.querySelectorAll('.recent-link')].find(link => link.textContent.includes('示例历史')).click()`)
    await until(() => evaluate(`document.querySelector('.chat-compose textarea')?.value === '历史草稿'`), 'persistent draft after reload')
    await evaluate(`document.querySelector('.recent-link.is-active').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 120, clientY: 160 }))`)
    await until(() => evaluate(`!!document.querySelector('.project-context-menu[aria-label="会话操作"]')`), 'session context menu')
    await evaluate("document.querySelector('.project-context-item').click()")
    await until(() => evaluate("document.activeElement.matches('.chat-header h2 input')"), 'inline rename')
    await evaluate(`(() => {
      const input = document.querySelector('.chat-header h2 input')
      input.value = '  更名后的会话  '
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
    await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))")
    await until(() => evaluate(`!document.querySelector('.rename-session') && document.querySelector('.recent-link.is-active .session-link-title')?.textContent === '更名后的会话' && document.querySelector('.chat-header-title h2')?.textContent === '更名后的会话'`), 'renamed sidebar and chat')
    assert.equal(await evaluate(`window.agent.history().then(items => items.find(item => item.id === '${id}').title)`), '更名后的会话')
    assert.equal(await evaluate(`document.querySelectorAll('.agent-run-toggle.running').length`), 0)
    assert.equal(errors.length, 0, errors.join('\n'))
    const saved = new SessionRepository(path.join(profile, 'session-state')).snapshotDrafts()
    assert.ok(Object.values(saved).some(draft => draft.text === '历史草稿'))
    const draftSession = (await evaluate('window.agent.snapshot()')).sessions.find(session => session.id === id)
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2Xf3sAAAAASUVORK5CYII='
    await evaluate(`window.agent.saveDraft({ key: ${JSON.stringify(draftSession.sessionKey)}, draft: { text: '历史草稿', revision: ${Date.now() + 1000}, attachments: [
      { id: 'inline', kind: 'image', name: '草稿图片.png', mediaType: 'image/png', base64: '${png}' },
      { id: 'external', kind: 'file', name: 'selected.txt', path: ${JSON.stringify(path.join(workspace, 'selected.txt'))} }
    ] } })`)
    console.log('PASS Electron IPC: slash commands, FIFO queue, message queue, interrupt and send, hidden-window execution, navigation, renderer reload and persistent drafts')
    console.log(`SMOKE_PROFILE=${directory}`)
    if (process.env.EFREX_SMOKE_HOLD) await delay(60000)
    app.quit()
  } catch (error) {
    console.error(error)
    const win = BrowserWindow.getAllWindows()[0]
    if (win && !win.webContents.isDestroyed()) {
      console.error('Failed state:', await win.webContents.executeJavaScript(`JSON.stringify({ error: document.querySelector('.chat-error')?.textContent, queue: document.querySelector('.queued-messages')?.textContent, messages: document.querySelector('.chat-stream')?.textContent })`))
    }
    process.exitCode = 1
    app.quit()
  }
  app.once('will-quit', () => { server.close(); if (process.exitCode) app.exit(process.exitCode) })
}
async function checkPermissionModes(win, evaluate, until) {
  const shiftTab = (selector, extra = {}) => evaluate(`(() => {
    const el = document.querySelector('${selector}')
    el.focus()
    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true, ...${JSON.stringify(extra)} })
    el.dispatchEvent(event)
    return event.defaultPrevented
  })()`)
  const waitForMode = label => until(() => evaluate(label === 'Plan Mode'
    ? "!!document.querySelector('.chat-compose .plan-token')"
    : `document.querySelector('.permission-pill:enabled')?.textContent.trim() === '${label}'`), label)
  const chooseBypass = async () => {
    await evaluate(`document.querySelector('.permission-picker > button').click()`)
    await evaluate(`document.querySelector('.permission-menu:not(.permission-menu-leave-active) .permission-menu-item.is-danger').click()`)
    await until(() => evaluate(`!!document.querySelector('.bypass-dialog[open]')`), 'Bypass dialog')
    assert.equal(await evaluate(`document.activeElement.matches('.bypass-cancel')`), true)
    assert.equal(await evaluate(`document.querySelector('#bypass-workspace').textContent.trim()`), workspace)
    assert.equal(await evaluate(`document.querySelector('.chat-compose .plan-token').textContent.trim()`), '计划模式')
  }
  await waitForMode('Default')
  const input = '.chat-compose textarea'
  assert.equal(await shiftTab('.permission-pill'), false)
  assert.equal(await shiftTab('.recent-link'), false)
  assert.equal(await shiftTab(input, { ctrlKey: true }), false)
  assert.equal(await shiftTab(input, { isComposing: true }), false)
  for (const mode of ['Plan Mode', 'Accept edits', 'Default', 'Plan Mode']) {
    assert.equal(await shiftTab(input), true)
    await waitForMode(mode)
  }
  await chooseBypass()
  await evaluate(`Promise.all(document.querySelector('.bypass-dialog').getAnimations().map(animation => animation.finished)).then(() => true)`)
  await win.webContents.capturePage().then(image => writeFileSync(path.join(directory, 'bypass-dialog.png'), image.toPNG())).catch(error => console.warn('Optional screenshot:', error.message))
  await evaluate(`document.querySelector('.bypass-cancel').click()`)
  await waitForMode('Plan Mode')
  assert.equal(await evaluate(`document.activeElement.matches('.chat-compose textarea')`), true)
  await chooseBypass()
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
  win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
  await waitForMode('Plan Mode')
  await chooseBypass()
  await evaluate(`document.querySelector('.bypass-confirm').click()`)
  await waitForMode('Bypass')
  assert.equal(await shiftTab(input), true)
  await waitForMode('Default')
  console.log('PASS Electron permission shortcuts, history, Vue Bypass cancel, Escape and confirmation')
}

void run().catch(error => { console.error(error); app.exit(1) })
