<template>
  <div class="sidebar-changes" tabindex="-1" @keydown="handlePanelKeydown">
    <div class="changes-toolbar">
      <div ref="scopeMenuRef" class="changes-scope">
        <div
          class="changes-scope-pill"
          :class="{ 'is-open': scopeMenuOpen, 'is-interactive': hasMultipleScopes, 'is-disabled': !turns.length }"
        >
          <button
            type="button"
            class="changes-scope-trigger"
            :aria-expanded="hasMultipleScopes ? scopeMenuOpen : undefined"
            :disabled="!turns.length"
            :title="activeScopeTitle"
            @click="toggleScopeMenu"
          >
            <span v-if="activeScopeTag" class="changes-scope-tag">{{ activeScopeTag }}</span>
            <span class="changes-scope-label">{{ activeScopeLabel }}</span>
            <span v-if="activeSummary.files.length" class="changes-scope-files">
              ({{ activeSummary.files.length }})
            </span>
            <span
              v-if="activeSummary.totalAdditions || activeSummary.totalRemovals"
              class="changes-stats"
            >
              <span v-if="activeSummary.totalAdditions" class="is-added">+{{ activeSummary.totalAdditions }}</span>
              <span v-if="activeSummary.totalRemovals" class="is-removed">-{{ activeSummary.totalRemovals }}</span>
            </span>
            <Icon v-if="hasMultipleScopes" name="chevron-down" class="changes-scope-chevron" />
          </button>
          <button
            v-if="canClearTurnFilter"
            type="button"
            class="changes-scope-clear"
            title="查看全部轮次变更"
            aria-label="查看全部轮次变更"
            @click.stop="selectScope('all')"
          >
            <Icon name="close" />
          </button>
        </div>

        <div v-if="scopeMenuOpen && hasMultipleScopes" class="changes-scope-menu" role="menu">
          <button
            v-for="option in scopeOptions"
            :key="option.id"
            type="button"
            role="menuitemradio"
            class="changes-scope-option"
            :class="{ 'is-active': option.id === activeScopeId, 'is-all': option.id === 'all' }"
            :aria-checked="option.id === activeScopeId"
            :title="option.prompt || option.label"
            @click="selectScope(option.id)"
          >
            <span class="changes-scope-option-main">
              <span class="changes-scope-option-head">
                <span class="changes-scope-option-tag">{{ option.tag }}</span>
                <span class="changes-scope-option-meta">{{ option.fileCount }} 个文件</span>
              </span>
              <span v-if="option.prompt" class="changes-scope-option-prompt">{{ option.prompt }}</span>
            </span>
            <span class="changes-stats">
              <span v-if="option.additions" class="is-added">+{{ option.additions }}</span>
              <span v-if="option.removals" class="is-removed">-{{ option.removals }}</span>
            </span>
            <Icon v-if="option.id === activeScopeId" name="check" class="changes-scope-check" />
          </button>
        </div>
      </div>

      <div class="changes-tools" role="toolbar" aria-label="变更视图操作">
        <button
          type="button"
          class="changes-tool-btn"
          :class="{ 'is-active': searchOpen }"
          :disabled="!activeSummary.files.length"
          :title="searchOpen ? '关闭搜索' : '搜索代码'"
          :aria-label="searchOpen ? '关闭搜索' : '搜索代码'"
          :aria-pressed="searchOpen"
          @click="toggleSearch"
        >
          <Icon name="search" />
        </button>
        <button
          type="button"
          class="changes-tool-btn"
          :class="{ 'is-active': wrapLines }"
          :disabled="!activeSummary.files.length"
          :title="wrapLines ? '取消自动换行' : '自动换行'"
          :aria-label="wrapLines ? '取消自动换行' : '自动换行'"
          :aria-pressed="wrapLines"
          @click="wrapLines = !wrapLines"
        >
          <Icon name="wrap-text" />
        </button>
        <button
          type="button"
          class="changes-tool-btn"
          :disabled="!decoratedFiles.length"
          :title="allCollapsed ? '展开全部文件' : '折叠全部文件'"
          :aria-label="allCollapsed ? '展开全部文件' : '折叠全部文件'"
          @click="toggleCollapseAll"
        >
          <Icon :name="allCollapsed ? 'unfold' : 'fold'" />
        </button>
      </div>
    </div>

    <div v-if="searchOpen" class="changes-filter-bar">
      <Icon name="search" class="changes-filter-icon" />
      <input
        ref="searchInputRef"
        v-model="searchQuery"
        type="text"
        class="changes-filter-input"
        placeholder="搜索代码…"
        aria-label="搜索代码"
        @keydown.enter.prevent="handleSearchEnter"
        @keydown.escape="closeSearch"
      />
      <span
        v-if="searchQuery"
        class="changes-filter-count"
        :class="{ 'is-empty': !searchMatches.length }"
      >
        {{ searchMatches.length ? `${activeMatchIndex + 1}/${searchMatches.length}` : '无结果' }}
      </span>
      <button
        type="button"
        class="changes-filter-nav"
        :disabled="!searchMatches.length"
        title="上一个匹配 (Shift+Enter)"
        aria-label="上一个匹配"
        @click="stepMatch(-1)"
      >
        <Icon name="arrow-up" />
      </button>
      <button
        type="button"
        class="changes-filter-nav"
        :disabled="!searchMatches.length"
        title="下一个匹配 (Enter)"
        aria-label="下一个匹配"
        @click="stepMatch(1)"
      >
        <Icon name="arrow-down" />
      </button>
      <button
        type="button"
        class="changes-filter-clear"
        title="关闭搜索 (Esc)"
        aria-label="关闭搜索"
        @click="closeSearch"
      >
        <Icon name="close" />
      </button>
    </div>

    <div ref="scrollContainerRef" class="changes-body">
      <div v-if="!activeSummary.files.length" class="changes-empty">
        <Icon name="diff" class="changes-empty-icon" />
        <p>当前对话暂无文件变更</p>
      </div>

      <section
        v-for="file in decoratedFiles"
        v-else
        :key="file.key"
        :ref="el => setFileElement(file.key, el)"
        class="changes-file-section"
        :class="{ 'is-collapsed': isCollapsed(file.key), 'is-highlighted': highlightedFileKey === file.key }"
      >
        <header class="changes-file-header">
          <button
            type="button"
            class="changes-file-toggle"
            :aria-expanded="!isCollapsed(file.key)"
            :title="file.filePath"
            @click="toggleFile(file.key)"
          >
            <Icon name="file" class="changes-file-icon" :class="file.extClass" />
            <span class="changes-file-path">
              <span class="changes-file-name">{{ file.display.fileName }}</span>
              <span v-if="file.display.displayPath" class="changes-file-dir">{{ file.display.displayPath }}</span>
            </span>
            <span v-if="file.changeType === 'created'" class="changes-file-badge">新建</span>
            <span v-else-if="file.changeType === 'deleted'">已删除</span>
          </button>

          <div class="changes-file-meta">
            <span v-if="file.additions || file.removals" class="changes-stats">
              <span v-if="file.additions" class="is-added">+{{ file.additions }}</span>
              <span v-if="file.removals" class="is-removed">-{{ file.removals }}</span>
            </span>
            <button
              type="button"
              class="changes-file-btn"
              :title="copiedFileKey === file.key ? '已复制' : '复制路径'"
              :aria-label="copiedFileKey === file.key ? '已复制' : '复制路径'"
              @click="copyFilePath(file)"
            >
              <Icon :name="copiedFileKey === file.key ? 'check' : 'copy'" />
            </button>
            <button
              type="button"
              class="changes-file-btn"
              :title="isCollapsed(file.key) ? '展开' : '折叠'"
              :aria-label="isCollapsed(file.key) ? '展开' : '折叠'"
              @click="toggleFile(file.key)"
            >
              <Icon name="chevron-down" class="changes-file-chevron" :class="{ 'is-collapsed': isCollapsed(file.key) }" />
            </button>
          </div>
        </header>

        <div v-if="!isCollapsed(file.key)" class="changes-diff-scroll" :class="{ 'is-wrap': wrapLines }">
          <table v-if="file.view.blocks.length" class="changes-diff-table">
            <tbody>
              <template v-for="block in file.view.blocks" :key="block.key">
                <template v-if="block.type === 'gap'">
                  <tr
                    v-for="row in getGapExpandedRows(file, block, 'top')"
                    :key="row.key"
                    class="changes-diff-row is-nochange"
                  >
                    <td class="changes-diff-gutter" aria-hidden="true">{{ row.lineNumber }}</td>
                    <td class="changes-diff-code" v-html="renderRowHtml(file.key, row)"></td>
                  </tr>

                  <tr
                    v-if="getGapRemainingCount(file.key, block) > 0"
                    class="changes-gap-row"
                    :class="{ 'is-interactive': block.canExpand }"
                  >
                    <td colspan="2" class="changes-gap-td">
                      <div class="changes-gap-cell">
                        <button
                          v-if="block.canExpand"
                          type="button"
                          class="changes-gap-btn"
                          @click="expandGapStep(file.key, block)"
                        >
                          <span>{{ getGapRemainingCount(file.key, block) }} 行未变更</span>
                        </button>
                        <span v-else class="changes-gap-label">
                          {{ getGapRemainingCount(file.key, block) }} 行未变更
                        </span>
                        <div v-if="block.canExpand && getGapRemainingCount(file.key, block) > EXPAND_STEP" class="changes-gap-actions">
                          <button
                            type="button"
                            class="changes-gap-chip"
                            @click="expandGapStep(file.key, block)"
                          >
                            +{{ EXPAND_STEP }}
                          </button>
                          <button
                            type="button"
                            class="changes-gap-chip"
                            @click="expandGapAll(file.key, block)"
                          >
                            全部
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>

                  <tr
                    v-for="row in getGapExpandedRows(file, block, 'bottom')"
                    :key="row.key"
                    class="changes-diff-row is-nochange"
                  >
                    <td class="changes-diff-gutter" aria-hidden="true">{{ row.lineNumber }}</td>
                    <td class="changes-diff-code" v-html="renderRowHtml(file.key, row)"></td>
                  </tr>
                </template>

                <template v-else>
                  <tr
                    v-for="row in block.rows"
                    :key="row.key"
                    class="changes-diff-row"
                    :class="`is-${row.type}`"
                  >
                    <td class="changes-diff-gutter" aria-hidden="true">{{ row.lineNumber }}</td>
                    <td class="changes-diff-code" v-html="renderRowHtml(file.key, row)"></td>
                  </tr>
                </template>
              </template>
            </tbody>
          </table>
          <div v-else class="changes-diff-empty">暂无可展示的变更内容</div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import Icon from './Icon.vue'
