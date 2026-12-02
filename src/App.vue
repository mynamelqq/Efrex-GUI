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
          <template v-if="!messages.length">
            <HeroSection
              v-model="homeDraft"
              :model="model"
              :workspace="currentWorkspace"
              :busy="busy"
              @send="send"
              @workspace-change="switchWorkspace"
              @select-workspace="pickWorkspace"
              @open-settings="openSettings"
            />
            <div v-if="error" class="chat-error home-error">{{ error }}</div>
          </template>

          <section v-else class="chat-view">
            <div class="chat-header">
              <div class="chat-column chat-header-inner">
                <Icon name="folder" />
                <h2>{{ conversationTitle }}</h2>
              </div>
            </div>

            <div ref="chatMessagesRef" class="chat-messages" @scroll="handleMessagesScroll">
              <div class="chat-column chat-stream">
                <article v-for="(message, index) in messages" :key="index" class="chat-message" :class="message.role">
                  <template v-if="message.role === 'assistant'">
                    <AgentRun
                      v-if="message.status === 'running' || message.steps?.length || message.currentStep?.tools?.length || message.currentStep?.reasoning"
                      :message="message"
                      :now="now"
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
                        class="message-copy"
                        :aria-label="copiedMessage === message ? '已复制' : '复制结果'"
                        @click="copyMessage(message)"
                      >
                        {{ copiedMessage === message ? '已复制' : '复制' }}
                      </button>
                      <div v-if="message.usage || message.runEndedAt" class="message-usage" tabindex="0">
                        <span>详情</span>
                        <div class="message-usage-popover">
                          <div v-if="message.usage"><span>输入 Token</span><strong>{{ message.usage.inputTokens }}</strong></div>
                          <div v-if="message.usage"><span>输出 Token</span><strong>{{ message.usage.outputTokens }}</strong></div>
                          <div v-if="message.usage?.cachedTokens"><span>缓存 Token</span><strong>{{ message.usage.cachedTokens }}</strong></div>
                          <div><span>耗时</span><strong>{{ formatDuration(message.runEndedAt - message.runStartedAt) }}</strong></div>
                        </div>
                      </div>
                    </div>
                  </template>
                  <div v-else class="chat-text">{{ message.content }}</div>
                </article>
              </div>
            </div>

            <div class="chat-footer">
              <div class="chat-column">
                <div v-if="error" class="chat-error">{{ error }}</div>
                <ToolPermissionCard v-if="permission" :permission="permission" @decide="decide" />
                <div v-if="question" class="permission-card question-card">
                  <strong>需要确认</strong>
                  <div v-for="item in question.questions" :key="item.question" class="question-item">
                    <p>{{ item.question }}</p>
                    <div class="question-options">
                      <button
                        v-for="option in item.options"
                        :key="option.label"
                        type="button"
                        class="secondary-button"
                        :class="{ selected: answerValues[item.question]?.split(', ').includes(option.label) }"
                        :title="option.description"
                        @click="chooseAnswer(item, option.label)"
                      >
                        {{ option.label }}
                      </button>
                    </div>
                    <input v-model="answerValues[item.question]" placeholder="输入补充说明" />
                  </div>
                  <div class="permission-actions">
                    <button type="button" class="secondary-button" @click="answerQuestions(false)">取消</button>
                    <button
                      type="button"
                      class="secondary-button"
                      :disabled="question.questions.some(item => !answerValues[item.question]?.trim())"
                      @click="answerQuestions(true)"
                    >
                      提交
                    </button>
                  </div>
                </div>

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
                        :disabled="busy"
                        aria-label="添加文件"
                        title="添加文件"
                        @click="pickChatFiles"
                      >
                        <Icon name="plus" />
                      </button>
                      <button
                        class="workspace-button"
                        type="button"
                        :disabled="busy"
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
                        :disabled="busy"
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
                        :disabled="!draft.trim()"
                        @click="sendDraft"
                      >
                        <Icon name="arrow-up" />
                      </button>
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
const error = ref('')
const model = ref('')
const currentWorkspace = ref('')
const sessions = ref([])
const historySessions = ref([])
const activeSessionId = ref(null)
const draft = ref('')
const homeDraft = ref('')
const chatAttachments = ref([])
const permission = ref(null)
const question = ref(null)
const answerValues = ref({})
const settingsOpen = ref(false)
const settingsSnapshot = ref(null)
const settingsSaving = ref(false)
const settingsError = ref('')
const now = ref(Date.now())
const chatMessagesRef = ref(null)
const autoScrollToBottom = ref(true)
const copiedMessage = ref(null)

