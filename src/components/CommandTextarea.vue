<template>
  <div v-if="panel || suggestions.length" ref="popup" class="command-popup" @keydown.esc.stop="dismiss">
    <div v-if="!panel" :id="listId" ref="listRef" class="command-list" role="listbox" aria-label="命令与技能建议">
      <template v-for="(item, index) in suggestions" :key="item.kind + ':' + item.name">
        <div
          v-if="index === 0 || item.kind !== suggestions[index - 1].kind"
          class="command-group-label"
          :class="{ 'has-divider': index > 0 }"
          aria-hidden="true"
        >
          {{ item.kind === 'command' ? '命令' : '技能' }}
        </div>
        <button
          :id="listId + index"
          class="command-option"
          :class="{ 'is-skill': item.kind === 'skill' }"
          role="option"
          type="button"
          tabindex="-1"
          :aria-selected="index === selected"
          @mousemove="selected = index"
          @mousedown.prevent
          @click="open(item)"
        >
          <Icon :name="item.icon" />
          <strong class="description">
            {{ item.kind === 'skill' ? item.skillName : item.label }}
          </strong>
          <span class="preview" :class="{ 'is-left': item.kind === 'skill' }">{{ suggestionPreview(item) }}</span>
          <Icon v-if="index === selected" name="enter" class="enter-hint" />
        </button>
      </template>
    </div>
    <section v-else aria-live="polite">
      <header>
        <Icon :name="panel.icon" />
        <strong>{{ panel.label }}</strong>
        <span v-if="panel.name === '/mcp' && !unavailable">{{ mcpPreview }}</span>
        <button class="square-button" type="button" aria-label="关闭" @click="dismiss"><Icon name="close" /></button>
      </header>
      <div v-if="panel.name === '/plan' || panel.name === '/compact' || panel.name === '/branch'" class="notice">{{ commandNotice }}</div>
      <div v-else-if="!session?.id" class="notice">请先选择项目</div>
      <div v-else-if="unavailable" class="notice">会话暂不可用，请稍后重试</div>
      <template v-else-if="panel.name === '/status'">
        <div v-if="!usage" class="notice">正在读取上下文…</div>
        <div v-else-if="!usage.capacity" class="notice">请先配置模型</div>
        <div v-else class="context-detail">
          <div class="command-row">
            <strong class="model-name" :title="session.model">{{ session.model }}</strong>
            <strong class="percent">{{ usagePreview }}</strong>
          </div>
          <progress :value="usage.used" :max="usage.capacity" aria-label="上下文占比" />
          <div class="command-row">
            <span>约 {{ format(usage.used) }} / {{ format(usage.capacity) }} tokens</span>
            <span>剩余 {{ format(Math.max(0, usage.capacity - usage.used)) }}</span>
          </div>
        </div>
      </template>
      <McpServerList v-else :session="session" />
    </section>
  </div>
  <div
    ref="input"
    class="command-editor"
    :class="{ 'is-empty': isEmpty }"
    contenteditable="true"
    role="textbox"
    aria-multiline="true"
    :data-placeholder="placeholder"
    v-bind="$attrs"
    :aria-controls="suggestions.length ? listId : undefined"
    :aria-activedescendant="suggestions.length ? listId + selected : undefined"
    aria-autocomplete="list"
    @mouseover="tokenHint.show($event)"
    @mouseleave="tokenHint.hide()"
    @scroll="tokenHint.hide()"
    @mousedown="tokenHint.hide()"
    @keydown.capture="tokenHint.hide()"
    @focus="onFocus"
    @blur="onBlur"
    @input="onInput"
    @keydown="keydown"
    @keyup="updateSlashQuery"
    @mouseup="updateSlashQuery"
    @paste="onPaste"
  ></div>
  <EditorTokenHint ref="tokenHint" />
</template>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { planArgument } from '../plan-command.js'
import { compactInstructions } from '../compact-command.js'
import { activeStatuses } from '../session-state.js'
import Icon from './Icon.vue'
import EditorTokenHint from './EditorTokenHint.vue'
import { createEditorToken } from './editorToken.js'
import McpServerList from './McpServerList.vue'

defineOptions({ inheritAttrs: false })

const props = defineProps({
  session: Object,
  workspace: { type: String, default: '' },
  placeholder: { type: String, default: '' }
})

const emit = defineEmits(['submit', 'branch', 'paste', 'plan'])
const draft = defineModel({ type: String, required: true })

