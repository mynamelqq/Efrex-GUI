import { app, BrowserWindow } from 'electron'
import { createOfficeFixtures } from './office-fixtures.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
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
  writeFileSync(path.join(cwd, 'sample.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48"><circle cx="24" cy="24" r="20"/></svg>')
  writeFileSync(path.join(cwd, 'wide.txt'), 'long line '.repeat(120))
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
    win.webContents.setBackgroundThrottling(false)
    const evaluate = source => win.webContents.executeJavaScript(source).catch(error => {
      throw new Error('执行界面测试失败 ' + source, { cause: error })
    })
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
    const headerTitle = '.chat-header h2 button'
    assert.equal(await evaluate("!!visibleElement('.chat-header [aria-label=\"更多选项\"]')"), false)
    await click(headerTitle)
    await until("!!visibleElement('.project-context-item', '重命名')")
    assert.equal(await evaluate("!!visibleElement('.project-context-item', '新建任务')"), false)
    await click(headerTitle)
    await until("!visibleElement('.project-context-menu')")
    await evaluate("visibleElement('.chat-header h2 button').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, button: 2, clientX: 320, clientY: 60 }))")
    await click('.project-context-item', '重命名')
    await until("document.activeElement.matches('.chat-header h2 input')")
    await evaluate(`(() => {
      const field = document.activeElement
      field.value = '取消修改'
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })()`)
    await until("!!visibleElement('.chat-header h2 button', 'workspace-alpha')")
    await click(headerTitle)
    await click('.project-context-item', '重命名')
    await until("document.activeElement.matches('.chat-header h2 input')")
    await evaluate(`(() => {
      const field = document.activeElement
      field.value = '  workspace-alpha 已改名  '
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.blur()
    })()`)
    await until("!!visibleElement('.chat-header h2 button', 'workspace-alpha 已改名') && !!visibleElement('.recent-link.is-active', 'workspace-alpha 已改名')")
    await evaluate("visibleElement('.recent-link.is-active').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 110, clientY: 150 }))")
    await click('.project-context-item', '重命名')
    await until("document.activeElement.matches('.chat-header h2 input')")
    await evaluate(`(() => {
      const field = document.activeElement
      field.value = 'workspace-alpha'
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })()`)
    await until("visibleElement('.chat-header h2 button')?.textContent === 'workspace-alpha'")
    assert.ok(await evaluate("window.agent.history().then(items => items.some(item => item.title === 'workspace-alpha'))"))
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
    await click('#profile-menu button', '设置')
    await click('button', '返回应用')
    const sample = new BrowserWindow({ show: false })
    await sample.loadURL('data:text/html,<p>Preview PDF</p>')
    writeFileSync(path.join(roots[0], 'sample.pdf'), await sample.webContents.printToPDF({}))
    sample.destroy()
    await createOfficeFixtures(roots[0])
    writeFileSync(path.join(roots[0], 'example.ipynb'), JSON.stringify({
      cells: [
        { cell_type: 'markdown', source: ['# 实验记录'] },
        { cell_type: 'code', source: ['print(42)'], outputs: [{ text: ['42'] }, { data: { 'text/html': '<b>忽略</b>' } }] }
      ]
    }))
    const fontPath = path.join(process.env.SystemRoot || '/Windows', 'Fonts', 'arial.ttf')
    if (existsSync(fontPath)) copyFileSync(fontPath, path.join(roots[0], 'sample.ttf'))
    writeFileSync(path.join(roots[0], 'large.log'), 'a'.repeat(3 * 1024 * 1024) + '\n日志结束')
    writeFileSync(path.join(roots[0], 'app.log.gz'), gzipSync('压缩日志'))
    writeFileSync(path.join(roots[0], 'icon.svgz'), gzipSync('<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"/>'))
    writeFileSync(path.join(roots[0], '名单.CSV'), '编号,姓名,备注\r\n001,张三,"甲,乙"\r\n002,李四,=1+2')
    // 一秒静音灰色视频，VP8 / WebM，避免依赖测试机的录屏或编码能力。
    const video = 'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHLTbuMU6uEElTDZ1OsggEZ7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmpSrXsYMPQkBNgIxMYXZmNjMuMS4xMDJXQYxMYXZmNjMuMS4xMDIWVK5rya4BAAAAAAAAQNeBAXPFiL3nZ9YSkI7bnIEAIrWcg3VuZIiBAIaFVl9WUDiDgQEj44OEDuaygOCRsIIBLLqBlpqBAlWwhFW5gQESVMNn1nNzn2PAgGfImUWjh0VOQ09ERVJEh4xMYXZmNjMuMS4xMDJzc7FjwItjxYi952fWEpCO22fIoEWjh0VOQ09ERVJEh5NMYXZjNjMuMS4xMDIgbGlidnB4H0O2dUDP54EAo/OBAACAUAwAnQEqLAGWAABHCIWFiIWEiAICAAYWBh17c2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnD2TnDyAA/mgAo5uBAPoAcQIABRCsABgAGFgv9AAIgARfSOCzqACjm4EB9ABxAgAFEKwAGAAYWC/0AAiABF9I4LOoAKObgQLuAHECAAUQrAAYABhYL/QACIAEX0jgs6gA'
    writeFileSync(path.join(roots[0], 'clip.webm'), Buffer.from(video, 'base64'))
    const wav = Buffer.alloc(32044)
    Buffer.from('52494646247d000057415645666d74201000000001000100401f0000803e00000200100064617461007d0000', 'hex').copy(wav)
    writeFileSync(path.join(roots[0], 'sound.wav'), wav)
    execFileSync('tar', ['-czf', 'bundle.tar.gz', 'src'], { cwd: roots[0], windowsHide: true })
    await until("!!visibleElement('.md-file-link .file-icon--js')")
    assert.equal(await evaluate("visibleElement('.md-file-link').title"), 'src/index.js')
    assert.equal(await evaluate("visibleElement('.markdown-content a', 'Material Icon Theme').querySelector('.file-icon')"), null)
    await click('.md-file-link .md-file-icon')
    await until("!!visibleElement('.reader', 'number0')")
    await click('.markdown-content a', 'ReadMe.md')
    await until("!!visibleElement('.reader h1', 'Hello')")
    await click('[aria-label="查看源码"]')
    await until("!!visibleElement('.reader', '# Hello')")
    await click('[aria-label="阅读模式"]')
    await click('.preview-more')
    await click('.file-options button', '在文件中搜索')
    await evaluate("const queryInput = visibleElement('.file-search input'); queryInput.value = 'hello'; queryInput.dispatchEvent(new Event('input'))")
    await until("!!visibleElement('.file-search', '1/1')")
    await click('[aria-label="关闭搜索"]')
    await evaluate("Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async text => { window.copiedPath = text } })")
    await click('.preview-more')
    await click('.file-options button', '复制路径')
    await until('window.copiedPath === ' + JSON.stringify(path.join(roots[0], 'ReadMe.md')))
    await evaluate("delete navigator.clipboard.writeText")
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
    await click('.tree-item', '报告.pptx')
    await until("!!visibleElement('.slide-canvas', '项目研究摘要 1')")
    await until("visibleElement('.slide-paper').getBoundingClientRect().width <= visibleElement('.slide-viewport').clientWidth")
    await evaluate("window.fitWidth = visibleElement('.slide-paper').getBoundingClientRect().width")
    await click('.office-toolbar [aria-label="放大"]')
    await until("visibleElement('.slide-paper').getBoundingClientRect().width > window.fitWidth * 1.2")
    await click('.office-toolbar .zoom-value')
    await until("Math.abs(visibleElement('.slide-paper').getBoundingClientRect().width - window.fitWidth) < 1")
    await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))")
    await until("!!visibleElement('.slide-canvas', '项目研究摘要 2')")
    await click('[aria-label="关闭报告.pptx"]')
    await until("!!visibleElement('.file-tree')")
    await click('.tree-item', 'ReadMe.md')
    await until("visibleElement('.reader')?.textContent.includes('Hello') && !visibleElement('.file-tree')")
    await click('[aria-label="显示目录"]')
    await click('[aria-label="侧栏全屏"]')
    await until("!!visibleElement('.files-panel:not(.narrow)')")
    await click('.tree-item', 'large.log')
    await until("!!visibleElement('.reader pre', '日志结束')")
    await click('.tree-item', 'example.ipynb')
    await until("!!visibleElement('.notebook h1', '实验记录') && !!visibleElement('.notebook-output', '42')")
    assert.equal(await evaluate("!!visibleElement('.notebook', '忽略')"), false)
    await click('.preview-bar [aria-label="查看源码"]')
    await until("!!visibleElement('.reader', 'cell_type')")
    await click('.tree-item', 'app.log.gz')
    await until("!!visibleElement('.reader', '压缩日志')")
    await click('.tree-item', 'icon.svgz')
    await until("visibleElement('.preview-image')?.naturalWidth === 32")
    if (existsSync(fontPath)) {
      await click('.tree-item', 'sample.ttf')
      await until("!!visibleElement('.font-examples')")
      await evaluate("const sampleText = visibleElement('.font-preview input'); sampleText.value = 'Hello'; sampleText.dispatchEvent(new Event('input'))")
      await until("!!visibleElement('.font-examples', 'Hello')")
    }
    for (const file of ['legacy.xls', 'binary.xlsb', 'macros.xlsm', 'calc.ods']) {
      await click('.tree-item', file)
      await until("!!visibleElement('.office-title', '" + file + "') && !!visibleElement('.sheet-cell', '计划数据')")
    }
    await click('.tree-item', 'notes.tsv')
    await until("!!visibleElement('.sheet-cell', '0009') && !!visibleElement('.sheet-cell', '甲,乙,丙')")
    await click('.tree-item', 'template.dotx')
    await until("visibleElement('.word-paper')?.shadowRoot?.textContent.includes('预览文档')")
    await click('.tree-item', 'note.docx')
    await until("visibleElement('.word-paper')?.shadowRoot?.textContent.includes('预览文档')")
    assert.equal(await evaluate("document.querySelectorAll('.side-tab').length"), 2)
    await click('.tree-item', 'table.xlsx')
    await until("!!visibleElement('.sheet-cell', '计划数据')")
    await click('.sheet-tabs button', '结果')
    await until("!!visibleElement('.sheet-cell', '结果数据')")
    assert.equal(await evaluate("document.querySelectorAll('.side-tab').length"), 2)
    await click('.tree-item', '名单.CSV')
    await until("!!visibleElement('.sheet-cell', '001') && !!visibleElement('.sheet-cell', '甲,乙') && !!visibleElement('.sheet-cell', '=1+2')")
    assert.equal(await evaluate("visibleElement('.side-tab-select[aria-selected=true]').title"), '名单.CSV')
    writeFileSync(path.join(roots[0], '名单.CSV'), '编号,姓名\r\n003,王五')
    await click('.office-toolbar [aria-label="更多选项"]')
    await click('.office-menu button', '刷新')
    await until("!!visibleElement('.sheet-cell', '003') && !!visibleElement('.sheet-cell', '王五')")
    await click('.side-tab-select', '文件')
    await until("!!visibleElement('.sheet-cell', '结果数据')")
    await click('.tree-item', '名单.CSV')
    assert.equal(await evaluate("document.querySelectorAll('.side-tab').length"), 3)
    await click('[aria-label="关闭名单.CSV"]')
    await until("!!visibleElement('.file-tree')")
    await click('.tree-item', '报告.pptx')
    await until("!!visibleElement('.slide-canvas', '项目研究摘要 1')")
    if (process.env.EFREX_SLIDE_SCREENSHOT) {
      await delay(300)
      writeFileSync(process.env.EFREX_SLIDE_SCREENSHOT, (await win.webContents.capturePage()).resize({ width: 1000 }).toPNG())
    }
    assert.equal(await evaluate("document.querySelectorAll('.side-tab').length"), 3)
    await click('.slide-controls [aria-label="下一页"]')
    await until("!!visibleElement('.slide-canvas', '项目研究摘要 2')")
    await win.webContents.executeJavaScript("visibleElement('[aria-label=从当前页演示]').click()", true)
    await until("!!document.fullscreenElement && !!visibleElement('.deck-full')")
    await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowLeft', bubbles: true}))")
    await until("!!visibleElement('.slide-canvas', '项目研究摘要 1')")
    await click('[aria-label="退出演示"]')
    await until("!document.fullscreenElement")
    await click('.side-tab-select', '文件')
    await until("!!visibleElement('.sheet-cell', '结果数据')")
    await click('.tree-item', '报告.pptx')
    assert.equal(await evaluate("document.querySelectorAll('.side-tab').length"), 3)
    await click('[aria-label="关闭报告.pptx"]')
    await until("!!visibleElement('.file-tree')")
    await click('.tree-item', 'bundle.tar.gz')
    await click('.archive-entry', 'src')
    await until("!!visibleElement('.archive-entry', 'index.js')")
    await click('.archive [aria-label="上一级"]')
    await click('.preview-more')
    await click('.file-options button', '搜索压缩包')
    await evaluate("const filter = visibleElement('.file-search input'); filter.value = 'index'; filter.dispatchEvent(new Event('input'))")
    await until("!!visibleElement('.archive-entry', 'src/index.js')")
    await click('.tree-item', 'sound.wav')
    await until("visibleElement('.reader audio')?.duration === 2")
    await win.webContents.executeJavaScript("window.sound = visibleElement('.reader audio'); sound.muted = true; sound.currentTime = 1; sound.play().catch(e => { throw new Error(e.message) })", true)
    await until("sound.currentTime > 1 && !sound.paused")
    await click('.tree-item', 'clip.webm')
    await until("sound.paused && visibleElement('.reader video')?.videoWidth === 300")
    await win.webContents.executeJavaScript("const clip = visibleElement('.reader video'); clip.muted = true; clip.play().catch(e => { throw new Error(e.message) })", true)
    await until("clip.currentTime > 0")
    await click('.tree-item', 'sample.svg')
    await until("visibleElement('.preview-image')?.naturalWidth === 48")
    await click('.tree-item', 'wide.txt')
    await until("visibleElement('.reader')?.scrollWidth > visibleElement('.reader')?.clientWidth")
    await click('.preview-bar [aria-label="自动换行"]')
    await until("visibleElement('.reader').scrollWidth === visibleElement('.reader').clientWidth")
    await click('.preview-bar [aria-label="自动换行"]')
    await click('.tree-item', 'sample.pdf')
    await until("!!visibleElement('.pdfViewer canvas') && !!visibleElement('.pdfViewer', 'Preview')")
    await click('.preview-more')
    await click('.file-options button', '在文件中搜索')
    await evaluate("const pdfInput = visibleElement('.file-search input'); pdfInput.value = 'Preview'; pdfInput.dispatchEvent(new Event('input'))")
    await until("!!visibleElement('.file-search', '1/1')")
    await click('[aria-label="关闭搜索"]')
    await click('.tree-item', 'src')
    await until("visibleElement('.tree-item', 'app.component.ts')?.querySelector('img')?.naturalWidth > 0")
    await click('.tree-item', 'index.js')
    await until("!!visibleElement('.reader')?.textContent.includes('number199')")
    await click('.preview-more')
    await click('.file-options button', '在文件中搜索')
    await evaluate("const codeInput = visibleElement('.file-search input'); codeInput.value = 'const number'; codeInput.dispatchEvent(new Event('input'))")
    await until("!!visibleElement('.file-search', '1/200')")
    await click('.file-search [aria-label="下一处"]')
    await until("!!visibleElement('.file-search', '2/200')")
    await click('.file-search [aria-label="关闭搜索"]')
    await delay(100)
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
    await until("!!visibleElement('.hero [contenteditable=true]')")
    await click('.hero-header [aria-controls="chat-side-panel"]')
    await until("!!visibleElement('.side-tab-entry', '文件') && !!visibleElement('.hero [contenteditable=true]')")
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
    await until("!!visibleElement('.chat-messages .is-virtual')")
    await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))")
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
