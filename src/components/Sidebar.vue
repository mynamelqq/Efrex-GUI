<template>
  <aside class="sidebar" :class="{ 'is-collapsed': !open }">
    <div class="sidebar-rail">
      <button
        type="button"
        class="rail-button rail-home"
        aria-label="工作区首页"
        title="工作区首页"

        @click="$emit('new-chat')"
      >
        <Icon name="home" />
        <span v-if="busy" class="rail-status-dot"></span>
      </button>
      <button
        type="button"
        class="rail-button"
        aria-label="打开项目目录"
        title="打开项目目录"

        @click="$emit('select-workspace')"
      >
        <Icon name="folder" />
      </button>
      <div class="rail-spacer"></div>
      <button
        type="button"
        class="rail-button"
        aria-label="模型连接"
        title="模型连接"

        @click="$emit('open-settings')"
      >
        <Icon name="settings" />
      </button>
      <div class="rail-avatar" title="Efrex">E</div>
    </div>

    <div v-if="open" class="sidebar-body">
      <div class="sidebar-heading">
        <div class="sidebar-brand">
          <span class="sidebar-title">Efrex</span>
          <span class="sidebar-title-mark"><Icon name="chevron-down" /></span>
        </div>
        <div class="sidebar-heading-actions">
          <button
            type="button"
            class="sidebar-icon-btn"
            :class="{ 'is-active': searchOpen }"
            aria-label="搜索任务"
            title="搜索任务"
            @click="toggleSearch"
          >
            <Icon name="search" />
          </button>
        </div>
      </div>

      <div v-if="searchOpen" class="sidebar-search">
        <input
          ref="searchInputRef"
          v-model.trim="searchQuery"
          type="text"
          placeholder="筛选项目或任务…"
          aria-label="筛选项目或任务"
          @keydown.escape="toggleSearch"
        />
      </div>

      <button type="button" class="new-task"  @click="$emit('new-chat')">
        <Icon name="new-task" />
        <span>新任务</span>
      </button>

      <div class="sidebar-section" @scroll="handleSidebarScroll">
        <div class="sidebar-section-heading">
          <span class="sidebar-label">项目</span>
        </div>

        <div v-for="project in filteredProjects" :key="project.workspace" class="sidebar-project">
          <div class="project-row">
            <button
              type="button"
              class="project-link"
              :class="{ 'is-menu-open': contextMenu?.project?.workspace === project.workspace, 'is-active': activeNewSession && workspaceKey(workspace) === workspaceKey(project.workspace) }"
              :aria-expanded="!collapsed.has(project.workspace)"
              @click="toggleProject(project.workspace)"
              @mouseenter="scheduleHoverCard($event, project)"
              @mouseleave="cancelHoverCard"
              @mousedown="cancelHoverCard"
              @contextmenu.prevent="openProjectMenu($event, project)"
            >
              <Icon :name="collapsed.has(project.workspace) ? 'project-folder' : 'project-folder-open'" />
              <span class="project-link-name">{{ project.name }}</span>
              <Icon v-if="pinned.has(project.workspace)" name="pin" class="project-pin-icon" />
            </button>
            <button
              type="button"
              class="project-new-chat"
              :aria-label="`在 ${project.name} 中打开新对话`"
              title="新对话"
              @click="cancelHoverCard(); $emit('new-project-task', project.workspace)"
            >
              <Icon name="new-task" />
            </button>
          </div>
          <div
            class="accordion-panel"
            :class="{ 'is-open': !collapsed.has(project.workspace) }"
            :aria-hidden="collapsed.has(project.workspace)"
          >
            <div class="accordion-inner">
              <div class="sidebar-sessions">
                <button
                  v-for="session in visibleSessions(project)"
                  :key="session.id"
                  type="button"
                  class="recent-link"
                  :class="{ 'is-active': activeSessionId === session.id && workspace === project.workspace }"
                  @click="$emit('resume', session)"
                  @mouseenter="scheduleSessionHoverCard($event, project, session)"
                  @mouseleave="cancelHoverCard"
                  @mousedown="cancelHoverCard"
                  @contextmenu="cancelHoverCard"
                >
                  <span class="session-link-title">{{ sessionDisplayTitle(project, session) }}</span>
                  <span
                    v-if="['queued', 'starting', 'running', 'waiting'].includes(session.status) || session.unread"
                    class="session-indicator"
                    :class="{ 'is-running': ['starting', 'running'].includes(session.status), 'is-waiting': session.status === 'waiting' }"
                    role="img"
                    :aria-label="sessionStatusLabel(session)"
                    :title="sessionStatusLabel(session)"
                  >
                    <Icon v-if="['starting', 'running'].includes(session.status)" name="loader" />
                    <Icon v-else-if="session.status === 'queued'" name="clock" />
                    <Icon v-else-if="session.status === 'waiting'" name="info" />
                    <span v-else class="session-unread-dot"></span>
                  </span>
                </button>
                <button
                  v-if="listedSessions(project).length > 5 && !searchQuery"
                  type="button"
                  class="sidebar-show-more"
                  :aria-expanded="expanded.has(project.workspace)"
                  @click="toggleExpanded(project.workspace)"
                >
                  {{ expanded.has(project.workspace) ? '收起' : '展开显示' }}
                </button>
                <div v-if="!listedSessions(project).length && !(activeNewSession && workspaceKey(workspace) === workspaceKey(project.workspace))" class="sidebar-empty">暂无任务记录</div>
              </div>
            </div>
          </div>
        </div>

        <div v-if="!filteredProjects.length" class="sidebar-empty">
          {{ searchQuery ? '未找到匹配项' : '选择项目目录开始运行' }}
        </div>
      </div>
    </div>

    <ProjectHoverCard
      :item="hoveredItem"
      :anchor-rect="hoverAnchorRect"
    />
    <ProjectContextMenu
      :project="contextMenu?.project || null"
      :x="contextMenu?.x || 0"
      :y="contextMenu?.y || 0"
      :collapsed="contextMenu ? collapsed.has(contextMenu.project.workspace) : false"
      :pinned="contextMenu ? pinned.has(contextMenu.project.workspace) : false"
      @close="closeProjectMenu"
      @action="handleProjectMenuAction"
    />
  </aside>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import Icon from './Icon.vue'
