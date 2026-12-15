<template>
  <div class="step-tool" :class="{ expanded: tool.expanded, 'is-error': tool.status === 'error' }">
    <button type="button" class="step-tool-row" :aria-expanded="!!tool.expanded" @click="tool.expanded = !tool.expanded">
      <Icon :name="toolIcon" class="step-tool-lead-icon" :class="{ 'is-error': tool.status === 'error' }" />
      <span v-if="rowFileParts" class="step-tool-summary step-tool-file-summary" :class="{ running: tool.status === 'running' }" :title="summary">
        <span class="step-tool-action">{{ rowFileParts.action }}</span>
        <span class="step-tool-filename">{{ rowFileParts.fileName }}</span>
        <span v-if="rowFileParts.meta" class="step-tool-meta">{{ rowFileParts.meta }}</span>
      </span>
      <span v-else class="step-tool-summary" :class="{ running: tool.status === 'running' }" :title="summary">{{ summary }}</span>

      <span v-if="isDiffTool && (diffStats.additions || diffStats.removals)" class="step-tool-diff-stats">
        <span v-if="diffStats.additions" class="is-added">+{{ diffStats.additions }}</span>
        <span v-if="diffStats.removals" class="is-removed">-{{ diffStats.removals }}</span>
      </span>
      <span v-else-if="rowBadge" class="step-tool-badge">{{ rowBadge }}</span>

      <span v-if="tool.status === 'running'" class="step-tool-status">执行中</span>
      <span v-else-if="tool.status === 'error'" class="step-tool-status is-error">失败</span>
      <span v-else-if="tool.status === 'cancelled'" class="step-tool-status">已停止</span>
      <Icon name="chevron-right" class="step-tool-chevron" />
    </button>

    <div class="accordion-panel" :class="{ 'is-open': tool.expanded }" :aria-hidden="!tool.expanded">
      <div class="accordion-inner">
        <div class="step-tool-details-wrap">
          <MessageImages
            v-if="tool.image"
            :images="[tool.image]"
            @preview-images="$emit('preview-image', tool.image)"
          />
          <div v-else class="step-tool-details" :class="{ 'is-rich-card': isRichCard }">
            <button
              v-if="canCopy"
              type="button"
              class="step-tool-copy tool-floating-copy"
              :aria-label="copied ? '已复制' : '复制内容'"
              :title="copied ? '已复制' : '复制内容'"
              @click="copyResult"
            >
              <Icon :name="copied ? 'check' : 'copy'" />
            </button>

            <template v-if="kind === 'question'">
              <div v-for="item in parsedInput.questions || []" :key="item.question" class="tool-question">
                <p>{{ item.question }}</p>
                <div class="tool-answer-options">
                  <span v-for="option in item.options || []" :key="option.label" :class="{ chosen: visibleResult.includes(option.label) }">
                    <Icon v-if="visibleResult.includes(option.label)" name="check" class="option-check" />
                    {{ option.label }}
                  </span>
                </div>
              </div>
              <p v-if="tool.result != null" class="tool-answer">{{ questionAnswer }}</p>
            </template>

            <template v-else>
              <div v-if="filePath" class="tool-file-path">
                <Icon name="file" />
                <code class="tool-file-path-text">{{ filePath }}</code>
                <span v-if="isDiffTool && (diffStats.additions || diffStats.removals)" class="tool-diff-stats">
                  <span v-if="diffStats.additions" class="is-added">+{{ diffStats.additions }}</span>
                  <span v-if="diffStats.removals" class="is-removed">-{{ diffStats.removals }}</span>
                </span>
              </div>

              <div v-if="searchChips.length" class="tool-chips">
                <span v-for="chip in searchChips" :key="chip" class="tool-meta-chip">{{ chip }}</span>
              </div>

              <StructuredDiff
                v-if="isDiffTool"
                class="tool-rich-surface"
                :hunks="diffHunks"
                :file-path="filePath"
                :dim="tool.status === 'running'"
                :max-lines="50"
              />

              <HighlightedCode
                v-else-if="showReadCode"
                class="tool-rich-surface"
                :code="readCodeInfo.code"
                :file-path="filePath"
                :start-line="readCodeInfo.startLine"
                :max-lines="60"
                :dim="tool.status === 'running'"
              />

              <div
                v-if="command || showInlineInput || showOutputBlock"
                class="tool-code-box"
              >
                <div v-if="command" class="tool-command-line">
                  <span class="tool-command-sigil">{{ kind === 'shell' ? '$' : '⌕' }}</span>
                  <code class="tool-command-code">{{ command }}</code>
                </div>
                <pre v-else-if="showInlineInput" class="tool-code-part is-input">{{ formattedInput }}</pre>
                <div v-if="(command || showInlineInput) && showOutputBlock" class="tool-code-divider"></div>
                <pre
                  v-if="showOutputBlock"
                  class="tool-code-part"
                  :class="{ waiting: tool.result == null }"
                >{{ outputText }}</pre>
              </div>

              <div v-if="showErrorBox" class="tool-error-box">{{ visibleResult }}</div>
            </template>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import HighlightedCode from './HighlightedCode.vue'
