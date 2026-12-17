import { reactive, watch } from 'vue'
import { activeStatuses } from '../session-state.js'

export function useMessageQueue({ api, entries, sending, dispatch }) {
  const processing = reactive(new Set())
  const interrupting = reactive(new Set())
  const failed = reactive(new Set())
  const isBusy = target => activeStatuses.has(target.status) || sending.has(target.sessionKey)

  const processNext = async target => {
    const key = target.sessionKey
    if (isBusy(target) || target.status !== 'idle' || processing.has(key) || interrupting.has(key) || failed.has(key)) return
    const item = target.queuedMessages[0]
    if (!item) return
    processing.add(key)
    try {
      if (await dispatch(target, item.payload, item.rawDraft, false)) {
        target.queuedMessages = target.queuedMessages.filter(message => message.id !== item.id)
      } else failed.add(key)
    } finally { processing.delete(key) }
  }

  // 监听所有会话，切换侧栏后后台会话仍会继续发送。
  watch(() => [...entries.values()].map(target => [target.status, target.queuedMessages.length, sending.has(target.sessionKey), processing.has(target.sessionKey), interrupting.has(target.sessionKey)]), () => {
    for (const target of entries.values()) void processNext(target)
  })

  const send = async (target, payload) => {
    if (!payload.text?.trim() && !payload.attachments?.length && !payload.images?.length && !payload.skills?.length) return false
    if (target.attachments.some(item => item.needsReauthorize || item.missing)) {
      target.error = '请重新选择失效的附件，或移除后发送'
      return false
    }
    if (!isBusy(target) && !processing.has(target.sessionKey) && !target.queuedMessages.length) return dispatch(target, payload)
    const item = {
      id: crypto.randomUUID(),
      payload: {
        text: payload.text,
        attachments: payload.attachments && [...payload.attachments],
        images: payload.images?.map(image => ({ ...image })),
        skills: payload.skills && [...payload.skills]
      },
      rawDraft: { text: target.draft, attachments: target.attachments.map(item => ({ ...item })) }
    }
    target.queuedMessages.push(item)
    target.draft = ''
    target.attachments = []
    return true
  }

  const sendQueuedNow = async (target, id) => {
    const key = target.sessionKey
    if (interrupting.has(key) || processing.has(key)) return
    const item = target.queuedMessages.find(message => message.id === id)
    if (!item) return
    interrupting.add(key)
    failed.delete(key)
    target.queuedMessages = [item, ...target.queuedMessages.filter(message => message.id !== id)]
    try {
      if (sending.has(key)) await new Promise(resolve => {
        const stop = watch(() => sending.has(key), busy => {
          if (!busy) {
            stop()
            resolve()
          }
        })
      })
      // cancel 的应答可能早于 cancelled 事件；processNext 仍会等待会话空闲。
      if (activeStatuses.has(target.status)) await api.cancel({ sessionKey: key, runId: target.runId })
      else if (!sending.has(key)) target.status = 'idle'
    } catch (error) {
      // 点击瞬间本轮也可能自然结束，此时仍可继续发送选中的条目。
      if (target.status !== 'idle') {
        target.error = error.message
        failed.add(key)
      }
    } finally { interrupting.delete(key) }
    await processNext(target)
  }

  const removeQueuedMessage = (target, id) => {
    const key = target.sessionKey
    // 已交给 IPC 的条目不能再当作待发送消息撤销。
    if (processing.has(key) && target.queuedMessages[0]?.id === id) return null
    const item = target.queuedMessages.find(message => message.id === id)
    if (!item) return null
    if (target.queuedMessages[0]?.id === id) failed.delete(key)
    target.queuedMessages = target.queuedMessages.filter(message => message.id !== id)
    return item
  }

  const editQueuedMessage = (target, id) => {
    const item = removeQueuedMessage(target, id)
    if (!item) return false
    const draft = item.rawDraft
    target.draft = draft.text
    target.attachments = draft.attachments
    return true
  }

  return { send, sendQueuedNow, removeQueuedMessage, editQueuedMessage }
}
