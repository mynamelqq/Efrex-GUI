<template>
  <h2>
    <input
      v-if="editing"
      ref="input"
      v-model="draft"
      aria-label="会话名称"
      autocomplete="off"
      maxlength="120"
      :readonly="saving"
      @keydown="handleKeydown"
      @blur="save"
    />
    <button
      v-else
      ref="trigger"
      type="button"
      aria-haspopup="menu"
      :aria-expanded="!!menu"
      :disabled="!session.sessionKey || !session.workspace"
      @click="toggleMenu"
      @contextmenu.prevent.stop="openMenu"
    >{{ title }}</button>
  </h2>
  <ProjectContextMenu
    :session="menu ? session : undefined"
    :anchor="trigger"
    :pinned="pinned"
    :x="menu?.x"
    :y="menu?.y"
    @action="$emit('action', $event)"
    @close="menu = null"
  />
</template>

<script setup>
import { nextTick, ref } from 'vue'
import ProjectContextMenu from './ProjectContextMenu.vue'

const props = defineProps({
  session: { type: Object, required: true },
  title: { type: String, required: true },
  pinned: Boolean
})
const emit = defineEmits(['action', 'saved', 'error'])
const trigger = ref(null)
const menu = ref(null)
const input = ref(null)
const editing = ref(false)
const saving = ref(false)
const draft = ref('')

function openMenu(event) {
  const rect = trigger.value.getBoundingClientRect()
  menu.value = event.type === 'contextmenu' && event.button === 2
    ? { x: event.clientX, y: event.clientY }
    : { x: rect.left, y: rect.bottom + 6 }
}

function toggleMenu(event) {
  if (menu.value) menu.value = null
  else openMenu(event)
}

async function startRename() {
  menu.value = null
  draft.value = props.title
  editing.value = true
  await nextTick()
  input.value?.select()
}

function handleKeydown(event) {
  if (event.isComposing || saving.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    editing.value = false
    nextTick(() => trigger.value?.focus())
  } else if (event.key === 'Enter') {
    event.preventDefault()
    void save()
  }
}

async function save() {
  if (!editing.value || saving.value) return
  const title = draft.value.trim()
  if (!title || title === props.title) {
    editing.value = false
    return
  }
  saving.value = true
  try {
    await window.agent.renameSession({ sessionKey: props.session.sessionKey, title })
    editing.value = false
    emit('saved')
  } catch (cause) {
    emit('error', cause.message.replace(/^Error invoking remote method .*?: Error: /, ''))
  } finally {
    saving.value = false
  }
}

defineExpose({ startRename })
</script>
