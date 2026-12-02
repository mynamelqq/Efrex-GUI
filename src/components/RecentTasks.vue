<template>
  <article class="card list-card">
    <div class="section-head">
      <div><span class="card-kicker">动态</span><h2>最近任务</h2></div>
      <button class="text-button">查看全部</button>
    </div>
    <div class="task-list">
      <div v-for="task in tasks" :key="task.title" class="task-row">
        <div class="task-icon" :class="task.state">
          <Icon :name="task.state === 'running' ? 'spark' : 'folder'" />
        </div>
        <div class="task-copy">
          <div class="task-title">{{ task.title }}</div>
          <div class="task-subtitle">{{ task.subtitle }}</div>
        </div>
        <div class="task-meta">
          <span>{{ task.time }}</span>
          <span class="status-mark" :class="task.state"></span>
        </div>
      </div>
    </div>
  </article>
</template>

<script setup>
import { ref } from 'vue'
import Icon from './Icon.vue'

const tasks = ref([
  { title: '优化登录接口性能', subtitle: 'Performance optimization', time: '2 分钟前', state: 'done' },
  { title: '修复用户权限校验问题', subtitle: 'Bug fix', time: '15 分钟前', state: 'done' },
  { title: '生成订单模块测试用例', subtitle: 'Test case generation', time: '1 小时前', state: 'running' }
])
</script>
