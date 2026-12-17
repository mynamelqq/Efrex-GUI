<template>
  <section ref="panel" class="office-preview" :class="{ presenting, slides: kind === 'pptx' }" tabindex="-1" @fullscreenchange="syncFullscreen">
    <header v-show="!presenting" class="office-toolbar">
      <button class="chat-header-btn" aria-label="更多选项" title="更多选项" :popovertarget="menuId">
        <Icon name="more" />
      </button>
      <div :id="menuId" ref="menu" class="office-menu" popover @click="menu.hidePopover()">
        <button @click="copyPath"><Icon name="copy" />复制路径</button>
        <button @click="reveal"><Icon name="folder" />在文件资源管理器中打开</button>
        <button @click="load"><Icon name="refresh" />刷新</button>
      </div>
      <span class="office-title" :title="path">{{ notice || path.split('/').pop() }}</span>
      <template v-if="ready">
        <button class="chat-header-btn" title="缩小" aria-label="缩小" :disabled="zoom <= 50" @click="zoom -= 25"><Icon name="minus" /></button>
        <button class="zoom-value" title="重置缩放" @click="zoom = 100">{{ zoom }}%</button>
        <button class="chat-header-btn" title="放大" aria-label="放大" :disabled="zoom >= 300" @click="zoom += 25"><Icon name="plus" /></button>
        <button class="chat-header-btn office-fullscreen" :title="fullscreenLabel" :aria-label="fullscreenLabel" @click="fullscreen">
          <Icon :name="kind === 'pptx' ? 'present' : 'maximize'" />
          <span v-if="kind === 'pptx'">演示</span>
        </button>
      </template>
      <slot />
    </header>
    <div v-if="error || !ready" class="office-status" role="status">{{ error || '读取中…' }}</div>
    <component
      :is="view"
      v-if="view && !error"
      :data="data"
      :delimiter="kind === 'tsv' ? '\t' : undefined"
      :active="active"
      :zoom="presenting ? 100 : zoom"
      :presenting="presenting"
      @ready="loaded"
      @error="failed"
      @exit="exit"
    />
    <button v-if="presenting && kind !== 'pptx'" class="chat-header-btn exit-office" title="退出全屏" aria-label="退出全屏" @click="exit">
      <Icon name="restore" />
    </button>
  </section>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, shallowRef, useId, watch } from 'vue'
import Icon from '../Icon.vue'

const props = defineProps({
  workspace: String,
  path: String,
  active: Boolean,
  initialData: [Uint8Array, String],
  previewKind: String
})
const loaders = {
  pptx: () => import('./PresentationViewer.vue'),
  csv: () => import('./WorkbookViewer.vue'),
  tsv: () => import('./WorkbookViewer.vue'),
  xlsx: () => import('./WorkbookViewer.vue'),
  docx: () => import('./DocumentViewer.vue')
}
const kind = props.previewKind || props.path.split('.').pop().toLowerCase()
const payload = { workspace: props.workspace, relativePath: props.path }
const fullscreenLabel = kind === 'pptx' ? '从当前页演示' : '全屏阅读'
const panel = ref(null)
const menu = ref(null)
const menuId = useId()
const notice = ref('')
const ready = ref(false)
const error = ref('')
const view = shallowRef(null)
const data = shallowRef(null)
const zoom = ref(100)
const presenting = ref(false)
let timer
let version = 0

function notify(text) {
  notice.value = text
  clearTimeout(timer)
  timer = setTimeout(() => { notice.value = '' }, 1600)
}

async function copyPath() {
  const separator = props.workspace.includes('\\') ? '\\' : '/'
  try {
    await navigator.clipboard.writeText([props.workspace.replace(/[\\/]$/, ''), props.path].join('/').replaceAll('/', separator))
    notify('已复制路径')
  } catch {
    notify('复制失败')
  }
}

async function reveal() {
  try {
    await window.workspaceFiles.reveal(payload)
  } catch {
    notify('无法定位文件')
  }
}

function loaded() {
  ready.value = true
  if (kind === 'pptx' && props.active && document.activeElement?.getAttribute('aria-controls') === panel.value.parentElement.id) {
    panel.value.focus({ preventScroll: true })
  }
}

