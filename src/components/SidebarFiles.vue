<template>
  <div ref="host" class="files-panel" :class="{ narrow, resizing: dragWidth !== null }">
    <WorkspaceFilePreview
      :workspace="workspace"
      :state="state"
      :active="active"
      :revision="revision"
    >
      <button
        v-if="!state.treeOpen"
        type="button"
        class="chat-header-btn"
        title="显示目录"
        aria-label="显示目录"
        @click="state.treeOpen = true"
      >
        <Icon name="panel-right" />
      </button>
    </WorkspaceFilePreview>
    <div v-if="narrow && state.treeOpen && treeWidth > 0" class="tree-backdrop" @click="state.treeOpen = false"></div>
    <div v-show="state.treeOpen" class="tree-panel" :style="{ width: treeWidth + 'px' }">
      <div
        class="tree-resize"
        tabindex="0"
        role="separator"
        aria-label="调整目录宽度"
        aria-orientation="vertical"
        aria-valuemin="0"
        aria-valuemax="360"
        :aria-valuenow="treeWidth"
        @pointerdown="startResize"
        @pointermove="resize"
        @pointerup="finishResize"
        @pointercancel="cancelResize"
        @lostpointercapture="cancelResize"
        @keydown.end.prevent="state.treeOpen = false"
        @keydown.left.prevent="setWidth(state.treeWidth + 10)"
        @keydown.right.prevent="shrinkTree"
        @dblclick="setWidth(240)"
      ></div>
      <WorkspaceFileTree
        :workspace="workspace"
        :state="state"
        :active="active && state.treeOpen"
        :revision="revision"
        @refresh="revision++"
        @select="select"
        @hide="state.treeOpen = false"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import Icon from './Icon.vue'
import WorkspaceFilePreview from './WorkspaceFilePreview.vue'
import WorkspaceFileTree from './WorkspaceFileTree.vue'

const props = defineProps({
  workspace: String,
  state: Object,
  active: Boolean
})
const host = ref(null)
const emit = defineEmits(['open-file'])
const narrow = ref(false)
const revision = ref(0)
let observer
const dragWidth = ref(null)
const treeWidth = computed(() => dragWidth.value ?? props.state.treeWidth)
let pointerId = null
let startX
let startWidth

onMounted(() => {
  observer = new ResizeObserver(([entry]) => {
    if (entry.contentRect.width) narrow.value = entry.contentRect.width < 560
  })
  observer.observe(host.value)
})
onBeforeUnmount(() => observer.disconnect())

const select = path => {
  emit('open-file', path, narrow.value)
}
const setWidth = value => {
  props.state.treeWidth = Math.min(360, Math.max(180, value))
}
const shrinkTree = () => {
  if (props.state.treeWidth <= 180) props.state.treeOpen = false
  else setWidth(props.state.treeWidth - 10)
}

const startResize = event => {
  if (event.button !== 0 || !event.isPrimary || pointerId !== null) return
  event.preventDefault()
  pointerId = event.pointerId
  startX = event.clientX
  startWidth = event.currentTarget.parentElement.getBoundingClientRect().width
  event.currentTarget.setPointerCapture(pointerId)
}

const resize = event => {
  if (event.pointerId !== pointerId) return
  // 拖动时允许越过最小宽度，靠近右边缘时吸附，向左拖回可取消收起。
  const width = Math.round(startWidth + startX - event.clientX)
  dragWidth.value = width <= 40 ? 0 : Math.min(360, width)
}

const cancelResize = () => {
  pointerId = null
  dragWidth.value = null
}

const finishResize = event => {
  if (event.pointerId !== pointerId) return
  resize(event)
  if (dragWidth.value === 0) props.state.treeOpen = false
  else setWidth(dragWidth.value)
  cancelResize()
}

watch(() => props.active && props.state.treeOpen, visible => {
  if (!visible) cancelResize()
})
</script>

<style scoped>
.files-panel {
  position: absolute;
  inset: 0;
  display: flex;
  background: var(--surface);
}

.tree-panel {
  position: relative;
  flex: none;
  display: flex;
  flex-direction: column;
  max-width: 100%;
  border-left: 1px solid var(--line);
  background: var(--surface);
}

/* 缩至边缘时裁切目录内容，保留分隔线的指针捕获。 */
.resizing .tree-panel {
  overflow: clip;
  border-left: 0;
  box-shadow: inset 1px 0 var(--line);
}

.resizing .tree-panel :deep(.tree-bar),
.resizing .tree-panel :deep(.file-tree) {
  min-width: 180px;
}

.resizing,
.resizing :deep(*) {
  cursor: col-resize;
  user-select: none;
}

.tree-resize {
  position: absolute;
  z-index: 1;
  inset: 0 auto 0 -4px;
  width: 8px;
  cursor: col-resize;
  touch-action: none;
}

.tree-resize:hover::after,
.tree-resize:focus-visible::after,
.resizing .tree-resize::after {
  position: absolute;
  inset: 0 auto 0 3px;
  width: 2px;
  background: var(--soft);
  content: '';
}

.tree-backdrop {
  position: absolute;
  inset: 0;
  background: rgb(20 25 32 / 4%);
}

.narrow .tree-panel {
  position: absolute;
  inset: 0 0 0 auto;
  box-shadow: -6px 0 24px rgb(20 25 32 / 5%);
}
</style>
