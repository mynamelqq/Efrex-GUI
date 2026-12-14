<template>
  <div class="shell" :data-session-ready="store.initialized.value">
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
        :active-new-session="activeNewSession"
        :active-title="conversationTitle"
        :workspace="currentWorkspace"
        :open="sidebarOpen"
        @resume="resumeSession"
        @new-chat="newChat"
        @select-workspace="pickWorkspace"
        @open-settings="openSettings"
        @new-project-task="switchWorkspace"
        @open-project-settings="openProjectSettings"
      />
      <main class="main">
        <div class="content">
          <ChatWorkspace
            ref="chatWorkspaceRef"
            :panels="panels"
            :state="currentPanel"
          >
            <div v-if="showChat || !currentPanel.open" class="chat-header" :class="{ 'hero-header': !showChat }">
              <div v-if="showChat" class="chat-header-title">
                <Icon name="folder" />
                <h2>{{ conversationTitle }}</h2>
              </div>
              <div class="chat-header-actions">
                <button
                  v-if="showChat"
                  type="button"
                  class="chat-header-btn"
                  data-tooltip="新任务"
                  aria-label="新任务"
                  @click="newChat"
                >
                  <Icon name="more" />
                </button>
                <button
                  v-if="showChat"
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
                  v-if="showChat"
                  type="button"
                  class="chat-header-btn"
                  data-tooltip="模型连接"
                  aria-label="模型连接"
                  :disabled="sessionLoading"
                  @click="openSettings"
                >
                  <Icon name="sliders" />
                </button>
                <button
                  v-if="!currentPanel.open"
                  type="button"
                  class="chat-header-btn"
                  data-tooltip="展开侧栏"
                  aria-label="展开侧栏"
                  aria-expanded="false"
                  aria-controls="chat-side-panel"
                  @click="currentPanel.open = true"
                >
                  <Icon name="panel-right" />
                </button>
              </div>
            </div>

            <HeroSection
              v-if="!showChat"
              :key="selectedKey"
              :session-target="current"
              v-model:attachments="chatAttachments"
              v-model="homeDraft"
              :model="model"
              :workspace="currentWorkspace"
              :projects="knownProjects"
              :busy="busy"
              :error="error"
              @send="send"
              @workspace-change="switchWorkspace"
              @select-workspace="pickWorkspace"
              @clear-workspace="clearWorkspace"
              @open-settings="openSettings"
              @preview-images="openLightbox"
            />
            <div v-else ref="chatMessagesRef" class="chat-messages" @scroll="handleMessagesScroll">
              <div v-if="sessionLoading" class="chat-column chat-loading" role="status" aria-label="正在加载对话">
                <div class="skeleton-group">
                  <span class="skeleton-line" aria-hidden="true"></span>
                  <span class="skeleton-line is-medium" aria-hidden="true"></span>
                  <span class="skeleton-line is-short" aria-hidden="true"></span>
                </div>
              </div>
              <div v-else ref="chatStreamRef" class="chat-column chat-stream">
                <article v-for="(message, index) in messages" :key="index" class="chat-message" :class="message.role">
                  <template v-if="message.role === 'assistant'">
                    <AgentRun
                      :key="`${activeSessionId}:${message.runStartedAt}`"
                      v-if="message.status === 'running' || message.steps?.some(step => step.content || step.tools?.length) || message.currentStep?.tools?.length || message.currentStep?.content || (index === lastAssistantIndex && tasks.length)"
                      :message="message"
                      :tasks="index === lastAssistantIndex ? tasks : []"
                    />
                    <div v-if="message.attachmentLoading" class="attachment-loading">
                      正在读取附件<span class="loading-dots">···</span>
                    </div>
                    <MarkdownMessage v-if="message.content" :text="message.content" />
                    <ChangedFilesSummary
                      v-if="message.status !== 'running'"
                      :message="message"
                      @view-changes="openChangesPanel"
                    />
                    <div v-if="message.status === 'error' && !message.content" class="assistant-status">
                      本轮执行失败，已保留记录。
                    </div>
                    <div v-if="message.status === 'cancelled' && !message.content" class="assistant-status">
                      已停止
                    </div>
                    <MessageActions
                      v-if="message.status !== 'running' && message.content"
                      :key="`${selectedKey}-${index}`"
                      :copied="copiedMessage === message"
                      :can-branch="!!message.sourceUuid && current.status === 'idle'"
                      :branching="branchingMessage === message"
                      @copy="copyMessage(message)"
                      @branch="branchFromMessage(message)"
                    />
                  </template>
                  <template v-else>
                    <div v-if="message.images?.length" class="chat-user-images">
                      <button
                        v-for="(image, imageIndex) in message.images"
                        :key="`${index}-img-${imageIndex}`"
                        type="button"
                        class="chat-user-image"
                        :title="image.name || '查看图片'"
                        :aria-label="`查看图片 ${image.name || ''}`"
                        @click="openLightbox({ images: message.images, index: imageIndex })"
                      >
                        <img :src="image.dataUrl" :alt="image.name || '已发送图片'" />
                      </button>
                    </div>
                    <div v-if="message.content" class="chat-text">{{ message.content }}</div>
                  </template>
                  <div
                    v-if="current.branchOrigin && current.branchOrigin.messageUuid === message.sourceUuid"
                    class="branch-origin"
                    role="note"
                  >
                    <span class="branch-origin-pill">
                      <Icon name="flow" />
                      <span class="branch-origin-label">分支自</span>
                      <button
                        v-if="branchOriginTarget"
                        type="button"
                        class="branch-origin-title is-link"
                        :title="`切换到原会话：${branchOriginTarget.title || current.branchOrigin.title}`"
                        @click="openBranchOrigin"
                      >
                        {{ branchOriginTarget.title || current.branchOrigin.title }}
                      </button>
                      <span
                        v-else
                        class="branch-origin-title is-missing"
                        :title="`原会话「${current.branchOrigin.title}」已不存在`"
                      >
                        {{ current.branchOrigin.title }}
                      </span>
                    </span>
                  </div>
                </article>
              </div>
            </div>

            <div v-if="showChat" ref="chatFooterRef" class="chat-footer">
              <button
                v-if="canScrollDown && !autoScrollToBottom && messages.length && !sessionLoading"
                type="button"
                class="scroll-bottom-btn"
                aria-label="回到底部"
                @click="scrollToBottom(true)"
              >
                <Icon name="arrow-down" />
              </button>
              <div class="chat-column">
                <div v-if="error" class="chat-error">{{ error }}</div>
                <div v-if="current.status === 'queued' || current.status === 'starting'" class="session-status" role="status">{{ current.status === 'queued' ? '等待运行' : '正在启动' }}</div>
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
                  <QueuedMessages
                    :items="current.queuedMessages"
                    @send-now="store.sendQueuedNow(current, $event)"
                    @remove="store.removeQueuedMessage(current, $event)"
                    @edit="editQueuedMessage"
                  />
                  <ChatComposer
                    ref="chatComposerRef"
                    :key="selectedKey"
                    :session-target="current"
                    v-model="draft"
                    v-model:attachments="chatAttachments"
                    :model="model"
                    :permission-mode="permissionMode"
                    :busy="busy"
                    :session-loading="sessionLoading"
                    @send="sendFromChat"
                    @cancel="cancel"
                    @change-permission-mode="setPermissionMode"
                    @open-settings="openSettings"
                    @preview-images="openLightbox"
                  />
                </div>
              </div>
            </div>
          </ChatWorkspace>
        </div>
      </main>
    </div>

    <WorkspaceTrustDialog
      v-if="trustRequest"
      :workspace="trustRequest.workspace"
      :saving="trustSaving"
      :error="trustError"
      @decide="decideTrust"
    />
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
          <div><span>切换权限模式</span><kbd>Shift+Tab</kbd></div>
          <div><span>关闭弹窗或菜单</span><kbd>Esc</kbd></div>
        </div>
        <div v-else class="info-about">
          <p>Efrex 智能体运行工作区</p>
        </div>
      </section>
    </div>
    <ImageLightbox
      :images="lightboxImages"
      v-model:index="lightboxIndex"
      @close="closeLightbox"
    />
  </div>