const input = ref(null)
const tokenHint = ref(null)
const popup = ref(null)
const listRef = ref(null)
const focused = ref(false)
const dismissed = ref(false)
const selected = ref(0)
const panel = ref(null)
const unavailable = ref(false)
const commandNotice = ref('')
const submitting = ref(false)
const hostSkills = ref([])
const currentSkills = ref([])
const activeSlash = ref(null)
const listId = useId()

let lastSerialized = ''
let skillsRequestSeq = 0
let lastHostSkillsFetchAt = 0
let refreshTimer
const HOST_SKILLS_REFRESH_THROTTLE_MS = 500

const commands = [
  { kind: 'command', name: '/status', icon: 'context', label: '上下文用量' },
  { kind: 'command', name: '/mcp', icon: 'server', label: 'MCP 服务器' },
  { kind: 'command', name: '/compact', icon: 'fold', label: '压缩上下文' },
  { kind: 'command', name: '/plan', icon: 'plan-mode', label: '计划模式' },
  { kind: 'command', name: '/branch', icon: 'flow', label: '创建新分支' }
]

const effectiveWorkspace = computed(() => props.session?.workspace || props.workspace || '')

async function refreshHostSkills(workspacePath, force = false) {
  if (!window.agent?.listSkills) return
  const now = Date.now()
  clearTimeout(refreshTimer)
  const remaining = HOST_SKILLS_REFRESH_THROTTLE_MS - (now - lastHostSkillsFetchAt)
  if (!force && remaining > 0) {
    refreshTimer = setTimeout(() => refreshHostSkills(workspacePath), remaining)
    return
  }
  lastHostSkillsFetchAt = now
  const seq = ++skillsRequestSeq
  try {
    const items = await window.agent.listSkills(workspacePath || undefined)
    if (seq !== skillsRequestSeq) return
    hostSkills.value = Array.isArray(items) ? items : []
  } catch {
    // 临时 IPC 错误时保留当前工作区的上一次结果。
    if (seq === skillsRequestSeq) lastHostSkillsFetchAt = 0
  }
}

watch(effectiveWorkspace, workspacePath => {
  hostSkills.value = []
  void refreshHostSkills(workspacePath, true)
}, { immediate: true })

watch(() => !!activeSlash.value, active => {
  if (active) void refreshHostSkills(effectiveWorkspace.value)
  else clearTimeout(refreshTimer)
})

// 磁盘条目始终取自当前扫描，worker 只补充激活状态和运行时独有的技能。
const availableSkills = computed(() => {
  const worker = props.session?.skills || []
  const activated = new Set(worker.map(item => item.conditionalRoot).filter(Boolean))
  const byName = new Map()
  for (const item of hostSkills.value) {
    if (item.conditionalRoot && !activated.has(item.conditionalRoot)) continue
    if (item?.name && !byName.has(item.name)) byName.set(item.name, item)
  }
  for (const item of worker) {
    if (item.runtime && !byName.has(item.name)) byName.set(item.name, item)
  }
  return Array.from(byName.values())
})

const planning = computed(() => props.session?.permissionMode === 'plan')
const isEmpty = computed(() => !planning.value && !draft.value && currentSkills.value.length === 0)

const usage = computed(() => props.session?.contextUsage)
const usagePreview = computed(() => usage.value?.capacity
  ? Number((100 * usage.value.used / usage.value.capacity).toFixed(1)) + '%'
  : '')

const mcpPreview = computed(() => {
  const servers = props.session?.mcpServers
  if (!servers?.length || props.session.mcpLoading) return ''
  return servers.filter(server => server.status === 'connected').length + '/' + servers.length + ' 已连接'
})

const format = value => `${Number((value / 1000).toFixed(1))}k`

function suggestionPreview(item) {
  if (item.kind === 'skill') return item.description || ''
  if (item.name === '/status') return usagePreview.value
  if (item.name === '/mcp') return mcpPreview.value
  return ''
}

