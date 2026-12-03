<template>
  <div class="shell">
    <WindowBar
      :sidebar-open="sidebarOpen"
      :busy="busy"
      :can-go-back="navIndex > 0"
      :can-go-forward="navIndex < navHistory.length - 1"
      @toggle-sidebar="sidebarOpen = !sidebarOpen"
      @nav-back="goBack"
      @nav-forward="goForward"
      @menu-action="handleMenuAction"
    />
    <div class="workspace-frame">
      <Sidebar
        :sessions="sessions"
        :history-sessions="historySessions"
        :active-session-id="activeSessionId"
        :active-title="conversationTitle"
        :busy="busy"
        :workspace="currentWorkspace"
        :open="sidebarOpen"
        @resume="resumeSession"
        @new-chat="newChat"
        @select-workspace="pickWorkspace"
        @open-settings="openSettings"
      />
      <main class="main">
        <div class="content">
          <template v-if="!messages.length && !sessionLoading">
            <HeroSection
              v-model="homeDraft"
              :model="model"
              :workspace="currentWorkspace"
              :projects="knownProjects"
              :busy="busy"
              @send="send"
              @workspace-change="switchWorkspace"
              @select-workspace="pickWorkspace"
              @clear-workspace="clearWorkspace"
              @open-settings="openSettings"
            />
            <div v-if="error" class="chat-error home-error">{{ error }}</div>
          </template>

          <section v-else class="chat-view">
            <div class="chat-header">
              <div class="chat-header-title">
                <Icon name="folder" />
                <h2>{{ conversationTitle }}</h2>
              </div>
              <div class="chat-header-actions">
                <button
                  type="button"
                  class="chat-header-btn"
                  data-tooltip="新任务"
                  aria-label="新任务"
                  :disabled="busy"
                  @click="newChat"
                >
                  <Icon name="more" />
                </button>
                <button
                  type="button"
                  class="chat-header-btn"
                  :data-tooltip="copiedConversation ? '已复制' : '复制对话'"
                  :aria-label="copiedConversation ? '已复制' : '复制对话'"
                  :disabled="!messages.length"
                  @click="copyConversation"
                >
                  <Icon :name="copiedConversation ? 'check' : 'share'" />
                </button>
                <button
                  type="button"
                  class="chat-header-btn"
                  data-tooltip="模型连接"
                  aria-label="模型连接"
                  :disabled="busy || sessionLoading"
                  @click="openSettings"
                >
                  <Icon name="sliders" />
                </button>
                <button
                  type="button"
                  class="chat-header-btn"
                  :data-tooltip="sidebarOpen ? '收起侧栏' : '展开侧栏'"
                  :aria-label="sidebarOpen ? '收起侧栏' : '展开侧栏'"
                  @click="sidebarOpen = !sidebarOpen"
                >
                  <Icon name="panel-right" />
                </button>
              </div>
            </div>

            <div ref="chatMessagesRef" class="chat-messages" @scroll="handleMessagesScroll">
              <div v-if="sessionLoading" class="chat-column chat-loading" role="status" aria-label="正在加载对话">
                <div class="skeleton-group">
                  <span class="skeleton-line" aria-hidden="true"></span>
                  <span class="skeleton-line is-medium" aria-hidden="true"></span>
                  <span class="skeleton-line is-short" aria-hidden="true"></span>
                </div>
              </div>
              <div v-else class="chat-column chat-stream">
                <article v-for="(message, index) in messages" :key="index" class="chat-message" :class="message.role">
                  <template v-if="message.role === 'assistant'">
                    <AgentRun
                      v-if="message.status === 'running' || message.steps?.length || message.currentStep?.tools?.length || message.currentStep?.reasoning"
                      :message="message"
                    />
                    <div v-if="message.attachmentLoading" class="attachment-loading">
                      正在读取附件<span class="loading-dots">···</span>
                    </div>
                    <MarkdownMessage v-if="message.content" :text="message.content" />
                    <div v-if="message.status === 'error' && !message.content" class="assistant-status">
                      本轮执行失败，已保留记录。
                    </div>
                    <div v-if="message.status === 'cancelled' && !message.content" class="assistant-status">
                      已停止
                    </div>
                    <div v-if="message.status !== 'running' && message.content" class="message-actions">
                      <button
                        type="button"
                        class="message-action-btn"
                        :data-tooltip="copiedMessage === message ? '已复制' : '复制'"
                        :aria-label="copiedMessage === message ? '已复制' : '复制'"
                        @click="copyMessage(message)"
                      >
                        <Icon :name="copiedMessage === message ? 'check' : 'copy'" />
                      </button>
                    </div>
                  </template>
                  <div v-else class="chat-text">{{ message.content }}</div>
                </article>
              </div>
            </div>

            <div class="chat-footer">
              <button
                v-if="!autoScrollToBottom && messages.length && !sessionLoading"
                type="button"
                class="scroll-bottom-btn"
                aria-label="回到底部"
                @click="scrollToBottom(true)"
              >
                <Icon name="arrow-down" />
              </button>
              <div class="chat-column">
                <div v-if="error" class="chat-error">{{ error }}</div>
                <div class="composer-stack">
                <section v-if="question" class="question-card" role="dialog" aria-label="回答问题">
                  <div v-for="item in question.questions" :key="item.question" class="question-item">
                    <p class="question-title"><Icon name="chat" />{{ item.question }}<span v-if="item.multiSelect" class="question-hint">可多选</span></p>
                    <div class="question-options" role="group" :aria-label="item.question">
                      <button
                        v-for="(option, optionIndex) in item.options"
                        :key="option.label"
                        type="button"
                        class="question-option"
                        :aria-pressed="!!answerValues[item.question]?.split(', ').includes(option.label)"
                        :class="{ selected: answerValues[item.question]?.split(', ').includes(option.label) }"
                        :title="option.description"
                        @click="chooseAnswer(item, option.label)"
                      >
                        <span class="question-option-number">{{ optionIndex + 1 }}</span>
                        <span class="question-option-content"><span>{{ option.label }}</span><small v-if="option.description">{{ option.description }}</small></span>
                        <Icon v-if="answerValues[item.question]?.split(', ').includes(option.label)" name="check" />
                      </button>
                    </div>
                    <input v-model="answerValues[item.question]" :aria-label="`${item.question}：自定义回答`" placeholder="输入自定义回答…" />
                  </div>
                  <div class="permission-actions">
                    <button type="button" class="secondary-button" @click="answerQuestions(false)">取消</button>
                    <button
                      type="button"
                      class="secondary-button question-submit"
                      :disabled="question.questions.some(item => !answerValues[item.question]?.trim())"
                      @click="answerQuestions(true)"
                    >
                      提交
                    </button>
                  </div>
                </section>
                  <ToolPermissionCard v-if="permission" :permission="permission" @decide="decide" />
                  <div class="chat-compose">
                  <div v-if="chatAttachments.length" class="attachment-list">
                    <div v-for="filePath in chatAttachments" :key="filePath" class="attachment-chip">
                      <Icon name="file" />
                      <span :title="filePath">{{ filePath.split(/[\\/]/).pop() }}</span>
                      <button
                        type="button"
                        aria-label="移除附件"
                        @click="chatAttachments = chatAttachments.filter(item => item !== filePath)"
                      >
                        <Icon name="close" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    v-model="draft"
                    rows="2"
                    aria-label="输入后续指令"
                    placeholder="输入后续指令，Ctrl+Enter 运行"
                    @keydown.ctrl.enter.prevent="sendDraft"
                  ></textarea>
                  <div class="chat-compose-toolbar">
                    <div class="chat-compose-tools">
                      <button
                        class="square-button"
                        type="button"
                        :disabled="busy || sessionLoading"
                        aria-label="添加文件"
                        title="添加文件"
                        @click="pickChatFiles"
                      >
                        <Icon name="plus" />
                      </button>
                      <button
                        class="workspace-button"
                        type="button"
                        :disabled="busy || sessionLoading"
                        :title="currentWorkspace"
                        @click="pickWorkspace"
                      >
                        <Icon name="folder" />
                        <span>{{ currentWorkspace ? currentWorkspace.split(/[\\/]/).pop() : '选择项目' }}</span>
                      </button>
                    </div>
                    <div class="chat-compose-actions">
                      <button
                        v-if="model"
                        type="button"
                        class="chat-model"
                        :title="model"
                        :disabled="busy || sessionLoading"
                        @click="openSettings"
                      >
                        {{ model }}
                      </button>
                      <button v-if="busy" class="stop-button" type="button" @click="cancel">停止</button>
                      <button
                        v-else
                        class="send-button"
                        type="button"
                        aria-label="运行"
                        :disabled="sessionLoading || !draft.trim()"
                        @click="sendDraft"
                      >
                        <Icon name="arrow-up" />
                      </button>
                    </div>
                  </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </main>
    </div>

    <SettingsPanel
      v-if="settingsOpen"
      :snapshot="settingsSnapshot"
      :saving="settingsSaving"
      :error="settingsError"
      @close="settingsOpen = false"
      @save="saveConnection"
    />

    <div v-if="infoModal" class="settings-backdrop" @click.self="infoModal = null">
      <section class="settings-panel info-panel" role="dialog" aria-modal="true">
        <div class="settings-heading">
          <div>
            <h2>{{ infoModal === 'shortcuts' ? '快捷键' : '关于 Efrex' }}</h2>
          </div>
          <button type="button" class="settings-close" aria-label="关闭" @click="infoModal = null">
            <Icon name="close" />
          </button>
        </div>
        <div v-if="infoModal === 'shortcuts'" class="info-list">
          <div><span>运行任务</span><kbd>Ctrl+Enter</kbd></div>
          <div><span>新任务</span><kbd>Ctrl+N</kbd></div>
          <div><span>关闭弹窗或菜单</span><kbd>Esc</kbd></div>
        </div>
        <div v-else class="info-about">
          <p>Efrex 智能体运行工作区</p>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import Sidebar from './components/Sidebar.vue'
