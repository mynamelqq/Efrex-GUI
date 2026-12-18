import { computed, nextTick, onScopeDispose, reactive, ref, watch } from 'vue'
import { activeStatuses, createSessionState, reduceSessionEvent } from '../session-state.js'
import { useMessageQueue } from './useMessageQueue.js'
import { useDraftPersistence } from './useDraftPersistence.js'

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
  const drafts = useDraftPersistence(api)
  const { flushDrafts } = drafts
  drafts.track(entries.get('home'))
  const sending = reactive(new Set())//	已点击发送、但 agent:send 的 IPC 请求尚未返回的会话 key 集合。用来阻止同一会话重复提交。
  const permissionChanges = reactive(new Set())
  const bypassRequest = ref(null)
  const decideBypass = allowed => {
    const request = bypassRequest.value
    bypassRequest.value = null
    request?.resolve(allowed === true && request.sessionKey === selectedKey.value)
  }
  onScopeDispose(() => decideBypass(false))
  const initialized = ref(false)
  let ready = false
  let navigationSequence = 0
  let warmupTimer

  watch(selectedKey, key => {
    decideBypass(false)
    if (!ready || !api.saveSelection) return
    void api.saveSelection({ sessionKey: key }).catch(error => {
      if (entries.has(key)) entries.get(key).error = `会话选择保存失败：${error.message}`
    })
  }, { flush: 'sync' })

  // 停留在当前会话后预热，快速切换时合并请求；输入也可唤醒已回收的进程。
  watch([initialized, selectedKey, () => !!(current.value?.draft || current.value?.attachments.length)], () => {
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
    if (!old) drafts.track(target)
    if (snapshot.seq >= target.seq) {
      // IPC 快照更新运行状态，但保留 renderer 正在编辑的本地字段。
      const local = { draft: target.draft, attachments: target.attachments, queuedMessages: target.queuedMessages, answerValues: target.answerValues, autoScroll: target.autoScroll, scrollTop: target.scrollTop }
      Object.assign(target, { ...snapshot, ...local })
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

  const setPermissionMode = async (mode, target = current.value) => {
    if (!target.id && target.sessionKey === 'home' && ['default', 'plan'].includes(mode)) {
      target.permissionMode = mode
      return
    }
    const key = target.sessionKey
    if (!target.id || loading.has(key) || permissionChanges.has(key) || mode === target.permissionMode) return
    permissionChanges.add(key)
    if (target.error?.startsWith('权限切换失败：')) target.error = ''
    try {
      // 仅由主进程的 permission_mode 事件更新显示，取消或失败时保留原模式。
      const request = await api.setPermissionMode({ sessionKey: key, mode })
      if (mode === 'bypassPermissions' && request?.requestId) {
        const allowed = selectedKey.value === key && await new Promise(resolve => {
          bypassRequest.value = { workspace: request.workspace, sessionKey: key, resolve }
        })
        await api.confirmBypass({ sessionKey: key, requestId: request.requestId, allowed })
      }
    } catch (error) {
      target.error = `权限切换失败：${error.message}`
    } finally {
      permissionChanges.delete(key)
    }
  }

  const initialize = async () => {
    const snapshot = await api.snapshot()
    snapshot.sessions.forEach(install)
    drafts.restore(entries, snapshot.drafts)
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
    try {
      const snapshot = await api.load({ sessionKey: key })
      if (entries.get(key) === target) install(snapshot)
    }
    catch (error) { target.error = error.message }
    finally { loading.delete(key) }
  }

  const forget = key => {
    if (selectedKey.value === key) selectedKey.value = 'home'
    drafts.untrack(key)
    pending.delete(key)
    entries.delete(key)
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
    sending.add(target.sessionKey)
    target.error = ''
    try {
      // IPC 只接收普通数据，避免组件附带的响应式附件触发克隆错误。
      const request = {
        text: payload.text,
        attachments: payload.attachments && [...payload.attachments],
        images: payload.images?.map(image => ({ ...image })),
        skills: payload.skills && [...payload.skills],
        sessionKey: target.sessionKey,
        submissionId: crypto.randomUUID(),
        rawDraft: { text: draftText, attachments: rawDraft.attachments.map(drafts.serializeAttachment) }
      }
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
    forget, setPermissionMode, bypassRequest, decideBypass,
    changingPermissionMode: computed(() => permissionChanges.has(selectedKey.value)),
    busy: computed(() => activeStatuses.has(current.value.status) || sending.has(selectedKey.value)),
    sessionLoading: computed(() => loading.has(selectedKey.value)),
    // 侧栏只订阅列表实际用到的字段，滚动、流式序号和输入不触发重新排序。
    sessions: computed(() => [...entries.values()]
      .filter(session => session.workspace && (session.title || session.draft || session.attachments.length))
      .map(session => ({
        id: session.id, sessionKey: session.sessionKey, workspace: session.workspace,
        title: session.title || session.draft.split('\n')[0].slice(0, 80) || '新任务',
        date: session.date, status: session.status, persisted: session.persisted,
        runId: session.runId, unread: session.unread
      })))
  }
}
