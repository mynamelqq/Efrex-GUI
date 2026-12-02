<template>
  <article class="card list-card">
    <div class="section-head">
      <div><span class="card-kicker">智能体</span><h2>运行状态</h2></div>
      <button class="text-button">查看全部</button>
    </div>
    <div class="agent-list">
      <div v-for="agent in agents" :key="agent.name" class="agent-row">
        <div class="agent-avatar" :class="agent.tone">{{ agent.name.charAt(0) }}</div>
        <div class="agent-copy">
          <div class="agent-name">{{ agent.name }}</div>
          <div class="agent-desc">{{ agent.desc }}</div>
        </div>
        <div class="agent-state" :class="agent.tone">
          <span class="dot"></span>{{ agent.status }}
        </div>
      </div>
    </div>
  </article>
</template>

<script setup>
import { ref } from 'vue'

const agents = ref([
  { name: 'Code Architect', desc: '代码架构设计与评审', status: '运行中', tone: 'green' },
  { name: 'Refactor Agent', desc: '代码重构与优化', status: '运行中', tone: 'green' },
  { name: 'Test Engineer', desc: '测试用例生成与执行', status: '空闲', tone: 'amber' }
])
</script>
