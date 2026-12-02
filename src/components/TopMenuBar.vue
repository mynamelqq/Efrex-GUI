<template>
  <nav ref="menuBarRef" class="top-menu-bar" aria-label="主菜单">
    <div v-for="menu in menus" :key="menu.id" class="top-menu-group">
      <button
        type="button"
        class="top-menu-trigger"
        :class="{ 'is-open': openMenuId === menu.id }"
        aria-haspopup="menu"
        :aria-expanded="openMenuId === menu.id"
        @click="toggleMenu(menu.id)"
        @mouseenter="switchMenuOnHover(menu.id)"
      >
        {{ menu.label }}
      </button>

      <div v-if="openMenuId === menu.id" class="top-menu-dropdown" role="menu">
        <template v-for="(item, index) in menu.items" :key="item.id || index">
          <div v-if="item.divider" class="top-menu-divider" role="separator"></div>
          <button
            v-else
            type="button"
            class="top-menu-item"
            role="menuitem"
            :disabled="isItemDisabled(item)"
            @mousedown.prevent
            @click="runItem(item)"
          >
            <span>{{ item.label }}</span>
            <kbd v-if="item.shortcut">{{ item.shortcut }}</kbd>
          </button>
        </template>
      </div>
    </div>
  </nav>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps({
  busy: Boolean,
  sidebarOpen: { type: Boolean, default: true }
})

const emit = defineEmits(['action'])

const menuBarRef = ref(null)
const openMenuId = ref(null)

const menus = [
  {
    id: 'file',
    label: '文件',
    items: [
      { id: 'new-task', label: '新任务', shortcut: 'Ctrl+N', disableWhenBusy: true },
      { id: 'select-workspace', label: '选择项目目录', disableWhenBusy: true },
      { id: 'open-settings', label: '模型连接', disableWhenBusy: true },
      { divider: true },
      { id: 'close-window', label: '关闭窗口' }
    ]
  },
  {
    id: 'edit',
    label: '编辑',
    items: [
      { id: 'undo', label: '撤销', shortcut: 'Ctrl+Z', command: 'undo' },
      { id: 'redo', label: '重做', shortcut: 'Ctrl+Y', command: 'redo' },
      { divider: true },
      { id: 'cut', label: '剪切', shortcut: 'Ctrl+X', command: 'cut' },
      { id: 'copy', label: '复制', shortcut: 'Ctrl+C', command: 'copy' },
      { id: 'paste', label: '粘贴', shortcut: 'Ctrl+V', command: 'paste' },
      { divider: true },
      { id: 'select-all', label: '全选', shortcut: 'Ctrl+A', command: 'selectAll' }
    ]
  },
  {
    id: 'view',
    label: '视图',
    items: [
      { id: 'toggle-sidebar', label: '切换侧边栏' },
      { id: 'go-home', label: '工作区首页', disableWhenBusy: true },
      { id: 'cancel-run', label: '停止运行', requireBusy: true }
    ]
  },
  {
    id: 'help',
    label: '帮助',
    items: [
      { id: 'shortcuts', label: '快捷键说明' },
      { id: 'about', label: '关于 Efrex' }
    ]
  }
]

const toggleMenu = id => {
  openMenuId.value = openMenuId.value === id ? null : id
}

const switchMenuOnHover = id => {
  if (openMenuId.value && openMenuId.value !== id) {
    openMenuId.value = id
  }
}

const isItemDisabled = item => {
  if (item.disableWhenBusy && props.busy) return true
  if (item.requireBusy && !props.busy) return true
  return false
}

const runItem = async item => {
  if (isItemDisabled(item)) return
  openMenuId.value = null

  if (item.command) {
    if (item.command === 'paste') {
      try {
        const text = await navigator.clipboard.readText()
        if (text && document.activeElement && 'value' in document.activeElement) {
          document.execCommand('insertText', false, text)
          return
        }
      } catch {
        // Fallback to execCommand
      }
    }
    document.execCommand(item.command)
    return
  }

  emit('action', item.id)
}

const handleDocumentClick = event => {
  if (!menuBarRef.value?.contains(event.target)) {
    openMenuId.value = null
  }
}

const handleKeydown = event => {
  if (event.key === 'Escape') {
    openMenuId.value = null
  }
}

onMounted(() => {
  document.addEventListener('click', handleDocumentClick)
  document.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick)
  document.removeEventListener('keydown', handleKeydown)
})
</script>
