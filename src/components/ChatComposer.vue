<template>
  <div class="chat-compose" @dragover.prevent @drop.prevent="handleDrop">
    <AttachmentStrip
      :items="attachments"
      @remove="removeAttachment"
      @reselect="reselectAttachment"
      @preview="$emit('preview-images', $event)"
    />
    <textarea
      ref="textareaRef"
      v-model="draft"
      rows="2"
      aria-label="输入后续指令"
      aria-keyshortcuts="Shift+Tab Control+Enter"
      placeholder="输入后续指令，Ctrl+Enter 运行"
      @paste="onPaste"
      @keydown.ctrl.enter.prevent="submit"
      @keydown.shift.tab.exact="cyclePermissionMode"
    ></textarea>
    <div class="chat-compose-toolbar">
      <div class="chat-compose-tools">
        <button
          class="square-button"
          type="button"
          :disabled="sessionLoading"
          aria-label="添加文件"
          title="添加文件"
          @click="pickFiles"
        >
          <Icon name="plus" />
        </button>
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
import { useAutoResizeTextarea } from '../composables/useAutoResizeTextarea.js'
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

useAutoResizeTextarea(textareaRef, () => draft.value)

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
  if (disabled.value || (!draft.value.trim() && !attachments.value.length)) return
  const rawAttachments = [...attachments.value]
  emit('send', { text: draft.value.trim(), ...buildPayload(), rawAttachments })
}
</script>
