<template>
  <span class="agent-activity" :class="{ compact, active }" aria-hidden="true">
    <span class="activity-wave">
      <span v-for="n in 5" :key="n" class="activity-bar" :style="{ '--index': n - 1 }"></span>
    </span>
  </span>
</template>

<script setup>
defineProps({
  compact: Boolean,
  active: Boolean
})
</script>

<style scoped>
.agent-activity {
  display: grid;
  place-items: center;
  flex: none;
  width: 20px;
  height: 18px;
  animation: activity-enter 180ms ease-out;
}

.agent-activity.compact {
  width: 16px;
  height: 16px;
}

/* 外层只调节振幅，内层波纹始终保持同一节拍。 */
.activity-wave {
  display: flex;
  align-items: center;
  justify-content: space-around;
  width: 100%;
  height: 14px;
  transform: scaleY(0.72);
  transition: transform 240ms ease-in-out;
}

.compact .activity-wave {
  height: 12px;
}

.active .activity-wave {
  transform: scaleY(1);
}

.activity-bar {
  width: 2px;
  height: 100%;
  border-radius: 999px;
  background: currentColor;
  animation: activity-rise 1.4s ease-in-out infinite;
  animation-delay: calc(-840ms + var(--index) * 120ms);
}

@keyframes activity-enter {
  from {
    opacity: 0;
  }
}

@keyframes activity-rise {
  0%,
  100% {
    transform: scaleY(0.32);
    opacity: 0.58;
  }

  50% {
    transform: scaleY(1);
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .agent-activity,
  .activity-bar {
    animation: none;
  }

  .activity-wave {
    transition: none;
  }

  .activity-bar {
    transform: scaleY(0.35);
  }

  .activity-bar:nth-child(even) {
    transform: scaleY(0.65);
  }

  .activity-bar:nth-child(3) {
    transform: scaleY(1);
  }
}
</style>
