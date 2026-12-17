<template>
  <div class="side-tabs-header">
    <div ref="tabList" class="side-tab-list" role="tablist" aria-label="侧栏标签页">
      <div v-for="(tab, index) in tabs" :key="tab.id" class="side-tab" :class="{ 'is-active': tab.id === activeId }">
        <button
          :id="`side-tab-${tab.id}`"
          class="side-tab-select"
          type="button"
          role="tab"
          :aria-selected="tab.id === activeId"
          :aria-controls="`side-pane-${tab.id}`"
          :tabindex="tab.id === activeId ? 0 : -1"
          :title="tab.path || tab.cwd || tab.title"
          @click="selectTab(tab.id)"
          @keydown="navigateTabs($event, index)"
        >
          <WorkspaceFileIcon v-if="tab.type === 'office'" :path="tab.path" />
          <Icon v-else :name="tabIcon(tab)" />
          <span>{{ tab.title }}</span>
        </button>
        <button
          type="button"
          class="side-tab-close"
          :aria-label="`关闭${tab.title}`"
          @click="closeTab(tab.id)"
        >
          <Icon name="close" />
        </button>
      </div>
    </div>
    <button
      type="button"
      class="chat-header-btn"
      :disabled="tabs.length >= maxTabs"
      :title="tabs.length >= maxTabs ? '最多打开 10 个标签页' : '新标签页'"
      aria-label="新标签页"
      @click="addTab"
    >
      <Icon name="plus" />
    </button>
    <div class="side-tab-actions">
      <slot name="actions" />
    </div>
  </div>

  <section
    v-for="tab in tabs"
    v-show="tab.id === activeId"
    :id="`side-pane-${tab.id}`"
    :key="tab.id"
    class="side-tab-pane"
    role="tabpanel"
    :aria-labelledby="`side-tab-${tab.id}`"
  >
    <SidebarTerminal
      v-if="tab.type === 'terminal'"
      :id="tab.id"
      :workspace="tab.workspace"
      :active="open && tab.id === activeId"
      @started="Object.assign(tab, $event)"
    />
    <SidebarFiles
      v-else-if="tab.type === 'files'"
      :state="state.files"
      :workspace="workspace"
      :active="open && tab.id === activeId"
      @open-file="openFile"
    />
    <OfficePreview
      v-else-if="tab.type === 'office'"
      :workspace="tab.workspace"
      :path="tab.path"
      :active="open && tab.id === activeId"
    />
    <SidebarChanges
      v-else-if="tab.type === 'changes'"
      :messages="messages"
      :workspace="workspace"
      :active="open && tab.id === activeId"
      :target="changesRequest"
    />
    <div v-else class="side-tab-launcher">
      <div class="side-tab-entries">
        <button type="button" class="side-tab-entry" @click="openSingleton(tab, 'files')">
          <Icon name="file" />
          文件
        </button>
        <button type="button" class="side-tab-entry" @click="openTerminal(tab)">
          <Icon name="terminal" />
          终端
        </button>
        <button type="button" class="side-tab-entry" @click="openSingleton(tab, 'changes')">
          <Icon name="diff" />
          变更
        </button>
      </div>
    </div>
  </section>
</template>

<script setup>
import { defineAsyncComponent, nextTick, ref, toRef, watch } from 'vue'
import Icon from './Icon.vue'

const SidebarFiles = defineAsyncComponent(() => import('./SidebarFiles.vue'))
const WorkspaceFileIcon = defineAsyncComponent(() => import('./WorkspaceFileIcon.vue'))
const OfficePreview = defineAsyncComponent(() => import('./office/OfficePreview.vue'))
const SidebarTerminal = defineAsyncComponent(() => import('./SidebarTerminal.vue'))
const SidebarChanges = defineAsyncComponent(() => import('./SidebarChanges.vue'))
const props = defineProps({
  open: Boolean,
  state: { type: Object, required: true },
  workspace: { type: String, default: '' },
  messages: { type: Array, default: () => [] }
})
const emit = defineEmits(['close'])
const maxTabs = 10
const tabs = toRef(props.state, 'tabs')
const activeId = toRef(props.state, 'activeTabId')
const tabList = ref(null)
const changesRequest = toRef(props.state, 'changesRequest')
let changesToken = 0

const tabIcon = tab => ({ terminal: 'terminal', changes: 'diff', files: 'file' })[tab.type] || 'plus'

