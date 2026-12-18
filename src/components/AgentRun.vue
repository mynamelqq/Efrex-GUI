<template>
  <div class="agent-run">
    <Transition name="task-checklist-fade">
      <TaskListV2 v-if="tasks.length" :tasks="tasks" />
    </Transition>
    <button
      v-if="hasSteps"
      type="button"
      class="agent-run-toggle"
      :class="{ running: message.status === 'running' }"
      :aria-expanded="!!message.thinkingExpanded"
      @click="toggleExpanded"
    >
      <CompactionStatus v-if="compacting" status="running" inline />
      <span v-else class="run-label" :title="runLabel">{{ heading }}</span>
      <Icon name="chevron-right" class="run-chevron" :class="{ expanded: message.thinkingExpanded }" />
    </button>
    <span
      v-else
      class="agent-run-toggle is-static"
      :class="{ running: message.status === 'running' }"
    >
      <CompactionStatus v-if="compacting" status="running" inline />
      <span v-else class="run-label" :title="runLabel">{{ heading }}</span>
    </span>
    <div v-if="hasSteps" class="accordion-panel" :class="{ 'is-open': message.thinkingExpanded }" :aria-hidden="!message.thinkingExpanded" :inert="!message.thinkingExpanded">
      <div class="accordion-inner">
        <div class="agent-run-details">
          <div v-for="(step, index) in visibleSteps" :key="index" class="agent-step">
            <MarkdownMessage v-if="step.content" :text="step.content" :streaming="step === message.currentStep" class="agent-step-text" />
            <ToolActivityGroup
              v-if="step.tools?.length"
              :tools="step.tools"
              @preview-image="previewImage"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'
import CompactionStatus from './CompactionStatus.vue'
import MarkdownMessage from './MarkdownMessage.vue'
import TaskListV2 from '../../agent/src/components/TaskListV2.vue'
import ToolActivityGroup from './ToolActivityGroup.vue'
import { buildToolActivitySummary } from '../utils/toolActivitySummary.js'

const IDLE_FALLBACK_HOLD_MS = 800
const TOOL_LABEL_INTERVAL_MS = 300

const emit = defineEmits(['preview-images'])
const props = defineProps({
  message: { type: Object, required: true },
  tasks: { type: Array, default: () => [] }
})
const activeTaskForm = computed(() => props.tasks.find(task => task.status === 'in_progress')?.activeForm || '')
const formatDuration = ms => {
  const totalSeconds = Math.max(1, Math.round(ms / 1000))
  if (totalSeconds < 60) return `用时 ${totalSeconds}s`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return seconds ? `用时 ${minutes}m ${seconds}s` : `用时 ${minutes}m`
}
const activeRunningSummary = computed(() => {
  if (props.message.status !== 'running') return ''
  const allSteps = [...(props.message.steps || [])]
  if (props.message.currentStep) allSteps.push(props.message.currentStep)
  const runningTools = []
  for (const step of allSteps) {
    for (const tool of step?.tools || []) {
      if (tool?.status === 'running') runningTools.push(tool)
    }
  }
  return runningTools.length ? buildToolActivitySummary(runningTools) : ''
})
const fallbackRunningLabel = computed(() => activeTaskForm.value || '思考中')
const displayedTool = ref('')
let lastChange = 0

// 仅监听实际摘要变化，流式内容和任务文案更新不会重置等待时间。
watch([() => props.message.status, activeRunningSummary], ([status, summary], _, onCleanup) => {
  if (status !== 'running') {
    displayedTool.value = ''
    return
  }
  if (summary === displayedTool.value) return

  const commit = () => {
    displayedTool.value = summary
    lastChange = performance.now()
  }
  const delay = summary
    ? TOOL_LABEL_INTERVAL_MS - (performance.now() - lastChange)
    : IDLE_FALLBACK_HOLD_MS
  if (!displayedTool.value || delay <= 0) {
    commit()
    return
  }
  const timer = setTimeout(commit, delay)
  onCleanup(() => clearTimeout(timer))
}, { immediate: true })

const compacting = computed(() => props.message.compaction === 'running')
const runLabel = computed(() => {
  if (props.message.status === 'running') {
    return displayedTool.value || fallbackRunningLabel.value
  }
  const { durationMs, durationEstimated } = props.message
  if (Number.isFinite(durationMs) && durationMs >= 0) {
    return (durationEstimated ? '约' : '') + formatDuration(durationMs)
  }
  return '执行过程'
})
const hasVisibleStepContent = step => Boolean(step && (step.content || step.tools?.length))
const visibleSteps = computed(() => {
  // 计划已在对话中独立展示，过程里不再重复展示审批工具。
  const steps = (props.message.steps || []).filter(hasVisibleStepContent)
  const current = props.message.currentStep
  if (props.message.status === 'running' && hasVisibleStepContent(current)) steps.push(current)
  return steps.map(step => step.tools.some(tool => tool.planReview)
    ? { ...step, tools: step.tools.filter(tool => !tool.planReview) }
    : step).filter(hasVisibleStepContent)
})
const hasSteps = computed(() => visibleSteps.value.length > 0)
const previewImage = image => {
  const images = visibleSteps.value.flatMap(step =>
    (step.tools || []).map(tool => tool.image).filter(Boolean)
  )
  emit('preview-images', { images, index: images.indexOf(image) })
}
// 展开后命令已在步骤中展示，标题保持简短，避免重复和跳动。
const heading = computed(() => {
  if (props.message.currentStep?.tools.some(tool => tool.planReview && tool.status === 'running')) return '等待确认计划'
  if (props.message.status === 'running' && props.message.thinkingExpanded && hasSteps.value) {
    return activeTaskForm.value || '执行中'
  }
  return runLabel.value
})
const toggleExpanded = () => {
  if (!hasSteps.value) return
  props.message.thinkingExpanded = !props.message.thinkingExpanded
}
</script>
