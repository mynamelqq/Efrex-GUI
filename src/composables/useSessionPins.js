import { ref } from 'vue'

const storageKey = 'efrex:pinned-sessions'

export function useSessionPins() {
  const pinnedSessions = ref([])
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) || '[]')
    if (Array.isArray(saved)) pinnedSessions.value = saved.filter(key => typeof key === 'string' && key)
  } catch {}

  function setSessionPinned(key, pinned) {
    if (!key || pinnedSessions.value.includes(key) === pinned) return
    pinnedSessions.value = pinned
      ? [key, ...pinnedSessions.value]
      : pinnedSessions.value.filter(item => item !== key)
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(pinnedSessions.value))
    } catch {}
  }

  return { pinnedSessions, setSessionPinned }
}
