<template>
  <OfficePreview
    v-if="inlineOffice"
    :key="state.selectedPath"
    :preview-kind="kind"
    :workspace="workspace"
    :path="state.selectedPath"
    :active="active"
    :initial-data="binary"
    class="inline-office"
  >
    <slot />
  </OfficePreview>
  <section v-else class="file-preview" :class="{ wrap: state.wrap && isSource }">
    <div class="preview-bar">
      <WorkspaceFileIcon v-if="state.selectedPath" :path="state.selectedPath" />
      <span ref="pathBar" class="preview-path" :title="fullPath" @wheel="scrollPath">{{ state.selectedPath.split('/').join(' / ') }}</span>
      <template v-if="state.selectedPath">
        <button v-if="hasReadingMode" class="chat-header-btn" :title="modeTitle" :aria-label="modeTitle" @click="switchMode">
          <Icon :name="source ? 'book' : 'code'" />
        </button>
        <button
          v-if="isSource"
          type="button"
          class="chat-header-btn"
          title="自动换行"
          aria-label="自动换行"
          :aria-pressed="state.wrap"
          @click="state.wrap = !state.wrap"
        >
          <Icon name="wrap-text" />
        </button>
        <button ref="more" class="chat-header-btn preview-more" title="更多选项" aria-label="更多选项" :popovertarget="menuId">
          <Icon :name="copied ? 'check' : 'more'" />
        </button>
        <div :id="menuId" ref="menu" class="file-options" popover="auto" @click="menu.hidePopover()">
          <button :disabled="!searchable" @click="openSearch"><Icon name="search" />{{ kind === 'archive' ? '搜索压缩包' : '在文件中搜索' }}</button>
          <button @click="copy"><Icon name="copy" />复制路径</button>
          <button @click="reveal"><Icon name="folder" />在文件资源管理器中打开</button>
        </div>
      </template>
      <slot />
    </div>
    <WorkspaceFileSearch
      v-if="searching"
      ref="search"
      :reader="reader"
      :pdf="pdf"
      :archive="kind === 'archive'"
      @filter="filterArchive"
      @close="closeSearch"
    />
    <div v-if="notice" class="preview-notice" role="status">{{ notice }}</div>
    <div v-if="status || !state.selectedPath" class="preview-status" role="status">{{ status || '选择文件' }}</div>
    <div v-else ref="reader" class="reader" @scroll="remember">
      <WorkspaceArchive v-if="kind === 'archive'" :entries="binary" :query="archiveQuery" @navigate="closeSearch" />
      <WorkspaceFont v-else-if="kind === 'font'" :data="binary" @error="status = '无法加载此字体'" />
      <div v-else-if="kind === 'audio' || kind === 'video'" class="media-player">
        <WorkspaceFileIcon v-if="kind === 'audio'" :path="state.selectedPath" />
        <component
          :is="kind"
          ref="player"
          :src="binary"
          :aria-label="state.selectedPath"
          controls
          preload="metadata"
          playsinline
          @error="status = '播放失败，文件可能损坏或编码不受支持'"
        />
      </div>
      <WorkspacePdf
        v-else-if="kind === 'pdf'"
        ref="pdf"
        :data="binary"
        :position="state.scrollPositions.get(state.selectedPath)"
        @ready="pdfReady = true"
        @count="search?.setCount($event)"
        @position="savePdfPosition"
      />
      <img v-else-if="kind === 'image'" class="preview-image" :src="binary" :alt="state.selectedPath" @error="status = '无法预览此图片'" />
      <WorkspaceNotebook v-else-if="kind === 'notebook' && !source" :text="text" @fallback="source = true" />
      <MarkdownMessage v-else-if="!isSource" class="preview-markdown" :text="text" />
      <pre v-else-if="plain">{{ text }}</pre>
      <HighlightedCode v-else :code="text" :file-path="state.selectedPath" />
    </div>
  </section>
</template>

<script setup>
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import WorkspaceFileIcon from './WorkspaceFileIcon.vue'
import WorkspaceArchive from './WorkspaceArchive.vue'
import WorkspaceFont from './WorkspaceFont.vue'
import WorkspaceNotebook from './WorkspaceNotebook.vue'
import WorkspaceFileSearch from './WorkspaceFileSearch.vue'
import MarkdownMessage from './MarkdownMessage.vue'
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
const WorkspacePdf = defineAsyncComponent(() => import('./WorkspacePdf.vue'))
const OfficePreview = defineAsyncComponent(() => import('./office/OfficePreview.vue'))
const kind = ref('')
const inlineOffice = computed(() => ['docx', 'xlsx', 'tsv'].includes(kind.value))
const hasReadingMode = computed(() => ['markdown', 'notebook'].includes(kind.value))
const binary = shallowRef(null)
const player = ref(null)
const archiveQuery = ref('')
const pdf = ref(null)
const pdfReady = ref(false)
const source = ref(false)
const isSource = computed(() => kind.value === 'text' || source.value)
const modeTitle = computed(() => source.value ? '阅读模式' : '查看源码')
const searchable = computed(() => !status.value && (pdfReady.value || hasReadingMode.value || ['text', 'archive'].includes(kind.value)))
const searching = ref(false)
const search = ref(null)
const menu = ref(null)
const more = ref(null)
const pathBar = ref(null)
const menuId = useId()
const notice = ref('')
const fullPath = computed(() => [props.workspace?.replace(/[\\/]$/, ''), props.state.selectedPath]
  .join('/').replaceAll('/', props.workspace?.includes('\\') ? '\\' : '/'))
