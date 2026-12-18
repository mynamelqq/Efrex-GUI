<template>
  <Teleport to="body">
    <div ref="hint" class="editor-token-hint" role="tooltip" popover="manual">
      <strong>{{ command }}</strong>
      <span v-if="description">{{ description }}</span>
    </div>
  </Teleport>
</template>

<script setup>
import { nextTick, onBeforeUnmount, ref } from 'vue'

const hint = ref(null)
const command = ref('')
const description = ref('')
let timer
let anchor

function hide() {
  clearTimeout(timer)
  anchor = null
  hint.value?.hidePopover()
}

function show(event) {
  const token = event.target.closest('.editor-token')
  if (token === anchor) return
  hide()
  if (!token) return
  anchor = token
  timer = setTimeout(async () => {
    command.value = token.dataset.command
    description.value = token.dataset.description
    await nextTick()
    if (anchor !== token || !token.isConnected) return
    const box = hint.value
    const rect = token.getBoundingClientRect()
    box.showPopover()
    const left = rect.left + (rect.width - box.offsetWidth) / 2
    const top = rect.top - box.offsetHeight - 7
    box.style.left = Math.max(8, Math.min(left, innerWidth - box.offsetWidth - 8)) + 'px'
    box.style.top = (top >= 8 ? top : rect.bottom + 7) + 'px'
  }, 280)
}

onBeforeUnmount(hide)
defineExpose({ show, hide })
</script>

<style scoped>
.editor-token-hint {
  position: fixed;
  inset: auto;
  width: max-content;
  max-width: min(300px, 85vw);
  margin: 0;
  padding: 7px 10px;
  border: 0;
  border-radius: 9px;
  background: #292a2d;
  color: #fafafa;
  box-shadow: 0 4px 14px rgb(0 0 0 / 10%);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
  pointer-events: none;
}

.editor-token-hint strong {
  font-weight: 500;
}

.editor-token-hint span {
  display: -webkit-box;
  margin-top: 2px;
  overflow: hidden;
  color: #dedfe2;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 4;
}
</style>
