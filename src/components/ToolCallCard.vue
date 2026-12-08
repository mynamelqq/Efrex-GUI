<template>
  <div class="step-tool" :class="{ expanded: tool.expanded }">
    <button type="button" class="step-tool-row" :aria-expanded="!!tool.expanded" @click="tool.expanded = !tool.expanded">
      <Icon :name="toolIcon" />
      <span class="step-tool-summary" :class="{ running: tool.status === 'running' }" :title="summary">{{ summary }}</span>
      <span v-if="isDiffTool && (diffStats.additions || diffStats.removals)" class="step-tool-diff-stats">
        <span v-if="diffStats.additions" class="is-added">+{{ diffStats.additions }}</span>
        <span v-if="diffStats.removals" class="is-removed">-{{ diffStats.removals }}</span>
      </span>
      <span v-if="tool.status === 'running'" class="step-tool-status">执行中</span>
      <Icon name="chevron-right" class="step-tool-chevron" />
    </button>
    <div class="accordion-panel" :class="{ 'is-open': tool.expanded }" :aria-hidden="!tool.expanded">
      <div class="accordion-inner">
        <div class="step-tool-details-wrap">
          <div class="step-tool-details" :class="{ 'is-diff-card': isDiffTool }">
            <div class="step-tool-detail-header">
              <span>{{ detailTitle }}</span>
              <button
                v-if="canCopy"
                type="button"
                class="step-tool-copy"
                :aria-label="copied ? '已复制' : '复制输出'"
                :title="copied ? '已复制' : '复制输出'"
                @click="copyResult"
              >
                <Icon :name="copied ? 'check' : 'copy'" />
              </button>
            </div>
            <template v-if="kind === 'question'">
              <div v-for="item in parsedInput.questions || []" :key="item.question" class="tool-question">
                <p>{{ item.question }}</p>
                <div class="tool-answer-options">
                  <span v-for="option in item.options || []" :key="option.label" :class="{ chosen: visibleResult.includes(option.label) }">{{ option.label }}</span>
                </div>
              </div>
              <p v-if="tool.result != null" class="tool-answer">{{ questionAnswer }}</p>
            </template>
            <template v-else>
              <div v-if="filePath" class="tool-file-path">
                <Icon name="file" />
                <code class="tool-file-path-text">{{ filePath }}</code>
                <span v-if="isReplaceAll" class="tool-diff-tag">全部替换</span>
                <span v-if="isDiffTool && (diffStats.additions || diffStats.removals)" class="tool-diff-stats">
                  <span v-if="diffStats.additions" class="is-added">+{{ diffStats.additions }}</span>
                  <span v-if="diffStats.removals" class="is-removed">-{{ diffStats.removals }}</span>
                </span>
              </div>
              <div v-if="command" class="step-tool-command"><span>{{ kind === 'shell' ? '$' : '⌕' }}</span><code>{{ command }}</code></div>
              <StructuredDiff
                v-else-if="isDiffTool"
                class="tool-structured-diff"
                :hunks="diffHunks"
                :file-path="filePath"
                :dim="tool.status === 'running'"
                :max-lines="50"
              />
              <template v-else-if="filePath"></template>
              <pre v-else-if="tool.input !== undefined" class="step-tool-input">{{ formattedInput }}</pre>
              <pre
                v-if="showOutputBlock"
                class="step-tool-output tool-result"
                :class="{ waiting: tool.result == null, error: tool.status === 'error' }"
              >{{ tool.result == null ? (tool.status === 'running' ? '等待结果…' : '已停止') : visibleResult }}</pre>
            </template>
            <div v-if="tool.status === 'running'" class="step-tool-footer"><span>执行中</span></div>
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
import { createAddedFilePatch, createReplacePatch, summarizeHunks } from '../utils/structuredDiff.js'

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
  if (/edit/i.test(name)) return 'edit'
  if (/write/i.test(name)) return 'write'
  if (/read/i.test(name)) return 'read'
  if (/glob|grep|search|fetch/i.test(name)) return 'search'
  return 'other'
})

const isDiffTool = computed(() => kind.value === 'write' || kind.value === 'edit')
const isReplaceAll = computed(() => kind.value === 'edit' && Boolean(parsedInput.value.replace_all || props.tool.toolUseResult?.replaceAll))
const toolIcon = computed(() => ({ question: 'chat', shell: 'terminal', edit: 'code', write: 'file', read: 'book', search: 'search' })[kind.value] || 'code')
const detailTitle = computed(() => {
  if (kind.value === 'write') {
    if (props.tool.toolUseResult?.type === 'create') return '新建文件'
    if (props.tool.toolUseResult?.type === 'update') return '更新文件'
    return '写入文件'
  }
  if (kind.value === 'edit') {
    return parsedInput.value.old_string === '' ? '新建文件' : '编辑文件'
  }
  return ({ question: '问答', shell: '终端', read: '读取文件', search: '搜索' })[kind.value] || props.tool.name || '工具'
})
const filePath = computed(() => parsedInput.value.file_path || parsedInput.value.path || parsedInput.value.fileName || props.tool.toolUseResult?.filePath || '')

