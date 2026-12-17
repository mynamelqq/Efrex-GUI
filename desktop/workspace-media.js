import { open } from 'node:fs/promises'
import { Readable } from 'node:stream'

const formats = new Map(Object.entries({
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
  mkv: 'video/x-matroska', avi: 'video/x-msvideo', ogv: 'video/ogg',
  mpg: 'video/mpeg', mpeg: 'video/mpeg',
  mp3: 'audio/mpeg', wav: 'audio/wav', flac: 'audio/flac', ogg: 'audio/ogg',
  oga: 'audio/ogg', opus: 'audio/ogg', aac: 'audio/aac', m4a: 'audio/mp4',
  m4b: 'audio/mp4', weba: 'audio/webm'
}))

export const mediaType = extension => formats.get(extension)

function byteRange(header, size) {
  if (!header) return { start: 0, end: size - 1 }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header)
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  return start <= end ? { start, end } : null
}

// 拖动进度条时 Chromium 会重新请求字节区间，文件句柄随流结束或取消关闭。
export async function streamMedia(request, target, type) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405 })
  const file = await open(target, 'r')
  let stream
  try {
    const info = await file.stat()
    if (!info.isFile()) return new Response(null, { status: 404 })
    const size = info.size
    const header = request.headers.get('range')
    const range = byteRange(header, size)
    if (!range) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    const { start, end } = range
    const headers = {
      'Accept-Ranges': 'bytes',
      'Content-Type': type,
      'Content-Length': String(end - start + 1),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
    if (header) headers['Content-Range'] = `bytes ${start}-${end}/${size}`
    if (request.method === 'GET' && size) {
      stream = file.createReadStream({ start, end, signal: request.signal })
    }
    return new Response(stream ? Readable.toWeb(stream, { strategy: { highWaterMark: 2 } }) : null, {
      status: header ? 206 : 200, headers
    })
  } finally {
    if (!stream) await file.close()
  }
}
