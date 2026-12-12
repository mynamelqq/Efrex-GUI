<template>
  <div class="message-actions">
    <button
      type="button"
      class="message-action-btn"
      :data-tooltip="copied ? '已复制' : '复制'"
      :aria-label="copied ? '已复制' : '复制'"
      @click="$emit('copy')"
    >
      <Icon :name="copied ? 'check' : 'copy'" />
    </button>
    <button
      ref="moreButton"
      type="button"
      class="message-action-btn"
      aria-label="更多选项"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="toggleMenu"
    >
      <Icon name="more" />
    </button>
    <Teleport to="body">
      <Transition name="message-more-menu">
        <div v-if="open" ref="menu" class="message-more-menu" role="menu" aria-label="消息操作" :style="menuPosition">
          <button type="button" class="message-more-item" role="menuitem" :disabled="!canBranch || branching" @click="selectBranch">
            <Icon name="flow" />
            <span>分支到新的聊天</span>
          </button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, ref } from 'vue'
import Icon from './Icon.vue'

defineProps({ copied: Boolean, canBranch: Boolean, branching: Boolean })
const emit = defineEmits(['copy', 'branch'])

const open = ref(false)
const moreButton = ref(null)
const menu = ref(null)
const menuPosition = ref({ top: '0px', left: '0px' })

const selectBranch = () => {
  closeMenu()
  emit('branch')
}

const closeMenu = () => {
  if (!open.value) return
  open.value = false
  document.removeEventListener('pointerdown', handlePointerDown)
  document.removeEventListener('keydown', handleKeydown)
  document.removeEventListener('scroll', closeMenu, true)
  window.removeEventListener('resize', closeMenu)
  window.removeEventListener('blur', closeMenu)
}

const handlePointerDown = event => {
  if (!moreButton.value?.contains(event.target) && !menu.value?.contains(event.target)) closeMenu()
}

const handleKeydown = event => {
  if (event.key !== 'Escape') return
  event.preventDefault()
  closeMenu()
  moreButton.value?.focus()
}

const toggleMenu = async () => {
  if (open.value) {
    closeMenu()
    return
  }
  open.value = true
  await nextTick()
  if (!moreButton.value || !menu.value) return
  const anchor = moreButton.value.getBoundingClientRect()
  const bounds = menu.value.getBoundingClientRect()
  const margin = 8
  const top = anchor.top >= bounds.height + margin * 2
    ? anchor.top - bounds.height - margin
    : Math.min(window.innerHeight - bounds.height - margin, anchor.bottom + margin)
  const left = anchor.right + bounds.width + margin <= window.innerWidth
    ? anchor.right + margin
    : Math.max(margin, anchor.left - bounds.width - margin)
  menuPosition.value = { top: `${top}px`, left: `${left}px` }
  document.addEventListener('pointerdown', handlePointerDown)
  document.addEventListener('keydown', handleKeydown)
  document.addEventListener('scroll', closeMenu, true)
  window.addEventListener('resize', closeMenu)
  window.addEventListener('blur', closeMenu)
}

onBeforeUnmount(closeMenu)
</script>
