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
      :permission="session.permissionQueue[0]"
      @review-plan="$emit('review-plan', $event)"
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
      <div v-if="timeDividerFor(index, message)" class="message-time-divider">
        <time :datetime="timeDividerFor(index, message).iso">
          <span class="message-time-date">{{ timeDividerFor(index, message).dateLabel }}</span><span class="message-time-clock">{{ ' ' + timeDividerFor(index, message).timeLabel }}</span>
        </time>
      </div>
      <MessageImages v-if="message.images?.length" :images="message.images" @preview-images="$emit('preview-images', $event)" />
      <div v-if="message.content" class="chat-text">
        <template v-for="(part, partIndex) in tokenizeUserContent(message)" :key="partIndex">
          <span v-if="part.type === 'skill'" class="user-skill-token"><span class="user-skill-slash">/</span><span class="user-skill-name">{{ part.name }}</span></span>
          <template v-else>{{ part.text }}</template>
        </template>
      </div>
      <MessageActions
        v-if="message.content"
        :copied="copiedMessage === message"
        :show-more="false"
        :timestamp="message.createdAt"
        @copy="$emit('copy', message)"
      />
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
import { computeTimeDividerIndices, formatMessageTimeParts } from '../utils/message-time.js'
import AssistantMessage from './AssistantMessage.vue'
import CompactionStatus from './CompactionStatus.vue'
import MessageActions from './MessageActions.vue'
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
defineEmits(['preview-images', 'view-changes', 'copy', 'branch', 'open-origin', 'review-plan'])

const lastAssistantIndex = computed(() => props.session.messages.findLastIndex(message => message.role === 'assistant'))
const { range, visible, vMeasure } = useMessageWindow(props)

const timeDividerIndices = computed(() => computeTimeDividerIndices(props.session.messages))

function timeDividerFor(index, message) {
  if (!timeDividerIndices.value.has(index)) return null
  return formatMessageTimeParts(message.createdAt)
}

const sessionSkillNames = computed(() => {
  const names = new Set()
  for (const item of props.session?.skills || []) {
    if (item?.name) names.add(item.name)
  }
  return names
})

function tokenizeUserContent(message) {
  const text = String(message?.content || '')
  if (!text.includes('/')) return [{ type: 'text', text }]

  const allowed = new Set(sessionSkillNames.value)
  for (const name of message?.skills || []) {
    if (name) allowed.add(name)
  }
  if (allowed.size === 0) return [{ type: 'text', text }]

  const parts = []
  const pattern = /\/([a-zA-Z0-9:_-]+)/g
  let lastIndex = 0
  let match
  while ((match = pattern.exec(text)) !== null) {
    const name = match[1]
    const beforeChar = match.index > 0 ? text[match.index - 1] : ''
    const afterIndex = match.index + match[0].length
    const afterChar = afterIndex < text.length ? text[afterIndex] : ''
    const prevWasSkill = parts.length > 0 && parts[parts.length - 1].type === 'skill' && lastIndex === match.index
    const validBefore = match.index === 0 || /\s/.test(beforeChar) || prevWasSkill
    const validAfter = afterIndex === text.length || /\s|\//.test(afterChar)
    if (allowed.has(name) && validBefore && validAfter) {
      if (match.index > lastIndex) {
        parts.push({ type: 'text', text: text.slice(lastIndex, match.index) })
      }
      parts.push({ type: 'skill', name })
      lastIndex = afterIndex
    }
  }
  if (lastIndex < text.length) {
    parts.push({ type: 'text', text: text.slice(lastIndex) })
  }
  return parts.length ? parts : [{ type: 'text', text }]
}
</script>

<style scoped>
.user-skill-token {
  display: inline-flex;
  align-items: baseline;
  white-space: nowrap;
}

.user-skill-slash {
  color: #8ea9c9;
  font-weight: 400;
}

.user-skill-name {
  color: #0b63ce;
  font-weight: 450;
}
</style>
