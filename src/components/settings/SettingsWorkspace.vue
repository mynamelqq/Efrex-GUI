<template>
  <div class="workspace-frame preferences">
    <nav v-show="sidebarOpen" aria-label="设置">
      <button ref="back" @click="$emit('close')"><Icon name="chevron-left" />返回应用</button>
      <button :class="{ selected: !workspace }" @click="select('')"><Icon name="settings" />常规</button>
      <h3 v-if="projects.length">项目</h3>
      <div class="project-list">
        <button
          v-for="project in visibleProjects"
          :key="project.workspace"
          :class="{ selected: matches(project) }"
          :title="project.workspace"
          @click="select(project.workspace)"
        >
          <Icon :name="matches(project) ? 'project-folder-open' : 'folder'" /><span>{{ project.name }}</span>
        </button>
        <button v-if="limit < projects.length" class="more" @click="limit += 5"><Icon name="more" />查看更多</button>
      </div>
    </nav>
    <main ref="canvas" class="main">
      <div class="page">
        <div v-show="!workspace">
          <h1>常规</h1>
          <slot />
        </div>
        <template v-if="workspace">
          <h1>{{ projects.find(matches)?.name || workspace }}</h1>
          <p class="project-path"><Icon name="folder" />{{ workspace }}</p>
          <ProjectContext :key="workspace" :workspace="workspace" :contexts="contexts" :ensure-trusted="ensureTrusted" />
        </template>
      </div>
    </main>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { workspaceKey } from '../../utils/workspace.js'
import Icon from '../Icon.vue'
import ProjectContext from './ProjectContext.vue'
import './preferences.css'

const props = defineProps({
  initialProject: String,
  workspace: String,
  sidebarOpen: Boolean,
  projects: Array,
  contexts: Object,
  ensureTrusted: Function
})
const emit = defineEmits(['close', 'select'])
const matches = item => workspaceKey(item.workspace) === workspaceKey(props.workspace)
const limit = ref(5)
const canvas = ref(null)
const back = ref(null)
const visibleProjects = computed(() => {
  const items = props.projects.slice(0, limit.value)
  const target = props.projects.find(item => workspaceKey(item.workspace) === workspaceKey(props.initialProject))
  if (target && !items.includes(target)) items.splice(-1, 1, target)
  return items
})

const select = path => emit('select', path)
watch(() => props.workspace, () => {
  canvas.value.scrollTop = 0
})

watch(() => visibleProjects.value.map(item => item.workspace).join('\n'), () => {
  props.contexts.preload(visibleProjects.value)
}, { immediate: true })

onMounted(() => {
  back.value.focus()
})
</script>
