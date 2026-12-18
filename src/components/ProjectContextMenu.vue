<template>
  <Teleport to="body">
    <Transition name="project-popover">
      <div
        v-if="project || session"
        ref="menuRef"
        class="project-context-menu"
        role="menu"
        :aria-label="session ? '会话操作' : '项目操作'"
        :style="menuStyle"
        @contextmenu.prevent
      >
        <template v-for="(item, index) in menuItems" :key="item.id || `divider-${index}`">
          <div v-if="item.divider" class="project-context-divider" role="separator"></div>
          <button
            v-else
            type="button"
            class="project-context-item"
            :class="{ 'is-danger': item.danger }"
            role="menuitem"
            @mousedown.prevent
            @click="selectItem(item)"
          >
            <span class="project-context-item-main">
              <Icon :name="item.icon" />
              <span>{{ item.label }}</span>
            </span>
            <kbd v-if="item.shortcut">{{ item.shortcut }}</kbd>
          </button>
        </template>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  project: { type: Object, default: null },
  session: Object,
  anchor: HTMLElement,
  x: { type: Number, default: 0 },
  y: { type: Number, default: 0 },
  collapsed: Boolean,
  pinned: Boolean
})

const emit = defineEmits(['close', 'action'])

const menuRef = ref(null)
const position = ref({ top: 0, left: 0 })

const menuItems = computed(() => props.session ? [
  { id: 'rename', label: '重命名', icon: 'pencil' },
  { id: 'toggle-pin', label: props.pinned ? '取消置顶' : '置顶', icon: 'pin', shortcut: 'P' },
  props.session.unread
    ? { id: 'mark-read', label: '标记为已读', icon: 'check' }
    : { id: 'mark-unread', label: '标记为未读', icon: 'mail' },
  { divider: true },
  { id: 'delete', label: '删除会话', icon: 'trash', danger: true }
] : [
  { id: 'new-task', label: '新建任务', icon: 'new-task', shortcut: 'N' },
  { id: 'toggle-collapse', label: props.collapsed ? '展开任务' : '折叠任务', icon: props.collapsed ? 'project-folder-open' : 'project-folder' },
  { id: 'toggle-pin', label: props.pinned ? '取消置顶' : '置顶', icon: 'pin', shortcut: 'P' },
  { divider: true },
  { id: 'open-folder', label: '打开所在目录', icon: 'external-link', shortcut: 'O' },
  { id: 'copy-path', label: '复制路径', icon: 'copy', shortcut: 'C' },
  { divider: true },
  { id: 'open-settings', label: '模型连接', icon: 'sliders' }
])

const selectItem = item => {
  if (!props.project && !props.session) return
  emit('action', { id: item.id, project: props.project, session: props.session })
  emit('close')
}

const updatePosition = async () => {
  if (!props.project && !props.session) return
  const margin = 8
  let left = props.x
  let top = props.y
  position.value = { top, left }
  await nextTick()
  const el = menuRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (left + rect.width + margin > window.innerWidth) {
    left = Math.max(margin, window.innerWidth - rect.width - margin)
  }
  if (top + rect.height + margin > window.innerHeight) {
    top = Math.max(margin, window.innerHeight - rect.height - margin)
  }
  if (left < margin) left = margin
  if (top < margin) top = margin
  position.value = { top, left }
}

const handlePointerDown = event => {
  if (!menuRef.value?.contains(event.target) && !props.anchor?.contains(event.target)) {
    emit('close')
  }
}

const handleKeydown = event => {
  if (!props.project && !props.session) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
    return
  }
  if (event.ctrlKey || event.metaKey || event.altKey) return
  const activeTag = document.activeElement?.tagName
  if (activeTag === 'INPUT' || activeTag === 'TEXTAREA') return
  const key = event.key.toUpperCase()
  const matched = menuItems.value.find(item => !item.divider && item.shortcut === key)
  if (matched) {
    event.preventDefault()
    selectItem(matched)
  }
}

const handleWindowBlur = () => {
  emit('close')
}

const attachListeners = () => {
  document.addEventListener('mousedown', handlePointerDown)
  document.addEventListener('keydown', handleKeydown)
  window.addEventListener('blur', handleWindowBlur)
  window.addEventListener('resize', handleWindowBlur)
}

const detachListeners = () => {
  document.removeEventListener('mousedown', handlePointerDown)
  document.removeEventListener('keydown', handleKeydown)
  window.removeEventListener('blur', handleWindowBlur)
  window.removeEventListener('resize', handleWindowBlur)
}

watch(() => [props.session?.workspace || props.project?.workspace, props.session?.id, props.x, props.y], ([workspace]) => {
  if (workspace) {
    attachListeners()
    void updatePosition()
  } else {
    detachListeners()
  }
}, { immediate: true })

onBeforeUnmount(() => {
  detachListeners()
})

const menuStyle = computed(() => ({
  top: `${position.value.top}px`,
  left: `${position.value.left}px`
}))
</script>