import {
  collectTurnFileChanges,
  formatRelativeFilePath,
  summarizeMessagesFileChanges
} from '../utils/fileDiffAggregate.js'
import { buildContextRows, createDiffView } from '../utils/structuredDiff.js'
import { applyRangesToHtml } from '../utils/codeHighlight.js'

const EXPAND_STEP = 20

const props = defineProps({
  messages: { type: Array, default: () => [] },
  workspace: { type: String, default: '' },
  active: { type: Boolean, default: false },
  target: { type: Object, default: null }
})

const scopeMenuRef = ref(null)
const searchInputRef = ref(null)
const scrollContainerRef = ref(null)
const scopeMenuOpen = ref(false)
const selectedScopeId = ref('')
const searchOpen = ref(false)
const searchQuery = ref('')
const activeMatchIndex = ref(0)
const wrapLines = ref(false)
const copiedFileKey = ref('')
const highlightedFileKey = ref('')
const collapsedFiles = reactive({})
const expandedGaps = reactive({})
const fileElements = new Map()
let highlightTimer = 0
let copyTimer = 0
let handledFocusToken = 0

// 隐藏时保留上一次结果，避免后台会话每次输出都重新聚合差异。
const turns = computed(previous => props.active ? collectTurnFileChanges(props.messages) : previous || [])
const allSummary = computed(previous => props.active ? summarizeMessagesFileChanges(props.messages) : previous || { files: [] })

