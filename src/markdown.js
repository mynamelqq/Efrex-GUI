import MarkdownIt from 'markdown-it'

const markdown = new MarkdownIt({
  html: false,
  linkify: true,
  breaks: true
})

// Assistant output should not fetch remote images without a user action.
markdown.disable('image')

export const renderMarkdown = text => markdown.render(text || '')
