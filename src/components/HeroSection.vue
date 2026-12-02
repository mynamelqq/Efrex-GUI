<template>
  <section class="hero">
    <div class="hero-copy">
      <div class="brand-symbol"><Icon name="spark" /></div>
      <h1>你想在 <span>{{ workspace ? getNameFromPath(workspace) : '当前项目' }}</span> 中构建什么？</h1>
    </div>

    <div class="composer">
      <div v-if="workspace || attachments.length" class="attachment-list">
        <div v-if="workspace" class="attachment-chip"><Icon name="folder" /><span :title="workspace">{{ getNameFromPath(workspace) }}</span></div>
        <div v-for="attachment in attachments" :key="attachment.path" class="attachment-chip">
          <Icon name="file" />
          <span :title="attachment.path">{{ attachment.name }}</span>
          <button type="button" aria-label="移除附件" @click="removeAttachment(attachment.path)">
            <Icon name="close" />
          </button>
        </div>
      </div>
      <textarea v-model="draft" rows="2" placeholder="随心输入" @keydown.ctrl.enter.prevent="submit"></textarea>
      <div class="composer-toolbar">
        <div class="composer-left">
          <div ref="attachmentPicker" class="attachment-picker">
            <button
              type="button"
              class="square-button"
              :disabled="busy"
              aria-label="添加附件"
              aria-haspopup="menu"
              :aria-expanded="isAttachmentMenuOpen"
              @click="isAttachmentMenuOpen = !isAttachmentMenuOpen"
            >
              <Icon name="plus" />
            </button>
            <Transition name="attachment-menu">
              <div v-if="isAttachmentMenuOpen" class="attachment-menu" role="menu">
                <button type="button" role="menuitem" @click="pickAttachment('file')">
                  <span class="attachment-menu-icon"><Icon name="file" /></span>
                  <span><strong>选择文件</strong><small>添加一个或多个文件</small></span>
                </button>
                <button type="button" role="menuitem" @click="pickAttachment('folder')">
                  <span class="attachment-menu-icon"><Icon name="folder" /></span>
                  <span><strong>选择文件夹</strong><small>打开 Windows 文件夹选择器</small></span>
                </button>
              </div>
            </Transition>
          </div>
        </div>
        <div class="composer-right">
          <span class="mode-button"><span>{{ model || (workspace ? '读取模型配置…' : '选择工作目录') }}</span></span>
          <button class="send-button" :disabled="busy || !draft.trim()" aria-label="发送" @click="submit"><Icon name="send" /></button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Icon from './Icon.vue'
const props = defineProps({ modelValue: { type: String, default: '' }, model: { type: String, default: '' }, workspace: { type: String, default: '' }, busy: Boolean })
const emit = defineEmits(['update:modelValue', 'send', 'workspace-change'])
const draft = computed({ get: () => props.modelValue, set: value => emit('update:modelValue', value) })
const submit = () => {
  if (props.busy || !draft.value.trim()) return
  emit('send', { text: draft.value.trim(), attachments: attachments.value.map(item => item.path) })
}


const attachmentPicker = ref(null)
const isAttachmentMenuOpen = ref(false)
const attachments = ref([])
watch(() => props.workspace, () => { attachments.value = [] })

const getNameFromPath = (path) => path.split(/[\\/]/).filter(Boolean).pop() || path

const pickAttachment = async (type) => {
  isAttachmentMenuOpen.value = false
  const picker = type === 'folder' ? window.fileDialog?.pickFolder : window.fileDialog?.pickFiles
  if (!picker) return

  const paths = await picker()
  if (type === 'folder') {
    if (paths[0]) emit('workspace-change', paths[0])
    return
  }
  const existingPaths = new Set(attachments.value.map((attachment) => attachment.path))
  const additions = paths
    .filter((path) => !existingPaths.has(path))
    .map((path) => ({ path, name: getNameFromPath(path), type }))
  attachments.value.push(...additions)
}

const removeAttachment = (path) => {
  attachments.value = attachments.value.filter((attachment) => attachment.path !== path)
}

const closeAttachmentMenu = (event) => {
  if (event.type === 'keydown' && event.key !== 'Escape') return
  if (event.type === 'click' && attachmentPicker.value?.contains(event.target)) return
  isAttachmentMenuOpen.value = false
}

onMounted(() => {
  document.addEventListener('click', closeAttachmentMenu)
  document.addEventListener('keydown', closeAttachmentMenu)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', closeAttachmentMenu)
  document.removeEventListener('keydown', closeAttachmentMenu)
})

</script>