import Icon from './Icon.vue'
import MessageImages from './MessageImages.vue'
import StructuredDiff from './StructuredDiff.vue'
import { getFileToolKind, splitDisplayPath } from '../utils/fileDiffAggregate.js'
import { countLines, createAddedFilePatch, createReplacePatch, summarizeHunks } from '../utils/structuredDiff.js'

defineEmits(['preview-image'])
const props = defineProps({ tool: { type: Object, required: true } })
const copied = ref(false)

const formattedInput = computed(() => (
  typeof props.tool.input === 'string'
    ? props.tool.input
    : JSON.stringify(props.tool.input, null, 2)
))

const parsedInput = computed(() => {
  if (typeof props.tool.input !== 'string') return props.tool.input || {}
  try {
    const value = JSON.parse(props.tool.input)
    return value && typeof value === 'object' ? value : { command: props.tool.input }
  } catch {
    return { command: props.tool.input }
  }
})

const kind = computed(() => {
  const name = props.tool.name || ''
  if (/askuser|question/i.test(name)) return 'question'
  if (/powershell|bash|shell|exec|terminal/i.test(name)) return 'shell'
  const fileKind = getFileToolKind(props.tool)
  if (fileKind) return fileKind
  if (/read/i.test(name)) return 'read'
  if (/glob|grep|search|fetch/i.test(name)) return 'search'
  return 'other'
})

const isDiffTool = computed(() => ['write', 'edit'].includes(kind.value)
  || (kind.value === 'delete' && props.tool.status === 'done' && !!props.tool.toolUseResult?.originalFile))
const isReplaceAll = computed(() => kind.value === 'edit' && Boolean(parsedInput.value.replace_all || props.tool.toolUseResult?.replaceAll))
const toolIcon = computed(() => ({ question: 'chat', shell: 'terminal', edit: 'code', write: 'file', read: 'book', search: 'search' })[kind.value] || 'code')

const filePath = computed(() => parsedInput.value.file_path || parsedInput.value.path || parsedInput.value.fileName || props.tool.toolUseResult?.filePath || props.tool.toolUseResult?.file?.filePath || '')

const command = computed(() => {
  const input = parsedInput.value
  return input.command || input.query || input.pattern || input.url || ''
})

const searchChips = computed(() => {
  if (kind.value !== 'search') return []
  const input = parsedInput.value
  const chips = []
  if (input.glob) chips.push(`文件 ${input.glob}`)
  if (input.cwd) chips.push(input.cwd)
  if (input.limit) chips.push(`前 ${input.limit} 条`)
  return chips
})

const diffHunks = computed(() => {
  if (!isDiffTool.value) return []
  const structured = props.tool.toolUseResult
  if (Array.isArray(structured?.structuredPatch) && structured.structuredPatch.length > 0) {
    return structured.structuredPatch
  }
  if (kind.value === 'delete') return createReplacePatch(structured.originalFile, '', filePath.value)
  if (kind.value === 'write') {
    const content = typeof structured?.content === 'string'
      ? structured.content
      : parsedInput.value.content
    if (typeof content !== 'string') return []
    const patch = createAddedFilePatch(content)
    return patch.lines.length > 0 ? [patch] : []
  }
  const oldStr = typeof structured?.oldString === 'string' ? structured.oldString : parsedInput.value.old_string
  const newStr = typeof structured?.newString === 'string' ? structured.newString : parsedInput.value.new_string
  if (oldStr === '' && typeof newStr === 'string') {
    const patch = createAddedFilePatch(newStr)
    return patch.lines.length > 0 ? [patch] : []
  }
  if (oldStr != null || newStr != null) {
    return createReplacePatch(oldStr || '', newStr || '', filePath.value)
  }
  return []
})

const diffStats = computed(() => summarizeHunks(diffHunks.value))

