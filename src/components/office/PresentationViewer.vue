<template>
  <div class="deck" :class="{ 'deck-full': presenting }" @wheel="wheel">
    <nav v-show="!presenting" ref="rail" class="slide-rail" aria-label="幻灯片导航">
      <button
        v-for="n in count"
        :key="n"
        :aria-label="'第 ' + n + ' 页'"
        :aria-current="n === page ? 'page' : undefined"
        :title="'第 ' + n + ' 页'"
        @click="go(n)"
      ></button>
    </nav>
    <div ref="viewport" class="slide-viewport" @click="advance" @contextmenu.prevent="presenting && go(page - 1)">
      <div class="slide-paper" :style="{ width: width + 'px', height: height + 'px', zoom: scale }">
        <div ref="canvas" class="slide-canvas" @click.capture.prevent></div>
      </div>
    </div>
    <div v-if="count" class="slide-controls">
      <button class="chat-header-btn" title="上一页" aria-label="上一页" :disabled="page === 1" @click="go(page - 1)">
        <Icon name="chevron-left" />
      </button>
      <span aria-live="polite">{{ page }} / {{ count }}</span>
      <button class="chat-header-btn" title="下一页" aria-label="下一页" :disabled="page === count" @click="go(page + 1)">
        <Icon name="chevron-right" />
      </button>
      <button v-if="presenting" class="chat-header-btn" title="退出演示" aria-label="退出演示" @click="$emit('exit')">
        <Icon name="close" />
      </button>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { PptxViewer, RECOMMENDED_ZIP_LIMITS } from '@aiden0z/pptx-renderer'
import Icon from '../Icon.vue'

const props = defineProps({ data: Uint8Array, active: Boolean, zoom: Number, presenting: Boolean })
const emit = defineEmits(['ready', 'error', 'exit'])
const viewport = ref(null)
const rail = ref(null)
const canvas = ref(null)
const page = ref(1)
const count = ref(0)
const width = ref(960)
const height = ref(540)
const fit = ref(1)
const scale = computed(() => fit.value * props.zoom / 100)
const controller = new AbortController()
let viewer
let observer
let lastWheel = 0

function resize() {
  const el = viewport.value
  if (!el?.clientWidth || !el.clientHeight) return
  const pad = props.presenting ? 0 : 32
  fit.value = Math.max(0.01, Math.min((el.clientWidth - pad) / width.value, (el.clientHeight - pad) / height.value))
}

async function go(n) {
  if (!count.value || n < 1 || n > count.value || n === page.value) return
  page.value = n
  try {
    await viewer.renderSlide(n - 1)
    if (controller.signal.aborted) return
    viewport.value.scrollTo(0, 0)
    rail.value.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  } catch {
    if (!controller.signal.aborted) emit('error')
  }
}

function advance() {
  if (!props.presenting || window.getSelection()?.toString()) return
  if (page.value === count.value) emit('exit')
  else go(page.value + 1)
}

function wheel(event) {
  if (event.ctrlKey || !event.deltaY || !viewport.value.contains(event.target)) return
  if (viewport.value.scrollHeight > viewport.value.clientHeight + 1) return
  event.preventDefault()
  if (event.timeStamp - lastWheel < 300) return
  lastWheel = event.timeStamp
  go(page.value + Math.sign(event.deltaY))
}

function keydown(event) {
  if (!props.active || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
  if (event.target.closest('input, textarea, [contenteditable=true]')) return
  if (!props.presenting && !viewport.value.closest('.office-preview').contains(event.target) && event.target !== document.body) return
  if (event.key === ' ' && event.target.closest('button')) return
  if (['ArrowLeft', 'ArrowUp', 'PageUp'].includes(event.key)) go(page.value - 1)
  else if (['ArrowRight', 'ArrowDown', 'PageDown', ' '].includes(event.key)) go(page.value + 1)
  else if (event.key === 'Home') go(1)
  else if (event.key === 'End') go(count.value)
  else return
  event.preventDefault()
}

watch(() => props.presenting, async () => {
  await nextTick()
  resize()
  viewport.value?.scrollTo(0, 0)
})

onMounted(async () => {
  observer = new ResizeObserver(resize)
  observer.observe(viewport.value)
  window.addEventListener('keydown', keydown)
  try {
    viewer = new PptxViewer(canvas.value, {
      fitMode: 'none',
      externalMedia: 'block',
      pdfjs: false,
      zipLimits: RECOMMENDED_ZIP_LIMITS
    })
    await viewer.open(props.data, { renderMode: 'slide', signal: controller.signal })
    if (controller.signal.aborted) return
    if (!viewer.slideCount) return emit('error')
    count.value = viewer.slideCount
    width.value = viewer.slideWidth
    height.value = viewer.slideHeight
    await nextTick()
    resize()
    emit('ready')
  } catch {
    if (!controller.signal.aborted) emit('error')
  }
})

onBeforeUnmount(() => {
  controller.abort()
  observer.disconnect()
  viewer?.destroy()
  window.removeEventListener('keydown', keydown)
})
</script>

<style scoped>
.deck {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) 48px;
  min-height: 0;
  flex: 1;
}

.slide-rail {
  grid-row: 1 / 3;
  display: flex;
  flex-direction: column;
  overflow: auto;
  scrollbar-width: none;
  align-items: center;
  padding: 10px 0;
}

.slide-rail button {
  width: 28px;
  flex: none;
  padding: 5px 0;
  background: transparent;
}

.slide-rail button:first-child {
  margin-top: auto;
}

.slide-rail button:last-child {
  margin-bottom: auto;
}

.slide-rail button::after {
  display: block;
  content: '';
  width: 12px;
  height: 3px;
  margin: auto;
  background: #dedede;
  border-radius: 4px;
}

.slide-rail button:hover::after,
.slide-rail button[aria-current]::after {
  width: 20px;
  background: #303030;
}

.slide-viewport {
  display: flex;
  overflow: auto;
  scrollbar-width: thin;
  overscroll-behavior: contain;
}

.slide-paper {
  flex: none;
  margin: auto;
  background: white;
  box-shadow: 0 4px 22px rgb(0 0 0 / 7%);
  overflow: hidden;
  user-select: text;
}

.slide-canvas {
  width: 100%;
  height: 100%;
  line-height: normal;
}

.slide-controls {
  display: flex;
  align-items: center;
  justify-self: center;
  align-self: center;
  gap: 6px;
  padding: 2px;
  border-radius: 18px;
  background: var(--surface);
  color: var(--text-secondary);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  box-shadow: 0 2px 10px rgb(0 0 0 / 5%);
}

.deck-full {
  display: flex;
  background: black;
}

.deck-full .slide-viewport {
  flex: 1;
  overflow: hidden;
}

.deck-full .slide-controls {
  position: absolute;
  bottom: 8px;
  left: 50%;
  transform: translateX(-50%);
  opacity: 0;
}

@media (prefers-reduced-motion: no-preference) {
  .deck-full .slide-controls {
    transition: opacity 150ms ease;
  }
}

.deck-full .slide-controls:hover,
.deck-full .slide-controls:focus-within {
  opacity: 1;
}
</style>
