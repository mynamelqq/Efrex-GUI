<template>
  <div ref="root" class="attachment-picker" @keydown.esc.stop="close" @focusout="onBlur">
    <button
      ref="trigger"
      class="square-button"
      type="button"
      :disabled="disabled"
      aria-label="添加上下文"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="toggle"
      @keydown.down.prevent="toggle"
    >
      <Icon name="plus" />
    </button>
    <Transition name="attachment-menu">
      <div v-if="open" ref="menu" class="attachment-menu" role="menu" @keydown="navigate">
        <button type="button" role="menuitem" @click="choose('file')">
          <Icon name="file" />文件
        </button>
        <button v-if="home" type="button" role="menuitem" @click="choose('folder')">
          <Icon name="folder" />项目目录
        </button>
        <button type="button" role="menuitemcheckbox" :aria-checked="planning" :disabled="modeDisabled" @click="choose('plan')">
          <Icon name="plan-mode" />计划模式
          <Icon v-if="planning" class="action-check" name="check" />
        </button>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { nextTick, ref } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({ disabled: Boolean, modeDisabled: Boolean, planning: Boolean, home: Boolean })
const emit = defineEmits(['pick', 'mode'])
const root = ref(null)
const trigger = ref(null)
const menu = ref(null)
const open = ref(false)

function close() {
  open.value = false
  trigger.value?.focus()
}

async function toggle() {
  if (open.value) return close()
  open.value = true
  await nextTick()
  menu.value?.querySelector('button')?.focus({ preventScroll: true })
}

function onBlur(event) {
  if (!root.value.contains(event.relatedTarget)) open.value = false
}

function choose(action) {
  close()
  if (action === 'plan') emit('mode', props.planning ? 'default' : 'plan')
  else emit('pick', action)
}

function navigate(event) {
  if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return
  event.preventDefault()
  const items = [...menu.value.querySelectorAll('button:enabled')]
  const index = items.indexOf(event.target) + (event.key === 'ArrowUp' ? -1 : 1)
  items[(index + items.length) % items.length].focus()
}
</script>
