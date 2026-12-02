<template>
  <section class="terminal card">
    <div class="terminal-head">
      <div class="terminal-title"><span class="terminal-status"></span>活动记录</div>
      <div class="terminal-running">正在运行 <span>optimize-api-performance</span></div>
    </div>
    <div class="terminal-body">
      <div v-for="(line, index) in terminalLines" :key="index" class="terminal-line">
        <span class="terminal-time">{{ line.time }}</span>
        <span class="terminal-level" :class="line.accent">{{ line.level }}</span>
        <span class="terminal-text" :class="line.accent">{{ line.text }}</span>
      </div>
      <div class="terminal-caret"></div>
    </div>
  </section>
</template>

<script setup>
import { ref } from 'vue'

const terminalLines = ref([
  { time: '10:42:11', level: '$', text: 'efrex run optimize-api-performance --target=login-endpoint', accent: 'command' },
  { time: '10:42:12', level: 'INFO', text: '分析登录接口性能瓶颈…', accent: 'muted' },
  { time: '10:42:14', level: 'INFO', text: '发现 3 个优化点', accent: 'muted' },
  { time: '10:42:16', level: 'SUCCESS', text: '已生成优化方案和代码变更建议', accent: 'success' },
  { time: '10:42:17', level: 'INFO', text: '生成报告: /reports/2026-05-15/optimize-api-performance.md', accent: 'path' }
])
</script>
