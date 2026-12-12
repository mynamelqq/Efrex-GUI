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
        <div v-if="pinnedProjects.length" class="sidebar-pinned-group">
          <div class="sidebar-section-heading">
            <button
              type="button"
              class="sidebar-group-toggle"
              :aria-expanded="!pinnedCollapsed"
              @click="pinnedCollapsed = !pinnedCollapsed"
            >
              <span class="sidebar-label">置顶</span>
              <Icon
                name="chevron-down"
                class="sidebar-group-chevron"
                :class="{ 'is-collapsed': pinnedCollapsed }"
              />
            </button>
          </div>
          <div
            class="accordion-panel"
            :class="{ 'is-open': !pinnedCollapsed }"
            :aria-hidden="pinnedCollapsed"
          >
            <div class="accordion-inner">
              <div class="sidebar-pinned-list">
                <SidebarProjectItem
                  v-for="project in pinnedProjects"
                  :key="project.workspace"
                  :project="project"
                  pinned
                  :collapsed="collapsed.has(project.workspace)"
                  :expanded="expanded.has(project.workspace)"
                  :menu-open="contextMenu?.project?.workspace === project.workspace"
                  :active-session-id="activeSessionId"
                  :active-new-session="activeNewSession"
                  :active-title="activeTitle"
                  :workspace="workspace"
                  :search-query="searchQuery"
                  @toggle-project="toggleProject"
                  @toggle-expanded="toggleExpanded"
                  @new-project-task="$emit('new-project-task', $event)"
                  @resume="$emit('resume', $event)"
                  @open-menu="openProjectMenu($event.event, $event.project)"
                  @toggle-menu="toggleProjectMenu($event.event, $event.project)"
                  @hover-project="scheduleHoverCard($event.event, $event.project)"
                  @hover-session="scheduleSessionHoverCard($event.event, $event.project, $event.session)"
                  @cancel-hover="cancelHoverCard"
                />
              </div>
            </div>
          </div>
        </div>

        <div v-if="unpinnedProjects.length || !pinnedProjects.length" class="sidebar-projects-group">
          <div class="sidebar-section-heading">
            <button
              type="button"
              class="sidebar-group-toggle"
              :aria-expanded="!projectsCollapsed"
              @click="projectsCollapsed = !projectsCollapsed"
            >
              <span class="sidebar-label">项目</span>
              <Icon
                name="chevron-down"
                class="sidebar-group-chevron"
                :class="{ 'is-collapsed': projectsCollapsed }"
              />
            </button>
          </div>
          <div
            class="accordion-panel"
            :class="{ 'is-open': !projectsCollapsed }"
            :aria-hidden="projectsCollapsed"
          >
            <div class="accordion-inner">
              <SidebarProjectItem
                v-for="project in unpinnedProjects"
                :key="project.workspace"
                :project="project"
                :collapsed="collapsed.has(project.workspace)"
                :expanded="expanded.has(project.workspace)"
                :menu-open="contextMenu?.project?.workspace === project.workspace"
                :active-session-id="activeSessionId"
                :active-new-session="activeNewSession"
                :active-title="activeTitle"
                :workspace="workspace"
                :search-query="searchQuery"
                @toggle-project="toggleProject"
                @toggle-expanded="toggleExpanded"
                @new-project-task="$emit('new-project-task', $event)"
                @resume="$emit('resume', $event)"
                @open-menu="openProjectMenu($event.event, $event.project)"
                @toggle-menu="toggleProjectMenu($event.event, $event.project)"
                @hover-project="scheduleHoverCard($event.event, $event.project)"
                @hover-session="scheduleSessionHoverCard($event.event, $event.project, $event.session)"
                @cancel-hover="cancelHoverCard"
              />
              <div v-if="!filteredProjects.length" class="sidebar-empty">
                {{ searchQuery ? '未找到匹配项' : '选择项目目录开始运行' }}
              </div>
            </div>
          </div>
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
import SidebarProjectItem from './SidebarProjectItem.vue'
import { buildSessionProjects, syncProjectOrder } from '../session-order.js'
import { isUnstartedSession } from '../session-state.js'
import { workspaceKey } from '../utils/workspace.js'

const PINNED_STORAGE_KEY = 'efrex:pinned-workspaces'
const PROJECT_ORDER_STORAGE_KEY = 'efrex:project-order'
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

const readStoredWorkspaces = key => {
  try {
    const raw = window.localStorage?.getItem(key)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter(item => typeof item === 'string' && item.trim()) : []
  } catch {
    return []
  }
}

const readPinnedWorkspaces = () => new Set(readStoredWorkspaces(PINNED_STORAGE_KEY))

const collapsed = ref(new Set())
const expanded = ref(new Set())
const pinned = ref(readPinnedWorkspaces())
const projectOrder = ref(readStoredWorkspaces(PROJECT_ORDER_STORAGE_KEY))
const pinnedCollapsed = ref(false)
const projectsCollapsed = ref(false)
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

const scheduleHoverItem = (event, item, anchorTarget = event.currentTarget) => {
  if (contextMenu.value) return
  clearHoverTimer()
  const target = anchorTarget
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
  const rowEl = event.currentTarget?.closest?.('.project-row') || event.currentTarget
  scheduleHoverItem(event, {
    key: `project:${project.workspace}`,
    title: project.name,
    date: project.date,
    subtitle: project.workspace,
    meta: listedSessions(project).length ? `${listedSessions(project).length} 项` : ''
  }, rowEl)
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

const toggleProjectMenu = (event, project) => {
  cancelHoverCard()
  if (contextMenu.value?.project?.workspace === project.workspace) {
    closeProjectMenu()
    return
  }
  const rect = event.currentTarget.getBoundingClientRect()
  contextMenu.value = {
    project,
    x: rect.left,
    y: rect.bottom + 6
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

const rawProjects = computed(() => buildSessionProjects(props.historySessions, props.sessions, props.workspace))

watch(rawProjects, value => {
  const { order } = syncProjectOrder(value, projectOrder.value, workspaceKey)
  if (order.length === projectOrder.value.length && order.every((item, index) => item === projectOrder.value[index])) return
  projectOrder.value = order
  try {
    window.localStorage?.setItem(PROJECT_ORDER_STORAGE_KEY, JSON.stringify(order))
  } catch {}
}, { immediate: true, flush: 'sync' })

const projects = computed(() => syncProjectOrder(rawProjects.value, projectOrder.value, workspaceKey).projects)

const filteredProjects = computed(() => {
  const q = searchQuery.value.toLowerCase()
  if (!q) return projects.value
  return projects.value
    .map(project => {
      if (project.name.toLowerCase().includes(q)) return project
      const matched = project.sessions.filter(s => (s.title || '').toLowerCase().includes(q))
      return matched.length ? { ...project, sessions: matched } : null
    })
    .filter(Boolean)
})

const pinnedProjects = computed(() => filteredProjects.value.filter(project => pinned.value.has(project.workspace)))

const unpinnedProjects = computed(() => filteredProjects.value.filter(project => !pinned.value.has(project.workspace)))

const listedSessions = project => project.sessions.filter(session => !isUnstartedSession(session))
</script>
