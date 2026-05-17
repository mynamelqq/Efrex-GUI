<template>
  <header class="window-bar" @dblclick="handleBarDoubleClick">
    <div class="window-bar-left">
      <div class="workspace-switcher">
        <span class="workspace-switcher-icon"><Icon name="folder" /></span>
        <span>My Workspace</span>
      </div>
    </div>

    <div class="window-bar-center">
      <label class="searchbar">
        <span class="search-icon"><Icon name="search" /></span>
        <input type="text" placeholder="搜索任务、智能体或项目..." />
        <span class="search-shortcut">Ctrl K</span>
      </label>
    </div>

    <div class="window-bar-right">
      <div class="topbar-actions">
        <div class="ghost-icon"><Icon name="bell" /></div>
        <div class="ghost-icon"><Icon name="help" /></div>
        <div class="user-badge">E</div>
      </div>

      <div class="window-controls">
        <button type="button" class="window-btn" data-action="minimize" aria-label="最小化" @click="handleAction('minimize')">
          <Icon name="minus" />
        </button>
        <button type="button" class="window-btn" data-action="maximize" aria-label="最大化" @click="handleAction('maximize')">
          <Icon :name="isMaximized ? 'restore' : 'maximize'" />
        </button>
        <button type="button" class="window-btn close" data-action="close" aria-label="关闭" @click="handleAction('close')">
          <Icon name="close" />
        </button>
      </div>
    </div>
  </header>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import Icon from './Icon.vue'

const isMaximized = ref(false)

function updateButton() {
  // reactive via :name binding
}

async function syncWindowState() {
  if (!window.windowControls) return
  isMaximized.value = await window.windowControls.isMaximized()
}

async function handleAction(action) {
  if (!window.windowControls) {
    console.warn('[window-controls] unavailable', action)
    return
  }
  try {
    if (action === 'minimize') {
      await window.windowControls.minimize()
    } else if (action === 'maximize') {
      isMaximized.value = await window.windowControls.toggleMaximize()
    } else if (action === 'close') {
      await window.windowControls.close()
    }
  } catch (error) {
    console.error(`[window-controls] ${action} failed`, error)
  }
}

async function handleBarDoubleClick(event) {
  const target = event.target
  if (!(target instanceof HTMLElement)) return

  if (target.closest('.searchbar, .window-controls, button, input, textarea, select, a')) {
    return
  }

  await handleAction('maximize')
}

onMounted(() => {
  syncWindowState()
})
</script>
