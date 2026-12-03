<template>
  <aside class="sidebar" :class="{ 'is-collapsed': !open }">
    <div class="sidebar-rail">
      <button
        type="button"
        class="rail-button rail-home"
        aria-label="工作区首页"
        title="工作区首页"
        :disabled="busy"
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
        :disabled="busy"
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
        :disabled="busy"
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
            aria-label="添加项目"
            title="添加项目"
            :disabled="busy"
            @click="$emit('select-workspace')"
          >
            <Icon name="plus" />
          </button>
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

      <button type="button" class="new-task" :disabled="busy" @click="$emit('new-chat')">
        <Icon name="new-task" />
        <span>新任务</span>
      </button>

      <div class="sidebar-section">
        <div class="sidebar-section-heading">
          <span class="sidebar-label">项目</span>
        </div>

        <div v-for="project in filteredProjects" :key="project.workspace" class="sidebar-project">
          <button
            type="button"
            class="project-link"
            :aria-expanded="!collapsed.has(project.workspace)"
            :title="project.workspace"
            @click="toggleProject(project.workspace)"
          >
            <Icon :name="collapsed.has(project.workspace) ? 'project-folder' : 'project-folder-open'" />
            <span>{{ project.name }}</span>
          </button>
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
                  :disabled="busy"
                  :title="activeSessionId === session.id && workspace === project.workspace ? activeTitle || session.title : session.title"
                  @click="$emit('resume', session)"
                >
                  <span>{{ activeSessionId === session.id && workspace === project.workspace ? activeTitle || session.title : session.title }}</span>
                </button>
                <button
                  v-if="project.sessions.length > 5 && !searchQuery"
                  type="button"
                  class="sidebar-show-more"
                  :aria-expanded="expanded.has(project.workspace)"
                  @click="toggleExpanded(project.workspace)"
                >
                  {{ expanded.has(project.workspace) ? '收起' : '展开显示' }}
                </button>
                <div v-if="!project.sessions.length" class="sidebar-empty">暂无任务记录</div>
              </div>
            </div>
          </div>
        </div>

        <div v-if="!filteredProjects.length" class="sidebar-empty">
          {{ searchQuery ? '未找到匹配项' : '选择项目目录开始运行' }}
        </div>
      </div>
    </div>
  </aside>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  sessions: { type: Array, default: () => [] },
  historySessions: { type: Array, default: () => [] },
  activeSessionId: { type: String, default: null },
  activeTitle: { type: String, default: '' },
  busy: Boolean,
  workspace: { type: String, default: '' },
  open: { type: Boolean, default: true }
})

defineEmits(['resume', 'new-chat', 'select-workspace', 'open-settings'])

const collapsed = ref(new Set())
const expanded = ref(new Set())
const searchOpen = ref(false)
const searchQuery = ref('')
const searchInputRef = ref(null)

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

const projects = computed(() => {
  const byWorkspace = new Map()
  const addSession = session => {
    if (!session?.workspace || !session?.id) return
    if (!byWorkspace.has(session.workspace)) byWorkspace.set(session.workspace, new Map())
    byWorkspace.get(session.workspace).set(session.id, session)
  }
  for (const session of props.historySessions) addSession(session)
  for (const session of props.sessions) addSession({ ...session, workspace: props.workspace })
  if (props.workspace && !byWorkspace.has(props.workspace)) byWorkspace.set(props.workspace, new Map())
  return [...byWorkspace].map(([workspace, sessions]) => {
    const ordered = [...sessions.values()].sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    return {
      workspace,
      name: workspace.split(/[\\/]/).filter(Boolean).pop() || workspace,
      sessions: ordered,
      date: ordered[0]?.date || ''
    }
  }).sort((a, b) => b.date.localeCompare(a.date))
})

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

const visibleSessions = project => {
  if (searchQuery.value || expanded.value.has(project.workspace)) return project.sessions
  return project.sessions.slice(0, 5)
}
</script>
