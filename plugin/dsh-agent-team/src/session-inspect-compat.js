// Session host compatibility layer.
//
// This plugin reads one narrow host view: `sessionController.inspect(sessionId)`
// returning `{meta: SessionHeader, events: EventRecord[]}`. Some hosts register
// the session registry under its RPC method names instead (`state`, `page`,
// `events`, `list`, `projections`) and never expose `inspect`. Rather than fail
// the whole role-binding surface with HOST_UNAVAILABLE, compose the same view
// from what the host does expose.
//
// Two rules keep this safe:
//   1. Never invent a field. A header without an id or cwd stays incomplete, and
//      callers already skip incomplete headers (realpath(cwd) / id equality).
//   2. Prefer the narrowest source. Native `inspect` wins outright; a summary
//      row from `list` beats a projection scan; the live agent session is last.

const DEFAULT_TIMEOUT_MS = 15000
const MAX_SEARCH_DEPTH = 4
const DEFAULT_EVENT_BUDGET = 200

const isFn = (value) => typeof value === 'function'

function bounded(promise, timeoutMs, signal) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(Object.assign(new Error('HOST_OUTCOME_UNKNOWN'), {code: 'HOST_OUTCOME_UNKNOWN', status: 504}))
    if (combined.aborted) { clearTimeout(timer); onAbort(); return }
    combined.addEventListener('abort', onAbort, {once: true})
    promise.then(
      (value) => { clearTimeout(timer); combined.removeEventListener('abort', onAbort); resolve(value) },
      (error) => { clearTimeout(timer); combined.removeEventListener('abort', onAbort); reject(error) },
    )
  })
}

/** Shallow, depth-capped object walk. Host envelopes nest a few levels at most. */
function collectObjects(value, depth = 0, out = []) {
  if (!value || typeof value !== 'object' || depth > MAX_SEARCH_DEPTH) return out
  if (Array.isArray(value)) {
    for (const item of value) collectObjects(item, depth + 1, out)
    return out
  }
  out.push(value)
  for (const key of Object.keys(value)) collectObjects(value[key], depth + 1, out)
  return out
}

function identityOf(value) {
  if (!value || typeof value !== 'object') return null
  const id = value.id ?? value.sessionId
  return typeof id === 'string' && id ? id : null
}

/**
 * Normalise a host record into a session header without adding fields.
 * A record that carries its own `header` (snapshot/page shapes) wins, because
 * that object is the authority the host itself publishes.
 */
export function asHeader(candidate, sessionId) {
  if (!candidate || typeof candidate !== 'object') return null
  const nested = candidate.header
  if (nested && typeof nested === 'object' && identityOf(nested) === sessionId) return {...nested, id: sessionId}
  if (identityOf(candidate) !== sessionId) return null
  return {...candidate, id: sessionId}
}

/** Map a host page into the flat event list `sessionModelEvidence` expects. */
export function asEvents(page) {
  const records = Array.isArray(page?.records) ? page.records
    : Array.isArray(page?.items) ? page.items
      : Array.isArray(page) ? page
        : []
  const events = []
  for (const record of records) {
    const event = record && record.type === 'event' && record.event ? record.event : record
    if (event && typeof event === 'object' && typeof event.type === 'string') events.push(event)
  }
  return events
}

function headerFromSources(candidate) {
  if (!candidate || typeof candidate !== 'object') return null
  if (candidate.header && typeof candidate.header === 'object') return candidate.header
  return candidate
}

/**
 * A host summary may carry `cwd` (SessionSummary.cwd is optional) while a live
 * agent header always does. The plugin's root check needs it, so a source that
 * publishes `cwd` outranks one that does not, even when it is the broader read.
 */
const hasCwd = (header) => typeof header?.cwd === 'string' && header.cwd.trim() !== ''

export function createInspectCompat(service, {lookup, timeoutMs = DEFAULT_TIMEOUT_MS, eventBudget = DEFAULT_EVENT_BUDGET, diagnose} = {}) {
  const call = (method, payload, signal) => bounded(Promise.resolve().then(() => service[method](payload)), timeoutMs, signal)

  // Ordered narrow-to-broad. Each source is optional; a host that exposes none
  // of them simply yields no header, and the caller skips the session.
  const headerSources = []
  if (isFn(service.list)) {
    headerSources.push(async (sessionId, signal) => {
      const page = await call('list', {}, signal)
      for (const object of collectObjects(page)) {
        const header = asHeader(headerFromSources(object), sessionId)
        if (header) return header
      }
      return null
    })
  }
  if (isFn(service.projections)) {
    headerSources.push(async (sessionId, signal) => {
      const page = await call('projections', {sessionId, address: {kind: 'session', sessionId}}, signal)
      for (const object of collectObjects(page)) {
        const header = asHeader(object, sessionId)
        if (header) return header
      }
      return null
    })
  }
  headerSources.push(async (sessionId) => {
    const session = lookup?.('agents')?.get?.(sessionId)?.session
    return asHeader(session?.header, sessionId)
  })

  async function readHeader(sessionId, signal) {
    let incomplete = null
    for (const source of headerSources) {
      let header = null
      try { header = await source(sessionId, signal) } catch { header = null }
      if (!header) continue
      // Keep looking once more so a cwd-bearing source can win; the caller still
      // gets the id-verified header when no source publishes a cwd at all.
      if (hasCwd(header)) return header
      if (!incomplete) incomplete = header
    }
    return incomplete
  }

  async function readEvents(sessionId, signal) {
    const request = {address: {kind: 'session', sessionId}, maxMessages: eventBudget}
    for (const method of ['events', 'page']) {
      if (!isFn(service[method])) continue
      try { return asEvents(await call(method, request, signal)) } catch { /* try the next reader */ }
    }
    return []
  }

  return {
    /** Same shape as a native host inspect; never throws for a missing session. */
    async inspect(sessionId, signal) {
      if (typeof sessionId !== 'string' || !sessionId) return {meta: null, events: []}
      const [meta, events] = await Promise.all([
        readHeader(sessionId, signal).catch(() => null),
        readEvents(sessionId, signal).catch(() => []),
      ])
      // One line per read, only when the composed view is short of what the
      // root check needs: this is the difference between "host cannot answer"
      // and "we read the wrong field" when a session fails to bind.
      try {
        if (!meta) diagnose?.('session-inspect-unavailable', {sessionId, sources: headerSources.length, events: events.length})
        else if (!hasCwd(meta)) diagnose?.('session-inspect-without-cwd', {sessionId, keys: Object.keys(meta).slice(0, 12)})
      } catch { /* diagnostics must never fail a read */ }
      return {meta, events}
    },
  }
}

const wrapped = new WeakMap()

/**
 * Give a host session registry the `inspect` entry point when it lacks one.
 * Methods keep their original receiver, and the identity is stable per service
 * object so repeated lookups do not build a new proxy each time.
 */
export function withSessionInspect(service, options = {}) {
  if (!service || typeof service !== 'object') return service
  if (isFn(service.inspect)) return service
  const cached = wrapped.get(service)
  if (cached) return cached
  const compat = createInspectCompat(service, options)
  const proxy = new Proxy(service, {
    get(target, property) {
      if (property === 'inspect') return compat.inspect
      const value = Reflect.get(target, property, target)
      return isFn(value) ? value.bind(target) : value
    },
    has(target, property) { return property === 'inspect' ? true : Reflect.has(target, property) },
  })
  wrapped.set(service, proxy)
  return proxy
}