const scopeOptions = computed(() => {
  const list = []
  const total = turns.value.length
  if (total > 1) {
    list.push({
      id: 'all',
      tag: '全部轮次',
      label: `共 ${total} 轮变更`,
      prompt: `汇总全部 ${total} 轮的净变更`,
      fileCount: allSummary.value.files.length,
      additions: allSummary.value.totalAdditions,
      removals: allSummary.value.totalRemovals,
      summary: allSummary.value
    })
  }
  for (let i = total - 1; i >= 0; i--) {
    const turn = turns.value[i]
    const prompt = turn.prompt || `第 ${turn.turnNumber} 轮变更`
    list.push({
      id: turn.id,
      tag: `第 ${turn.turnNumber} 轮`,
      label: prompt,
      prompt,
      fileCount: turn.summary.files.length,
      additions: turn.summary.totalAdditions,
      removals: turn.summary.totalRemovals,
      summary: turn.summary
    })
  }
  return list
})

const hasMultipleScopes = computed(() => scopeOptions.value.length > 1)

const activeScopeId = computed(() => {
  if (scopeOptions.value.some(opt => opt.id === selectedScopeId.value)) {
    return selectedScopeId.value
  }
  return scopeOptions.value[0]?.id || ''
})

const activeScope = computed(() => (
  scopeOptions.value.find(opt => opt.id === activeScopeId.value) || null
))

