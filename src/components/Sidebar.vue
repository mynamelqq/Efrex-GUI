<template>
  <aside class="sidebar">
    <div class="brand">
      <div class="brand-mark">
        <Icon name="spark" />
      </div>
      <div>
        <div class="brand-name">Efrex Code</div>
        <div class="brand-sub">Agent Workspace</div>
      </div>
    </div>

    <nav class="nav">
      <button
        v-for="item in navItems"
        :key="item.label"
        class="nav-item"
        :class="{ 'is-active': item.active }"
      >
        <span class="nav-icon"><Icon :name="item.icon" /></span>
        <span>{{ item.label }}</span>
      </button>
    </nav>

    <div class="workspace-card">
      <div class="workspace-avatar">E</div>
      <div>
        <div class="workspace-name">Efrex Team</div>
        <div class="workspace-plan">Pro Plan</div>
      </div>
    </div>
  </aside>
</template>

<script setup>
import { ref } from 'vue'
import Icon from './Icon.vue'

const navItems = ref([
  { label: 'Overview', icon: 'home', active: true },
  { label: 'Agents', icon: 'agents' },
  { label: 'Projects', icon: 'folder' },
  { label: 'Workflows', icon: 'flow' },
  { label: 'Settings', icon: 'settings' }
])
</script>
