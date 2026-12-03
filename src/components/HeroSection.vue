<template>
  <section class="hero">
    <div class="hero-copy">
      <div class="brand-symbol"><Icon name="agent-mark" /></div>
      <h1>我们要构建什么？</h1>
    </div>

    <div class="composer-stack">
      <div class="composer-context">
        <span class="context-item is-static">
          <Icon name="laptop" />
          <span>此计算机</span>
        </span>
        <div ref="projectPicker" class="project-picker">
          <button
            type="button"
            class="context-item"
            :class="{ 'is-open': isProjectMenuOpen }"
            :disabled="busy"
            :title="workspace || '选择项目'"
            aria-haspopup="menu"
            :aria-expanded="isProjectMenuOpen"
            @click="toggleProjectMenu"
          >
            <Icon name="project-folder" />
            <span>{{ workspace ? getNameFromPath(workspace) : '选择项目' }}</span>
          </button>

          <Transition name="project-menu">
            <div v-if="isProjectMenuOpen" class="project-menu" role="menu">
              <div class="project-menu-search">
                <Icon name="search" />
                <input
                  ref="projectSearchInput"
                  v-model.trim="projectQuery"
                  type="text"
                  placeholder="搜索项目"
                  aria-label="搜索项目"
                  @keydown.escape="isProjectMenuOpen = false"
                />
              </div>

              <div class="project-menu-divider"></div>

              <div class="project-menu-list">
                <button
                  v-for="item in filteredProjects"
                  :key="item.workspace"
                  type="button"
                  role="menuitem"
                  class="project-menu-item"
                  :class="{ 'is-active': item.workspace === workspace }"
                  :title="item.workspace"
                  @click="selectProject(item.workspace)"
                >
                  <Icon name="project-folder" />
                  <span class="project-menu-name">{{ item.name }}</span>
                  <Icon v-if="item.workspace === workspace" name="check" class="project-menu-check" />
                </button>
                <div v-if="!filteredProjects.length" class="project-menu-empty">
                  {{ projectQuery ? '未找到匹配项目' : '暂无已记录项目' }}
                </div>
              </div>

              <div class="project-menu-divider"></div>

              <div class="project-menu-actions">
                <button type="button" role="menuitem" class="project-menu-action" @click="chooseOtherProject">
                  <Icon name="plus" />
                  <span>选择其他项目</span>
                </button>
                <button
                  v-if="workspace"
                  type="button"
                  role="menuitem"
                  class="project-menu-action"
                  @click="clearProject"
                >
                  <Icon name="close" />
                  <span>不在项目中工作</span>
                </button>
              </div>
            </div>
          </Transition>
        </div>
      </div>

      <div class="composer">
        <div v-if="attachments.length" class="attachment-list">
          <div v-for="attachment in attachments" :key="attachment.path" class="attachment-chip">
            <Icon name="file" />
            <span :title="attachment.path">{{ attachment.name }}</span>
            <button type="button" aria-label="移除附件" @click="removeAttachment(attachment.path)">
              <Icon name="close" />
            </button>
          </div>
        </div>

        <textarea
          v-model="draft"
          rows="2"
          aria-label="输入任务指令"
          placeholder="描述要执行的任务，Ctrl+Enter 运行"
          @keydown.ctrl.enter.prevent="submit"
        ></textarea>

        <div class="composer-toolbar">
          <div class="composer-left">
            <div ref="attachmentPicker" class="attachment-picker">
              <button
                type="button"
                class="square-button"
                :disabled="busy"
                aria-label="添加上下文"
                aria-haspopup="menu"
                :aria-expanded="isAttachmentMenuOpen"
                @click="isAttachmentMenuOpen = !isAttachmentMenuOpen"
              >
                <Icon name="plus" />
              </button>
              <Transition name="attachment-menu">
                <div v-if="isAttachmentMenuOpen" class="attachment-menu" role="menu">
                  <div class="attachment-menu-label">添加</div>
                  <button type="button" role="menuitem" @click="pickAttachment('file')">
                    <span class="attachment-menu-icon"><Icon name="file" /></span>
                    <span>文件</span>
                  </button>
                  <button type="button" role="menuitem" @click="pickAttachment('folder')">
                    <span class="attachment-menu-icon"><Icon name="folder" /></span>
                    <span>项目目录</span>
                  </button>
                </div>
              </Transition>
            </div>
          </div>

          <div class="composer-right">
            <button
              type="button"
              class="mode-button"
              :disabled="busy"
              :title="model || '配置模型连接'"
              @click="$emit('open-settings')"
            >
              <span>{{ model || (workspace ? '配置模型' : '未连接模型') }}</span>
            </button>
            <button
              type="button"
              class="send-button"
              :disabled="busy || !draft.trim()"
              aria-label="运行任务"
              @click="submit"
            >
              <Icon name="arrow-up" />
            </button>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  modelValue: { type: String, default: '' },
  model: { type: String, default: '' },
  workspace: { type: String, default: '' },
  projects: { type: Array, default: () => [] },
  busy: Boolean
})