const suggestions = computed(() => {
  const trigger = activeSlash.value
  if (panel.value || !focused.value || dismissed.value || !trigger) return []
  const query = trigger.query.toLowerCase()

  const builtIns = trigger.isStartOfInput
    ? commands.filter(item =>
      item.name.slice(1).startsWith(query) ||
      (item.name === '/compact' && 'comapct'.startsWith(query))
    )
    : []

  const matchedSkills = availableSkills.value
    .filter(skill => {
      if (!query) return true
      const nameLower = skill.name.toLowerCase()
      const descLower = (skill.description || '').toLowerCase()
      return nameLower.includes(query) || descLower.includes(query)
    })
    .sort((a, b) => {
      const aPrefix = a.name.toLowerCase().startsWith(query) ? 0 : 1
      const bPrefix = b.name.toLowerCase().startsWith(query) ? 0 : 1
      if (aPrefix !== bPrefix) return aPrefix - bPrefix
      return a.name.localeCompare(b.name)
    })
    .map(skill => ({
      kind: 'skill',
      name: '/' + skill.name,
      skillName: skill.name,
      icon: 'skill',
      label: '/' + skill.name,
      description: skill.description || ''
    }))

  return [...builtIns, ...matchedSkills]
})

watch(suggestions, items => {
  if (selected.value >= items.length) selected.value = 0
})

watch(selected, index => {
  void nextTick(() => {
    const active = listRef.value?.querySelectorAll('[role="option"]')?.[index]
    active?.scrollIntoView?.({ block: 'nearest' })
  })
})

// 创建不可拆分的 inline skill token 元素
function createSkillTokenNode(skillName) {
  const command = '/' + skillName
  const token = createEditorToken({
    kind: 'skill',
    label: command,
    command,
    description: availableSkills.value.find(item => item.name === skillName)?.description || '调用技能'
  })
  token.dataset.skill = skillName
  return token
}

// 模式属于会话，独立于草稿和技能列表。
function syncPlanToken() {
  const root = input.value
  if (!root) return
  const existing = root.querySelector('.plan-token')
  if (!planning.value) {
    if (existing) tokenHint.value?.hide()
    existing?.remove()
    return
  }
  if (existing) return
  const token = createEditorToken({
    kind: 'plan',
    label: '计划模式',
    command: '/plan',
    icon: 'plan-mode',
    description: '先探索项目并编写计划，批准后再执行。按退格键退出。'
  })
  token.addEventListener('mousedown', event => {
    if (event.button !== 0) return
    event.preventDefault()
    root.focus()
    placeCaretAfter(token)
  })
  root.prepend(token)
  if (document.activeElement === root && !draft.value) placeCaretAfter(token)
}

watch(planning, syncPlanToken, { flush: 'post' })

function isSkillToken(node) {
  return node?.nodeType === Node.ELEMENT_NODE && node.classList?.contains('skill-token')
}