import WindowBar from './components/WindowBar.vue'
import HeroSection from './components/HeroSection.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import ToolPermissionCard from './components/ToolPermissionCard.vue'
import MarkdownMessage from './components/MarkdownMessage.vue'
import AgentRun from './components/AgentRun.vue'
import Icon from './components/Icon.vue'
import { computed, nextTick, onMounted, onBeforeUnmount, ref } from 'vue'
import { applyAgentEvent, createAssistant, finishAssistant, restoreConversation } from './conversation.js'

const sidebarOpen = ref(true)
const infoModal = ref(null)
const navHistory = ref([{ type: 'home' }])
const navIndex = ref(0)
const messages = ref([])
const busy = ref(false)
const sessionLoading = ref(false)
const loadingSessionTitle = ref('')
const error = ref('')
const model = ref('')
const WORKSPACES_STORAGE_KEY = 'efrex:remembered-workspaces'
const LAST_WORKSPACE_STORAGE_KEY = 'efrex:last-workspace'

const readStoredWorkspaces = () => {
  try {
    const raw = window.localStorage?.getItem(WORKSPACES_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string' && item.trim()) : []
  } catch {
    return []
  }
}

const readLastWorkspace = () => {
  try {
    return window.localStorage?.getItem(LAST_WORKSPACE_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

const currentWorkspace = ref('')
const rememberedWorkspaces = ref(readStoredWorkspaces())
const sessions = ref([])
const historySessions = ref([])

const rememberWorkspace = workspace => {
  if (!workspace) return
  const next = [workspace, ...rememberedWorkspaces.value.filter(item => item !== workspace)].slice(0, 20)
  rememberedWorkspaces.value = next
  try {
    window.localStorage?.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(next))
    window.localStorage?.setItem(LAST_WORKSPACE_STORAGE_KEY, workspace)
  } catch {}
}

const knownProjects = computed(() => {
  const seen = new Set()
  const list = []
  const add = workspace => {
    if (!workspace || seen.has(workspace)) return
    seen.add(workspace)
    list.push({
      workspace,
      name: workspace.split(/[\\/]/).filter(Boolean).pop() || workspace
    })
  }
  add(currentWorkspace.value)
  for (const workspace of rememberedWorkspaces.value) add(workspace)
  for (const session of historySessions.value) add(session?.workspace)
  return list
})
const activeSessionId = ref(null)
const draft = ref('')
const homeDraft = ref('')
const chatAttachments = ref([])
const permissionQueue = ref([])
const permission = computed(() => permissionQueue.value[0] || null)
let decidingPermission = false
const question = ref(null)
const answerValues = ref({})
const settingsOpen = ref(false)
const settingsSnapshot = ref(null)
const settingsSaving = ref(false)
const settingsError = ref('')
const chatMessagesRef = ref(null)
const autoScrollToBottom = ref(true)
const copiedMessage = ref(null)
const copiedConversation = ref(false)

const conversationTitle = computed(
  () => messages.value.find(item => item.role === 'user')?.content?.split('\n')[0]?.slice(0, 80) || loadingSessionTitle.value || '任务'
)

const ensureAssistant = () => {
  if (messages.value.at(-1)?.role !== 'assistant') messages.value.push(createAssistant())
  return messages.value.at(-1)
}

let unsubscribe
let resumeRequestId = 0
let workspaceRequestId = 0
let restoringWorkspace = null
let pendingResume = null
let pendingClear = false

const refreshHistory = async () => {
  try {
    historySessions.value = await window.agent?.history() || []
  } catch (cause) {
    error.value = cause.message
  }
}

const handleMessagesScroll = () => {
  const element = chatMessagesRef.value
  if (!element) return
  autoScrollToBottom.value = element.scrollHeight - element.scrollTop - element.clientHeight <= 80
}

const scrollToBottom = (force = false) => nextTick(() => {
  const element = chatMessagesRef.value
  if (element && (force || autoScrollToBottom.value)) element.scrollTop = element.scrollHeight
})

const copyConversation = async () => {
  const text = messages.value
    .filter(item => item.content)
    .map(item => `${item.role === 'user' ? '用户' : '助手'}：\n${item.content}`)
    .join('\n\n')
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    copiedConversation.value = true
    setTimeout(() => { copiedConversation.value = false }, 1500)
  } catch {
    copiedConversation.value = false
  }
}

const copyMessage = async message => {
  try {
    await navigator.clipboard.writeText(message.content)
    copiedMessage.value = message
    setTimeout(() => {
      if (copiedMessage.value === message) copiedMessage.value = null
    }, 1500)
  } catch {
    copiedMessage.value = null
  }
}

const handleGlobalKeydown = event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
    event.preventDefault()
    void newChat()
  } else if (event.key === 'Escape' && infoModal.value) {
    infoModal.value = null
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleGlobalKeydown)
  void refreshHistory().then(() => {
    const lastWorkspace = readLastWorkspace()
    if (lastWorkspace && !currentWorkspace.value) void switchWorkspace(lastWorkspace, { silent: true })
  })
  unsubscribe = window.agent?.onEvent(payload => {
    const { type, message, model: nextModel } = payload
    if (type === 'ready' || type === 'settings') {
      model.value = nextModel || ''
      if (type === 'ready' && payload.workspace) {
        currentWorkspace.value = payload.workspace
        rememberWorkspace(payload.workspace)
      }
      if (payload.errors?.length) error.value = `配置文件存在 ${payload.errors.length} 个错误，请先修复。`
      else if (error.value.startsWith('配置文件存在')) error.value = ''
    }
    if (type === 'event' || ['reasoning', 'text', 'step_start', 'tool_call', 'tool_result', 'attachment_loading', 'attachment_loaded'].includes(type)) {
      applyAgentEvent(ensureAssistant(), payload)
      scrollToBottom()
    }
    if (type === 'error') {
      if (restoringWorkspace) {
        restoringWorkspace = null
        if (pendingResume) {
          const next = pendingResume
          pendingResume = null
          if (next.requestId === resumeRequestId) void startResumeRequest(next.session, next.requestId)
          return
        }
        if (pendingClear) {
          pendingClear = false
          void window.agent?.clear()
          return
        }
      }
      error.value = message
      busy.value = false
      if (sessionLoading.value) {
        sessionLoading.value = false
        activeSessionId.value = null
        loadingSessionTitle.value = ''
      }
      permissionQueue.value = []
      question.value = null
      if (messages.value.at(-1)?.role === 'assistant') finishAssistant(messages.value.at(-1), 'error')
      scrollToBottom()
    }
    if (type === 'permission_request' && !permissionQueue.value.some(item => item.id === payload.id)) {
      permissionQueue.value.push(payload)
    }
    if (type === 'question_request') {
      question.value = payload
      answerValues.value = {}
    }
    if (type === 'resumed') {
      restoringWorkspace = null
      if (pendingResume) {
        const next = pendingResume
        pendingResume = null
        if (next.requestId === resumeRequestId) void startResumeRequest(next.session, next.requestId)
        return
      }
      if (pendingClear) {
        pendingClear = false
        void window.agent?.clear()
        return
      }
      if (!sessionLoading.value && !busy.value) return
      messages.value = restoreConversation(payload.messages)
      sessionLoading.value = false
      busy.value = false
      autoScrollToBottom.value = true
      scrollToBottom(true)
    }
    if (type === 'settings_snapshot') settingsSnapshot.value = payload
    if (type === 'settings_saved') {
      settingsSaving.value = false
      settingsOpen.value = false
      settingsError.value = ''
    }
    if (type === 'settings_error') {
      settingsSaving.value = false
      settingsError.value = message
    }
    if (type === 'cleared') messages.value = []
    if (type === 'sessions') sessions.value = payload.sessions
    if (type === 'session_active' && payload.id) {
      activeSessionId.value = payload.id
      if (!sessions.value.some(session => session.id === payload.id)) {
        sessions.value = [{ id: payload.id, title: conversationTitle.value, date: new Date().toISOString() }, ...sessions.value]
      }
    }
    if (type === 'cancelled') {
      busy.value = false
      permissionQueue.value = []
      question.value = null
      if (messages.value.at(-1)?.role === 'assistant') finishAssistant(messages.value.at(-1), 'cancelled')
      scrollToBottom()
    }
    if (type === 'done' || type === 'exit') {
      if (type === 'exit') {
        restoringWorkspace = null
        pendingResume = null
        pendingClear = false
        if (sessionLoading.value) {
          sessionLoading.value = false
          activeSessionId.value = null
          loadingSessionTitle.value = ''
        }
      }
      busy.value = false
      permissionQueue.value = []
      question.value = null
      if (messages.value.at(-1)?.role === 'assistant' && messages.value.at(-1).status === 'running') {
        finishAssistant(messages.value.at(-1), type === 'exit' ? 'error' : 'done', Date.now(), payload.usage)
      }
      scrollToBottom()
      if (type === 'done') {
        void refreshHistory()
      }
    }
    if (type === 'exit' && payload.code !== 0) error.value = `智能体进程已退出 (${payload.code})`
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
  unsubscribe?.()
})

const send = async input => {
  if (busy.value || sessionLoading.value || !window.agent) return false
  const attachments = Array.from(input.attachments || [], path => String(path))
  error.value = ''
  loadingSessionTitle.value = ''
  if (!currentWorkspace.value) {
    const workspace = await pickWorkspace()
    if (!workspace) return false
  }
  messages.value.push({ role: 'user', content: input.text, attachments: input.attachments || [] }, createAssistant())
  activeSessionId.value = null
  busy.value = true
  autoScrollToBottom.value = true
  scrollToBottom(true)
  try {
    await window.agent.send({ text: input.text, attachments, workspace: currentWorkspace.value })
    homeDraft.value = ''
    return true
  } catch (cause) {
    error.value = cause.message
    busy.value = false
    messages.value.splice(-2)
    draft.value = input.text
    homeDraft.value = input.text
    chatAttachments.value = input.attachments || []
    return false
  }
}

const switchWorkspace = async (workspace, { silent = false } = {}) => {
  if (busy.value || !workspace || workspace === currentWorkspace.value) return
  const requestId = ++workspaceRequestId
  resumeRequestId += 1
  pendingResume = null
  pendingClear = false
  restoringWorkspace = null
  sessionLoading.value = false
  loadingSessionTitle.value = ''
  error.value = ''
  sessions.value = []
  currentWorkspace.value = workspace
  rememberWorkspace(workspace)
  activeSessionId.value = null
  messages.value = []
  chatAttachments.value = []
  void window.agent?.start({ workspace }).catch(cause => {
    if (requestId !== workspaceRequestId) return
    if (!silent) error.value = cause.message
  })
}

const clearWorkspace = () => {
  if (busy.value || !currentWorkspace.value) return
  currentWorkspace.value = ''
  activeSessionId.value = null
  messages.value = []
  sessions.value = []
  chatAttachments.value = []
  try {
    window.localStorage?.removeItem(LAST_WORKSPACE_STORAGE_KEY)
  } catch {}
}

const pickWorkspace = async () => {
  const [workspace] = await window.fileDialog?.pickFolder() || []
  if (!workspace) return null
  await switchWorkspace(workspace)
  return currentWorkspace.value === workspace ? workspace : null
}

const sendDraft = async () => {
  if (!draft.value.trim()) return
  const text = draft.value.trim()
  const attachments = chatAttachments.value
  if (await send({ text, attachments })) {
    draft.value = ''
    chatAttachments.value = []
  }
}

const pickChatFiles = async () => {
  const paths = await window.fileDialog?.pickFiles() || []
  chatAttachments.value = [...new Set([...chatAttachments.value, ...paths])]
}

const cancel = () => window.agent?.cancel()

const pushNav = entry => {
  const current = navHistory.value[navIndex.value]
  if (entry.type === 'home' && current?.type === 'home') return
  if (entry.type === 'session' && current?.type === 'session' && current.id === entry.id && current.workspace === entry.workspace) return
  navHistory.value = [...navHistory.value.slice(0, navIndex.value + 1), entry]
  navIndex.value = navHistory.value.length - 1
}

const applyNavEntry = async entry => {
  if (!entry) return
  if (entry.type === 'home') {
    await newChat(false)
    return
  }
  if (entry.type === 'session') {
    await resumeSession({ id: entry.id, workspace: entry.workspace, title: entry.title }, false)
  }
}

const goBack = async () => {
  if (busy.value || navIndex.value <= 0) return
  navIndex.value -= 1
  await applyNavEntry(navHistory.value[navIndex.value])
}

const goForward = async () => {
  if (busy.value || navIndex.value >= navHistory.value.length - 1) return
  navIndex.value += 1
  await applyNavEntry(navHistory.value[navIndex.value])
}

const handleMenuAction = action => {
  if (action === 'new-task' || action === 'go-home') void newChat()
  else if (action === 'select-workspace') void pickWorkspace()
  else if (action === 'open-settings') void openSettings()
  else if (action === 'close-window') void window.windowControls?.close()
  else if (action === 'toggle-sidebar') sidebarOpen.value = !sidebarOpen.value
  else if (action === 'cancel-run') cancel()
  else if (action === 'shortcuts') infoModal.value = 'shortcuts'
  else if (action === 'about') infoModal.value = 'about'
}

const startResumeRequest = async (session, requestId) => {
  if (!window.agent?.resume) {
    if (requestId === resumeRequestId) sessionLoading.value = false
    return
  }
  restoringWorkspace = session.workspace
  try {
    await window.agent.resume({ workspace: session.workspace, sessionId: session.id })
  } catch (cause) {
    if (restoringWorkspace === session.workspace) restoringWorkspace = null
    if (requestId !== resumeRequestId) return
    sessionLoading.value = false
    activeSessionId.value = null
    loadingSessionTitle.value = ''
    error.value = cause.message
  }
}

const resumeSession = async (session, recordNav = true) => {
  if (busy.value || !session?.id || !session?.workspace) return
  if (
    activeSessionId.value === session.id
    && currentWorkspace.value === session.workspace
    && (sessionLoading.value || messages.value.length > 0)
  ) return
  resumeRequestId += 1
  const requestId = resumeRequestId
  const sameWorkspace = session.workspace === currentWorkspace.value
  error.value = ''
  permissionQueue.value = []
  question.value = null
  messages.value = []
  chatAttachments.value = []
  activeSessionId.value = session.id
  loadingSessionTitle.value = session.title || ''
  currentWorkspace.value = session.workspace
  if (!sameWorkspace) sessions.value = []
  sessionLoading.value = true
  if (recordNav) pushNav({ type: 'session', id: session.id, workspace: session.workspace, title: session.title || '' })
  if (restoringWorkspace === session.workspace) {
    pendingResume = { session, requestId }
    pendingClear = false
    return
  }
  pendingResume = null
  pendingClear = false
  await startResumeRequest(session, requestId)
}

const decide = async allowed => {
  const current = permission.value
  if (!current || decidingPermission) return
  decidingPermission = true
  try {
    await window.agent.permission({ id: current.id, allowed })
    permissionQueue.value = permissionQueue.value.filter(item => item.id !== current.id)
  } catch (cause) {
    error.value = cause.message
  } finally {
    decidingPermission = false
  }
}

const chooseAnswer = (item, label) => {
  if (!item.multiSelect) {
    answerValues.value[item.question] = label
    return
  }
  const current = new Set((answerValues.value[item.question] || '').split(', ').filter(Boolean))
  if (current.has(label)) current.delete(label)
  else current.add(label)
  answerValues.value[item.question] = [...current].join(', ')
}

const answerQuestions = submit => {
  window.agent?.answer({ id: question.value.id, answers: submit ? { ...answerValues.value } : null })
  question.value = null
}

const newChat = async (recordNav = true) => {
  if (busy.value) return
  resumeRequestId += 1
  pendingResume = null
  const wasRestoring = Boolean(restoringWorkspace)
  sessionLoading.value = false
  loadingSessionTitle.value = ''
  messages.value = []
  activeSessionId.value = null
  error.value = ''
  busy.value = false
  if (recordNav) pushNav({ type: 'home' })
  if (wasRestoring) {
    pendingClear = true
    return
  }
  await window.agent?.clear()
}

const openSettings = async () => {
  if (busy.value || !window.agent) return
  if (!currentWorkspace.value && !await pickWorkspace()) return
  settingsError.value = ''
  settingsOpen.value = true
  try {
    await window.agent.readSettings({ workspace: currentWorkspace.value })
  } catch (cause) {
    settingsError.value = cause.message
  }
}

const saveConnection = async value => {
  if (settingsSaving.value || !currentWorkspace.value) return
  settingsSaving.value = true
  settingsError.value = ''
  try {
    await window.agent.saveSettings({ workspace: currentWorkspace.value, ...value })
  } catch (cause) {
    settingsSaving.value = false
    settingsError.value = cause.message
  }
}
</script>