const cleanToolOutput = (text, isError) => {
  const raw = String(text ?? '')
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/gi, '')
  if (!isError) return raw.replace(/<\/?tool_use_error>/gi, '').trim()
  return raw
    .replace(/<sandbox_violations(?:\s+[^>]*)?>[\s\S]*?<\/sandbox_violations>/gi, '')
    .replace(/<\/?(?:tool_use_error|error|system|assistant|user)>/gi, '')
    .trim()
}

const visibleResult = computed(() => {
  const result = props.tool.result
  const isError = props.tool.status === 'error'
  if (result == null) return ''
  if (typeof result !== 'string') return cleanToolOutput(JSON.stringify(result, null, 2), isError)
  try {
    const parsed = JSON.parse(result)
    if (parsed && typeof parsed === 'object') {
      const output = parsed.stdout || parsed.output || parsed.content
      const text = typeof output === 'string' ? output : JSON.stringify(output ?? parsed, null, 2)
      return cleanToolOutput(text, isError)
    }
  } catch { /* Plain tool output. */ }
  return cleanToolOutput(result, isError)
})

const stripReadLineNumbers = text => {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const numbered = lines.filter(line => /^\s*\d+→/.test(line))
  if (!numbered.length || numbered.length < lines.length * 0.6) {
    return { code: text, startLine: Number(parsedInput.value.offset) || 1 }
  }
  const firstMatch = lines[0]?.match(/^\s*(\d+)→/)
  const startLine = firstMatch ? Number(firstMatch[1]) : (Number(parsedInput.value.offset) || 1)
  return {
    code: lines.map(line => line.replace(/^\s*\d+→/, '')).join('\n'),
    startLine
  }
}

const readCodeInfo = computed(() => {
  if (kind.value !== 'read') return null
  const fileObj = props.tool.toolUseResult?.file
  if (fileObj && typeof fileObj.content === 'string') {
    return {
      code: fileObj.content,
      startLine: Number(fileObj.startLine) || Number(parsedInput.value.offset) || 1,
      lineCount: Number(fileObj.numLines) || countLines(fileObj.content)
    }
  }
  if (!visibleResult.value) return null
  const stripped = stripReadLineNumbers(visibleResult.value)
  return {
    code: stripped.code,
    startLine: stripped.startLine,
    lineCount: countLines(stripped.code)
  }
})

const showReadCode = computed(() => (
  kind.value === 'read'
  && props.tool.status !== 'error'
  && props.tool.result != null
  && Boolean(readCodeInfo.value?.code)
))

const readRangeLabel = computed(() => {
  if (kind.value !== 'read') return ''
  const offset = Number(parsedInput.value.offset)
  const limit = Number(parsedInput.value.limit)
  if (offset > 0 && limit > 0) return `L${offset}–${offset + limit - 1}`
  if (offset > 0) return `L${offset}+`
  if (readCodeInfo.value?.lineCount) return `${readCodeInfo.value.lineCount} 行`
  return ''
})

const isRichCard = computed(() => isDiffTool.value || showReadCode.value)

const showErrorBox = computed(() => props.tool.status === 'error' && Boolean(visibleResult.value))

const showInlineInput = computed(() => (
  !isDiffTool.value
  && !showReadCode.value
  && !command.value
  && !filePath.value
  && props.tool.input !== undefined
  && Boolean(formattedInput.value)
))

const showOutputBlock = computed(() => {
  if (showErrorBox.value || showReadCode.value) return false
  if (isDiffTool.value) return props.tool.result == null
  return true
})

const outputText = computed(() => (
  props.tool.result == null
    ? (props.tool.status === 'running' ? '等待结果…' : '已停止')
    : visibleResult.value
))

const canCopy = computed(() => (
  props.tool.result != null
  || (kind.value === 'write' && typeof parsedInput.value.content === 'string')
  || (kind.value === 'edit' && typeof parsedInput.value.new_string === 'string')
))

const rowFileParts = computed(() => {
  if (!filePath.value || !['read', 'write', 'edit', 'delete'].includes(kind.value)) return null
  const { fileName, dirPath } = splitDisplayPath(filePath.value)
  if (!fileName) return null
  const running = props.tool.status === 'running'
  const actionMap = {
    read: running ? '正在读取' : '读取',
    delete: running ? '正在删除' : props.tool.status === 'done' ? '已删除' : '删除',
    write: running ? '正在写入' : '写入',
    edit: running ? '正在编辑' : '编辑'
  }
  return {
    action: actionMap[kind.value],
    fileName,
    meta: dirPath
  }
})

