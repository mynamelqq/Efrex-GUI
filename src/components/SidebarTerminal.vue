<template>
  <div class="sidebar-terminal" @keydown.stop>
    <div ref="host" class="sidebar-terminal-screen"></div>
    <div v-if="status" class="sidebar-terminal-status" role="status">{{ status }}</div>
  </div>
</template>

<script setup>
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'

const props = defineProps({
  id: { type: String, required: true },
  workspace: { type: String, default: '' },
  active: Boolean
})
const emit = defineEmits(['started'])
const host = ref(null)
const status = ref('')
const api = window.sidebarTerminal
let terminal
let fit
let observer
let unsubscribe
let activeSession = false
let exited = false
let disposed = false
let resizeFrame = 0

const fitScreen = () => {
  if (disposed || !props.active || !host.value?.clientWidth || !host.value.clientHeight) return
  fit.fit()
}

onMounted(async () => {
  if (!api) {
    status.value = '请在桌面应用中打开终端'
    return
  }
  terminal = new Terminal({
    cursorBlink: true,
    fontFamily: '"Cascadia Mono", Consolas, monospace',
    fontSize: 13,
    scrollback: 5000,
    disableStdin: true,
    theme: {
      background: '#ffffff',
      foreground: '#1f2329',
      cursor: '#1f2329',
      selectionBackground: '#dbeafe',
      brightBlack: '#646a73',
      brightGreen: '#247545',
      brightYellow: '#895b00',
      brightCyan: '#087587',
      brightWhite: '#434950'
    }
  })
  fit = new FitAddon()
  terminal.loadAddon(fit)
  terminal.open(host.value)
  fitScreen()
  if (props.active) terminal.focus()

  unsubscribe = api.onEvent(event => {
    if (event.id !== props.id) return
    if (typeof event.data === 'string') terminal.write(event.data)
    else {
      exited = true
      activeSession = false
      terminal.options.disableStdin = true
      terminal.write(`\r\n[终端已退出 · ${event.exitCode}]\r\n`)
    }
  })
  terminal.onData(data => {
    if (activeSession && props.active) api.write(props.id, data)
  })
  terminal.onResize(size => {
    if (activeSession && props.active) api.resize(props.id, size)
  })
  observer = new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame)
    resizeFrame = requestAnimationFrame(fitScreen)
  })
  observer.observe(host.value)

  try {
    const result = await api.start({
      id: props.id,
      workspace: props.workspace,
      cols: terminal.cols,
      rows: terminal.rows
    })
    if (disposed) return
    if (!exited) {
      activeSession = true
      terminal.options.disableStdin = !props.active
      if (props.active) api.resize(props.id, { cols: terminal.cols, rows: terminal.rows })
    }
    emit('started', result)
  } catch (error) {
    if (!disposed) status.value = error.message.replace(/^.*?Error: /, '')
  }
})

watch(() => props.active, async active => {
  if (!terminal) return
  terminal.options.disableStdin = !active || !activeSession
  if (!active) return
  await nextTick()
  fitScreen()
})

onBeforeUnmount(() => {
  disposed = true
  cancelAnimationFrame(resizeFrame)
  observer?.disconnect()
  unsubscribe?.()
  terminal?.dispose()
  api?.close(props.id)
})
</script>

<style scoped>
.sidebar-terminal {
  position: absolute;
  inset: 0;
  padding: 8px 12px;
  user-select: text;
}

.sidebar-terminal-screen {
  height: 100%;
}

.sidebar-terminal-status {
  position: absolute;
  top: 10px;
  left: 12px;
  right: 12px;
  overflow-wrap: anywhere;
  color: var(--muted);
  font-size: 13px;
}
</style>
