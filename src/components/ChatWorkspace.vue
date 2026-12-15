<template>
  <section
    ref="workspaceRef"
    class="chat-view chat-workspace"
    :class="{ 'is-resizing': resizing, 'is-panel-fullscreen': fullscreen }"
  >
    <div
      id="chat-main-pane"
      class="chat-main-pane"
      :style="{ width: open ? `${split * 100}%` : '100%' }"
      :inert="fullscreen"
      :aria-hidden="fullscreen || undefined"
    >
      <slot />
    </div>

    <aside
      v-show="open"
      id="chat-side-panel"
      class="chat-side-panel"
      aria-label="侧栏"
    >
      <div
        v-for="panel in panels"
        v-show="panel.state === state"
        :key="panel.key"
        class="session-panel"
      >
        <ChatSideTabs
          :ref="instance => bindTabs(panel.state, instance)"
          :state="panel.state"
          :open="panel.state === state && open"
          :workspace="panel.session.workspace"
          :messages="panel.session.messages"
          @close="closePanel"
        >
          <template #actions>
            <button
              type="button"
              class="chat-header-btn"
              :data-tooltip="fullscreen ? '恢复分栏' : '侧栏全屏'"
              :aria-label="fullscreen ? '恢复分栏' : '侧栏全屏'"
              @click="toggleFullscreen"
            >
              <Icon :name="fullscreen ? 'restore' : 'maximize'" />
            </button>
            <button
              type="button"
              class="chat-header-btn"
              data-tooltip="收起侧栏"
              aria-label="收起侧栏"
              @click="closePanel"
            >
              <Icon name="panel-right" />
            </button>
          </template>
        </ChatSideTabs>
      </div>
    </aside>

    <div
      v-if="open"
      class="chat-splitter"
      :style="{ left: `${split * 100}%` }"
      role="separator"
      tabindex="0"
      aria-label="调整对话与侧栏宽度"
      aria-orientation="vertical"
      aria-controls="chat-main-pane chat-side-panel"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="Math.round(split * 100)"
      :aria-valuetext="fullscreen ? '侧栏全屏' : `对话 ${Math.round(split * 100)}%，侧栏 ${Math.round((1 - split) * 100)}%`"
      @pointerdown="startResize"
      @pointermove="resize"
      @pointerup="finishResize"
      @pointercancel="cancelResize"
      @lostpointercapture="cancelResize"
      @keydown="handleResizeKey"
      @dblclick="restoreSplit"
    ></div>
  </section>
</template>

<script setup>
import { computed, nextTick, provide, ref, watch } from 'vue'
import { workspaceLinkPath } from '../utils/workspace.js'
import Icon from './Icon.vue'
import ChatSideTabs from './ChatSideTabs.vue'

const props = defineProps({
  panels: { type: Array, required: true },
  state: { type: Object, required: true }
})
const field = name => computed({
  get: () => props.state[name],
  set: value => { props.state[name] = value }
})
const open = field('open')
const split = field('split')
const lastSplit = field('lastSplit')
const workspaceRef = ref(null)
const tabRefs = new WeakMap()
const bindTabs = (state, instance) => {
  if (instance) tabRefs.set(state, instance)
  else tabRefs.delete(state)
}
const resizing = ref(false)
const fullscreen = computed(() => open.value && split.value === 0)
let resizePointer = null
let initialSplit = 0.5

watch(() => props.state, (_, previous) => {
  if (resizing.value) previous.split = initialSplit
  resizing.value = false
  resizePointer = null
})

const rememberSplit = () => {
  if (split.value > 0 && split.value < 1) lastSplit.value = split.value
}

const restoreSplit = () => {
  split.value = lastSplit.value
}

const closePanel = async () => {
  rememberSplit()
  split.value = lastSplit.value
  open.value = false
  await nextTick()
  workspaceRef.value?.querySelector('.chat-main-pane [aria-controls="chat-side-panel"]')?.focus()
}

const toggleFullscreen = () => {
  if (fullscreen.value) restoreSplit()
  else {
    rememberSplit()
    split.value = 0
  }
}

const startResize = event => {
  if (!event.isPrimary || event.button !== 0) return
  event.preventDefault()
  initialSplit = split.value
  resizePointer = event.pointerId
  event.currentTarget.setPointerCapture(event.pointerId)
  event.currentTarget.focus()
  resizing.value = true
}