function serializeEditor() {
  const root = input.value
  if (!root) return { text: '', skills: [] }
  const skills = []
  let text = ''

  const walk = (node, isRoot = false) => {
    const children = Array.from(node.childNodes)
    for (let i = 0; i < children.length; i++) {
      const child = children[i]
      if (child.classList?.contains('plan-token')) continue
      if (child.nodeType === Node.TEXT_NODE) {
        text += (child.textContent || '').replace(/\u200B/g, '')
      } else if (isSkillToken(child)) {
        const skillName = child.dataset.skill || ''
        if (skillName) {
          skills.push(skillName)
          text += '/' + skillName
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        const tag = child.tagName
        if (tag === 'BR') {
          // 忽略浏览器在空行尾插入的占位 <br>
          const isTrailingSentinel = isRoot && i === children.length - 1 && !text
          if (!isTrailingSentinel) text += '\n'
        } else if (tag === 'DIV' || tag === 'P') {
          if (text && !text.endsWith('\n')) text += '\n'
          walk(child, false)
        } else {
          walk(child, false)
        }
      }
    }
  }

  walk(root, true)
  return { text, skills }
}

function syncFromDom() {
  const { text, skills } = serializeEditor()
  lastSerialized = text
  currentSkills.value = skills
  if (draft.value !== text) draft.value = text
  if (text) panel.value = null
  updateSlashQuery()
}

function renderExternalDraft(value) {
  const root = input.value
  if (!root) return
  tokenHint.value?.hide()
  root.innerHTML = ''
  syncPlanToken()
  currentSkills.value = []
  lastSerialized = value || ''
  if (!value) {
    activeSlash.value = null
    return
  }

  // 当恢复草稿或外部赋值包含已知 /skill 时，还原为独立 token
  const known = new Set(availableSkills.value.map(item => item.name))
  if (known.size > 0) {
    const tokenPattern = /\/([a-zA-Z0-9:_-]+)/g
    let lastIndex = 0
    let match
    const restoredSkills = []
    while ((match = tokenPattern.exec(value)) !== null) {
      const name = match[1]
      const beforeChar = match.index > 0 ? value[match.index - 1] : ''
      const afterIndex = match.index + match[0].length
      const afterChar = afterIndex < value.length ? value[afterIndex] : ''
      const validBefore = match.index === 0 || /\s/.test(beforeChar) || restoredSkills.length > 0 && lastIndex === match.index
      const validAfter = afterIndex === value.length || /\s|\//.test(afterChar)
      if (known.has(name) && validBefore && validAfter) {
        if (match.index > lastIndex) {
          root.append(document.createTextNode(value.slice(lastIndex, match.index)))
        }
        root.append(createSkillTokenNode(name))
        restoredSkills.push(name)
        lastIndex = afterIndex
      }
    }
    if (lastIndex < value.length) {
      root.append(document.createTextNode(value.slice(lastIndex)))
    }
    currentSkills.value = restoredSkills
  } else {
    root.append(document.createTextNode(value))
  }
}

watch(draft, value => {
  dismissed.value = false
  selected.value = 0
  if (value) panel.value = null
  if (value !== lastSerialized) {
    renderExternalDraft(value)
  }
})

function hasContentBeforeNode(targetNode, targetOffset) {
  const root = input.value
  if (!root) return false
  if (root.querySelector('.skill-token')) return true
  const range = document.createRange()
  range.selectNodeContents(root)
  range.setEnd(targetNode, targetOffset)
  const prefix = range.cloneContents()
  prefix.querySelector('.plan-token')?.remove()
  return prefix.textContent.replace(/\u200B/g, '').length > 0
}

function updateSlashQuery() {
  const root = input.value
  if (!root || !focused.value) {
    activeSlash.value = null
    return
  }
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || !selection.isCollapsed) {
    activeSlash.value = null
    return
  }
  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer)) {
    activeSlash.value = null
    return
  }

  let textNode = null
  let offset = 0

  if (range.startContainer.nodeType === Node.TEXT_NODE) {
    textNode = range.startContainer
    offset = range.startOffset
  } else if (range.startContainer.nodeType === Node.ELEMENT_NODE && range.startOffset > 0) {
    const prev = range.startContainer.childNodes[range.startOffset - 1]
    if (prev?.nodeType === Node.TEXT_NODE) {
      textNode = prev
      offset = prev.textContent.length
    }
  }

  if (!textNode) {
    activeSlash.value = null
    return
  }

  const beforeCaret = (textNode.textContent || '').slice(0, offset)
  const match = beforeCaret.match(/(^|[\s\u200B])\/([a-zA-Z0-9:_-]*)$/)
  if (!match) {
    activeSlash.value = null
    return
  }

  const prefixLen = match[1].length
  const slashIndex = offset - match[0].length + prefixLen
  // 若文本节点紧跟在 .skill-token 后且 slashIndex === 0，也允许直接触发 /skill（支持 /docx/pdf 连续输入）
  const isStartOfInput = !hasContentBeforeNode(textNode, slashIndex)

  activeSlash.value = {
    node: textNode,
    startOffset: slashIndex,
    endOffset: offset,
    query: match[2],
    isStartOfInput
  }
}

function placeCaretAfter(node) {
  const selection = window.getSelection()
  if (!selection) return
  const range = document.createRange()
  range.setStartAfter(node)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
}

function placeCaretAtEnd() {
  const root = input.value
  if (!root) return
  const selection = window.getSelection()
  if (!selection) return
  const range = document.createRange()
  range.selectNodeContents(root)
  range.collapse(false)
  selection.removeAllRanges()
  selection.addRange(range)
}

function insertSkillToken(skillName) {
  const root = input.value
  const trigger = activeSlash.value
  if (!root || !trigger) return

  const { node, startOffset, endOffset } = trigger
  const text = node.textContent || ''
  const before = text.slice(0, startOffset)
  const after = text.slice(endOffset)

  const token = createSkillTokenNode(skillName)
  const parent = node.parentNode || root

  if (before) {
    parent.insertBefore(document.createTextNode(before), node)
  }
  parent.insertBefore(token, node)
  if (after) {
    parent.insertBefore(document.createTextNode(after), node)
  }
  parent.removeChild(node)

  activeSlash.value = null
  dismissed.value = false
  selected.value = 0
  root.focus()
  placeCaretAfter(token)
  syncFromDom()
}

