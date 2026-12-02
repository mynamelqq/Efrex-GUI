<template>
  <div class="step-tool" :class="{ expanded: tool.expanded }">
    <button type="button" class="step-tool-row" :aria-expanded="!!tool.expanded" @click="tool.expanded = !tool.expanded">
      <Icon :name="isRead ? 'book' : 'terminal'" />
      <span class="step-tool-summary" :title="summary">{{ summary }}</span>
      <span v-if="tool.status === 'running' || tool.status === 'error' || tool.status === 'cancelled'" class="step-tool-status">{{ tool.status === 'running' ? '执行中' : tool.status === 'error' ? '失败' : '已停止' }}</span>
      <Icon name="chevron-down" class="step-tool-chevron" />
    </button>
    <div v-if="tool.expanded" class="step-tool-details">
      <div class="step-tool-detail-header">
        <span>{{ detailTitle }}</span>
        <button v-if="tool.result != null" type="button" class="step-tool-copy" :aria-label="copied ? '已复制' : '复制输出'" :title="copied ? '已复制' : '复制输出'" @click="copyResult"><Icon :name="copied ? 'check' : 'copy'" /></button>
      </div>
      <div v-if="command" class="step-tool-command"><span>$</span><code>{{ command }}</code></div>
      <pre v-else-if="tool.input !== undefined" class="step-tool-input">{{ formattedInput }}</pre>
      <pre class="step-tool-output" :class="{ waiting: tool.result == null }">{{ tool.result == null ? '等待结果…' : visibleResult }}</pre>
      <div class="step-tool-footer"><Icon v-if="tool.status !== 'running'" :name="tool.status === 'done' ? 'check' : 'close'" /><span>{{ tool.status === 'running' ? '执行中' : tool.status === 'done' ? '成功' : tool.status === 'cancelled' ? '已停止' : '失败' }}</span></div>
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
const isRead = computed(() => /read|glob|grep/i.test(props.tool.name || ''))
const detailTitle = computed(() => /powershell|bash|shell|exec|terminal/i.test(props.tool.name || '') ? 'Shell' : props.tool.name || '工具')
const command = computed(() => {
  const input = parsedInput.value
  return input.command || input.query || ''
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
  const input = parsedInput.value
  const path = input.file_path || input.path || input.fileName
  const command = input.command || input.query || input.pattern
  let source = props.tool.name || '工具调用'
  if (/^read$/i.test(source) && path) source = `${props.tool.status === 'running' ? '正在读取' : '已读取'} ${String(path).split(/[\\/]/).pop()}`
  else if (command) source = String(command)
  else if (path) source = `${source} ${path}`
  const line = String(source).replace(/\s+/g, ' ').trim()
  return line.length > 100 ? `${line.slice(0, 99)}…` : line
})
const copyResult = async () => {
  try {
    await navigator.clipboard.writeText(String(visibleResult.value))
    copied.value = true
    setTimeout(() => { copied.value = false }, 1500)
  } catch { copied.value = false }
}
</script>
