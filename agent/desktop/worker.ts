import { projectDesktopMessages } from '../src/utils/desktopMessages.js'
import { createInterface } from 'node:readline'
import { getSessionId, regenerateSessionId, switchSession } from '../src/bootstrap/state.js'
import { setup } from '../src/setup.js'
import { enableConfigs } from '../src/utils/config.js'
import { applySafeConfigEnvironmentVariables, getSettingsWithErrors } from '../src/utils/settings/settings.js'
import { saveDesktopConnection } from '../src/utils/settings/desktopConnection.js'
import { settingsChangeDetector } from '../src/utils/settings/changeDetector.js'
import { getDefaultAppState } from '../src/state/AppStateStore.js'
import { getSystemPrompt } from '../src/constants/prompts.js'
import { getUserContext, getSystemContext } from '../src/context.js'
import { getUserMessageText } from '../src/utils/messages.js'
import { createFileStateCacheWithSizeLimit } from '../src/utils/fileStateCache.js'
import { query } from '../src/query.js'
import { asSystemPrompt } from '../src/prompt.js'
import { assembleToolPool } from '../src/tools.js'
import type { ToolPermissionContext } from '../src/Tool.js'
import type { ToolUseConfirm } from '../src/components/permissions/PermissionRequest.js'
import { createCanUseTool } from '../src/hooks/toolPermission/createCanUseTool.js'
import type { PermissionQueueOps } from '../src/hooks/toolPermission/PermissionContext.js'
import { type PermissionMode } from '../src/utils/permissions/PermissionMode.js'
import { transitionPermissionMode } from '../src/utils/permissions/permissionSetup.js'
import { randomUUID } from 'node:crypto'
import { applySettingsChange } from '../src/utils/settings/applySettingsChange.js'
import { getSettingsFilePathForSource, SETTING_SOURCES } from '../src/utils/settings/settings.js'
import { createReadStream, statSync } from 'node:fs'
import path from 'node:path'
import { recordTranscript, flushTranscript, resetSessionFilePointer, loadMessageLogs } from '../src/utils/sessionStorage.js'
import { loadConversationForResume } from '../src/utils/conservationRecovery.js'
import { processResumedConversation } from '../src/utils/sessionRestore.js'
import type { Message } from '../src/package/message.js'
import { clearServerCache, getMcpToolsCommandsAndResources } from '../src/services/mcp/client.js'
import { getAllMcpConfigs } from '../src/services/mcp/config.js'
import { getSkillDirCommands } from '../src/skills/loadSkillsDir.js'
import type { Command } from '../src/types/command.js'
import { processTextPrompt } from '../src/utils/processUserInput/processTextPrompt.js'
import {
  cleanResumedUserText,
  createImageMetadataMessage,
  prepareAttachmentInput,
  resetImagePasteCounter,
  type DesktopPastedImage
} from '../src/utils/processUserInput/processDesktopAttachments.js'
import { clearOpenAIClientCache } from '../src/services/api/openai/client.js'
import { resetSettings as resetAuxiliaryClientSettings } from '../src/openai.js'
import { refreshTasksV2, subscribeTasksV2 } from '../src/hooks/useTaskV2.js'

