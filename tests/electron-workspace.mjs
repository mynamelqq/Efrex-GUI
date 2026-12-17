import { app, BrowserWindow } from 'electron'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const base = mkdtempSync(path.join(tmpdir(), 'efrex-panels-'))
const profile = path.join(base, 'profile')
const config = path.join(base, 'config')
mkdirSync(profile)
app.setPath('userData', profile)
process.env.Efrex_CONFIG_DIR = config
process.env.CONFIG_DIR = config
delete process.env.NODE_ENV

const roots = ['alpha', 'beta'].map(name => path.join(base, name))
writeFileSync(path.join(profile, 'workspaces.json'), JSON.stringify(roots))
for (const cwd of roots) {
  mkdirSync(path.join(cwd, 'src'), { recursive: true })
  const project = path.join(config, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(project, { recursive: true })
  const message = { content: 'workspace-' + path.basename(cwd) }
  const filePath = path.join(cwd, 'ReadMe.md')
  const tool = { type: 'tool_use', id: randomUUID(), name: 'Write', input: { file_path: filePath, content: '# Hello' } }
  const result = { type: 'tool_result', tool_use_id: tool.id, content: 'File created successfully at: ' + filePath }
  const user = { uuid: randomUUID(), parentUuid: null, type: 'user', cwd, message }
  const assistant = { uuid: randomUUID(), parentUuid: user.uuid, type: 'assistant', cwd, message: { role: 'assistant', content: [tool] } }
  const response = {
    uuid: randomUUID(), parentUuid: assistant.uuid, type: 'user', cwd, message: { role: 'user', content: [result] },
    toolUseResult: { type: 'create', filePath, content: '# Hello', originalFile: null }
  }
  const reply = {
    uuid: randomUUID(), parentUuid: response.uuid, type: 'assistant', cwd,
    message: { role: 'assistant', content: [{ type: 'text', text: '入口文件 [index.js](src/index.js)，使用说明见 [ReadMe.md](ReadMe.md)。参考 [Material Icon Theme](https://www.npmjs.com/package/material-icon-theme)。' }] }
  }
  const entries = [user, assistant, response]
  if (cwd === roots[0]) {
    reply.message.content[0].text = [
      '## 汉诺塔求解',
      reply.message.content[0].text,
      '- 从标准输入读取 `n`，支持多组数据。\n- 按照 **起点 → 终点** 的顺序输出每次移动。',
      '> 输入 0 或读到文件末尾时，程序结束。',
      '### 编译与运行',
      '~~~js\nconst input = [1, 2, 3]\nconst moves = input.map(n => 2 ** n - 1)\nconsole.log(moves) // ' + 'long line '.repeat(16) + '\n~~~',
      '| 圆盘数 | 移动次数 | 空间复杂度 |\n| :--- | ---: | :--- |\n| 3 | 7 | O(n) |\n| 8 | 255 | O(n) |'
    ].join('\n\n')
    const source = path.join(cwd, 'src', 'hanoi.cpp')
    const edit = { ...tool, id: randomUUID(), input: { file_path: source, content: 'int main() {\n  return 0;\n}' } }
    const step = { ...assistant, uuid: randomUUID(), parentUuid: response.uuid, message: { role: 'assistant', content: [edit] } }
    const update = {
      ...response, uuid: randomUUID(), parentUuid: step.uuid,
      message: { role: 'user', content: [{ ...result, tool_use_id: edit.id, content: 'File updated: ' + source }] },
      toolUseResult: { type: 'update', filePath: source, content: edit.input.content, originalFile: 'int main() {}' }
    }
    entries.push(step, update)
    const obsolete = path.join(cwd, 'src', 'obsolete.js')
    const deletion = { ...tool, id: randomUUID(), name: 'Delete', input: { file_path: obsolete } }
    const deleting = { ...step, uuid: randomUUID(), parentUuid: update.uuid, message: { role: 'assistant', content: [deletion] } }
    const deleted = {
      ...response, uuid: randomUUID(), parentUuid: deleting.uuid,
      message: { role: 'user', content: [{ ...result, tool_use_id: deletion.id, content: 'Deleted ' + obsolete }] },
      toolUseResult: { type: 'delete', filePath: obsolete, originalFile: 'const obsolete = true\n' }
    }
    entries.push(deleting, deleted)
    reply.parentUuid = deleted.uuid
  }
  entries.push(reply)
  if (cwd === roots[1]) {
    for (let i = 1; i <= 500; i++) {
      const question = { ...user, uuid: randomUUID(), parentUuid: entries.at(-1).uuid, message: { content: 'question-' + i } }
      const text = 'answer-' + i + '\n\n' + 'variable height\n'.repeat(i % 9)
      entries.push(question, { ...reply, uuid: randomUUID(), parentUuid: question.uuid, message: { role: 'assistant', content: [{ type: 'text', text }] } })
    }
  }
  const history = entries.map(entry => JSON.stringify(entry)).join('\n')
  writeFileSync(path.join(project, randomUUID() + '.jsonl'), history + '\n')
  writeFileSync(path.join(cwd, 'src', 'index.js'), Array.from({ length: 200 }, (_, i) => 'export const number' + i + ' = ' + i).join('\n'))
  writeFileSync(path.join(cwd, 'src', 'app.component.ts'), 'export class App {}')
  writeFileSync(path.join(cwd, 'ReadMe.md'), '# Hello')
}

await import('../index.js')
async function run() {
  await app.whenReady()
  let win
  try {
    for (let i = 0; i < 100 && !win; i++) {
      win = BrowserWindow.getAllWindows()[0]
      await delay(50)
    }
    const evaluate = source => win.webContents.executeJavaScript(source)
    const until = async source => {
      const deadline = Date.now() + 12000
      while (Date.now() < deadline) {
        if (await evaluate(source)) return
        await delay(60)
      }
      throw new Error('Timeout ' + source)
    }
    await until("document.querySelector('.shell')?.dataset.sessionReady === 'true' && document.querySelectorAll('.recent-link').length >= 2")
    await evaluate(`
      window.visibleElement = (selector, text = '') => [...document.querySelectorAll(selector)]
        .find(el => el.getClientRects().length && el.textContent.includes(text))
      true
    `)
    const click = async (selector, text = '') => {
      const expr = 'visibleElement(' + JSON.stringify(selector) + ',' + JSON.stringify(text) + ')'
      await until('!!' + expr)
      await evaluate(expr + '.click()')
    }
    const select = async (name, trust = false) => {
      await click('.recent-link', 'workspace-' + name)
      if (trust) await click('.workspace-trust-dialog .settings-save')
      await until("visibleElement('.chat-messages')?.textContent.includes('workspace-" + name + "')")
    }
    const terminal = async root => {
      await click('[aria-label="展开侧栏"]')
      await click('.side-tab-entry', '终端')
      await until("!!visibleElement('.sidebar-terminal .xterm')")
      await until("!!visibleElement('.side-tab-select')?.title.includes(" + JSON.stringify(root) + ")")
      return evaluate("visibleElement('.side-tab-select').id.slice('side-tab-'.length)")
    }
    await click('[aria-label="搜索任务"]')
    await evaluate("const search = document.querySelector('.sidebar-search input'); search.value = 'alpha'; search.dispatchEvent(new Event('input', { bubbles: true }))")
    await until("!!visibleElement('.recent-link', 'alpha') && !visibleElement('.recent-link', 'beta')")
    await evaluate("search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
    await until("!!visibleElement('.recent-link', 'beta')")
    const markAlpha = async label => {
      await evaluate("visibleElement('.recent-link', 'alpha').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 110, clientY: 150 }))")
      await click('.project-context-item', label)
      await until("!visibleElement('.project-context-menu')")
    }
    await markAlpha('标记为未读')
    assert.ok(await evaluate("!!visibleElement('.recent-link', 'alpha').querySelector('.session-unread-dot')"))
    assert.equal(await evaluate("!!visibleElement('.recent-link.is-active, .workspace-trust-dialog[open], .rename-session[open]')"), false)
    await markAlpha('标记为已读')
    assert.equal(await evaluate("!!visibleElement('.session-unread-dot')"), false)
    await markAlpha('标记为未读')
    await click('.window-bar-toggle')
    assert.equal(await evaluate("document.querySelector('.sidebar').offsetWidth"), 0)
    await click('.window-bar-toggle')
    await until("!!visibleElement('.sidebar-profile')")
    await select('alpha', true)
    assert.equal(await evaluate("!!visibleElement('.session-unread-dot')"), false)
    await until("!!visibleElement('.md-code-block pre')")
    assert.equal(await evaluate("visibleElement('.md-code-block pre').scrollWidth > visibleElement('.md-code-block pre').clientWidth"), true)
    await click('[data-wrap-code]')
    await until("visibleElement('.md-code-block pre').scrollWidth === visibleElement('.md-code-block pre').clientWidth")
    await click('[data-wrap-code]')
    assert.equal(await evaluate("getComputedStyle(visibleElement('.md-table td:nth-child(2)')).textAlign"), 'right')
    await evaluate("Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async text => { window.copiedCode = text } })")
    await click('[data-copy-code]')
    await until("!!visibleElement('[data-copy-code]', '已复制') && window.copiedCode === visibleElement('.md-code-block code').textContent")
    await evaluate("delete navigator.clipboard.writeText")
    await click('.changed-files-toggle')
    await until("!!visibleElement('.changed-file-row .file-icon--cpp')")
    assert.ok(await evaluate(`(() => {
      const row = visibleElement('.changed-file-row', 'hanoi.cpp')
      return row.querySelector('.file-name').getBoundingClientRect().left -
        row.querySelector('.file-icon').getBoundingClientRect().right >= 6
    })()`))
    assert.equal(await evaluate("visibleElement('.changed-file-row', 'hanoi.cpp').querySelector('.file-dir').textContent"), 'src/')
    assert.equal(await evaluate("visibleElement('.changed-file-row', 'obsolete.js').querySelector('.file-status').textContent.trim()"), '删除')
    await click('.changed-file-row', 'obsolete.js')
    await until("!!visibleElement('.changes-diff-row.is-remove', 'const obsolete = true')")
    await click('.side-tab-close')
    await until("!visibleElement('.chat-side-panel')")
    if (process.env.EFREX_SIDEBAR_SCREENSHOT) {
      await delay(350)
      writeFileSync(process.env.EFREX_SIDEBAR_SCREENSHOT, (await win.webContents.capturePage()).resize({ width: 1400 }).toPNG())
    }
    await click('.sidebar-profile')
    await click('.settings-close')
    await until("!!visibleElement('.md-file-link .file-icon--js')")
    assert.equal(await evaluate("visibleElement('.md-file-link').title"), 'src/index.js')
    assert.equal(await evaluate("visibleElement('.markdown-content a', 'Material Icon Theme').querySelector('.file-icon')"), null)
    await click('.md-file-link .md-file-icon')
    await until("!!visibleElement('.reader', 'number0')")
    await click('.markdown-content a', 'ReadMe.md')
    await until("!!visibleElement('.reader', '# Hello')")
    assert.equal(await evaluate("document.querySelectorAll('.files-panel').length"), 1)
    await click('[aria-label="显示目录"]')
    await click('.side-tab-close')
    await until("!visibleElement('.chat-side-panel')")
    const first = await terminal(roots[0])
    await evaluate(`window.sidebarTerminal.write('${first}', "cd src\\r")`)
    await click('[aria-label="新标签页"]')
    await click('.side-tab-entry', '文件')
    await click('[aria-label="新标签页"]')
    await click('.side-tab-entry', '文件')
    assert.equal(await evaluate("document.querySelectorAll('.side-tab').length"), 2)
    await evaluate("visibleElement('.chat-splitter').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true }))")
    await until("!!visibleElement('.files-panel.narrow')")
    await click('.tree-item', 'ReadMe.md')
    await until("visibleElement('.reader')?.textContent.includes('Hello') && !visibleElement('.file-tree')")
    await click('[aria-label="显示目录"]')
    await click('[aria-label="侧栏全屏"]')
    await until("!!visibleElement('.files-panel:not(.narrow)')")
    await click('.tree-item', 'src')
    await until("visibleElement('.tree-item', 'app.component.ts')?.querySelector('img')?.naturalWidth > 0")
    await click('.tree-item', 'index.js')
    await until("!!visibleElement('.reader')?.textContent.includes('number199')")
    await evaluate("visibleElement('.reader').scrollTop = 510")
    await delay(120)
    if (process.env.EFREX_PANEL_SCREENSHOT) {
      writeFileSync(process.env.EFREX_PANEL_SCREENSHOT, (await win.webContents.capturePage()).toPNG())
    }
    const dragTree = async width => {
      const { x, y, right } = await evaluate(`(() => {
        const rect = visibleElement('.tree-resize').getBoundingClientRect()
        return {
          x: Math.round(rect.left + rect.width / 2),
          y: Math.round(rect.top + rect.height / 2),
          right: Math.round(visibleElement('.files-panel').getBoundingClientRect().right)
        }
      })()`)
      const send = (type, x) => win.webContents.sendInputEvent({
        type, x, y, button: 'left', clickCount: 1,
        modifiers: type === 'mouseUp' ? [] : ['leftButtonDown']
      })
      send('mouseDown', x)
      send('mouseMove', right - width)
      await delay(60)
      send('mouseUp', right - width)
    }
    await dragTree(210)
    await until("Math.abs(visibleElement('.tree-panel').offsetWidth - 210) < 3")
    await dragTree(8)
    await until("!visibleElement('.tree-panel') && visibleElement('.file-preview').offsetWidth === visibleElement('.files-panel').offsetWidth")
    assert.equal(await evaluate("visibleElement('.reader').scrollTop"), 510)
    await click('[aria-label="显示目录"]')
    await until("Math.abs(visibleElement('.tree-panel').offsetWidth - 210) < 3 && !!visibleElement('.tree-item', 'index.js')")
    await click('[aria-label="刷新"]')
    await until("visibleElement('.reader')?.scrollTop === 510")
    await click('.tree-item', 'ReadMe.md')
    await click('.tree-item', 'index.js')
    await until("visibleElement('.reader')?.scrollTop === 510")
    const command = process.platform === 'win32' ? "Start-Sleep -Milliseconds 750; Write-Output ('done' + 123)" : 'sleep 1 && echo done$((123))'
    await evaluate('window.sidebarTerminal.write(' + JSON.stringify(first) + ', ' + JSON.stringify(command + '\r') + ')')
    await click('.new-task')
    await until("!!visibleElement('.hero textarea')")
    await click('.hero-header [aria-controls="chat-side-panel"]')
    await until("!!visibleElement('.side-tab-entry', '文件') && !!visibleElement('.hero textarea')")
    await click('.chat-side-panel [aria-label="收起侧栏"]')
    await until("document.activeElement === visibleElement('.hero-header button') && !visibleElement('.chat-side-panel')")
    await select('beta', true)
    await until("!!visibleElement('.changed-files-toggle', '新建 1 个文件')")
    assert.equal(await evaluate("visibleElement('.changed-files-toggle').getAttribute('aria-expanded')"), 'false')
    assert.equal(await evaluate("visibleElement('.changed-file-row').closest('.accordion-panel').inert"), true)
    if (process.env.EFREX_SINGLE_SCREENSHOT) {
      await delay(350)
      writeFileSync(process.env.EFREX_SINGLE_SCREENSHOT, (await win.webContents.capturePage()).resize({ width: 1200 }).toPNG())
    }
    await click('.changed-files-toggle')
    await until("!!visibleElement('.changed-file-row', 'ReadMe.md') && !visibleElement('.changed-file-row').closest('.accordion-panel').inert")
    await click('.changed-files-toggle')
    const second = await terminal(roots[1])
    assert.notEqual(first, second)
    assert.equal(await evaluate("document.querySelectorAll('.xterm').length"), 2)
    await delay(1200)
    await select('alpha')
    await until("visibleElement('.reader')?.scrollTop === 510 && !!visibleElement('.is-panel-fullscreen')")
    await click('.side-tab-select', process.platform === 'win32' ? 'PowerShell' : '')
    await until("!!visibleElement('.xterm-rows')?.textContent.includes('alpha" + (process.platform === 'win32' ? '\\\\' : '/') + "src')")
    await until("visibleElement('.xterm-rows')?.textContent.includes('done123')")
    await click('.side-tab-close')
    await until("document.querySelectorAll('.xterm').length === 1")
    await select('beta')
    assert.equal(await evaluate("visibleElement('.side-tab-select').id"), 'side-tab-' + second)
    await click('.changed-files-view-btn')
    await until("!!visibleElement('.changes-file-name', 'ReadMe.md')")
    await click('.changed-files-view-btn')
    assert.equal(await evaluate("document.querySelectorAll('.sidebar-changes').length"), 1)
    await select('alpha')
    await until("!!visibleElement('.reader') && !visibleElement('.sidebar-changes')")
    await select('beta')
    await click('.side-tab-close')
    await until("document.querySelectorAll('.xterm').length === 0")
    await evaluate("window.chat = visibleElement('.chat-messages'); chat.scrollTop = chat.scrollHeight / 2")
    await until("Number(chat.querySelector('article')?.dataset.messageIndex) > 300")
    await delay(300)
    const count = await evaluate("chat.querySelectorAll('article').length")
    assert.ok(count > 0 && count < 80)
    console.log('Mounted messages in middle of 1002:', count)
    const anchor = await evaluate("chat.scrollTop")
    await select('alpha')
    await click('.recent-link', 'workspace-beta')
    await until("Math.abs(visibleElement('.chat-messages').scrollTop - " + anchor + ") < 3")
    await click('.scroll-bottom-btn')
    await until("!!visibleElement('.chat-message', 'answer-500')")
    await delay(300)
    assert.ok(await evaluate("(() => { const el = visibleElement('.chat-messages'); return el.scrollHeight - el.scrollTop - el.clientHeight < 3 })()"))
    await evaluate("visibleElement('.chat-messages').scrollTop = 0")
    await until("!!visibleElement('.chat-message', 'workspace-beta')")
    await delay(250)
    console.log('Workspace UI smoke passed')
    app.exit(0)
  } catch (error) {
    console.error(error)
    if (win) console.error(await win.webContents.executeJavaScript('document.body.innerText.slice(0, 800)'))
    app.exit(1)
  }
}
void run().catch(error => { console.error(error); app.exit(1) })
