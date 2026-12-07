import { nextTick, onMounted, watch } from 'vue'

export function useAutoResizeTextarea(textareaRef, valueGetter, maxHeightPx = 260) {
  const resize = () => {
    const el = textareaRef.value
    if (!el) return
    el.style.height = 'auto'
    const limit = Math.min(maxHeightPx, Math.floor(window.innerHeight * 0.4))
    const nextHeight = Math.min(el.scrollHeight, limit)
    el.style.height = `${nextHeight}px`
  }

  watch(valueGetter, () => {
    void nextTick(resize)
  })

  onMounted(() => {
    void nextTick(resize)
  })

  return { resize }
}
