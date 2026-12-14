<template>
  <div class="tool-activity-group">
    <button
      type="button"
      class="tool-activity-toggle"
      :class="{ running: isRunning }"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <Icon :name="groupIcon" />
      <span class="tool-activity-summary" :title="summary">{{ summary }}</span>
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
import {
  buildToolActivitySummary,
  getToolGroupIcon
} from '../utils/toolActivitySummary.js'

const props = defineProps({ tools: { type: Array, required: true } })
const expanded = ref(false)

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

const isRunning = computed(() => props.tools.some(tool => tool.status === 'running'))
const groupIcon = computed(() => getToolGroupIcon(props.tools))
const summary = computed(() => buildToolActivitySummary(props.tools))
</script>

<style scoped>
/* 分组标题单行截断，与净变更统计和展开箭头对齐 */
.tool-activity-summary {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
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
