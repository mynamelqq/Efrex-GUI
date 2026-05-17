<template>
  <div class="shell">
    <Sidebar />
    <main class="main">
      <WindowBar />
      <HeroSection />
      <section class="metrics-grid">
        <ProjectOverview />
        <ActiveAgents />
        <RecentTasks />
      </section>
      <TerminalPanel />
    </main>
  </div>
</template>

<script setup>
import Sidebar from './components/Sidebar.vue'
import WindowBar from './components/WindowBar.vue'
import HeroSection from './components/HeroSection.vue'
import ProjectOverview from './components/ProjectOverview.vue'
import ActiveAgents from './components/ActiveAgents.vue'
import RecentTasks from './components/RecentTasks.vue'
import TerminalPanel from './components/TerminalPanel.vue'
</script>
