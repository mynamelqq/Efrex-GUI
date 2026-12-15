<template>
  <div v-if="files.length" class="changed-files-bar">
    <div class="changed-files-header">
      <button
        type="button"
        class="changed-files-toggle"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <Icon name="chevron-right" class="toggle-icon" />
        <span class="summary-label">{{ summaryLabel }}</span>
        <FileChangeStats :additions="summary.totalAdditions" :removals="summary.totalRemovals" />
      </button>
      <button type="button" class="changed-files-view-btn" aria-label="查看变更" @click="emit('view-changes', { message })">
        <Icon name="diff" />
        <span>查看变更</span>
      </button>
    </div>
    <div class="accordion-panel" :class="{ 'is-open': expanded }" :inert="!expanded">
      <div class="accordion-inner">
        <div class="changed-files-list">
          <button
            v-for="file in files"
            :key="file.key"
            type="button"
            class="changed-file-row"
            :title="file.filePath"
            @click="emit('view-changes', { message, fileKey: file.key })"
          >
            <WorkspaceFileIcon :path="file.filePath" />
            <span class="file-info">
              <span class="file-name">{{ file.fileName }}</span>
              <span v-if="file.directory" class="file-dir">{{ file.directory }}</span>
            </span>
            <span class="file-status" :class="{ created: file.changeType === 'created' }">
              {{ changeLabels[file.changeType] }}
            </span>
            <FileChangeStats :additions="file.additions" :removals="file.removals" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, ref } from 'vue'
import Icon from './Icon.vue'
import FileChangeStats from './FileChangeStats.vue'
import { formatRelativeFilePath, summarizeMessageFileChanges } from '../utils/fileDiffAggregate.js'

const WorkspaceFileIcon = defineAsyncComponent(() => import('./WorkspaceFileIcon.vue'))
const props = defineProps({
  message: { type: Object, required: true },
  workspace: String
})
const emit = defineEmits(['view-changes'])
const expanded = ref(false)
const summary = computed(() => summarizeMessageFileChanges(props.message))
const files = computed(() => summary.value.files.map(file => ({
  ...file,
  directory: formatRelativeFilePath(file.filePath, props.workspace).dirPath
})))
const changeLabels = { created: '新建', modified: '修改', deleted: '删除' }
const summaryLabel = computed(() => Object.entries(changeLabels)
  .map(([type, label]) => [label, summary.value[`${type}Count`]])
  .filter(([, count]) => count)
  .map(([label, count]) => `${label} ${count} 个`)
  .join('，') + '文件')
</script>

<style scoped>
.changed-files-bar {
  container-type: inline-size;
  margin: 14px 0 6px;
  padding: 4px;
  border-radius: 12px;
  background: var(--surface);
  box-shadow: 0 0 0 1px rgb(24 32 48 / 7%), 0 2px 8px rgb(24 32 48 / 4%);
}

.changed-files-header,
.changed-files-toggle,
.changed-files-view-btn {
  display: flex;
  align-items: center;
  gap: 10px;
}

.changed-files-toggle,
.changed-file-row,
.changed-files-view-btn {
  padding: 8px 10px;
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  font-size: var(--font-size-ui);
  text-align: left;
  transition: background var(--duration-fast) var(--ease);
}

.changed-files-toggle:hover,
.changed-file-row:hover,
.changed-files-view-btn:hover {
  background: #f6f7f8;
}

.changed-files-toggle {
  flex: 1;
  min-width: 0;
  flex-wrap: wrap;
  row-gap: 3px;
}

.toggle-icon,
.changed-files-view-btn > .icon {
  width: 15px;
  height: 15px;
  flex: none;
}

.toggle-icon {
  color: var(--muted);
  transition: transform var(--duration-panel) var(--ease);
}

.changed-files-toggle[aria-expanded="true"] .toggle-icon {
  transform: rotate(90deg);
}

.changed-files-list {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto auto;
  column-gap: 10px;
  margin-top: 4px;
  padding-top: 4px;
  border-top: 1px solid rgb(24 32 48 / 6%);
}

.changed-file-row {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
  width: 100%;
  min-height: 38px;
}

.changed-file-row .change-stats {
  justify-self: end;
}

.file-info {
  display: flex;
  flex: 1;
  min-width: 0;
  align-items: baseline;
  gap: 8px;
}

.summary-label,
.file-name {
  font-weight: 500;
}

.file-name,
.file-dir {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.file-dir {
  flex-shrink: 4;
  color: var(--soft);
  font-size: 12px;
}

.file-status {
  flex: none;
  padding: 2px 6px;
  border-radius: 5px;
  background: #f0f3f8;
  color: #526786;
  font-size: 11px;
  line-height: 16px;
}

.file-status.created {
  background: #eaf7ef;
  color: #197448;
}

.changed-files-view-btn {
  flex: none;
  gap: 5px;
  color: var(--muted);
  font-size: 12px;
}

.changed-files-view-btn:hover {
  color: var(--text);
}

@container (max-width: 480px) {
  .file-info {
    flex-direction: column;
    gap: 1px;
  }

  .file-name,
  .file-dir {
    max-width: 100%;
  }

  .changed-files-view-btn span {
    display: none;
  }
}

@container (max-width: 340px) {
  .changed-files-list {
    column-gap: 6px;
  }

  .changed-file-row {
    padding-inline: 6px;
  }
}
</style>
