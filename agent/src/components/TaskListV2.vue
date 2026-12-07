<template>
  <div class="task-checklist" role="list" aria-label="任务进度">
    <div
      v-for="item in items"
      :key="item.id"
      class="task-checklist-item"
      :class="`is-${item.state}`"
      role="listitem"
    >
      <span class="task-checklist-icon" aria-hidden="true">
        <svg v-if="item.state === 'in_progress'" class="task-dots" viewBox="0 0 16 16">
          <circle class="task-dot is-1" cx="5.4" cy="5.4" r="1.45" />
          <circle class="task-dot is-2" cx="10.6" cy="5.4" r="1.45" />
          <circle class="task-dot is-3" cx="10.6" cy="10.6" r="1.45" />
          <circle class="task-dot is-4" cx="5.4" cy="10.6" r="1.45" />
        </svg>
        <svg v-else-if="item.state === 'completed'" class="task-svg" viewBox="0 0 16 16">
          <circle cx="8" cy="8" r="5.8" />
          <path d="M5.4 8.2 7.2 10 10.7 6.2" />
        </svg>
        <svg v-else-if="item.state === 'blocked'" class="task-svg" viewBox="0 0 16 16">
          <circle cx="8" cy="8" r="5.8" />
          <path d="M4.2 11.8 11.8 4.2" />
        </svg>
        <svg v-else class="task-svg" viewBox="0 0 16 16">
          <circle cx="8" cy="8" r="5.8" />
        </svg>
      </span>
      <span class="task-checklist-subject">{{ item.subject }}</span>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  tasks: { type: Array, required: true }
})

const displaySubject = subject => String(subject || '').replace(/^\s*\[[A-Za-z]+\d+\]\s*/, '')

const items = computed(() => {
  const unresolved = new Set(
    props.tasks.filter(task => task.status !== 'completed').map(task => task.id)
  )
  return props.tasks.map(task => {
    const blocked = task.status === 'pending' && Array.isArray(task.blockedBy) && task.blockedBy.some(id => unresolved.has(id))
    const state = task.status === 'completed'
      ? 'completed'
      : task.status === 'in_progress'
        ? 'in_progress'
        : blocked
          ? 'blocked'
          : 'pending'
    return {
      id: task.id,
      subject: displaySubject(task.subject),
      state
    }
  })
})
</script>
