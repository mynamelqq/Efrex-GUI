<template>
  <div ref="pickerRef" class="permission-picker">
    <button
      type="button"
      class="permission-pill"
      :class="[`is-${currentOption.tone}`, { 'is-open': open }]"
      :disabled="disabled"
      :title="`${currentOption.title} · 输入框内 Shift+Tab`"
      aria-haspopup="menu"
      :aria-expanded="open"
      @click="toggle"
    >
      <span>{{ currentOption.title }}</span>
    </button>

    <Transition name="permission-menu">
      <div v-if="open" class="permission-menu" role="menu" aria-label="权限模式">
        <div class="permission-menu-header">
          <span class="permission-menu-title">权限模式</span>
          <span class="permission-menu-shortcut">输入框内 Shift+Tab</span>
        </div>

        <div class="permission-menu-list">
          <button
            v-for="option in PERMISSION_OPTIONS"
            :key="option.mode"
            type="button"
            role="menuitemradio"
            :disabled="disabled"
            class="permission-menu-item"
            :class="[`is-${option.tone}`, { 'is-active': option.mode === currentOption.mode }]"
            :aria-checked="option.mode === currentOption.mode"
            @click="selectMode(option.mode)"
          >
            <span class="permission-menu-icon">
              <Icon :name="option.icon" />
            </span>
            <span class="permission-menu-copy">
              <span class="permission-menu-name">{{ option.title }}</span>
              <span class="permission-menu-desc">{{ option.description }}</span>
            </span>
            <Icon
              v-if="option.mode === currentOption.mode"
              name="check"
              class="permission-menu-check"
            />
          </button>
        </div>
      </div>
    </Transition>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from './Icon.vue'

const PERMISSION_OPTIONS = [
  {
    mode: 'default',
    title: 'Default',
    description: '执行敏感操作前始终请求批准',
    icon: 'hand',
    tone: 'default'
  },
  {
    mode: 'plan',
    title: 'Plan Mode',
    description: '仅只读分析与规划，不修改文件',
    icon: 'plan-mode',
    tone: 'plan'
  },
  {
    mode: 'acceptEdits',
    title: 'Accept edits',
    description: '自动批准文件编辑，命令仍需确认',
    icon: 'shield-code',
    tone: 'accept'
  },
  {
    mode: 'bypassPermissions',
    title: 'Bypass',
    description: '跳过全部权限确认，直接执行操作',
    icon: 'shield-alert',
    tone: 'danger'
  }
]

const props = defineProps({
  modelValue: { type: String, default: 'default' },
  disabled: Boolean
})

const emit = defineEmits(['update:modelValue'])

const pickerRef = ref(null)
const open = ref(false)

const currentOption = computed(() =>
  PERMISSION_OPTIONS.find(item => item.mode === props.modelValue) || PERMISSION_OPTIONS[0]
)

const toggle = () => {
  if (props.disabled) return
  open.value = !open.value
}

const selectMode = mode => {
  if (props.disabled) return
  open.value = false
  if (mode !== props.modelValue) emit('update:modelValue', mode)
}

const handleDismiss = event => {
  if (event.type === 'keydown') {
    if (event.key === 'Escape') open.value = false
    return
  }
  if (!pickerRef.value?.contains(event.target)) open.value = false
}

onMounted(() => {
  document.addEventListener('click', handleDismiss)
  document.addEventListener('keydown', handleDismiss)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDismiss)
  document.removeEventListener('keydown', handleDismiss)
})
</script>
