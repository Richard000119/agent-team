// Reading a root session's identity and model evidence.
//
// Live inspect only answers for an attached agent. A cold-but-existing root still has an
// authoritative persisted header (id, cwd, origin, parentSession), and both the role
// picker and root binding must work after a restart, so cold sessions fall back to that
// header instead of being silently dropped. A cold session also owns a durable event log:
// its `model/selection` evidence is read back through a read-only persistence handle, so a
// restart never downgrades a bound commander to `model-required` and blocks dispatch.
//
// The union lives here rather than in one caller because every place that builds a root
// service needs it. `session-link-runtime` and `task-dispatch-auth` construct the service
// without an adapter, and when the default adapter was the plain host one, `inspect`
// reported `model-required` for a session whose log clearly held a selection — so every
// dispatch answered MODEL_REQUIRED while the very same binding read as `ready` elsewhere.

export const rootInspectError = (code, status = 404) => Object.assign(new Error(code), {code, status})

// A refused/forbidden host read is an authorization answer, not a cold session. Falling back to
// the durable copy would answer a denied read anyway, so those errors always propagate.
const isHostRefusal = error =>
  [401, 403].includes(error?.status) || /(PERMISSION|FORBIDDEN|DENIED|AUTH)/.test(String(error?.code ?? ''))

export function createDurableInspectAdapter({lookup, fail: failure = rootInspectError} = {}) {
  // Why a durable read produced no evidence is the one thing an operator cannot see from
  // the outside, and a silent `[]` looks exactly like "this session never chose a model".
  // Keep the recent attempts so `session-root-inspect` can explain the degradation.
  const diagnostics = []
  const note = detail => {
    try {
      diagnostics.push(detail)
      if (diagnostics.length > 20) diagnostics.shift()
    } catch { /* diagnostics must not fail a read */ }
  }
  // The stored log is the only authority for what this session chose. Read failures are
  // tolerated (the caller degrades to `model-required`), never guessed.
  const persistedEvents = async (persistence, id) => {
    if (typeof persistence?.open !== 'function') {
      note({step: 'unavailable', id})
      return []
    }
    let handle
    try {
      handle = await persistence.open(id, 'read')
      const slice = await handle.read(0)
      const events = Array.isArray(slice?.events) ? slice.events : []
      note({step: 'events', id, count: events.length, eventState: slice?.eventState ?? null})
      return events
    } catch (error) {
      note({step: 'open', id, message: String(error?.message ?? error).slice(0, 300)})
      return []
    } finally {
      try { await handle?.close?.() } catch { /* handle already gone */ }
    }
  }
  const persisted = async id => {
    try {
      const persistence = lookup('sessionPersistence')
      if (typeof persistence?.stat !== 'function') {
        note({step: 'no-persistence', id})
        return null
      }
      const row = await persistence.stat(id)
      if (!row?.header) {
        note({step: 'no-header', id})
        return null
      }
      return {meta: row.header, events: await persistedEvents(persistence, id)}
    } catch (error) {
      note({step: 'stat', id, message: String(error?.message ?? error).slice(0, 300)})
      return null
    }
  }
  const adapter = {
    async inspect(id, call = {}) {
      const controller = lookup('sessionController')
      if (typeof controller?.inspect === 'function') {
        let live
        try {
          live = await controller.inspect(id, call.signal)
        } catch (error) {
          if (isHostRefusal(error)) throw error
          const cold = await persisted(id)
          if (cold) return cold
          throw error
        }
        // An attached controller answers with control-plane events, but the model selection
        // this session actually chose lives in the durable log. Returning live events alone
        // meant a bound commander that HAD picked a model stayed `model-required` forever and
        // every dispatch failed with MODEL_REQUIRED, so the two slices are unioned: live first
        // for ordering, durable log for the evidence live never carries.
        const cold = await persisted(id)
        const liveEvents = Array.isArray(live?.events) ? live.events : []
        const durable = Array.isArray(cold?.events) ? cold.events : []
        if (!liveEvents.length) {
          return cold ? {...cold, meta: live?.meta ?? cold.meta} : live
        }
        if (!durable.length) return live
        return {...live, events: [...durable, ...liveEvents], meta: live?.meta ?? cold?.meta}
      }
      const session = lookup('agents')?.get?.(id)?.session
      if (session?.header) return {meta: session.header, events: []}
      const cold = await persisted(id)
      if (cold) return cold
      failure('SESSION_NOT_FOUND', 404)
    },
  }
  adapter.diagnostics = diagnostics
  return adapter
}
