<template>
  <div class="code-viewer" :class="{ 'is-dim': dim }">
    <div v-if="rows.length" class="code-viewer-scroll">
      <div class="code-viewer-lines">
        <div v-for="row in rows" :key="row.lineNumber" class="code-viewer-row">
          <span v-if="showLineNumbers" class="code-viewer-gutter" aria-hidden="true">{{ row.lineNumber }}</span>
          <span class="code-viewer-content" v-html="row.html"></span>
        </div>
      </div>
    </div>
    <div v-else class="code-viewer-empty">(空内容)</div>
    <button
      v-if="omittedCount > 0"
      type="button"
      class="code-viewer-toggle"
      @click="expanded = !expanded"
    >
      {{ expanded ? '收起代码' : `展开其余 ${omittedCount} 行` }}
    </button>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import { highlightLines, normalizeLeadingTabs } from '../utils/codeHighlight.js'

const props = defineProps({
  code: { type: String, default: '' },
  filePath: { type: String, default: '' },
  startLine: { type: Number, default: 1 },
  maxLines: { type: Number, default: 0 },
  showLineNumbers: { type: Boolean, default: true },
  dim: { type: Boolean, default: false }
})

const expanded = ref(false)

const allRows = computed(() => {
  const normalized = String(props.code ?? '').replace(/\r\n/g, '\n')
  if (!normalized) return []
  const rawLines = normalized.split('\n')
  if (normalized.endsWith('\n')) rawLines.pop()
  const prepared = rawLines.map(normalizeLeadingTabs).join('\n')
  const highlighted = highlightLines(prepared, props.filePath)
  const baseLine = Math.max(1, Number(props.startLine) || 1)
  return highlighted.map((html, index) => ({
    lineNumber: baseLine + index,
    html: html || ' '
  }))
})

const omittedCount = computed(() => {
  if (!props.maxLines || props.maxLines <= 0) return 0
  return Math.max(0, allRows.value.length - props.maxLines)
})

const rows = computed(() => {
  if (expanded.value || omittedCount.value === 0) return allRows.value
  return allRows.value.slice(0, props.maxLines)
})
</script>

<style scoped>
/* 代码高亮容器：与 step-tool-details 保持统一柔和灰底，无多余外框 */
.code-viewer {
  overflow: hidden;
  border: 0;
  border-radius: 0;
  background: #f3f4f6;
}

.code-viewer.is-dim {
  opacity: 0.72;
}

.code-viewer-scroll {
  max-height: 360px;
  overflow: auto;
  overscroll-behavior: contain var(--tool-overscroll-y, contain);
  scrollbar-gutter: stable;
}

/* 浅色极简常驻滚动条 */
.code-viewer-scroll::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

.code-viewer-scroll::-webkit-scrollbar-track {
  background: transparent;
}

.code-viewer-scroll::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.16);
  background-clip: content-box;
}

.code-viewer-scroll::-webkit-scrollbar-thumb:hover {
  background: rgba(15, 23, 42, 0.3);
  background-clip: content-box;
}

.code-viewer-scroll::-webkit-scrollbar-corner {
  background: transparent;
}

.code-viewer-lines {
  display: table;
  min-width: 100%;
  padding: 6px 0;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.6;
}

.code-viewer-row {
  display: table-row;
}

/* 行号槽禁止选中，便于直接复制纯代码 */
.code-viewer-gutter {
  display: table-cell;
  min-width: 38px;
  padding: 0 10px;
  color: var(--soft);
  text-align: right;
  vertical-align: top;
  white-space: nowrap;
  user-select: none;
}

.code-viewer-content {
  display: table-cell;
  width: 100%;
  padding: 0 12px 0 4px;
  color: #24292f;
  white-space: pre;
  user-select: text;
}

.code-viewer-empty {
  padding: 10px 12px;
  color: var(--soft);
  font-family: var(--font-mono);
  font-size: 12px;
}

.code-viewer-toggle {
  display: block;
  width: 100%;
  padding: 6px 12px;
  border-top: 1px solid rgba(15, 23, 42, 0.05);
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  text-align: left;
  transition: background var(--duration-fast) var(--ease), color var(--duration-fast) var(--ease);
}

.code-viewer-toggle:hover {
  background: rgba(15, 23, 42, 0.04);
  color: var(--text);
}
</style>
