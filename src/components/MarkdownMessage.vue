<template>
  <div class="chat-text markdown-content" v-html="html" @click="handleClick"></div>
</template>

<script setup>
import { computed } from 'vue'
import { renderMarkdown } from '../markdown.js'

const props = defineProps({ text: { type: String, default: '' } })
const html = computed(() => renderMarkdown(props.text))

const handleClick = async event => {
  const copyBtn = event.target.closest?.('[data-copy-code]')
  if (copyBtn && event.currentTarget.contains(copyBtn)) {
    const codeEl = copyBtn.closest('.md-code-block')?.querySelector('pre code')
    if (!codeEl) return
    try {
      await navigator.clipboard.writeText(codeEl.textContent || '')
      copyBtn.textContent = '已复制'
      copyBtn.classList.add('is-copied')
      setTimeout(() => {
        copyBtn.textContent = '复制'
        copyBtn.classList.remove('is-copied')
      }, 1500)
    } catch { /* Clipboard permission denied. */ }
    return
  }

  const link = event.target.closest?.('a')
  if (!link || !event.currentTarget.contains(link)) return
  event.preventDefault()
  window.agent?.openExternal(link.href)
}
</script>
