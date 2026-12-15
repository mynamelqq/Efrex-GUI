<template>
  <dialog
    ref="dialog"
    class="bypass-dialog"
    aria-labelledby="bypass-title"
    aria-describedby="bypass-description bypass-workspace"
    @cancel.prevent="$emit('decide', false)"
    @click.self="$emit('decide', false)"
  >
    <section class="bypass-content">
      <header>
        <span class="bypass-symbol"><Icon name="shield-alert" /></span>
        <h2 id="bypass-title">启用 Bypass 模式？</h2>
      </header>
      <p id="bypass-description">
        Agent 可直接修改文件和执行命令，无需确认。<br />
        仅对当前会话生效，重启应用后自动关闭。
      </p>
      <div id="bypass-workspace">
        <Icon name="folder" />
        <span>{{ workspace }}</span>
      </div>
      <footer>
        <button type="button" class="bypass-cancel" autofocus @click="$emit('decide', false)">取消</button>
        <button type="button" class="bypass-confirm" @click="$emit('decide', true)">启用 Bypass</button>
      </footer>
    </section>
  </dialog>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from './Icon.vue'

defineProps({ workspace: { type: String, required: true } })
defineEmits(['decide'])
const dialog = ref(null)
onMounted(() => dialog.value.showModal())
onBeforeUnmount(() => dialog.value.close())
</script>

<style scoped>
.bypass-dialog {
  width: min(420px, calc(100vw - 48px));
  padding: 0;
  border: 0;
  border-radius: 18px;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 16px 64px rgb(22 26 34 / 12%), 0 2px 10px rgb(22 26 34 / 5%);
}

.bypass-dialog::backdrop {
  background: rgb(24 28 36 / 18%);
  backdrop-filter: blur(3px);
}

.bypass-content {
  padding: 24px;
}

header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.bypass-symbol {
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border-radius: 11px;
  background: #fcf0e7;
  color: #a14318;
  font-size: 22px;
}

h2 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  line-height: 1.4;
}

p {
  margin: 16px 0 12px;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.75;
}

#bypass-workspace {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--surface-subtle);
  color: var(--text-secondary);
  font-size: 13px;
  line-height: 20px;
  overflow-wrap: anywhere;
  user-select: text;
}

#bypass-workspace .icon {
  margin-top: 2px;
  color: var(--soft);
  font-size: 16px;
}

footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 24px;
}

button {
  height: 36px;
  padding: 0 16px;
  border-radius: 9px;
  font-size: var(--font-size-ui);
  font-weight: 500;
  transition: background var(--duration-fast) var(--ease);
}

button:focus-visible {
  outline-offset: 2px;
}

.bypass-cancel {
  background: var(--surface-subtle);
}

.bypass-cancel:hover {
  background: var(--surface-hover);
}

.bypass-confirm {
  background: var(--text);
  color: var(--surface);
}

.bypass-confirm:hover {
  background: #383c42;
}

@media (prefers-reduced-motion: no-preference) {
  .bypass-dialog[open] {
    animation: bypass-open var(--duration-fast) var(--ease);
  }

  @keyframes bypass-open {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.985);
    }
  }
}
</style>
