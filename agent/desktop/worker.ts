import { createInterface } from 'node:readline'
import { getSessionId, regenerateSessionId } from '../src/bootstrap/state.js'
import { setup } from '../src/setup.js'
import { enableConfigs } from '../src/utils/config.js'
import { applySafeConfigEnvironmentVariables, getSettingsWithErrors, getSettingsForSource, updateSettingsForSource } from '../src/utils/settings/settings.js'
import { settingsChangeDetector } from '../src/utils/settings/changeDetector.js'
import { getDefaultAppState } from '../src/state/AppStateStore.js'
import { getSystemPrompt } from '../src/constants/prompts.js'
import { getUserContext, getSystemContext } from '../src/context.js'
import { getAssistantMessageText, getUserMessageText } from '../src/utils/messages.js'
import { createFileStateCacheWithSizeLimit } from '../src/utils/fileStateCache.js'
import { query } from '../src/query.js'
import { asSystemPrompt } from '../src/prompt.js'
import { assembleToolPool } from '../src/tools.js'
import { hasPermissionsToUseTool } from '../src/utils/permissions/permissions.js'
import { randomUUID } from 'node:crypto'
import { applySettingsChange } from '../src/utils/settings/applySettingsChange.js'
import { getSettingsFilePathForSource, SETTING_SOURCES } from '../src/utils/settings/settings.js'
import { statSync } from 'node:fs'
import { open, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { recordTranscript, flushTranscript, resetSessionFilePointer, loadMessageLogs, loadAllProjectsMessageLogs } from '../src/utils/sessionStorage.js'
import { loadConversationForResume } from '../src/utils/conservationRecovery.js'
import { processResumedConversation } from '../src/utils/sessionRestore.js'
import type { Message } from '../src/package/message.js'
import { clearServerCache, getMcpToolsCommandsAndResources } from '../src/services/mcp/client.js'
import { getAllMcpConfigs } from '../src/services/mcp/config.js'
import { findCommand, getCommands } from '../src/commands.js'
import type { Command } from '../src/types/command.js'
import { processUserInput } from '../src/utils/processUserInput/processUserInput.js'
import { clearOpenAIClientCache } from '../src/services/api/openai/client.js'
import { resetSettings as resetAuxiliaryClientSettings } from '../src/openai.js'

const output = (event: unknown) => process.stdout.write(`${JSON.stringify(event)}\n`)
async function displayTitle(log: { fullPath: string; customTitle?: string; firstPrompt?: string }) {
  const fallback = log.firstPrompt || log.customTitle || '未命名对话'
  let file
  try {
    file = await open(log.fullPath, 'r')
    const buffer = Buffer.alloc(64 * 1024)
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0)
    const lines = buffer.toString('utf8', 0, bytesRead).split('\n')
    if (bytesRead === buffer.length) lines.pop()
    for (const line of lines) {
      if (!line.includes('"type":"user"') && !line.includes('"type": "user"')) continue
      try {
        const entry = JSON.parse(line) as Message
        if (entry.type !== 'user' || entry.isMeta || entry.isVisibleInTranscriptOnly) continue
        if (Array.isArray(entry.message?.content) && entry.message.content.some(block => block.type === 'tool_result')) continue
        const title = getUserMessageText(entry)?.split('\n')[0]?.trim().slice(0, 80)
        if (title) return title
      } catch { /* Skip malformed or incomplete records. */ }
    }
  } catch { /* Fall back to indexed metadata. */ }
  finally { await file?.close() }
  return fallback
}
if (process.argv.includes('--history')) {
  const logs = await loadAllProjectsMessageLogs(20, { initialEnrichCount: 100 })
  output({
    type: 'history',
    sessions: await Promise.all(logs.filter(log => log.sessionId && log.projectPath).map(async log => ({
      id: log.sessionId,
      workspace: log.projectPath,
      title: await displayTitle(log),
      date: log.date
    })))
  })
  process.exit(0)
}
const workspace = process.argv[2] || process.cwd()
process.chdir(workspace)
await setup(workspace)
enableConfigs()
const inheritedEnvironment = { ...process.env }
let appliedEnvironmentKeys = new Set<string>()
function applyDesktopSettingsEnvironment() {
  for (const key of appliedEnvironmentKeys) {
    if (inheritedEnvironment[key] === undefined) delete process.env[key]
    else process.env[key] = inheritedEnvironment[key]
  }
  applySafeConfigEnvironmentVariables()
  appliedEnvironmentKeys = new Set(Object.keys(process.env).filter(key => process.env[key] !== inheritedEnvironment[key]))
}
applyDesktopSettingsEnvironment()
await settingsChangeDetector.initialize()