const rowBadge = computed(() => {
  if (props.tool.status === 'running' || props.tool.status === 'error') return ''
  if (kind.value === 'read' && readCodeInfo.value?.lineCount) {
    return `${readCodeInfo.value.lineCount} 行`
  }
  if (kind.value === 'search' && visibleResult.value) {
    const lines = visibleResult.value.split('\n').filter(line => line.trim()).length
    if (lines > 0 && lines <= 500) return `${lines} 条`
  }
  return ''
})

const summary = computed(() => {
  if (kind.value === 'question') return parsedInput.value.questions?.[0]?.question || '询问用户'
  const input = parsedInput.value
  const path = input.file_path || input.path || input.fileName
  const name = props.tool.name || '工具调用'
  if (/^glob$/i.test(name)) {
    return compactSummary('查找文件', [input.pattern, input.path && `于 ${input.path}`].filter(Boolean).join(' · '))
  }
  if (/^grep$/i.test(name)) {
    return compactSummary('搜索代码', [input.pattern && `“${input.pattern}”`, input.path && `于 ${input.path}`].filter(Boolean).join(' · '))
  }
  if (/search/i.test(name)) {
    return compactSummary('搜索', [input.query || input.search_query, input.limit && `前 ${input.limit} 条`].filter(Boolean).join(' · '))
  }
  if (/scrape|fetch/i.test(name)) {
    return compactSummary('抓取网页', input.url || input.urls?.join(' · ') || input.query || '')
  }
  const cmd = input.command || input.query || input.pattern
  let source = name
  if (cmd) source = String(cmd)
  else if (path) source = `${source} ${path}`
  const line = String(source).replace(/\s+/g, ' ').trim()
  return line.length > 180 ? `${line.slice(0, 179)}…` : line
})

const compactSummary = (name, details) => {
  const line = [name, details].filter(Boolean).join(' · ').replace(/\s+/g, ' ').trim()
  return line.length > 220 ? `${line.slice(0, 219)}…` : line
}

const questionAnswer = computed(() => visibleResult.value.replace(/^User has answered your questions:\s*/i, '').replace(/\.?\s*You can now continue[\s\S]*$/i, '').trim())

const copyResult = async () => {
  let textToCopy = String(visibleResult.value)
  if (kind.value === 'write' && typeof parsedInput.value.content === 'string') {
    textToCopy = parsedInput.value.content
  } else if (kind.value === 'edit') {
    const edited = props.tool.toolUseResult?.newString ?? parsedInput.value.new_string
    if (typeof edited === 'string') textToCopy = edited
  } else if (showReadCode.value && readCodeInfo.value?.code) {
    textToCopy = readCodeInfo.value.code
  }
  try {
    await navigator.clipboard.writeText(textToCopy)
    copied.value = true
    setTimeout(() => { copied.value = false }, 1500)
  } catch {
    copied.value = false
  }
}
</script>

<style scoped>
/* 折叠行文件摘要排版 */
.step-tool-lead-icon.is-error {
  color: #d05252;
}

.step-tool-file-summary {
  display: flex;
  align-items: baseline;
  gap: 6px;
}

.step-tool-action {
  flex: none;
  color: var(--soft);
  font-size: var(--font-size-ui);
}

.step-tool-filename {
  flex: none;
  color: var(--text-secondary);
  font-weight: 500;
}

.step-tool-meta {
  min-width: 0;
  overflow: hidden;
  color: var(--soft);
  font-size: 12px;
  text-overflow: ellipsis;
}

.step-tool-badge {
  flex: none;
  color: var(--soft);
  font-family: var(--font-mono);
  font-size: 11.5px;
}

.step-tool-status.is-error {
  color: #d05252;
  font-weight: 500;
}

/* 富内容工具详情卡片固定头部，滚动交由内部容器承接 */
.step-tool-details.is-rich-card {
  display: flex;
  max-height: 480px;
  flex-direction: column;
  overflow: hidden;
}

.step-tool-detail-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--text-secondary);
  font-weight: 500;
}

.detail-title-icon {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--soft);
}

.step-tool-detail-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
}

/* 轻量状态与元信息标签 */
.detail-status-pill {
  padding: 1px 6px;
  border-radius: 999px;
  background: #eceef1;
  color: var(--muted);
  font-size: 11px;
  font-weight: 500;
}

.detail-status-pill.is-running {
  background: #eaf2ff;
  color: #2563eb;
}

.detail-status-pill.is-error {
  background: #fcecef;
  color: #d05252;
}

.tool-meta-chip {
  flex: none;
  padding: 1px 7px;
  border-radius: 5px;
  background: #eceef1;
  color: #5b6370;
  font-family: var(--font-mono);
  font-size: 11px;
}

