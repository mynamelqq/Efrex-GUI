<template>
  <section class="tool-permission" role="dialog" aria-labelledby="tool-permission-title">
    <div class="permission-heading">
      <span class="permission-icon"><Icon :name="toolIcon" /></span>
      <h3 id="tool-permission-title">{{ toolTitle }}</h3>
    </div>

    <div v-if="isEnterPlan" class="permission-input">先探索项目并编写计划，批准后再执行。</div>
    <div v-else-if="isWebSearch" class="permission-web">
      <p class="permission-search-query">{{ parsedInput?.query || parsedInput?.search_query || parsedInput?.q || '' }}</p>
      <span v-if="parsedInput?.limit" class="permission-web-meta">最多 {{ parsedInput.limit }} 条结果</span>
    </div>
    <div v-else-if="isWebFetch" class="permission-web">
      <div class="permission-web-site"><Icon name="laptop" /><span>{{ webHost }}</span></div>
      <p class="permission-web-url">{{ parsedInput?.url || '' }}</p>
    </div>
    <div v-else-if="isFileDiff" class="permission-diff">
      <div v-if="diffFilePath" class="permission-diff-path">
        <Icon name="file" />
        <code class="permission-diff-path-text">{{ diffFilePath }}</code>
        <span v-if="isFileEdit && parsedInput?.replace_all" class="permission-diff-tag">全部替换</span>
        <span v-if="diffStats.additions || diffStats.removals" class="permission-diff-stats">
          <span v-if="diffStats.additions" class="is-added">+{{ diffStats.additions }}</span>
          <span v-if="diffStats.removals" class="is-removed">-{{ diffStats.removals }}</span>
        </span>
      </div>
      <StructuredDiff :hunks="diffHunks" :file-path="diffFilePath" :max-lines="40" />
    </div>
    <div v-else-if="visibleInput !== null" class="permission-input">
      <pre>{{ visibleInput }}</pre>
    </div>

    <div class="permission-buttons">
      <button class="permission-allow" type="button" @click="$emit('decide', true)"><span class="permission-number">1</span>{{ isEnterPlan ? '进入计划模式' : '允许本次' }}<Icon name="check" /></button>
      <button class="permission-deny" type="button" @click="$emit('decide', false)"><span class="permission-number">2</span>拒绝</button>
    </div>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import Icon from './Icon.vue'
import StructuredDiff from './StructuredDiff.vue'
import { createAddedFilePatch, createReplacePatch, summarizeHunks } from '../utils/structuredDiff.js'

const props = defineProps({
  permission: { type: Object, required: true }
})

defineEmits(['decide'])

const toolName = computed(() => String(props.permission.tool || '工具'))
const normalizedName = computed(() => toolName.value.toLowerCase().replace(/[^a-z]/g, ''))
const isEnterPlan = computed(() => toolName.value === 'EnterPlanMode')
const isWebSearch = computed(() => /websearch$/.test(normalizedName.value))
const isWebFetch = computed(() => /web(scrape|fetch)$/.test(normalizedName.value))
const isFileEdit = computed(() => /^(file)?edit(tool)?$/.test(normalizedName.value))
const isFileWrite = computed(() => /^(file)?write(tool)?$/.test(normalizedName.value))
const toolTitle = computed(() => {
  if (isWebSearch.value) return '允许搜索网页？'
  if (isWebFetch.value) return '允许读取网页？'
  const names = {
    enterplanmode: '进入计划模式？',
    read: '允许读取文件？',
    write: '允许写入文件？',
    edit: '允许编辑文件？',
    delete: '允许删除文件？',
    glob: '允许查找文件？',
    grep: '允许搜索文件内容？',
    powershell: '允许运行 PowerShell 命令？',
    bash: '允许运行 Bash 命令？',
    websearch: '允许搜索网页？'
  }
  return names[normalizedName.value] || toolName.value
})
const toolIcon = computed(() => {
  if (isEnterPlan.value) return 'plan-mode'
  if (/read|file|write|edit|^delete$/.test(normalizedName.value)) return 'file'
  if (/glob|grep|search|webfetch|webscrape/.test(normalizedName.value)) return 'search'
  if (/bash|shell|powershell|terminal|exec/.test(normalizedName.value)) return 'terminal'
  return 'code'
})
const parsedInput = computed(() => {
  const input = props.permission.input
  if (typeof input !== 'string') return input
  try {
    return JSON.parse(input)
  } catch {
    return input
  }
})
const isFileDiff = computed(() => (
  (isFileEdit.value || isFileWrite.value)
  && parsedInput.value
  && typeof parsedInput.value === 'object'
))
const diffFilePath = computed(() => (
  isFileDiff.value
    ? (parsedInput.value.file_path || parsedInput.value.path || parsedInput.value.fileName || '')
    : ''
))
const diffHunks = computed(() => {
  if (!isFileDiff.value) return []
  const input = parsedInput.value
  if (isFileWrite.value) {
    if (typeof input.content !== 'string') return []
    const patch = createAddedFilePatch(input.content)
    return patch.lines.length > 0 ? [patch] : []
  }
  if (input.old_string === '' && typeof input.new_string === 'string') {
    const patch = createAddedFilePatch(input.new_string)
    return patch.lines.length > 0 ? [patch] : []
  }
  if (input.old_string != null || input.new_string != null) {
    return createReplacePatch(input.old_string || '', input.new_string || '', diffFilePath.value)
  }
  return []
})
const diffStats = computed(() => summarizeHunks(diffHunks.value))
const command = computed(() => {
  const input = parsedInput.value
  return input && typeof input === 'object' ? input.command : null
})
const webHost = computed(() => {
  try {
    return new URL(parsedInput.value?.url).hostname
  } catch {
    return '网页'
  }
})
const visibleInput = computed(() => {
  if (props.permission.input === undefined) return null
  if (command.value) return String(command.value)
  const input = parsedInput.value
  if (input && typeof input === 'object' && /^(read|delete|glob|grep)$/.test(normalizedName.value)) {
    return Object.entries(input).map(([key, value]) => ['file_path', 'path'].includes(key) ? String(value) : `${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`).join('\n')
  }
  return typeof parsedInput.value === 'string'
    ? parsedInput.value
    : JSON.stringify(parsedInput.value, null, 2)
})
</script>