</template>

<script setup>
import Sidebar from './components/Sidebar.vue'
import WindowBar from './components/WindowBar.vue'
import HeroSection from './components/HeroSection.vue'
import SettingsPanel from './components/SettingsPanel.vue'
import WorkspaceTrustDialog from './components/WorkspaceTrustDialog.vue'
import { useWorkspaceTrust } from './composables/useWorkspaceTrust.js'
import ToolPermissionCard from './components/ToolPermissionCard.vue'
import MarkdownMessage from './components/MarkdownMessage.vue'
import ChangedFilesSummary from './components/ChangedFilesSummary.vue'
import AgentRun from './components/AgentRun.vue'
import ChatComposer from './components/ChatComposer.vue'
import ChatWorkspace from './components/ChatWorkspace.vue'
import MessageActions from './components/MessageActions.vue'
import QueuedMessages from './components/QueuedMessages.vue'
import ImageLightbox from './components/ImageLightbox.vue'
import Icon from './components/Icon.vue'
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { createSessionState, isUnstartedSession } from './session-state.js'
import { useChatWorkspaces } from './composables/useChatWorkspaces.js'
import { useSessionStore } from './composables/useSessionStore.js'
import { uniqueWorkspaces, workspaceKey } from './utils/workspace.js'

const sidebarOpen = ref(true)
const chatWorkspaceRef = ref(null)
const infoModal = ref(null)
const navHistory = ref([{ type: 'home' }])
const navIndex = ref(0)
const store = useSessionStore(window.agent)
const { request: trustRequest, saving: trustSaving, error: trustError, decide: decideTrust, ensureTrusted } = useWorkspaceTrust(window.agent)
const { busy, sessionLoading, selectedKey, current } = store
const { panels, currentPanel } = useChatWorkspaces(store)
const messages = store.slot('messages')
const showChat = computed(() => !!messages.value.length || sessionLoading.value)
const tasks = store.slot('tasks')
const loadingSessionTitle = store.slot('title')
const error = store.slot('error')
const model = store.slot('model')
const PERMISSION_MODE_CYCLE = ['default', 'plan', 'acceptEdits', 'bypassPermissions']
const permissionMode = store.slot('permissionMode')
const WORKSPACES_STORAGE_KEY = 'efrex:remembered-workspaces'
const LAST_WORKSPACE_STORAGE_KEY = 'efrex:last-workspace'

