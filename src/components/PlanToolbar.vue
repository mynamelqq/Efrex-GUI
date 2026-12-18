<template>
  <div class="plan-toolbar" role="group" aria-label="计划操作">
    <small v-if="notice" role="status">{{ notice }}</small>
    <button type="button" title="下载 Markdown" aria-label="下载 Markdown" @click="save">
      <Icon name="download" />
    </button>
    <button type="button" title="复制 Markdown" aria-label="复制 Markdown" @click="copy">
      <Icon :name="copied ? 'check' : 'copy'" />
    </button>
    <button
      v-for="option in ratings"
      :key="option.value"
      type="button"
      :aria-label="option.label"
      :title="option.label"
      :aria-pressed="rating === option.value"
      @click="rating = rating === option.value ? 0 : option.value"
    >
      <Icon name="thumb" :class="{ inverted: option.value < 0 }" />
    </button>
    <button type="button" title="放大阅读" aria-label="放大阅读" @click="reading = true; reader.showModal()">
      <Icon name="enlarge" />
    </button>
    <dialog ref="reader" class="plan-reader" :aria-label="title" @close="reading = false">
      <header>
        <Icon name="bulb" />计划
        <button type="button" title="关闭" aria-label="关闭" @click="reader.close()"><Icon name="close" /></button>
      </header>
      <MarkdownMessage v-if="reading" :text="plan" />
    </dialog>
  </div>
</template>

<script setup>
import { onBeforeUnmount, ref } from 'vue'
import Icon from './Icon.vue'
import MarkdownMessage from './MarkdownMessage.vue'

const props = defineProps({
  title: { type: String, required: true },
  plan: { type: String, required: true }
})
const rating = defineModel('rating', { type: Number, default: 0 })
const ratings = [{ value: 1, label: '有帮助' }, { value: -1, label: '没有帮助' }]
const reader = ref(null)
const reading = ref(false)
const copied = ref(false)
const notice = ref('')
let timer

function report(message, success = false) {
  copied.value = success
  notice.value = message
  clearTimeout(timer)
  timer = setTimeout(() => {
    copied.value = false
    notice.value = ''
  }, 1800)
}

async function save() {
  try {
    if (await window.fileDialog.savePlan(props.title, props.plan)) report('已保存')
  } catch {
    report('保存失败')
  }
}

async function copy() {
  try {
    await navigator.clipboard.writeText(props.plan)
    report('', true)
  } catch {
    report('复制失败')
  }
}

onBeforeUnmount(() => clearTimeout(timer))
</script>

<style scoped>
.plan-toolbar,
.plan-reader header {
  display: flex;
  align-items: center;
  gap: 2px;
  color: var(--muted);
}

.plan-toolbar button {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font-size: 16px;
}

.plan-toolbar button:hover {
  background: var(--surface-subtle);
  color: var(--text);
}

.plan-toolbar button[aria-pressed="true"] {
  color: #087b6e;
  background: #edf7f5;
}

.inverted {
  transform: rotate(180deg);
}

.plan-reader {
  width: min(860px, 92vw);
  max-height: 88vh;
  margin: auto;
  padding: 0 32px 32px;
  border: 0;
  border-radius: 18px;
  background: var(--surface);
  color: var(--text);
  overscroll-behavior: contain;
}

.plan-reader::backdrop {
  background: rgb(20 24 30 / 20%);
}

.plan-reader header {
  position: sticky;
  top: 0;
  z-index: 1;
  gap: 6px;
  padding: 14px 0;
  background: var(--surface);
  font-size: 14px;
}

.plan-reader header button {
  margin-left: auto;
}
</style>
