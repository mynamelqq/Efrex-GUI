<template>
  <aside v-show="open" class="sidebar" aria-label="任务导航">
    <div class="sidebar-body">
      <SidebarHeader
        ref="headerRef"
        v-model:filter-mode="filterMode"
        :search-open="searchOpen"
        @toggle-search="toggleSearch"
        @expand-all="expandAllProjects"
        @collapse-all="collapseAllProjects"
        @open-settings="$emit('open-settings')"
      />

      <div v-if="searchOpen" class="sidebar-search sidebar-header-search">
        <Icon name="search" />
        <input
          ref="searchInputRef"
          v-model.trim="searchQuery"
          type="text"
          placeholder="筛选项目或任务"
          aria-label="筛选项目或任务"
          @keydown.esc.stop="toggleSearch"
        />
        <button type="button" aria-label="关闭搜索" title="关闭搜索" @click="toggleSearch">
          <Icon name="close" />
        </button>
      </div>

      <div class="sidebar-actions">
        <button type="button" class="sidebar-action new-task" @click="$emit('new-chat')">
          <Icon name="new-task" />
          <span>新任务</span>
        </button>
        <button type="button" class="sidebar-action" title="打开项目目录" @click="$emit('select-workspace')">
          <Icon name="folder-plus" />
          <span>打开项目</span>
        </button>
        <button type="button" class="sidebar-action" title="查看项目技能与上下文" @click="openSkillsContext">
          <Icon name="skill" />
          <span>技能与上下文</span>
        </button>
      </div>

      <div v-if="filterMode !== 'all'" class="sidebar-filter-bar">
        <span>筛选：{{ filterLabel }}</span>
        <button type="button" aria-label="清除筛选" title="清除筛选" @click="filterMode = 'all'">
          <Icon name="close" />
        </button>
      </div>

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
                  :menu-open="!contextMenu?.session && contextMenu?.project?.workspace === project.workspace"
                  :active-session-id="activeSessionId"
                  :active-new-session="activeNewSession"
                  :active-title="activeTitle"
                  :workspace="workspace"
                  :search-query="searchQuery"
                  @toggle-project="toggleProject"
                  @toggle-expanded="toggleExpanded"
                  @new-project-task="$emit('new-project-task', $event)"
                  @resume="$emit('resume', $event)"
                  @open-menu="openProjectMenu"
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
                :menu-open="!contextMenu?.session && contextMenu?.project?.workspace === project.workspace"
                :active-session-id="activeSessionId"
                :active-new-session="activeNewSession"
                :active-title="activeTitle"
                :workspace="workspace"
                :search-query="searchQuery"
                @toggle-project="toggleProject"
                @toggle-expanded="toggleExpanded"
                @new-project-task="$emit('new-project-task', $event)"
                @resume="$emit('resume', $event)"
                @open-menu="openProjectMenu"
                @toggle-menu="toggleProjectMenu($event.event, $event.project)"
                @hover-project="scheduleHoverCard($event.event, $event.project)"
                @hover-session="scheduleSessionHoverCard($event.event, $event.project, $event.session)"
                @cancel-hover="cancelHoverCard"
              />
              <div v-if="!filteredProjects.length" class="sidebar-empty">
                {{ searchQuery || filterMode !== 'all' ? '未找到匹配项' : '选择项目目录开始运行' }}
              </div>
            </div>
          </div>
        </div>

        <div v-if="recentSessions.length" class="sidebar-recent-group">
          <div class="sidebar-section-heading">
            <button
              type="button"
              class="sidebar-group-toggle"
              :aria-expanded="!recentCollapsed"
              @click="recentCollapsed = !recentCollapsed"
            >
              <span class="sidebar-label">最近</span>
              <Icon
                name="chevron-down"
                class="sidebar-group-chevron"
                :class="{ 'is-collapsed': recentCollapsed }"
              />
            </button>
          </div>
          <div
            class="accordion-panel"
            :class="{ 'is-open': !recentCollapsed }"
            :aria-hidden="recentCollapsed"
          >
            <div class="accordion-inner">
              <div class="sidebar-recent-list">
                <SidebarSessionItem
                  v-for="item in visibleRecentSessions"
                  :key="item.session.sessionKey || `${item.project.workspace}:${item.session.id}`"
                  :session="item.session"
                  :project="item.project"
                  :active-session-id="activeSessionId"
                  :active-title="activeTitle"
                  :workspace="workspace"
                  @resume="$emit('resume', $event)"
                  @hover-session="scheduleSessionHoverCard($event.event, $event.project, $event.session)"
                  @cancel-hover="cancelHoverCard"
                  @open-menu="openProjectMenu"
                />
                <button
                  v-if="recentSessions.length > RECENT_DEFAULT_LIMIT && !searchQuery"
                  type="button"
                  class="sidebar-show-more"
                  :aria-expanded="recentExpanded"
                  @click="recentExpanded = !recentExpanded"
                >
                  {{ recentExpanded ? '收起' : '展开显示' }}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <button
        type="button"
        class="sidebar-profile"
        aria-label="Efrex 菜单"
        popovertarget="profile-menu"
      >
        <span class="sidebar-avatar" aria-hidden="true">E</span>
        <span>Efrex</span>
        <Icon name="settings" />
      </button>
      <div id="profile-menu" popover>
        <button class="sidebar-action" popovertarget="profile-menu" popovertargetaction="hide" @click="$emit('open-settings')"><Icon name="settings" />设置</button>
        <button class="sidebar-action" disabled><Icon name="info" />关于我们</button>
        <button class="sidebar-action" disabled><Icon name="personalize" />个性化</button>
        <button class="sidebar-action" disabled><Icon name="help" />帮助</button>
      </div>
    </div>

    <ProjectHoverCard
      :item="hoveredItem"
      :anchor-rect="hoverAnchorRect"
    />
    <ProjectContextMenu
      :project="contextMenu?.project || null"
      :session="contextMenu?.session"
      :anchor="contextMenu?.anchor"
      :x="contextMenu?.x || 0"
      :y="contextMenu?.y || 0"
      :collapsed="contextMenu ? collapsed.has(contextMenu.project.workspace) : false"
      :pinned="contextMenu?.session ? contextMenu.session.pinned : pinned.has(contextMenu?.project.workspace)"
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
import SidebarHeader from './SidebarHeader.vue'
import SidebarProjectItem from './SidebarProjectItem.vue'
import SidebarSessionItem from './SidebarSessionItem.vue'
import { buildRecentSessions, buildSessionProjects, syncProjectOrder } from '../session-order.js'
import { isUnstartedSession } from '../session-state.js'
import { workspaceKey } from '../utils/workspace.js'

