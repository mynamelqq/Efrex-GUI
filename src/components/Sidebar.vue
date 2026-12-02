<template>
  <aside class="sidebar">
    <div class="sidebar-rail">
      <button class="rail-button rail-home" aria-label="新建对话" title="新建对话" :disabled="busy" @click="$emit('new-chat')"><Icon name="home" /></button>
      <button class="rail-button" aria-label="选择工作目录" title="选择工作目录" :disabled="busy" @click="$emit('select-workspace')"><Icon name="folder" /></button>
      <button class="rail-button" aria-label="模型连接" title="模型连接" :disabled="busy" @click="$emit('open-settings')"><Icon name="settings" /></button>
      <div class="rail-spacer"></div>
      <div class="rail-avatar" title="Efrex">E</div>
    </div>

    <div class="sidebar-body">
      <div class="sidebar-heading"><span class="sidebar-title">Efrex</span><span class="sidebar-title-mark"><Icon name="chevron-down" /></span></div>
      <button class="new-task" :disabled="busy" @click="$emit('new-chat')"><Icon name="plus" /><span>新对话</span></button>

      <div class="sidebar-section">
        <div class="sidebar-section-heading">
          <span class="sidebar-label">项目</span>
          <button class="sidebar-add-project" :disabled="busy" aria-label="添加项目" title="选择工作目录" @click="$emit('select-workspace')"><Icon name="plus" /></button>
        </div>
        <div v-for="project in projects" :key="project.workspace" class="sidebar-project">
          <button class="project-link" :aria-expanded="!collapsed.has(project.workspace)" :title="project.workspace" @click="toggleProject(project.workspace)"><Icon name="folder" /><span>{{ project.name }}</span><Icon name="chevron-down" class="project-chevron" :class="{ collapsed: collapsed.has(project.workspace) }" /></button>
          <div v-if="!collapsed.has(project.workspace)" class="sidebar-sessions">
            <button v-for="session in expanded.has(project.workspace) ? project.sessions : project.sessions.slice(0, 5)" :key="session.id" class="recent-link" :class="{ 'is-active': activeSessionId === session.id && workspace === project.workspace }" :disabled="busy" :title="session.title" @click="$emit('resume', session)"><span>{{ session.title }}</span></button>
            <button v-if="project.sessions.length > 5" class="sidebar-show-more" :aria-expanded="expanded.has(project.workspace)" @click="toggleExpanded(project.workspace)">{{ expanded.has(project.workspace) ? '收起' : '展开显示' }}</button>
            <div v-if="!project.sessions.length" class="sidebar-empty">此项目还没有对话</div>
          </div>
        </div>
        <div v-if="!projects.length" class="sidebar-empty">选择目录后开始对话</div>
      </div>

      <div class="sidebar-bottom">
        <button class="sidebar-settings" :disabled="busy" @click="$emit('open-settings')"><Icon name="settings" /><span>模型连接</span></button>
        <button class="workspace-switch" :disabled="busy" :title="workspace || '选择工作目录'" @click="$emit('select-workspace')"><Icon name="folder" /><span>{{ workspace || '选择工作目录' }}</span></button>
      </div>
    </div>
  </aside>
</template>

<script setup>
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
const props = defineProps({
  sessions: { type: Array, default: () => [] },
  historySessions: { type: Array, default: () => [] },
  activeSessionId: { type: String, default: null },
  busy: Boolean,
  workspace: { type: String, default: '' }
})
defineEmits(['resume', 'new-chat', 'select-workspace', 'open-settings'])

const collapsed = ref(new Set())
const expanded = ref(new Set())
const toggleExpanded = workspace => {
  const next = new Set(expanded.value)
  if (next.has(workspace)) next.delete(workspace)
  else next.add(workspace)
  expanded.value = next
}
const toggleProject = workspace => {
  const next = new Set(collapsed.value)
  if (next.has(workspace)) next.delete(workspace)
  else next.add(workspace)
  collapsed.value = next
}
const projects = computed(() => {
  const byWorkspace = new Map()
  const addSession = session => {
    if (!session?.workspace || !session?.id) return
    if (!byWorkspace.has(session.workspace)) byWorkspace.set(session.workspace, new Map())
    byWorkspace.get(session.workspace).set(session.id, session)
  }
  for (const session of props.historySessions) addSession(session)
  for (const session of props.sessions) addSession({ ...session, workspace: props.workspace })
  if (props.workspace && !byWorkspace.has(props.workspace)) byWorkspace.set(props.workspace, new Map())
  return [...byWorkspace].map(([workspace, sessions]) => {
    const ordered = [...sessions.values()].sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    return { workspace, name: workspace.split(/[\\/]/).filter(Boolean).pop() || workspace, sessions: ordered, date: ordered[0]?.date || '' }
  }).sort((a, b) => b.date.localeCompare(a.date))
})
</script>
