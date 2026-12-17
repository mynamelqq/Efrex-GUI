<template>
  <div v-if="session.mcpError" class="notice">部分 MCP 配置或连接加载失败</div>
  <div v-if="session.mcpLoading" class="notice">正在连接…</div>
  <div v-else-if="!session.mcpServers.length && !session.mcpError" class="notice">未配置 MCP 服务器</div>
  <div v-if="error" class="notice" role="alert">{{ error }}</div>
  <details v-for="server in session.mcpServers" :key="server.name">
    <summary>
      <Icon name="chevron-right" />
      <strong :title="server.name">{{ server.name }}</strong>
      <span class="tool-count">{{ server.tools.length }} 个工具</span>
      <span class="connection" :data-status="pending === server.name ? 'pending' : server.status">
        {{ pending === server.name ? '更新中…' : statuses[server.status] || server.status }}
      </span>
    </summary>
    <div class="server-actions">
      <button v-if="server.status !== 'disabled'" type="button" :disabled="busy" @click="manage(server.name, 'reconnect')">
        <Icon name="refresh" />重连
      </button>
      <button type="button" :disabled="busy" @click="manage(server.name, server.status === 'disabled' ? 'enable' : 'disable')">
        <Icon name="power" />{{ server.status === 'disabled' ? '启用' : '禁用' }}
      </button>
    </div>
    <ul v-if="server.tools.length">
      <li v-for="tool in server.tools" :key="tool">{{ tool.replace(/^mcp__.+?__/, '') }}</li>
    </ul>
  </details>
</template>

<script setup>
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import { activeStatuses } from '../session-state.js'

const props = defineProps({ session: { type: Object, required: true } })
const statuses = { connected: '已连接', failed: '连接失败', pending: '连接中', disabled: '已禁用', 'needs-auth': '需要授权' }
const pending = ref('')
const error = ref('')
const busy = computed(() => !!pending.value || props.session.mcpLoading || activeStatuses.has(props.session.status))

async function manage(name, action) {
  if (busy.value) return
  pending.value = name
  error.value = ''
  try {
    await window.agent.manageMcp({ sessionKey: props.session.sessionKey, name, action })
  } catch {
    error.value = '操作失败，请稍后重试'
  } finally {
    pending.value = ''
  }
}
</script>

<style scoped>
.notice {
  padding: 6px 12px 10px;
}
summary {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 9px;
  cursor: pointer;
  list-style: none;
}
summary:hover,
details[open] {
  background: var(--surface-subtle);
  border-radius: 9px;
}
details[open] > summary .icon {
  transform: rotate(90deg);
}
summary strong {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--text);
  font-size: 13px;
  font-weight: 500;
}
.connection,
.tool-count {
  flex: none;
}
.connection {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.connection::before {
  content: '';
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #b7bbc0;
}
[data-status="connected"]::before {
  background: #49896e;
}
[data-status="failed"]::before,
[data-status="needs-auth"]::before {
  background: #bc8044;
}
ul {
  margin: 0;
  padding: 2px 12px 10px 32px;
  font-family: var(--font-mono);
  line-height: 1.9;
  overflow-wrap: anywhere;
  user-select: text;
  list-style: none;
}
.server-actions {
  display: flex;
  gap: 6px;
  padding: 0 12px 6px 24px;
}
button {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 8px;
  border-radius: 7px;
  color: var(--text-secondary);
  background: transparent;
}
button:hover {
  background: var(--surface-hover);
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
@container (max-width: 280px) {
  .tool-count {
    display: none;
  }
}
</style>
