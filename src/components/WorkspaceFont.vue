<template>
  <div v-if="ready" class="font-preview">
    <input v-model="sample" type="text" aria-label="试写文字" placeholder="输入文字预览" maxlength="180" />
    <div class="font-examples" :style="{ fontFamily: family }">
      <p v-for="size in [48, 32, 24, 18, 14]" :key="size" :style="{ fontSize: size + 'px' }">
        <span>{{ size }}</span>{{ sample || 'Aa 字体预览 0123' }}
      </p>
      <p class="alphabet">ABCDEFGHIJKLMNOPQRSTUVWXYZ<br />abcdefghijklmnopqrstuvwxyz<br />0123456789 &amp; @ # %</p>
    </div>
  </div>
  <div v-else class="font-loading" role="status">加载字体…</div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps({ data: Uint8Array })
const emit = defineEmits(['error'])
const family = 'preview-' + crypto.randomUUID()
const sample = ref('')
const ready = ref(false)
let font
let disposed = false

onMounted(async () => {
  try {
    font = new FontFace(family, props.data)
    await font.load()
    if (disposed) return
    document.fonts.add(font)
    ready.value = true
  } catch {
    if (!disposed) emit('error')
  }
})

onBeforeUnmount(() => {
  disposed = true
  if (font) document.fonts.delete(font)
})
</script>

<style scoped>
.font-preview {
  padding: 8px 20px 24px;
}

.font-preview input {
  width: 100%;
  border: 0;
  outline: none;
  border-radius: 9px;
  padding: 10px 12px;
  background: var(--surface-subtle);
  color: var(--text);
  font-size: 13px;
}

.font-examples p {
  display: grid;
  grid-template-columns: 32px 1fr;
  align-items: baseline;
  line-height: 1.5;
  margin: 20px 0;
  overflow-wrap: anywhere;
}

.font-examples .alphabet {
  display: block;
  margin-left: 32px;
  font-size: 20px;
}

.font-examples span,
.font-loading {
  color: var(--muted);
  font: 12px var(--font-sans);
}

.font-loading {
  padding: 20px;
}
</style>
