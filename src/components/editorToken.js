import { h, render } from 'vue'
import Icon from './Icon.vue'

// contenteditable 的子节点由编辑器管理，显示文本与实际命令分开保存。
export function createEditorToken({ kind, label, command, icon, description }) {
  const token = document.createElement('span')
  token.className = 'editor-token ' + kind + '-token'
  token.contentEditable = 'false'
  token.dataset.command = command
  token.dataset.description = description || ''
  token.setAttribute('aria-label', label)
  if (description) token.setAttribute('aria-description', description)

  if (icon) {
    const wrapper = document.createElement('span')
    render(h(Icon, { name: icon }), wrapper)
    token.append(wrapper.firstElementChild.cloneNode(true))
    render(null, wrapper)
  }
  const text = document.createElement('span')
  text.className = 'editor-token-label'
  text.textContent = label
  token.append(text)
  return token
}