function deleteToken(node, direction) {
  if (node?.classList?.contains('plan-token')) {
    if (direction === 'backward') emit('plan', 'default')
    return true
  }
  if (!isSkillToken(node)) return false
  node.remove()
  syncFromDom()
  return true
}

// 显式处理原子删除：Backspace/Delete 紧邻 skill token 时整体删除该 token
function tryDeleteAdjacentToken(direction) {
  const root = input.value
  const selection = window.getSelection()
  if (!root || !selection || selection.rangeCount === 0 || !selection.isCollapsed) return false

  const range = selection.getRangeAt(0)
  if (!root.contains(range.startContainer)) return false

  const container = range.startContainer
  const offset = range.startOffset

  if (direction === 'backward') {
    if (container.nodeType === Node.TEXT_NODE) {
      const beforeText = (container.textContent || '').slice(0, offset).replace(/\u200B/g, '')
      if (beforeText.length === 0) {
        let prev = container.previousSibling
        while (prev && prev.nodeType === Node.TEXT_NODE && !(prev.textContent || '').replace(/\u200B/g, '')) {
          const emptyNode = prev
          prev = prev.previousSibling
          emptyNode.remove()
        }
        return deleteToken(prev, direction)
      }
    } else if (container.nodeType === Node.ELEMENT_NODE && offset > 0) {
      let prev = container.childNodes[offset - 1]
      while (prev && prev.nodeType === Node.TEXT_NODE && !(prev.textContent || '').replace(/\u200B/g, '')) {
        const emptyNode = prev
        prev = prev.previousSibling
        emptyNode.remove()
      }
      return deleteToken(prev, direction)
    }
  } else if (direction === 'forward') {
    if (container.nodeType === Node.TEXT_NODE) {
      const afterText = (container.textContent || '').slice(offset).replace(/\u200B/g, '')
      if (afterText.length === 0) {
        let next = container.nextSibling
        while (next && next.nodeType === Node.TEXT_NODE && !(next.textContent || '').replace(/\u200B/g, '')) {
          const emptyNode = next
          next = next.nextSibling
          emptyNode.remove()
        }
        return deleteToken(next, direction)
      }
    } else if (container.nodeType === Node.ELEMENT_NODE) {
      let next = container.childNodes[offset]
      while (next && next.nodeType === Node.TEXT_NODE && !(next.textContent || '').replace(/\u200B/g, '')) {
        const emptyNode = next
        next = next.nextSibling
        emptyNode.remove()
      }
      return deleteToken(next, direction)
    }
  }

  return false
}

function onFocus() {
  focused.value = true
  updateSlashQuery()
}

function onBlur() {
  focused.value = false
}

function onInput() {
  tokenHint.value?.hide()
  // 全选替换、剪切等编辑操作只修改正文，保留会话模式。
  if (planning.value) syncPlanToken()
  if (panel.value?.name === '/plan') panel.value = null
  focused.value = true
  dismissed.value = false
  syncFromDom()
}

function onPaste(event) {
  emit('paste', event)
  if (event.defaultPrevented) return
  const plainText = event.clipboardData?.getData('text/plain')
  if (typeof plainText !== 'string') return
  event.preventDefault()

  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) return
  const range = selection.getRangeAt(0)
  range.deleteContents()
  const textNode = document.createTextNode(plainText)
  range.insertNode(textNode)
  range.setStartAfter(textNode)
  range.collapse(true)
  selection.removeAllRanges()
  selection.addRange(range)
  syncFromDom()
}

function dismiss() {
  panel.value = null
  dismissed.value = true
  activeSlash.value = null
  input.value?.focus()
}

function outside(event) {
  if (!input.value?.contains(event.target) && !popup.value?.contains(event.target)) {
    panel.value = null
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', outside)
  renderExternalDraft(draft.value)
})

onUnmounted(() => {
  clearTimeout(refreshTimer)
  skillsRequestSeq++
  document.removeEventListener('pointerdown', outside)
})

