<template>
  <section class="file-preview" :class="{ wrap: state.wrap }">
    <div class="preview-bar">
      <span :title="state.selectedPath">{{ state.selectedPath.split('/').join(' / ') }}</span>
      <template v-if="state.selectedPath">
        <button type="button" class="chat-header-btn" :title="copyTitle" :aria-label="copyTitle" @click="copy">
          <Icon :name="copied ? 'check' : 'copy'" />
        </button>
        <button
          type="button"
          class="chat-header-btn"
          title="自动换行"
          aria-label="自动换行"
          :aria-pressed="state.wrap"
          @click="state.wrap = !state.wrap"
        >
          <Icon name="wrap-text" />
        </button>
      </template>
      <slot />
    </div>
    <div v-if="status || !state.selectedPath" class="preview-status" role="status">{{ status || '选择文件' }}</div>
    <div v-else ref="reader" class="reader" @scroll="remember">
      <pre v-if="plain">{{ text }}</pre>
      <HighlightedCode v-else :code="text" :file-path="state.selectedPath" />
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import HighlightedCode from './HighlightedCode.vue'
import Icon from './Icon.vue'

const props = defineProps({
  workspace: String,
  state: Object,
  active: Boolean,
  revision: Number
})
const reader = ref(null)
const status = ref('')
const text = ref('')
const copied = ref(false)
const copyTitle = computed(() => copied.value ? '已复制' : '复制相对路径')
const plain = computed(() => {
  if (text.value.length > 128 * 1024) return true
  const lines = text.value.split('\n', 3001)
  return lines.length > 3000 || lines.some(line => line.length > 4096)
})
let timer
let displayed = ''
let request = 0

const copy = async () => {
  await navigator.clipboard.writeText(props.state.selectedPath)
  copied.value = true
  clearTimeout(timer)
  timer = setTimeout(() => { copied.value = false }, 1400)
}

const remember = () => {
  const el = reader.value
  if (displayed && el?.clientHeight) {
    props.state.scrollPositions.set(displayed, { top: el.scrollTop, left: el.scrollLeft })
  }
}

watch(() => [props.active, props.workspace, props.state.selectedPath, props.revision], async ([active, workspace, relativePath]) => {
  const token = ++request
  remember()
  copied.value = false
  displayed = ''
  text.value = ''
  status.value = ''
  if (!active || !relativePath) return
  status.value = '读取中…'
  try {
    const result = await window.workspaceFiles.readText({ workspace, relativePath })
    if (token !== request) return
    text.value = result
    status.value = ''
    await nextTick()
    if (token !== request) return
    displayed = relativePath
    reader.value?.scrollTo(props.state.scrollPositions.get(relativePath) || { top: 0, left: 0 })
  } catch (error) {
    if (token === request) status.value = error.message.replace(/^.*?Error: /, '')
  }
}, { immediate: true })

onBeforeUnmount(() => {
  request++
  remember()
  clearTimeout(timer)
})
</script>

<style scoped>
.file-preview {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.preview-bar {
  display: flex;
  flex: none;
  gap: 4px;
  align-items: center;
  height: 44px;
  padding: 0 10px 0 16px;
  color: var(--text-secondary);
  font-size: 13px;
}

.preview-bar span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-bar [aria-pressed="true"] {
  background: var(--surface-subtle);
  color: var(--text);
}

.preview-status {
  display: grid;
  flex: 1;
  place-items: center;
  padding: 12px;
  color: var(--muted);
  font-size: 13px;
}

.reader {
  flex: 1;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  user-select: text;
}

.reader :deep(.code-viewer) {
  background: transparent;
  overflow: visible;
}

.reader :deep(.code-viewer-scroll) {
  max-height: none;
  overflow: visible;
  scrollbar-gutter: auto;
}

.reader pre,
.reader :deep(.code-viewer-lines) {
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.65;
}

.reader pre {
  margin: 0;
  padding: 6px 16px;
}

.wrap pre,
.wrap :deep(.code-viewer-content) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