const command = computed(() => {
  const input = parsedInput.value
  return input.command || input.query || input.pattern || input.url || ''
})

const diffHunks = computed(() => {
  if (!isDiffTool.value) return []
  const structured = props.tool.toolUseResult
  if (Array.isArray(structured?.structuredPatch) && structured.structuredPatch.length > 0) {
    return structured.structuredPatch
  }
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

const showOutputBlock = computed(() => {
  if (!isDiffTool.value) return true
  return props.tool.result == null || props.tool.status === 'error'
})

const canCopy = computed(() => (
  props.tool.result != null
  || (kind.value === 'write' && typeof parsedInput.value.content === 'string')
  || (kind.value === 'edit' && typeof parsedInput.value.new_string === 'string')
))

const summary = computed(() => {
  if (kind.value === 'question') return parsedInput.value.questions?.[0]?.question || '询问用户'
  const input = parsedInput.value
  const path = input.file_path || input.path || input.fileName
  const name = props.tool.name || '工具调用'
  if (/^glob$/i.test(name)) {
    return compactSummary(name, [input.pattern, input.path && `于 ${input.path}`, input.cwd && `工作区 ${input.cwd}`].filter(Boolean).join(' · '))
  }
  if (/^grep$/i.test(name)) {
    return compactSummary(name, [input.pattern && `“${input.pattern}”`, input.path && `于 ${input.path}`, input.glob && `文件 ${input.glob}`].filter(Boolean).join(' · '))
  }
  if (/search/i.test(name)) {
    return compactSummary(name, [input.query || input.search_query, input.limit && `前 ${input.limit} 条`].filter(Boolean).join(' · '))
  }
  if (/scrape|fetch/i.test(name)) {
    return compactSummary(name, input.url || input.urls?.join(' · ') || input.query || '')
  }
  const cmd = input.command || input.query || input.pattern
  let source = name
  if (/^read$/i.test(source) && path) source = `${props.tool.status === 'running' ? '正在读取' : '已读取'} ${String(path).split(/[\\/]/).pop()}`
  else if (cmd) source = String(cmd)
  else if (path) source = `${source} ${path}`
  const line = String(source).replace(/\s+/g, ' ').trim()
  return line.length > 180 ? `${line.slice(0, 179)}…` : line
})

const compactSummary = (name, details) => {
  const line = [name, details].filter(Boolean).join('  ·  ').replace(/\s+/g, ' ').trim()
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
/* Diff 类工具详情卡片固定头部，滚动交由内部 Diff 容器承接 */
.step-tool-details.is-diff-card {
  display: flex;
  max-height: 480px;
  flex-direction: column;
  overflow: hidden;
}

.tool-question p {
  margin: 10px 0;
  color: var(--text);
  font-size: 13px;
  line-height: 1.6;
}

.tool-answer-options {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tool-answer-options span {
  padding: 5px 10px;
  border-radius: 7px;
  background: #eff0f2;
  color: #8b919a;
  font-size: 12px;
}

.tool-answer-options .chosen {
  background: #e4e8ed;
  color: #343b46;
}

.tool-answer {
  margin: 12px 0 2px;
  color: #606976;
  font-size: 12px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}

.tool-file-path {
  display: flex;
  align-items: center;
  gap: 7px;
  margin: 10px 0 8px;
  color: #747d89;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.tool-file-path .icon {
  width: 14px;
  height: 14px;
  flex: none;
}

.tool-file-path-text {
  min-width: 0;
  flex: 1;
}

/* 变更行数统计徽标与替换标签 */
.tool-diff-tag {
  flex: none;
  padding: 1px 6px;
  border-radius: 5px;
  background: #eceef1;
  color: #5b6370;
  font-size: 11px;
}

.tool-diff-stats {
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

/* 折叠行右侧变更行数统计 */
.step-tool-diff-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
}

.tool-structured-diff {
  margin: 4px 0 2px;
}

.tool-result {
  max-height: 240px;
  margin-top: 8px;
  overflow: auto;
}

.tool-result.error {
  color: var(--danger);
}
</style>