async function open(item) {
  if (item.kind === 'skill') {
    insertSkillToken(item.skillName)
    return
  }

  if (item.name === '/plan') {
    if (submitting.value) return
    const session = props.session
    const original = draft.value
    const opening = planArgument(original)?.toLowerCase() === 'open'
    commandNotice.value = ''
    if (!opening) {
      emit('plan', 'plan')
      draft.value = ''
      dismiss()
      return
    }
    submitting.value = true
    try {
      const opened = session?.id && await window.agent.openPlan({ sessionKey: session.sessionKey })
      if (draft.value !== original || props.session !== session) return
      if (opened) {
        draft.value = ''
        dismiss()
      } else {
        commandNotice.value = '当前会话尚未生成计划文件'
        panel.value = item
      }
    } catch (error) {
      commandNotice.value = error.message
      panel.value = item
    } finally {
      submitting.value = false
    }
    return
  }

  if (item.name === '/compact' || item.name === '/branch') {
    const session = props.session
    if (submitting.value) return
    const original = draft.value
    const branch = item.name === '/branch'
    const last = session?.messages?.findLast(message => message.role !== 'compact')
    commandNotice.value = activeStatuses.has(session?.status) ? '请等待当前任务完成'
      : branch && (last?.role !== 'assistant' || !last.sourceUuid || session.status !== 'idle') ? '暂无可创建分支的回复'
      : !session?.messages?.length ? '暂无可压缩的上下文' : ''
    if (commandNotice.value) {
      panel.value = item
      return
    }
    if (branch) {
      draft.value = ''
      panel.value = null
      emit('branch', last)
      return
    }
    const instructions = compactInstructions(original) || ''
    submitting.value = true
    try {
      await window.agent.send({
        sessionKey: session.sessionKey,
        submissionId: crypto.randomUUID(),
        text: instructions ? '/compact ' + instructions : '/compact'
      })
      if (session.draft === original) session.draft = ''
      panel.value = null
      input.value?.focus()
    } catch (error) {
      commandNotice.value = error.message
      panel.value = item
    } finally {
      submitting.value = false
    }
    return
  }

  draft.value = ''
  input.value?.focus()
  panel.value = item
  unavailable.value = false
  const session = props.session
  if (!session?.id || !['idle', 'error', 'interrupted'].includes(session.status)) return
  const ready = await window.agent.warmup({ sessionKey: session.sessionKey }).catch(() => false)
  if (panel.value?.name === item.name && ['idle', 'error', 'interrupted'].includes(session.status)) {
    unavailable.value = !ready
  }
}

function runCommand() {
  if (currentSkills.value.length > 0) return false
  const plan = planArgument(draft.value)
  if (plan !== null && (!plan || plan.toLowerCase() === 'open')) {
    void open(commands.find(item => item.name === '/plan'))
    return true
  }
  const name = compactInstructions(draft.value) !== null ? '/compact' : draft.value.trim().toLowerCase()
  const item = commands.find(item => item.name === name)
  if (item) void open(item)
  return !!item
}

function keydown(event) {
  if (event.isComposing || event.shiftKey || event.altKey || event.metaKey) return

  if (!event.ctrlKey && event.key === 'Backspace') {
    if (tryDeleteAdjacentToken('backward')) {
      event.preventDefault()
      return
    }
  } else if (!event.ctrlKey && event.key === 'Delete') {
    if (tryDeleteAdjacentToken('forward')) {
      event.preventDefault()
      return
    }
  }

  const items = suggestions.value
  if (event.key === 'Tab' && panel.value && !event.ctrlKey) {
    popup.value?.querySelector('button')?.focus()
  } else if (event.key === 'Escape' && (items.length || panel.value)) {
    event.stopPropagation()
    dismiss()
  } else if (event.ctrlKey && event.key === 'Enter') {
    emit('submit')
  } else if (items.length && !event.ctrlKey) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      selected.value = (selected.value + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
    } else if (event.key === 'Tab' || event.key === 'Enter') {
      void open(items[selected.value])
    } else {
      return
    }
  } else if (event.key === 'Enter' && planArgument(draft.value) !== null) {
    emit('submit')
  } else if (event.key === 'Enter' && currentSkills.value.length === 0 && compactInstructions(draft.value) !== null) {
    runCommand()
  } else {
    return
  }
  event.preventDefault()
}

defineExpose({
  focus: () => {
    input.value?.focus()
    placeCaretAtEnd()
  },
  runCommand,
  getSkills: () => [...currentSkills.value]
})
</script>

<style scoped>
.command-editor.is-empty::before {
  content: attr(data-placeholder);
  pointer-events: none;
}

