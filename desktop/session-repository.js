import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'

// 只缓存应用内部的图片；外部文件路径只记录引用，恢复时要求用户重新授权。
export class SessionRepository {
  constructor(directory) {
    this.directory = directory
    this.assets = path.join(directory, 'draft-images')
    this.file = path.join(directory, 'sessions.json')
    this.drafts = {}
    this.sessions = []
    this.selectedKey = null
    fs.mkdirSync(this.assets, { recursive: true })
    try {
      const saved = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      if (saved.version === 1) {
        this.drafts = saved.drafts || {}
        this.sessions = saved.sessions || []
        this.selectedKey = typeof saved.selectedKey === 'string' ? saved.selectedKey : null
      }
    } catch { /* First launch or an unreadable previous snapshot. */ }
  }

  encodeDraft(draft) {//加密
    return {
      text: String(draft.text || '').slice(0, 100000), revision: draft.revision || 0,
      attachments: (draft.attachments || []).map(item => {
        const saved = { id: item.id, kind: item.kind, name: item.name, path: item.path || null, mediaType: item.mediaType || '', needsReauthorize: !!item.path }
        if (!item.path && item.kind === 'image') {//写入图片缓存，避免重复保存同一张图  这里只保留assetId，恢复时再读图片
          // 用内容哈希做文件名，重复保存同一张图时只留一份缓存。
          const data = item.base64 || item.dataUrl?.split(',')[1]
          if (!data && /^[a-f0-9]{64}$/.test(item.assetId || '')) {
            saved.assetId = item.assetId
            return saved
          }
          if (typeof data !== 'string' || data.length > 28 * 1024 * 1024) throw new Error('草稿图片过大')
          const bytes = Buffer.from(data, 'base64')
          const assetId = createHash('sha256').update(bytes).digest('hex')
          const file = path.join(this.assets, assetId)
          if (!fs.existsSync(file)) fs.writeFileSync(file, bytes)
          saved.assetId = assetId
        }
        return saved
      })
    }
  }

  decodeDraft(draft) {//解密
    return {
      ...draft,
      attachments: (draft.attachments || []).map(item => {
        if (!item.assetId || !/^[a-f0-9]{64}$/.test(item.assetId)) return { ...item, needsReauthorize: !!item.path }
        try {//读图片
          const base64 = fs.readFileSync(path.join(this.assets, item.assetId)).toString('base64')
          return { ...item, base64, dataUrl: `data:${item.mediaType || 'image/png'};base64,${base64}` }
        } catch { return { ...item, missing: true } }
      })
    }
  }

  saveDraft(key, draft) {
    // 拒绝较旧的异步保存结果，避免它覆盖用户刚输入的新草稿。
    if ((this.drafts[key]?.revision || 0) > (draft.revision || 0)) return
    this.drafts[key] = this.encodeDraft(draft)//先加密对应草稿更新草稿数组，再刷判新到磁盘，避免退出时丢失草稿。
    this.flush()
  }

  checkpoint(sessions) {//保留检查点
    // 退出时记录会话元数据；排队或启动中的提交另存为草稿，重启后由用户决定是否继续。
    this.sessions = sessions.map(session => ({
      id: session.id,
      workspace: session.workspace,
      sessionKey: session.sessionKey,
      title: session.title,
      date: session.date,
      persisted: session.persisted,
      status: session.status,
      permissionMode: session.permissionMode,
      pending: ['queued', 'starting'].includes(session.status) && session.pendingSubmission
        ? this.encodeDraft(session.pendingSubmission.rawDraft || { text: session.pendingSubmission.text, attachments: [] }) : null
    }))
    this.flush()
  }

  saveSelection(key, sessions) {
    this.selectedKey = key
    // 历史会话可能刚被打开；一并保存索引，确保重启时能找到该选择。
    this.checkpoint(sessions)
  }

  recoverDrafts() {//开机重启后恢复会话间的草稿
    const result = Object.fromEntries(Object.entries(this.drafts).map(([key, value]) => [key, this.decodeDraft(value)]))
    for (const session of this.sessions) {
      if (!session.pending) continue
      const pending = this.decodeDraft(session.pending)
      const current = result[session.sessionKey]
      // 把退出时尚未执行的提交并回草稿；重复快照只恢复一次。
      // If the process died before the renderer cleared its submitted snapshot,
      // the same input may already exist as a draft. Do not restore it twice.
      if (current && current.text === pending.text && JSON.stringify(current.attachments.map(item => [item.id, item.path, item.assetId])) === JSON.stringify(pending.attachments.map(item => [item.id, item.path, item.assetId]))) continue
      result[session.sessionKey] = current?.text || current?.attachments?.length
        ? { ...current, text: [pending.text, current.text].filter(Boolean).join('\n'), attachments: [...pending.attachments, ...current.attachments] }
        : pending
    }
    return result
  }

  snapshotDrafts() {//当前草稿快照返回
    return Object.fromEntries(Object.entries(this.drafts).map(([key, value]) => [key, this.decodeDraft(value)]))
  }

  flush() {//写sessions和drafts 全量写入有点慢 有优化空间
    // 先写临时文件再原子替换，防止退出或崩溃留下半份 JSON。
    const temporary = `${this.file}.tmp`//后缀.tmp文件
    fs.writeFileSync(temporary, JSON.stringify({ version: 1, drafts: this.drafts, sessions: this.sessions, selectedKey: this.selectedKey }), 'utf8')//写入，版本为1
    fs.renameSync(temporary, this.file)
  }

  collectAssets() {
    // 清掉草稿和待恢复提交都不再引用的图片缓存。
    const used = new Set()
    const collect = draft => { for (const item of draft?.attachments || []) if (item.assetId) used.add(item.assetId) }
    Object.values(this.drafts).forEach(collect)
    this.sessions.forEach(session => collect(session.pending))
    for (const name of fs.readdirSync(this.assets)) {
      if (/^[a-f0-9]{64}$/.test(name) && !used.has(name)) fs.unlinkSync(path.join(this.assets, name))
    }
  }
}
