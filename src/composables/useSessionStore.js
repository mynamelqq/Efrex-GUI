import { computed, nextTick, onScopeDispose, reactive, ref, watch } from 'vue'
import { activeStatuses, createSessionState, reduceSessionEvent } from '../session-state.js'
import { useMessageQueue } from './useMessageQueue.js'

const unreadEventTypes = new Set([
  'submitted', 'event', 'text', 'reasoning', 'step_start', 'tool_call', 'tool_result',
  'permission_request', 'question_request', 'done', 'cancelled', 'error', 'exit'
])

export function useSessionStore(api) {
  // 会话状态常驻在 Map 中，切换侧栏时不会丢失各自的草稿和滚动位置。
  const entries = reactive(new Map())
  entries.set('home', createSessionState({ sessionKey: 'home', workspace: '', id: null }))
  const selectedKey = ref('home')
  const current = computed(() => entries.get(selectedKey.value))
  const loading = reactive(new Set())//正在加载历史内容的会话 key 集合。用来显示加载状态，也避免把“加载历史”误认为“任务正在运行”。
  const pending = new Map()//事件先到、会话状态后到时，临时存放这些事件。等会话快照安装进 entries，再把事件补上。
  const signatures = new Map()//	保存每个会话上一次看到的草稿和附件内容摘要。内容没变，就不用再次安排保存
  const dirty = new Map()//草稿或附件已经变化、等待写入磁盘的会话及其最新内容。短暂延迟后会通过 IPC 调用
  const sending = reactive(new Set())//	已点击发送、但 agent:send 的 IPC 请求尚未返回的会话 key 集合。用来阻止同一会话重复提交。
  const initialized = ref(false)
  let ready = false
  let timer
  let revision = Date.now()
  let navigationSequence = 0
  let warmupTimer

  watch(selectedKey, key => {
    if (!ready || !api.saveSelection) return
    void api.saveSelection({ sessionKey: key }).catch(error => {
      entries.get(key).error = `会话选择保存失败：${error.message}`
    })
  }, { flush: 'sync' })

  // 停留在当前会话后预热，快速切换时合并请求；输入也可唤醒已回收的进程。
  watch(() => [initialized.value, selectedKey.value, !!(current.value?.draft || current.value?.attachments.length)], () => {
    clearTimeout(warmupTimer)
    const target = current.value
    if (!initialized.value || !target?.id || activeStatuses.has(target.status) || !api.warmup) return
    warmupTimer = setTimeout(() => {
      if (selectedKey.value !== target.sessionKey || activeStatuses.has(target.status)) return
      void api.warmup({ sessionKey: target.sessionKey }).catch(() => {})
    }, 200)
  })
  onScopeDispose(() => clearTimeout(warmupTimer))

  const install = snapshot => {
    const old = entries.get(snapshot.sessionKey)
    if (!old) entries.set(snapshot.sessionKey, createSessionState(snapshot))
    const target = entries.get(snapshot.sessionKey)
    if (snapshot.seq >= target.seq) {
      // IPC 快照更新运行状态，但保留 renderer 正在编辑的本地字段。
      const local = { draft: target.draft, attachments: target.attachments, queuedMessages: target.queuedMessages, answerValues: target.answerValues, autoScroll: target.autoScroll, scrollTop: target.scrollTop }
      Object.assign(target, snapshot, local)
    }
    // 新会话快照到达前先缓存的事件，在此按序补回。
    for (const event of pending.get(snapshot.sessionKey) || []) reduceSessionEvent(target, event)
    pending.delete(snapshot.sessionKey)
    return target
  }

  const onEvent = envelope => {//比较重要
    if (!envelope.sessionKey) return
    const target = entries.get(envelope.sessionKey)
    if (!target) {
      if (!pending.has(envelope.sessionKey)) pending.set(envelope.sessionKey, [])
      pending.get(envelope.sessionKey).push(envelope)
      return
    }
    // 只让真实任务进展产生未读标记，历史/元数据刷新不算新消息。
    if (reduceSessionEvent(target, envelope) && selectedKey.value !== envelope.sessionKey && unreadEventTypes.has(envelope.event.type)) target.unread = true
  }

  const flushDrafts = async () => {
    clearTimeout(timer)
    const changes = [...dirty]
    dirty.clear()
    await Promise.all(changes.map(async ([key, draft]) => {
      try { await api.saveDraft({ key, draft }) }//发给主进程让repository保存到磁盘
      catch (error) {
        entries.get(key).error = `草稿保存失败：${error.message}`
        if (!dirty.has(key) || dirty.get(key).revision <= draft.revision) dirty.set(key, draft)
      }
    }))
  }

  watch(() => [...entries].map(([key, session]) => [key, session.draft, session.attachments]), values => {//记录草稿附件变动
    if (!ready) return
    for (const [key, text, attachments] of values) {
      const serialized = JSON.stringify({ text, attachments })
      if (signatures.get(key) === serialized) continue//如果和内存里的签名一致，说明没有变化，不需要保存
      signatures.set(key, serialized)
      dirty.set(key, { text, attachments: JSON.parse(JSON.stringify(attachments)), revision: ++revision })
    }
    clearTimeout(timer)
    // 短暂合并连续输入，减少磁盘写入；退出时仍可显式立即 flush。
    timer = setTimeout(() => { void flushDrafts() }, 200)
  }, { deep: true, flush: 'sync' })

  const initialize = async () => {
    const snapshot = await api.snapshot()
    snapshot.sessions.forEach(install)
    for (const [key, saved] of Object.entries(snapshot.drafts)) {
      const target = entries.get(key)
      if (!target) continue
      target.draft = saved.text || ''
      target.attachments = saved.attachments || []
      revision = Math.max(revision, saved.revision || 0)
    }
    for (const [key, target] of entries) signatures.set(key, JSON.stringify({ text: target.draft, attachments: target.attachments }))
    ready = true
    initialized.value = true
    return snapshot.focus
  }

  const create = async workspace => {
    const navigation = ++navigationSequence
    const target = install(await api.create({ workspace }))
    if (navigation === navigationSequence) selectedKey.value = target.sessionKey
    return target
  }

  const select = async metadata => {
    navigationSequence++
    const key = metadata.sessionKey
    if (!key) throw new Error('会话索引缺失，请刷新历史')
    if (!entries.has(key)) install(createSessionState(metadata))
    selectedKey.value = key
    const target = entries.get(key)
    target.unread = false
    if (target.loaded) return
    loading.add(key)
    try { install(await api.load({ sessionKey: key })) }
    catch (error) { target.error = error.message }
    finally { loading.delete(key) }
  }

  const dispatch = async (target, payload, rawDraft = { text: target.draft, attachments: target.attachments }, consumeDraft = true) => {
    if (activeStatuses.has(target.status) || sending.has(target.sessionKey)) return false
    if (rawDraft.attachments.some(item => item.needsReauthorize || item.missing)) {
      target.error = '请重新选择失效的附件，或移除后发送'
      return false
    }
    const draftText = rawDraft.text
    const attachmentIds = new Set(rawDraft.attachments.map(item => item.id))
    // 保存提交时的草稿快照；发送成功后只清除这次提交的内容。
    rawDraft = JSON.parse(JSON.stringify(rawDraft))
    sending.add(target.sessionKey)
    target.error = ''
    try {
      // IPC 只接收普通数据，避免组件附带的响应式附件触发克隆错误。
      const request = JSON.parse(JSON.stringify({
        text: payload.text,
        attachments: payload.attachments,
        images: payload.images,
        displayImages: payload.displayImages,
        sessionKey: target.sessionKey,
        submissionId: crypto.randomUUID(),
        rawDraft
      }))
      await api.send(request)
      if (consumeDraft) {
        if (target.draft === draftText) target.draft = ''
        target.attachments = target.attachments.filter(item => !attachmentIds.has(item.id))
      }
      await nextTick()
      await flushDrafts()
      return true
    } catch (error) { target.error = error.message; return false }
    finally { sending.delete(target.sessionKey) }
  }

  const { send, sendQueuedNow, removeQueuedMessage, editQueuedMessage } = useMessageQueue({ api, entries, sending, dispatch })

  const slot = field => computed({ get: () => current.value[field], set: value => { current.value[field] = value } })
  return {
    entries, selectedKey, current, initialized, initialize, onEvent, install, create, select, send, sendQueuedNow, removeQueuedMessage, editQueuedMessage, flushDrafts, slot,
    busy: computed(() => activeStatuses.has(current.value.status) || sending.has(selectedKey.value)),
    sessionLoading: computed(() => loading.has(selectedKey.value)),
    sessions: computed(() => [...entries.values()].filter(session => session.workspace && (session.title || session.draft || session.attachments.length)).map(session => ({ ...session, title: session.title || session.draft.split('\n')[0].slice(0, 80) || '新任务' })))
  }
}
