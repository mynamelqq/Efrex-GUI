<template>
  <div class="structured-diff" :class="{ 'is-dim': dim }">
    <div v-if="renderedHunks.length" class="structured-diff-scroll">
      <div class="structured-diff-table">
        <template v-for="(hunk, hunkIdx) in renderedHunks" :key="hunk.key">
          <div v-if="showHunkHeader(hunk)" class="diff-row is-hunk-header" aria-hidden="true">
            <span class="diff-gutter"></span>
            <span class="diff-sigil"></span>
            <span class="diff-code">{{ hunk.header }}</span>
          </div>
          <div v-else-if="hunkIdx > 0" class="diff-row is-separator" aria-hidden="true">
            <span class="diff-gutter">···</span>
            <span class="diff-sigil"></span>
            <span class="diff-code"></span>
          </div>
          <div
            v-for="row in hunk.rows"
            :key="row.key"
            class="diff-row"
            :class="`is-${row.type}`"
          >
            <span class="diff-gutter" aria-hidden="true">{{ row.lineNumber }}</span>
            <span class="diff-sigil" aria-hidden="true">{{ row.sigil }}</span>
            <span class="diff-code" v-html="row.html"></span>
          </div>
        </template>
      </div>
    </div>
    <div v-else class="structured-diff-empty">(无变更内容)</div>
    <button
      v-if="omittedCount > 0"
      type="button"
      class="structured-diff-toggle"
      @click="expanded = !expanded"
    >
      {{ expanded ? '收起变更' : `展开其余 ${omittedCount} 行` }}
    </button>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { buildHunkRows, truncateHunks } from '../utils/structuredDiff.js'

const props = defineProps({
  hunks: { type: Array, default: () => [] },
  filePath: { type: String, default: '' },
  dim: { type: Boolean, default: false },
  maxLines: { type: Number, default: 50 },
  showHunkHeaders: { type: Boolean, default: false }
})

const expanded = ref(false)

const truncatedState = computed(() => truncateHunks(props.hunks, props.maxLines))
const omittedCount = computed(() => truncatedState.value.omitted)

const visibleHunks = computed(() => (
  expanded.value || omittedCount.value === 0
    ? (props.hunks || [])
    : truncatedState.value.hunks
))

const formatHunkHeader = (hunk, rows) => {
  const changed = rows.filter(row => row.type !== 'nochange' && Number.isFinite(row.lineNumber))
  const pool = changed.length ? changed : rows.filter(row => Number.isFinite(row.lineNumber))
  if (!pool.length) {
    const start = hunk.newStart || hunk.oldStart || 1
    return `@@ ${start} @@`
  }
  const minLine = Math.min(...pool.map(row => row.lineNumber))
  const maxLine = Math.max(...pool.map(row => row.lineNumber))
  return minLine === maxLine ? `@@ ${minLine} @@` : `@@ ${minLine}–${maxLine} @@`
}

const renderedHunks = computed(() => (
  visibleHunks.value
    .map((hunk, index) => {
      const rows = buildHunkRows(hunk, props.filePath, index)
      return {
        key: `${hunk.oldStart ?? 0}-${hunk.newStart ?? 0}-${index}`,
        header: formatHunkHeader(hunk, rows),
        rows
      }
    })
    .filter(hunk => hunk.rows.length > 0)
))

const showHunkHeader = hunk => (
  Boolean(hunk.header) && (props.showHunkHeaders || renderedHunks.value.length > 1)
)
</script>

<style scoped>
/* 结构化 Diff 容器：浅色无重边框的极简代码卡片 */
.structured-diff {
  display: flex;
  min-height: 0;
  flex-direction: column;
  overflow: hidden;
  border: 1px solid rgba(15, 23, 42, 0.06);
  border-radius: 8px;
  background: #ffffff;
}

.structured-diff.is-dim {
  opacity: 0.72;
}

.structured-diff-scroll {
  min-height: 0;
  max-height: 360px;
  flex: 1 1 auto;
  overflow: auto;
  overscroll-behavior: contain var(--tool-overscroll-y, contain);
  scrollbar-gutter: stable;
}

