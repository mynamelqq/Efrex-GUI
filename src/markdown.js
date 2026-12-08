import MarkdownIt from 'markdown-it'
import { escapeHtml, highlightByLanguage } from './utils/codeHighlight.js'

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true
})

// Assistant output should not fetch remote images without a user action.
markdown.disable('image')

markdown.renderer.rules.fence = (tokens, idx) => {
  const token = tokens[idx]
  const rawInfo = String(token.info || '').trim()
  const rawLang = rawInfo.split(/\s+/)[0] || ''
  const code = token.content.replace(/\n$/, '')
  const { html, language } = highlightByLanguage(code, rawLang)
  const displayLang = rawLang || language
  const langClass = language ? `hljs language-${escapeHtml(language)}` : 'hljs'
  const header = `<div class="md-code-header"><span class="md-code-lang">${escapeHtml(displayLang || 'code')}</span><button type="button" class="md-code-copy" data-copy-code>复制</button></div>`
  return `<div class="md-code-block">${header}<pre><code class="${langClass}">${html}</code></pre></div>\n`
}

export const renderMarkdown = text => markdown.render(text || '')
