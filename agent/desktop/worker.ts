import { createInterface } from 'node:readline'
import { getPlanSlugCache, getSessionId, switchSession, addInvokedSkill } from '../src/bootstrap/state.js'
import { setup } from '../src/setup.js'
import { enableConfigs, invalidateGlobalConfigCache } from '../src/utils/config.js'
import { getGlobalEfrexFile } from '../src/utils/env.js'
import { applySafeConfigEnvironmentVariables, getSettingsWithErrors } from '../src/utils/settings/settings.js'
import { settingsChangeDetector } from '../src/utils/settings/changeDetector.js'
import { getDefaultAppState } from '../src/state/AppStateStore.js'
import { getSystemPrompt } from '../src/constants/prompts.js'
import { isMcpInstructionsDeltaEnabled } from '../src/utils/mcpInstructionsDelta.js'
import { getUserContext, getSystemContext, getContextWindowForModel } from '../src/context.js'
import { getAutoCompactThreshold, isAutoCompactEnabled } from '../src/services/compact/autoCompact.js'
import { tokenCountWithEstimation } from '../src/utils/tokens.js'
import { getMessagesAfterCompactBoundary, isCompactBoundaryMessage } from '../src/utils/messages.js'
import type { CompactProgressEvent } from '../src/Tool.js'
import { createFileStateCacheWithSizeLimit, restoreReadFileState } from '../src/utils/fileStateCache.js'
import { query } from '../src/query.js'
import compactCommand from '../src/commands/compact/index.js'
import { buildPostCompactMessages } from '../src/services/compact/compact.js'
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
import { getPlan, getPlanFilePath } from '../src/utils/plans.js'
import { loadConversationForResume } from '../src/utils/conservationRecovery.js'
import { processResumedConversation } from '../src/utils/sessionRestore.js'
import type { Message } from '../src/package/message.js'
import { clearServerCache, getMcpToolsCommandsAndResources } from '../src/services/mcp/client.js'
import { getAllMcpConfigs, isMcpServerDisabled, setMcpServerEnabled } from '../src/services/mcp/config.js'
import { clearCommandMemoizationCaches, getCommands, findCommand } from '../src/commands.js'
import { desktopSkillRevision } from '../src/utils/desktopSkills.js'
import { clearSkillCaches, getLoadedDynamicDirs, refreshDynamicSkills } from '../src/skills/loadSkillsDir.js'
import { initBundledSkills } from '../src/skills/bundled/index.js'
import { skillChangeDetector } from '../src/utils/skills/skillChangeDetector.js'
import { getSkillListingAttachments, resetSentSkillNames } from '../src/utils/attachments.js'
import { createAttachmentMessage, createUserMessage } from '../src/utils/messages.js'
import { recordSkillUsage } from '../src/utils/suggestions/skillUsageTracking.js'
import { parseSlashCommand } from '../src/utils/slashCommandParsing.js'
import { uniqBy } from 'lodash'
import type { TextBlockParam } from '@anthropic-ai/sdk/resources'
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
initBundledSkills()
if (boundSessionId) process.env.TASK_LIST_ID = boundSessionId
await settingsChangeDetector.initialize()//配置文件改动检测器初始化
void skillChangeDetector.initialize()

