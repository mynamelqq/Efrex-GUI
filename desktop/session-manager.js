import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import path from 'node:path'
import { createWorkerTransport } from './worker-transport.js'
import { activeStatuses, createSessionState, isUnstartedSession, reduceSessionEvent } from '../src/session-state.js'
import { latestSessionDate } from '../src/session-order.js'
import { compactInstructions } from '../src/compact-command.js'

export function canonicalWorkspace(workspace) {
  return realpathSync.native(path.resolve(workspace))
}

// 工作目录和会话 ID 一起构成唯一标识，避免不同项目的同名会话互相覆盖。
export function sessionKey(workspace, id) {
  const resolved = canonicalWorkspace(workspace)
  return JSON.stringify([process.platform === 'win32' ? resolved.toLowerCase() : resolved, id])
}

export class SessionProcessManager {
  // 保留短暂离开后的会话进程，减少冷启动；满载时仍优先回收空闲进程。
  constructor({ loadHistory, transport = createWorkerTransport, maxWorkers = 6, idleMs = 10 * 60 * 1000, onChange = () => {} } = {}) {
    this.sessions = new Map()
    this.deleting = new Set()
    this.workers = new Map()
    this.subscribers = new Set()
    this.submissions = new Map()
    this.queue = []
    this.loads = new Map()
    this.warmupTarget = null
    this.loadHistory = loadHistory
    this.transport = transport
    this.maxWorkers = maxWorkers
    this.idleMs = idleMs
    this.onChange = onChange
    this.closing = false
    this.draining = false
  }

  async currentPlanPath(key) {
    const worker = this.workers.get(key)
    if (!worker?.initialized || worker.retiring) return
    return (await worker.transport.command('plan_path')).planPath
  }