function failed() {
  error.value = '无法预览此文档，请检查文件格式或加密状态'
  ready.value = false
  exit()
}

async function readDocument(firstLoad) {
  if (firstLoad && props.initialData != null) return props.initialData
  // 旧版主进程把 CSV 归为普通文本，直接使用两版都支持的文本接口。
  if (kind === 'csv') return window.workspaceFiles.readText(payload)
  const result = await window.workspaceFiles.preview(payload)
  if (result.kind !== kind) throw new Error('当前版本不支持此文档，请重启应用后重试')
  return result.data
}

async function load() {
  const token = ++version
  view.value = null
  ready.value = false
  error.value = ''
  try {
    const loader = loaders[kind]
    if (typeof loader !== 'function') throw new Error('暂不支持此文档格式')
    const content = await readDocument(token === 1)
    if (token !== version) return
    const component = await loader()
    if (token !== version) return
    data.value = content
    view.value = component.default
  } catch (reason) {
    if (token === version) error.value = reason.message.replace(/^.*?Error: /, '')
  }
}

function syncFullscreen() {
  presenting.value = document.fullscreenElement === panel.value
  if (presenting.value) panel.value.focus()
}

async function fullscreen() {
  try {
    await panel.value.requestFullscreen()
  } catch {
    notify('无法进入全屏')
  }
}

function exit() {
  if (panel.value && document.fullscreenElement === panel.value) document.exitFullscreen()
}

function shortcut(event) {
  if (!props.active || !ready.value) return
  if (event.key === 'Escape' && presenting.value) exit()
  if (event.key === 'F5' && kind === 'pptx') {
    event.preventDefault()
    if (!presenting.value) fullscreen()
  }
}

watch(() => props.active, active => {
  if (!active) {
    menu.value?.hidePopover()
    exit()
  }
})
onMounted(() => {
  window.addEventListener('keydown', shortcut)
  load()
})
onBeforeUnmount(() => {
  version++
  clearTimeout(timer)
  exit()
  window.removeEventListener('keydown', shortcut)
})
</script>

<style scoped>
.office-preview {
  container-type: inline-size;
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  background: #f8f8f8;
  color: var(--text);
  outline: none;
}

.office-toolbar {
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 7px 10px;
  font-size: 13px;
  background: var(--surface);
}

.office-toolbar > button:first-child {
  anchor-name: --office-menu;
}

.slides .office-toolbar {
  background: transparent;
  padding-top: 12px;
}

.slides .office-fullscreen {
  display: flex;
  width: auto;
  align-items: center;
  padding: 0 10px;
  gap: 6px;
  background: var(--surface);
  box-shadow: 0 1px 5px rgb(20 25 32 / 7%);
  border-radius: 16px;
  font-size: 13px;
}

@container (max-width: 340px) {
  .office-fullscreen span {
    display: none;
  }

  .office-toolbar {
    padding-inline: 4px;
    gap: 0;
  }
}

.office-title {
  flex: 1;
  min-width: 0;
  padding-right: 6px;
  text-overflow: ellipsis;
  white-space: nowrap;
  overflow: hidden;
}

.zoom-value {
  min-width: 44px;
  height: 30px;
  border-radius: 7px;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  color: var(--text-secondary);
  background: transparent;
}

.office-menu {
  position: fixed;
  position-anchor: --office-menu;
  inset: calc(anchor(bottom) + 4px) auto auto anchor(left);
  margin: 0;
  padding: 5px;
  border: none;
  border-radius: 12px;
  background: var(--surface);
  box-shadow: 0 4px 24px rgb(20 25 32 / 12%);
}

.office-menu button {
  display: flex;
  width: 100%;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: transparent;
  color: var(--text);
  font-size: 13px;
  border-radius: 7px;
}

.office-menu button:hover,
.zoom-value:hover {
  background: var(--surface-subtle);
}

.office-status {
  position: absolute;
  inset: 44px 0 0;
  display: grid;
  place-items: center;
  font-size: 13px;
  color: var(--muted);
  pointer-events: none;
}

.exit-office {
  position: absolute;
  top: 12px;
  right: 14px;
  background: var(--surface);
  box-shadow: 0 2px 10px rgb(20 25 32 / 10%);
}
</style>
