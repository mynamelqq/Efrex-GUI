<template>
  <div class="file-search" @keydown.esc.stop="$emit('close')">
    <input
      ref="input"
      v-model="query"
      :placeholder="archive ? '搜索压缩包' : '在文件中搜索'"
      :aria-label="archive ? '搜索压缩包' : '在文件中搜索'"
      @keydown.enter.prevent="move($event.shiftKey ? -1 : 1)"
    />
    <span v-if="!archive" aria-live="polite">{{ query ? count.current + '/' + count.total : '' }}</span>
    <button v-if="!archive" class="chat-header-btn" title="上一处" aria-label="上一处" :disabled="!count.total" @click="move(-1)">
      <Icon name="arrow-up" />
    </button>
    <button v-if="!archive" class="chat-header-btn" title="下一处" aria-label="下一处" :disabled="!count.total" @click="move(1)">
      <Icon name="arrow-down" />
    </button>
    <button class="chat-header-btn" title="关闭搜索" aria-label="关闭搜索" @click="$emit('close')">
      <Icon name="close" />
    </button>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({ reader: Object, pdf: Object, archive: Boolean })
const emit = defineEmits(['close', 'filter'])
const input = ref(null)
const query = ref('')
const count = ref({ current: 0, total: 0 })
let matches = []
let timer

function focus() {
  input.value.select()
}
defineExpose({ focus, setCount: value => { count.value = value } })
onMounted(focus)

function clear() {
  clearTimeout(timer)
  matches = []
  CSS.highlights.delete('file-results')
  CSS.highlights.delete('file-current')
  count.value = { current: 0, total: 0 }
}

function search() {
  if (props.archive) return emit('filter', query.value)
  if (props.pdf) return props.pdf.find(query.value)
  if (!query.value || !props.reader) return
  // 同一行的语法高亮可能拆成多个 span，保留文本偏移以便跨节点匹配。
  const walker = document.createTreeWalker(props.reader, NodeFilter.SHOW_TEXT)
  const pattern = new RegExp(RegExp.escape(query.value), 'giu')
  let block
  let nodes = []
  let text = ''
  function collect() {
    let i = 0
    for (const match of text.matchAll(pattern)) {
      const end = match.index + match[0].length
      while (nodes[i].end <= match.index) i++
      const range = new Range()
      range.setStart(nodes[i].node, match.index - nodes[i].start)
      while (nodes[i].end < end) i++
      range.setEnd(nodes[i].node, end - nodes[i].start)
      matches.push(range)
      if (matches.length >= 5000) break
    }
    nodes = []
    text = ''
  }
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (!node.length || node.parentElement.closest('.code-viewer-gutter, button')) continue
    const parent = node.parentElement.closest('.code-viewer-content, pre, p, li, td, th, h1, h2, h3, h4, h5, h6')
    if (parent !== block) collect()
    if (matches.length >= 5000) break
    block = parent
    nodes.push({ node, start: text.length, end: text.length + node.length })
    text += node.data
  }
  if (matches.length < 5000) collect()
  CSS.highlights.set('file-results', new Highlight(...matches))
  count.value.total = matches.length
  move(1)
}

function move(step) {
  if (!count.value.total) return
  if (props.pdf) return props.pdf.find(query.value, step)
  const index = (count.value.current - 1 + step + matches.length) % matches.length
  count.value.current = index + 1
  const range = matches[index]
  CSS.highlights.set('file-current', new Highlight(range))
  const rect = range.getBoundingClientRect()
  const bounds = props.reader.getBoundingClientRect()
  props.reader.scrollBy({
    top: rect.top - bounds.top - bounds.height / 2,
    left: rect.left < bounds.left || rect.right > bounds.right ? rect.left - bounds.left - 24 : 0
  })
}

watch(query, () => {
  clear()
  timer = setTimeout(search, 100)
})
onBeforeUnmount(() => {
  clear()
  props.pdf?.find('')
})
</script>

<style scoped>
.file-search {
  display: flex;
  align-items: center;
  margin: 0 12px 8px;
  padding: 3px 4px 3px 10px;
  background: var(--surface-subtle);
  border-radius: 10px;
  gap: 2px;
  font-size: 12px;
  color: var(--muted);
}

.file-search input {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  color: var(--text);
  background: transparent;
  border: none;
  outline: none;
}

:global(::highlight(file-results)) {
  background-color: #f3e9bf;
}

:global(::highlight(file-current)) {
  background-color: #edc48b;
}
</style>
