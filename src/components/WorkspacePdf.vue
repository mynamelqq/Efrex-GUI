<template>
  <div ref="container" class="pdf-container">
    <div class="pdfViewer"></div>
    <div v-if="status" class="pdf-status" role="status">{{ status }}</div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { getDocument, PDFWorker, AnnotationMode, AnnotationEditorType } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { EventBus, PDFViewer, PDFLinkService, PDFFindController } from 'pdfjs-dist/web/pdf_viewer.mjs'
import 'pdfjs-dist/web/pdf_viewer.css'

const props = defineProps({ data: Uint8Array, position: Object })
const emit = defineEmits(['count', 'ready', 'position'])
const container = ref(null)
const status = ref('读取中…')
const eventBus = new EventBus()
const linkService = new PDFLinkService({ eventBus })
const findController = new PDFFindController({ eventBus, linkService })
const controller = new AbortController()
let viewer
let task
let port
let worker

function find(query, step = 0) {
  if (!query) return eventBus.dispatch('findbarclose', {})
  eventBus.dispatch('find', {
    query,
    type: step ? 'again' : '',
    highlightAll: true,
    findPrevious: step < 0,
    caseSensitive: false,
    entireWord: false,
    matchDiacritics: false
  })
}
defineExpose({ find })

onMounted(async () => {
  try {
    viewer = new PDFViewer({
      container: container.value,
      eventBus,
      linkService,
      findController,
      annotationMode: AnnotationMode.DISABLE,
      annotationEditorMode: AnnotationEditorType.DISABLE,
      enableAutoLinking: false,
      abortSignal: controller.signal
    })
    linkService.setViewer(viewer)
    for (const name of ['updatefindmatchescount', 'updatefindcontrolstate']) {
      eventBus.on(name, event => emit('count', event.matchesCount))
    }
    eventBus.on('pagesinit', () => {
      viewer.currentScaleValue = 'auto'
      if (props.position) container.value.scrollTo(props.position)
      status.value = ''
      emit('ready')
    })
    port = new Worker(workerUrl, { type: 'module' })
    port.onerror = () => { status.value = 'PDF 加载失败' }
    worker = PDFWorker.create({ port })
    task = getDocument({ data: props.data, worker, useSystemFonts: true })
    const doc = await task.promise
    if (controller.signal.aborted) return
    linkService.setDocument(doc)
    viewer.setDocument(doc)
  } catch (error) {
    if (controller.signal.aborted) return
    console.error(error)
    status.value = error.name === 'PasswordException' ? '无法预览加密 PDF' : '无法预览此 PDF'
  }
})

onBeforeUnmount(() => {
  const el = container.value
  if (!status.value) emit('position', { top: el.scrollTop, left: el.scrollLeft })
  controller.abort()
  viewer?.setDocument(null)
  task?.destroy().finally(() => {
    worker.destroy()
    port.terminate()
  })
})
</script>

<style scoped>
.pdf-container {
  position: absolute;
  inset: 0;
  overflow: auto;
  scrollbar-width: thin;
  background: var(--surface-subtle);
}

.pdf-status {
  display: grid;
  height: 100%;
  place-items: center;
  color: var(--muted);
  font-size: 13px;
}
</style>
