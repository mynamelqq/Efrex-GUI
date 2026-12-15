<template>
  <div ref="content" class="chat-text markdown-content" @click="handleClick"></div>
</template>

<script setup>
import { defineAsyncComponent, h, inject, onBeforeUnmount, ref, render, watch } from 'vue'
import { createMarkdownStream, renderMarkdown } from '../markdown.js'

const WorkspaceFileIcon = defineAsyncComponent(() => import('./WorkspaceFileIcon.vue'))
const props = defineProps({ text: { type: String, default: '' }, streaming: Boolean })
const previewFile = inject('previewWorkspaceFile', null)
const resolveFile = inject('resolveWorkspaceFile', null)
const content = ref(null)

let frame = 0
let stream
let fixedNodes = 0
let fixedIcons = 0
const icons = []
const append = html => {
  if (!html) return
  const template = document.createElement('template')
  template.innerHTML = html
  for (const link of resolveFile ? template.content.querySelectorAll('a[href]') : []) {
    const path = resolveFile(link.getAttribute('href'))
    if (!path) continue
    link.classList.add('md-file-link')
    if (!link.title) link.title = path
    const icon = document.createElement('span')
    icon.className = 'md-file-icon'
    icon.setAttribute('aria-hidden', 'true')
    link.prepend(icon)
    render(h(WorkspaceFileIcon, { path }), icon)
    icons.push(icon)
  }
  content.value.append(template.content)
}

const updateHtml = () => {
  frame = 0
  const root = content.value
  if (!root) return
  if (props.streaming) stream ??= createMarkdownStream()
  const patch = stream ? stream(props.text) : { reset: true, tail: renderMarkdown(props.text) }
  if (patch.reset) fixedNodes = fixedIcons = 0
  while (icons.length > fixedIcons) render(null, icons.pop())
  while (root.childNodes.length > fixedNodes) root.lastChild.remove()
  append(patch.stable)
  fixedNodes = root.childNodes.length
  fixedIcons = icons.length
  append(patch.tail)
  if (!props.streaming) stream = undefined
}

watch([content, () => props.text, () => props.streaming], () => {
  if (props.streaming) {
    if (!frame) frame = requestAnimationFrame(updateHtml)
  } else {
    cancelAnimationFrame(frame)
    updateHtml()
  }
}, { flush: 'post' })
onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  for (const icon of icons) render(null, icon)
})

const handleClick = async event => {
  const wrapBtn = event.target.closest?.('[data-wrap-code]')
  if (wrapBtn) {
    const wrapped = wrapBtn.closest('.md-code-block').classList.toggle('is-wrapped')
    wrapBtn.setAttribute('aria-pressed', String(wrapped))
    return
  }

  const copyBtn = event.target.closest?.('[data-copy-code]')
  if (copyBtn && event.currentTarget.contains(copyBtn)) {
    const codeEl = copyBtn.closest('.md-code-block')?.querySelector('pre code')
    if (!codeEl) return
    try {
      await navigator.clipboard.writeText(codeEl.textContent || '')
      const label = copyBtn.querySelector('span')
      label.textContent = '已复制'
      copyBtn.classList.add('is-copied')
      setTimeout(() => {
        label.textContent = '复制'
        copyBtn.classList.remove('is-copied')
      }, 1500)
    } catch { /* Clipboard permission denied. */ }
    return
  }

  const link = event.target.closest?.('a')
  if (!link || !event.currentTarget.contains(link)) return
  event.preventDefault()
  const href = link.getAttribute('href') || ''
  if (/^https?:\/\//i.test(href)) window.agent?.openExternal(link.href)
  else previewFile?.(href)
}
</script>
