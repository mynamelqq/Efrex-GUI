<template>
  <div class="agent-run">
    <button
      type="button"
      class="agent-run-toggle"
      :class="{ running: message.status === 'running' }"
      :aria-expanded="!!message.thinkingExpanded"
      @click="message.thinkingExpanded = !message.thinkingExpanded"
    >
      <span class="run-label">{{ message.status === 'running' ? '思考中' : '执行过程' }}</span>
      <Icon name="chevron-right" class="run-chevron" :class="{ expanded: message.thinkingExpanded }" />
    </button>
    <div class="accordion-panel" :class="{ 'is-open': message.thinkingExpanded }" :aria-hidden="!message.thinkingExpanded">
      <div class="accordion-inner">
        <div class="agent-run-details">
          <div v-for="(step, index) in visibleSteps" :key="index" class="agent-step">
            <div v-if="step.reasoning" class="agent-reasoning-group">
              <button
                type="button"
                class="agent-reasoning-toggle"
                :class="{ running: isReasoningRunning(step) }"
                :aria-expanded="expandedReasoning.has(index)"
                @click="toggleReasoning(index)"
              >
                <Icon name="bulb" />
                <span class="reasoning-label">推理过程</span>
                <Icon name="chevron-right" class="reasoning-chevron" :class="{ expanded: expandedReasoning.has(index) }" />
              </button>
              <div class="accordion-panel" :class="{ 'is-open': expandedReasoning.has(index) }" :aria-hidden="!expandedReasoning.has(index)">
                <div class="accordion-inner">
                  <div class="agent-step-reasoning">{{ step.reasoning }}</div>
                </div>
              </div>
            </div>
            <MarkdownMessage v-if="step.content" :text="step.content" class="agent-step-text" />
            <ToolActivityGroup v-if="step.tools?.length" :tools="step.tools" />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import MarkdownMessage from './MarkdownMessage.vue'
import ToolActivityGroup from './ToolActivityGroup.vue'

const props = defineProps({ message: { type: Object, required: true } })
const expandedReasoning = ref(new Set())
const toggleReasoning = index => {
  const next = new Set(expandedReasoning.value)
  if (next.has(index)) next.delete(index)
  else next.add(index)
  expandedReasoning.value = next
}
const isReasoningRunning = step => (
  props.message.status === 'running'
  && step === props.message.currentStep
  && !step.tools?.length
  && !step.content
)
const visibleSteps = computed(() => {
  const steps = props.message.steps || []
  const current = props.message.currentStep
  return props.message.status === 'running' && current && (current.reasoning || current.content || current.tools?.length)
    ? [...steps, current]
    : steps
})
</script>
