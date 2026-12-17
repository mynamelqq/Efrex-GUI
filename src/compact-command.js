// 空字符串表示使用默认摘要要求，null 表示普通消息。
export function compactInstructions(text) {
  const match = /^\/(?:compact|comapct)(?:\s+([\s\S]*))?$/i.exec(text?.trim() || '')
  return match ? match[1] || '' : null
}