const activeScopeTag = computed(() => activeScope.value?.tag || '')
const activeScopeLabel = computed(() => activeScope.value?.label || '变更')
const activeScopeTitle = computed(() => {
  if (!activeScope.value) return '变更'
  return activeScope.value.tag
    ? `${activeScope.value.tag}：${activeScope.value.label}`
    : activeScope.value.label
})
const canClearTurnFilter = computed(() => turns.value.length > 1 && activeScopeId.value !== 'all')

const activeSummary = computed(() => (
  activeScope.value?.summary || { files: [], totalAdditions: 0, totalRemovals: 0 }
))

const resolveExtClass = fileName => {
  const ext = String(fileName || '').split('.').pop()?.toLowerCase() || ''
  if (ext === 'vue') return 'is-vue'
  if (['js', 'mjs', 'cjs', 'jsx'].includes(ext)) return 'is-js'
  if (['ts', 'mts', 'cts', 'tsx'].includes(ext)) return 'is-ts'
  if (['css', 'scss', 'less'].includes(ext)) return 'is-style'
  if (['json', 'yml', 'yaml', 'toml'].includes(ext)) return 'is-config'
  return ''
}

const decoratedFiles = computed(previous => {
  const existing = new Map(previous?.map(file => [file.key, file]))
  return activeSummary.value.files.map(file => {
    const display = formatRelativeFilePath(file.filePath, props.workspace)
    const old = existing.get(file.key)
    const unchanged = old?.isNetDiff && file.isNetDiff && old.filePath === file.filePath &&
      old.initialContent === file.initialContent && old.finalContent === file.finalContent
    return {
      ...file,
      display,
      extClass: resolveExtClass(display.fileName),
      view: unchanged ? old.view : createDiffView(file)
    }
  })
})

const allCollapsed = computed(() => (
  decoratedFiles.value.length > 0 && decoratedFiles.value.every(file => isCollapsed(file.key))
))

const isCollapsed = key => Boolean(collapsedFiles[key])

const toggleFile = key => {
  collapsedFiles[key] = !collapsedFiles[key]
}

const toggleCollapseAll = () => {
  const next = !allCollapsed.value
  for (const file of decoratedFiles.value) {
    collapsedFiles[file.key] = next
  }
}

const toggleScopeMenu = () => {
  if (!hasMultipleScopes.value) return
  scopeMenuOpen.value = !scopeMenuOpen.value
}

const selectScope = id => {
  selectedScopeId.value = id
  scopeMenuOpen.value = false
}

const openSearch = async () => {
  if (!activeSummary.value.files.length) return
  searchOpen.value = true
  await nextTick()
  searchInputRef.value?.focus()
  searchInputRef.value?.select()
}

const toggleSearch = async () => {
  if (searchOpen.value) {
    closeSearch()
  } else {
    await openSearch()
  }
}

const closeSearch = () => {
  searchQuery.value = ''
  activeMatchIndex.value = 0
  searchOpen.value = false
}

const handlePanelKeydown = event => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
    if (!activeSummary.value.files.length) return
    event.preventDefault()
    void openSearch()
  }
}

const setFileElement = (key, el) => {
  if (el) fileElements.set(key, el)
  else fileElements.delete(key)
}

const gapStateKey = (fileKey, gapKey) => `${activeScopeId.value}:${fileKey}:${gapKey}`

const getGapState = (fileKey, gapKey) => (
  expandedGaps[gapStateKey(fileKey, gapKey)] || { top: 0, bottom: 0, all: false }
)

const getGapRemainingCount = (fileKey, block) => {
  const state = getGapState(fileKey, block.key)
  if (state.all) return 0
  return Math.max(0, block.count - state.top - state.bottom)
}