const resize = event => {
  if (!resizing.value || event.pointerId !== resizePointer) return
  const bounds = workspaceRef.value.getBoundingClientRect()
  if (!bounds.width) return
  const position = Math.max(0, Math.min(bounds.width, event.clientX - bounds.left))
  // 靠近边缘时吸附，分别进入全屏和收起状态。
  const edge = Math.min(48, bounds.width * 0.08)
  split.value = position <= edge ? 0 : position >= bounds.width - edge ? 1 : position / bounds.width
}

const finishResize = event => {
  if (!resizing.value || event.pointerId !== resizePointer) return
  resize(event)
  resizing.value = false
  resizePointer = null
  if (event.currentTarget.hasPointerCapture(event.pointerId)) {
    event.currentTarget.releasePointerCapture(event.pointerId)
  }
  if (split.value === 1) closePanel()
  else rememberSplit()
}

const cancelResize = event => {
  if (!resizing.value || event.pointerId !== resizePointer) return
  split.value = initialSplit
  resizing.value = false
  resizePointer = null
}

const handleResizeKey = event => {
  const step = event.shiftKey ? 0.1 : 0.02
  if (event.key === 'ArrowLeft') split.value = Math.max(0, split.value - step)
  else if (event.key === 'ArrowRight') split.value = Math.min(1, split.value + step)
  else if (event.key === 'Home') split.value = 0
  else if (event.key === 'End') split.value = 1
  else if (event.key === 'Enter') restoreSplit()
  else return
  event.preventDefault()
  // 避免浮点误差让键盘调整无法到达端点。
  split.value = Math.round(split.value * 100) / 100
  if (split.value === 1) closePanel()
  else rememberSplit()
}
const openChanges = payload => {
  tabRefs.get(props.state)?.openChanges(payload)
  open.value = true
}

const resolveFile = href => {
  const panel = props.panels.find(panel => panel.state === props.state)
  return workspaceLinkPath(href, panel?.session.workspace)
}

provide('resolveWorkspaceFile', resolveFile)
provide('previewWorkspaceFile', href => {
  const path = resolveFile(href)
  if (!path) return
  tabRefs.get(props.state)?.openFile(path)
  open.value = true
})

defineExpose({ openChanges })
</script>

<style scoped>
.chat-workspace {
  position: relative;
  flex-direction: row;
  min-width: 0;
  overflow: hidden;
  background: var(--surface);
}

.chat-main-pane {
  display: flex;
  flex: none;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
  container: chat-pane / inline-size;
}

.is-panel-fullscreen .chat-main-pane {
  visibility: hidden;
}

.session-panel,
.chat-side-panel {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  height: 100%;
  background: var(--surface);
  overflow: hidden;
}

/* 分隔线保持轻量，较宽的透明区域便于鼠标和触屏拖动。 */
.chat-splitter {
  position: absolute;
  z-index: 10;
  top: 0;
  bottom: 0;
  width: 10px;
  transform: translateX(-50%);
  cursor: col-resize;
  touch-action: none;
}

.chat-splitter::before {
  position: absolute;
  top: 0;
  bottom: 0;
  left: 50%;
  width: 1px;
  background: var(--line);
  content: '';
  transition: background var(--duration-fast) var(--ease);
}

.chat-splitter:hover::before,
.chat-splitter:focus-visible::before,
.is-resizing .chat-splitter::before {
  width: 2px;
  background: var(--soft);
}

.chat-splitter:focus-visible {
  outline: 2px solid #94a3b8;
  outline-offset: -2px;
}

.is-panel-fullscreen .chat-splitter {
  transform: none;
}

.is-panel-fullscreen .chat-splitter::before {
  left: 0;
}

.is-resizing,
.is-resizing :deep(*) {
  cursor: col-resize;
  user-select: none;
}

.chat-header-btn:last-child::after {
  right: 0;
  left: auto;
  transform: translateY(-4px) scale(0.96);
}

.chat-header-btn:last-child:hover::after,
.chat-header-btn:last-child:focus-visible::after {
  transform: translateY(0) scale(1);
}

@media (prefers-reduced-motion: reduce) {
  .chat-splitter::before {
    transition: none;
  }
}
</style>
