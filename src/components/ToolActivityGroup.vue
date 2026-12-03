<template>
  <div class="tool-activity-group">
    <button type="button" class="tool-activity-toggle" :aria-expanded="expanded" @click="expanded = !expanded">
      <Icon :name="hasRead ? 'book' : 'terminal'" />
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
  if (/read|glob|grep/.test(name)) return 'read'
  if (/powershell|bash|shell|exec|terminal/.test(name)) return 'command'
  if (/edit|write/.test(name)) return 'edit'
  return 'other'
}
const hasRead = computed(() => props.tools.some(tool => kind(tool) === 'read'))
const summary = computed(() => {
  const categories = [...new Set(props.tools.map(kind))]
  const running = props.tools.some(tool => tool.status === 'running')
  if (categories.includes('read') && categories.includes('command') && categories.length === 2) {
    return running ? '正在读取文件并运行命令…' : '已读取文件运行了命令'
  }
  const action = categories.map(item => ({
    read: '读取文件',
    command: '运行命令',
    edit: '修改文件',
    other: '调用工具'
  })[item]).join('并')
  return `${running ? '正在' : '已'}${action}${running ? '…' : ''}`
})
</script>