const gapRows = new WeakMap()
const getGapExpandedRows = (file, block, side) => {
  const state = getGapState(file.key, block.key)
  if (state.all ? side !== 'top' : !state[side]) return []
  const lines = file.view.sourceLines
  if (!lines) return []
  const cached = gapRows.get(block)
  if (cached?.state === state && cached[side]) return cached[side]
  const rows = cached?.state === state ? cached : { state }
  gapRows.set(block, rows)
  if (state.all) {
    rows.top = buildContextRows(lines, block.startLine, block.endLine, file.filePath, `${block.key}-all`)
  } else if (side === 'top') {
    const end = Math.min(block.endLine, block.startLine + state.top - 1)
    rows.top = buildContextRows(lines, block.startLine, end, file.filePath, `${block.key}-top`)
  } else {
    const start = Math.max(block.startLine, block.endLine - state.bottom + 1)
    rows.bottom = buildContextRows(lines, start, block.endLine, file.filePath, `${block.key}-bot`)
  }
  return rows[side]
}

const searchState = computed(() => {
  const query = searchQuery.value
  const matches = []
  const byRow = new Map()
  if (!query) return { matches, byRow }

  const lowerQuery = query.toLowerCase()
  const queryLength = query.length

  const scanRow = (fileKey, row) => {
    const text = row.code || ''
    if (!text) return
    const lowerText = text.toLowerCase()
    let from = 0
    while (from <= lowerText.length - queryLength) {
      const idx = lowerText.indexOf(lowerQuery, from)
      if (idx === -1) break
      const matchIndex = matches.length
      const entry = { fileKey, rowKey: row.key, start: idx, end: idx + queryLength, matchIndex }
      matches.push(entry)
      const mapKey = `${fileKey}\0${row.key}`
      let list = byRow.get(mapKey)
      if (!list) {
        list = []
        byRow.set(mapKey, list)
      }
      list.push(entry)
      from = idx + queryLength
    }
  }

  for (const file of decoratedFiles.value) {
    for (const block of file.view.blocks) {
      if (block.type === 'gap') {
        for (const row of getGapExpandedRows(file, block, 'top')) scanRow(file.key, row)
        for (const row of getGapExpandedRows(file, block, 'bottom')) scanRow(file.key, row)
      } else {
        for (const row of block.rows) scanRow(file.key, row)
      }
    }
  }

  return { matches, byRow }
})

const searchMatches = computed(() => searchState.value.matches)

const renderRowHtml = (fileKey, row) => {
  const list = searchState.value.byRow.get(`${fileKey}\0${row.key}`)
  if (!list || !list.length) return row.html
  const currentIdx = activeMatchIndex.value
  const ranges = list.map(item => ({
    start: item.start,
    end: item.end,
    className: item.matchIndex === currentIdx ? 'diff-search-match is-current' : 'diff-search-match'
  }))
  return applyRangesToHtml(row.html, ranges)
}

const scrollToActiveMatch = async () => {
  const current = searchMatches.value[activeMatchIndex.value]
  if (!current) return
  if (collapsedFiles[current.fileKey]) {
    collapsedFiles[current.fileKey] = false
  }
  await nextTick()
  const mark = scrollContainerRef.value?.querySelector('.diff-search-match.is-current')
  mark?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
}

const stepMatch = delta => {
  const total = searchMatches.value.length
  if (!total) return
  activeMatchIndex.value = (activeMatchIndex.value + delta + total) % total
  void scrollToActiveMatch()
}

const handleSearchEnter = event => {
  stepMatch(event.shiftKey ? -1 : 1)
}

watch(searchQuery, () => {
  activeMatchIndex.value = 0
  if (searchMatches.value.length) void scrollToActiveMatch()
})

watch(() => searchMatches.value.length, length => {
  if (!length) activeMatchIndex.value = 0
  else if (activeMatchIndex.value >= length) activeMatchIndex.value = 0
})

const expandGapAll = (fileKey, block) => {
  expandedGaps[gapStateKey(fileKey, block.key)] = { top: block.count, bottom: 0, all: true }
}

const expandGapStep = (fileKey, block) => {
  const key = gapStateKey(fileKey, block.key)
  const current = expandedGaps[key] || { top: 0, bottom: 0, all: false }
  const remaining = block.count - current.top - current.bottom
  if (remaining <= EXPAND_STEP) {
    expandedGaps[key] = { top: block.count, bottom: 0, all: true }
    return
  }
  if (block.position === 'top') {
    expandedGaps[key] = { ...current, bottom: current.bottom + EXPAND_STEP }
  } else {
    expandedGaps[key] = { ...current, top: current.top + EXPAND_STEP }
  }
}

const copyFilePath = async file => {
  try {
    await navigator.clipboard.writeText(file.display.displayPath || file.filePath)
    copiedFileKey.value = file.key
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      if (copiedFileKey.value === file.key) copiedFileKey.value = ''
    }, 1500)
  } catch {
    copiedFileKey.value = ''
  }
}