/* 浅色极简常驻滚动条，方便滚轮与拖拽浏览长 Diff */
.structured-diff-scroll::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.structured-diff-scroll::-webkit-scrollbar-track {
  background: transparent;
}

.structured-diff-scroll::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.16);
  background-clip: content-box;
}

.structured-diff-scroll::-webkit-scrollbar-thumb:hover {
  background: rgba(15, 23, 42, 0.3);
  background-clip: content-box;
}

.structured-diff-scroll::-webkit-scrollbar-corner {
  background: transparent;
}

.structured-diff-table {
  display: table;
  min-width: 100%;
  padding: 4px 0;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.62;
}

.diff-row {
  display: table-row;
}

/* 行号与 +/- 标记禁止选中，保证复制代码干净 */
.diff-gutter {
  display: table-cell;
  min-width: 38px;
  padding: 0 8px 0 10px;
  color: var(--soft);
  text-align: right;
  vertical-align: top;
  white-space: nowrap;
  user-select: none;
}

.diff-sigil {
  display: table-cell;
  width: 18px;
  padding: 0 4px;
  color: var(--soft);
  text-align: center;
  vertical-align: top;
  white-space: nowrap;
  user-select: none;
}

.diff-code {
  display: table-cell;
  width: 100%;
  padding: 0 12px 0 4px;
  color: #24292f;
  white-space: pre;
  user-select: text;
}

/* 新增行配色：轻盈柔和的浅绿与左侧细强调线 */
.diff-row.is-add {
  background: #e8f6ec;
}

.diff-row.is-add .diff-gutter {
  background: #daf0e0;
  box-shadow: inset 2px 0 0 #52b77a;
  color: #2e8b57;
}

.diff-row.is-add .diff-sigil {
  background: #daf0e0;
  color: #2e8b57;
  font-weight: 600;
}

/* 删除行配色：轻盈柔和的浅红与左侧细强调线 */
.diff-row.is-remove {
  background: #fcecef;
}

.diff-row.is-remove .diff-gutter {
  background: #f8dce0;
  box-shadow: inset 2px 0 0 #e07070;
  color: #d05252;
}

.diff-row.is-remove .diff-sigil {
  background: #f8dce0;
  color: #d05252;
  font-weight: 600;
}

/* 上下文未变更行 */
.diff-row.is-nochange {
  background: transparent;
}

/* 多个 hunk 之间的省略分隔行与行号范围头 */
.diff-row.is-separator,
.diff-row.is-hunk-header {
  background: #f8f9fa;
}

.diff-row.is-separator .diff-gutter {
  padding-top: 2px;
  padding-bottom: 2px;
  color: var(--soft);
  letter-spacing: 1px;
}

.diff-row.is-hunk-header .diff-gutter,
.diff-row.is-hunk-header .diff-sigil,
.diff-row.is-hunk-header .diff-code {
  padding-top: 3px;
  padding-bottom: 3px;
  color: #7c8490;
  font-size: 11px;
  user-select: none;
}

/* 词级差异高亮 */
.diff-code :deep(.diff-word-added) {
  border-radius: 3px;
  background: #bfe9cb;
  color: inherit;
}

.diff-code :deep(.diff-word-removed) {
  border-radius: 3px;
  background: #f4c2c7;
  color: inherit;
}

.structured-diff-empty {
  padding: 10px 12px;
  color: var(--soft);
  font-family: var(--font-mono);
  font-size: 12px;
}

.structured-diff-toggle {
  display: block;
  width: 100%;
  padding: 6px 12px;
  border-top: 1px solid rgba(15, 23, 42, 0.06);
  background: #fafafb;
  color: var(--muted);
  font-size: 12px;
  text-align: left;
  transition: background var(--duration-fast) var(--ease), color var(--duration-fast) var(--ease);
}

.structured-diff-toggle:hover {
  background: #f2f3f5;
  color: var(--text);
}
</style>
