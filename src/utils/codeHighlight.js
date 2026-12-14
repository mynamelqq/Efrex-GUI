import hljs from 'highlight.js/lib/common'
import powershell from 'highlight.js/lib/languages/powershell'

hljs.registerLanguage('powershell', powershell)

const EXTENSION_LANGUAGE_MAP = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  tsx: 'typescript',
  vue: 'xml',
  html: 'xml',
  htm: 'xml',
  svg: 'xml',
  xml: 'xml',
  xaml: 'xml',
  csproj: 'xml',
  css: 'css',
  scss: 'scss',
  less: 'less',
  json: 'json',
  jsonc: 'json',
  py: 'python',
  pyw: 'python',
  md: 'markdown',
  mdx: 'markdown',
  markdown: 'markdown',
  sh: 'bash',
  bash: 'bash',
  zsh: 'bash',
  ps1: 'powershell',
  psm1: 'powershell',
  psd1: 'powershell',
  yml: 'yaml',
  yaml: 'yaml',
  go: 'go',
  rs: 'rust',
  java: 'java',
  c: 'c',
  h: 'c',
  cc: 'cpp',
  cpp: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  hh: 'cpp',
  cs: 'csharp',
  sql: 'sql',
  rb: 'ruby',
  php: 'php',
  swift: 'swift',
  kt: 'kotlin',
  kts: 'kotlin',
  ini: 'ini',
  toml: 'ini',
  env: 'ini',
  conf: 'ini',
  diff: 'diff',
  patch: 'diff'
}

const FILENAME_LANGUAGE_MAP = {
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  cmakelists: 'cmake'
}

const HIGHLIGHT_CACHE_MAX = 200
const highlightCache = new Map()

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function normalizeLeadingTabs(line) {
  return String(line ?? '').replace(/^\t+/, tabs => '  '.repeat(tabs.length))
}

export function resolveLanguageByName(lang = '') {
  const lower = String(lang || '').trim().toLowerCase()
  if (!lower) return ''
  const mapped = EXTENSION_LANGUAGE_MAP[lower] || FILENAME_LANGUAGE_MAP[lower] || lower
  return hljs.getLanguage(mapped) ? mapped : ''
}

export function highlightByLanguage(code, lang = '') {
  const text = String(code ?? '')
  const language = resolveLanguageByName(lang)
  const cacheKey = `${language}\0${text}`
  const cached = highlightCache.get(cacheKey)
  if (cached) {
    highlightCache.delete(cacheKey)
    highlightCache.set(cacheKey, cached)
    return cached
  }

  let html
  try {
    if (language) {
      html = hljs.highlight(text, { language, ignoreIllegals: true }).value
    } else {
      html = escapeHtml(text)
    }
  } catch {
    html = escapeHtml(text)
  }

  const result = { html, language }
  if (highlightCache.size >= HIGHLIGHT_CACHE_MAX) {
    const oldestKey = highlightCache.keys().next().value
    if (oldestKey !== undefined) highlightCache.delete(oldestKey)
  }
  highlightCache.set(cacheKey, result)
  return result
}

export function resolveLanguage(filePath = '') {
  const normalized = String(filePath || '').trim()
  if (!normalized) return ''
  const baseName = normalized.split(/[\\/]/).pop() || ''
  const lowerBase = baseName.toLowerCase()
  if (FILENAME_LANGUAGE_MAP[lowerBase]) return FILENAME_LANGUAGE_MAP[lowerBase]
  const dotIndex = lowerBase.lastIndexOf('.')
  if (dotIndex <= 0 || dotIndex === lowerBase.length - 1) return ''
  const ext = lowerBase.slice(dotIndex + 1)
  const mapped = EXTENSION_LANGUAGE_MAP[ext] || ext
  return hljs.getLanguage(mapped) ? mapped : ''
}

function splitHighlightedHtmlLines(html) {
  const rawLines = html.split('\n')
  const openTags = []
  return rawLines.map(line => {
    const prefix = openTags.join('')
    const tagRegex = /<\/?span\b[^>]*>/g
    let match
    while ((match = tagRegex.exec(line)) !== null) {
      const tag = match[0]
      if (tag.startsWith('</')) {
        openTags.pop()
      } else {
        openTags.push(tag)
      }
    }
    const suffix = '</span>'.repeat(openTags.length)
    return `${prefix}${line}${suffix}`
  })
}