const emit = defineEmits([
  'update:modelValue',
  'send',
  'workspace-change',
  'select-workspace',
  'clear-workspace',
  'open-settings'
])

const draft = computed({
  get: () => props.modelValue,
  set: value => emit('update:modelValue', value)
})

const submit = () => {
  if (props.busy || !draft.value.trim()) return
  emit('send', { text: draft.value.trim(), attachments: attachments.value.map(item => item.path) })
}

const attachmentPicker = ref(null)
const isAttachmentMenuOpen = ref(false)
const projectPicker = ref(null)
const projectSearchInput = ref(null)
const isProjectMenuOpen = ref(false)
const projectQuery = ref('')
const attachments = ref([])

const filteredProjects = computed(() => {
  const q = projectQuery.value.toLowerCase()
  if (!q) return props.projects
  return props.projects.filter(item =>
    item.name.toLowerCase().includes(q) || item.workspace.toLowerCase().includes(q)
  )
})

const toggleProjectMenu = () => {
  if (props.busy) return
  isProjectMenuOpen.value = !isProjectMenuOpen.value
  if (isProjectMenuOpen.value) {
    projectQuery.value = ''
    nextTick(() => projectSearchInput.value?.focus())
  }
}

const selectProject = workspace => {
  isProjectMenuOpen.value = false
  if (workspace && workspace !== props.workspace) emit('workspace-change', workspace)
}

const chooseOtherProject = () => {
  isProjectMenuOpen.value = false
  emit('select-workspace')
}

const clearProject = () => {
  isProjectMenuOpen.value = false
  emit('clear-workspace')
}

watch(() => props.workspace, () => {
  attachments.value = []
})

const getNameFromPath = path => path.split(/[\\/]/).filter(Boolean).pop() || path

const pickAttachment = async type => {
  isAttachmentMenuOpen.value = false
  const picker = type === 'folder' ? window.fileDialog?.pickFolder : window.fileDialog?.pickFiles
  if (!picker) return

  const paths = await picker()
  if (type === 'folder') {
    if (paths[0]) emit('workspace-change', paths[0])
    return
  }
  const existingPaths = new Set(attachments.value.map(attachment => attachment.path))
  const additions = paths
    .filter(path => !existingPaths.has(path))
    .map(path => ({ path, name: getNameFromPath(path), type }))
  attachments.value.push(...additions)
}

const removeAttachment = path => {
  attachments.value = attachments.value.filter(attachment => attachment.path !== path)
}

const closeMenus = event => {
  if (event.type === 'keydown' && event.key !== 'Escape') return
  if (event.type === 'click') {
    if (!attachmentPicker.value?.contains(event.target)) isAttachmentMenuOpen.value = false
    if (!projectPicker.value?.contains(event.target)) isProjectMenuOpen.value = false
    return
  }
  isAttachmentMenuOpen.value = false
  isProjectMenuOpen.value = false
}

onMounted(() => {
  document.addEventListener('click', closeMenus)
  document.addEventListener('keydown', closeMenus)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', closeMenus)
  document.removeEventListener('keydown', closeMenus)
})
</script>