const selectTab = async (id, focus = false) => {
  activeId.value = id
  await nextTick()
  if (!props.open) return
  const tab = tabList.value?.querySelector('[aria-selected="true"]')
  if (focus) tab?.focus({ preventScroll: true })
  tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

const addTab = () => {
  if (tabs.value.length >= maxTabs) return
  const id = crypto.randomUUID()
  tabs.value.push({ id, title: '新标签页', type: 'empty' })
  void selectTab(id, true)
}

const closeTab = id => {
  const index = tabs.value.findIndex(tab => tab.id === id)
  if (index === -1) return
  tabs.value.splice(index, 1)
  if (!tabs.value.length) {
    activeId.value = ''
    emit('close')
  }
  else {
    const nextId = activeId.value === id ? tabs.value[Math.min(index, tabs.value.length - 1)].id : activeId.value
    void selectTab(nextId, true)
  }
}

const openTerminal = tab => {
  tab.workspace = props.workspace
  tab.type = 'terminal'
  tab.title = '终端'
}

const openSingleton = (tab, type) => {
  const existing = tabs.value.find(item => item.type === type && item.id !== tab.id)
  if (existing) {
    const idx = tabs.value.findIndex(item => item.id === tab.id)
    if (idx !== -1) tabs.value.splice(idx, 1)
    void selectTab(existing.id, true)
    return
  }
  tab.type = type
  tab.title = type === 'files' ? '文件' : '变更'
}

const openChanges = (payload = null) => {
  changesRequest.value = {
    message: payload?.message || null,
    fileKey: payload?.fileKey || '',
    token: ++changesToken
  }
  showSingleton('changes')
}

const showSingleton = type => {
  let tab = tabs.value.find(item => item.type === type)
  if (!tab) {
    tab = tabs.value.find(item => item.type === 'empty')
    if (!tab) {
      if (tabs.value.length >= maxTabs) return false
      tab = { id: crypto.randomUUID() }
      tabs.value.push(tab)
    }
    openSingleton(tab, type)
  }
  void selectTab(tab.id, true)
  return true
}

const openFile = (path, hideTree = true) => {
  if (/\.(pptx|csv)$/i.test(path)) {
    const existing = tabs.value.find(tab => tab.type === 'office' && tab.path === path && tab.workspace === props.workspace)
    if (existing) return selectTab(existing.id, true)
    const empty = tabs.value.find(tab => tab.type === 'empty')
    if (!empty && tabs.value.length >= maxTabs) {
      window.alert('最多打开 10 个标签页，请先关闭一个标签页')
      return
    }
    const tab = empty || { id: crypto.randomUUID() }
    Object.assign(tab, { type: 'office', title: path.split('/').pop(), path, workspace: props.workspace })
    if (!empty) tabs.value.push(tab)
    return selectTab(tab.id, true)
  }
  if (!tabs.value.some(tab => tab.type === 'files' && tab.id === activeId.value) && !showSingleton('files')) return
  props.state.files.selectedPath = path
  if (hideTree) props.state.files.treeOpen = false
}

defineExpose({ openChanges, openFile })

const navigateTabs = (event, index) => {
  const last = tabs.value.length - 1
  let next
  if (event.key === 'ArrowLeft') next = index === 0 ? last : index - 1
  else if (event.key === 'ArrowRight') next = index === last ? 0 : index + 1
  else if (event.key === 'Home') next = 0
  else if (event.key === 'End') next = last
  else if (event.key === 'Delete') {
    event.preventDefault()
    closeTab(tabs.value[index].id)
    return
  } else return
  event.preventDefault()
  void selectTab(tabs.value[next].id, true)
}

watch(() => props.open, value => {
  if (!value) return
  if (!tabs.value.length) addTab()
  else void selectTab(activeId.value, true)
}, { immediate: true })
</script>

<style scoped>
.side-tabs-header {
  display: flex;
  align-items: center;
  flex: none;
  gap: 4px;
  min-height: 54px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--line);
}

.side-tab-list {
  display: flex;
  gap: 4px;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
}

.side-tab {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  width: 144px;
  padding-right: 4px;
  border-radius: 8px;
}

.side-tab:hover,
.side-tab.is-active {
  background: var(--surface-subtle);
}

.side-tab-select {
  display: flex;
  align-items: center;
  flex: 1;
  gap: 7px;
  min-width: 0;
  height: 32px;
  padding: 0 8px;
  border-radius: 8px;
  background: transparent;
  text-align: left;
}

.side-tab-select span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.side-tab-close {
  display: grid;
  place-items: center;
  flex: none;
  width: 24px;
  height: 24px;
  padding: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
}

.side-tab-close:hover {
  background: var(--surface-hover);
  color: var(--text);
}

.side-tab-actions {
  display: flex;
  flex: none;
  gap: 4px;
  margin-left: auto;
}

.side-tabs-header > .chat-header-btn {
  flex: none;
}

.side-tab-pane {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
}

.side-tab-launcher {
  display: grid;
  place-items: center;
  height: 100%;
  padding: 16px;
}

.side-tab-entries {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  justify-content: center;
}

.side-tab-entry {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 17px;
  border-radius: 10px;
  background: var(--surface-subtle);
}

.side-tab-entry:hover {
  background: var(--surface-hover);
}
</style>
