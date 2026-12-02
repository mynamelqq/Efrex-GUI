<template>
  <section class="tool-permission" aria-labelledby="tool-permission-title">
    <div class="permission-heading">
      <span class="permission-icon"><Icon name="terminal" /></span>
      <div class="permission-heading-text">
        <span class="permission-label">工具执行确认</span>
        <h3 id="tool-permission-title">{{ permission.tool }}</h3>
      </div>
    </div>

    <p v-if="permission.description" class="permission-description">{{ permission.description }}</p>

    <div v-if="permission.input !== undefined" class="permission-input">
      <span class="permission-section-label">调用参数</span>
      <pre>{{ JSON.stringify(permission.input, null, 2) }}</pre>
    </div>

    <div class="permission-buttons">
      <button class="permission-allow" type="button" @click="$emit('decide', true)">允许本次</button>
      <button class="permission-deny" type="button" @click="$emit('decide', false)">拒绝</button>
    </div>
  </section>
</template>

<script setup>
import Icon from './Icon.vue'

defineProps({
  permission: { type: Object, required: true }
})

defineEmits(['decide'])
</script>

<style scoped>
.tool-permission {
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-height: min(52vh, 480px);
  margin: 8px 0 14px;
  padding: 20px;
  overflow-y: auto;
  border: 1px solid rgba(0, 0, 0, .06);
  border-radius: 16px;
  background: #fff;
  color: #1f2329;
}

.permission-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.permission-icon {
  display: grid;
  width: 36px;
  height: 36px;
  flex: none;
  place-items: center;
  border-radius: 10px;
  background: #f7f7f8;
  color: #646a73;
}

.permission-icon :deep(svg) {
  width: 18px;
  height: 18px;
  stroke-width: 1.5;
}

.permission-heading-text { min-width: 0; }
.permission-label, .permission-section-label {
  color: #8f959e;
  font-size: 12px;
  line-height: 1.4;
}

h3 {
  margin: 2px 0 0;
  overflow-wrap: anywhere;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
}

.permission-description {
  max-height: 120px;
  margin: 0;
  overflow-y: auto;
  color: #646a73;
  font-size: 14px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.permission-input { min-width: 0; }
.permission-input pre {
  max-height: 150px;
  margin: 8px 0 0;
  padding: 12px 14px;
  overflow: auto;
  border-radius: 8px;
  background: #f7f7f8;
  color: #1f2329;
  font: 12px/1.65 Consolas, 'SFMono-Regular', monospace;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.permission-buttons {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.permission-buttons button {
  width: 100%;
  min-height: 40px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 500;
}

.permission-allow { background: #18181b; color: #fff; }
.permission-allow:hover { background: #303036; }
.permission-deny { background: #f7f7f8; color: #646a73; }
.permission-deny:hover { background: #efeff2; color: #1f2329; }
.permission-buttons button:focus-visible { outline: 2px solid #646a73; outline-offset: 2px; }

@media (max-width: 520px) {
  .tool-permission { padding: 16px; }
}
</style>
