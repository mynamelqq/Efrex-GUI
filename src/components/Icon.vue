<template>
  <svg class="icon" viewBox="0 0 24 24" aria-hidden="true" v-html="path"></svg>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  name: { type: String, required: true }
})

const icons = {
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 15v2a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-2"/>',
  enlarge: '<path d="M4 9V5a1 1 0 0 1 1-1h4m6 0h4a1 1 0 0 1 1 1v4m0 6v4a1 1 0 0 1-1 1h-4m-6 0H5a1 1 0 0 1-1-1v-4"/>',
  thumb: '<path d="M7.5 10 11 4c.8-1.6 3-.8 3 1v4h4.4a2 2 0 0 1 2 2.4l-1.5 7a2 2 0 0 1-2 1.6H10l-2.5-1M3.5 10h4v10h-4z"/>',
  present: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="m10 8 5 2.5-5 2.5zM12 17v4m-4 0h8"/>',
  trash: '<path d="M3.5 6.5h17M9 6.5V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M6 6.5l.8 12.6a2 2 0 0 0 2 1.9h6.4a2 2 0 0 0 2-1.9L18 6.5M10 10.5v6M14 10.5v6"/>',
  personalize: '<path d="M4 7h5m4 0h7M4 17h9m4 0h3"/><circle cx="11" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
  context: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9h9"/>',
  enter: '<path d="M20 5v7a2 2 0 0 1-2 2H4m5-5-5 5 5 5"/>',
  power: '<path d="M12 3v9M6.5 5.8a9 9 0 1 0 11 0"/>',
  server: '<rect x="3" y="4" width="18" height="6" rx="2"/><rect x="3" y="14" width="18" height="6" rx="2"/><path d="M7 7h1M7 17h1"/>',
  loader: '<circle class="loader-track" cx="12" cy="12" r="8.5"/><circle class="loader-arc" cx="12" cy="12" r="8.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  home: '<path d="M3 10.5 12 3l9 7.5M6.75 9.5V21h10.5V9.5"/>',
  agents: '<path d="M8 13a4 4 0 1 1 0-8 4 4 0 0 1 0 8Zm8 8a4 4 0 1 1 0-8 4 4 0 0 1 0 8ZM14 5h4m-2-2v4M6 21c0-3.314 2.686-6 6-6"/>',
  refresh: '<path d="M20 10a8 8 0 1 0-.9 6M20 4.5V10h-5.5"/>',
  'folder-plus': '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M9 13.5h6m-3-3v6"/>',
  folder: '<path d="M3.75 6.75a2 2 0 0 1 2-2h3.43a2 2 0 0 1 1.48.66l1.18 1.3a2 2 0 0 0 1.48.66h4.93a2 2 0 0 1 2 2v7.88a2 2 0 0 1-2 2H5.75a2 2 0 0 1-2-2V6.75Z"/>',
  'project-folder': '<path d="M3.5 6.75A2.25 2.25 0 0 1 5.75 4.5h3.1c.64 0 1.24.28 1.66.76l1.08 1.24c.42.48 1.02.75 1.66.75h5A2.25 2.25 0 0 1 20.5 9.5v7.75a2.25 2.25 0 0 1-2.25 2.25H5.75a2.25 2.25 0 0 1-2.25-2.25V6.75Z"/><path d="M3.5 10.25h17" opacity=".45"/>',
  'project-folder-open': '<path d="M3.5 17.25V6.75A2.25 2.25 0 0 1 5.75 4.5h3.1c.64 0 1.24.28 1.66.76l1.08 1.24c.42.48 1.02.75 1.66.75h4.5a2 2 0 0 1 2 2v1.25"/><path d="M3.68 17.85 5.32 11.4a2 2 0 0 1 1.94-1.5h12.3a1.5 1.5 0 0 1 1.45 1.88l-1.56 6.07a2.25 2.25 0 0 1-2.18 1.65H5.5a2 2 0 0 1-1.82-1.65Z"/>',
  file: '<path d="M6 3h8l4 4v14H6V3Zm8 0v5h5"/>',
  image: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m4 17 4.5-4 3 2.5 3.5-4 5.5 5.5"/>',
  book: '<path d="M12 6.5c-2-1.4-4.7-2-8-1.5v13c3.3-.5 6 .1 8 1.5 2-1.4 4.7-2 8-1.5V5c-3.3-.5-6 .1-8 1.5Zm0 0v13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m4 7 7 5a1.7 1.7 0 0 0 2 0l7-5"/>',
  chat: '<path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l1.4-3.1A7.5 7.5 0 1 1 20 11.5Z"/>',
  flow: '<path d="M7 6h3v3H7zM14 15h3v3h-3zM14 6h3v3h-3zM10 7.5h4M8.5 9.5v5h7V15"/>',
  settings: '<path d="m12 3 1.4 2.7 3-.1.8 2.9 2.6 1.5-1.5 2.6 1.5 2.6-2.6 1.5-.8 2.9-3-.1L12 21l-1.4-2.7-3 .1-.8-2.9-2.6-1.5 1.5-2.6L3.2 10l2.6-1.5.8-2.9 3 .1L12 3Zm0 5a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/>',
  code: '<path d="m9 8-4 4 4 4M15 8l4 4-4 4M13 6l-2 12"/>',
  bulb: '<path d="M12 3a6.5 6.5 0 0 0-4.2 11.45c.78.66 1.2 1.33 1.2 2.05V17h6v-.5c0-.72.42-1.39 1.2-2.05A6.5 6.5 0 0 0 12 3Zm-2 17h4m-3 2h2"/>',
  terminal: '<path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z"/><path d="m5 8 4 4-4 4"/><path class="terminal-cursor" d="M11 16h8"/>',
  bolt: '<path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  pencil: '<path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/><path d="m14 6 4 4"/>',
  wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/>',
  'new-task': '<path d="M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6"/><path d="M18.5 3.5a2.12 2.12 0 0 1 3 3L12 16l-4 1 1-4 9.5-9.5Z"/>',
  'arrow-up': '<path d="M12 19V5M6 11l6-6 6 6"/>',
  'arrow-down': '<path d="M12 5v14M6 13l6 6 6-6"/>',
  more: '<circle cx="6" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
  share: '<path d="M12 15V4m0 0-4 4m4-4 4 4M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/>',
  sliders: '<path d="M4 8h9m4 0h3M4 16h3m4 0h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  laptop: '<path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9H4V6ZM2 19h20"/>',
  'agent-mark': '<path d="M8.5 18.5h7.2a4.3 4.3 0 0 0 .8-8.52A5.5 5.5 0 0 0 6 11.2a3.8 3.8 0 0 0 2.5 7.3Z"/><path d="m9.5 12 2 1.8-2 1.8M13 15.6h2.2"/>',
  'panel-right': '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/>',
  search: '<path d="m21 21-4.35-4.35M10.5 18a7.5 7.5 0 1 1 0-15 7.5 7.5 0 0 1 0 15Z"/>',
  bell: '<path d="M6 9a6 6 0 1 1 12 0v4l2 3H4l2-3V9Zm4 10h4"/>',
  help: '<path d="M12 18h.01M9.09 9a3 3 0 1 1 5.82 1c0 2-3 2-3 4"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4m0-4h.01"/>',
  mic: '<path d="M12 15a3 3 0 0 0 3-3V7a3 3 0 1 0-6 0v5a3 3 0 0 0 3 3Zm0 0v4m-4-4a4 4 0 0 0 8 0"/>',
  send: '<path d="M4 20 20 12 4 4l3 8-3 8Zm3-8h7"/>',
  spark: '<path d="m12 3 1.2 4.8L18 9l-4.8 1.2L12 15l-1.2-4.8L6 9l4.8-1.2L12 3Z"/>',
  'chevron-down': '<path d="m7 9 5 5 5-5"/>',
  'chevron-left': '<path d="m14.5 6.5-5 5.5 5 5.5"/>',
  'chevron-right': '<path d="m9.5 6.5 5 5.5-5 5.5"/>',
  minus: '<path d="M6 12h12"/>',
  maximize: '<path d="M6.75 6.75h10.5v10.5H6.75z"/>',
  restore: '<path d="M9 9h8v8H9zM7 15H5V5h10v2"/>',
  sidebar: '<path d="M4 5h16v14H4zM9 5v14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  hand: '<path d="M18 11V6a2 2 0 0 0-4 0"/><path d="M14 10V4a2 2 0 0 0-4 0v2"/><path d="M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/>',
  'plan-mode': '<rect x="5" y="4" width="14" height="17" rx="3"/><rect x="9" y="2" width="6" height="4" rx="1.5" fill="var(--surface)"/><path d="m8.5 11 1 1 2-2M14 11h2M9 16h7"/>',
  'shield-code': '<path d="M12 3 5 6v5.5c0 4.6 3 8.1 7 9.5 4-1.4 7-4.9 7-9.5V6l-7-3Z"/><path d="m9.5 10 2 2-2 2M13 14h2"/>',
  'shield-alert': '<path d="M12 3 5 6v5.5c0 4.6 3 8.1 7 9.5 4-1.4 7-4.9 7-9.5V6l-7-3Z"/><path d="M12 8.5v4M12 15.5h.01"/>',
  pin: '<path d="M15.5 4.5 19.5 8.5l-1.8 1.8-1.2-.4-3.2 3.2.6 2.7-1.4 1.4-3.1-3.1L5 18.5l4.4-4.4-3.1-3.1 1.4-1.4 2.7.6 3.2-3.2-.4-1.2 2.3-1.3Z"/>',
  'external-link': '<path d="M14 5h5v5"/><path d="M10 14 19 5"/><path d="M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5"/>',
  diff: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 7.5v5M9.5 10h5M9.5 15.5h5"/>',
  'wrap-text': '<path d="M4 6h16M4 12h11.5a3 3 0 0 1 0 6H12m2-2-2 2 2 2M4 18h4"/>',
  fold: '<path d="m7 4.5 5 5 5-5M7 19.5l5-5 5 5"/>',
  unfold: '<path d="m7 9.5 5-5 5 5M7 14.5l5 5 5-5"/>',
  filter: '<path d="M4.5 7h15M7.5 12h9M10.5 17h3"/>',
  skill: '<path d="M12 3.5 13.7 8.8 19 10.5 13.7 12.2 12 17.5 10.3 12.2 5 10.5 10.3 8.8 12 3.5Z"/><path d="M18 16.5v3M16.5 18h3"/>'
}

const path = computed(() => icons[props.name] || '')
</script>

<style scoped>
.icon {
  width: 1em;
  height: 1em;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
