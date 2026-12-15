<template>
  <span v-if="additions || removals" class="change-stats">
    <span v-if="additions" class="added">+{{ additions }}</span>
    <span v-if="removals" class="removed">−{{ removals }}</span>
    <span class="ratio" aria-hidden="true">
      <span v-if="additions" class="added" :style="{ flexGrow: additions }"></span>
      <span v-if="removals" class="removed" :style="{ flexGrow: removals }"></span>
    </span>
  </span>
</template>

<script setup>
defineProps({
  additions: Number,
  removals: Number
})
</script>

<style scoped>
.change-stats {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  font-family: var(--font-mono);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.added {
  color: #168052;
}

.removed {
  color: #c44a50;
}

.ratio {
  display: flex;
  gap: 2px;
  width: 38px;
  height: 5px;
  margin-left: 3px;
}

.ratio span {
  min-width: 3px;
  border-radius: 2px;
  background: currentColor;
  opacity: 0.68;
}

@container (max-width: 440px) {
  .ratio {
    display: none;
  }
}
</style>
