import test from 'node:test'
import assert from 'node:assert/strict'
import {
  TIME_DIVIDER_INTERVAL_MS,
  computeTimeDividerIndices,
  formatMessageTime,
  formatMessageTimeParts
} from '../src/utils/message-time.js'

test('formats message timestamps progressively from weekday to month-day and year-month-day', () => {
  // 2026-12-17 is Thursday (星期四)
  const now = new Date(2026, 11, 17, 14, 5, 0)

  // Within 1 week (0 to 6 calendar days) -> 星期几 HH:mm
  assert.equal(formatMessageTime(new Date(2026, 11, 17, 14, 5, 0), now), '星期四 14:05')
  assert.equal(formatMessageTime(new Date(2026, 11, 16, 9, 3, 0), now), '星期三 09:03')
  assert.equal(formatMessageTime(new Date(2026, 11, 11, 23, 59, 0), now), '星期五 23:59')

  // Outside 1 week, same year (including same month) -> always includes month (M月D日 HH:mm)
  assert.equal(formatMessageTime(new Date(2026, 11, 10, 8, 0, 0), now), '12月10日 08:00')
  assert.equal(formatMessageTime(new Date(2026, 11, 1, 12, 30, 0), now), '12月1日 12:30')
  assert.equal(formatMessageTime(new Date(2026, 10, 20, 15, 19, 0), now), '11月20日 15:19')

  const parts = formatMessageTimeParts(new Date(2026, 10, 20, 15, 19, 0), now)
  assert.equal(parts.dateLabel, '11月20日')
  assert.equal(parts.timeLabel, '15:19')

  // Different year (and >= 7 calendar days) -> YYYY年M月D日 HH:mm
  assert.equal(formatMessageTime(new Date(2025, 11, 17, 14, 5, 0), now), '2025年12月17日 14:05')

  // Within 1 week across month or year boundary still prefers weekday
  assert.equal(formatMessageTime(new Date(2026, 10, 29, 18, 20, 0), new Date(2026, 11, 3, 10, 0, 0)), '星期日 18:20')
  assert.equal(formatMessageTime(new Date(2026, 11, 30, 18, 20, 0), new Date(2027, 0, 3, 10, 0, 0)), '星期三 18:20')

  // Invalid inputs return empty string / null
  assert.equal(formatMessageTime(null, now), '')
  assert.equal(formatMessageTime(undefined, now), '')
  assert.equal(formatMessageTime('', now), '')
  assert.equal(formatMessageTime(NaN, now), '')
  assert.equal(formatMessageTimeParts(null, now), null)
})

test('computeTimeDividerIndices shows divider on first user turn and after 30-minute gaps only', () => {
  const t0 = Date.parse('2026-12-17T10:00:00Z')
  const min = m => t0 + m * 60 * 1000
  const messages = [
    { role: 'user', content: 'u0', createdAt: min(0) },
    { role: 'assistant', content: 'a0', runStartedAt: min(0), runEndedAt: min(2) },
    { role: 'user', content: 'u1-short', createdAt: min(10) },
    { role: 'assistant', content: 'a1', runStartedAt: min(10), runEndedAt: min(15) },
    { role: 'user', content: 'u2-still-short', createdAt: min(44) }, // 29 mins after a1 ended
    { role: 'assistant', content: 'a2', runStartedAt: min(44), runEndedAt: min(45) },
    { role: 'user', content: 'u3-after-half-hour', createdAt: min(75) }, // 30 mins after a2 ended
    { role: 'assistant', content: 'a3', runStartedAt: min(75), runEndedAt: min(76) },
    { role: 'user', content: 'u4-short-again', createdAt: min(80) }
  ]

  const indices = [...computeTimeDividerIndices(messages, TIME_DIVIDER_INTERVAL_MS)]
  assert.deepEqual(indices, [0, 6])
})
