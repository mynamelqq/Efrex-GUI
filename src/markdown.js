import MarkdownIt from 'markdown-it'
import { escapeHtml, highlightByLanguage } from './utils/codeHighlight.js'

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true
})

// Assistant output should not fetch remote images without a user action.
markdown.disable('image')

// 有些模型会把链接外层的圆括号也转义。只在行内解析，保留代码示例。
markdown.inline.ruler.before('link', 'escaped_link', (state, silent) => {
  if (state.linkLevel || state.src[state.pos] !== '[') return false
  const match = /^\[([^\[\]\n]+)\]\\\(([^()\s]+)\\\)/.exec(state.src.slice(state.pos, state.posMax))
  if (!match) return false
  const href = markdown.normalizeLink(markdown.utils.unescapeAll(match[2]))
  if (!markdown.validateLink(href)) return false
  if (!silent) {
    state.push('link_open', 'a', 1).attrSet('href', href)
    state.push('text', '', 0).content = markdown.utils.unescapeAll(match[1])
    state.push('link_close', 'a', -1)
  }
  state.pos += match[0].length
  return true
})

markdown.renderer.rules.table_open = () => '<div class="md-table"><table>\n'
markdown.renderer.rules.table_close = () => '</table></div>\n'

// 从标题的行内节点取纯文本，忽略代码块里的井号和链接地址。
export function markdownTitle(source) {
  const tokens = markdown.parse(source, {})
  const heading = tokens.findIndex(token => token.type === 'heading_open' && token.level === 0)
  if (heading < 0) return ''
  return (tokens[heading + 1]?.children || [])
    .filter(token => token.type === 'text' || token.type === 'code_inline')
    .map(token => token.content)
    .join('').trim()
}

const languageLabels = {
  js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript',
  py: 'Python', python: 'Python', cpp: 'C++', csharp: 'C#', vue: 'Vue', html: 'HTML',
  css: 'CSS', json: 'JSON', sql: 'SQL', bash: 'Bash', powershell: 'PowerShell'
}

const codeActions = `<div class="md-code-actions">
  <button type="button" data-wrap-code title="自动换行" aria-label="自动换行" aria-pressed="false">
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16M4 11h12a4 4 0 0 1 0 8h-4m3-3-3 3 3 3M4 18h3"/></svg>
  </button>
  <button type="button" data-copy-code>
    <svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2.5"/><path d="M15 5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2"/></svg>
    <span>复制</span>
  </button>
</div>`

markdown.renderer.rules.fence = (tokens, idx, options, env) => {
  const token = tokens[idx]
  const cached = env.fences?.get(idx)
  if (cached && cached.content === token.content && cached.info === token.info) return cached.html
  const rawInfo = String(token.info || '').trim()
  const rawLang = rawInfo.split(/\s+/)[0] || ''
  const code = token.content.replace(/\n$/, '')
  const { html, language } = highlightByLanguage(code, rawLang)
  const key = rawLang.toLowerCase()
  const displayLang = Object.hasOwn(languageLabels, key) ? languageLabels[key] : rawLang || language || '代码'
  const langClass = language ? `hljs language-${escapeHtml(language)}` : 'hljs'
  const header = `<div class="md-code-header"><span class="md-code-lang">${escapeHtml(displayLang)}</span>${codeActions}</div>`
  const block = `<div class="md-code-block">${header}<pre><code class="${langClass}">${html}</code></pre></div>\n`
  env.fences?.set(idx, { content: token.content, info: token.info, html: block })
  return block
}

export const renderMarkdown = (text, fences) => markdown.render(text || '', { fences })

// 只在空行后的顶层块切分。下一行还没写完时，列表标记等仍可能改变前一块。
function stableBoundary(source, tokens) {
  const starts = [0]
  for (const match of source.matchAll(/\r\n?|\n/g)) starts.push(match.index + match[0].length)
  for (let index = tokens.length - 1; index > 0; index--) {
    const token = tokens[index]
    if (token.level || !token.map || token.nesting < 0) continue
    const start = token.map[0]
    if (!start || start >= starts.length - 1) continue
    if (!source.slice(starts[start - 1], starts[start]).trim()) return { offset: starts[start], index }
  }
}

export function createMarkdownStream() {
  let previous = ''
  let offset = 0
  let fences = new Map()
  return text => {
    const reset = !text.startsWith(previous)
    if (reset) {
      offset = 0
      fences.clear()
    }
    previous = text
    const source = text.slice(offset)
    const env = { fences }
    const tokens = markdown.parse(source, env)
    // 引用定义可以改变前文链接，因此回退到整篇解析。
    if (env.references) {
      const tail = offset ? renderMarkdown(text, fences) : markdown.renderer.render(tokens, markdown.options, env)
      offset = 0
      return { reset: true, stable: '', tail }
    }
    const boundary = stableBoundary(source, tokens)
    const render = part => markdown.renderer.render(part, markdown.options, env)
    if (!boundary) return { reset, stable: '', tail: render(tokens) }
    offset += boundary.offset
    const stable = render(tokens.slice(0, boundary.index))
    // 已固定的代码块交给 DOM 保留，缓存下标改为相对于新尾部。
    fences = new Map([...fences].filter(([i]) => i >= boundary.index).map(([i, value]) => [i - boundary.index, value]))
    env.fences = fences
    return { reset, stable, tail: render(tokens.slice(boundary.index)) }
  }
}
