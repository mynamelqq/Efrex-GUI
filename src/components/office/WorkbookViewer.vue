<template>
  <div v-if="sheet" class="workbook">
    <div ref="viewport" class="sheet-viewport" @scroll="measure">
      <div class="sheet-grid" :style="{ width: offsets.at(-1) + 'px', height: (rowCount + 1) * line + 'px', zoom: zoom / 100 }">
        <div
          v-for="cell in cells"
          :key="cell.key"
          class="sheet-cell"
          :class="{ numeric: cell.numeric }"
          :style="cell.style"
          :title="cell.value"
        >{{ cell.value }}</div>
        <div class="column-heads">
          <div v-for="c in columns" :key="c" :style="rect(0, c)">{{ utils.encode_col(c) }}</div>
        </div>
        <div class="row-heads">
          <div v-for="r in rows" :key="r" :style="{ top: (r + 1) * line + 'px' }">{{ r + 1 }}</div>
        </div>
        <div class="sheet-corner"></div>
      </div>
    </div>
    <nav v-if="!delimited" class="sheet-tabs" aria-label="工作表">
      <button v-for="name in names" :key="name" :aria-current="current === name ? 'page' : undefined" @click="select(name)">
        {{ name }}
      </button>
    </nav>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { read, utils } from '@e965/xlsx'

const props = defineProps({ data: [Uint8Array, String], zoom: Number, delimiter: String })
const delimited = typeof props.data === 'string'
const emit = defineEmits(['ready', 'error'])
const viewport = ref(null)
const names = ref([])
const current = ref('')
const sheet = shallowRef(null)
const bounds = shallowRef({ top: 0, left: 0, width: 0, height: 0 })
const line = 28
const rowCount = ref(0)
const offsets = shallowRef([48])
const positions = new Map()
let workbook
let observer

function measure() {
  const el = viewport.value
  if (!el?.clientWidth) return
  const factor = 100 / props.zoom
  bounds.value = {
    top: el.scrollTop * factor, left: el.scrollLeft * factor,
    width: el.clientWidth * factor, height: el.clientHeight * factor
  }
}

async function select(name) {
  const el = viewport.value
  if (el) positions.set(current.value, { top: el.scrollTop, left: el.scrollLeft })
  current.value = name
  sheet.value = workbook.Sheets[name]
  const end = utils.decode_range(sheet.value['!ref'] || 'A1').e
  rowCount.value = Math.min(1048576, Math.max(30, end.r + 1))
  const widths = sheet.value['!cols'] || []
  const starts = [48]
  for (let c = 0; c <= Math.min(16383, Math.max(11, end.c)); c++) {
    starts.push(starts[c] + Math.max(42, Math.min(600, widths[c]?.wpx || 120)))
  }
  offsets.value = starts
  await nextTick()
  viewport.value?.scrollTo(positions.get(name) || { top: 0, left: 0 })
  measure()
}

const rows = computed(() => {
  const start = Math.max(0, Math.floor(bounds.value.top / line) - 2)
  const end = Math.min(rowCount.value, start + Math.ceil(bounds.value.height / line) + 5)
  return Array.from({ length: end - start }, (_, i) => start + i)
})
const columns = computed(() => {
  const result = []
  const { left, width } = bounds.value
  for (let c = 0; c < offsets.value.length - 1 && offsets.value[c] <= left + width + 120; c++) {
    if (offsets.value[c + 1] >= left - 120) result.push(c)
  }
  return result
})

function rect(r, c, lastRow = r, lastColumn = c) {
  const x = offsets.value
  return {
    top: r * line + 'px',
    left: x[c] + 'px',
    width: (x[Math.min(lastColumn + 1, x.length - 1)] - x[c]) + 'px',
    height: (lastRow - r + 1) * line + 'px'
  }
}

const cells = computed(() => {
  const result = []
  const covered = new Set()
  function add(r, c, end = { r, c }) {
    const key = utils.encode_cell({ r, c })
    const cell = sheet.value[key]
    const value = cell?.w ?? (cell?.v == null && cell?.f ? '=' + cell.f : utils.format_cell(cell))
    result.push({ key, value, numeric: cell?.t === 'n', style: rect(r + 1, c, end.r + 1, end.c) })
  }
  for (const { s, e } of sheet.value['!merges'] || []) {
    if (e.r < rows.value[0] || s.r > rows.value.at(-1) || e.c < columns.value[0] || s.c > columns.value.at(-1)) continue
    add(s.r, s.c, e)
    for (const r of rows.value) {
      if (r < s.r || r > e.r) continue
      for (const c of columns.value) {
        if (c >= s.c && c <= e.c) covered.add(r * 16384 + c)
      }
    }
  }
  for (const r of rows.value) {
    for (const c of columns.value) {
      if (!covered.has(r * 16384 + c)) add(r, c)
    }
  }
  return result
})

watch(() => props.zoom, measure, { flush: 'post' })
onMounted(async () => {
  try {
    // CSV 和 TSV 保留原始字段，避免编号、日期和长数字被自动转换。
    workbook = read(props.data, delimited
      ? { type: 'string', FS: props.delimiter, raw: true, cellFormula: false, cellHTML: false }
      : { type: 'array', cellStyles: true, cellHTML: false })
    names.value = workbook.SheetNames.filter((_, i) => !workbook.Workbook?.Sheets?.[i]?.Hidden)
    if (!names.value.length) return emit('error')
    await select(names.value[0])
    if (!viewport.value) return
    observer = new ResizeObserver(measure)
    observer.observe(viewport.value)
    emit('ready')
  } catch {
    emit('error')
  }
})
onBeforeUnmount(() => observer?.disconnect())
</script>

<style scoped>
.workbook {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  background: var(--surface);
  font-size: 13px;
}

.sheet-viewport {
  flex: 1;
  overflow: auto;
  scrollbar-width: thin;
  user-select: text;
}

.sheet-grid {
  position: relative;
}

.sheet-cell,
.column-heads > div,
.row-heads > div {
  position: absolute;
  height: 28px;
  line-height: 28px;
  padding: 0 8px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  box-shadow: inset -1px -1px #ebebeb;
}

.numeric {
  text-align: right;
  font-variant-numeric: tabular-nums;
}

.column-heads,
.row-heads,
.sheet-corner {
  position: sticky;
  top: 0;
  left: 0;
  color: var(--text-secondary);
  text-align: center;
  font-size: 12px;
}

.column-heads {
  left: auto;
  height: 0;
  z-index: 1;
}

.row-heads {
  top: auto;
  width: 48px;
  height: 0;
}

.column-heads > div,
.row-heads > div,
.sheet-corner {
  background: #f6f6f6;
}

.row-heads > div {
  width: 100%;
  padding: 0;
}

.sheet-corner {
  width: 48px;
  height: 28px;
  z-index: 2;
}

.sheet-tabs {
  display: flex;
  overflow-x: auto;
  scrollbar-width: thin;
  padding: 6px 10px;
  gap: 4px;
}

.sheet-tabs button {
  flex: none;
  color: var(--text-secondary);
  font-size: 12px;
  padding: 6px 12px;
  border-radius: 7px;
  background: transparent;
}

.sheet-tabs button:hover,
.sheet-tabs button[aria-current] {
  color: var(--text);
  background: var(--surface-subtle);
}
</style>