let desktopRunId: string | null = null
// 每行都是一条独立事件；主进程用 runId 丢弃旧任务迟到的消息。
const output = (event: unknown) => process.stdout.write(`${JSON.stringify({ ...(event as object), ...(desktopRunId ? { runId: desktopRunId } : {}) })}\n`)
const boundSessionId = process.env.EFREX_DESKTOP_SESSION_ID
if (boundSessionId) {
  // worker 从启动时绑定会话，后续命令不能把它切换到别的历史记录。
  if (!/^[0-9a-f-]{36}$/i.test(boundSessionId)) throw new Error('Invalid session ID')
  switchSession(boundSessionId as ReturnType<typeof getSessionId>)
}
async function displayTitle(log: { fullPath?: string; customTitle?: string; firstPrompt?: string }) {
  const cleanedFirstPrompt = cleanResumedUserText(log.firstPrompt || '')
  const fallback = cleanedFirstPrompt || log.customTitle || '未命名对话'
  if (!log.fullPath) return fallback
  const stream = createReadStream(log.fullPath, { encoding: 'utf8' })
  const rl = createInterface({ input: stream, crlfDelay: Infinity })
  try {
    for await (const line of rl) {
      if (!line.includes('"type":"user"') && !line.includes('"type": "user"')) continue
      try {
        const entry = JSON.parse(line) as Message
        if (entry.type !== 'user' || entry.isMeta || entry.isVisibleInTranscriptOnly) continue
        if (Array.isArray(entry.message?.content) && entry.message.content.some(block => block.type === 'tool_result')) continue
        const rawText = getUserMessageText(entry) || ''
        const cleaned = cleanResumedUserText(rawText)
        const hasImage = Array.isArray(entry.message?.content) && entry.message.content.some(block => block.type === 'image')
        const title = cleaned.split('\n')[0]?.trim().slice(0, 80) || (hasImage ? '图片分析' : '')
        if (title) return title
      } catch { /* Skip malformed or incomplete records. */ }
    }
  } catch { /* Fall back to indexed metadata. */ }
  finally {
    rl.close()
    stream.destroy()
  }
  return fallback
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
if (boundSessionId) process.env.TASK_LIST_ID = boundSessionId
await settingsChangeDetector.initialize()

let state = getDefaultAppState()
let messages: Message[] = []
let transcriptParent: Message['uuid'] | null = null
let controller: AbortController | null = null
let restoring = false
const fileState = createFileStateCacheWithSizeLimit(100)
const pendingPermissions = new Map<string, { id: string; confirm: ToolUseConfirm }>()
const permissionIdByToolUseId = new Map<string, string>()
const pendingQuestions = new Map<string, (answers: Record<string, string> | null) => void>()

function recheckPendingPermissions() {
  for (const entry of [...pendingPermissions.values()]) {
    void entry.confirm.recheckPermission()
  }
}

function setToolPermissionContext(context: ToolPermissionContext) {
  const previousMode = state.toolPermissionContext.mode
  state = { ...state, toolPermissionContext: context }
  if (state.toolPermissionContext.mode !== previousMode) {
    output({ type: 'permission_mode', mode: state.toolPermissionContext.mode })
  }
  recheckPendingPermissions()
}

const permissionQueueOps: PermissionQueueOps = {
  push(confirm) {
    // 用独立 ID 关联界面答复与具体工具调用。
    const id = randomUUID()
    pendingPermissions.set(id, { id, confirm })
    permissionIdByToolUseId.set(confirm.toolUseID, id)
    output({
      type: 'permission_request',
      id,
      tool: confirm.tool.name,
      input: confirm.input,
      description: confirm.description
    })
  },
  remove(toolUseID) {
    const id = permissionIdByToolUseId.get(toolUseID)
    if (!id) return
    permissionIdByToolUseId.delete(toolUseID)
    pendingPermissions.delete(id)
    output({ type: 'permission_resolved', id })
  },
  update(toolUseID, patch) {
    const id = permissionIdByToolUseId.get(toolUseID)
    if (!id) return
    const entry = pendingPermissions.get(id)
    if (entry) entry.confirm = { ...entry.confirm, ...patch }
  }
}

const baseCanUseTool = createCanUseTool({
  setToolPermissionContext,
  queueOps: permissionQueueOps
})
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
  output({ type: 'settings', model: state.mainLoopModel, settingsModel: state.settings.model, permissionMode: state.toolPermissionContext.mode, errors: getSettingsWithErrors().errors })
  publishSettingsSnapshot()
  scheduleMcpReload()
})
output({ type: 'ready', workspace, model: state.mainLoopModel, settingsModel: state.settings.model, permissionMode: state.toolPermissionContext.mode, errors: getSettingsWithErrors().errors })
subscribeTasksV2(tasks => output({ type: 'tasks', tasks }))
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
  saveDesktopConnection(value as Parameters<typeof saveDesktopConnection>[0])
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
const commandsReady = getSkillDirCommands(workspace).then(commands => { cliCommands = commands }).catch(error => { output({ type: 'command_error', message: error instanceof Error ? error.message : String(error) }) })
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

