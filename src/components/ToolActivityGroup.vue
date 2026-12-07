<template>
  <div class="tool-activity-group">
    <button type="button" class="tool-activity-toggle" :aria-expanded="expanded" @click="expanded = !expanded">
      <Icon :name="groupIcon" />
      <span>{{ summary }}</span>
      <Icon name="chevron-right" class="tool-activity-chevron" :class="{ expanded }" />
    </button>
    <div class="accordion-panel" :class="{ 'is-open': expanded }" :aria-hidden="!expanded">
      <div class="accordion-inner">
        <div class="tool-activity-list">
          <ToolCallCard v-for="(tool, index) in tools" :key="tool.id || index" :tool="tool" />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import ToolCallCard from './ToolCallCard.vue'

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
  const actions = joinActions(categories.value.map(item => actionLabels[item]))
  return `${running ? '正在' : '已'}${actions}${running ? '…' : ''}`
})
</script>
