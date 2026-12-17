<template>
  <div ref="viewport" class="word-viewport" @click.capture.prevent>
    <div ref="paper" class="word-paper" :style="{ zoom: fit * zoom / 100 }"></div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { renderAsync } from 'docx-preview'

const props = defineProps({ data: Uint8Array, zoom: Number })
const emit = defineEmits(['ready', 'error'])
const paper = ref(null)
const viewport = ref(null)
const fit = ref(1)
let observer

onMounted(async () => {
  // 文档中的样式只作用于自身，避免覆盖应用和其他文档。
  const root = paper.value.attachShadow({ mode: 'open' })
  const body = document.createElement('div')
  root.append(body)
  try {
    await renderAsync(props.data, body, body, {
      renderAltChunks: false,
      useBase64URL: true,
      inWrapper: false,
      ignoreLastRenderedPageBreak: false
    })
    if (!paper.value) return
    const pages = Array.from(body.querySelectorAll('section.docx'))
    if (!pages.length) return emit('error')
    for (const link of body.querySelectorAll('a')) link.removeAttribute('href')
    for (const page of pages) {
      page.style.margin = '0 auto 18px'
      page.style.backgroundColor ||= 'white'
      page.style.boxShadow = '0 3px 18px rgb(0 0 0 / 6%)'
    }
    observer = new ResizeObserver(() => {
      const width = viewport.value?.clientWidth
      if (!width) return
      const widest = Math.max(...pages.map(page => page.offsetWidth))
      fit.value = Math.max(0.1, Math.min(1, (width - 36) / widest))
    })
    observer.observe(viewport.value)
    emit('ready')
  } catch {
    if (paper.value) emit('error')
  }
})

onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.word-viewport {
  flex: 1;
  padding: 18px;
  overflow: auto;
  scrollbar-width: thin;
  user-select: text;
}

.word-paper {
  width: max-content;
  margin: 0 auto;
  line-height: normal;
}
</style>