const focusFile = async fileKey => {
  if (!fileKey) return
  collapsedFiles[fileKey] = false
  await nextTick()
  if (!props.active) return
  const el = fileElements.get(fileKey)
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  highlightedFileKey.value = fileKey
  clearTimeout(highlightTimer)
  highlightTimer = setTimeout(() => {
    if (highlightedFileKey.value === fileKey) highlightedFileKey.value = ''
  }, 1400)
}

const applyTarget = async target => {
  if (!props.active || !target) return
  if (target.message) {
    const matched = turns.value.find(turn => turn.message === target.message)
    if (matched) selectedScopeId.value = matched.id
  }
  if (target.token && target.token === handledFocusToken) return
  handledFocusToken = target.token || handledFocusToken
  if (target.fileKey) {
    await focusFile(target.fileKey)
  } else {
    await nextTick()
    if (scrollContainerRef.value) scrollContainerRef.value.scrollTop = 0
  }
}

watch(() => props.target?.token, () => {
  void applyTarget(props.target)
}, { immediate: true })

watch(() => props.active, active => {
  if (active && props.target) {
    void applyTarget(props.target)
  }
})

watch(() => props.messages, () => {
  scopeMenuOpen.value = false
  for (const key of Object.keys(expandedGaps)) delete expandedGaps[key]
})

const handleDocumentClick = event => {
  if (!scopeMenuOpen.value) return
  if (!scopeMenuRef.value?.contains(event.target)) {
    scopeMenuOpen.value = false
  }
}

const handleDocumentKeydown = event => {
  if (event.key === 'Escape' && scopeMenuOpen.value) {
    scopeMenuOpen.value = false
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentClick)
  document.addEventListener('keydown', handleDocumentKeydown)
})

onBeforeUnmount(() => {
  clearTimeout(highlightTimer)
  clearTimeout(copyTimer)
  document.removeEventListener('pointerdown', handleDocumentClick)
  document.removeEventListener('keydown', handleDocumentKeydown)
})
</script>

<style scoped>
/* 侧栏变更视图主容器：浅色极简纵向布局 */
.sidebar-changes {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--surface);
  color: var(--text);
}

/* 顶部工具栏：范围选择与右侧操作组 */
.changes-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex: none;
  gap: 8px;
  min-height: 46px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--surface);
}

.changes-scope {
  position: relative;
  flex: 1;
  min-width: 0;
}

/* 轮次选择胶囊：标签 + 提示词 + 统计 + 清除按钮 */
.changes-scope-pill {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  height: 30px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fafafa;
  color: var(--text);
  overflow: hidden;
  transition: background var(--duration-fast) var(--ease), border-color var(--duration-fast) var(--ease);
}

.changes-scope-pill.is-interactive:hover,
.changes-scope-pill.is-open {
  border-color: var(--line-strong);
  background: var(--surface-subtle);
}

.changes-scope-pill.is-disabled {
  opacity: 0.5;
}

.changes-scope-trigger {
  display: inline-flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  gap: 6px;
  height: 100%;
  padding: 0 9px;
  background: transparent;
  color: inherit;
  font-size: 12.5px;
  text-align: left;
}

.changes-scope-pill:not(.is-interactive) .changes-scope-trigger {
  cursor: default;
}

.changes-scope-tag {
  flex: none;
  padding: 1px 6px;
  border-radius: 5px;
  background: rgba(15, 23, 42, 0.06);
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.45;
  white-space: nowrap;
}

