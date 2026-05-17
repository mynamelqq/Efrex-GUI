<template>
  <section class="hero card">
    <div class="hero-glow"></div>
    <div class="hero-copy">
      <div class="hero-kicker">智能体开发工作台</div>
      <h1>Efrex Code</h1>
      <p>面向 Electron + Vue3 的 AI Agent 桌面控制台，聚合项目、任务、智能体和执行流。</p>
    </div>

    <div class="composer">
      <textarea rows="2" placeholder="Ask Efrex Code anything... 例如：帮我优化登录接口的性能"></textarea>
      <div class="composer-toolbar">
        <div class="composer-left">
          <button class="square-button"><Icon name="plus" /></button>
          <button class="mode-button">智能模式</button>
        </div>
        <div class="composer-right">
          <button class="ghost-icon small"><Icon name="mic" /></button>
          <button class="send-button"><Icon name="send" /></button>
        </div>
      </div>
    </div>

    <div class="quick-actions">
      <button v-for="action in quickActions" :key="action.label" class="quick-action">
        <span class="quick-action-icon"><Icon :name="action.icon" /></span>
        <span>{{ action.label }}</span>
      </button>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue'
import Icon from './Icon.vue'

const quickActions = ref([
  { icon: 'code', label: '生成代码' },
  { icon: 'bulb', label: '解释代码' },
  { icon: 'terminal', label: '运行命令' },
  { icon: 'bolt', label: '自动化任务' }
])
</script>
