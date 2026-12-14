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
  const history = [user, assistant, response].map(entry => JSON.stringify(entry)).join('\n')
  writeFileSync(path.join(project, randomUUID() + '.jsonl'), history + '\n')
  writeFileSync(path.join(cwd, 'src', 'index.js'), Array.from({ length: 200 }, (_, i) => 'export const number' + i + ' = ' + i).join('\n'))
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
    await click('.sidebar-action', '搜索任务')
    await evaluate("const search = document.querySelector('.sidebar-search input'); search.value = 'alpha'; search.dispatchEvent(new Event('input', { bubbles: true }))")
    await until("!!visibleElement('.recent-link', 'alpha') && !visibleElement('.recent-link', 'beta')")
    await evaluate("search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))")
    await until("!!visibleElement('.recent-link', 'beta')")
    await click('.window-bar-toggle')
    assert.equal(await evaluate("document.querySelector('.sidebar').offsetWidth"), 0)
    await click('.window-bar-toggle')
    await until("!!visibleElement('.sidebar-profile')")
    await select('alpha', true)
    if (process.env.EFREX_SIDEBAR_SCREENSHOT) {
      await delay(350)
      writeFileSync(process.env.EFREX_SIDEBAR_SCREENSHOT, (await win.webContents.capturePage()).resize({ width: 1400 }).toPNG())
    }
    await click('.sidebar-profile')
    await click('.settings-close')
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