.changes-scope-label {
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  font-weight: 450;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.changes-scope-files {
  flex: none;
  color: var(--soft);
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.changes-scope-chevron {
  width: 13px;
  height: 13px;
  flex: none;
  color: var(--muted);
}

.changes-scope-clear {
  display: grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 100%;
  padding: 0;
  border-left: 1px solid var(--line);
  background: transparent;
  color: var(--muted);
  transition: background var(--duration-fast) var(--ease), color var(--duration-fast) var(--ease);
}

.changes-scope-clear:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.changes-scope-clear .icon {
  width: 12px;
  height: 12px;
}

/* 轮次切换下拉菜单 */
.changes-scope-menu {
  position: absolute;
  top: calc(100% + 6px);
  left: 0;
  z-index: 20;
  min-width: 260px;
  max-width: min(380px, 100%);
  max-height: 300px;
  padding: 5px;
  overflow-y: auto;
  border: 1px solid var(--line-strong);
  border-radius: 10px;
  background: var(--surface);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.08);
}

.changes-scope-option {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 7px 9px;
  border-radius: 7px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  text-align: left;
  transition: background var(--duration-fast) var(--ease), color var(--duration-fast) var(--ease);
}

.changes-scope-option.is-all {
  margin-bottom: 4px;
  padding-bottom: 9px;
  border-bottom: 1px solid var(--line);
  border-radius: 7px 7px 0 0;
}

.changes-scope-option:hover,
.changes-scope-option.is-active {
  background: var(--surface-subtle);
  color: var(--text);
}

.changes-scope-option-main {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  gap: 2px;
}

.changes-scope-option-head {
  display: flex;
  align-items: center;
  gap: 6px;
}

.changes-scope-option-tag {
  color: var(--text);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;
}

.changes-scope-option-meta {
  color: var(--soft);
  font-size: 11px;
  line-height: 1.35;
}

.changes-scope-option-prompt {
  overflow: hidden;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.changes-scope-check {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--text);
}

/* 右侧轻量胶囊工具组 */
.changes-tools {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--surface);
}

.changes-tool-btn {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  transition: background var(--duration-fast) var(--ease), color var(--duration-fast) var(--ease);
}

.changes-tool-btn:hover:not(:disabled) {
  background: var(--surface-subtle);
  color: var(--text);
}

.changes-tool-btn.is-active {
  background: var(--surface-hover);
  color: var(--text);
}

.changes-tool-btn:disabled {
  opacity: 0.35;
  cursor: default;
}

.changes-tool-btn .icon {
  width: 14px;
  height: 14px;
}

/* 文件路径筛选条 */
.changes-filter-bar {
  display: flex;
  align-items: center;
  flex: none;
  gap: 8px;
  height: 36px;
  padding: 0 12px;
  border-bottom: 1px solid var(--line);
  background: #fafafa;
}

.changes-filter-icon {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--soft);
}

.changes-filter-input {
  flex: 1;
  min-width: 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font-size: var(--font-size-ui);
}

.changes-filter-input::placeholder {
  color: var(--soft);
}

.changes-filter-count {
  flex: none;
  color: var(--soft);
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.changes-filter-count.is-empty {
  color: #c94444;
}

.changes-filter-nav,
.changes-filter-clear {
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
}

.changes-filter-nav:hover:not(:disabled),
.changes-filter-clear:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.changes-filter-nav:disabled {
  opacity: 0.35;
  cursor: default;
}

.changes-filter-nav .icon,
.changes-filter-clear .icon {
  width: 13px;
  height: 13px;
}

/* 主滚动区域 */
.changes-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  background: var(--surface);
}

/* 空状态 */
.changes-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 100%;
  min-height: 180px;
  padding: 24px;
  color: var(--soft);
  font-size: var(--font-size-ui);
}

.changes-empty p {
  margin: 0;
}

.changes-empty-icon {
  width: 22px;
  height: 22px;
  color: var(--soft);
}

/* 单个文件的 Diff 区块 */
.changes-file-section {
  border-bottom: 1px solid var(--line);
  transition: background var(--duration-panel) var(--ease);
}

.changes-file-section.is-highlighted .changes-file-header {
  background: #f1f5f9;
}

.changes-file-header {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 40px;
  padding: 5px 10px 5px 12px;
  border-bottom: 1px solid rgba(15, 23, 42, 0.05);
  background: var(--surface);
  transition: background var(--duration-fast) var(--ease);
}

.changes-file-section.is-collapsed .changes-file-header {
  border-bottom-color: transparent;
}

.changes-file-header:hover {
  background: #fafafa;
}

.changes-file-toggle {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
  gap: 8px;
  padding: 2px 0;
  background: transparent;
  text-align: left;
}

.changes-file-icon {
  width: 15px;
  height: 15px;
  flex: none;
  color: var(--muted);
}

.changes-file-icon.is-vue {
  color: #359469;
}

.changes-file-icon.is-js {
  color: #b58900;
}

.changes-file-icon.is-ts {
  color: #2f6fd0;
}

.changes-file-icon.is-style {
  color: #6b5bd2;
}

.changes-file-path {
  display: flex;
  align-items: baseline;
  flex: 1;
  min-width: 0;
  gap: 8px;
  overflow: hidden;
  font-size: var(--font-size-ui);
  white-space: nowrap;
}

.changes-file-name {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--text);
  font-weight: 500;
  text-overflow: ellipsis;
}

