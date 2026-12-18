import { addTool, applyAgentEvent, createAssistant, finishAssistant, restoreConversation } from './conversation.js'
import { latestSessionDate } from './session-order.js'

export const activeStatuses = new Set(['queued', 'starting', 'running', 'waiting'])

export const isUnstartedSession = session => !!session?.id && !session.persisted && !session.runId && !session.messages?.length

export function createSessionState(metadata) {
  return {
    ...metadata, status: 'idle', runId: null, seq: 0, messages: [], tasks: [],
    permissionQueue: [], questionQueue: [], question: null, answerValues: {}, error: '',
    permissionMode: 'default', model: '', loaded: false, unread: false,
    contextUsage: null, mcpServers: [], mcpLoading: true, mcpError: false, skills: null,
    draft: '', attachments: [], queuedMessages: [], scrollTop: 0, autoScroll: false
  }
}

// 由主进程投影和渲染器共享。从不依赖于 Vue 或 Node。
export function reduceSessionEvent(session, envelope) {
  if (envelope.seq <= session.seq) return false
  const payload = envelope.event
  if (envelope.runId && session.runId && envelope.runId !== session.runId && payload.type !== 'submitted') return false
  session.seq = envelope.seq
  if (payload.type === 'metadata') {
    session.date = payload.date
    session.title = payload.title || session.title
  } else if (payload.date) session.date = latestSessionDate(session.date, payload.date)
  if (payload.type === 'submitted') {
    session.runId = envelope.runId
    session.status = 'queued'
    session.error = ''
    if (payload.manualCompact) {
      session.messages.push({ role: 'compact', status: 'running' })
      return true
    }
    const submittedAt = Date.parse(payload.date)
    const createdAt = Number.isFinite(submittedAt) ? submittedAt : Date.now()
    session.messages.push({ role: 'user', content: payload.text, attachments: payload.attachments || [], skills: payload.skills || [], images: payload.displayImages || [], createdAt }, createAssistant(createdAt))
    session.loaded = true
    session.title = session.title || payload.text.split('\n')[0].slice(0, 80) || '图片分析'
  }
  if (payload.type === 'status') session.status = payload.status
  if (payload.type === 'context_usage') {
    const { used, capacity, threshold } = payload
    session.contextUsage = { used, capacity, threshold }
  }
  if (payload.type === 'mcp_loading') {
    session.mcpServers = []
    session.mcpLoading = true
    session.mcpError = false
  }
  if (payload.type === 'mcp') {
    session.mcpServers = session.mcpServers.filter(server => server.name !== payload.server)
    session.mcpServers.push({ name: payload.server, status: payload.status, tools: payload.tools })
  }
  if (payload.type === 'mcp_snapshot') {
    session.mcpServers = payload.servers.map(server => ({
      ...server, tools: session.mcpServers.find(item => item.name === server.name)?.tools || []
    }))
    session.mcpLoading = false
  }
  if (payload.type === 'mcp_error') {
    session.mcpError = true
    session.mcpLoading = false
  }
  if (payload.type === 'skills') {
    session.skills = Array.isArray(payload.skills) ? payload.skills : []
  }
  if (payload.type === 'storage_error') session.error = payload.message
  if (payload.type === 'ready' || payload.type === 'settings') {
    session.model = payload.model || session.model
  }
  if (payload.type === 'permission_mode') session.permissionMode = payload.mode
  if (payload.type === 'history_loaded') {
    session.title = payload.title || session.title
    session.branchOrigin = payload.branchOrigin || null
    session.messages = restoreConversation(payload.messages)
    session.permissionMode = payload.permissionMode || session.permissionMode
    session.model = payload.model || session.model
    session.loaded = true
  }
  if (payload.type === 'resumed' && !activeStatuses.has(session.status)) {
    session.messages = restoreConversation(payload.messages)
    session.loaded = true
  }
  if (payload.type === 'event' || ['reasoning', 'text', 'step_start', 'tool_call', 'tool_result', 'attachment_loading', 'attachment_loaded'].includes(payload.type)) {
    if (session.messages.at(-1)?.role === 'compact') return true
    if (session.messages.at(-1)?.role !== 'assistant') session.messages.push(createAssistant())
    applyAgentEvent(session.messages.at(-1), payload)
  }
  if (payload.type === 'tasks') session.tasks = payload.tasks || []
  if (payload.type === 'permission_request' && !session.permissionQueue.some(item => item.id === payload.id)) {
    session.permissionQueue.push(payload)
    if (payload.tool === 'ExitPlanMode') {
      const assistant = session.messages.at(-1)
      if (assistant?.role === 'assistant') {
        const tool = addTool(assistant, { id: payload.toolUseId, name: payload.tool })
        tool.planReview = { requestId: payload.id, plan: payload.input?.plan }
      }
    }
  }
  if (payload.type === 'permission_resolved') session.permissionQueue = session.permissionQueue.filter(item => item.id !== payload.id)
  if (payload.type === 'question_request') {
    if (!session.questionQueue.some(item => item.id === payload.id)) session.questionQueue.push(payload)
    if (!session.question) { session.question = session.questionQueue[0]; session.answerValues = {} }
  }
  if (payload.type === 'question_resolved') {
    session.questionQueue = session.questionQueue.filter(item => item.id !== payload.id)
    if (session.question?.id === payload.id) { session.question = session.questionQueue[0] || null; session.answerValues = {} }
  }
  if (['done', 'cancelled', 'error', 'exit'].includes(payload.type)) {
    session.status = payload.type === 'error' ? 'error' : payload.type === 'exit' ? 'interrupted' : 'idle'
    session.error = payload.message || payload.storageError || (payload.type === 'exit' ? '任务已中断，可继续发送' : '')
    session.permissionQueue = []
    session.questionQueue = []
    session.question = null
    const assistant = session.messages.at(-1)
    if (assistant?.status === 'running') {
      const status = payload.type === 'exit' ? 'error' : payload.type
      if (assistant.role === 'compact') {
        assistant.status = status
        return true
      }
      const endedAt = payload.endedAt ?? (Date.parse(payload.date) || Date.now())
      finishAssistant(assistant, status, endedAt, payload.usage, payload)
    }
  }
  return true
}
