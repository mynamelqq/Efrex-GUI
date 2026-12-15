import { createInterface } from 'node:readline'
import { getSessionId, switchSession } from '../src/bootstrap/state.js'
import { setup } from '../src/setup.js'
import { enableConfigs } from '../src/utils/config.js'
import { applySafeConfigEnvironmentVariables, getSettingsWithErrors } from '../src/utils/settings/settings.js'
import { settingsChangeDetector } from '../src/utils/settings/changeDetector.js'
import { getDefaultAppState } from '../src/state/AppStateStore.js'
import { getSystemPrompt } from '../src/constants/prompts.js'
import { getUserContext, getSystemContext } from '../src/context.js'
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
import { statSync } from 'node:fs'
import path from 'node:path'
import { recordTranscript, recordTurnDuration, flushTranscript } from '../src/utils/sessionStorage.js'
import { loadConversationForResume } from '../src/utils/conservationRecovery.js'
import { processResumedConversation } from '../src/utils/sessionRestore.js'
import type { Message } from '../src/package/message.js'
import { clearServerCache, getMcpToolsCommandsAndResources } from '../src/services/mcp/client.js'
import { getAllMcpConfigs } from '../src/services/mcp/config.js'
import { getSkillDirCommands } from '../src/skills/loadSkillsDir.js'
import type { Command } from '../src/types/command.js'
import { processTextPrompt } from '../src/utils/processUserInput/processTextPrompt.js'
import {
  createImageMetadataMessage,
  prepareAttachmentInput,
  type DesktopPastedImage
} from '../src/utils/processUserInput/processDesktopAttachments.js'
import { clearOpenAIClientCache } from '../src/services/api/openai/client.js'
import { resetSettings as resetAuxiliaryClientSettings } from '../src/openai.js'
import { refreshTasksV2, subscribeTasksV2 } from '../src/hooks/useTaskV2.js'
import { provisionContentReplacementState } from '../src/utils/toolResultStorage.js'

let desktopRunId: string | null = null
// 每行都是一条独立事件；主进程用 runId 丢弃旧任务迟到的消息。 JSON行协议 事件+RunId写入到stdout，主进程在stdout读取解析
const output = (event: unknown) =>
   process.stdout.write(`${JSON.stringify({ ...(event as object), ...(desktopRunId ? { runId: desktopRunId } : {}) })}\n`)

const boundSessionId = process.env.EFREX_DESKTOP_SESSION_ID//绑定的会话ID，desktop-worker启动时传入 保证：一个 Worker 从启动起就属于一个指定会话
if (boundSessionId) {
  // worker 从启动时绑定会话，后续命令不能把它切换到别的历史记录。
  if (!/^[0-9a-f-]{36}$/i.test(boundSessionId)) throw new Error('Invalid session ID')
  switchSession(boundSessionId as ReturnType<typeof getSessionId>)
}

const workspace = process.argv[2] || process.cwd()//工作区为启动时的命令行参数，或者当前目录
process.chdir(workspace)//切换工作目录
await setup(workspace)//agent运行时，设置state的工作目录
enableConfigs()//读取配置
const inheritedEnvironment = { ...process.env }//保存一份原始环境变量
//直接继承环境变量，后续会根据配置文件覆盖
let appliedEnvironmentKeys = new Set<string>()
function applyDesktopSettingsEnvironment() {//每次配置变化时，先撤销上一次配置对环境变量的修改，再应用最新配置
  for (const key of appliedEnvironmentKeys) {//记录上一次应用配置后发生变化的变量名
    if (inheritedEnvironment[key] === undefined) delete process.env[key]
    else process.env[key] = inheritedEnvironment[key]
  }
  applySafeConfigEnvironmentVariables()
  appliedEnvironmentKeys = new Set(Object.keys(process.env).filter(key => process.env[key] !== inheritedEnvironment[key]))
}
applyDesktopSettingsEnvironment()
if (boundSessionId) process.env.TASK_LIST_ID = boundSessionId
await settingsChangeDetector.initialize()//配置文件改动检测器初始化

let state = getDefaultAppState()
let messages: Message[] = []
let contentReplacementState = provisionContentReplacementState()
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
  recheckPendingPermissions()//权限变化后 重新检查一遍权限
}

