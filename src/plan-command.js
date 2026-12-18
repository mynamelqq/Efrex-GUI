export function planArgument(text) {
  const match = /^\/plan(?:\s+([\s\S]*))?$/i.exec(text?.trim() || '')
  return match ? (match[1] || '').trim() : null
}
