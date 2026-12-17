<template>
  <header ref="headerRef" class="sidebar-header">
    <button
      type="button"
      class="sidebar-brand"
      :class="{ 'is-open': openMenu === 'brand' }"
      :aria-expanded="openMenu === 'brand'"
      aria-haspopup="menu"
      @click="toggleMenu('brand')"
    >
      <span class="sidebar-brand-name">Efrex</span>
      <Icon name="chevron-down" class="sidebar-brand-chevron" />
    </button>

    <div class="sidebar-header-tools">
      <button
        type="button"
        class="sidebar-header-btn"
        :class="{ 'is-active': filterMode !== 'all' || openMenu === 'filter' }"
        :aria-expanded="openMenu === 'filter'"
        aria-haspopup="menu"
        title="筛选列表"
        aria-label="筛选列表"
        @click="toggleMenu('filter')"
      >
        <Icon name="filter" />
        <span v-if="filterMode !== 'all'" class="sidebar-filter-dot" aria-hidden="true"></span>
      </button>

      <button
        ref="searchButtonRef"
        type="button"
        class="sidebar-header-btn"
        :class="{ 'is-active': searchOpen }"
        :aria-pressed="searchOpen"
        title="搜索任务"
        aria-label="搜索任务"
        @click="handleToggleSearch"
      >
        <Icon name="search" />
      </button>
    </div>

    <div v-if="openMenu === 'brand'" class="sidebar-popover is-left" role="menu">
      <button type="button" class="sidebar-popover-item" role="menuitem" @click="runBrandAction('expand-all')">
        <Icon name="unfold" />
        <span>展开全部项目</span>
      </button>
      <button type="button" class="sidebar-popover-item" role="menuitem" @click="runBrandAction('collapse-all')">
        <Icon name="fold" />
        <span>折叠全部项目</span>
      </button>
      <div class="sidebar-popover-divider" role="separator"></div>
      <button type="button" class="sidebar-popover-item" role="menuitem" @click="runBrandAction('open-settings')">
        <Icon name="settings" />
        <span>应用设置</span>
      </button>
    </div>

    <div v-if="openMenu === 'filter'" class="sidebar-popover is-right" role="menu">
      <button
        v-for="option in filterOptions"
        :key="option.value"
        type="button"
        class="sidebar-popover-item"
        :class="{ 'is-selected': filterMode === option.value }"
        role="menuitemradio"
        :aria-checked="filterMode === option.value"
        @click="selectFilter(option.value)"
      >
        <span>{{ option.label }}</span>
        <Icon v-if="filterMode === option.value" name="check" class="sidebar-popover-check" />
      </button>
    </div>
  </header>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from './Icon.vue'

defineProps({
  filterMode: { type: String, default: 'all' },
  searchOpen: Boolean
})

const emit = defineEmits([
  'update:filterMode',
  'toggle-search',
  'expand-all',
  'collapse-all',
  'open-settings'
])

const filterOptions = [
  { value: 'all', label: '全部任务' },
  { value: 'active', label: '仅进行中' },
  { value: 'pinned', label: '仅已置顶' }
]

const headerRef = ref(null)
const searchButtonRef = ref(null)
const openMenu = ref('')

const closeMenu = () => {
  openMenu.value = ''
}

const toggleMenu = name => {
  openMenu.value = openMenu.value === name ? '' : name
}

const selectFilter = value => {
  emit('update:filterMode', value)
  closeMenu()
}

const runBrandAction = action => {
  closeMenu()
  emit(action)
}

const handleToggleSearch = () => {
  closeMenu()
  emit('toggle-search')
}

const handleDocumentPointerDown = event => {
  if (!openMenu.value) return
  if (headerRef.value?.contains(event.target)) return
  closeMenu()
}

const handleDocumentKeyDown = event => {
  if (event.key === 'Escape' && openMenu.value) {
    event.stopPropagation()
    closeMenu()
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown)
  document.addEventListener('keydown', handleDocumentKeyDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown)
  document.removeEventListener('keydown', handleDocumentKeyDown)
})

defineExpose({
  focusSearchButton: () => searchButtonRef.value?.focus()
})
</script>
