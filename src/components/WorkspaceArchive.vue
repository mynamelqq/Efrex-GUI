<template>
  <div class="archive">
    <div class="archive-bar">
      <button v-if="folder && !query" class="chat-header-btn" title="上一级" aria-label="上一级" @click="up">
        <Icon name="chevron-left" />
      </button>
      <span v-if="folder && !query" class="archive-path" :title="folder">{{ folder }}</span>
      <span v-else>{{ query ? '搜索结果' : '压缩包' }}</span>
      <span class="archive-count">{{ rows.length }} 项</span>
    </div>
    <div v-if="!rows.length" class="archive-empty">{{ query ? '无匹配项' : '空目录' }}</div>
    <component
      :is="row.directory ? 'button' : 'div'"
      v-for="row in rows.slice(0, limit)"
      :key="row.path"
      class="archive-entry"
      :title="row.path"
      @click="row.directory && enter(row.path)"
    >
      <WorkspaceFileIcon :path="row.path" :directory="row.directory" />
      <span>{{ row.name }}</span>
      <Icon v-if="row.directory" name="chevron-right" />
    </component>
    <button v-if="rows.length > limit" class="archive-next" @click="limit += 200">显示更多</button>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import WorkspaceFileIcon from './WorkspaceFileIcon.vue'
import Icon from './Icon.vue'

const props = defineProps({ entries: Array, query: String })
const emit = defineEmits(['navigate'])
const folder = ref('')
const limit = ref(200)
const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
const rows = computed(() => {
  const result = new Map()
  const filter = props.query.trim().toLowerCase()
  for (const path of props.entries) {
    let name = path
    if (filter) {
      if (!path.toLowerCase().includes(filter)) continue
    } else {
      if (!path.startsWith(folder.value)) continue
      name = path.slice(folder.value.length)
      if (!name) continue
      const slash = name.indexOf('/')
      if (slash !== -1) name = name.slice(0, slash + 1)
    }
    const key = filter ? path : folder.value + name
    result.set(key, { path: key, name: name.replace(/\/$/, ''), directory: name.endsWith('/') })
  }
  return [...result.values()].sort((a, b) => Number(b.directory) - Number(a.directory) || collator.compare(a.name, b.name))
})

watch([folder, () => props.query], () => { limit.value = 200 })
function enter(path) {
  folder.value = path
  emit('navigate')
}
function up() {
  enter(folder.value.slice(0, folder.value.lastIndexOf('/', folder.value.length - 2) + 1))
}
</script>

<style scoped>
.archive {
  padding: 0 10px 16px;
  font-size: 13px;
}

.archive-bar,
.archive-entry {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  padding: 0 8px;
}

.archive-bar,
.archive-empty,
.archive-next {
  font-size: 12px;
  color: var(--muted);
}

.archive-count {
  margin-left: auto;
  white-space: nowrap;
}

.archive-entry,
.archive-next {
  width: 100%;
  background: transparent;
  border-radius: 7px;
}

.archive-entry {
  color: var(--text);
  text-align: left;
  font-size: inherit;
}

.archive-entry span,
.archive-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.archive-entry > .icon {
  margin-left: auto;
  color: var(--muted);
  width: 14px;
  height: 14px;
}

.archive button:hover {
  background: var(--surface-subtle);
}

.archive-empty,
.archive-next {
  padding: 12px;
  text-align: center;
}
</style>
