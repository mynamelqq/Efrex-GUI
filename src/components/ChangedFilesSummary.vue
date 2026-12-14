<template>
  <div v-if="summary.files.length" class="changed-files-bar" :class="{ expanded }">
    <div class="changed-files-header">
      <button
        type="button"
        class="changed-files-toggle"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        <span class="changed-files-label">{{ summaryLabel }}</span>
        <span v-if="summary.totalAdditions || summary.totalRemovals" class="changed-files-stats">
          <span v-if="summary.totalAdditions" class="is-added">+{{ summary.totalAdditions }}</span>
          <span v-if="summary.totalRemovals" class="is-removed">-{{ summary.totalRemovals }}</span>
        </span>
        <Icon name="chevron-right" class="changed-files-chevron" :class="{ expanded }" />
      </button>
      <button
        type="button"
        class="changed-files-view-btn"
        @click="emit('view-changes', { message })"
      >
        <Icon name="diff" class="changed-files-view-icon" />
        <span>查看变更</span>
      </button>
    </div>
    <div class="accordion-panel" :class="{ 'is-open': expanded }" :aria-hidden="!expanded">
      <div class="accordion-inner">
        <div class="changed-files-list">
          <button
            v-for="file in summary.files"
            :key="file.key"
            type="button"
            class="changed-file-row"
            :title="file.filePath"
            @click="emit('view-changes', { message, fileKey: file.key })"
          >
            <Icon name="file" class="changed-file-icon" />
            <span class="changed-file-info">
              <span class="changed-file-name">{{ file.fileName }}</span>
              <span v-if="file.dirPath" class="changed-file-dir">{{ file.dirPath }}</span>
            </span>
            <span class="changed-file-badge" :class="`is-${file.changeType}`">
              {{ file.changeType === 'created' ? '新建' : '修改' }}
            </span>
            <span v-if="file.additions || file.removals" class="changed-files-stats">
              <span v-if="file.additions" class="is-added">+{{ file.additions }}</span>
              <span v-if="file.removals" class="is-removed">-{{ file.removals }}</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import { summarizeMessageFileChanges } from '../utils/fileDiffAggregate.js'

const props = defineProps({
  message: { type: Object, required: true }
})

const emit = defineEmits(['view-changes'])

const expanded = ref(false)
const summary = computed(() => summarizeMessageFileChanges(props.message))
const summaryLabel = computed(() => {
  const { createdCount, modifiedCount } = summary.value
  if (createdCount > 0 && modifiedCount > 0) {
    return `已新建 ${createdCount} 个、修改 ${modifiedCount} 个文件`
  }
  if (createdCount > 0) return `已新建 ${createdCount} 个文件`
  return `已修改 ${modifiedCount} 个文件`
})
</script>

<style scoped>
/* 轻量文件变更汇总条：浅色极简边框与圆角卡片 */
.changed-files-bar {
  margin: 12px 0 6px;
  overflow: hidden;
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 10px;
  background: #fafafa;
}

/* 顶部汇总行：左侧折叠触发 + 右侧查看变更按钮 */
.changed-files-header {
  display: flex;
  align-items: center;
  min-height: 38px;
}

.changed-files-toggle {
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 38px;
  padding: 6px 12px;
  align-items: center;
  gap: 8px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  text-align: left;
  transition: background var(--duration-fast) var(--ease);
}

.changed-files-toggle:hover {
  background: #f2f3f5;
}

.changed-files-view-btn {
  display: inline-flex;
  align-items: center;
  flex: none;
  gap: 5px;
  height: 26px;
  margin-right: 6px;
  padding: 0 9px;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
  transition: background var(--duration-fast) var(--ease), color var(--duration-fast) var(--ease);
}

.changed-files-view-btn:hover {
  background: #eceef1;
  color: var(--text);
}

.changed-files-view-icon {
  width: 13px;
  height: 13px;
}

.changed-files-label {
  font-weight: 500;
  color: var(--text);
}

.changed-files-chevron {
  width: 13px;
  height: 13px;
  flex: none;
  color: var(--soft);
  transition: transform var(--duration-panel) var(--ease);
}

.changed-files-chevron.expanded {
  transform: rotate(90deg);
}

/* 展开后的文件列表 */
.changed-files-list {
  padding: 4px 0;
  border-top: 1px solid rgba(15, 23, 42, 0.06);
  background: #ffffff;
}

.changed-file-row {
  display: flex;
  width: 100%;
  min-height: 34px;
  padding: 5px 12px;
  align-items: center;
  gap: 8px;
  background: transparent;
  font-size: 13px;
  text-align: left;
  transition: background var(--duration-fast) var(--ease);
}

.changed-file-row:hover {
  background: #f5f6f8;
}

.changed-file-icon {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--soft);
}

.changed-file-info {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: baseline;
  gap: 8px;
  overflow: hidden;
  white-space: nowrap;
}

.changed-file-name {
  flex: none;
  color: var(--text);
  font-weight: 500;
}

.changed-file-dir {
  min-width: 0;
  overflow: hidden;
  color: var(--soft);
  font-size: 12px;
  text-overflow: ellipsis;
}

/* 新建 / 修改状态标签 */
.changed-file-badge {
  flex: none;
  padding: 1px 6px;
  border-radius: 5px;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.5;
}

.changed-file-badge.is-created {
  background: #e8f5ec;
  color: #2e8b57;
}

.changed-file-badge.is-modified {
  background: #f0f1f4;
  color: #646a73;
}

/* 柔和绿/红变更统计 */
.changed-files-stats {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: none;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 600;
}

.changed-files-stats .is-added {
  color: #2e8b57;
}

.changed-files-stats .is-removed {
  color: #d05252;
}
</style>
