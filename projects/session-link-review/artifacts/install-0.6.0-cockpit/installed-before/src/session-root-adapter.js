// Ordinary root-session host boundary. No prompt, resolveAgent or subagent calls.
export function rootError(code, status = 400, message = code) {
  return Object.assign(new Error(message), {code, status})
}

export function createSessionRootAdapter({lookup, timeoutMs = 30000} = {}) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw rootError('INVALID_TIMEOUT')
  function controller(method) {
    let service
    try { service = lookup?.('sessionController') } catch { /* unavailable */ }
    if (typeof service?.[method] !== 'function') throw rootError('HOST_UNAVAILABLE', 503)
    return service
  }
  async function bounded(fn, signal) {
    signal?.throwIfAborted()
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(rootError('HOST_OUTCOME_UNKNOWN',504)), timeoutMs)
    const combined = signal ? AbortSignal.any([signal, deadline.signal]) : deadline.signal
    let onAbort
    try {
      return await Promise.race([
        fn(combined),
        new Promise((_, reject) => {
          onAbort = () => reject(rootError('HOST_OUTCOME_UNKNOWN', 504))
          combined.addEventListener('abort', onAbort, {once:true})
          if (combined.aborted) onAbort()
        }),
      ])
    } finally { clearTimeout(timer); if (onAbort) combined.removeEventListener('abort', onAbort) }
  }
  return {
    available() {
      try { controller('create'); controller('inspect'); controller('selectModel'); return true }
      catch { return false }
    },
    inspect(sessionId, {signal} = {}) {
      const service = controller('inspect')
      return bounded(s => service.inspect(sessionId, s), signal)
    },
    create(input, {signal} = {}) {
      const service = controller('create')
      // create() has no AbortSignal parameter; cancellation only ends our wait.
      return bounded(() => service.create(input), signal)
    },
    selectModel(input, {signal} = {}) {
      const service = controller('selectModel')
      return bounded(() => service.selectModel(input), signal)
    },
  }
}