async function send(text: string, attachments: string[] = [], pastedImages: DesktopPastedImage[] = []) {
  if (controller) throw new Error('Request already running')
  if (restoring) throw new Error('正在恢复会话，请稍后发送')
  scanConfigFiles()
  const settingsErrors = getSettingsWithErrors().errors
  if (settingsErrors.length) throw new Error(`配置文件存在 ${settingsErrors.length} 个错误，请先修复后重试。`)
  controller = new AbortController()
  // 每次发送使用独立取消控制器，结束后在 finally 中释放。
  const runStartedAt = Date.now()
  const runUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }
  let completion: Record<string, unknown> | null = null
  try {
    await commandsReady
    const tools = assembleToolPool(state.toolPermissionContext, state.mcp.tools)
    let toolPool = tools
    let mcpToolsSnapshot = state.mcp.tools
    let permissionContextSnapshot = state.toolPermissionContext
    const toolUseContext = {
      options: {
        commands: [...cliCommands, ...state.mcp.commands], tools, debug: false, verbose: false,
        thinkingConfig: { type: 'disabled' }, mainLoopModel: state.mainLoopModel,
        isNonInteractiveSession: false, mcpClients: state.mcp.clients,
        refreshTools: () => {
          if (mcpToolsSnapshot !== state.mcp.tools || permissionContextSnapshot !== state.toolPermissionContext) {
            mcpToolsSnapshot = state.mcp.tools
            permissionContextSnapshot = state.toolPermissionContext
            toolPool = assembleToolPool(permissionContextSnapshot, mcpToolsSnapshot)
          }
          return toolPool
        }
      },
      abortController: controller,
      readFileState: fileState,
      messages,
      getAppState: () => state,
      setAppState: (update: typeof state | ((previous: typeof state) => typeof state)) => {
        const previousMode = state.toolPermissionContext.mode
        state = typeof update === 'function' ? update(state) : update
        if (state.toolPermissionContext.mode !== previousMode) {
          output({ type: 'permission_mode', mode: state.toolPermissionContext.mode })
        }
      },
      updateFileHistoryState: (update: (previous: typeof state.fileHistory) => typeof state.fileHistory) => {
        state = { ...state, fileHistory: update(state.fileHistory) }
      }
    }
    const hasAttachmentPayload = attachments.length > 0 || pastedImages.length > 0
    if (hasAttachmentPayload) output({ type: 'attachment_loading' })
    let preparedAttachments: Awaited<ReturnType<typeof prepareAttachmentInput>>
    try { preparedAttachments = await prepareAttachmentInput(text, attachments, pastedImages) }
    finally { if (hasAttachmentPayload) output({ type: 'attachment_loaded' }) }
    const input = preparedAttachments.prompt
    const imageContentBlocks = preparedAttachments.imageBlocks
    const imageMetadataTexts = preparedAttachments.imageMetadataTexts
    const imagePasteIds = preparedAttachments.imagePasteIds
    const normalizedInput = input
    const prepared = processTextPrompt(normalizedInput, imageContentBlocks, [], imagePasteIds)
    const imageMetaMessage = createImageMetadataMessage(imageMetadataTexts)
    if (imageMetaMessage) prepared.messages.push(imageMetaMessage)
    if (!prepared.shouldQuery) {
      completion = { type: 'done' }
      return
    }
    messages.push(...prepared.messages)
    for (const message of prepared.messages) {
      if (message.type === 'user' && !message.isMeta) output({ type: 'message', message })
    }
    transcriptParent = await recordTranscript(prepared.messages.filter(message => message.type === 'user' || message.type === 'assistant') as Message[], transcriptParent ?? undefined, messages)
    output({ type: 'session_active', id: getSessionId() })
    if (controller.signal.aborted) throw new Error('Request cancelled')
    const systemPrompt = asSystemPrompt(await getSystemPrompt(tools, state.mainLoopModel, [], state.mcp.clients))
    for await (const event of query({
      messages, systemPrompt,
      userContext: await getUserContext(), systemContext: await getSystemContext(),
      toolUseContext: toolUseContext as never,
      canUseTool: async (tool, input, context, assistantMessage, toolUseID, forceDecision) => {
        if (tool.name === 'AskUserQuestion') {
          if (controller?.signal.aborted) {
            return {
              behavior: 'deny' as const,
              message: '请求已取消',
              decisionReason: { type: 'other' as const, reason: 'User cancelled in desktop UI' }
            }
          }
          const id = randomUUID()
          // 将模型提问挂起，直到主进程把用户答案送回。
          const answerPromise = new Promise<Record<string, string> | null>(resolve => pendingQuestions.set(id, resolve))
          output({ type: 'question_request', id, questions: input.questions })
          const answers = await answerPromise
          return answers
            ? { behavior: 'allow', updatedInput: { ...input, answers } }
            : { behavior: 'deny', message: '用户取消了提问', decisionReason: { type: 'other', reason: 'User cancelled question' } }
        }
        return baseCanUseTool(tool, input, context, assistantMessage, toolUseID, forceDecision)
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
    completion = { type: controller.signal.aborted ? 'cancelled' : 'done', usage: runUsage, durationMs: Date.now() - runStartedAt }
  } catch (error) {
    await flushTranscript().catch(() => {})
    completion = controller.signal.aborted
      ? { type: 'cancelled' }
      : { type: 'error', message: error instanceof Error ? error.message : String(error) }
  } finally {
    // 无论成功、报错或取消，都释放运行状态并发送唯一结束事件。
    controller = null
    if (mcpReloadPending) scheduleMcpReload()
    if (completion) output(completion)
  }
}

async function resume(sessionId?: string) {
  if (controller) throw new Error('请先停止当前请求')
  if (restoring) throw new Error('会话正在恢复')
  restoring = true
  let displayMessages: Array<Record<string, unknown>> = []
  try {
    await flushTranscript()
    const result = await loadConversationForResume(sessionId, undefined)
    if (!result) throw new Error('当前项目没有可恢复的会话')
    const restored = await processResumedConversation(result, { transcriptPath: result.fullPath }, { currentCwd: workspace, initialState: state })
    state = restored.initialState
    messages = restored.messages
    // 记录 transcript 链尾，后续消息接续写入同一会话。
    transcriptParent = messages.findLast(message => message.type === 'user' || message.type === 'assistant')?.uuid ?? null
    displayMessages = projectDesktopMessages(messages)
  } finally {
    restoring = false
  }
  output({ type: 'resumed', messages: displayMessages, permissionMode: state.toolPermissionContext.mode })
  refreshTasksV2()
}

const DESKTOP_PERMISSION_MODES = new Set<PermissionMode>(['default', 'plan', 'acceptEdits', 'bypassPermissions'])
function setPermissionMode(rawMode: string) {
  if (!DESKTOP_PERMISSION_MODES.has(rawMode as PermissionMode)) return
  const nextMode = rawMode as PermissionMode
  const preparedContext = transitionPermissionMode(state.toolPermissionContext.mode, nextMode, state.toolPermissionContext)
  setToolPermissionContext({
    ...preparedContext,
    mode: nextMode
  })
}

function cancelCurrentRun() {
  controller?.abort('user-cancel')
  const entries = [...pendingPermissions.values()]
  pendingPermissions.clear()
  permissionIdByToolUseId.clear()
  for (const entry of entries) entry.confirm.onAbort()
  for (const resolve of pendingQuestions.values()) resolve(null)
  pendingQuestions.clear()
}
// stdin 是主进程命令入口；请求类命令会带 ack，长任务结果通过 stdout 事件异步回传。
for await (const line of createInterface({ input: process.stdin })) {
  try {
    const command = JSON.parse(line)
    const ack = (error?: string) => {
      if (command.requestId) output({ type: 'ack', requestId: command.requestId, error })
    }
    if (command.type === 'initialize') {
      try {
        if (controller || restoring) throw new Error('会话正在执行')
        if (boundSessionId && command.sessionId !== boundSessionId) throw new Error('会话身份不匹配')
        if (command.resume) await resume(command.sessionId)
        ack()
      } catch (error) { ack(error instanceof Error ? error.message : String(error)) }
      continue
    }
    if (command.type === 'shutdown') {
      cancelCurrentRun()
      const deadline = Date.now() + 4000
      while (controller && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20))
      await flushTranscript().catch(() => {})
      ack()
      continue
    }
    if (command.runId && command.type !== 'send' && command.runId !== desktopRunId) {
      ack('运行已失效')
      continue
    }
    if (command.type === 'send') {
      if (controller || restoring) { ack('会话正在执行'); continue }
      if (boundSessionId && /^\/(clear|reset|new|resume|continue)(?:\s|$)/.test(command.text || '')) {
        ack('会话命令应通过桌面会话管理器执行')
        continue
      }
      desktopRunId = command.runId || null
    }
    if (boundSessionId && ['clear', 'resume'].includes(command.type)) { ack('会话身份已绑定'); continue }
    if (command.type === 'send' && typeof command.text === 'string') void send(command.text, Array.isArray(command.attachments) ? command.attachments : [], Array.isArray(command.images) ? command.images : []).catch(error => output({ type: 'error', message: error.message }))
    if (command.type === 'cancel') cancelCurrentRun()
    if (command.type === 'clear' && !controller && !restoring) {
      messages = []
      transcriptParent = null
      resetImagePasteCounter()
      regenerateSessionId()
      await resetSessionFilePointer()
      refreshTasksV2()
      output({ type: 'cleared' })
    }
    if (command.type === 'resume') void resume(typeof command.sessionId === 'string' ? command.sessionId : undefined).catch(error => output({ type: 'error', message: error.message }))
    if (command.type === 'permission' && typeof command.id === 'string') {
      const entry = pendingPermissions.get(command.id)
      if (entry) {
        pendingPermissions.delete(command.id)
        permissionIdByToolUseId.delete(entry.confirm.toolUseID)
        if (command.allowed === true) void entry.confirm.onAllow(entry.confirm.input, [])
        else entry.confirm.onReject('用户拒绝了工具调用')
      }
    }
    if (command.type === 'set_permission_mode' && typeof command.mode === 'string') setPermissionMode(command.mode)
    if (command.type === 'answer' && typeof command.id === 'string') {
      pendingQuestions.get(command.id)?.(command.answers && typeof command.answers === 'object' ? command.answers : null)
      pendingQuestions.delete(command.id)
    }
    if (command.type === 'get_settings') publishSettingsSnapshot()
    if (command.type === 'save_settings') {
      try { saveConnectionSettings(command.value) }
      catch (error) { output({ type: 'settings_error', message: error instanceof Error ? error.message : String(error) }) }
    }
    ack()
  } catch (error) {
    output({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