<style scoped>
.permission-web {
  padding: 12px 14px;
  border-radius: 11px;
  background: #f5f5f6;
}

.permission-search-query {
  margin: 0;
  color: #30343a;
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.permission-web-meta {
  display: block;
  margin-top: 6px;
  color: var(--muted);
  font-size: 12px;
}

.permission-web-site {
  display: flex;
  align-items: center;
  gap: 7px;
  color: #454c57;
  font-size: var(--font-size-ui);
  overflow-wrap: anywhere;
}

.permission-web-site :deep(.icon) {
  width: 15px;
  height: 15px;
  color: var(--muted);
}

.permission-web-url {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.tool-permission {
  position: absolute;
  right: 0;
  bottom: calc(100% + 8px);
  z-index: 10;
  display: flex;
  width: 100%;
  max-height: min(58vh, 520px);
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  overflow-y: auto;
  border: 1px solid rgba(0, 0, 0, .08);
  border-radius: 18px;
  background: #fff;
  box-shadow: 0 6px 24px rgba(25, 28, 33, .07);
  color: #1f2329;
  animation: permission-appear 140ms ease-out;
}

.permission-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 2px 5px;
  min-width: 0;
}

.permission-icon {
  display: grid;
  width: 20px;
  height: 20px;
  flex: none;
  place-items: center;
  border-radius: 11px;
  background: transparent;
  color: #4f5661;
}

.permission-icon :deep(.icon) {
  width: 18px;
  height: 18px;
  stroke-width: 1.65;
}

.permission-heading-text {
  min-width: 0;
}

.permission-label,
.permission-section-label {
  color: var(--muted);
  font-size: 12px;
  line-height: 1.4;
}

h3 {
  margin: 0;
  overflow-wrap: anywhere;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
}

.permission-description {
  max-height: 76px;
  margin: 0;
  overflow: auto;
  color: #606773;
  font-size: var(--font-size-ui);
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.permission-input {
  min-width: 0;
}

/* 文件编辑/写入权限确认的 Diff 预览区域 */
.permission-diff {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 8px;
}

.permission-diff-path {
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 2px;
  color: #606773;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.permission-diff-path :deep(.icon) {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--muted);
}

.permission-diff-path-text {
  min-width: 0;
  flex: 1;
  font-family: var(--font-mono);
}

.permission-diff-tag {
  flex: none;
  padding: 1px 6px;
  border-radius: 5px;
  background: #eceef1;
  color: #5b6370;
  font-size: 11px;
}

.permission-diff-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 500;
}

.permission-diff-stats .is-added {
  color: #2e8b57;
  font-weight: 600;
}

.permission-diff-stats .is-removed {
  color: #d05252;
  font-weight: 600;
}

.permission-diff :deep(.structured-diff-scroll) {
  max-height: 220px;
}

.permission-input pre {
  max-height: 156px;
  margin: 0;
  padding: 11px 13px;
  overflow: auto;
  border-radius: 11px;
  background: #f5f5f6;
  color: #30343a;
  font-family: var(--font-mono);
  font-size: 12px;
  line-height: 1.55;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.permission-buttons {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.permission-buttons button {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 7px 10px;
  width: 100%;
  min-height: 40px;
  border-radius: 11px;
  font-size: 14px;
  font-weight: 400;
  text-align: left;
}

.permission-number {
  display: grid;
  width: 20px;
  height: 20px;
  place-items: center;
  border-radius: 5px;
  background: #e8e9eb;
  color: var(--muted);
  font-size: 12px;
}

.permission-allow :deep(.icon) {
  width: 15px;
  height: 15px;
  margin-left: auto;
  color: var(--muted);
}

.permission-allow {
  background: #f0f1f3;
  color: #252930;
}

.permission-allow:hover {
  background: #e8e9ec;
}

.permission-deny {
  background: transparent;
  color: #606773;
}

.permission-deny:hover {
  background: #ebeced;
  color: #202329;
}

.permission-buttons button:focus-visible {
  outline: 2px solid #777e88;
  outline-offset: 2px;
}

@keyframes permission-appear {
  from {
    opacity: 0;
    transform: translateY(5px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@media (max-width: 600px) {
  .tool-permission {
    padding: 10px;
  }
}
</style>
