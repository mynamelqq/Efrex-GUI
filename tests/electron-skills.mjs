import { app, BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const temp = mkdtempSync(path.join(tmpdir(), 'efrex-skills-'))
const workspace = path.join(temp, 'workspace')
const config = path.join(temp, 'config')
const project = path.join(config, 'projects', workspace.replace(/[^a-zA-Z0-9]/g, '-'))
mkdirSync(project, { recursive: true })
mkdirSync(workspace)
app.setPath('userData', temp)
process.env.Efrex_CONFIG_DIR = config
process.env.CONFIG_DIR = config
delete process.env.NODE_ENV
writeFileSync(path.join(temp, 'workspaces.json'), JSON.stringify([workspace]))
writeFileSync(path.join(project, randomUUID() + '.jsonl'), JSON.stringify({
  uuid: randomUUID(), parentUuid: null, type: 'user', cwd: workspace, message: { content: 'Skill refresh' }
}) + '\n')
await import('../index.js')

async function until(check, label, timeout = 10000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (await check()) return
    await delay(40)
  }
  const state = await BrowserWindow.getAllWindows()[0]?.webContents.executeJavaScript(`({
    editor: document.querySelector('.chat-compose .command-editor')?.textContent,
    popup: document.querySelector('.command-popup')?.textContent,
    focus: document.activeElement?.className
  })`)
  throw new Error(label + ' ' + JSON.stringify(state))
}

async function run() {
  await app.whenReady()
  await until(() => BrowserWindow.getAllWindows().length, 'window')
  const win = BrowserWindow.getAllWindows()[0]
  win.webContents.setBackgroundThrottling(false)
  const evaluate = code => win.webContents.executeJavaScript(code)
  await until(() => evaluate("!!document.querySelector('.recent-link')"), 'history')
  await evaluate(`window.agent.trustWorkspace(${JSON.stringify(workspace)})`)
  await evaluate(`window.agent.onEvent(({event}) => {
    if (event?.type === 'skills' && event.skills.length) window.skillsReady = true
  })
  document.querySelector('.recent-link').click()`)
  await until(() => evaluate("window.skillsReady && !!document.querySelector('.chat-compose .command-editor')"), 'warmup')
  const type = text => evaluate(`(() => {
    const editor = document.querySelector('.chat-compose .command-editor')
    editor.focus()
    editor.textContent = ${JSON.stringify(text)}
    window.getSelection().collapse(editor, editor.childNodes.length)
    editor.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  const dir = path.join(workspace, '.efrex', 'skills', 'late')
  mkdirSync(dir, { recursive: true })
  for (const description of ['Added', 'Changed']) {
    writeFileSync(path.join(dir, 'SKILL.md'), description)
    await type('/')
    await until(() => evaluate(`document.querySelector('.command-popup')?.textContent.includes('${description}')`), description, 2000)
    await type('')
  }
  await type('/late')
  await until(() => evaluate("!!document.querySelector('.command-popup [role=option]')"), 'skill option')
  await evaluate("document.querySelector('.command-popup [role=option]').click()")
  await until(() => evaluate("document.querySelector('.skill-token')?.textContent === '/late'"), 'original skill name')
  await evaluate("document.querySelector('.skill-token').dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))")
  await until(() => evaluate("document.querySelector('.editor-token-hint:popover-open')?.textContent.includes('Changed')"), 'skill hint')
  await type('')
  rmSync(dir, { recursive: true })
  await type('/')
  await until(() => evaluate(`(() => {
    const names = [...document.querySelectorAll('.command-popup .is-skill .description')].map(el => el.textContent.trim())
    return names.includes('verify') && !names.includes('late')
  })()`), 'removed', 2000)
  console.log('Skill refresh passed')
  app.exit(0)
}

void run().catch(error => {
  console.error(error)
  app.exit(1)
})
