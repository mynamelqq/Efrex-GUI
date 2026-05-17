<template>
  <svg viewBox="0 0 24 24" aria-hidden="true" v-html="path"></svg>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  name: { type: String, required: true }
})

const icons = {
  home: '<path d="M3 10.5 12 3l9 7.5M6.75 9.5V21h10.5V9.5"/>',
  agents: '<path d="M8 13a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm8 8a4 4 0 1 1 0-8 4 4 0 0 1 0 8ZM14 5h4m-2-2v4M6 21c0-3.314 2.686-6 6-6"/>',
  folder: '<path d="M3 7.5h6l2 2H21v9.75A1.75 1.75 0 0 1 19.25 21H4.75A1.75 1.75 0 0 1 3 19.25V7.5Z"/>',
  flow: '<path d="M7 6h3v3H7zM14 15h3v3h-3zM14 6h3v3h-3zM10 7.5h4M8.5 9.5v5h7V15"/>',
  settings: '<path d="m12 3 1.4 2.7 3-.1.8 2.9 2.6 1.5-1.5 2.6 1.5 2.6-2.6 1.5-.8 2.9-3-.1L12 21l-1.4-2.7-3 .1-.8-2.9-2.6-1.5 1.5-2.6L3.2 10l2.6-1.5.8-2.9 3 .1L12 3Zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/>',
  code: '<path d="m9 8-4 4 4 4M15 8l4 4-4 4M13 6l-2 12"/>',
  bulb: '<path d="M12 3a6.5 6.5 0 0 0-4.2 11.45c.78.66 1.2 1.33 1.2 2.05V17h6v-.5c0-.72.42-1.39 1.2-2.05A6.5 6.5 0 0 0 12 3Zm-2 17h4m-3 2h2"/>',
  terminal: '<path d="m5 8 4 4-4 4M11 16h8M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/>',
  bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<path d="m21 21-4.35-4.35M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z"/>',
  bell: '<path d="M6 9a6 6 0 1 1 12 0v4l2 3H4l2-3V9Zm4 10h4"/>',
  help: '<path d="M12 18h.01M9.09 9a3 3 0 1 1 5.82 1c0 2-3 2-3 4"/>',
  mic: '<path d="M12 15a3 3 0 0 0 3-3V7a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3Zm0 0v4m-4-4a4 4 0 0 0 8 0"/>',
  send: '<path d="M4 20 20 12 4 4l3 8-3 8Zm3-8h7"/>',
  spark: '<path d="m12 3 1.2 4.8L18 9l-4.8 1.2L12 15l-1.2-4.8L6 9l4.8-1.2L12 3Z"/>',
  minus: '<path d="M6 12h12"/>',
  maximize: '<path d="M6.75 6.75h10.5v10.5H6.75z"/>',
  restore: '<path d="M9 9h8v8H9zM7 15H5V5h10v2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>'
}

const path = computed(() => icons[props.name] || '')
</script>

<style scoped>
svg {
  width: 100%;
  height: 100%;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