let state = getDefaultAppState()
let messages: Message[] = []
function reportContext() {
  const model = state.mainLoopModel
  output({
    type: 'context_usage',
    used: tokenCountWithEstimation(getMessagesAfterCompactBoundary(messages)),
    capacity: model ? getContextWindowForModel(model) : null,
    threshold: model && isAutoCompactEnabled() ? getAutoCompactThreshold(model) : null
  })
}
let contentReplacementState = provisionContentReplacementState()
let transcriptParent: Message['uuid'] | null = null
let controller: AbortController | null = null
let restoring = false
const fileState = createFileStateCacheWithSizeLimit(100)
const pendingPermissions = new Map<string, { id: string; confirm: ToolUseConfirm; review?: { plan: string | null; planFilePath: string } }>()
const planReviews = new Map<string, { plan: string | null; feedback?: string; declined?: boolean }>()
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
    const review = confirm.tool.name === 'ExitPlanMode'
      ? { plan: getPlan(), planFilePath: getPlanFilePath() }
      : undefined
    if (review) planReviews.set(confirm.toolUseID, { plan: review.plan })
    pendingPermissions.set(id, { id, confirm, review })//入队 权限
    permissionIdByToolUseId.set(confirm.toolUseID, id)
    output({
      type: 'permission_request',
      id,
      toolUseId: confirm.toolUseID,
      tool: confirm.tool.name,
      input: review ?? confirm.input,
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
let projectConfigSignature = signature(getGlobalEfrexFile())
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
  reportContext()
  output({ type: 'settings', model: state.mainLoopModel, settingsModel: state.settings.model, permissionMode: state.toolPermissionContext.mode, errors: getSettingsWithErrors().errors })
  scheduleMcpReload()
})
output({ type: 'ready', workspace, model: state.mainLoopModel, settingsModel: state.settings.model, permissionMode: state.toolPermissionContext.mode, errors: getSettingsWithErrors().errors })
subscribeTasksV2(tasks => output({ type: 'tasks', tasks }))
const serverCommands = new Map<string, Command[]>()
async function loadMcp(reconnect: boolean, target?: string) {
  if (!target) output({ type: 'mcp_loading' })
  if (reconnect) {
    const previous = state.mcp.clients.filter(client => client.type !== 'disabled' && (!target || client.name === target))
    await Promise.allSettled(previous.map(client => clearServerCache(client.name, client.config)))
    if (!target) {
      serverCommands.clear()
      state = { ...state, mcp: { ...state.mcp, clients: [], tools: [], commands: [], resources: {} } }
    }
  }
  const { servers, errors } = await getAllMcpConfigs()
  if (target && !Object.hasOwn(servers, target)) throw new Error('服务器配置已变更')
  if (errors.length) output({ type: 'mcp_error', message: errors.map(error => JSON.stringify(error)).join('\n') })
  await getMcpToolsCommandsAndResources(({ client, tools, commands }) => {
    serverCommands.set(client.name, commands)
    state = {
      ...state,
      mcp: {
        ...state.mcp,
        clients: [...state.mcp.clients.filter(item => item.name !== client.name), client],
        tools: [...state.mcp.tools.filter(item => item.mcpInfo?.serverName !== client.name), ...tools],
        commands: [...serverCommands.values()].flat()
      }
    }
    output({ type: 'mcp', server: client.name, status: client.type, tools: tools.map(tool => tool.name) })
  }, target ? { [target]: servers[target]! } : servers)
  output({ type: 'mcp_snapshot', servers: state.mcp.clients.map(client => ({ name: client.name, status: client.type })), tools: state.mcp.tools.map(tool => tool.name) })
  emitSkills()
}
function serializeDesktopSkills(commands: Command[]) {
  const dynamicDirs = new Set(getLoadedDynamicDirs())
  return uniqBy(
    commands.filter(
      cmd =>
        cmd.type === 'prompt' &&
        cmd.source !== 'builtin' &&
        cmd.userInvocable !== false &&
        !cmd.isHidden,
    ),
    'name',
  ).map(cmd => ({
    name: cmd.name,
    description: cmd.description,
    whenToUse: cmd.whenToUse,
    argumentHint: cmd.argumentHint,
    source: cmd.source,
    loadedFrom: cmd.loadedFrom,
    runtime: cmd.type === 'prompt' && (cmd.loadedFrom === 'mcp' || cmd.source === 'mcp' ||
      !!(cmd.skillRoot && dynamicDirs.has(path.dirname(cmd.skillRoot)))),
    conditionalRoot: cmd.type === 'prompt' && cmd.paths?.length ? cmd.skillRoot : undefined,
  }))
}
function emitSkills() {
  if (skillRevision === undefined) return
  output({ type: 'skills', skills: serializeDesktopSkills([...cliCommands, ...state.mcp.commands]) })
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
let skillRevision: string | undefined
mcpLoad = loadMcp(false).catch(error => { output({ type: 'mcp_error', message: error instanceof Error ? error.message : String(error) }) })
let commandQueue = Promise.resolve()
function refreshCommands(notified = false) {
  const refresh = commandQueue.then(async () => {
    const revision = await desktopSkillRevision(workspace, getLoadedDynamicDirs())
    if (revision !== skillRevision && skillRevision !== undefined) {
      clearSkillCaches(true)
      clearCommandMemoizationCaches()
      await refreshDynamicSkills()
      resetSentSkillNames()
    } else if (!notified && skillRevision !== undefined) return
    cliCommands = await getCommands(workspace)
    skillRevision = revision
    emitSkills()
  })
  commandQueue = refresh.catch(error => {
    output({ type: 'command_error', message: error instanceof Error ? error.message : String(error) })
  })
  return refresh
}
void refreshCommands()
skillChangeDetector.subscribe(() => {
  void refreshCommands(true)
})
for (let directory = workspace; ; directory = path.dirname(directory)) {
  const file = path.join(directory, '.mcp.json')
  mcpSignatures.set(file, signature(file))
  if (directory === path.parse(directory).root) break
}
function scanConfigFiles() {
  // 项目级 MCP 开关由不同会话的 Worker 共享。
  const currentSignature = signature(getGlobalEfrexFile())
  if (projectConfigSignature !== currentSignature) {
    projectConfigSignature = currentSignature
    invalidateGlobalConfigCache()
    if (state.mcp.clients.some(client => isMcpServerDisabled(client.name) !== (client.type === 'disabled'))) {
      scheduleMcpReload()
    }
  }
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

async function send(text: string, attachments: string[] = [], pastedImages: DesktopPastedImage[] = [], startedAt = Date.now(), compactInstructions?: string | null, invokedSkills: string[] = []) {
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
    await refreshCommands()
    const allCommands = uniqBy([...cliCommands, ...state.mcp.commands], 'name')
    const tools = assembleToolPool(state.toolPermissionContext, state.mcp.tools)
    let toolPool = tools
    let mcpToolsSnapshot = state.mcp.tools
    let permissionContextSnapshot = state.toolPermissionContext
    const toolUseContext = {
      options: {
        commands: allCommands, tools, debug: false, verbose: false,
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
      onCompactProgress: (progress: CompactProgressEvent) => output({ type: 'event', event: progress }),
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
    if (typeof compactInstructions === 'string') {
      if (!compactCommand.isEnabled()) throw new Error('上下文压缩已禁用')
      if (!messages.length) throw new Error('暂无可压缩的上下文')
      const { call: runCompact } = await compactCommand.load()
      controller.signal.throwIfAborted()
      const result = await runCompact(compactInstructions, toolUseContext as Parameters<typeof runCompact>[1])
      controller.signal.throwIfAborted()
      if (result.type !== 'compact') throw new Error('上下文压缩未完成')
      const next = buildPostCompactMessages(result.compactionResult)
      // 边界和摘要一起写入，成功后再切换运行中的上下文。
      transcriptParent = await recordTranscript(next, transcriptParent ?? undefined, next)
      messages = next
      reportContext()
      completion = { type: 'done' }
      return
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
    const skillListingAttachments = await getSkillListingAttachments(toolUseContext as never)
    const skillListingMessages = skillListingAttachments.map(attachment => createAttachmentMessage(attachment))

    // 处理用户显式引用的 skill token（或直接输入的 /skill 命令）
    const explicitSkills = [...new Set(
      invokedSkills
        .filter((name): name is string => typeof name === 'string')
        .map(name => name.trim().replace(/^\/+/, ''))
        .filter(Boolean)
    )]
    let skillsToExpand = explicitSkills
    let skillArgsText = text.trim()
    if (skillsToExpand.length > 0) {
      // 去掉正文里对应的 /skill 令牌，将剩余指令作为参数传给 skill
      let remaining = text
      for (const name of skillsToExpand) {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        remaining = remaining.replace(new RegExp(`(^|\\s)/${escaped}(?=\\s|/|$)`, 'g'), '$1')
      }
      skillArgsText = remaining.trim()
    } else {
      const parsedSlash = parseSlashCommand(text)
      if (parsedSlash) {
        const matched = findCommand(parsedSlash.commandName, allCommands)
        if (matched && matched.type === 'prompt') {
          skillsToExpand = [matched.name]
          skillArgsText = parsedSlash.args
        }
      }
    }

    const skillMetaMessages: Message[] = []
    for (const skillName of skillsToExpand) {
      const command = findCommand(skillName, allCommands)
      if (!command || command.type !== 'prompt') continue
      recordSkillUsage(command.name)
      output({ type: 'command', name: command.name })
      const blocks = await command.getPromptForCommand(skillArgsText, toolUseContext as never)
      const skillPath = command.source ? `${command.source}:${command.name}` : command.name
      const skillContent = blocks
        .filter((b): b is TextBlockParam => b.type === 'text')
        .map(b => b.text)
        .join('\n\n')
      addInvokedSkill(command.name, skillPath, skillContent, null)
      skillMetaMessages.push(createUserMessage({ content: blocks, isMeta: true }))
      if (command.allowedTools?.length) {
        state = {
          ...state,
          toolPermissionContext: {
            ...state.toolPermissionContext,
            alwaysAllowRules: {
              ...state.toolPermissionContext.alwaysAllowRules,
              command: [
                ...new Set([
                  ...(state.toolPermissionContext.alwaysAllowRules.command || []),
                  ...command.allowedTools,
                ]),
              ],
            },
          },
        }
      }
      if (command.effort !== undefined) {
        state = { ...state, effortValue: command.effort }
      }
    }

    const prepared = processTextPrompt(normalizedInput, imageContentBlocks, skillListingMessages, imagePasteIds)
    if (skillMetaMessages.length > 0) prepared.messages.push(...skillMetaMessages)
    const imageMetaMessage = createImageMetadataMessage(imageMetadataTexts)
    if (imageMetaMessage) prepared.messages.push(imageMetaMessage)
    if (!prepared.shouldQuery) {
      completion = { type: 'done' }
      return
    }
    messages.push(...prepared.messages)
    reportContext()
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
    const mcpClients = toolUseContext.options.mcpClients
    const useMcpDelta = isMcpInstructionsDeltaEnabled(true)
    const systemPrompt = asSystemPrompt(await getSystemPrompt(tools, state.mainLoopModel, [], useMcpDelta ? [] : mcpClients))
    for await (const event of query({
      messages, systemPrompt,
      useMcpDelta,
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
      if (event.type === 'system' && isCompactBoundaryMessage(event)) {
        // 保留旧链尾供桌面历史回溯，模型从新边界开始。
        messages.length = 0
        messages.push(event)
        transcriptParent = await recordTranscript(messages, transcriptParent ?? undefined)
      } else if (event.type === 'attachment' && event.attachment.type === 'file') {
        messages.push(event)
        reportContext()
      } else if ((event.type === 'assistant' || event.type === 'user') && 'uuid' in event && 'message' in event) {
        messages.push(event as Message)
        if (event.type === 'assistant') lastAssistantUuid = event.uuid as string
        // 桌面审批快照只随工具结果写入历史，不拼入下一轮模型请求。
        let record = event as Message
        if (event.type === 'user' && Array.isArray(event.message.content) && planReviews.size) {
          for (const block of event.message.content) {
            if (block.type !== 'tool_result') continue
            const review = planReviews.get(block.tool_use_id)
            if (!review) continue
            planReviews.delete(block.tool_use_id)
            const desktopPlanReview = { ...review, toolUseId: block.tool_use_id }
            record = { ...event, desktopPlanReview } as Message
            break
          }
        }
        transcriptParent = await recordTranscript([record], transcriptParent ?? undefined, messages)
        reportContext()
        if (event.type !== 'user' || !event.isCompactSummary) output({ type: 'event', event: record })
        continue
      }
      output({ type: 'event', event })
    }
    completion = { type: controller.signal.aborted ? 'cancelled' : 'done', usage: runUsage }
  } catch (error) {
    completion = controller.signal.aborted
      ? { type: 'cancelled' }
      : { type: 'error', message: error instanceof Error ? error.message : String(error) }
  } finally {
    planReviews.clear()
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
    restoreReadFileState(fileState, messages, workspace)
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
        reportContext()
        ack()
      } catch (error) { ack(error instanceof Error ? error.message : String(error)) }
      continue
    }
    if (command.type === 'plan_path') {
      output({ type: 'ack', requestId: command.requestId, planPath: getPlanSlugCache().has(getSessionId()) ? getPlanFilePath() : undefined })
      continue
    }
    if (command.type === 'mcp_action') {
      try {
        if (controller || restoring) throw new Error('请等待当前任务完成')
        await mcpLoad
        const { name, action } = command
        if (!name || !state.mcp.clients.some(client => client.name === name)) throw new Error('服务器不存在')
        if (action === 'enable' || action === 'disable') {
          setMcpServerEnabled(name, action === 'enable')
          projectConfigSignature = signature(getGlobalEfrexFile())
          if (isMcpServerDisabled(name) !== (action === 'disable')) throw new Error('无法保存 MCP 配置')
        } else if (action !== 'reconnect') throw new Error('未知操作')
        const refresh = loadMcp(true, name)
        mcpLoad = refresh.catch(() => {})
        await refresh
        ack()
      } catch (error) { ack(error instanceof Error ? error.message : String(error)) }
      continue
    }
    if (command.type === 'shutdown') {
      cancelCurrentRun()
      skillChangeDetector.dispose()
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
       void send(command.text, Array.isArray(command.attachments) ? command.attachments : [], Array.isArray(command.images) ? command.images : [], command.startedAt, command.compactInstructions, Array.isArray(command.skills) ? command.skills : []).catch(error => output({ type: 'error', message: error.message }))
    if (command.type === 'cancel') cancelCurrentRun()
    if (command.type === 'permission' && typeof command.id === 'string') {
      const entry = pendingPermissions.get(command.id)
      if (entry) {
        pendingPermissions.delete(command.id)
        permissionIdByToolUseId.delete(entry.confirm.toolUseID)
        if (command.allowed === true) {
          const input = entry.review ? { ...entry.review, approvalMode: 'default' } : entry.confirm.input
          void entry.confirm.onAllow(input, [])
        } else if (entry.review) {
          planReviews.set(entry.confirm.toolUseID, { plan: entry.review.plan, declined: true, feedback: command.feedback })
          entry.confirm.onReject(command.feedback
            ? 'User declined this plan. Stay in plan mode and revise it: ' + command.feedback
            : 'User declined this plan. Stay in plan mode and ask what to revise.')
        } else if (entry.confirm.tool.name === 'EnterPlanMode') {
          entry.confirm.onReject('User declined plan mode. Continue without entering plan mode.')
        } else entry.confirm.onReject('用户拒绝了工具调用')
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
