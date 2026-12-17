<template>
    <section>
      <h2>模型连接</h2>
      <form class="settings-form" @submit.prevent="submit">
        <label>服务类型<select v-model="provider"><option value="openai">OpenAI 兼容接口</option><option value="anthropic">Anthropic 接口</option></select></label>
        <label>API 地址<input v-model.trim="baseUrl" type="url" placeholder="https://api.example.com/v1" autocomplete="url" /></label>
        <label>模型名称<input v-model.trim="model" type="text" placeholder="输入模型名称" autocomplete="off" required /></label>
        <label>API 密钥<input v-model="apiKey" type="password" :placeholder="snapshot?.hasToken ? '已配置；留空则保持原密钥' : '输入 API 密钥'" autocomplete="new-password" /></label>
        <div class="settings-location" :title="snapshot?.file">{{ snapshot?.file || '读取配置路径…' }}</div>
        <p v-if="error" class="settings-error">{{ error }}</p>
        <div class="settings-actions"><button type="button" class="secondary-button" @click="$emit('close')">取消</button><button type="submit" class="settings-save" :disabled="saving || !model.trim() || (!apiKey.trim() && !snapshot?.hasToken)">{{ saving ? '保存中…' : '保存连接' }}</button></div>
      </form>
    </section>
</template>

<script setup>
import { ref, watch } from 'vue'

const props = defineProps({ snapshot: { type: Object, default: null }, saving: Boolean, error: { type: String, default: '' } })
const emit = defineEmits(['close', 'save'])
const provider = ref('openai')
const baseUrl = ref('')
const model = ref('')
const apiKey = ref('')
watch(() => props.snapshot, value => {
  if (!value) return
  provider.value = value.provider || 'openai'
  baseUrl.value = value.baseUrl || ''
  model.value = value.model || ''
  apiKey.value = ''
}, { immediate: true })
const submit = () => emit('save', { provider: provider.value, baseUrl: baseUrl.value, model: model.value, apiKey: apiKey.value })
</script>
