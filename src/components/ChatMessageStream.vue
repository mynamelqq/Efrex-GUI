<template>
  <div v-if="range.before" aria-hidden="true" :style="{ height: range.before + 'px' }"></div>
  <article
    v-for="{ message, index } in visible"
    :key="index"
    v-measure
    :data-message-index="index"
    class="chat-message"
    :class="[message.role, { 'is-virtual': range.virtual }]"
  >
    <AssistantMessage
      v-if="message.role === 'assistant'"
      :message="message"
      :workspace="session.workspace"
      :tasks="index === lastAssistantIndex ? session.tasks : undefined"
      :idle="session.status === 'idle'"
      :copied="copiedMessage === message"
      :branching="branchingMessage === message"
      @preview-images="$emit('preview-images', $event)"
      @view-changes="$emit('view-changes', $event)"
      @copy="$emit('copy', $event)"
      @branch="$emit('branch', $event)"
    />
    <CompactionStatus v-else-if="message.role === 'compact'" :status="message.status" />
    <template v-else>
      <MessageImages v-if="message.images?.length" :images="message.images" @preview-images="$emit('preview-images', $event)" />
      <div v-if="message.content" class="chat-text">{{ message.content }}</div>
    </template>
    <div
      v-if="session.branchOrigin && session.branchOrigin.messageUuid === message.sourceUuid"
      class="branch-origin"
      role="note"
    >
      <span class="branch-origin-pill">
        <Icon name="flow" />
        <span class="branch-origin-label">分支自</span>
        <button
          v-if="branchOriginTarget"
          type="button"
          class="branch-origin-title is-link"
          :title="`切换到原会话：${branchOriginTarget.title || session.branchOrigin.title}`"
          @click="$emit('open-origin')"
        >
          {{ branchOriginTarget.title || session.branchOrigin.title }}
        </button>
        <span
          v-else
          class="branch-origin-title is-missing"
          :title="`原会话「${session.branchOrigin.title}」已不存在`"
        >
          {{ session.branchOrigin.title }}
        </span>
      </span>
    </div>
  </article>
  <div v-if="range.after" aria-hidden="true" :style="{ height: range.after + 'px' }"></div>
</template>

<script setup>
import { computed } from 'vue'
import { useMessageWindow } from '../composables/useMessageWindow.js'
import AssistantMessage from './AssistantMessage.vue'
import CompactionStatus from './CompactionStatus.vue'
import MessageImages from './MessageImages.vue'
import Icon from './Icon.vue'

const props = defineProps({
  viewport: Object,
  follow: Boolean,
  session: { type: Object, required: true },
  copiedMessage: Object,
  branchingMessage: Object,
  branchOriginTarget: Object
})
defineEmits(['preview-images', 'view-changes', 'copy', 'branch', 'open-origin'])

const lastAssistantIndex = computed(() => props.session.messages.findLastIndex(message => message.role === 'assistant'))
const { range, visible, vMeasure } = useMessageWindow(props)
</script>
