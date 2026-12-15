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
      :tabindex="item.path === focusPath ? 0 : -1"
      :aria-level="item.depth + 1"
      :aria-expanded="item.expanded"
      :aria-selected="!!item.path && item.path === state.selectedPath"
      :aria-disabled="item.blocked"
      :aria-label="item.name"
      :style="{ '--depth': item.depth }"
      :title="item.blocked ? item.name : fullPath(item.path)"
      @focus="focused = item.path"
      @click="activate(item)"
      @keydown="navigate($event, index)"
    >
      <Icon v-if="item.directory" class="arrow" name="chevron-right" />
      <WorkspaceFileIcon :path="item.path" :directory="item.directory" :expanded="item.expanded" />
      <span class="item-name">
        <span class="item-prefix">{{ item.prefix }}</span>
        <span v-if="item.suffix" class="item-suffix">{{ item.suffix }}</span>
      </span>
    </button>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from 'vue'
import Icon from './Icon.vue'
import WorkspaceFileIcon from './WorkspaceFileIcon.vue'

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

// 省略长文件名的中间部分，保留末尾的短词和扩展名。
function splitName({ name, directory, blocked }) {
  const dot = name.lastIndexOf('.')
  if (directory || blocked || dot <= 0) return { prefix: name }
  const stem = name.slice(0, dot)
  const tail = stem.length > 6 && name.length - dot <= 5
    ? stem.match(/[A-Z][a-z]{1,3}$|[a-zA-Z0-9]{1,3}$|\p{Script=Han}{1,2}$/u)?.[0]
    : ''
  const split = dot - (tail?.length || 0)
  return { prefix: name.slice(0, split), suffix: name.slice(split) }
}

const rows = computed(() => {
  const name = props.workspace.split(/[\\/]/).filter(Boolean).pop() || props.workspace
  const result = []
  const append = (item, depth) => {
    const expanded = item.directory ? props.state.expandedPaths.has(item.path) : undefined
    result.push({ ...item, ...splitName(item), depth, expanded })
    if (!expanded) return
    for (const child of children.get(item.path) || []) append(child, depth + 1)
  }
  append({ name, path: '', directory: true }, 0)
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
  padding: 0 10px 0 16px;
  color: var(--text-secondary);
  font-size: 13px;
}

.tree-bar span {
  flex: 1;
  font-weight: 500;
}

.file-tree {
  flex: 1;
  padding: 0 7px 12px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
  container-type: inline-size;
}

.tree-item {
  --step: 16px;
  /* 缩进保留整级，窄面板和深目录也要留出文件名空间。 */
  --indent: clamp(0px, var(--depth) * var(--step), round(down, 100% - 118px, var(--step)));
  display: grid;
  grid-template-columns: var(--indent) 16px 25px minmax(0, 1fr);
  align-items: center;
  width: 100%;
  height: 28px;
  padding: 0 8px 0 3px;
  border-radius: 7px;
  background: transparent;
  text-align: left;
  color: var(--text);
  font-size: var(--font-size-ui);
  line-height: 20px;
}

@container (max-width: 200px) {
  .tree-item {
    --step: 12px;
  }
}

.tree-item[aria-level="1"] {
  height: 32px;
  font-weight: 600;
}

.tree-item[aria-selected="false"]:hover:not([aria-disabled="true"]) {
  background-color: var(--surface-subtle);
}

.tree-item[aria-selected="true"] {
  background-color: var(--surface-hover);
}

.tree-item[aria-disabled="true"] {
  color: var(--muted);
  cursor: default;
}

.tree-item .arrow {
  grid-column: 2;
  width: 14px;
  height: 14px;
  justify-self: center;
  color: var(--muted);
  stroke-width: 2;
}

.tree-item[aria-expanded="true"] .arrow {
  transform: rotate(90deg);
}

@media (prefers-reduced-motion: no-preference) {
  .tree-item .arrow {
    transition: transform 140ms var(--ease);
  }
}

.file-icon {
  grid-column: 3;
}

.item-name {
  display: flex;
  min-width: 0;
  white-space: nowrap;
}

.item-prefix,
.item-suffix {
  overflow: hidden;
  text-overflow: ellipsis;
}

.item-suffix {
  flex: none;
  max-width: calc(100% - 18px);
}
</style>
