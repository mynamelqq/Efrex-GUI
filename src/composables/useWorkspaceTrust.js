import { onScopeDispose, ref } from 'vue'

export function useWorkspaceTrust(api) {
  const request = ref(null)
  const saving = ref(false)
  const error = ref('')
  let resolveRequest
  let queue = Promise.resolve()
  let disposed = false

  const finish = allowed => {
    request.value = null
    resolveRequest?.(allowed)
    resolveRequest = null
  }

  const decide = async allowed => {
    if (saving.value) return
    if (!allowed) return finish(false)
    saving.value = true
    try {
      await api.trustWorkspace(request.value.workspace)
      finish(true)
    } catch (cause) { error.value = cause.message }
    finally { saving.value = false }
  }

  const ensureTrusted = workspace => {
    const result = queue.then(async () => {
      if (disposed) return false
      const status = await api.workspaceTrustStatus(workspace)
      if (disposed) return false
      if (status.trusted) return true
      error.value = ''
      return new Promise(resolve => {
        resolveRequest = resolve
        request.value = status
      })
    })
    queue = result.catch(() => {})
    return result
  }

  onScopeDispose(() => {
    disposed = true
    finish(false)
  })
  return { request, saving, error, decide, ensureTrusted }
}
