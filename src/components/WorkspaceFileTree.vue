<template>
  <div class="tree-bar">
    <span>工作区</span>
    <button type="button" class="chat-header-btn" title="刷新" aria-label="刷新" @click="$emit('refresh')">
      <Icon name="refresh" />
    </button>
    <button type="button" class="chat-header-btn" title="隐藏目录" aria-label="隐藏目录" @click="$emit('hide')">
      <Icon name="panel-right" />
    </button>
  </div>
  <div
    ref="tree"
    class="file-tree"
    role="tree"
    aria-label="文件目录"
    @scroll="remember"
    @keydown.esc.stop="$emit('hide')"
  >
    <button
      v-for="(item, index) in rows"
      :key="item.path"
      type="button"
      role="treeitem"
      class="tree-item"
      :class="{ selected: item.path && item.path === state.selectedPath }"
      :tabindex="item.path === focusPath ? 0 : -1"
      :aria-level="item.depth + 1"
      :aria-expanded="item.directory ? state.expandedPaths.has(item.path) : undefined"
      :aria-selected="!!item.path && item.path === state.selectedPath"
      :aria-disabled="item.blocked"
      :style="{ paddingLeft: 4 + item.depth * 14 + 'px' }"
      :title="item.blocked ? item.name : fullPath(item.path)"
      @focus="focused = item.path"
      @click="activate(item)"
      @keydown="navigate($event, index)"
    >
      <Icon v-if="item.directory" class="arrow" :name="state.expandedPaths.has(item.path) ? 'chevron-down' : 'chevron-right'" />
      <span v-else class="arrow"></span>
      <Icon :name="item.icon" :class="item.icon" />
      <span class="item-name">{{ item.name }}</span>
    </button>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  state: Object,
  workspace: String,
  active: Boolean,
  revision: Number
})
const emit = defineEmits(['select', 'refresh', 'hide'])
const tree = ref(null)
const focused = ref('')
const children = reactive(new Map())
const pending = new Set()
let generation = 0
let restoring = false

const fullPath = path => [props.workspace, path].filter(Boolean).join('/').replaceAll('/', props.workspace.includes('\\') ? '\\' : '/')
const iconFor = item => {
  if (item.directory) return 'folder'
  if (/\.(md|mdx|txt|rst)$/i.test(item.name)) return 'book'
  if (/\.(png|jpe?g|gif|webp|ico)$/i.test(item.name)) return 'image'
  if (/\.(vue|[jt]sx?|mjs|cjs|json|css|html|py|go|rs|java|xml|yml|yaml)$/i.test(item.name)) return 'code'
  return 'file'
}

const rows = computed(() => {
  const name = props.workspace.split(/[\\/]/).filter(Boolean).pop() || props.workspace
  const result = [{ name, path: '', directory: true, depth: 0, icon: 'folder' }]
  const append = (parent, depth) => {
    if (!props.state.expandedPaths.has(parent)) return
    for (const item of children.get(parent) || []) {
      result.push({ ...item, depth, icon: iconFor(item) })
      if (item.directory) append(item.path, depth + 1)
    }
  }
  append('', 1)
  return result
})
const focusPath = computed(() => rows.value.some(row => row.path === focused.value) ? focused.value : '')

async function load(path, token) {
  if (!props.active || pending.has(path) || !props.state.expandedPaths.has(path)) return
  pending.add(path)
  try {
    const entries = await window.workspaceFiles.listDirectory({ workspace: props.workspace, relativePath: path })
    if (token !== generation) return
    const items = entries.map(entry => ({ ...entry, path: path ? path + '/' + entry.name : entry.name }))
    children.set(path, items)
    if (props.state.expandedPaths.has(path)) {
      await Promise.all(items.filter(item => item.directory && props.state.expandedPaths.has(item.path))
        .map(item => load(item.path, token)))
    }
  } catch (error) {
    if (token === generation) children.set(path, [{ name: error.message.replace(/^.*?Error: /, ''), blocked: true, path: path + '/:error' }])
  } finally {
    if (token === generation) pending.delete(path)
  }
}

function remember() {
  if (!restoring && tree.value?.clientHeight) props.state.treeScrollTop = tree.value.scrollTop
}

watch(() => [props.active, props.workspace, props.revision], async ([active]) => {
  const token = ++generation
  pending.clear()
  remember()
  restoring = true
  if (!active) {
    children.clear()
    return
  }
  await load('', token)
  await nextTick()
  if (token !== generation) return
  tree.value.scrollTop = props.state.treeScrollTop
  restoring = false
}, { immediate: true })

onBeforeUnmount(() => {
  generation++
  remember()
})

function activate(item) {
  if (item.blocked) return
  if (!item.directory) return emit('select', item.path)
  const expanded = props.state.expandedPaths
  if (expanded.has(item.path)) expanded.delete(item.path)
  else {
    expanded.add(item.path)
    void load(item.path, generation)
  }
}

function navigate(event, index) {
  const item = rows.value[index]
  const expanded = props.state.expandedPaths.has(item.path)
  let next = index
  switch (event.key) {
    case 'ArrowDown':
      next++
      break
    case 'ArrowUp':
      next--
      break
    case 'Home':
      next = 0
      break
    case 'End':
      next = rows.value.length - 1
      break
    case 'ArrowRight':
      if (item.directory && !expanded) activate(item)
      else if (rows.value[index + 1]?.depth > item.depth) next++
      break
    case 'ArrowLeft':
      if (item.directory && expanded) activate(item)
      else while (next > 0 && rows.value[next].depth >= item.depth) next--
      break
    default: return
  }
  event.preventDefault()
  tree.value.children[next]?.focus()
}
</script>

<style scoped>
.tree-bar {
  display: flex;
  align-items: center;
  flex: none;
  height: 44px;
  padding: 0 8px 0 16px;
  color: var(--muted);
  font-size: 12px;
}

.tree-bar span {
  flex: 1;
}

.file-tree {
  flex: 1;
  padding: 0 6px 12px;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}

.tree-item {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  height: 28px;
  padding-right: 8px;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  color: var(--text-secondary);
  font-size: 13px;
}

.tree-item:hover {
  background: var(--surface-subtle);
}

.tree-item.selected {
  background: var(--surface-hover);
  color: var(--text);
}

.tree-item[aria-disabled="true"] {
  color: var(--muted);
  cursor: default;
}

.tree-item .icon {
  width: 16px;
  height: 16px;
  color: var(--muted);
}

.tree-item .arrow {
  flex: none;
  width: 12px;
  height: 12px;
}

.tree-item .folder {
  color: #76859a;
}

.tree-item .code {
  color: #497f87;
}

.tree-item .book {
  color: #647eaf;
}

.tree-item .image {
  color: #9281ac;
}

.item-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
