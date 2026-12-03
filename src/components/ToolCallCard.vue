<template>
  <div class="step-tool" :class="{ expanded: tool.expanded }">
    <button type="button" class="step-tool-row" :aria-expanded="!!tool.expanded" @click="tool.expanded = !tool.expanded">
      <Icon :name="toolIcon" />
      <span class="step-tool-summary" :class="{ running: tool.status === 'running' }" :title="summary">{{ summary }}</span>
      <span v-if="tool.status === 'running'" class="step-tool-status">执行中</span>
      <Icon name="chevron-right" class="step-tool-chevron" />
    </button>
    <div class="accordion-panel" :class="{ 'is-open': tool.expanded }" :aria-hidden="!tool.expanded">
      <div class="accordion-inner">
        <div class="step-tool-details-wrap">
          <div class="step-tool-details">
            <div class="step-tool-detail-header">
              <span>{{ detailTitle }}</span>
              <button v-if="tool.result != null" type="button" class="step-tool-copy" :aria-label="copied ? '已复制' : '复制输出'" :title="copied ? '已复制' : '复制输出'" @click="copyResult"><Icon :name="copied ? 'check' : 'copy'" /></button>
            </div>
            <template v-if="kind === 'question'">
              <div v-for="item in parsedInput.questions || []" :key="item.question" class="tool-question">
                <p>{{ item.question }}</p>
                <div class="tool-answer-options"><span v-for="option in item.options || []" :key="option.label" :class="{ chosen: visibleResult.includes(option.label) }">{{ option.label }}</span></div>
              </div>
              <p v-if="tool.result != null" class="tool-answer">{{ questionAnswer }}</p>
            </template>
            <template v-else>
            <div v-if="filePath" class="tool-file-path"><Icon name="file" /><code>{{ filePath }}</code></div>
            <div v-if="command" class="step-tool-command"><span>{{ kind === 'shell' ? '$' : '⌕' }}</span><code>{{ command }}</code></div>
            <template v-else-if="kind === 'edit'">
              <pre v-if="parsedInput.old_string" class="tool-diff removed">{{ parsedInput.old_string }}</pre>
              <pre v-if="parsedInput.new_string" class="tool-diff added">{{ parsedInput.new_string }}</pre>
            </template>
            <pre v-else-if="kind === 'write'" class="step-tool-input">{{ parsedInput.content }}</pre>
            <template v-else-if="filePath"></template>
            <pre v-else-if="tool.input !== undefined" class="step-tool-input">{{ formattedInput }}</pre>
            <pre class="step-tool-output tool-result" :class="{ waiting: tool.result == null }">{{ tool.result == null ? (tool.status === 'running' ? '等待结果…' : '已停止') : visibleResult }}</pre>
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

const props = defineProps({ tool: { type: Object, required: true } })
const copied = ref(false)
const formattedInput = computed(() => typeof props.tool.input === 'string' ? props.tool.input : JSON.stringify(props.tool.input, null, 2))
const parsedInput = computed(() => {
  if (typeof props.tool.input !== 'string') return props.tool.input || {}
  try {
    const value = JSON.parse(props.tool.input)
    return value && typeof value === 'object' ? value : { command: props.tool.input }
  } catch { return { command: props.tool.input } }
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
const toolIcon = computed(() => ({ question: 'chat', shell: 'terminal', edit: 'code', write: 'file', read: 'book', search: 'search' })[kind.value] || 'code')
const detailTitle = computed(() => ({ question: '问答', shell: '终端', edit: '编辑文件', write: '写入文件', read: '读取文件', search: '搜索' })[kind.value] || props.tool.name || '工具')
const filePath = computed(() => parsedInput.value.file_path || parsedInput.value.path || parsedInput.value.fileName || '')
const command = computed(() => {
  const input = parsedInput.value
  return input.command || input.query || input.pattern || input.url || ''
})
const visibleResult = computed(() => {
  const result = props.tool.result
  if (result == null) return ''
  if (typeof result !== 'string') return JSON.stringify(result, null, 2)
  try {
    const parsed = JSON.parse(result)
    if (parsed && typeof parsed === 'object') {
      const output = parsed.stdout || parsed.output || parsed.content
      return typeof output === 'string' ? output : JSON.stringify(output ?? parsed, null, 2)
    }
  } catch { /* Plain tool output. */ }
  return result
})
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
  const command = input.command || input.query || input.pattern
  let source = name
  if (/^read$/i.test(source) && path) source = `${props.tool.status === 'running' ? '正在读取' : '已读取'} ${String(path).split(/[\\/]/).pop()}`
  else if (command) source = String(command)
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
  try {
    await navigator.clipboard.writeText(String(visibleResult.value))
    copied.value = true
    setTimeout(() => { copied.value = false }, 1500)
  } catch { copied.value = false }
}
</script>

<style scoped>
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
  align-items: flex-start;
  gap: 7px;
  margin: 10px 0;
  color: #747d89;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.tool-file-path .icon {
  width: 14px;
  height: 14px;
  flex: none;
}

.tool-result {
  max-height: 240px;
  overflow: auto;
}

.tool-diff {
  max-height: 180px;
  margin: 6px 0;
  padding: 8px 10px;
  overflow: auto;
  border-radius: 6px;
  font: 12px/1.6 var(--font-mono);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.tool-diff.removed {
  background: #f8eeee;
  color: #976060;
}

.tool-diff.added {
  background: #edf4ef;
  color: #50745c;
}
</style>
