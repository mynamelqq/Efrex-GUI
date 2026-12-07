<template>
  <Transition name="lightbox-fade">
    <div
      v-if="currentImage"
      class="image-lightbox-backdrop"
      role="dialog"
      aria-modal="true"
      :aria-label="currentImage.name || '图片预览'"
      @click.self="$emit('close')"
    >
      <div class="image-lightbox-bar">
        <span class="image-lightbox-title" :title="currentImage.name">{{ currentImage.name || '图片' }}</span>
        <div class="image-lightbox-controls">
          <span v-if="images.length > 1" class="image-lightbox-counter">
            {{ activeIndex + 1 }} / {{ images.length }}
          </span>
          <button
            type="button"
            class="image-lightbox-close"
            aria-label="关闭预览"
            @click="$emit('close')"
          >
            <Icon name="close" />
          </button>
        </div>
      </div>

      <button
        v-if="images.length > 1"
        type="button"
        class="image-lightbox-nav is-prev"
        aria-label="上一张"
        :disabled="activeIndex <= 0"
        @click.stop="step(-1)"
      >
        <Icon name="chevron-left" />
      </button>

      <div class="image-lightbox-stage" @click.self="$emit('close')">
        <img
          :src="currentImage.dataUrl"
          :alt="currentImage.name || '图片预览'"
          class="image-lightbox-img"
        />
      </div>

      <button
        v-if="images.length > 1"
        type="button"
        class="image-lightbox-nav is-next"
        aria-label="下一张"
        :disabled="activeIndex >= images.length - 1"
        @click.stop="step(1)"
      >
        <Icon name="chevron-right" />
      </button>
    </div>
  </Transition>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  images: { type: Array, default: () => [] },
  index: { type: Number, default: 0 }
})

const emit = defineEmits(['close', 'update:index'])

const activeIndex = computed(() => {
  if (!props.images.length) return 0
  return Math.min(Math.max(0, props.index), props.images.length - 1)
})

const currentImage = computed(() => props.images[activeIndex.value] || null)

const step = delta => {
  const next = activeIndex.value + delta
  if (next < 0 || next >= props.images.length) return
  emit('update:index', next)
}

const handleKeydown = event => {
  if (!currentImage.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    emit('close')
  } else if (event.key === 'ArrowLeft') {
    event.preventDefault()
    step(-1)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    step(1)
  }
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
})
</script>