const conversationTitle = computed(
  () => messages.value.find(item => item.role === 'user')?.content?.split('\n')[0]?.slice(0, 80) || '任务'
)

const ensureAssistant = () => {
  if (messages.value.at(-1)?.role !== 'assistant') messages.value.push(createAssistant())
  return messages.value.at(-1)
}

let unsubscribe
let clock

const refreshHistory = async () => {
  try {
    historySessions.value = await window.agent?.history() || []
  } catch (cause) {
    error.value = cause.message
  }
}

const formatDuration = milliseconds => {
  const seconds = Math.max(0, Math.floor((milliseconds || 0) / 1000))
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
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
  clock = setInterval(() => { now.value = Date.now() }, 1000)
  void refreshHistory()
  unsubscribe = window.agent?.onEvent(payload => {
    const { type, message, model: nextModel } = payload
    if (type === 'ready' || type === 'settings') {
      model.value = nextModel || ''
      if (type === 'ready' && payload.workspace) currentWorkspace.value = payload.workspace
      if (payload.errors?.length) error.value = `配置文件存在 ${payload.errors.length} 个错误，请先修复。`
      else if (error.value.startsWith('配置文件存在')) error.value = ''
    }
    if (type === 'event' || ['reasoning', 'text', 'step_start', 'tool_call', 'tool_result', 'attachment_loading', 'attachment_loaded'].includes(type)) {
      applyAgentEvent(ensureAssistant(), payload)
      scrollToBottom()
    }
    if (type === 'error') {
      error.value = message
      busy.value = false
      permission.value = null
      question.value = null
      if (messages.value.at(-1)?.role === 'assistant') finishAssistant(messages.value.at(-1), 'error')
      scrollToBottom()
    }
    if (type === 'permission_request') permission.value = payload
    if (type === 'question_request') {
      question.value = payload
      answerValues.value = {}
    }
    if (type === 'resumed') {
      messages.value = restoreConversation(payload.messages)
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
    if (type === 'cancelled') {
      busy.value = false
      permission.value = null
      question.value = null
      if (messages.value.at(-1)?.role === 'assistant') finishAssistant(messages.value.at(-1), 'cancelled')
      scrollToBottom()
    }
    if (type === 'done' || type === 'exit') {
      busy.value = false
      permission.value = null
      question.value = null
      if (messages.value.at(-1)?.role === 'assistant' && messages.value.at(-1).status === 'running') {
        finishAssistant(messages.value.at(-1), type === 'exit' ? 'error' : 'done', Date.now(), payload.usage)
      }
      scrollToBottom()
      if (type === 'done') {
        activeSessionId.value = sessions.value[0]?.id || activeSessionId.value
        void refreshHistory()
      }
    }
    if (type === 'exit' && payload.code !== 0) error.value = `智能体进程已退出 (${payload.code})`
  })
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleGlobalKeydown)
  unsubscribe?.()
  clearInterval(clock)
})

const send = async input => {
  if (busy.value || !window.agent) return false
  error.value = ''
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
    await window.agent.send({ text: input.text, attachments: input.attachments || [], workspace: currentWorkspace.value })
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

const switchWorkspace = async workspace => {
  if (busy.value || !workspace || workspace === currentWorkspace.value) return
  busy.value = true
  error.value = ''
  sessions.value = []
  try {
    await window.agent?.start({ workspace })
    currentWorkspace.value = workspace
    activeSessionId.value = null
    messages.value = []
    chatAttachments.value = []
  } catch (cause) {
    error.value = cause.message
  } finally {
    busy.value = false
  }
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
    await resumeSession({ id: entry.id, workspace: entry.workspace }, false)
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

const resumeSession = async (session, recordNav = true) => {
  if (busy.value) return
  busy.value = true
  error.value = ''
  sessions.value = []
  try {
    await window.agent?.resume({ workspace: session.workspace, sessionId: session.id })
    currentWorkspace.value = session.workspace
    activeSessionId.value = session.id
    chatAttachments.value = []
    if (recordNav) pushNav({ type: 'session', id: session.id, workspace: session.workspace })
  } catch (cause) {
    error.value = cause.message
    busy.value = false
  }
}

const decide = allowed => {
  window.agent?.permission({ id: permission.value.id, allowed })
  permission.value = null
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
  window.agent?.answer({ id: question.value.id, answers: submit ? answerValues.value : null })
  question.value = null
}

const newChat = async (recordNav = true) => {
  if (busy.value) return
  await window.agent?.clear()
  messages.value = []
  activeSessionId.value = null
  error.value = ''
  busy.value = false
  if (recordNav) pushNav({ type: 'home' })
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
