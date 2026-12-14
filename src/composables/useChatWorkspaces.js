import { computed, reactive, watch } from 'vue'

export function createWorkspaceState() {
  return {
    open: false,
    split: 0.5,
    lastSplit: 0.5,
    tabs: [],
    activeTabId: '',
    changesRequest: null,
    files: {
      expandedPaths: new Set(['']),
      selectedPath: '',
      scrollPositions: new Map(),
      treeScrollTop: 0,
      treeWidth: 240,
      treeOpen: true,
      wrap: false
    }
  }
}

export function useChatWorkspaces(store) {
  const states = reactive(new Map())
  const { selectedKey, entries } = store
  watch(selectedKey, key => {
    if (!states.has(key)) states.set(key, createWorkspaceState())
  }, { immediate: true, flush: 'sync' })

  watch(() => Array.from(entries.keys()), () => {
    for (const key of states.keys()) {
      if (!entries.has(key)) states.delete(key)
    }
  })

  const currentPanel = computed(() => states.get(selectedKey.value))
  // 只有当前会话和已打开过标签的会话需要挂载侧栏。
  const panels = computed(() => Array.from(states, ([key, state]) => ({
    key, state, session: entries.get(key)
  })).filter(panel => panel.session && (panel.key === selectedKey.value || panel.state.tabs.length)))

  return { panels, currentPanel }
}
