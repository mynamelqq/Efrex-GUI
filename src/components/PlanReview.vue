<template>
  <section class="plan-review" aria-label="实施计划">
    <div class="plan-header">
      <button
        type="button"
        class="plan-heading"
        :aria-expanded="expanded"
        :aria-label="(expanded ? '折叠' : '展开') + title"
        @click="expanded = !expanded"
      >
        <Icon name="bulb" />
        <strong :title="title">{{ expanded ? '计划' : title }}</strong>
        <span role="status">{{ status }}</span>
        <Icon name="chevron-right" class="plan-chevron" />
      </button>
      <PlanToolbar v-if="expanded && plan" v-model:rating="rating" :title="title" :plan="plan" />
    </div>
    <div v-if="expanded" class="plan-body">
      <MarkdownMessage v-if="plan" :text="plan" />
      <p v-else class="plan-note">尚未写入计划，是否退出计划模式？</p>
      <div v-if="active" class="plan-actions">
        <input
          v-if="plan"
          v-model="feedback"
          aria-label="修改意见"
          placeholder="填写修改意见…"
          @keydown.enter.exact="submitFeedback"
        >
        <button type="button" class="plan-revise" @click="decide(false)">继续规划</button>
        <button type="button" class="plan-approve" :disabled="!!feedback.trim()" @click="decide(true)">
          <Icon name="check" />{{ plan ? '批准并执行' : '退出计划模式' }}
        </button>
      </div>
      <p v-else-if="review.declined && review.feedback" class="plan-note">{{ review.feedback }}</p>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { markdownTitle } from '../markdown.js'
import Icon from './Icon.vue'
import MarkdownMessage from './MarkdownMessage.vue'
import PlanToolbar from './PlanToolbar.vue'

const props = defineProps({
  tool: { type: Object, required: true },
  permission: Object
})
const emit = defineEmits(['decide'])
const feedback = ref('')
const review = computed(() => props.tool.planReview)
const plan = computed(() => review.value.plan?.trim() ? review.value.plan : '')
const title = computed(() => markdownTitle(plan.value) || '实施计划')
const expanded = ref(false)
const rating = ref(0)
const active = computed(() => props.tool.status === 'running' &&
  props.permission?.tool === 'ExitPlanMode' && props.permission.id === review.value.requestId)
watch(active, pending => {
  expanded.value = pending
}, { immediate: true })

const status = computed(() => {
  if (active.value) return '待确认'
  if (review.value.declined) return '已请求修改'
  if (props.tool.status === 'done') return plan.value ? '已批准' : '已退出'
  if (props.tool.status === 'running') return '等待处理'
  return '未批准'
})

function decide(allowed) {
  if (active.value) emit('decide', { id: review.value.requestId, allowed, feedback: feedback.value.trim() })
}

function submitFeedback(event) {
  if (event.isComposing || !feedback.value.trim()) return
  event.preventDefault()
  decide(false)
}
</script>

<style scoped>
.plan-review {
  margin: 12px 0 18px;
  border-radius: 14px;
  background: var(--surface);
  box-shadow: inset 0 0 0 1px rgb(0 0 0 / 8%);
  overflow-wrap: anywhere;
}

.plan-header,
.plan-heading,
.plan-actions,
.plan-actions button {
  display: flex;
  align-items: center;
  gap: 6px;
}

.plan-header {
  flex-wrap: wrap;
  padding: 8px 12px;
}

.plan-heading {
  min-width: 0;
  flex: 1 1 150px;
  padding: 5px 6px;
  border-radius: 7px;
  background: transparent;
  text-align: left;
  color: var(--text-secondary);
  font-size: 13px;
}

.plan-heading[aria-expanded="true"] {
  color: var(--muted);
}

.plan-heading > .icon:first-child {
  font-size: 17px;
}

.plan-heading:hover {
  background: var(--surface-subtle);
}

.plan-chevron {
  flex: none;
  color: var(--muted);
}

.plan-heading[aria-expanded="true"] .plan-chevron {
  transform: rotate(90deg);
}

.plan-body {
  padding: 8px 20px 18px;
}

.plan-heading strong {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}

.plan-heading span {
  flex: none;
  margin-left: auto;
  color: var(--muted);
  font-size: 12px;
}

.plan-heading[aria-expanded="true"] span {
  margin-left: 4px;
}

.plan-actions {
  flex-wrap: wrap;
  justify-content: flex-end;
  margin-top: 18px;
}

.plan-actions input {
  flex: 1 1 200px;
  min-width: 0;
  padding: 9px 12px;
  border: 0;
  border-radius: 9px;
  outline: none;
  background: var(--surface-subtle);
  color: var(--text);
  font: inherit;
  font-size: 13px;
}

.plan-actions button {
  padding: 9px 12px;
  border-radius: 9px;
  font-size: 13px;
  font-weight: 500;
}

.plan-revise {
  background: transparent;
  color: var(--text-secondary);
}

.plan-revise:hover {
  background: #ebeeee;
}

.plan-approve {
  background: #263a37;
  color: #fff;
}

.plan-approve:hover:enabled {
  background: #164c44;
}

.plan-approve:disabled {
  opacity: 0.45;
}

.plan-note {
  margin: 12px 0 0;
  color: var(--text-secondary);
  font-size: 13px;
  white-space: pre-wrap;
}
</style>
