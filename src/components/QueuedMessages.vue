<template>
  <section v-if="items.length" class="queued-messages" aria-label="待发送消息">
    <div class="queued-messages-heading"><Icon name="clock" /><span>待发送 · {{ items.length }}</span></div>
    <ul class="queued-messages-list">
      <li v-for="item in items" :key="item.id" class="queued-message">
        <span class="queued-message-text" :title="preview(item)">{{ preview(item) }}</span>
        <button
          type="button"
          class="queued-message-action queued-message-send"
          aria-label="立即发送并打断当前任务"
          title="立即发送并打断当前任务"
          @click="$emit('send-now', item.id)"
        ><Icon name="arrow-up" /></button>
        <button
          type="button"
          class="queued-message-action queued-message-edit"
          aria-label="编辑消息"
          title="编辑消息"
          @click="$emit('edit', item.id)"
        ><Icon name="pencil" /></button>
        <button
          type="button"
          class="queued-message-action queued-message-undo"
          aria-label="撤销发送"
          title="撤销发送"
          @click="$emit('remove', item.id)"
        ><Icon name="close" /></button>
      </li>
    </ul>
  </section>
</template>

<script setup>
import Icon from './Icon.vue'

defineProps({ items: { type: Array, default: () => [] } })
defineEmits(['send-now', 'edit', 'remove'])

const preview = item => item.payload.text || item.rawDraft.attachments.map(attachment => attachment.name || attachment.path || '图片').join('、') || '图片'
</script>

<style scoped>
.queued-messages {
  margin-bottom: 8px;
  padding: 10px 12px;
  border-radius: 14px;
  background: #f7f7f6;
}

.queued-messages-heading {
  display: flex;
  align-items: center;
  gap: 6px;
  color: #8b8b87;
  font-size: 11px;
}

.queued-messages-heading .icon {
  width: 13px;
  height: 13px;
}

.queued-messages-list {
  max-height: 144px;
  margin: 6px 0 0;
  padding: 0;
  overflow-y: auto;
  list-style: none;
}

.queued-message {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 32px;
}

.queued-message-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  color: #60605c;
  font-size: var(--font-size-ui);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.queued-message-action {
  display: grid;
  flex-shrink: 0;
  place-items: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #73736e;
  cursor: pointer;
}

.queued-message-action:hover {
  background: #eaeae7;
  color: #30302e;
}

.queued-message-action:focus-visible {
  outline: 2px solid #8b8b87;
  outline-offset: 2px;
}

.queued-message-action .icon {
  width: 16px;
  height: 16px;
}
</style>
