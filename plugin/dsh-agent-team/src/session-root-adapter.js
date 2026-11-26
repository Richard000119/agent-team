// Ordinary root-session host boundary. No prompt, resolveAgent or subagent calls.
export function rootError(code, status = 400, message = code) {
  return Object.assign(new Error(message), {code, status})
}

// Mirrors the host durable modelSelection projection (pending intent, then last request).
// Never consult deployment defaults: they are not evidence for this session.
export function sessionModelEvidence(events = []) {
  let pending = null, lastUsed = null
  const route = value => value && typeof value.provider === 'string' && value.provider.trim()
    && typeof value.model === 'string' && value.model.trim()
    ? {provider:value.provider,model:value.model,...(value.reasoningEffort === undefined ? {} : {reasoningEffort:String(value.reasoningEffort)})} : null
  const same = (a,b) => a && b && ['provider','model','reasoningEffort'].every(key => a[key] === b[key])
  for (const event of events) {
    if (event.type === 'model/selection') pending = route(event.data)
    if (event.type === 'request/header') {
      lastUsed = route(event.data?.header?.config)
      if (same(pending,lastUsed)) pending = null
    }
  }
  const selection = pending ?? lastUsed
  return {modelState:selection ? 'ready' : 'model-required',selection}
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