import ProjectHoverCard from './ProjectHoverCard.vue'
import ProjectContextMenu from './ProjectContextMenu.vue'
import { buildSessionProjects } from '../session-order.js'
import { isUnstartedSession } from '../session-state.js'
import { workspaceKey } from '../utils/workspace.js'

const PINNED_STORAGE_KEY = 'efrex:pinned-workspaces'
const HOVER_DELAY_MS = 450

const props = defineProps({
  sessions: { type: Array, default: () => [] },
  historySessions: { type: Array, default: () => [] },
  activeSessionId: { type: String, default: null },
  activeNewSession: Boolean,
  activeTitle: { type: String, default: '' },
  busy: Boolean,
  workspace: { type: String, default: '' },
  open: { type: Boolean, default: true }
})

const emit = defineEmits([
  'resume',
  'new-chat',
  'select-workspace',
  'open-settings',
  'new-project-task',
  'open-project-settings'
])

const readPinnedWorkspaces = () => {
  try {
    const raw = window.localStorage?.getItem(PINNED_STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string' && item.trim()) : [])
  } catch {
    return new Set()
  }
}

const sessionStatusLabel = session => ({
  starting: '正在启动', running: '运行中', queued: '排队中', waiting: '待处理'
}[session.status] || '有新进展')

const collapsed = ref(new Set())
const expanded = ref(new Set())
const pinned = ref(readPinnedWorkspaces())
const searchOpen = ref(false)
const searchQuery = ref('')
const searchInputRef = ref(null)

const hoveredItem = ref(null)
const hoverAnchorRect = ref(null)
const contextMenu = ref(null)
let hoverTimer = null

const sessionDisplayTitle = (project, session) => (
  props.activeSessionId === session.id && props.workspace === project.workspace
    ? props.activeTitle || session.title
    : session.title
)

const clearHoverTimer = () => {
  if (hoverTimer !== null) {
    clearTimeout(hoverTimer)
    hoverTimer = null
  }
}

const cancelHoverCard = () => {
  clearHoverTimer()
  hoveredItem.value = null
  hoverAnchorRect.value = null
}

const scheduleHoverItem = (event, item) => {
  if (contextMenu.value) return
  clearHoverTimer()
  const target = event.currentTarget
  hoverTimer = setTimeout(() => {
    hoverTimer = null
    if (contextMenu.value || !target?.isConnected) return
    const rect = target.getBoundingClientRect()
    hoverAnchorRect.value = {
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
      height: rect.height
    }
    hoveredItem.value = item
  }, HOVER_DELAY_MS)
}

const scheduleHoverCard = (event, project) => {
  scheduleHoverItem(event, {
    key: `project:${project.workspace}`,
    title: project.name,
    date: project.date,
    subtitle: project.workspace,
    meta: listedSessions(project).length ? `${listedSessions(project).length} 项` : ''
  })
}

const scheduleSessionHoverCard = (event, project, session) => {
  scheduleHoverItem(event, {
    key: `session:${project.workspace}:${session.id}`,
    title: sessionDisplayTitle(project, session),
    date: session.date,
    subtitle: project.name,
    meta: ''
  })
}

const openProjectMenu = (event, project) => {
  cancelHoverCard()
  contextMenu.value = {
    project,
    x: event.clientX,
    y: event.clientY
  }
}

const closeProjectMenu = () => {
  contextMenu.value = null
}

const handleSidebarScroll = () => {
  cancelHoverCard()
  closeProjectMenu()
}

const togglePin = workspace => {
  const next = new Set(pinned.value)
  if (next.has(workspace)) next.delete(workspace)
  else next.add(workspace)
  pinned.value = next
  try {
    window.localStorage?.setItem(PINNED_STORAGE_KEY, JSON.stringify([...next]))
  } catch {}
}

const handleProjectMenuAction = async ({ id, project }) => {
  if (!project?.workspace) return
  if (id === 'new-task') {
    emit('new-project-task', project.workspace)
  } else if (id === 'toggle-collapse') {
    toggleProject(project.workspace)
  } else if (id === 'toggle-pin') {
    togglePin(project.workspace)
  } else if (id === 'open-folder') {
    try {
      await window.agent?.openWorkspaceFolder(project.workspace)
    } catch {}
  } else if (id === 'copy-path') {
    try {
      await navigator.clipboard?.writeText(project.workspace)
    } catch {}
  } else if (id === 'open-settings') {
    emit('open-project-settings', project.workspace)
  }
}

watch(() => props.open, isOpen => {
  if (!isOpen) {
    cancelHoverCard()
    closeProjectMenu()
  }
})

onBeforeUnmount(() => {
  clearHoverTimer()
})

const toggleSearch = () => {
  searchOpen.value = !searchOpen.value
  if (!searchOpen.value) {
    searchQuery.value = ''
    return
  }
  nextTick(() => searchInputRef.value?.focus())
}

const toggleExpanded = workspace => {
  const next = new Set(expanded.value)
  if (next.has(workspace)) next.delete(workspace)
  else next.add(workspace)
  expanded.value = next
}

const toggleProject = workspace => {
  const next = new Set(collapsed.value)
  if (next.has(workspace)) next.delete(workspace)
  else next.add(workspace)
  collapsed.value = next
}

const projects = computed(() => buildSessionProjects(props.historySessions, props.sessions, props.workspace))

const filteredProjects = computed(() => {
  const q = searchQuery.value.toLowerCase()
  const list = !q
    ? projects.value
    : projects.value
      .map(project => {
        if (project.name.toLowerCase().includes(q)) return project
        const matched = project.sessions.filter(s => (s.title || '').toLowerCase().includes(q))
        return matched.length ? { ...project, sessions: matched } : null
      })
      .filter(Boolean)
  return [...list].sort((left, right) => {
    const leftPinned = pinned.value.has(left.workspace) ? 1 : 0
    const rightPinned = pinned.value.has(right.workspace) ? 1 : 0
    return rightPinned - leftPinned
  })
})

const visibleSessions = project => {
  const sessions = listedSessions(project)
  if (searchQuery.value || expanded.value.has(project.workspace)) return sessions
  return sessions.slice(0, 5)
}

const listedSessions = project => project.sessions.filter(session => !isUnstartedSession(session))
</script>
