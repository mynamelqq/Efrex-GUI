<template>
  <div class="step-tool file-diff-group" :class="{ expanded }">
    <button
      type="button"
      class="step-tool-row"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <Icon name="file" />
      <span class="file-group-summary" :class="{ running: isRunning }" :title="fullTitle">
        <span class="file-group-name">{{ pathParts.fileName || filePath }}</span>
        <span class="file-group-meta">{{ metaText }}</span>
      </span>
      <span v-if="stats.additions || stats.removals" class="step-tool-diff-stats">
        <span v-if="stats.additions" class="is-added">+{{ stats.additions }}</span>
        <span v-if="stats.removals" class="is-removed">-{{ stats.removals }}</span>
      </span>
      <span v-if="isRunning" class="step-tool-status">执行中</span>
      <Icon name="chevron-right" class="step-tool-chevron" />
    </button>
    <div class="accordion-panel" :class="{ 'is-open': expanded }" :aria-hidden="!expanded">
      <div class="accordion-inner">
        <div class="step-tool-details-wrap">
          <div class="step-tool-details is-diff-card">
            <div class="step-tool-detail-header">
              <div class="file-group-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  class="file-group-tab"
                  :class="{ 'is-active': activeTab === 'diff' }"
                  :aria-selected="activeTab === 'diff'"
                  @click="activeTab = 'diff'"
                >
                  合并变更
                </button>
                <button
                  type="button"
                  role="tab"
                  class="file-group-tab"
                  :class="{ 'is-active': activeTab === 'history' }"
                  :aria-selected="activeTab === 'history'"
                  @click="activeTab = 'history'"
                >
                  编辑明细 · {{ tools.length }}
                </button>
              </div>
              <button
                v-if="aggregated.finalContent != null"
                type="button"
                class="step-tool-copy"
                :aria-label="copied ? '已复制' : '复制最终内容'"
                :title="copied ? '已复制' : '复制最终内容'"
                @click="copyFinalContent"
              >
                <Icon :name="copied ? 'check' : 'copy'" />
              </button>
            </div>
            <div v-if="activeTab === 'diff'" class="file-group-diff-body">
              <StructuredDiff
                v-if="aggregated.hunks.length"
                class="file-group-structured-diff"
                :hunks="aggregated.hunks"
                :file-path="filePath"
                :dim="isRunning"
                :max-lines="80"
                :show-hunk-headers="true"
              />
              <div v-else class="file-group-empty">
                {{ aggregated.isNetDiff ? '文件内容无净变更' : '暂无可展示的变更' }}
              </div>
            </div>
            <div v-else class="file-group-history">
              <ToolCallCard
                v-for="(tool, index) in tools"
                :key="tool.id || index"
                :tool="tool"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import StructuredDiff from './StructuredDiff.vue'
import ToolCallCard from './ToolCallCard.vue'
import { computeAggregatedFileDiff, splitDisplayPath } from '../utils/fileDiffAggregate.js'

const props = defineProps({
  filePath: { type: String, required: true },
  tools: { type: Array, required: true }
})

const expanded = ref(false)
const activeTab = ref('diff')
const copied = ref(false)

const pathParts = computed(() => splitDisplayPath(props.filePath))
const isRunning = computed(() => props.tools.some(tool => tool.status === 'running'))
const aggregated = computed(() => computeAggregatedFileDiff(props.tools, props.filePath))
const stats = computed(() => aggregated.value.stats)

const metaText = computed(() => {
  const countLabel = aggregated.value.deleted ? '已删除' : `${props.tools.length} 次编辑`
  return pathParts.value.dirPath ? `${pathParts.value.dirPath} · ${countLabel}` : countLabel
})

const fullTitle = computed(() => `${props.filePath} · ${props.tools.length} 次编辑`)

const copyFinalContent = async () => {
  if (aggregated.value.finalContent == null) return
  try {
    await navigator.clipboard.writeText(String(aggregated.value.finalContent))
    copied.value = true
    setTimeout(() => { copied.value = false }, 1500)
  } catch {
    copied.value = false
  }
}
</script>

<style scoped>
/* 聚合文件摘要行 */
.file-group-summary {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: baseline;
  gap: 8px;
  overflow: hidden;
  white-space: nowrap;
}

.file-group-name {
  flex: none;
  color: var(--text-secondary);
  font-weight: 500;
}

.file-group-meta {
  min-width: 0;
  overflow: hidden;
  color: var(--soft);
  font-size: 12.5px;
  text-overflow: ellipsis;
}

.step-tool-diff-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
}

.step-tool-diff-stats .is-added {
  color: #2e8b57;
  font-weight: 600;
}

.step-tool-diff-stats .is-removed {
  color: #d05252;
  font-weight: 600;
}

/* 聚合详情卡片 */
.step-tool-details.is-diff-card {
  display: flex;
  max-height: 480px;
  flex-direction: column;
  overflow: hidden;
}

/* 合并变更 / 编辑明细 极简切换条 */
.file-group-tabs {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 7px;
  background: #eceef1;
}

.file-group-tab {
  padding: 3px 9px;
  border-radius: 5px;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.4;
  transition: background var(--duration-fast) var(--ease), color var(--duration-fast) var(--ease);
}

.file-group-tab:hover {
  color: var(--text);
}

.file-group-tab.is-active {
  background: #ffffff;
  color: var(--text);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
}

.file-group-diff-body {
  display: flex;
  min-height: 0;
  margin-top: 8px;
  flex-direction: column;
}

.file-group-structured-diff {
  min-height: 0;
}

.file-group-empty {
  padding: 12px;
  border: 1px solid rgba(15, 23, 42, 0.06);
  border-radius: 8px;
  background: #ffffff;
  color: var(--soft);
  font-size: 12.5px;
}

/* 二级编辑明细列表 */
.file-group-history {
  min-height: 0;
  margin-top: 8px;
  padding: 4px 6px;
  overflow-y: auto;
  overscroll-behavior-x: contain;
  border: 1px solid rgba(15, 23, 42, 0.06);
  border-radius: 8px;
  background: #ffffff;
}

.file-group-history::-webkit-scrollbar {
  width: 7px;
}

.file-group-history::-webkit-scrollbar-track {
  background: transparent;
}

.file-group-history::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.16);
  background-clip: content-box;
}

.file-group-history::-webkit-scrollbar-thumb:hover {
  background: rgba(15, 23, 42, 0.3);
  background-clip: content-box;
}
</style>
