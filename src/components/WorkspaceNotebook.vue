<template>
  <div class="notebook">
    <div v-for="(cell, index) in cells" :key="index" class="notebook-cell">
      <MarkdownMessage v-if="cell.type === 'markdown'" :text="cell.source" />
      <HighlightedCode
        v-else-if="cell.type === 'code' && cell.source.length < 65536"
        :file-path="codePath"
        :code="cell.source"
        :show-line-numbers="false"
      />
      <pre v-else>{{ cell.source }}</pre>
      <pre v-if="cell.output" class="notebook-output">{{ cell.output }}</pre>
    </div>
    <div v-if="!cells.length" class="notebook-empty">空笔记本</div>
  </div>
</template>

<script setup>
import { onMounted } from 'vue'
import MarkdownMessage from './MarkdownMessage.vue'
import HighlightedCode from './HighlightedCode.vue'

const props = defineProps({ text: String })
const emit = defineEmits(['fallback'])
const lines = value => Array.isArray(value) ? value.join('') : typeof value === 'string' ? value : ''

// 仅展示保存的纯文本输出，不执行代码或嵌入 HTML。
function outputText(output) {
  if (output.output_type === 'error') return [output.ename, output.evalue].filter(Boolean).join(' — ')
  return lines(output.text ?? output.data?.['text/plain'])
}

let cells = []
let codePath = ''
try {
  const notebook = JSON.parse(props.text)
  const language = notebook.metadata?.language_info
  const extension = language?.file_extension || (language?.name === 'python' ? '.py' : '.txt')
  codePath = 'cell' + extension
  if (!Array.isArray(notebook.cells) || notebook.cells.length > 1000) throw new Error()
  cells = notebook.cells.map(cell => ({
    type: cell.cell_type,
    source: lines(cell.source),
    output: (cell.outputs || []).map(outputText).filter(Boolean).join('\n')
  }))
} catch {
  onMounted(() => emit('fallback'))
}
</script>

<style scoped>
.notebook {
  padding: 10px 20px 24px;
}

.notebook-cell {
  margin-bottom: 22px;
}

.notebook-cell :deep(.code-viewer) {
  overflow-x: auto;
  border-radius: 8px;
  background: var(--surface-subtle);
}

.notebook pre {
  margin: 0;
  padding: 8px 12px;
  overflow-x: auto;
  font-family: var(--font-mono);
  font-size: 13px;
  line-height: 1.6;
}

.notebook-output,
.notebook-empty {
  color: var(--text-secondary);
}
</style>