  create(workspace, id = randomUUID(), persisted = false) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('无效的会话 ID')
    const key = sessionKey(workspace, id)
    if (!this.sessions.has(key)) this.sessions.set(key, createSessionState({ id, sessionKey: key, workspace: canonicalWorkspace(workspace), title: '', date: '', persisted }))
    return this.sessions.get(key)
  }

  openDraft(workspace, hasDraft = () => false) {
    const resolved = canonicalWorkspace(workspace)
    const workspaceIdentity = value => process.platform === 'win32' ? value.toLowerCase() : value
    const candidates = [...this.sessions.values()].filter(session =>
      workspaceIdentity(session.workspace) === workspaceIdentity(resolved)
      && isUnstartedSession(session)
    )
    candidates.sort((left, right) => Number(hasDraft(right.sessionKey)) - Number(hasDraft(left.sessionKey)) || Date.parse(right.date || 0) - Date.parse(left.date || 0))
    return candidates[0] || this.create(resolved)
  }

  registerHistory(metadata) {
    const session = this.create(metadata.workspace, metadata.id, true)
    session.persisted = true
    // 浏览历史不能刷新活跃度；只有本次运行产生的事件才优先更新日期。
    const date = session.hasRuntimeActivity ? latestSessionDate(session.date, metadata.date) : metadata.date
    const title = session.title || metadata.title
    if (session.date !== date || session.title !== title) this.emit(session, { type: 'metadata', date, title })
    return session
  }

  get(key) {
    const session = this.sessions.get(key)
    if (!session) throw new Error('会话不存在，请重新打开')
    return session
  }

  subscribe(callback) {
    this.subscribers.add(callback)
    return () => this.subscribers.delete(callback)
  }

  emit(session, event, runId = session.runId) {
    // 每个会话独立递增序号，让 renderer 丢弃重复或过期事件。
    if (event.type === 'submitted' || (activeStatuses.has(session.status) && ['done', 'cancelled', 'error', 'exit', 'permission_request',
       'question_request'].includes(event.type))) {
      event = { ...event, date: event.date || new Date().toISOString() }
      session.hasRuntimeActivity = true
    }
    const envelope = { sessionKey: session.sessionKey, runId, seq: session.seq + 1, event }
    reduceSessionEvent(session, envelope)
    for (const callback of this.subscribers) callback(envelope)
    this.onChange(session, event)
  }

  snapshot({ lazy = false } = {}) {
    return structuredClone(Array.from(this.sessions.values(), session => {
      const { pendingSubmission, ...view } = session
      // 重载时运行中的会话需要完整上下文，其余会话在打开时再取正文。
      if (lazy && !activeStatuses.has(session.status) && session.messages.length) {
        view.messages = []
        view.tasks = []
        view.loaded = false
      }
      return view
    }))
  }

  async load(key) {
    await this.ensureLoaded(key)
    const { pendingSubmission, ...view } = this.get(key)
    return structuredClone(view)
  }

  async ensureLoaded(key) {
    const session = this.get(key)
    if (session.loaded) return
    if (!this.loads.has(key)) {
      // 合并同一会话并发的历史读取，避免重复读磁盘和重复发事件。
      const promise = (async () => {
        if (session.persisted) {
          const result = await this.loadHistory(session)//读历史记录
          this.emit(session, { type: 'history_loaded', ...result })
        } else this.emit(session, { type: 'history_loaded', messages: [] })
      })().finally(() => this.loads.delete(key))
      this.loads.set(key, promise)
    }
    await this.loads.get(key)
  }

  async remove(key, deleteTranscript) {
    const session = this.get(key)
    if (activeStatuses.has(session.status)) throw new Error('请先结束当前任务')
    if (this.deleting.has(key)) throw new Error('会话正在删除')
    this.deleting.add(key)
    if (this.warmupTarget === key) this.warmupTarget = null
    try {
      await this.loads.get(key)?.catch(() => {})
      await this.retire(key)
      if (session.persisted) await deleteTranscript(session.workspace, session.id)
      this.sessions.delete(key)
      for (const [id, submission] of this.submissions) {
        if (submission.sessionKey === key) this.submissions.delete(id)
      }
    } finally {
      this.deleting.delete(key)
    }
  }

  async send(key, payload) {
    if (this.closing) throw new Error('应用正在退出')
    if (typeof payload.submissionId !== 'string' || !payload.submissionId) throw new Error('缺少提交 ID')
    const duplicate = this.submissions.get(payload.submissionId)
    // renderer 重试同一个提交时返回原结果，不重复执行任务。
    if (duplicate) {
      if (duplicate.sessionKey !== key) throw new Error('提交 ID 已被其他会话使用')
      return duplicate
    }
    const session = this.get(key)
    await this.ensureLoaded(key)
    if (this.deleting.has(key) || !this.sessions.has(key)) throw new Error('会话正在删除')
    const accepted = this.submissions.get(payload.submissionId)
    if (accepted) {
      if (accepted.sessionKey !== key) throw new Error('提交 ID 已被其他会话使用')
      return accepted
    }
    if (activeStatuses.has(session.status)) throw new Error('当前会话正在执行或排队')
    const instructions = compactInstructions(payload.text)
    if (instructions !== null && !session.messages.length) throw new Error('暂无可压缩的上下文')
    if (instructions !== null && (payload.attachments?.length || payload.images?.length)) throw new Error('压缩命令不接收附件')
    const result = { sessionKey: key, runId: randomUUID(), submissionId: payload.submissionId }
    this.submissions.set(payload.submissionId, result)
    const startedAt = Date.now()
    const { text, attachments, images, skills, rawDraft } = payload
    session.pendingSubmission = {
      text, startedAt, instructions,
      attachments: attachments?.slice(),
      images: images?.map(image => ({ ...image })),
      skills: skills?.slice(),
      rawDraft: rawDraft && { text: rawDraft.text, attachments: rawDraft.attachments?.map(item => ({ ...item })) }
    }
    session.runId = result.runId
    this.emit(session, { type: 'submitted', manualCompact: instructions !== null, text: payload.text, attachments: payload.attachments, skills: payload.skills, displayImages: payload.displayImages, date: new Date(startedAt).toISOString() })
    this.queue.push(key)
    void this.drain()
    return result
  }

  async drain() {
    if (this.draining || this.closing) return
    this.draining = true//调度中，避免并发
    try {
      while (this.queue.length && !this.closing) {//循环 如果还有队列 
        const key = this.queue[0]
        const session = this.get(key)
        if (session.status !== 'queued') { //不是排队状态
          this.queue.shift(); 
          continue 
        }
        if (this.workers.get(key)?.retiring) {//如果这个会话的worker正在退出，等待它退出再继续
          await this.workers.get(key).retiring
          continue
        }
        if (!this.workers.has(key) && this.workers.size >= this.maxWorkers) {//如果没有worker并且已经达到最大worker数
          // 满载时回收空闲 worker；若全在工作，队首任务留在 FIFO 队列等待。
          const idle = [...this.workers.keys()].find(candidate => !activeStatuses.has(this.get(candidate).status))
          if (!idle) break
          await this.retire(idle)
          continue
        }
        this.queue.shift()
        this.emit(session, { type: 'status', status: 'starting' })
        void this.launch(session)
      }
    } finally { this.draining = false }
  }

  scheduleIdle(session, handle) {
    clearTimeout(handle.idleTimer)
    handle.idleTimer = setTimeout(() => {
      if (!activeStatuses.has(session.status)) void this.retire(session.sessionKey).then(() => this.drain())
    }, this.idleMs)
    handle.idleTimer.unref?.()
  }

  createWorker(session, speculative = false) {
    const key = session.sessionKey
    const handle = { transport: null, idleTimer: null, initialized: false, initialization: null, speculative }
    this.workers.set(key, handle)
    try {
      handle.transport = this.transport(session, event => {
        if (this.workers.get(key) !== handle || handle.retiring || (event.runId && event.runId !== session.runId)) return
        if (event.type === 'session_active') session.persisted = true
        this.emit(session, event)
        if (event.type === 'permission_request' || event.type === 'question_request') this.emit(session, { type: 'status', status: 'waiting' })
        if (['permission_resolved', 'question_resolved'].includes(event.type) && activeStatuses.has(session.status)) this.emit(session, { type: 'status', status: session.permissionQueue.length || session.question ? 'waiting' : 'running' })
        if (['done', 'cancelled', 'error'].includes(event.type)) {
          session.pendingSubmission = null
          this.scheduleIdle(session, handle)
          void this.drain()
        }
      }, error => {
        if (this.workers.get(key) !== handle) return
        clearTimeout(handle.idleTimer)
        this.workers.delete(key)
        // 预热失败不把尚未发送的草稿标为任务失败，发送时可重新启动。
        if (!handle.speculative || activeStatuses.has(session.status)) this.emit(session, { type: 'exit', message: error.message })
        void this.drain()
      })
      return handle
    } catch (error) {
      this.workers.delete(key)
      throw error
    }
  }

  initializeWorker(session, handle) {
    // 发送与预热共享初始化，避免重复恢复历史或在恢复中发送。
    if (!handle.initialization) handle.initialization = (async () => {
      await handle.transport.ready
      if (this.closing || handle.retiring || this.workers.get(session.sessionKey) !== handle) throw new Error('Agent 已停止')
      await handle.transport.command('initialize', { sessionId: session.id, resume: session.persisted })
      handle.initialized = true
    })()
    return handle.initialization
  }

  async warmup(key) {
    if (this.deleting.has(key)) return false
    this.warmupTarget = key
    if (this.closing) return false
    const session = this.get(key)
    let handle
    try {
      await this.ensureLoaded(key)
      if (this.closing || this.warmupTarget !== key || activeStatuses.has(session.status) || this.queue.length) return false
      // 只为最近打开的会话保留一个预热进程，正式任务始终优先。
      const obsolete = [...this.workers].filter(([candidate, worker]) =>
        candidate !== key && worker.speculative && !activeStatuses.has(this.get(candidate).status)
      )
      await Promise.all(obsolete.map(([candidate]) => this.retire(candidate)))
      if (this.closing || this.warmupTarget !== key || activeStatuses.has(session.status) || this.queue.length) return false
      handle = this.workers.get(key)
      if (handle?.retiring || (!handle && this.workers.size >= this.maxWorkers)) return false
      handle ||= this.createWorker(session, true)
      await this.initializeWorker(session, handle)
      if (handle.retiring || this.workers.get(key) !== handle) return false
      if (!activeStatuses.has(session.status)) this.scheduleIdle(session, handle)
      return true
    } catch {
      if (handle?.speculative && !activeStatuses.has(session.status) && this.workers.get(key) === handle) await this.retire(key)
      return false
    }
  }

  async launch(session) {
    const key = session.sessionKey
    const runId = session.runId
    try {
      const handle = this.workers.get(key) || this.createWorker(session)
      handle.speculative = false
      clearTimeout(handle.idleTimer)
      await this.initializeWorker(session, handle)
      if (session.runId !== runId || session.status !== 'starting') return
      await handle.transport.command('set_permission_mode', { mode: session.permissionMode })
      if (session.runId !== runId || session.status !== 'starting') return
      this.emit(session, { type: 'status', status: 'running' })
      const { text, attachments, images, skills, startedAt, instructions } = session.pendingSubmission
      session.pendingSubmission = null
      await handle.transport.command('send', { text, attachments, images, skills, startedAt, runId, compactInstructions: instructions })
    } catch (error) {
      if (session.runId !== runId || !activeStatuses.has(session.status)) return
      this.emit(session, { type: 'error', message: error.message })
      await this.retire(key)
      void this.drain()
    }
  }

  async cancel(key, runId) {
    const session = this.get(key)
    if (session.runId !== runId || !activeStatuses.has(session.status)) throw new Error('任务状态已变化')
    if (session.status === 'queued' || session.status === 'starting') {
      // 尚未送入模型的任务可直接从队列移除，无需通知 worker。
      this.queue = this.queue.filter(candidate => candidate !== key)
      this.emit(session, { type: 'cancelled' })
      session.pendingSubmission = null
      await this.retire(key)
      void this.drain()
    } else await this.workers.get(key).transport.command('cancel', { runId })
  }

  async reply(key, runId, type, payload) {
    const session = this.get(key)
    if (session.runId !== runId || !activeStatuses.has(session.status)) throw new Error('请求已失效')
    const exists = type === 'permission' ? session.permissionQueue.some(item => item.id === payload.id) : session.questionQueue.some(item => item.id === payload.id)
    // 同时校验运行 ID 和请求 ID，避免旧弹窗答复误发给后续任务。
    if (!exists) throw new Error('请求已处理或失效')
    await this.workers.get(key).transport.command(type, { ...payload, runId })
    if (session.runId !== runId || !activeStatuses.has(session.status)) return
    this.emit(session, { type: type === 'permission' ? 'permission_resolved' : 'question_resolved', id: payload.id })
    this.emit(session, { type: 'status', status: session.permissionQueue.length || session.question ? 'waiting' : 'running' })
  }

  async manageMcp(key, name, action) {
    const session = this.get(key)
    if (activeStatuses.has(session.status) || !await this.warmup(key)) throw new Error('会话正忙')
    const worker = this.workers.get(key)
    if (!worker?.initialized || worker.retiring || activeStatuses.has(session.status)) throw new Error('会话正忙')
    await worker.transport.command('mcp_action', { name, action })
  }

  async setPermissionMode(key, mode) {
    const session = this.get(key)
    const worker = this.workers.get(key)
    if (worker?.initialized) await worker.transport.command('set_permission_mode', { mode })
    this.emit(session, { type: 'permission_mode', mode })
  }

  async retire(key) {
    const handle = this.workers.get(key)
    if (!handle) return
    if (handle.retiring) return handle.retiring
    clearTimeout(handle.idleTimer)
    // 进程树完全退出前保留并发名额，避免短时间内启动超过上限。
    handle.retiring = (async () => {
      await handle.transport?.stop()
      if (this.workers.get(key) === handle) this.workers.delete(key)
    })()
    await handle.retiring
  }

  async shutdown() {
    this.closing = true
    this.queue = []
    await Promise.allSettled([...this.workers.values()].map(async handle => {
      let timer
      try {
        await Promise.race([handle.transport.command('shutdown'), new Promise(resolve => { timer = setTimeout(resolve, 5000) })])
      } finally { clearTimeout(timer) }
    }))
    await Promise.allSettled([...this.workers.keys()].map(key => this.retire(key)))
  }
}
