<template>
  <span class="compact-status" :class="{ inline }" :data-status="status" role="status">
    <span v-if="!inline" class="track" aria-hidden="true"></span>
    <span class="compact-label">
      <svg v-if="status === 'running'" class="stack" viewBox="0 0 24 24" aria-hidden="true">
        <path class="top" d="M5 5h14" />
        <path class="middle" d="M3 12h18" />
        <path class="bottom" d="M5 19h14" />
      </svg>
      <Icon v-else :name="icons[status]" />
      {{ labels[status] }}
    </span>
    <span v-if="!inline" class="track reverse" aria-hidden="true"></span>
  </span>
</template>

<script setup>
import Icon from './Icon.vue'

defineProps({
  status: { type: String, required: true },
  inline: Boolean
})

const labels = {
  running: '正在压缩上下文',
  done: '上下文已压缩',
  cancelled: '已取消压缩',
  error: '上下文压缩失败',
  failed: '上下文压缩未完成'
}
const icons = { done: 'check', cancelled: 'close', error: 'info', failed: 'info' }
</script>

<style scoped>
.compact-status {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  min-height: 32px;
  margin: 4px 0;
  color: var(--text-secondary);
  font-size: 12.5px;
  line-height: 1.5;
}

.compact-status.inline {
  display: inline-flex;
  margin: 0;
  vertical-align: middle;
}

/* 居中状态胶囊：柔和浅灰底色提升辨识度，保持极简低对比质感 */
.compact-label {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 4px 12px;
  border-radius: 999px;
  background: #f2f3f5;
  color: var(--text-secondary);
  font-weight: 500;
  white-space: nowrap;
}

.compact-status.inline .compact-label {
  padding: 2px 9px;
  font-size: 12px;
}

[data-status="running"] .compact-label {
  background: #eceef1;
  color: var(--text);
  font-size: 13px;
}

[data-status="done"] .compact-label {
  background: #eef6f2;
  color: #366553;
}

[data-status="cancelled"] .compact-label {
  background: #f2f3f5;
  color: var(--muted);
}

[data-status="error"] .compact-label,
[data-status="failed"] .compact-label {
  background: #f9f3eb;
  color: #8c5a24;
}

.compact-label .icon {
  font-size: 15px;
}

[data-status="done"] .icon {
  color: #3f7a64;
}

[data-status="error"] .icon,
[data-status="failed"] .icon {
  color: #ad753a;
}

.stack {
  width: 19px;
  height: 19px;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-width: 1.9;
}

.stack path {
  transform-origin: center;
}

.top,
.bottom {
  opacity: 0.56;
}

.top {
  --shift: 4px;
}

.bottom {
  --shift: -4px;
}

.track {
  position: relative;
  flex: 1;
  height: 1px;
  background: var(--line-strong);
}

.reverse {
  transform: scaleX(-1);
}

@media (prefers-reduced-motion: no-preference) and (forced-colors: none) {
  .top,
  .bottom {
    animation: compact-fold 2.2s ease-in-out infinite;
  }

  .middle {
    animation: compact-core 2.2s ease-in-out infinite;
  }

  [data-status="running"] .track::after {
    content: '';
    position: absolute;
    right: 0;
    top: -0.5px;
    width: min(20%, 24px);
    height: 2px;
    border-radius: 2px;
    background: var(--muted);
    animation: compact-inward 2.2s ease-in-out infinite;
  }
}
@media (prefers-reduced-motion: reduce) and (forced-colors: none) {
  .top,
  .bottom {
    animation: compact-breathe 2.4s ease-in-out infinite alternate;
  }
}
@keyframes compact-breathe {
  from {
    opacity: 0.35;
  }
  to {
    opacity: 0.95;
  }
}
@keyframes compact-fold {
  0%,
  12%,
  100% {
    transform: none;
    opacity: 0.56;
  }
  54%,
  66% {
    transform: translateY(var(--shift)) scaleX(0.72);
    opacity: 1;
  }
}
@keyframes compact-core {
  0%,
  22%,
  100% {
    transform: none;
  }
  56%,
  66% {
    transform: scaleX(0.76);
  }
}
@keyframes compact-inward {
  0% {
    transform: translateX(-380%);
    opacity: 0;
  }
  28% {
    opacity: 0.55;
  }
  55%,
  100% {
    transform: translateX(0) scaleX(0.35);
    opacity: 0;
  }
}
</style>
