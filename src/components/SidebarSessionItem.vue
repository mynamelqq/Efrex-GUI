<template>
  <button
    type="button"
    class="recent-link"
    :class="{ 'is-active': isActive }"
    @click="$emit('resume', session)"
    @mouseenter="$emit('hover-session', { event: $event, project, session })"
    @mouseleave="$emit('cancel-hover')"
    @mousedown="$emit('cancel-hover')"
    @contextmenu.prevent.stop="$emit('open-menu', { event: $event, project, session })"
  >
    <span class="session-link-title">{{ displayTitle }}</span>
    <span v-if="session.pinned" class="session-pin" role="img" aria-label="已置顶" title="已置顶">
      <Icon name="pin" />
    </span>
    <span
      v-if="showIndicator"
      class="session-indicator"
      :class="{
        'is-running': isRunning,
        'is-waiting': session.status === 'waiting'
      }"
      role="img"
      :aria-label="statusLabel"
      :title="statusLabel"
    >
      <Icon v-if="isRunning" name="loader" />
      <Icon v-else-if="session.status === 'queued'" name="clock" />
      <Icon v-else-if="session.status === 'waiting'" name="info" />
      <span v-else class="session-unread-dot"></span>
    </span>
  </button>
</template>

<script setup>
import { computed } from 'vue'
import Icon from './Icon.vue'
import { activeStatuses } from '../session-state.js'
import { workspaceKey } from '../utils/workspace.js'

const props = defineProps({
  session: { type: Object, required: true },
  project: { type: Object, required: true },
  activeSessionId: { type: String, default: null },
  activeTitle: { type: String, default: '' },
  workspace: { type: String, default: '' }
})

defineEmits([
  'resume',
  'open-menu',
  'hover-session',
  'cancel-hover'
])

const isActive = computed(() => (
  props.activeSessionId === props.session.id
  && workspaceKey(props.workspace) === workspaceKey(props.project.workspace)
))

const displayTitle = computed(() => (
  isActive.value ? props.activeTitle || props.session.title : props.session.title
))

const isRunning = computed(() => ['starting', 'running'].includes(props.session.status))

const showIndicator = computed(() => activeStatuses.has(props.session.status) || props.session.unread)

const statusLabel = computed(() => ({
  starting: '正在启动',
  running: '运行中',
  queued: '排队中',
  waiting: '待处理'
}[props.session.status] || '未读'))
</script>
