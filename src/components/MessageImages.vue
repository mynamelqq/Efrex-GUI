<template>
  <div class="message-images">
    <button
      v-for="(image, index) in images"
      :key="index"
      type="button"
      class="message-image"
      :title="image.name || '查看图片'"
      :aria-label="`查看图片 ${image.name || ''}`"
      @click="$emit('preview-images', { images, index })"
    >
      <img :src="image.dataUrl" :alt="image.name || '图片'" loading="lazy" />
    </button>
  </div>
</template>

<script setup>
defineProps({ images: { type: Array, required: true } })
defineEmits(['preview-images'])
</script>
