const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']

export const TIME_DIVIDER_INTERVAL_MS = 30 * 60 * 1000

const pad2 = value => String(value).padStart(2, '0')

const utcDayNumber = date => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())

export function toValidDate(value) {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value : null
  if (typeof value === 'number') return Number.isFinite(value) ? new Date(value) : null
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? new Date(parsed) : null
  }
  return null
}

// 一周内显示星期几，超过一周按同年几月几日、跨年年月日依次递进。
export function formatMessageTimeParts(value, now = Date.now()) {
  const date = toValidDate(value)
  const nowDate = toValidDate(now)
  if (!date || !nowDate) return null

  const timeLabel = `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  const dayDiff = Math.round((utcDayNumber(nowDate) - utcDayNumber(date)) / 86400000)

  let dateLabel
  if (dayDiff >= 0 && dayDiff < 7) {
    dateLabel = WEEKDAYS[date.getDay()]
  } else if (date.getFullYear() !== nowDate.getFullYear()) {
    dateLabel = `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`
  } else {
    dateLabel = `${date.getMonth() + 1}月${date.getDate()}日`
  }

  return {
    dateLabel,
    timeLabel,
    text: `${dateLabel} ${timeLabel}`,
    iso: date.toISOString()
  }
}

export function formatMessageTime(value, now = Date.now()) {
  return formatMessageTimeParts(value, now)?.text || ''
}

export function messageTimestamp(message) {
  if (!message || typeof message !== 'object') return null
  const raw = message.role === 'assistant'
    ? (message.runEndedAt ?? message.createdAt ?? message.runStartedAt)
    : message.createdAt
  const date = toValidDate(raw)
  return date ? date.getTime() : null
}

// 首条用户消息展示时间，短时间连续对话不重复展示，间隔达到阈值（默认半小时）再插入一条。
export function computeTimeDividerIndices(messages, intervalMs = TIME_DIVIDER_INTERVAL_MS) {
  const dividers = new Set()
  let lastTimestamp = null

  for (let index = 0; index < (messages?.length || 0); index++) {
    const message = messages[index]
    const ts = messageTimestamp(message)
    if (message?.role === 'user' && ts !== null) {
      if (lastTimestamp === null || ts - lastTimestamp >= intervalMs) {
        dividers.add(index)
      }
    }
    if (ts !== null) {
      lastTimestamp = Math.max(lastTimestamp ?? ts, ts)
    }
  }

  return dividers
}