const savePdfPosition = computed(() => {
  const { selectedPath, scrollPositions } = props.state
  return position => scrollPositions.set(selectedPath, position)
})
const plain = computed(() => {
  if (text.value.length > 128 * 1024) return true
  const lines = text.value.split('\n', 3001)
  return lines.length > 3000 || lines.some(line => line.length > 4096)
})
let timer
let displayed = ''
let request = 0

function scrollPath(event) {
  const el = pathBar.value
  if (!event.deltaX && el.scrollWidth > el.clientWidth) {
    event.preventDefault()
    el.scrollLeft += event.deltaY
  }
}

function feedback(message = '') {
  notice.value = message
  copied.value = !message
  clearTimeout(timer)
  timer = setTimeout(() => {
    copied.value = false
    notice.value = ''
  }, 1800)
}

async function copy() {
  try {
    await navigator.clipboard.writeText(fullPath.value)
    feedback()
  } catch {
    feedback('复制失败')
  }
}

async function reveal() {
  try {
    await window.workspaceFiles.reveal({ workspace: props.workspace, relativePath: props.state.selectedPath })
  } catch {
    feedback('无法定位文件，请刷新目录')
  }
}

async function openSearch() {
  menu.value?.hidePopover()
  searching.value = true
  await nextTick()
  search.value?.focus()
}

function filterArchive(query) {
  archiveQuery.value = query
  reader.value?.scrollTo(0, 0)
}

function closeSearch() {
  if (kind.value === 'archive') filterArchive('')
  searching.value = false
  more.value?.focus()
}

function switchMode() {
  searching.value = false
  source.value = !source.value
  reader.value.scrollTo(0, 0)
}

function shortcut(event) {
  if (!props.active || !searchable.value || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'f') return
  if (event.target.closest('textarea, [contenteditable=true], input') && !event.target.closest('.file-search')) return
  event.preventDefault()
  openSearch()
}
onMounted(() => window.addEventListener('keydown', shortcut))

const remember = () => {
  const el = reader.value
  if (kind.value !== 'pdf' && displayed && el?.clientHeight) {
    props.state.scrollPositions.set(displayed, { top: el.scrollTop, left: el.scrollLeft })
  }
}

watch(() => [props.active, props.workspace, props.state.selectedPath, props.revision], async ([active, workspace, relativePath, revision], previous) => {
  if (inlineOffice.value && workspace === previous?.[1] &&
      relativePath === previous[2] && revision === previous[3]) return
  const token = ++request
  player.value?.pause()
  archiveQuery.value = ''
  remember()
  menu.value?.hidePopover()
  searching.value = false
  source.value = false
  kind.value = ''
  binary.value = null
  pdfReady.value = false
  notice.value = ''
  copied.value = false
  displayed = ''
  text.value = ''
  status.value = ''
  if (!active || !relativePath) return
  status.value = '读取中…'
  try {
    await nextTick()
    if (token !== request) return
    if (pathBar.value) pathBar.value.scrollLeft = pathBar.value.scrollWidth
    const result = await window.workspaceFiles.preview({ workspace, relativePath })
    if (token !== request) return
    kind.value = result.kind
    // 大型 Markdown 文件默认显示源码，避免打开时创建大量 DOM 节点。
    source.value = result.kind === 'markdown' && result.data.length > 512 * 1024
    if (result.kind === 'text' || hasReadingMode.value) text.value = result.data
    else binary.value = result.data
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
  player.value?.pause()
  window.removeEventListener('keydown', shortcut)
  request++
  remember()
  clearTimeout(timer)
})
</script>

<style scoped>
.inline-office.office-preview {
  position: relative;
  flex: 1;
  min-width: 0;
}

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

.preview-path {
  flex: 1;
  overflow-x: auto;
  scrollbar-width: none;
  white-space: nowrap;
}

.preview-more {
  anchor-name: --preview-menu;
}

.file-options {
  position: fixed;
  position-anchor: --preview-menu;
  inset: calc(anchor(bottom) + 4px) anchor(right) auto auto;
  margin: 0;
  padding: 5px;
  border: 0;
  border-radius: 12px;
  background: var(--surface);
  box-shadow: 0 4px 24px rgb(20 25 32 / 12%), 0 1px 4px rgb(20 25 32 / 6%);
}

.file-options button {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 12px;
  border-radius: 7px;
  background: transparent;
  color: var(--text);
  font-size: 13px;
}

.file-options button:hover:enabled {
  background: var(--surface-subtle);
}

.file-options button:disabled {
  opacity: 0.45;
}

.file-options .icon {
  width: 16px;
  height: 16px;
  color: var(--text-secondary);
}

.preview-notice {
  padding: 4px 16px;
  color: var(--muted);
  font-size: 12px;
}

.preview-image {
  display: block;
  max-width: 100%;
  margin: 0 auto;
}

.media-player {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  gap: 20px;
  padding: 12px;
}

.media-player video {
  width: 100%;
  max-height: 100%;
  border-radius: 10px;
  background: #171717;
}

.media-player audio {
  width: min(100%, 420px);
}

.media-player .file-icon {
  width: 56px;
  height: 56px;
}

.preview-markdown {
  padding: 10px 20px 32px;
  line-height: 1.65;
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
  position: relative;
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

.reader > pre,
.reader :deep(.code-viewer-lines) {
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.65;
}

.reader > pre {
  margin: 0;
  padding: 6px 16px;
}

.wrap pre,
.wrap :deep(.code-viewer-content) {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