.changes-file-dir {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--soft);
  font-size: 12px;
  text-overflow: ellipsis;
}

.changes-file-badge {
  flex: none;
  padding: 1px 6px;
  border-radius: 5px;
  background: #e8f5ec;
  color: #2e8b57;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.45;
}

.changes-file-meta {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 6px;
}

.changes-file-btn {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--soft);
  transition: background var(--duration-fast) var(--ease), color var(--duration-fast) var(--ease);
}

.changes-file-btn:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.changes-file-btn .icon {
  width: 14px;
  height: 14px;
}

.changes-file-chevron {
  transition: transform var(--duration-fast) var(--ease);
}

.changes-file-chevron.is-collapsed {
  transform: rotate(-90deg);
}

/* 变更统计颜色 */
.changes-stats {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
}

.changes-stats .is-added {
  color: #2e8b57;
}

.changes-stats .is-removed {
  color: #d05252;
}

/* Diff 代码区横向滚动与表格布局 */
.changes-diff-scroll {
  overflow-x: auto;
  overflow-y: hidden;
  background: var(--surface);
}

.changes-diff-scroll.is-wrap {
  overflow-x: hidden;
}

.changes-diff-table {
  width: 100%;
  border-collapse: collapse;
  border-spacing: 0;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.65;
}

/* 左侧行号列：新增/删除带细强调边线 */
.changes-diff-gutter {
  width: 1%;
  min-width: 44px;
  padding: 0 12px 0 10px;
  color: var(--soft);
  text-align: right;
  vertical-align: top;
  white-space: nowrap;
  user-select: none;
}

.changes-diff-code {
  width: 99%;
  padding: 0 14px 0 4px;
  color: #24292f;
  vertical-align: top;
  white-space: pre;
  user-select: text;
}

.changes-diff-scroll.is-wrap .changes-diff-code {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* 新增行配色 */
.changes-diff-row.is-add {
  background: #eaf7ee;
}

.changes-diff-row.is-add .changes-diff-gutter {
  box-shadow: inset 3px 0 0 #2e9e5b;
  color: #2e8b57;
}

/* 删除行配色 */
.changes-diff-row.is-remove {
  background: #fdeeee;
}

.changes-diff-row.is-remove .changes-diff-gutter {
  box-shadow: inset 3px 0 0 #dc4c4c;
  color: #c94444;
}

/* 未变更上下文行 */
.changes-diff-row.is-nochange {
  background: transparent;
}

/* 词级高亮 */
.changes-diff-code :deep(.diff-word-added) {
  border-radius: 3px;
  background: #c1eccf;
  color: inherit;
}

.changes-diff-code :deep(.diff-word-removed) {
  border-radius: 3px;
  background: #f6c6cb;
  color: inherit;
}

/* 代码搜索命中高亮 */
.changes-diff-code :deep(.diff-search-match) {
  border-radius: 2px;
  background: #fef08a;
  color: #1f2329;
}

.changes-diff-code :deep(.diff-search-match.is-current) {
  background: #fbbf24;
  color: #111827;
  box-shadow: 0 0 0 1px rgba(217, 119, 6, 0.45);
}

/* 未变更折叠行条：参考浅灰整行样式，支持点击展开 */
.changes-gap-row {
  background: #f6f7f9;
}

.changes-gap-td {
  padding: 0;
  border-top: 1px solid rgba(15, 23, 42, 0.04);
  border-bottom: 1px solid rgba(15, 23, 42, 0.04);
}

.changes-gap-cell {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 3px 12px;
  font-family: var(--font-sans);
  font-size: 12px;
  color: var(--muted);
}

.changes-gap-btn {
  padding: 2px 0;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  text-align: left;
  transition: color var(--duration-fast) var(--ease);
}

.changes-gap-btn:hover {
  color: var(--text);
}

.changes-gap-label {
  padding: 2px 0;
  color: var(--soft);
  user-select: none;
}

.changes-gap-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.changes-gap-chip {
  padding: 1px 7px;
  border-radius: 5px;
  background: rgba(15, 23, 42, 0.05);
  color: var(--muted);
  font-family: var(--font-mono);
  font-size: 11px;
  transition: background var(--duration-fast) var(--ease), color var(--duration-fast) var(--ease);
}

.changes-gap-chip:hover {
  background: rgba(15, 23, 42, 0.1);
  color: var(--text);
}

.changes-diff-empty {
  padding: 12px 14px;
  color: var(--soft);
  font-size: 12.5px;
}
</style>
