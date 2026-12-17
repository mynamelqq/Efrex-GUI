const COMMAND_TAG_BLOCK_RE =
  /<command-message>[\s\S]*?<\/command-message>|<command-name>([\s\S]*?)<\/command-name>|<command-args>([\s\S]*?)<\/command-args>|<skill-format>[\s\S]*?<\/skill-format>/g

export function parseCommandUserText(raw: string): { text: string; skills: string[] } {
  if (!raw || !raw.includes('<command-')) {
    return { text: raw || '', skills: [] }
  }

  const skills: string[] = []
  const argsList: string[] = []
  let remainder = ''
  let lastIndex = 0

  for (const match of raw.matchAll(COMMAND_TAG_BLOCK_RE)) {
    const index = match.index ?? 0
    remainder += raw.slice(lastIndex, index)
    lastIndex = index + match[0].length

    const rawName = match[1]?.trim()
    if (rawName) {
      const normalized = rawName.replace(/^\/+/, '')
      if (normalized && !skills.includes(normalized)) skills.push(normalized)
    }

    const rawArgs = match[2]?.trim()
    if (rawArgs) {
      argsList.push(rawArgs)
    }
  }
  remainder += raw.slice(lastIndex)

  const extra = remainder.trim()
  if (skills.length === 0 && argsList.length === 0) {
    return { text: extra || raw, skills: [] }
  }

  const tokens = skills.map(name => `/${name}`).join(' ')
  const args = [argsList.join(' ').trim(), extra].filter(Boolean).join(' ').trim()
  const text = args ? `${tokens} ${args}` : tokens
  return { text, skills }
}
