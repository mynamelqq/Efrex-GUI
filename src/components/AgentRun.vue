<template>
  <div class="agent-run">
    <button type="button" class="agent-run-toggle" :class="{ running: message.status === 'running' }" :aria-expanded="!!message.thinkingExpanded" @click="message.thinkingExpanded = !message.thinkingExpanded">
      <span v-if="message.status === 'running'" class="run-indicator"></span><span>{{ message.status === 'running' ? '思考中' : duration }}</span><span v-if="message.status === 'running'" class="run-duration">{{ duration }}</span><Icon name="chevron-down" class="run-chevron" :class="{ expanded: message.thinkingExpanded }" />
    </button>
    <div v-if="message.thinkingExpanded" class="agent-run-details">
      <div v-for="(step, index) in visibleSteps" :key="index" class="agent-step">
        <div v-if="step.reasoning" class="agent-step-reasoning">{{ step.reasoning }}</div>
        <MarkdownMessage v-if="step.content" :text="step.content" class="agent-step-text" />
        <ToolActivityGroup v-if="step.tools?.length" :tools="step.tools" />
      </div>
      <div v-if="!visibleSteps.length && message.status === 'running'" class="agent-step-pending">正在思考…</div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import Icon from './Icon.vue'
import MarkdownMessage from './MarkdownMessage.vue'
import ToolActivityGroup from './ToolActivityGroup.vue'

const props = defineProps({ message: { type: Object, required: true }, now: { type: Number, required: true } })
const formatDuration = milliseconds => {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}
const duration = computed(() => {
  const end = props.message.runEndedAt || props.now
  return `用时 ${formatDuration(end - props.message.runStartedAt)}`
})
const visibleSteps = computed(() => {
  const steps = props.message.steps || []
  const current = props.message.currentStep
  return props.message.status === 'running' && current && (current.reasoning || current.content || current.tools?.length)
    ? [...steps, current]
    : steps
})
</script>
