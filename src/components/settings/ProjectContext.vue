<template>
  <section class="ctx-panel">
    <div class="ctx-section-bar">
      <div>
        <h2>上下文占用</h2>
        <p class="ctx-lead">每次会话启动时自动注入模型的静态上下文估算，不含对话历史与工具输出。</p>
      </div>
      <button
        v-if="!needsTrust"
        class="ctx-icon-btn"
        :class="{ spinning: refreshing }"
        :disabled="refreshing"
        title="刷新上下文统计"
        aria-label="刷新上下文统计"
        @click="refresh"
      >
        <Icon name="refresh" />
      </button>
    </div>

    <div v-if="needsTrust" class="ctx-state">
      <button class="secondary-button" @click="authorize">信任项目后查看</button>
    </div>
    <div v-else-if="failed" class="ctx-state">
      <button class="secondary-button" @click="load(true)">加载失败，点击重试</button>
    </div>
    <div v-else-if="!usage" class="ctx-card ctx-loading" role="status">正在读取项目…</div>

    <template v-else>
      <div class="ctx-card">
        <div class="ctx-total-row">
          <span class="ctx-total-label">预估用量</span>
          <span class="ctx-total-figure">
            <strong>{{ format(total) }}</strong>
            <span class="ctx-total-limit">/ {{ format(displayLimit) }} tokens</span>
            <span class="ctx-total-pct">({{ percent(total) }})</span>
          </span>
        </div>

        <div class="ctx-meter" role="img" :aria-label="`已占用 ${format(total)} tokens`">
          <span
            v-for="part in activeParts"
            :key="part.key"
            class="ctx-meter-seg"
            :class="`ctx-tone-${part.key}`"
            :style="{ width: segmentWidth(part.tokens) }"
            :title="`${part.label}: ${format(part.tokens)} tokens`"
          ></span>
        </div>

        <div class="ctx-breakdown-list">
          <div v-for="part in parts" :key="part.key" class="ctx-breakdown-group">
            <div class="ctx-breakdown-row">
              <span class="ctx-dot" :class="`ctx-tone-${part.key}`"></span>
              <span class="ctx-breakdown-label">{{ part.label }}</span>
              <span class="ctx-breakdown-meta">
                {{ format(part.tokens) }} tokens · {{ percent(part.tokens) }}
              </span>
              <button
                v-if="part.items.length"
                class="ctx-breakdown-toggle"
                :aria-expanded="openBreakdown === part.key"
                @click="toggleBreakdown(part.key)"
              >
                {{ openBreakdown === part.key ? '收起' : `查看 ${part.items.length} 项` }}
              </button>
            </div>

            <div v-if="openBreakdown === part.key" class="ctx-breakdown-detail">
              <div v-for="item in part.items.slice(0, 8)" :key="item.key" class="ctx-subrow">
                <span class="ctx-subrow-name" :title="item.title">{{ item.name }}</span>
                <span class="ctx-subrow-tokens">{{ format(item.tokens) }} tokens</span>
              </div>
              <div v-if="part.items.length > 8" class="ctx-subrow-more">
                其余 {{ part.items.length - 8 }} 项见下方列表
              </div>
            </div>
          </div>
        </div>
      </div>

      <div class="ctx-group">
        <button
          class="ctx-group-toggle"
          :aria-expanded="filesOpen"
          @click="filesOpen = !filesOpen"
        >
          <span class="ctx-group-title">指令文件</span>
          <span class="ctx-count">{{ files.length }}</span>
          <Icon name="chevron-down" :class="{ collapsed: !filesOpen }" />
        </button>
        <p class="ctx-group-note">按目录层级读取全局 Efrex.md 及项目中的 AGENTS.md / AGENTS.local.md，每次对话完整注入。</p>

        <template v-if="filesOpen">
          <p v-if="!files.length" class="ctx-empty-note">当前未检测到指令文件，可在项目根目录创建 AGENTS.md 定义规范与偏好。</p>
          <div v-else class="ctx-list">
            <article v-for="file in visibleFiles" :key="file.path" class="ctx-row">
              <div class="ctx-row-head">
                <div class="ctx-row-main">
                  <span class="ctx-row-title">{{ file.name || fileName(file.path) }}</span>
                  <span v-if="file.scope" class="ctx-badge" :class="`ctx-badge-${file.scope}`">
                    {{ scopeLabel(file.scope) }}
                  </span>
                </div>
                <div class="ctx-row-aside">
                  <span class="ctx-row-tokens">{{ format(file.tokens) }} tokens</span>
                  <button
                    class="ctx-copy-btn"
                    :class="{ copied: copiedKey === file.path }"
                    :title="copiedKey === file.path ? '已复制路径' : '复制路径'"
                    aria-label="复制文件路径"
                    @click="copyPath(file.path)"
                  >
                    <Icon :name="copiedKey === file.path ? 'check' : 'copy'" />
                  </button>
                </div>
              </div>
              <p class="ctx-row-path" :title="file.path">{{ file.path }}</p>
              <p v-if="file.preview" class="ctx-row-desc">{{ file.preview }}</p>
            </article>

            <button
              v-if="fileLimit < files.length"
              class="ctx-list-more"
              @click="fileLimit += 6"
            >
              展开其余 {{ files.length - fileLimit }} 项
              <Icon name="chevron-down" />
            </button>
          </div>
        </template>
      </div>

      <div class="ctx-group">
        <button
          class="ctx-group-toggle"
          :aria-expanded="skillsOpen"
          @click="skillsOpen = !skillsOpen"
        >
          <span class="ctx-group-title">Skills</span>
          <span class="ctx-count">{{ skillItems.length }}</span>
          <Icon name="chevron-down" :class="{ collapsed: !skillsOpen }" />
        </button>
        <p class="ctx-group-note">启动时仅注入技能名称与摘要供模型识别，完整正文在输入 /skill 或模型调用时按需加载。</p>

        <template v-if="skillsOpen">
          <p v-if="!skillItems.length" class="ctx-empty-note">未加载技能，可在 ~/.efrex/skills 或项目 .efrex/skills 目录添加 SKILL.md。</p>
          <div v-else class="ctx-list">
            <article
              v-for="skill in visibleSkills"
              :key="`${skill.source}:${skill.name}`"
              class="ctx-row"
            >
              <div class="ctx-row-head">
                <div class="ctx-row-main">
                  <span class="ctx-row-title">{{ skill.name }}</span>
                  <span class="ctx-badge" :class="`ctx-badge-${skill.source}`">
                    {{ skillSourceLabel(skill.source) }}
                  </span>
                  <span v-if="skill.loadedFrom === 'commands_DEPRECATED'" class="ctx-badge ctx-badge-command">
                    命令
                  </span>
                </div>
                <div class="ctx-row-aside">
                  <span class="ctx-row-tokens">{{ format(skill.tokens) }} tokens</span>
                  <button
                    v-if="skill.path"
                    class="ctx-copy-btn"
                    :class="{ copied: copiedKey === skill.path }"
                    :title="copiedKey === skill.path ? '已复制路径' : skill.path"
                    aria-label="复制技能路径"
                    @click="copyPath(skill.path)"
                  >
                    <Icon :name="copiedKey === skill.path ? 'check' : 'copy'" />
                  </button>
                  <span v-else class="ctx-copy-spacer" aria-hidden="true"></span>
                </div>
              </div>
              <p v-if="skill.description" class="ctx-row-desc">{{ skill.description }}</p>
            </article>

            <button
              v-if="skillLimit < skillItems.length"
              class="ctx-list-more"
              @click="skillLimit += 10"
            >
              展开其余 {{ skillItems.length - skillLimit }} 项
              <Icon name="chevron-down" />
            </button>
          </div>
        </template>
      </div>
    </template>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Icon from '../Icon.vue'

