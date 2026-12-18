<template>
  <div class="chat-compose" @dragover.prevent @drop.prevent="handleDrop">
    <AttachmentStrip
      :items="attachments"
      @remove="removeAttachment"
      @reselect="reselectAttachment"
      @preview="$emit('preview-images', $event)"
    />
    <CommandTextarea
      :session="sessionTarget"
      :workspace="sessionTarget?.workspace || ''"
      ref="textareaRef"
      v-model="draft"
      aria-label="输入后续指令"
      aria-keyshortcuts="Shift+Tab Control+Enter"
      placeholder="输入后续指令，Ctrl+Enter 运行"
      @paste="onPaste"
      @plan="$emit('change-permission-mode', $event)"
      @submit="submit"
      @branch="emit('branch', $event)"
      @keydown.shift.tab.exact="cyclePermissionMode"
    />
    <div class="chat-compose-toolbar">
      <div class="chat-compose-tools">
        <ComposerActions
          :disabled="sessionLoading"
          :mode-disabled="permissionDisabled"
          :planning="permissionMode === 'plan'"
          @pick="pickFiles"
          @mode="$emit('change-permission-mode', $event); textareaRef?.focus()"
        />
        <PermissionModePicker
          :model-value="permissionMode"
          :disabled="sessionLoading || permissionDisabled"
          @update:model-value="$emit('change-permission-mode', $event)"
        />
      </div>
      <div class="chat-compose-actions">
        <button
          v-if="model"
          type="button"
          class="chat-model"
          :title="model"
          :disabled="sessionLoading"
          @click="$emit('open-settings')"
        >
          {{ model }}
        </button>
        <button v-if="busy && !hasInput" class="stop-button" type="button" @click="$emit('cancel')">停止</button>
        <button
          v-else
          class="send-button"
          type="button"
          :aria-label="busy ? '加入队列' : '运行'"
          :title="busy ? '加入队列' : '运行'"
          :disabled="sessionLoading || (!draft.trim() && !attachments.length)"
          @click="submit"
        >
          <Icon name="arrow-up" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import AttachmentStrip from './AttachmentStrip.vue'
import PermissionModePicker from './PermissionModePicker.vue'
import ComposerActions from './ComposerActions.vue'
import CommandTextarea from './CommandTextarea.vue'
import { usePasteAttachments } from '../composables/usePasteAttachments.js'

const props = defineProps({
  modelValue: { type: String, default: '' },
  sessionTarget: { type: Object, default: null },
  attachments: { type: Array, default: () => [] },
  model: { type: String, default: '' },
  permissionMode: { type: String, default: 'default' },
  permissionDisabled: Boolean,
  busy: Boolean,
  sessionLoading: Boolean
})

const emit = defineEmits([
  'update:modelValue',
  'update:attachments',
  'send',
  'branch',
  'cancel',
  'change-permission-mode',
  'open-settings',
  'preview-images'
])

const textareaRef = ref(null)
defineExpose({ focus: () => textareaRef.value?.focus() })
const disabled = computed(() => props.sessionLoading)
const hasInput = computed(() => !!props.modelValue.trim() || props.attachments.length > 0)

const shortcutModes = ['default', 'plan', 'acceptEdits']
const cyclePermissionMode = event => {
  if (disabled.value || event.defaultPrevented || event.isComposing) return
  if (props.permissionDisabled) return
  event.preventDefault()
  if (event.repeat) return
  // 从 Bypass 按快捷键时回到 Default，进入 Bypass 必须手动选择。
  const next = (shortcutModes.indexOf(props.permissionMode) + 1) % shortcutModes.length
  emit('change-permission-mode', shortcutModes[next])
}

const draft = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value)
})

const attachments = computed({
  get: () => props.attachments,
  set: value => emit('update:attachments', value)
})

const { addPickedPaths, reselectAttachment, handlePaste, handleDrop, removeAttachment, buildPayload } = usePasteAttachments({
  isDisabled: () => props.sessionLoading,
  itemsRef: attachments,
  getTarget: () => props.sessionTarget
})

const pickFiles = async () => {
  const target = props.sessionTarget
  const paths = await window.fileDialog?.pickFiles() || []
  await addPickedPaths(paths, target)
}

const onPaste = event => handlePaste(event, () => draft.value, next => { draft.value = next })

const submit = () => {
  if (textareaRef.value?.runCommand()) return
  const skills = textareaRef.value?.getSkills?.() || []
  if (disabled.value || (!draft.value.trim() && !attachments.value.length && !skills.length)) return
  const rawAttachments = [...attachments.value]
  emit('send', { text: draft.value.trim(), skills, ...buildPayload(), rawAttachments })
}
</script>