const PINNED_STORAGE_KEY = 'efrex:pinned-workspaces'
const PROJECT_ORDER_STORAGE_KEY = 'efrex:project-order'
const HOVER_DELAY_MS = 450
const RECENT_DEFAULT_LIMIT = 5

const props = defineProps({
  pinnedSessions: { type: Array, default: () => [] },
  sessions: { type: Array, default: () => [] },
  historySessions: { type: Array, default: () => [] },
  activeSessionId: { type: String, default: null },
  activeNewSession: Boolean,
  activeTitle: { type: String, default: '' },
  workspace: { type: String, default: '' },
  open: { type: Boolean, default: true }
})

const emit = defineEmits([
  'resume',
  'session-action',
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
const recentCollapsed = ref(false)
const recentExpanded = ref(false)
const headerRef = ref(null)
const filterMode = ref('all')
const searchOpen = ref(false)
const searchQuery = ref('')
const searchInputRef = ref(null)

const ACTIVE_STATUSES = new Set(['queued', 'starting', 'running', 'waiting'])
const filterLabel = computed(() => ({
  active: '仅进行中',
  pinned: '仅已置顶'
}[filterMode.value] || ''))

const hoveredItem = ref(null)
const hoverAnchorRect = ref(null)
const contextMenu = ref(null)
let hoverTimer = null

const sessionDisplayTitle = (project, session) => (
  props.activeSessionId === session.id && workspaceKey(props.workspace) === workspaceKey(project.workspace)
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

const openProjectMenu = ({ event, project, session }) => {
  cancelHoverCard()
  contextMenu.value = {
    project,
    session,
    x: event.clientX,
    y: event.clientY
  }
}

const toggleProjectMenu = (event, project, fromHeader = false) => {
  cancelHoverCard()
  if (contextMenu.value?.anchor === event.currentTarget) {
    closeProjectMenu()
    return
  }
  const rect = event.currentTarget.getBoundingClientRect()
  contextMenu.value = {
    project,
    anchor: event.currentTarget,
    fromHeader,
    x: rect.left,
    y: rect.bottom + 6
  }
}

const closeProjectMenu = () => {
  contextMenu.value = null
}

const headerMenuOpen = computed(() => !!contextMenu.value?.fromHeader)
const toggleHeaderMenu = event => {
  const project = projects.value.find(item => workspaceKey(item.workspace) === workspaceKey(props.workspace))
  if (project) toggleProjectMenu(event, project, true)
}

watch([() => props.workspace, () => props.activeSessionId], closeProjectMenu)
defineExpose({ headerMenuOpen, toggleHeaderMenu })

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

const handleProjectMenuAction = async ({ id, project, session }) => {
  if (!project?.workspace) return
  if (session) {
    emit('session-action', { id, session })
  } else if (id === 'new-task') {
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
    nextTick(() => headerRef.value?.focusSearchButton())
    return
  }
  nextTick(() => searchInputRef.value?.focus())
}

const expandAllProjects = () => {
  collapsed.value = new Set()
  pinnedCollapsed.value = false
  projectsCollapsed.value = false
  recentCollapsed.value = false
}

const collapseAllProjects = () => {
  collapsed.value = new Set(projects.value.map(project => project.workspace))
}

const openSkillsContext = () => {
  const target = props.workspace || projects.value[0]?.workspace || ''
  if (target) emit('open-project-settings', target)
  else emit('open-settings')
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

const rawProjects = computed(() => buildSessionProjects(props.historySessions, props.sessions, props.workspace, props.pinnedSessions))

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
  return projects.value
    .map(project => {
      if (filterMode.value === 'pinned' && !pinned.value.has(project.workspace)) {
        const pinnedItems = project.sessions.filter(s => s.pinned)
        if (!pinnedItems.length) return null
        project = { ...project, sessions: pinnedItems }
      } else if (filterMode.value === 'active') {
        const activeItems = project.sessions.filter(s => ACTIVE_STATUSES.has(s.status))
        if (!activeItems.length) return null
        project = { ...project, sessions: activeItems }
      }
      if (!q) return project
      if (project.name.toLowerCase().includes(q)) return project
      const matched = project.sessions.filter(s => (s.title || '').toLowerCase().includes(q))
      return matched.length ? { ...project, sessions: matched } : null
    })
    .filter(Boolean)
})

const pinnedProjects = computed(() => filteredProjects.value.filter(project => pinned.value.has(project.workspace)))

const unpinnedProjects = computed(() => filteredProjects.value.filter(project => !pinned.value.has(project.workspace)))

const recentSessions = computed(() => buildRecentSessions(filteredProjects.value, isUnstartedSession))

const visibleRecentSessions = computed(() => {
  if (searchQuery.value || recentExpanded.value) return recentSessions.value
  return recentSessions.value.slice(0, RECENT_DEFAULT_LIMIT)
})

const listedSessions = project => project.sessions.filter(session => !isUnstartedSession(session))
</script>
