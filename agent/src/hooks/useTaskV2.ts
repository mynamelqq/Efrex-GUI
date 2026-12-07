import { type FSWatcher, watch } from 'node:fs'
import { createSignal } from '../utils/signal.js'
import type { Task } from '../utils/tasks.js'
import {
  getTaskListId,
  getTasksDir,
  isTodoV2Enabled,
  listTasks,
  onTasksUpdated,
  resetTaskList,
} from '../utils/tasks.js'

const HIDE_DELAY_MS = 5000
const DEBOUNCE_MS = 50
const FALLBACK_POLL_MS = 5000 // fs.watch 错过事件时的回退

export type TaskV2Snapshot = {
  id: string
  subject: string
  activeForm?: string
  status: Task['status']
  blockedBy: string[]
}

function byIdAsc(a: Task, b: Task): number {
  const aId = Number(a.id)
  const bId = Number(b.id)
  return Number.isNaN(aId) || Number.isNaN(bId)
    ? a.id.localeCompare(b.id)
    : aId - bId
}

export function toTaskV2Snapshots(tasks: Task[] | undefined): TaskV2Snapshot[] {
  if (!tasks?.length) return []
  return [...tasks]
    .sort(byIdAsc)
    .map(task => ({
      id: task.id,
      subject: task.subject,
      activeForm: task.activeForm,
      status: task.status,
      blockedBy: task.blockedBy,
    }))
}

/**
 * TodoV2 任务列表的单例存储。拥有文件观察器、计时器和缓存的任务列表。
 * 当任务全部完成后，保留 HIDE_DELAY_MS 毫秒以便展示最终划掉状态，随后重置任务列表并隐藏。
 */
export class TasksV2Store {
  /** Stable array reference; replaced only on fetch. undefined until started. */
  #tasks: Task[] | undefined = undefined
  #hidden = false
  #watcher: FSWatcher | null = null
  #watchedDir: string | null = null
  #lastTaskListId: string | null = null
  #hideTimer: ReturnType<typeof setTimeout> | null = null
  #debounceTimer: ReturnType<typeof setTimeout> | null = null
  #pollTimer: ReturnType<typeof setTimeout> | null = null
  #unsubscribeTasksUpdated: (() => void) | null = null
  #changed = createSignal()
  #subscriberCount = 0
  #started = false

  getSnapshot = (): Task[] | undefined => {
    return this.#hidden ? undefined : this.#tasks
  }

  subscribe = (fn: () => void): (() => void) => {
    const unsubscribe = this.#changed.subscribe(fn)
    this.#subscriberCount++
    if (!this.#started) {
      this.#started = true
      this.#unsubscribeTasksUpdated = onTasksUpdated(this.#debouncedFetch)
      void this.#fetch()
    }
    let unsubscribed = false
    return () => {
      if (unsubscribed) return
      unsubscribed = true
      unsubscribe()
      this.#subscriberCount--
      if (this.#subscriberCount === 0) this.#stop()
    }
  }

  refresh = (): void => {
    if (!this.#started) return
    if (this.#debounceTimer) {
      clearTimeout(this.#debounceTimer)
      this.#debounceTimer = null
    }
    void this.#fetch()
  }

  #notify(): void {
    this.#changed.emit()
  }

  /**
   * 将文件观察器指向当前任务目录；当会话或团队切换导致 taskListId 变化时自动切换。
   */
  #rewatch(dir: string): void {
    if (dir === this.#watchedDir && this.#watcher !== null) return
    this.#watcher?.close()
    this.#watcher = null
    this.#watchedDir = dir
    try {
      this.#watcher = watch(dir, this.#debouncedFetch)
      this.#watcher.unref()
    } catch {
      // 任务目录在首次创建任务前可能尚不存在，依赖 onTasksUpdated 和兜底轮询。
    }
  }

  #debouncedFetch = (): void => {
    if (this.#debounceTimer) clearTimeout(this.#debounceTimer)
    this.#debounceTimer = setTimeout(() => void this.#fetch(), DEBOUNCE_MS)
    this.#debounceTimer.unref()
  }

  #fetch = async (): Promise<void> => {
    const taskListId = getTaskListId()
    if (taskListId !== this.#lastTaskListId) {
      this.#lastTaskListId = taskListId
      this.#hidden = false
      this.#clearHideTimer()
    }

    this.#rewatch(getTasksDir(taskListId))
    const current = (await listTasks(taskListId)).filter(
      t => !t.metadata?._internal,
    )
    this.#tasks = current

    const hasIncomplete = current.some(t => t.status !== 'completed')

    if (hasIncomplete || current.length === 0) {
      this.#hidden = current.length === 0
      this.#clearHideTimer()
    } else if (this.#hideTimer === null && !this.#hidden) {
      // 所有任务都已完成，延迟清空并隐藏
      this.#hideTimer = setTimeout(
        this.#onHideTimerFired.bind(this, taskListId),
        HIDE_DELAY_MS,
      )
      this.#hideTimer.unref()
    }

    this.#notify()

    if (this.#pollTimer) {
      clearTimeout(this.#pollTimer)
      this.#pollTimer = null
    }
    if (hasIncomplete) {
      this.#pollTimer = setTimeout(this.#debouncedFetch, FALLBACK_POLL_MS)
      this.#pollTimer.unref()
    }
  }

  #onHideTimerFired(scheduledForTaskListId: string): void {
    this.#hideTimer = null
    const currentId = getTaskListId()
    if (currentId !== scheduledForTaskListId) return
    void listTasks(currentId).then(async tasksToCheck => {
      const visible = tasksToCheck.filter(t => !t.metadata?._internal)
      const allStillCompleted =
        visible.length > 0 && visible.every(t => t.status === 'completed')
      if (allStillCompleted) {
        await resetTaskList(currentId)
        this.#tasks = []
        this.#hidden = true
      }
      this.#notify()
    })
  }

  #clearHideTimer(): void {
    if (this.#hideTimer) {
      clearTimeout(this.#hideTimer)
      this.#hideTimer = null
    }
  }

  #stop(): void {
    this.#watcher?.close()
    this.#watcher = null
    this.#watchedDir = null
    this.#unsubscribeTasksUpdated?.()
    this.#unsubscribeTasksUpdated = null
    this.#clearHideTimer()
    if (this.#debounceTimer) clearTimeout(this.#debounceTimer)
    if (this.#pollTimer) clearTimeout(this.#pollTimer)
    this.#debounceTimer = null
    this.#pollTimer = null
    this.#started = false
  }
}

let _store: TasksV2Store | null = null
export function getTasksV2Store(): TasksV2Store {
  return (_store ??= new TasksV2Store())
}

/**
 * 订阅 TodoV2 任务列表变化，返回取消订阅函数；仅在快照变化时回调。
 */
export function subscribeTasksV2(
  onChange: (tasks: TaskV2Snapshot[]) => void,
): () => void {
  if (!isTodoV2Enabled()) return () => {}
  const store = getTasksV2Store()
  let lastSerialized = ''
  return store.subscribe(() => {
    const next = toTaskV2Snapshots(store.getSnapshot())
    const serialized = JSON.stringify(next)
    if (serialized === lastSerialized) return
    lastSerialized = serialized
    onChange(next)
  })
}

export function refreshTasksV2(): void {
  if (!isTodoV2Enabled()) return
  getTasksV2Store().refresh()
}
