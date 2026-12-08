<template>
  <div class="tool-activity-group">
    <button type="button" class="tool-activity-toggle" :aria-expanded="expanded" @click="expanded = !expanded">
      <Icon :name="groupIcon" />
      <span class="tool-activity-summary">{{ summary }}</span>
      <span v-if="totalDiffStats.additions || totalDiffStats.removals" class="tool-activity-diff-stats">
        <span v-if="totalDiffStats.additions" class="is-added">+{{ totalDiffStats.additions }}</span>
        <span v-if="totalDiffStats.removals" class="is-removed">-{{ totalDiffStats.removals }}</span>
      </span>
      <Icon name="chevron-right" class="tool-activity-chevron" :class="{ expanded }" />
    </button>
    <div class="accordion-panel" :class="{ 'is-open': expanded }" :aria-hidden="!expanded">
      <div class="accordion-inner">
        <div class="tool-activity-list">
          <template v-for="entry in displayEntries" :key="entry.key">
            <FileDiffGroupCard
              v-if="entry.type === 'file-group'"
              :file-path="entry.filePath"
              :tools="entry.tools"
            />
            <ToolCallCard v-else :tool="entry.tool" />
          </template>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import FileDiffGroupCard from './FileDiffGroupCard.vue'
import Icon from './Icon.vue'
import ToolCallCard from './ToolCallCard.vue'
import {
  computeAggregatedFileDiff,
  getFileToolKind,
  getToolFilePath,
  groupToolsForDisplay,
  normalizeFileKey
} from '../utils/fileDiffAggregate.js'

const props = defineProps({ tools: { type: Array, required: true } })
const expanded = ref(false)

const kind = tool => {
  const name = String(tool.name || '').toLowerCase()
  if (/toolsearch|discoverskills|skill/.test(name)) return 'load'
  if (/websearch|webfetch|search_web|fetch/.test(name)) return 'search'
  if (/edit|write|notebook/.test(name)) return 'edit'
  if (/read|glob|grep|ls|list/.test(name)) return 'read'
  if (/powershell|bash|shell|exec|terminal/.test(name)) return 'command'
  return 'other'
}

const actionLabels = {
  load: '加载工具',
  read: '读取文件',
  search: '搜索网页',
  edit: '编辑文件',
  command: '运行命令',
  other: '调用工具'
}

const categories = computed(() => [...new Set(props.tools.map(kind))])

const displayEntries = computed(() => groupToolsForDisplay(props.tools))

const editedFiles = computed(() => {
  const map = new Map()
  for (const tool of props.tools) {
    if (!getFileToolKind(tool)) continue
    const filePath = getToolFilePath(tool)
    if (!filePath) continue
    const key = normalizeFileKey(filePath)
    let bucket = map.get(key)
    if (!bucket) {
      bucket = { filePath, tools: [] }
      map.set(key, bucket)
    }
    bucket.tools.push(tool)
  }
  return [...map.values()]
})

const totalDiffStats = computed(() => {
  let additions = 0
  let removals = 0
  for (const file of editedFiles.value) {
    const { stats } = computeAggregatedFileDiff(file.tools, file.filePath)
    additions += stats.additions
    removals += stats.removals
  }
  return { additions, removals }
})

const groupIcon = computed(() => {
  const list = categories.value
  if (list.includes('edit')) return 'pencil'
  if (list.includes('read')) return 'book'
  if (list.includes('search')) return 'search'
  if (list.includes('load')) return 'wrench'
  if (list.includes('command')) return 'terminal'
  return 'wrench'
})

const joinActions = items => (
  items.length <= 1
    ? (items[0] || '')
    : `${items.slice(0, -1).join('、')}并${items[items.length - 1]}`
)

const summary = computed(() => {
  const running = props.tools.some(tool => tool.status === 'running')
  if (categories.value.length === 1 && categories.value[0] === 'edit' && editedFiles.value.length > 0) {
    return `${running ? '正在编辑' : '已编辑'} ${editedFiles.value.length} 个文件${running ? '…' : ''}`
  }
  const actions = joinActions(categories.value.map(item => actionLabels[item]))
  return `${running ? '正在' : '已'}${actions}${running ? '…' : ''}`
})
</script>

<style scoped>
/* 分组标题与净变更统计对齐 */
.tool-activity-summary {
  min-width: 0;
}

.tool-activity-diff-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
}

.tool-activity-diff-stats .is-added {
  color: #2e8b57;
  font-weight: 600;
}

.tool-activity-diff-stats .is-removed {
  color: #d05252;
  font-weight: 600;
}
</style>
