import { computed, nextTick, onBeforeUnmount, onMounted, shallowRef, toRaw, watch } from 'vue'

// 与 .chat-stream 的 flex gap 一致。测量值随消息对象释放，切换会话时可复用。
const gap = 24
const heights = new WeakMap()
const threshold = 50

function indexAt(offsets, y) {
  let low = 0
  let high = offsets.length - 1
  while (low + 1 < high) {
    const mid = (low + high) >>> 1
    if (offsets[mid] <= y) low = mid
    else high = mid
  }
  return low
}

export function messageRange(offsets, top, height) {
  const count = offsets.length - 1
  if (count <= threshold) return { start: 0, end: count, before: 0, after: 0, virtual: false }
  const buffer = Math.max(600, height)
  const start = indexAt(offsets, top - buffer)
  const end = indexAt(offsets, top + height + buffer) + 1
  // 占位元素自身也会产生一个 gap。
  const before = start ? offsets[start] - gap : 0
  const after = end < count ? offsets[count] - offsets[end] - gap : 0
  return { start, end, before, after, virtual: true }
}

export function useMessageWindow(props) {
  const range = shallowRef()
  const offsets = [0]
  let messages
  const rebuild = start => {
    offsets.length = messages.length + 1
    for (let i = start; i < messages.length; i++) {
      const message = messages[i]
      const height = heights.get(message) ?? (message.role === 'user' ? 52 : 180)
      offsets[i + 1] = offsets[i] + height + gap
    }
  }
  const update = (top, height) => {
    const next = messageRange(offsets, top, height)
    const prev = range.value
    if (!prev || Object.keys(next).some(key => next[key] !== prev[key])) range.value = next
  }
  const refresh = () => {
    const el = props.viewport
    update(el?.scrollTop ?? props.session.scrollTop, el?.clientHeight || 800)
  }
  watch([() => props.session.messages, () => props.session.messages.length], ([list]) => {
    messages = toRaw(list)
    rebuild(0)
    if (props.follow) update(offsets.at(-1), props.viewport?.clientHeight || 800)
    else update(props.session.scrollTop, props.viewport?.clientHeight || 800)
  }, { immediate: true })

  const observer = new ResizeObserver(entries => {
    const el = props.viewport
    if (!el || !el.clientHeight) return
    const top = el.scrollTop
    const anchor = indexAt(offsets, top)
    const previous = offsets[anchor]
    let first = messages.length
    for (const entry of entries) {
      const index = Number(entry.target.dataset.messageIndex)
      const height = entry.borderBoxSize[0].blockSize
      if (!entry.target.isConnected || !messages[index] || !height) continue
      heights.set(messages[index], height)
      if (!range.value.virtual) continue
      if (offsets[index + 1] - offsets[index] !== height + gap) first = Math.min(first, index)
    }
    if (first === messages.length) return
    rebuild(first)
    // 上方预加载的消息实际高度与估算不同时，保持当前阅读位置。
    const delta = offsets[anchor] - previous
    update(top + delta, el.clientHeight)
    nextTick(() => {
      if (!el.isConnected || props.viewport !== el) return
      if (props.follow) el.scrollTop = el.scrollHeight
      else if (delta) el.scrollTop = top + delta
      refresh()
    })
  })
  const vMeasure = {
    mounted: el => observer.observe(el),
    unmounted: el => observer.unobserve(el)
  }
  const observeViewport = (el, _, cleanup) => {
    if (!el) return
    const resize = new ResizeObserver(refresh)
    resize.observe(el)
    el.addEventListener('scroll', refresh, { passive: true })
    el.scrollTop = props.follow ? el.scrollHeight : props.session.scrollTop
    refresh()
    cleanup(() => {
      resize.disconnect()
      el.removeEventListener('scroll', refresh)
    })
  }
  onMounted(() => {
    watch(() => props.viewport, observeViewport, { immediate: true, flush: 'post' })
  })
  onBeforeUnmount(() => observer.disconnect())
  const visible = computed(() => {
    const { start, end } = range.value
    return props.session.messages.slice(start, end).map((message, i) => ({ message, index: start + i }))
  })
  return { range, visible, vMeasure }
}