let state = getDefaultAppState()
let messages: Message[] = []
let transcriptParent: Message['uuid'] | null = null
let controller: AbortController | null = null
let restoring = false
const fileState = createFileStateCacheWithSizeLimit(100)
const pendingPermissions = new Map<string, (allowed: boolean) => void>()
const pendingQuestions = new Map<string, (answers: Record<string, string> | null) => void>()
let cliCommands: Command[] = []
let mcpLoad: Promise<void> = Promise.resolve()
let mcpReloadPending = false
const signatures = new Map<string, string>()
const mcpSignatures = new Map<string, string>()
const signature = (file: string) => {
  try {
    const stat = statSync(file)
    return `${stat.mtimeMs}:${stat.size}`
  } catch { return 'missing' }
}
for (const source of SETTING_SOURCES) {
  const file = getSettingsFilePathForSource(source)
  if (file) signatures.set(file, signature(file))
}
settingsChangeDetector.subscribe(source => {
  const file = getSettingsFilePathForSource(source)
  if (file) signatures.set(file, signature(file))
  applySettingsChange(source, update => { state = update(state) })
  applyDesktopSettingsEnvironment()
  clearOpenAIClientCache()
  resetAuxiliaryClientSettings()
  state = { ...state, mainLoopModel: getDefaultAppState().mainLoopModel }
  output({ type: 'settings', model: state.mainLoopModel, settingsModel: state.settings.model, errors: getSettingsWithErrors().errors })
  publishSettingsSnapshot()
  scheduleMcpReload()
})
output({ type: 'ready', workspace, model: state.mainLoopModel, settingsModel: state.settings.model, errors: getSettingsWithErrors().errors })
function publishSettingsSnapshot() {
  const settings = getSettingsWithErrors().settings
  const provider = (process.env.Provider || settings?.modelType || 'openai').toLowerCase()
  const normalizedProvider = provider === 'anthropic' ? 'anthropic' : 'openai'
  output({
    type: 'settings_snapshot',
    provider: normalizedProvider,
    model: state.mainLoopModel || '',
    baseUrl: process.env.BASE_URL || '',
    hasToken: Boolean(process.env.AUTH_TOKEN?.trim()),
    file: getSettingsFilePathForSource('userSettings'),
    errors: getSettingsWithErrors().errors
  })
}
publishSettingsSnapshot()
function saveConnectionSettings(value: unknown) {
  if (controller || restoring) throw new Error('请等待当前任务结束后再保存设置')
  if (!value || typeof value !== 'object') throw new Error('无效的连接设置')
  const input = value as Record<string, unknown>
  const provider = input.provider
  const model = typeof input.model === 'string' ? input.model.trim() : ''
  const baseUrl = typeof input.baseUrl === 'string' ? input.baseUrl.trim() : ''
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
  if (provider !== 'openai' && provider !== 'anthropic') throw new Error('请选择有效的服务类型')
  if (!model || model.length > 200) throw new Error('请输入有效的模型名称')
  if (baseUrl.length > 2000) throw new Error('API 地址过长')
  if (baseUrl) {
    const url = new URL(baseUrl)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('API 地址须使用 http 或 https')
  }
  if (apiKey.length > 8192) throw new Error('API 密钥过长')
  if (!apiKey && !process.env.AUTH_TOKEN?.trim()) throw new Error('请输入 API 密钥')
  const env: Record<string, string | undefined> = {
    Provider: provider,
    BASE_URL: baseUrl || undefined,
    MODEL: model,
    OPENAI_BASE_URL: provider === 'openai' ? baseUrl || undefined : undefined,
    OPENAI_MODEL: provider === 'openai' ? model : undefined,
    ANTHROPIC_BASE_URL: provider === 'anthropic' ? baseUrl || undefined : undefined,
    ANTHROPIC_MODEL: provider === 'anthropic' ? model : undefined,
    OPENAI_API_KEY: provider === 'openai' ? apiKey || getSettingsForSource('userSettings')?.env?.AUTH_TOKEN : undefined,
    ANTHROPIC_AUTH_TOKEN: provider === 'anthropic' ? apiKey || getSettingsForSource('userSettings')?.env?.AUTH_TOKEN : undefined
  }
  if (apiKey) env.AUTH_TOKEN = apiKey
  const { error } = updateSettingsForSource('userSettings', { modelType: provider, model, env } as never)
  if (error) throw error
  settingsChangeDetector.notifyChange('userSettings')
  output({ type: 'settings_saved' })
}
async function publishSessions() {
  const sessions = (await loadMessageLogs(20)).slice(0, 20)
  output({ type: 'sessions', sessions: await Promise.all(sessions.map(async session => ({ id: session.sessionId, title: await displayTitle(session), date: session.date }))) })
}
void publishSessions().catch(() => {})
async function loadMcp(reconnect: boolean) {
  if (reconnect) {
    const previous = state.mcp.clients
    await Promise.allSettled(previous.map(client => clearServerCache(client.name, client.config)))
    state = { ...state, mcp: { ...state.mcp, clients: [], tools: [], commands: [], resources: {} } }
  }
  const { servers, errors } = await getAllMcpConfigs()
  if (errors.length) output({ type: 'mcp_error', message: errors.map(error => JSON.stringify(error)).join('\n') })
  await getMcpToolsCommandsAndResources(({ client, tools, commands }) => {
    state = {
      ...state,
      mcp: {
        ...state.mcp,
        clients: [...state.mcp.clients.filter(item => item.name !== client.name), client],
        tools: [...state.mcp.tools.filter(item => item.mcpInfo?.serverName !== client.name), ...tools],
        commands: [...state.mcp.commands, ...commands]
      }
    }
    output({ type: 'mcp', server: client.name, status: client.type, tools: tools.map(tool => tool.name) })
  }, servers)
  output({ type: 'mcp_snapshot', servers: state.mcp.clients.map(client => ({ name: client.name, status: client.type })), tools: state.mcp.tools.map(tool => tool.name) })
}
function scheduleMcpReload() {
  mcpReloadPending = true
  if (controller) return
  mcpLoad = mcpLoad.then(async () => {
    if (!mcpReloadPending) return
    mcpReloadPending = false
    await loadMcp(true)
  }).catch(error => { output({ type: 'mcp_error', message: error instanceof Error ? error.message : String(error) }) })
}
mcpLoad = loadMcp(false).catch(error => { output({ type: 'mcp_error', message: error instanceof Error ? error.message : String(error) }) })
const commandsReady = getCommands(workspace).then(commands => { cliCommands = commands }).catch(error => { output({ type: 'command_error', message: error instanceof Error ? error.message : String(error) }) })
for (let directory = workspace; ; directory = path.dirname(directory)) {
  const file = path.join(directory, '.mcp.json')
  mcpSignatures.set(file, signature(file))
  if (directory === path.parse(directory).root) break
}
function scanConfigFiles() {
  for (const source of SETTING_SOURCES) {
    const file = getSettingsFilePathForSource(source)
    if (!file) continue
    const next = signature(file)
    if (signatures.get(file) !== next) {
      signatures.set(file, next)
      settingsChangeDetector.notifyChange(source)
    }
  }
  for (const [file, previous] of mcpSignatures) {
    const next = signature(file)
    if (previous !== next) {
      mcpSignatures.set(file, next)
      scheduleMcpReload()
    }
  }
}
setInterval(() => {
  scanConfigFiles()
}, 2000)

