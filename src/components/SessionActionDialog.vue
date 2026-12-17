<template>
  <dialog ref="dialog" class="session-action" :class="deleting ? 'delete-session' : 'rename-session'" aria-labelledby="session-action-title" @cancel.prevent="close">
    <form class="settings-form" @submit.prevent="save">
      <h2 id="session-action-title">{{ deleting ? '删除会话？' : '重命名会话' }}</h2>
      <p v-if="deleting" class="delete-description">将永久删除「{{ session.title }}」及其草稿，无法撤销。</p>
      <input
        v-else
        ref="input"
        v-model="title"
        aria-label="会话名称"
        autocomplete="off"
        maxlength="120"
        :readonly="saving"
        @keydown.enter="avoidCompositionSubmit"
      />
      <p v-if="error" class="settings-error" role="alert">{{ error }}</p>
      <div class="settings-actions">
        <button type="button" class="secondary-button" :autofocus="deleting" :disabled="saving" @click="close">取消</button>
        <button v-if="deleting" type="submit" class="settings-save confirm-delete" :disabled="saving">删除</button>
        <button v-else type="submit" class="settings-save" :disabled="saving || !title.trim() || title.trim() === session.title">保存</button>
      </div>
    </form>
  </dialog>
</template>

<script setup>
import { onMounted, ref } from 'vue'

const props = defineProps({ session: { type: Object, required: true }, deleting: Boolean })
const emit = defineEmits(['close', 'saved', 'deleted'])
const dialog = ref(null)
const input = ref(null)
const title = ref(props.session.title)
const saving = ref(false)
const error = ref('')

onMounted(() => {
  dialog.value.showModal()
  input.value?.select()
})

function avoidCompositionSubmit(event) {
  if (event.isComposing) event.preventDefault()
}

function close() {
  if (saving.value) return
  dialog.value.close()
  emit('close')
}

async function save() {
  const name = title.value.trim()
  if (saving.value || (!props.deleting && (!name || name === props.session.title))) return
  saving.value = true
  error.value = ''
  try {
    const { sessionKey } = props.session
    if (props.deleting) {
      await window.agent.deleteSession({ sessionKey })
      emit('deleted', sessionKey)
    } else {
      await window.agent.renameSession({ sessionKey, title: name })
      emit('saved')
    }
  } catch (cause) {
    error.value = cause.message.replace(/^Error invoking remote method .*?: Error: /, '')
  } finally {
    saving.value = false
  }
  if (!error.value) close()
}
</script>

<style scoped>
.session-action {
  width: min(420px, calc(100vw - 48px));
  padding: 24px;
  border: 0;
  border-radius: 18px;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 12px 48px rgb(0 0 0 / 10%);
}

.session-action::backdrop {
  background: rgb(0 0 0 / 14%);
}

.session-action h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}

.delete-description {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.confirm-delete {
  background: var(--danger);
}

.confirm-delete:hover:not(:disabled) {
  background: var(--danger);
  filter: brightness(0.92);
}

.rename-session input {
  background: var(--surface-subtle);
  border: 0;
  outline: none;
}
</style>