const props = defineProps({ workspace: String, contexts: Object, ensureTrusted: Function })
const needsTrust = ref(false)
const failed = ref(false)
const refreshing = ref(false)
const usage = ref(props.contexts.peek(props.workspace))
const openBreakdown = ref('')
const filesOpen = ref(true)
const skillsOpen = ref(true)
const fileLimit = ref(5)
const skillLimit = ref(8)
const copiedKey = ref('')
let copyTimer = null

const displayLimit = 50_000
const format = value => Number(value || 0).toLocaleString()
const fileName = filePath => filePath.split(/[\\/]/).pop()

const files = computed(() => usage.value?.files || [])
const skillItems = computed(() => usage.value?.skillItems || [])
const visibleFiles = computed(() => files.value.slice(0, fileLimit.value))
const visibleSkills = computed(() => skillItems.value.slice(0, skillLimit.value))

const skillTokens = computed(() => usage.value?.skills || 0)
const total = computed(() => (usage.value?.instructions || 0) + skillTokens.value + (usage.value?.prompt || 0))

const parts = computed(() => [
  {
    key: 'instruction',
    label: '指令文件',
    tokens: usage.value?.instructions || 0,
    items: files.value
      .map(file => ({
        key: file.path,
        name: file.name || fileName(file.path),
        title: file.path,
        tokens: file.tokens
      }))
      .sort((a, b) => b.tokens - a.tokens)
  },
  {
    key: 'skill',
    label: 'Skills',
    tokens: skillTokens.value,
    items: skillItems.value
      .map(skill => ({
        key: `${skill.source}:${skill.name}`,
        name: skill.name,
        title: skill.path || skill.description,
        tokens: skill.tokens
      }))
      .sort((a, b) => b.tokens - a.tokens)
  },
  {
    key: 'prompt',
    label: '基础提示词',
    tokens: usage.value?.prompt || 0,
    items: []
  }
])

const activeParts = computed(() => parts.value.filter(part => part.tokens > 0))

const percent = value => {
  const ratio = 100 * (value || 0) / displayLimit
  return (ratio > 0 && ratio < 0.1 ? ratio.toFixed(2) : ratio.toFixed(1)) + '%'
}

const segmentWidth = value => {
  if (!value) return '0'
  return `max(4px, ${100 * value / Math.max(displayLimit, total.value)}%)`
}

const scopeLabel = scope => ({
  user: '全局',
  project: '项目',
  local: '本地'
}[scope] || '')

const skillSourceLabel = source => ({
  userSettings: '全局',
  projectSettings: '项目',
  bundled: '内置'
}[source] || source)

function toggleBreakdown(key) {
  openBreakdown.value = openBreakdown.value === key ? '' : key
}

async function copyPath(value) {
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    copiedKey.value = value
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      if (copiedKey.value === value) copiedKey.value = ''
    }, 1400)
  } catch {}
}

async function authorize() {
  if (await props.ensureTrusted(props.workspace)) await load(true)
}

async function load(force = false) {
  failed.value = false
  needsTrust.value = false
  try {
    usage.value = await props.contexts.read(props.workspace, force)
    needsTrust.value = !usage.value
  } catch {
    failed.value = !usage.value
  }
}

async function refresh() {
  if (refreshing.value) return
  refreshing.value = true
  try {
    await load(true)
  } finally {
    refreshing.value = false
  }
}

onMounted(() => load(false))
onBeforeUnmount(() => clearTimeout(copyTimer))
</script>