const imageMimeTypes: Record<string, 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp'
}
const textExtensions = new Set(['.txt', '.md', '.json', '.jsonc', '.ts', '.tsx', '.js', '.jsx', '.vue', '.css', '.html', '.xml', '.yaml', '.yml', '.toml', '.py', '.java', '.go', '.rs', '.c', '.cpp', '.h', '.hpp', '.sh', '.ps1', '.sql', '.csv'])

async function prepareAttachmentInput(text: string, attachments: string[]) {
  const images: Array<{ type: 'image'; source: { type: 'base64'; media_type: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'; data: string } }> = []
  const references: string[] = []
  for (const file of attachments) {
    const details = await stat(file)
    if (details.isDirectory()) {
      references.push(`工作目录：${file}`)
      continue
    }
    const extension = path.extname(file).toLowerCase()
    const mime = imageMimeTypes[extension]
    if (mime && details.size <= 10 * 1024 * 1024) {
      images.push({ type: 'image', source: { type: 'base64', media_type: mime, data: (await readFile(file)).toString('base64') } })
      references.push(`已附加图片：${file}`)
    } else if (textExtensions.has(extension) && details.size <= 128 * 1024) {
      const content = await readFile(file, 'utf8')
      references.push(`已附加文件：${file}\n<file-content path="${file}">\n${content}\n</file-content>`)
    } else {
      references.push(`文件路径：${file}（内容未预读，可使用读取工具）`)
    }
  }
  const prompt = references.length ? `${text}\n\n${references.join('\n\n')}` : text
  return images.length ? [...images, { type: 'text' as const, text: prompt }] : prompt
}

async function send(text: string, attachments: string[] = []) {
  if (controller) throw new Error('Request already running')
  if (restoring) throw new Error('正在恢复会话，请稍后发送')
  scanConfigFiles()
  const settingsErrors = getSettingsWithErrors().errors
  if (settingsErrors.length) throw new Error(`配置文件存在 ${settingsErrors.length} 个错误，请先修复后重试。`)
  controller = new AbortController()
  const runStartedAt = Date.now()
  const runUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }
  try {
    await commandsReady
    const tools = assembleToolPool(state.toolPermissionContext, state.mcp.tools)
    let toolPool = tools
    let mcpToolsSnapshot = state.mcp.tools
    const toolUseContext = {
      options: {
        commands: [...cliCommands, ...state.mcp.commands], tools, debug: false, verbose: false,
        thinkingConfig: { type: 'disabled' }, mainLoopModel: state.mainLoopModel,
        isNonInteractiveSession: false, mcpClients: state.mcp.clients,
        refreshTools: () => {
          if (mcpToolsSnapshot !== state.mcp.tools) {
            mcpToolsSnapshot = state.mcp.tools
            toolPool = assembleToolPool(state.toolPermissionContext, mcpToolsSnapshot)
          }
          return toolPool
        }
      },
      abortController: controller,
      readFileState: fileState,
      messages,
      getAppState: () => state,
      setAppState: (update: typeof state | ((previous: typeof state) => typeof state)) => {
        state = typeof update === 'function' ? update(state) : update
      },
      updateFileHistoryState: (update: (previous: typeof state.fileHistory) => typeof state.fileHistory) => {
        state = { ...state, fileHistory: update(state.fileHistory) }
      }
    }
    if (attachments.length) output({ type: 'attachment_loading' })
    let input: string | Awaited<ReturnType<Extract<Command, { type: 'prompt' }>['getPromptForCommand']>>
    try { input = await prepareAttachmentInput(text, attachments) }
    finally { if (attachments.length) output({ type: 'attachment_loaded' }) }
    const slash = /^\/([^\s]+)(?:\s+([\s\S]*))?$/.exec(text.trim())
    if (slash) {
      const command = findCommand(slash[1], toolUseContext.options.commands)
      if (!command || command.userInvocable === false) throw new Error(`未知命令：/${slash[1]}`)
      if (command.name === 'clear') {
        messages = []
        transcriptParent = null
        regenerateSessionId()
        await resetSessionFilePointer()
        output({ type: 'cleared' })
        output({ type: 'done' })
        return
      }
      if (command.name === 'resume') {
        await resume(slash[2]?.trim() || undefined, true)
        output({ type: 'done' })
        return
      }
      if (command.type !== 'prompt') throw new Error(`/${command.name} 需要桌面交互，当前版本尚未接入`)
      input = [...await command.getPromptForCommand(slash[2] || '', toolUseContext as never)]
      if (attachments.length) {
        const withAttachments = await prepareAttachmentInput('', attachments)
        if (typeof withAttachments === 'string') input.push({ type: 'text', text: withAttachments })
        else input.push(...withAttachments)
      }
      output({ type: 'command', name: command.name })
    }
    const prepared = await processUserInput({
      input,
      mode: 'prompt',
      setToolJSX: () => {},
      context: toolUseContext as never,
      messages,
      skipSlashCommands: true
    })
    if (!prepared.shouldQuery) {
      output({ type: 'done' })
      return
    }
    messages.push(...prepared.messages)
    for (const message of prepared.messages) {
      if (message.type === 'user') output({ type: 'message', message })
    }
    transcriptParent = await recordTranscript(prepared.messages.filter(message => message.type === 'user' || message.type === 'assistant') as Message[], transcriptParent ?? undefined, messages)
    output({ type: 'session_active', id: getSessionId() })
    if (controller.signal.aborted) throw new Error('Request cancelled')
    const systemPrompt = asSystemPrompt(await getSystemPrompt(tools, state.mainLoopModel, [], state.mcp.clients))
    for await (const event of query({
      messages, systemPrompt,
      userContext: await getUserContext(), systemContext: await getSystemContext(),
      toolUseContext: toolUseContext as never,
      canUseTool: async (tool, input, context, assistantMessage, toolUseID) => {
        const cancelledDecision = () => ({
          behavior: 'deny' as const,
          message: '请求已取消',
          decisionReason: { type: 'other' as const, reason: 'User cancelled in desktop UI' }
        })
        if (tool.name === 'AskUserQuestion') {
          const id = randomUUID()
          if (controller?.signal.aborted) return cancelledDecision()
          const answerPromise = new Promise<Record<string, string> | null>(resolve => pendingQuestions.set(id, resolve))
          output({ type: 'question_request', id, questions: input.questions })
          const answers = await answerPromise
          return answers
            ? { behavior: 'allow', updatedInput: { ...input, answers } }
            : { behavior: 'deny', message: '用户取消了提问', decisionReason: { type: 'other', reason: 'User cancelled question' } }
        }
        const decision = await hasPermissionsToUseTool(tool, input, context, assistantMessage, toolUseID)
        if (controller?.signal.aborted) return cancelledDecision()
        if (decision.behavior === 'allow' || decision.behavior === 'deny') return decision
        const id = randomUUID()
        const description = await tool.description(input as never, {
          isNonInteractiveSession: false,
          toolPermissionContext: state.toolPermissionContext,
          tools
        })
        if (controller?.signal.aborted) return cancelledDecision()
        const approvalPromise = new Promise<boolean>(resolve => pendingPermissions.set(id, resolve))
        output({ type: 'permission_request', id, tool: tool.name, input, description })
        const allowed = await approvalPromise
        return allowed
          ? { behavior: 'allow', updatedInput: decision.updatedInput ?? input }
          : { behavior: 'deny', message: '用户拒绝了工具调用', decisionReason: { type: 'other', reason: 'User denied in desktop UI' } }
      },
      querySource: 'repl_main_thread'
    })) {
      if (event.type === 'stream_event' && event.event && typeof event.event === 'object' && 'type' in event.event && event.event.type === 'message_delta') {
        const usage = 'usage' in event.event ? event.event.usage : undefined
        if (usage && typeof usage === 'object') {
          const counts = usage as Record<string, number>
          runUsage.inputTokens += counts.input_tokens || 0
          runUsage.outputTokens += counts.output_tokens || 0
          runUsage.cachedTokens += counts.cache_read_input_tokens || 0
        }
      }
      if ((event.type === 'assistant' || event.type === 'user') && 'uuid' in event && 'message' in event) {
        messages.push(event as Message)
        transcriptParent = await recordTranscript([event as Message], transcriptParent ?? undefined, messages)
      }
      output({ type: 'event', event })
    }
    await flushTranscript()
    await publishSessions()
    output({ type: controller.signal.aborted ? 'cancelled' : 'done', usage: runUsage, durationMs: Date.now() - runStartedAt })
  } catch (error) {
    await flushTranscript().catch(() => {})
    if (controller.signal.aborted) output({ type: 'cancelled' })
    else output({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  } finally {
    controller = null
    if (mcpReloadPending) scheduleMcpReload()
  }
}

async function resume(sessionId?: string, fromSend = false) {
  if (controller && !fromSend) throw new Error('请先停止当前请求')
  if (restoring) throw new Error('会话正在恢复')
  restoring = true
  try {
    await flushTranscript()
    const result = await loadConversationForResume(sessionId, undefined)
    if (!result) throw new Error('当前项目没有可恢复的会话')
    const restored = await processResumedConversation(result, { transcriptPath: result.fullPath }, { currentCwd: workspace, initialState: state })
    state = restored.initialState
    messages = restored.messages
    transcriptParent = messages.findLast(message => message.type === 'user' || message.type === 'assistant')?.uuid ?? null
    const displayMessages: Array<Record<string, unknown>> = []
    const toolsById = new Map<string, Record<string, unknown>>()
    for (const message of messages) {
      if (message.type !== 'user' && message.type !== 'assistant') continue
      if (message.isMeta || message.isVisibleInTranscriptOnly) continue
      const blocks = Array.isArray(message.message?.content) ? message.message.content : []
      if (message.type === 'user') {
        for (const block of blocks) {
          if (block.type !== 'tool_result') continue
          const result = typeof block.content === 'string' ? block.content : JSON.stringify(block.content ?? '')
          const tool = toolsById.get(block.tool_use_id)
          if (tool) {
            tool.result = result
            tool.status = block.is_error ? 'error' : 'done'
          } else {
            displayMessages.push({ role: 'tool', name: '工具结果', result, status: block.is_error ? 'error' : 'done', expanded: false })
          }
        }
        if (blocks.some(block => block.type === 'tool_result')) continue
        const content = getUserMessageText(message)
        if (content) displayMessages.push({ role: 'user', content })
        continue
      }
      const content = getAssistantMessageText(message)
      const reasoning = blocks.filter(block => block.type === 'thinking').map(block => block.thinking || '').join('')
      if (content || reasoning) displayMessages.push({ role: 'assistant', content, reasoning, usage: message.message?.usage })
      for (const block of blocks) {
        if (block.type !== 'tool_use') continue
        const tool = { role: 'tool', id: block.id, name: block.name, input: block.input, result: '', status: 'running', expanded: false }
        displayMessages.push(tool)
        toolsById.set(block.id, tool)
      }
    }
    for (const tool of toolsById.values()) {
      if (tool.status === 'running') tool.status = 'cancelled'
    }
    output({ type: 'resumed', messages: displayMessages })
  } finally {
    restoring = false
  }
}

function cancelCurrentRun() {
  controller?.abort('user-cancel')
  for (const resolve of pendingPermissions.values()) resolve(false)
  pendingPermissions.clear()
  for (const resolve of pendingQuestions.values()) resolve(null)
  pendingQuestions.clear()
}

for await (const line of createInterface({ input: process.stdin })) {
  try {
    const command = JSON.parse(line)
    if (command.type === 'send' && typeof command.text === 'string') void send(command.text, Array.isArray(command.attachments) ? command.attachments : []).catch(error => output({ type: 'error', message: error.message }))
    if (command.type === 'cancel') cancelCurrentRun()
    if (command.type === 'clear' && !controller && !restoring) {
      messages = []
      transcriptParent = null
      regenerateSessionId()
      void resetSessionFilePointer()
      output({ type: 'cleared' })
    }
    if (command.type === 'resume') void resume(typeof command.sessionId === 'string' ? command.sessionId : undefined).catch(error => output({ type: 'error', message: error.message }))
    if (command.type === 'permission' && typeof command.id === 'string') {
      pendingPermissions.get(command.id)?.(command.allowed === true)
      pendingPermissions.delete(command.id)
    }
    if (command.type === 'answer' && typeof command.id === 'string') {
      pendingQuestions.get(command.id)?.(command.answers && typeof command.answers === 'object' ? command.answers : null)
      pendingQuestions.delete(command.id)
    }
    if (command.type === 'get_settings') publishSettingsSnapshot()
    if (command.type === 'save_settings') {
      try { saveConnectionSettings(command.value) }
      catch (error) { output({ type: 'settings_error', message: error instanceof Error ? error.message : String(error) }) }
    }
  } catch (error) {
    output({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
