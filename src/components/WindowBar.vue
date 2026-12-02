<template>
  <header class="window-bar" @dblclick="handleBarDoubleClick">
    <div class="window-bar-left">
      <button
        type="button"
        class="window-bar-toggle"
        :aria-label="sidebarOpen ? '收起侧栏' : '展开侧栏'"
        :title="sidebarOpen ? '收起侧栏' : '展开侧栏'"
        @click="$emit('toggle-sidebar')"
      >
        <Icon name="sidebar" />
      </button>

      <div class="window-nav">
        <button
          type="button"
          class="window-nav-btn"
          aria-label="后退"
          title="后退"
          :disabled="busy || !canGoBack"
          @click="$emit('nav-back')"
        >
          <Icon name="chevron-left" />
        </button>
        <button
          type="button"
          class="window-nav-btn"
          aria-label="前进"
          title="前进"
          :disabled="busy || !canGoForward"
          @click="$emit('nav-forward')"
        >
          <Icon name="chevron-right" />
        </button>
      </div>

      <TopMenuBar
        :busy="busy"
        :sidebar-open="sidebarOpen"
        @action="$emit('menu-action', $event)"
      />
    </div>

    <div class="window-bar-right">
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
import TopMenuBar from './TopMenuBar.vue'

defineProps({
  sidebarOpen: { type: Boolean, default: true },
  busy: Boolean,
  canGoBack: Boolean,
  canGoForward: Boolean
})

defineEmits(['toggle-sidebar', 'nav-back', 'nav-forward', 'menu-action'])

const isMaximized = ref(false)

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

  if (target.closest('.window-controls, .window-bar-left, button, input, textarea, select, a')) {
    return
  }

  await handleAction('maximize')
}

onMounted(() => {
  syncWindowState()
})
</script>