const readStoredWorkspaces = () => {//缓存的工作区 应用缓存
  try {
    const raw = window.localStorage?.getItem(WORKSPACES_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    const workspaces = Array.isArray(parsed) ? uniqueWorkspaces(parsed) : []
    window.localStorage?.setItem(WORKSPACES_STORAGE_KEY, JSON.stringify(workspaces))
    return workspaces
  } catch {
    return []
  }
}

const readLastWorkspace = () => {//上一个工作区
  try {
    return window.localStorage?.getItem(LAST_WORKSPACE_STORAGE_KEY) || ''
  } catch {
    return ''
  }
}

const currentWorkspace = store.slot('workspace')
const rememberedWorkspaces = ref(readStoredWorkspaces())
const sessions = store.sessions
const historySessions = ref([])

const rememberWorkspace = workspace => {
  if (!workspace) return
  const next = uniqueWorkspaces([workspace, ...rememberedWorkspaces.value]).slice(0, 20)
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
    const key = workspaceKey(workspace)
    if (!workspace || seen.has(key)) return
    seen.add(key)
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
const activeSessionId = computed(() => current.value.id)
const activeNewSession = computed(() => isUnstartedSession(current.value))
const draft = store.slot('draft')
const homeDraft = draft
const chatAttachments = store.slot('attachments')
const permissionQueue = store.slot('permissionQueue')
const permission = computed(() => permissionQueue.value[0] || null)
const decidingPermissions = new Set()
const question = store.slot('question')
const answerValues = store.slot('answerValues')
const settingsOpen = ref(false)
const settingsSnapshot = ref(null)
const settingsSaving = ref(false)
const settingsError = ref('')
const chatMessagesRef = ref(null)
const chatStreamRef = ref(null)
const canScrollDown = ref(false)
const chatComposerRef = ref(null)
const chatFooterRef = ref(null)
const autoScrollToBottom = ref(true)
const copiedMessage = ref(null)
const branchingMessage = ref(null)
const copiedConversation = ref(false)
const lightboxImages = ref([])
const lightboxIndex = ref(0)

const openChangesPanel = payload => {
  chatWorkspaceRef.value?.openChanges(payload)
}

const openLightbox = payload => {
  const images = Array.isArray(payload?.images) ? payload.images.filter(item => item?.dataUrl) : []
  if (!images.length) return
  lightboxImages.value = images
  lightboxIndex.value = Number.isInteger(payload?.index) ? payload.index : 0
}

const closeLightbox = () => {
  lightboxImages.value = []
  lightboxIndex.value = 0
}

const conversationTitle = computed(() => {
  if (loadingSessionTitle.value) return loadingSessionTitle.value
  const firstUser = messages.value.find(item => item.role === 'user')
  const titleText = firstUser?.content?.split('\n')[0]?.slice(0, 80)
  if (titleText) return titleText
  if (firstUser?.images?.length) return '图片分析'
  return loadingSessionTitle.value || '任务'
})

const lastAssistantIndex = computed(() => {
  for (let i = messages.value.length - 1; i >= 0; i -= 1) {
    if (messages.value[i]?.role === 'assistant') return i
  }
  return -1
})

let unsubscribe
let unsubscribeFocus
let unsubscribeFlush
let footerObserver

const refreshHistory = async () => {
  try {
    historySessions.value = await window.agent?.history() || []
    for (const metadata of historySessions.value) {
      if (metadata.sessionKey && !store.entries.has(metadata.sessionKey)) store.install(createSessionState({ ...metadata, persisted: true }))
    }
  } catch (cause) {
    error.value = cause.message
  }
}

const updateScrollButton = () => {
  const el = chatMessagesRef.value
  canScrollDown.value = !!el && el.scrollHeight - el.scrollTop - el.clientHeight > 80
}

watch([chatMessagesRef, chatStreamRef], ([viewport, stream], _, onCleanup) => {
  updateScrollButton()
  if (!viewport || !stream || typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(updateScrollButton)
  observer.observe(viewport)
  observer.observe(stream)
  onCleanup(() => observer.disconnect())
}, { flush: 'post' })

const handleMessagesScroll = () => {
  const element = chatMessagesRef.value
  if (!element || sessionLoading.value) return
  updateScrollButton()
  autoScrollToBottom.value = !canScrollDown.value
  current.value.scrollTop = element.scrollTop
  current.value.autoScroll = autoScrollToBottom.value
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

const branchOriginTarget = computed(() => {
  const originId = current.value.branchOrigin?.sessionId
  if (!originId) return null
  return historySessions.value.find(item => item.id === originId && item.sessionKey)
    || [...store.entries.values()].find(item => item.id === originId && item.sessionKey && item.persisted !== false)
    || null
})

const openBranchOrigin = async () => {
  const origin = current.value.branchOrigin
  if (!origin?.sessionId) return
  await refreshHistory()
  const target = historySessions.value.find(item => item.id === origin.sessionId && item.sessionKey)
  if (!target) {
    error.value = '原会话已不存在或已被删除'
    return
  }
  await resumeSession(target)
}

const branchFromMessage = async message => {
  if (!message.sourceUuid || branchingMessage.value) return
  const source = current.value
  branchingMessage.value = message
  try {
    const branch = await window.agent.branch({ sessionKey: source.sessionKey, assistantUuid: message.sourceUuid })
    store.install(branch)
    await store.select(branch)
    pushNav(branch)
    await refreshHistory()
  } catch (cause) { source.error = cause.message }
  finally { branchingMessage.value = null }
}

const setPermissionMode = mode => {
  if (!PERMISSION_MODE_CYCLE.includes(mode) || mode === permissionMode.value) return
  permissionMode.value = mode
  if (current.value.id) void window.agent?.setPermissionMode({ sessionKey: selectedKey.value, mode }).catch(cause => { error.value = cause.message })
}

const cyclePermissionMode = () => {
  const index = PERMISSION_MODE_CYCLE.indexOf(permissionMode.value)
  const nextMode = PERMISSION_MODE_CYCLE[(index + 1) % PERMISSION_MODE_CYCLE.length]
  setPermissionMode(nextMode)
}

const handleGlobalKeydown = event => {
  if (trustRequest.value) return
  if (
    event.shiftKey
    && event.key === 'Tab'
    && !settingsOpen.value
    && !infoModal.value
    && !lightboxImages.value.length
    && messages.value.length
    && !sessionLoading.value
  ) {
    event.preventDefault()
    cyclePermissionMode()
    return
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'n') {
    event.preventDefault()
    void newChat()
  } else if (event.key === 'Escape' && infoModal.value) {
    infoModal.value = null
  }
}

onMounted(async () => {
  window.addEventListener('keydown', handleGlobalKeydown)//绑定快捷键
  unsubscribe = window.agent?.onEvent(payload => {
    if (payload.sessionKey) {
      store.onEvent(payload)
      if (payload.sessionKey === selectedKey.value) scrollToBottom()
      if (payload.event.type === 'done') void refreshHistory()
      return
    }
    if (payload.workspace !== currentWorkspace.value) return
    if (payload.type === 'settings_snapshot') {
      settingsSnapshot.value = payload
      model.value = payload.model || ''
    }
    if (payload.type === 'settings') model.value = payload.model || ''
    if (payload.type === 'settings_saved') {
      settingsSaving.value = false
      settingsOpen.value = false
      settingsError.value = ''
    }
    if (payload.type === 'settings_error') {
      settingsSaving.value = false
      settingsError.value = payload.message
    }
  })
  const focusSession = async key => {
    if (key === 'home') {
      selectedKey.value = 'home'
      await window.agent.focusAck()
      return
    }
    const session = store.entries.get(key)
    if (session) await resumeSession(session)
    await window.agent.focusAck()
  }
  unsubscribeFocus = window.agent?.onFocus(key => { void focusSession(key) })
  unsubscribeFlush = window.agent?.onFlushDrafts(() => store.flushDrafts())
  await refreshHistory()
  try {
    const focus = await store.initialize()
    if (focus) await focusSession(focus)
    else if (selectedKey.value === 'home') {
      const lastWorkspace = readLastWorkspace()
      const existing = [...store.entries.values()].find(session => session.workspace.toLowerCase() === lastWorkspace.toLowerCase() && (session.draft || session.attachments.length))
      if (existing) await resumeSession(existing)
      else if (lastWorkspace && !currentWorkspace.value) await switchWorkspace(lastWorkspace, { silent: true })
    }
  } catch (cause) { error.value = cause.message }
})

watch(selectedKey, async () => {
  closeLightbox()
  autoScrollToBottom.value = current.value.autoScroll
  await nextTick()
  if (chatMessagesRef.value) chatMessagesRef.value.scrollTop = current.value.autoScroll ? chatMessagesRef.value.scrollHeight : current.value.scrollTop
})

watch(chatFooterRef, el => {
  footerObserver?.disconnect()
  footerObserver = null
  if (!el || typeof ResizeObserver === 'undefined') return
  footerObserver = new ResizeObserver(() => {
    if (autoScrollToBottom.value && chatMessagesRef.value) {
      chatMessagesRef.value.scrollTop = chatMessagesRef.value.scrollHeight
    }
  })
  footerObserver.observe(el)
})

onBeforeUnmount(() => {
  footerObserver?.disconnect()
  window.removeEventListener('keydown', handleGlobalKeydown)
  unsubscribe?.()
  unsubscribeFocus?.()
  unsubscribeFlush?.()
  void store.flushDrafts()
})

const send = async input => {
  let target = current.value
  if (sessionLoading.value || !window.agent) return false
  if (!input.text?.trim() && !input.attachments?.length && !input.images?.length) return false
  if (!target.workspace) {
    const [workspace] = await window.fileDialog.pickFolder()
    if (!workspace) return false
    if (!await ensureTrusted(workspace)) return false
    const previous = target
    target = await store.create(workspace)
    target.draft = previous.draft
    target.attachments = previous.attachments
    previous.draft = ''
    previous.attachments = []
    rememberWorkspace(target.workspace)
  }
  const result = await store.send(target, input)
  if (result && selectedKey.value === target.sessionKey) {
    autoScrollToBottom.value = true
    scrollToBottom(true)
  }
  return result
}

const switchWorkspace = async (workspace, { silent = false } = {}) => {
  if (!workspace) return
  try {
    if (!await ensureTrusted(workspace)) return false
    await store.create(workspace)
    rememberWorkspace(currentWorkspace.value)
    pushNav({ type: 'session', ...current.value })
    void window.agent.readSettings({ workspace: currentWorkspace.value })
    return true
  } catch (cause) { if (!silent) error.value = cause.message }
}

const clearWorkspace = () => {
  selectedKey.value = 'home'
  try { window.localStorage?.removeItem(LAST_WORKSPACE_STORAGE_KEY) } catch {}
}

const pickWorkspace = async () => {
  const [workspace] = await window.fileDialog?.pickFolder() || []
  if (!workspace) return null
  if (!await switchWorkspace(workspace)) return null
  return currentWorkspace.value
}

const sendFromChat = payload => send(payload)
const editQueuedMessage = async id => {
  const target = current.value
  if (!store.editQueuedMessage(target, id)) return
  await nextTick()
  if (current.value === target) chatComposerRef.value?.focus()
}
const cancel = () => {
  const target = current.value
  void window.agent.cancel({ sessionKey: target.sessionKey, runId: target.runId }).catch(cause => { target.error = cause.message })
}

const pushNav = entry => {
  const key = entry.sessionKey || 'home'
  if (navHistory.value[navIndex.value]?.sessionKey === key) return
  navHistory.value = [...navHistory.value.slice(0, navIndex.value + 1), { sessionKey: key }]
  navIndex.value = navHistory.value.length - 1
}

const applyNavEntry = async entry => {
  if (!entry?.sessionKey || entry.sessionKey === 'home') { selectedKey.value = 'home'; return }
  const session = store.entries.get(entry.sessionKey)
  if (session) await resumeSession(session, false)
}

const goBack = async () => {
  if (navIndex.value <= 0) return
  navIndex.value -= 1
  await applyNavEntry(navHistory.value[navIndex.value])
}
const goForward = async () => {
  if (navIndex.value >= navHistory.value.length - 1) return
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
  try {
    if (!await ensureTrusted(session.workspace)) return
    await store.select(session)
    rememberWorkspace(currentWorkspace.value)
    if (recordNav) pushNav(session)
  } catch (cause) { error.value = cause.message }
}

const decide = async allowed => {
  const target = current.value
  const request = target.permissionQueue[0]
  if (!request || decidingPermissions.has(target.sessionKey)) return
  decidingPermissions.add(target.sessionKey)
  try {
    await window.agent.permission({ sessionKey: target.sessionKey, runId: target.runId, id: request.id, allowed })
  } catch (cause) { target.error = cause.message }
  finally { decidingPermissions.delete(target.sessionKey) }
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
  const target = current.value
  void window.agent.answer({ sessionKey: target.sessionKey, runId: target.runId, id: target.question.id, answers: submit ? { ...target.answerValues } : null }).catch(cause => { target.error = cause.message })
}

const newChat = async (recordNav = true) => {
  if (currentWorkspace.value && !await ensureTrusted(currentWorkspace.value)) return
  if (currentWorkspace.value) await store.create(currentWorkspace.value)
  else selectedKey.value = 'home'
  if (recordNav) pushNav(current.value)
  if (currentWorkspace.value) void window.agent.readSettings({ workspace: currentWorkspace.value }).catch(cause => { error.value = cause.message })
}

const openProjectSettings = async workspace => {
  if (!workspace) return
  if (currentWorkspace.value !== workspace) {
    if (!await switchWorkspace(workspace)) return
  }
  await openSettings()
}

const openSettings = async () => {
  if (!window.agent) return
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