.tool-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 6px 0 4px;
}

/* 问答类工具样式 */
.tool-question p {
  margin: 10px 0 8px;
  color: var(--text);
  font-size: var(--font-size-ui);
  line-height: 1.65;
}

.tool-answer-options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tool-answer-options span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  border-radius: 7px;
  background: #eff0f2;
  color: var(--muted);
  font-size: 12px;
}

.tool-answer-options .chosen {
  background: #e4e8ed;
  color: #24292f;
  font-weight: 500;
}

.option-check {
  width: 12px;
  height: 12px;
  color: #2e8b57;
}

/* 右上角悬浮复制按钮：常态隐藏，悬停卡片时轻柔显现 */
.tool-floating-copy {
  position: absolute;
  top: 8px;
  right: 8px;
  z-index: 2;
  background: rgba(243, 244, 246, 0.9);
  opacity: 0;
  transition: opacity var(--duration-fast) var(--ease), background var(--duration-fast) var(--ease), color var(--duration-fast) var(--ease);
}

.step-tool-details:hover .tool-floating-copy,
.tool-floating-copy:focus-visible {
  opacity: 1;
}

.tool-floating-copy:hover {
  background: rgba(15, 23, 42, 0.08);
}

.tool-answer {
  margin: 8px 0 0;
  padding: 8px 0 0;
  border-top: 1px solid rgba(15, 23, 42, 0.05);
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

/* 文件路径条 */
.tool-file-path {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 0 0 6px;
  padding-right: 26px;
  color: #6b7280;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.tool-file-path .icon {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--soft);
}

.tool-file-path-text {
  min-width: 0;
  flex: 1;
  font-family: var(--font-mono);
}

/* 命令行与搜索语句（内嵌于统一输出框顶部） */
.tool-command-line {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 12.5px;
  line-height: 1.55;
  white-space: pre;
}

.tool-command-sigil {
  flex: none;
  color: var(--soft);
  user-select: none;
}

.tool-command-code {
  font: inherit;
}

/* 变更行数统计 */
.tool-diff-stats,
.step-tool-diff-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
}

.tool-diff-stats .is-added,
.step-tool-diff-stats .is-added {
  color: #2e8b57;
  font-weight: 600;
}

.tool-diff-stats .is-removed,
.step-tool-diff-stats .is-removed {
  color: #d05252;
  font-weight: 600;
}

.tool-rich-surface {
  min-height: 0;
  margin: 2px 0;
}

/* 通用代码/输出区：与 step-tool-details 底色统一，去除嵌套外框 */
.tool-code-box {
  max-height: 280px;
  margin: 0;
  padding: 0;
  overflow: auto;
  overscroll-behavior-x: contain;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.6;
}

.tool-code-part {
  margin: 0;
  font: inherit;
  white-space: pre;
}

.tool-code-part.is-input {
  color: var(--muted);
}

.tool-code-part.waiting {
  color: var(--soft);
}

.tool-code-divider {
  height: 1px;
  margin: 7px 0;
  background: rgba(15, 23, 42, 0.045);
}

.tool-code-box::-webkit-scrollbar,
.tool-command-box::-webkit-scrollbar,
.tool-error-box::-webkit-scrollbar {
  width: 7px;
  height: 7px;
}

.tool-code-box::-webkit-scrollbar-track,
.tool-command-box::-webkit-scrollbar-track,
.tool-error-box::-webkit-scrollbar-track {
  background: transparent;
}

.tool-code-box::-webkit-scrollbar-thumb,
.tool-command-box::-webkit-scrollbar-thumb,
.tool-error-box::-webkit-scrollbar-thumb {
  border: 2px solid transparent;
  border-radius: 999px;
  background: rgba(15, 23, 42, 0.14);
  background-clip: content-box;
}

.tool-code-box::-webkit-scrollbar-thumb:hover,
.tool-command-box::-webkit-scrollbar-thumb:hover,
.tool-error-box::-webkit-scrollbar-thumb:hover {
  background: rgba(15, 23, 42, 0.28);
  background-clip: content-box;
}

/* 失败输出区：保持与输出框一致的极简底色与滚动限高，不使用红色背景块 */
.tool-error-box {
  max-height: 280px;
  margin: 8px 0 0;
  padding: 8px 0 0;
  overflow: auto;
  overscroll-behavior-x: contain;
  border-top: 1px solid rgba(15, 23, 42, 0.06);
  background: transparent;
  color: var(--text-secondary);
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
