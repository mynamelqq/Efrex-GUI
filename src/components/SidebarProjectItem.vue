<template>
  <div class="sidebar-project" :class="{ 'is-pinned': pinned }">
    <div
      class="project-row"
      :class="{
        'is-menu-open': menuOpen,
        'is-active': activeNewSession && workspaceKey(workspace) === workspaceKey(project.workspace)
      }"
      @contextmenu.prevent="$emit('open-menu', { event: $event, project })"
    >
      <button
        type="button"
        class="project-link"
        :aria-expanded="!collapsed"
        @click="$emit('toggle-project', project.workspace)"
        @mouseenter="$emit('hover-project', { event: $event, project })"
        @mouseleave="$emit('cancel-hover')"
        @mousedown="$emit('cancel-hover')"
      >
        <Icon :name="collapsed ? 'project-folder' : 'project-folder-open'" />
        <span class="project-link-name">{{ project.name }}</span>
      </button>
      <div class="project-actions" @mouseenter="$emit('cancel-hover')">
        <button
          type="button"
          class="project-action-btn project-more"
          :class="{ 'is-active': menuOpen }"
          :aria-label="`${project.name} 更多选项`"
          :aria-expanded="menuOpen"
          aria-haspopup="menu"
          title="更多选项"
          @mousedown.stop="$emit('cancel-hover')"
          @click.stop="$emit('toggle-menu', { event: $event, project })"
        >
          <Icon name="more" />
        </button>
        <button
          type="button"
          class="project-action-btn project-new-chat"
          :aria-label="`在 ${project.name} 中打开新对话`"
          title="新对话"
          @click="$emit('cancel-hover'); $emit('new-project-task', project.workspace)"
        >
          <Icon name="new-task" />
        </button>
      </div>
    </div>

    <div
      class="accordion-panel"
      :class="{ 'is-open': !collapsed }"
      :aria-hidden="collapsed"
    >
      <div class="accordion-inner">
        <div class="sidebar-sessions">
          <button
            v-for="session in visibleSessions"
            :key="session.id"
            type="button"
            class="recent-link"
            :class="{ 'is-active': activeSessionId === session.id && workspace === project.workspace }"
            @click="$emit('resume', session)"
            @mouseenter="$emit('hover-session', { event: $event, project, session })"
            @mouseleave="$emit('cancel-hover')"
            @mousedown="$emit('cancel-hover')"
            @contextmenu.prevent.stop="$emit('open-menu', { event: $event, project, session })"
          >
            <span class="session-link-title">{{ sessionDisplayTitle(session) }}</span>
            <span v-if="session.pinned" class="session-pin" role="img" aria-label="已置顶" title="已置顶">
              <Icon name="pin" />
            </span>
            <span
              v-if="['queued', 'starting', 'running', 'waiting'].includes(session.status) || session.unread"
              class="session-indicator"
              :class="{
                'is-running': ['starting', 'running'].includes(session.status),
                'is-waiting': session.status === 'waiting'
              }"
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
            v-if="listedSessions.length > 5 && !searchQuery"
            type="button"
            class="sidebar-show-more"
            :aria-expanded="expanded"
            @click="$emit('toggle-expanded', project.workspace)"
          >
            {{ expanded ? '收起' : '展开显示' }}
          </button>
          <div
            v-if="!listedSessions.length && !(activeNewSession && workspaceKey(workspace) === workspaceKey(project.workspace))"
            class="sidebar-empty"
          >
            暂无任务记录
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import Icon from './Icon.vue'
import { isUnstartedSession } from '../session-state.js'
import { workspaceKey } from '../utils/workspace.js'

const props = defineProps({
  project: { type: Object, required: true },
  pinned: Boolean,
  collapsed: Boolean,
  expanded: Boolean,
  menuOpen: Boolean,
  activeSessionId: { type: String, default: null },
  activeNewSession: Boolean,
  activeTitle: { type: String, default: '' },
  workspace: { type: String, default: '' },
  searchQuery: { type: String, default: '' }
})

defineEmits([
  'toggle-project',
  'toggle-expanded',
  'new-project-task',
  'resume',
  'open-menu',
  'toggle-menu',
  'hover-project',
  'hover-session',
  'cancel-hover'
])

const sessionStatusLabel = session => ({
  starting: '正在启动',
  running: '运行中',
  queued: '排队中',
  waiting: '待处理'
}[session.status] || '未读')

const sessionDisplayTitle = session => (
  props.activeSessionId === session.id && props.workspace === props.project.workspace
    ? props.activeTitle || session.title
    : session.title
)

const listedSessions = computed(() => props.project.sessions.filter(session => !isUnstartedSession(session)))

const visibleSessions = computed(() => {
  if (props.searchQuery || props.expanded) return listedSessions.value
  return listedSessions.value.slice(0, 5)
})
</script>
