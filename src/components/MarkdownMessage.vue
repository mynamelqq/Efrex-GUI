<template>
  <div class="chat-text markdown-content" v-html="html" @click="openLink"></div>
</template>

<script setup>
import { computed } from 'vue'
import { renderMarkdown } from '../markdown.js'

const props = defineProps({ text: { type: String, default: '' } })
const html = computed(() => renderMarkdown(props.text))

const openLink = event => {
  const link = event.target.closest?.('a')
  if (!link || !event.currentTarget.contains(link)) return
  event.preventDefault()
  window.agent?.openExternal(link.href)
}
</script>