.command-editor :deep(.editor-token) {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  margin-inline-end: 6px;
  color: #008675;
  font-size: 0.96em;
  font-weight: 500;
  line-height: 1.6;
  vertical-align: baseline;
  white-space: nowrap;
  cursor: text;
  user-select: none;
  transition: color var(--duration-fast) var(--ease);
}

.command-editor :deep(.editor-token:hover) {
  color: #006c60;
}

.command-editor :deep(.editor-token-label) {
  overflow: hidden;
  text-overflow: ellipsis;
}

.command-editor :deep(.editor-token .icon) {
  color: #00a78f;
}

.command-editor :deep(.skill-token) {
  color: #2671d8;
  user-select: all;
}

.command-editor :deep(.skill-token:hover) {
  color: #1658b6;
}

.command-popup {
  position: absolute;
  left: 0;
  width: 100%;
  bottom: calc(100% + 6px);
  z-index: 5;
  container-type: inline-size;
  padding: 4px;
  color: var(--soft);
  background: var(--surface);
  border: 1px solid rgba(0, 0, 0, 0.06);
  border-radius: 12px;
  box-shadow: 0 2px 6px rgb(0 0 0 / 5%), 0 10px 28px rgb(0 0 0 / 7%);
  font-size: 12px;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}

.command-list {
  display: flex;
  flex-direction: column;
  gap: 1px;
  max-height: min(32vh, 228px);
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding-block: 4px;
}

.command-list::-webkit-scrollbar {
  width: 4px;
}

.command-list::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.12);
  border-radius: 999px;
}

.command-list::-webkit-scrollbar-track {
  background: transparent;
}

header,
.command-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.command-group-label {
  padding: 4px 8px 2px;
  color: var(--soft);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.3;
  letter-spacing: 0.02em;
  opacity: 0.78;
  user-select: none;
}

.command-group-label.has-divider {
  margin-top: 4px;
  padding-top: 7px;
  border-top: 1px solid rgba(0, 0, 0, 0.06);
}

[role="option"] {
  position: relative;
  display: grid;
  grid-template-columns: 14px auto minmax(0, 1fr) 12px;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-height: 28px;
  background: transparent;
  padding: 5px 8px;
  border-radius: 7px;
  text-align: left;
  transition: background-color 0.1s ease;
}

[aria-selected="true"] {
  background: var(--surface-subtle);
}

[role="option"] > .icon {
  font-size: 14px;
  color: var(--soft);
  transition: color 0.1s ease;
}

[role="option"][aria-selected="true"] > .icon {
  color: var(--muted);
}

header > .icon {
  font-size: 15px;
  color: var(--muted);
}

[role="option"] > .enter-hint {
  color: var(--soft);
  font-size: 12px;
  opacity: 0.55;
}

.preview {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--soft);
  font-size: 11.5px;
  opacity: 0.85;
  text-align: right;
}

.preview.is-left {
  text-align: left;
}

section {
  max-height: min(38vh, 340px);
  overflow: auto;
  overscroll-behavior: contain;
  scroll-padding-top: 36px;
}

strong {
  color: var(--text);
  font-weight: 500;
  font-size: 12.5px;
  letter-spacing: -0.005em;
}

header {
  position: sticky;
  top: 0;
  z-index: 1;
  gap: 8px;
  padding: 3px 3px 3px 10px;
  background: var(--surface);
}

header button {
  margin-left: auto;
  width: 24px;
  height: 24px;
  font-size: 13px;
}

.context-detail,
.notice {
  padding: 5px 12px 10px;
}

.model-name,
.description {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-name {
  font-weight: 400;
  color: var(--muted);
}

.percent {
  font-size: 16px;
  letter-spacing: -0.025em;
}

.command-row {
  justify-content: space-between;
  flex-wrap: wrap;
  row-gap: 2px;
}

.command-row:first-child {
  flex-wrap: nowrap;
}

progress {
  display: block;
  width: 100%;
  height: 4px;
  margin: 7px 0;
  border: 0;
  appearance: none;
}

progress::-webkit-progress-bar {
  background: #ededed;
  border-radius: 4px;
}

progress::-webkit-progress-value {
  background: var(--muted);
  border-radius: 4px;
}

@container (max-width: 280px) {
  .preview,
  header span {
    display: none;
  }

  [role="option"] {
    grid-template-columns: 14px minmax(0, 1fr) 12px;
  }
}
</style>
