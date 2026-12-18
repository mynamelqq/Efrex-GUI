<template>
  <AgentRun
    v-if="message.status === 'running' || message.durationMs != null || message.steps?.some(step => step.content || step.tools?.length) || message.currentStep?.tools?.length || message.currentStep?.content || tasks.length"
    :message="message"
    :tasks="tasks"
    @preview-images="$emit('preview-images', $event)"
  />
  <div v-if="message.attachmentLoading" class="attachment-loading">
    正在读取附件<span class="loading-dots">···</span>
  </div>
  <CompactionStatus v-if="message.compaction && message.compaction !== 'running'" :status="message.compaction" />
  <PlanReview
    v-for="tool in reviews"
    :key="tool.id"
    :tool="tool"
    :permission="permission"
    @decide="$emit('review-plan', $event)"
  />
  <MarkdownMessage v-if="message.content" :text="message.content" :streaming="message.status === 'running'" />
  <ChangedFilesSummary
    v-if="message.status !== 'running'"
    :message="message"
    :workspace="workspace"
    @view-changes="$emit('view-changes', $event)"
  />
  <div v-if="message.status === 'error' && !message.content" class="assistant-status">
    本轮执行失败，已保留记录。
  </div>
  <div v-if="message.status === 'cancelled' && !message.content" class="assistant-status">
    已停止
  </div>
  <MessageActions
    v-if="message.status !== 'running' && message.content"
    :copied="copied"
    :can-branch="!!message.sourceUuid && idle"
    :branching="branching"
    :timestamp="message.runEndedAt ?? message.createdAt ?? message.runStartedAt"
    @copy="$emit('copy', message)"
    @branch="$emit('branch', message)"
  />
</template>

<script setup>
import { computed } from 'vue'
import PlanReview from './PlanReview.vue'
import AgentRun from './AgentRun.vue'
import CompactionStatus from './CompactionStatus.vue'
import MarkdownMessage from './MarkdownMessage.vue'
import ChangedFilesSummary from './ChangedFilesSummary.vue'
import MessageActions from './MessageActions.vue'

const props = defineProps({
  permission: Object,
  message: { type: Object, required: true },
  workspace: String,
  tasks: { type: Array, default: () => [] },
  idle: Boolean,
  copied: Boolean,
  branching: Boolean
})
const reviews = computed(() => [...props.message.steps, props.message.currentStep]
  .flatMap(step => step.tools.filter(tool => tool.planReview)))

defineEmits(['review-plan', 'preview-images', 'view-changes', 'copy', 'branch'])
</script>
