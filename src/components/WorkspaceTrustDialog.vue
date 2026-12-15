<template>
  <dialog ref="dialog" class="workspace-trust-dialog" aria-labelledby="workspace-trust-title" @cancel.prevent="$emit('decide', false)">
    <h2 id="workspace-trust-title">信任此项目？</h2>
    <p class="workspace-trust-path">{{ workspace }}</p>
    <p>Agent 可读取项目文件、修改代码和执行命令。请仅信任来源可靠的项目。</p>
    <p v-if="error" class="settings-error" role="alert">{{ error }}</p>
    <div class="settings-actions">
      <button type="button" class="secondary-button" autofocus :disabled="saving" @click="$emit('decide', false)">取消</button>
      <button type="button" class="settings-save" :disabled="saving" @click="$emit('decide', true)">{{ saving ? '保存中…' : '信任并加入' }}</button>
    </div>
  </dialog>
</template>

<script setup>
import { onMounted, ref } from 'vue'

defineProps({ workspace: { type: String, required: true }, saving: Boolean, error: { type: String, default: '' } })
defineEmits(['decide'])
const dialog = ref(null)
onMounted(() => dialog.value.showModal())
</script>

<style scoped>
.workspace-trust-dialog {
  width: min(460px, calc(100vw - 48px));
  padding: 28px;
  border: 0;
  border-radius: 20px;
  background: #fff;
  color: #37352f;
  box-shadow: 0 18px 70px rgb(0 0 0 / 12%);
}

.workspace-trust-dialog::backdrop {
  background: rgb(0 0 0 / 16%);
}

.workspace-trust-dialog h2 {
  margin: 0 0 16px;
  font-size: 20px;
  font-weight: 600;
}

.workspace-trust-dialog p {
  margin: 0 0 20px;
  font-size: var(--font-size-ui);
  line-height: 1.7;
  color: #787774;
}

.workspace-trust-dialog .workspace-trust-path {
  padding: 12px 16px;
  border-radius: 10px;
  background: #f5f5f4;
  color: #37352f;
  overflow-wrap: anywhere;
}
</style>
