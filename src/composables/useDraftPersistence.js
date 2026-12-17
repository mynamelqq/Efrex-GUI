import { effectScope, onScopeDispose, watch } from 'vue'

export function useDraftPersistence(api) {
  const scope = effectScope()
  const dirty = new Map()
  const watchers = new Map()
  const inFlight = new Set()
  const assets = new WeakMap()
  let revision = Date.now()
  let timer
  let ready = false

  // 有些会话在异步加载历史时才创建，所有监听都归属当前 store。
  const track = session => scope.run(() => {
    const changed = () => {
      if (!ready) return
      dirty.set(session.sessionKey, session)
      clearTimeout(timer)
      timer = setTimeout(flushDrafts, 200)
    }
    watchers.set(session.sessionKey, [
      watch(() => session.draft, changed, { flush: 'sync' }),
      watch(() => session.attachments, changed, { deep: true, flush: 'sync' })
    ])
  })

  const untrack = key => {
    for (const stop of watchers.get(key) || []) stop()
    watchers.delete(key)
    dirty.delete(key)
  }

  const rememberAsset = (item, assetId) => {
    if (assetId) assets.set(item, { assetId, data: item.base64 || item.dataUrl })
  }

  const restore = (entries, drafts) => {
    for (const [key, saved] of Object.entries(drafts)) {
      const session = entries.get(key)
      if (!session) continue
      session.draft = saved.text || ''
      session.attachments = saved.attachments || []
      for (const item of session.attachments) rememberAsset(item, item.assetId)
      revision = Math.max(revision, saved.revision || 0)
    }
    ready = true
  }

  const serializeAttachment = item => {
    const { id, kind, name, path, mediaType } = item
    const meta = { id, kind, name, path, mediaType }
    if (path || kind !== 'image') return meta
    const cached = assets.get(item)
    const data = item.base64 || item.dataUrl
    if (cached && cached.data === data) return { ...meta, assetId: cached.assetId }
    return { ...meta, base64: item.base64 || data?.split(',')[1] }
  }

  const save = async (key, session) => {
    const items = [...session.attachments]
    const draft = { text: session.draft, attachments: items.map(serializeAttachment), revision: ++revision }
    try {
      const saved = await api.saveDraft({ key, draft })
      items.forEach((item, i) => {
        const sent = draft.attachments[i]
        if (sent.base64 && sent.base64 === (item.base64 || item.dataUrl?.split(',')[1])) {
          rememberAsset(item, saved?.[i]?.assetId)
        }
      })
    } catch (error) {
      if (!watchers.has(key)) return
      session.error = `草稿保存失败：${error.message}`
      dirty.set(key, session)
    }
  }

  async function flushDrafts() {
    clearTimeout(timer)
    timer = null
    const changes = [...dirty]
    dirty.clear()
    for (const [key, session] of changes) {
      const request = save(key, session)
      inFlight.add(request)
      request.finally(() => inFlight.delete(request))
    }
    // 退出时也要等上一次定时保存完成。
    await Promise.all(inFlight)
  }

  onScopeDispose(() => clearTimeout(timer))
  return { track, untrack, restore, flushDrafts, serializeAttachment }
}