const permissionQueueOps: PermissionQueueOps = {//权限队列操作
  push(confirm) {
    // 用独立 ID 关联界面答复与具体工具调用。
    const id = randomUUID()
    pendingPermissions.set(id, { id, confirm })//入队 权限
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
  update(toolUseID, patch) {//用补丁更新入队的请求entry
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
const signature = (file: string) => {//检查文件是否变化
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
  scheduleMcpReload()
})
output({ type: 'ready', workspace, model: state.mainLoopModel, settingsModel: state.settings.model, permissionMode: state.toolPermissionContext.mode, errors: getSettingsWithErrors().errors })
subscribeTasksV2(tasks => output({ type: 'tasks', tasks }))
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

async function send(text: string, attachments: string[] = [], pastedImages: DesktopPastedImage[] = [], startedAt = Date.now()) {
  if (controller) throw new Error('Request already running')
  if (restoring) throw new Error('正在恢复会话，请稍后发送')
  scanConfigFiles()
  const settingsErrors = getSettingsWithErrors().errors
  if (settingsErrors.length) throw new Error(`配置文件存在 ${settingsErrors.length} 个错误，请先修复后重试。`)
  controller = new AbortController()
  // 每次发送使用独立取消控制器，结束后在 finally 中释放。
  const runId = desktopRunId || randomUUID()
  let userMessageUuid: string | undefined
  let lastAssistantUuid: string | undefined
  const runUsage = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 }
  let completion: { type: 'done' | 'cancelled' | 'error', usage?: typeof runUsage, message?: string } | null = null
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
      contentReplacementState,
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
      if (message.type === 'user' && !message.isMeta) {
        userMessageUuid ??= message.uuid
        output({ type: 'message', message })
      }
    }
    // 仅在日志副本上标记新轮次，异常退出时避免按旧版时间戳估算。
    const initialMessages = prepared.messages.filter(message => message.type === 'user' || message.type === 'assistant')
      .map(message => message.uuid === userMessageUuid ? { ...message, desktopRunId: runId } : message)
    transcriptParent = await recordTranscript(initialMessages as Message[], transcriptParent ?? undefined, messages)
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
        if (event.type === 'assistant') lastAssistantUuid = event.uuid as string
        transcriptParent = await recordTranscript([event as Message], transcriptParent ?? undefined, messages)
      }
      output({ type: 'event', event })
    }
    completion = { type: controller.signal.aborted ? 'cancelled' : 'done', usage: runUsage }
  } catch (error) {
    completion = controller.signal.aborted
      ? { type: 'cancelled' }
      : { type: 'error', message: error instanceof Error ? error.message : String(error) }
  } finally {
    const endedAt = Math.max(startedAt, Date.now())
    const timing = { startedAt, endedAt, durationMs: endedAt - startedAt }
    let storageError: string | undefined
    try {
      if (completion && userMessageUuid) {
        await recordTurnDuration({ ...timing, runId, userMessageUuid, lastAssistantUuid, status: completion.type })
      }
    } catch {
      storageError = '本轮用时保存失败'
    }
    try {
      await flushTranscript()
    } catch {
      storageError = '会话记录保存失败'
    }
    controller = null
    if (mcpReloadPending) scheduleMcpReload()
    if (completion) output({ ...completion, ...timing, storageError })
  }
}

async function resume(sessionId?: string) {
  if (controller) throw new Error('请先停止当前请求')
  if (restoring) throw new Error('会话正在恢复')
  restoring = true
  try {
    await flushTranscript()
    const result = await loadConversationForResume(sessionId, undefined)
    if (!result) throw new Error('当前项目没有可恢复的会话')
    const restored = await processResumedConversation(result, { transcriptPath: result.fullPath }, { currentCwd: workspace, initialState: state })
    state = restored.initialState
    messages = restored.messages
    contentReplacementState = provisionContentReplacementState(messages, restored.contentReplacements)
    // 记录 transcript 链尾，后续消息接续写入同一会话。
    transcriptParent = messages.findLast(message => message.type === 'user' || message.type === 'assistant')?.uuid ?? null
  } finally {
    restoring = false
  }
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
for await (const line of createInterface({ input: process.stdin })) {//读取主进程的命令 shutdown等  会返回一个ack代表接收到该命令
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
    if (!['send', 'cancel', 'permission', 'set_permission_mode', 'answer'].includes(command.type)) {
      ack('不支持的桌面命令')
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
    if (command.type === 'send' && typeof command.text === 'string')
       void send(command.text, Array.isArray(command.attachments) ? command.attachments : [], Array.isArray(command.images) ? command.images : [], command.startedAt).catch(error => output({ type: 'error', message: error.message }))
    if (command.type === 'cancel') cancelCurrentRun()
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
    ack()
  } catch (error) {
    output({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}
