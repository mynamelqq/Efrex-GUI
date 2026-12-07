<template>
  <div v-if="items.length" class="attachment-strip">
    <div v-if="imageItems.length" class="attachment-image-row">
      <div
        v-for="item in imageItems"
        :key="item.id"
        class="attachment-thumb"
      >
        <button
          type="button"
          class="attachment-thumb-preview"
          :title="item.needsReauthorize || item.missing ? '重新选择图片' : item.name || '查看图片'"
          :aria-label="item.needsReauthorize || item.missing ? '重新选择图片' : `查看图片 ${item.name || ''}`"
          @click="item.needsReauthorize || item.missing ? $emit('reselect', item) : $emit('preview', { images: previewImages, index: previewImages.indexOf(item) })"
        >
          <template v-if="item.needsReauthorize || item.missing">
            <Icon name="image" />
            <span class="attachment-invalid">重新选择</span>
          </template>
          <img v-else :src="item.dataUrl" :alt="item.name || '附件图片'" />
        </button>
        <button
          type="button"
          class="attachment-thumb-remove"
          aria-label="移除图片"
          @click.stop="$emit('remove', item.id)"
        >
          <Icon name="close" />
        </button>
      </div>
    </div>

    <div v-if="fileItems.length" class="attachment-list">
      <div v-for="item in fileItems" :key="item.id" class="attachment-chip">
        <Icon name="file" />
        <span :title="item.path">{{ item.name }}</span>
        <button v-if="item.needsReauthorize || item.missing" type="button" class="attachment-reselect" @click="$emit('reselect', item)">重选</button>
        <button
          type="button"
          aria-label="移除附件"
          @click="$emit('remove', item.id)"
        >
          <Icon name="close" />
        </button>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import Icon from './Icon.vue'

const props = defineProps({
  items: { type: Array, default: () => [] }
})

defineEmits(['remove', 'preview', 'reselect'])

const imageItems = computed(() => props.items.filter(item => item.kind === 'image'))
const previewImages = computed(() => imageItems.value.filter(item => item.dataUrl && !item.needsReauthorize && !item.missing))
const fileItems = computed(() => props.items.filter(item => item.kind !== 'image'))
</script>
