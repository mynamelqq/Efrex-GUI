<template>
  <Teleport to="body">
    <Transition name="project-popover">
      <div
        v-if="item && anchorRect"
        ref="cardRef"
        class="project-hover-card"
        role="tooltip"
        :style="cardStyle"
      >
        <div class="project-hover-head">
          <div class="project-hover-title-group">
            <span class="project-hover-title">{{ item.title }}</span>
            <Icon name="laptop" class="project-hover-device" />
          </div>
          <span v-if="relativeTime" class="project-hover-time">{{ relativeTime }}</span>
        </div>
        <div class="project-hover-meta">
          <Icon name="folder" class="project-hover-folder" />
          <span class="project-hover-path">{{ item.subtitle }}</span>
          <span v-if="item.meta" class="project-hover-count">{{ item.meta }}</span>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  item: { type: Object, default: null },
  anchorRect: { type: Object, default: null }
})

const cardRef = ref(null)
const position = ref({ top: 0, left: 0 })

const formatRelativeTime = value => {
  const timestamp = Date.parse(value || '')
  if (!Number.isFinite(timestamp)) return ''
  const diffSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000))
  if (diffSeconds < 60) return '刚刚'
  const diffMinutes = Math.floor(diffSeconds / 60)
  if (diffMinutes < 60) return `${diffMinutes} 分钟前`
  const diffHours = Math.floor(diffMinutes / 60)
  if (diffHours < 24) return `${diffHours} 小时前`
  const diffDays = Math.floor(diffHours / 24)
  if (diffDays < 30) return `${diffDays} 天前`
  const diffMonths = Math.floor(diffDays / 30)
  if (diffMonths < 12) return `${diffMonths} 个月前`
  return `${Math.floor(diffMonths / 12)} 年前`
}

const relativeTime = computed(() => formatRelativeTime(props.item?.date))

const updatePosition = async () => {
  if (!props.item || !props.anchorRect) return
  const margin = 10
  let left = props.anchorRect.right + 10
  let top = props.anchorRect.top - 4
  position.value = { top, left }
  await nextTick()
  const el = cardRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  if (left + rect.width + margin > window.innerWidth) {
    left = Math.max(margin, window.innerWidth - rect.width - margin)
  }
  if (top + rect.height + margin > window.innerHeight) {
    top = Math.max(margin, window.innerHeight - rect.height - margin)
  }
  if (top < margin) top = margin
  position.value = { top, left }
}

watch(() => [props.item?.key, props.anchorRect?.top, props.anchorRect?.right], () => {
  void updatePosition()
}, { immediate: true })

const cardStyle = computed(() => ({
  top: `${position.value.top}px`,
  left: `${position.value.left}px`
}))
</script>