export function highlightCode(code, filePath = '') {
  const text = String(code ?? '')
  const language = resolveLanguage(filePath)
  const cacheKey = `${language}\0${text}`
  const cached = highlightCache.get(cacheKey)
  if (cached) {
    highlightCache.delete(cacheKey)
    highlightCache.set(cacheKey, cached)
    return cached
  }

  let html
  try {
    if (language) {
      html = hljs.highlight(text, { language, ignoreIllegals: true }).value
    } else {
      html = escapeHtml(text)
    }
  } catch {
    html = escapeHtml(text)
  }

  const result = { html, language }
  if (highlightCache.size >= HIGHLIGHT_CACHE_MAX) {
    const oldestKey = highlightCache.keys().next().value
    if (oldestKey !== undefined) highlightCache.delete(oldestKey)
  }
  highlightCache.set(cacheKey, result)
  return result
}

export function highlightLines(code, filePath = '') {
  const text = String(code ?? '')
  if (!text) return ['']
  const { html } = highlightCode(text, filePath)
  return splitHighlightedHtmlLines(html)
}

/**
 * Overlay plain-text character ranges onto a single line of syntax-highlighted HTML
 * without breaking nested <span> tags.
 */
export function applyWordHighlightsToHtml(html, ranges, className) {
  if (!ranges || !ranges.length) return html
  const openMark = `<mark class="${className}">`
  const closeMark = '</mark>'
  let result = ''
  let rangeIndex = 0
  let textPos = 0
  let markActive = false
  let i = 0

  while (i < html.length) {
    if (html[i] === '<') {
      const closeIdx = html.indexOf('>', i)
      if (closeIdx !== -1) {
        const tag = html.slice(i, closeIdx + 1)
        if (markActive) {
          result += closeMark + tag + openMark
        } else {
          result += tag
        }
        i = closeIdx + 1
        continue
      }
    }

    let token = html[i]
    let nextI = i + 1
    if (html[i] === '&') {
      const semiIdx = html.indexOf(';', i)
      if (semiIdx !== -1 && semiIdx - i <= 10) {
        token = html.slice(i, semiIdx + 1)
        nextI = semiIdx + 1
      }
    }

    while (rangeIndex < ranges.length && textPos >= ranges[rangeIndex].end) {
      rangeIndex++
    }
    const activeRange = ranges[rangeIndex]
    const shouldMark = Boolean(activeRange && textPos >= activeRange.start && textPos < activeRange.end)

    if (shouldMark && !markActive) {
      result += openMark
      markActive = true
    } else if (!shouldMark && markActive) {
      result += closeMark
      markActive = false
    }

    result += token
    textPos++
    i = nextI
  }

  if (markActive) result += closeMark
  return result
}

/**
 * Overlay non-overlapping character ranges with per-range class names onto
 * syntax-highlighted HTML without breaking nested tags.
 */
export function applyRangesToHtml(html, ranges) {
  if (!ranges || !ranges.length) return html
  const closeMark = '</mark>'
  let result = ''
  let rangeIndex = 0
  let textPos = 0
  let activeClass = ''
  let i = 0

  while (i < html.length) {
    if (html[i] === '<') {
      const closeIdx = html.indexOf('>', i)
      if (closeIdx !== -1) {
        const tag = html.slice(i, closeIdx + 1)
        if (activeClass) {
          result += `${closeMark}${tag}<mark class="${activeClass}">`
        } else {
          result += tag
        }
        i = closeIdx + 1
        continue
      }
    }

    let token = html[i]
    let nextI = i + 1
    if (html[i] === '&') {
      const semiIdx = html.indexOf(';', i)
      if (semiIdx !== -1 && semiIdx - i <= 10) {
        token = html.slice(i, semiIdx + 1)
        nextI = semiIdx + 1
      }
    }

    while (rangeIndex < ranges.length && textPos >= ranges[rangeIndex].end) {
      rangeIndex++
    }
    const activeRange = ranges[rangeIndex]
    const nextClass = (activeRange && textPos >= activeRange.start && textPos < activeRange.end)
      ? activeRange.className
      : ''

    if (nextClass !== activeClass) {
      if (activeClass) result += closeMark
      if (nextClass) result += `<mark class="${nextClass}">`
      activeClass = nextClass
    }

    result += token
    textPos++
    i = nextI
  }

  if (activeClass) result += closeMark
  return result
}
