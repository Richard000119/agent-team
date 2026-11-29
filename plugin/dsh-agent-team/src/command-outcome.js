import { readFileSync } from 'node:fs'
import { mkdir, rename, writeFile, readFile, open, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import {withStoreFileLock} from './store-file-lock.js'

// Command outcome attribution for management dispatches.
//
// The host exposes no "management command finished" event. The only chain that
// closes is built from four host facts (see artifacts/V07-CMD-001-implementation.md):
//   prompt() -> {messageId}                                   dsh-subagent/lib/types/index.js:329-331
//   agent/inbox/spliced {inserted[].id, source.rpcId}          (persisted)
//   agent/inbox/claimed {message, turn}                        (LIVE ONLY, never persisted)
//   turn/end {turn, reason}                                    (persisted)
// Because `claimed` is live-only, the reducer must already know the requestId
// before the prompt is delivered. That ordering is enforced by the caller and
// proven in test/command-outcome.test.js.

export const OUTCOME = Object.freeze({
  SUCCEEDED: 'succeeded',
  INTERRUPTED: 'interrupted',
  FAILED: 'failed',
  TRUNCATED: 'truncated',
  UNKNOWN: 'unknown',
})

// TurnEndReason kinds -> verdict. Seven declared kinds, plus a defensive
// default for a backend-added variant (TurnEndReason is merge-extensible).
// `max-tokens` maps to `truncated` on purpose: the turn really ended and the
// work was really cut off, so folding it into `unknown` would discard a fact
// the host did report; folding it into `succeeded` would report unfinished
// work as done. `forked` and unknown kinds carry no completion meaning at all,
// so they stay `unknown`.
export const REASON_OUTCOME = Object.freeze({
  completed: OUTCOME.SUCCEEDED,
  aborted: OUTCOME.INTERRUPTED,
  interrupted: OUTCOME.INTERRUPTED,
  error: OUTCOME.FAILED,
  blocked: OUTCOME.FAILED,
  'max-tokens': OUTCOME.TRUNCATED,
  forked: OUTCOME.UNKNOWN,
})

export const REASON_KINDS = Object.freeze(Object.keys(REASON_OUTCOME))

// Events that must never settle a command. `subagent/end` is an epoch-level
// completion edge (dsh-subagent/lib/index.js:1704,1920-1976,2042) and
// `command/done` is slash-command lifecycle (dsh-commands/lib/index.js:302-345);
// neither can be attributed to one delivered message.
export const IGNORED_EVENTS = Object.freeze(['subagent/start', 'subagent/end', 'command/run', 'command/done', 'agent/inbox/inserted', 'agent/inbox/discarded'])

const STATE_VALUES = new Set(['registered', 'claimed', 'settled'])
const MAX_RECORDS = 200
const MAX_ERRORS = 20
const DEFAULT_CLAIM_TIMEOUT_MS = 120000
const SESSION_CHANNEL = 'session/event'
const CLAIMED_CHANNEL = 'agent/inbox/claimed'

export function keyOf(workspaceId, requestId) {
  return `${workspaceId}\u0000${requestId}`
}

// Evidence advances within a stage too (spliced keeps state='registered').
// Keep the first durable non-null fact when another process flushes an older
// snapshot; stage rank alone cannot protect those facts.
function mergeRecord(disk, local) {
  if (!disk) return local
  for (const key of ['workspaceId','requestId','commandId','childSessionId','parentSessionId','textHash']) {
    if ((disk[key] ?? null) !== (local[key] ?? null)) {
      throw Object.assign(Error('结局记录身份冲突'), {code:'REQUEST_ID_CONFLICT',status:409})
    }
  }
  for (const key of ['messageId','turn','deliveryRpcId']) {
    if (disk[key] != null && local[key] != null && disk[key] !== local[key]) {
      throw Object.assign(Error('结局记录证据冲突'), {code:'REQUEST_ID_CONFLICT',status:409})
    }
  }
  const rank = row => row.state === 'settled' ? 2 : row.state === 'claimed' ? 1 : 0
  const primary = rank(local) > rank(disk) ? local : disk
  const secondary = primary === local ? disk : local
  const merged = {...secondary,...primary}
  for (const key of ['messageId','turn','deliveredAt','deliveredSeq','deliverySource','deliveryRpcId',
    'claimedAt','claimedSeq','claimSource','settledAt','settledSeq','callerSessionId','targetSlot']) {
    merged[key] = primary[key] ?? secondary[key] ?? null
  }
  if (disk.callback?.status === 'delivered') merged.callback = disk.callback
  else if (local.callback?.status === 'delivered') merged.callback = local.callback
  else merged.callback = primary.callback ?? secondary.callback ?? null
  merged.deliveryRpcMatch = disk.deliveryRpcMatch === true || local.deliveryRpcMatch === true
  return merged
}

export function mapTurnEndReason(reason) {
  const kind = reason && typeof reason === 'object' && typeof reason.kind === 'string' && reason.kind ? reason.kind : null
  if (kind === null) return { kind: null, outcome: OUTCOME.UNKNOWN, mapped: false }
  const mapped = Object.hasOwn(REASON_OUTCOME, kind)
  return { kind, outcome: mapped ? REASON_OUTCOME[kind] : OUTCOME.UNKNOWN, mapped }
}

export function emptyState() {
  return {
    version: 1,
    records: {},
    subscription: null,
    errors: [],
    stats: { sessionEvents: 0, claimedEvents: 0, applied: 0, ignored: 0, ignoredBy: {} },
    updatedAt: null,
  }
}

function isoTimes(time) {
  if (typeof time !== 'number' || !Number.isFinite(time)) return null
  try { return new Date(time).toISOString() } catch { return null }
}

/** Normalize a Cordis `session/event` delivery. Listener args are `(session, event)`. */
export function eventFromSession(session, event) {
  return {
    channel: 'session',
    sessionId: typeof session?.id === 'string' ? session.id : null,
    type: typeof event?.type === 'string' ? event.type : null,
    seq: Number.isInteger(event?.seq) ? event.seq : null,
    time: typeof event?.time === 'number' ? event.time : null,
    data: event?.data && typeof event.data === 'object' ? event.data : null,
  }
}

/** Normalize an `agent/inbox/claimed` delivery. Payload is `{message, turn, agent}`.
 *  The host payload carries no timestamp, so the caller passes the observation
 *  time it stamped when the live dispatch arrived. */
export function eventFromClaimed(payload, time = null) {
  const data = payload && typeof payload === 'object' ? payload : null
  return {
    channel: 'agent',
    agentId: typeof data?.agent?.id === 'string' ? data.agent.id : null,
    type: CLAIMED_CHANNEL,
    seq: null,
    time: typeof time === 'number' && Number.isFinite(time) ? time : null,
    data: data === null ? null : { message: data.message ?? null, turn: Number.isInteger(data.turn) ? data.turn : null },
  }
}

function nextStats(stats) {
  return {
    sessionEvents: stats?.sessionEvents ?? 0,
    claimedEvents: stats?.claimedEvents ?? 0,
    applied: stats?.applied ?? 0,
    ignored: stats?.ignored ?? 0,
    ignoredBy: { ...(stats?.ignoredBy ?? {}) },
  }
}

function ignored(state, reason) {
  const stats = nextStats(state.stats)
  stats.ignored += 1
  stats.ignoredBy[reason] = (stats.ignoredBy[reason] ?? 0) + 1
  return { state: { ...state, stats }, changed: false, applied: [], ignored: reason }
}

/**
 * Pure reducer: `(state, normalizedEvent) -> {state, changed, applied, ignored}`.
 * Nothing here touches disk, time or the host. Unknown / unrelated events are
 * counted and returned unchanged.
 */
export function reduceEvent(state, input) {
  const base = state && typeof state === 'object' && state.records ? state : emptyState()

  if (input?.channel === 'agent') {
    const stats = nextStats(base.stats)
    stats.claimedEvents += 1
    const withStats = { ...base, stats }
    if (input.type !== CLAIMED_CHANNEL) return ignored(withStats, `ignored:${input.type ?? 'unknown'}`)
    return reduceClaimed(withStats, input)
  }

  if (input?.channel !== 'session') return ignored(base, 'unrecognized-channel')

  const stats = nextStats(base.stats)
  stats.sessionEvents += 1
  const withStats = { ...base, stats }
  const type = input.type

  if (type === 'agent/inbox/spliced') return reduceSpliced(withStats, input)
  if (type === 'turn/end') return reduceTurnEnd(withStats, input)
  if (IGNORED_EVENTS.includes(type)) return ignored(withStats, `ignored:${type}`)
  return ignored(withStats, 'unhandled-session-event')
}

function candidateKeys(records, { sessionId, messageId }) {
  const keys = []
  for (const key of Object.keys(records)) {
    const record = records[key]
    if (!record) continue
    if (sessionId !== null && record.childSessionId !== sessionId) {
      // A message id is unique host-wide, so a claimed message may still be
      // matched when the injected `agent` subject is absent.
      if (!(messageId !== null && record.messageId === messageId)) continue
    }
    if (messageId !== null && record.messageId !== null && record.messageId !== messageId) continue
    keys.push(key)
  }
  return keys
}

function reduceSpliced(state, input) {
  const sessionId = input.sessionId
  if (sessionId === null) return ignored(state, 'spliced-without-session')
  const inserted = Array.isArray(input.data?.inserted) ? input.data.inserted : []
  if (inserted.length === 0) return ignored(state, 'spliced-without-inserted')

  const at = isoTimes(input.time)
  const records = { ...state.records }
  const applied = []
  let changed = false

  for (const message of inserted) {
    const messageId = typeof message?.id === 'string' && message.id ? message.id : null
    const rpcId = typeof message?.source?.rpcId === 'string' && message.source.rpcId ? message.source.rpcId : null
    if (messageId === null && rpcId === null) continue
    for (const key of candidateKeys(state.records, { sessionId, messageId })) {
      const record = state.records[key]
      if (record.state === 'settled') continue
      const matchesRequest = rpcId !== null && record.requestId === rpcId
      const matchesMessage = messageId !== null && record.messageId === messageId
      if (!matchesRequest && !matchesMessage) continue
      if (rpcId !== null && !matchesRequest) continue
      if (record.messageId !== null && messageId !== null && record.messageId !== messageId) continue
      const updated = {
        ...record,
        messageId: record.messageId ?? messageId,
        deliveredAt: record.deliveredAt ?? at,
        deliveredSeq: record.deliveredSeq ?? input.seq,
        deliverySource: record.deliverySource ?? (typeof message?.source?.kind === 'string' ? message.source.kind : null),
        deliveryRpcId: record.deliveryRpcId ?? rpcId,
        deliveryRpcMatch: record.deliveryRpcMatch === true || matchesRequest,
      }
      // Repeated delivery of the same host event must not change the record or
      // inflate the applied counter.
      if (JSON.stringify(updated) === JSON.stringify(record)) continue
      records[key] = updated
      applied.push({ requestId: record.requestId, action: 'delivered' })
      changed = true
    }
  }

  if (!changed) return ignored(state, 'spliced-unmatched')
  const stats = { ...state.stats, applied: state.stats.applied + applied.length }
  return { state: { ...state, records, stats }, changed: true, applied, ignored: null }
}

function reduceClaimed(state, input) {
  const sessionId = input.agentId
  const message = input.data?.message ?? null
  const messageId = typeof message?.id === 'string' && message.id ? message.id : null
  const rpcId = typeof message?.source?.rpcId === 'string' && message.source.rpcId ? message.source.rpcId : null
  const turn = input.data?.turn ?? null
  if (messageId === null && rpcId === null) return ignored(state, 'claimed-without-message')
  if (turn === null) return ignored(state, 'claimed-without-turn')

  const records = { ...state.records }
  const applied = []
  let changed = false

  for (const key of candidateKeys(state.records, { sessionId, messageId })) {
    const record = state.records[key]
    const matchesRequest = rpcId !== null && record.requestId === rpcId
    const matchesMessage = messageId !== null && record.messageId === messageId
    if (!matchesRequest && !matchesMessage) continue
    if (rpcId !== null && !matchesRequest) continue
    if (record.messageId !== null && messageId !== null && record.messageId !== messageId) continue
    if (record.state === 'settled') continue
    if (record.state === 'claimed') {
      if (record.turn === turn) continue
      continue
    }
    records[key] = {
      ...record,
      state: 'claimed',
      messageId: record.messageId ?? messageId,
      turn,
      claimedAt: isoTimes(input.time),
      claimedSeq: input.seq,
      claimSource: 'agent/inbox/claimed',
    }
    applied.push({ requestId: record.requestId, action: 'claimed', turn })
    changed = true
  }

  if (!changed) return ignored(state, 'claimed-unmatched')
  const stats = { ...state.stats, applied: state.stats.applied + applied.length }
  return { state: { ...state, records, stats }, changed: true, applied, ignored: null }
}

function reduceTurnEnd(state, input) {
  const sessionId = input.sessionId
  if (sessionId === null) return ignored(state, 'turn-end-without-session')
  const turn = Number.isInteger(input.data?.turn) ? input.data.turn : null
  if (turn === null) return ignored(state, 'turn-end-without-turn')

  const reason = input.data?.reason ?? null
  const mapped = mapTurnEndReason(reason)
  const at = isoTimes(input.time)
  const records = { ...state.records }
  const applied = []
  let changed = false

  for (const key of Object.keys(state.records)) {
    const record = state.records[key]
    if (record.childSessionId !== sessionId) continue
    if (record.state !== 'claimed') continue
    // Only the turn this command's own message was claimed in may settle it.
    if (record.turn !== turn) continue
    records[key] = {
      ...record,
      state: 'settled',
      outcome: mapped.outcome,
      reasonKind: mapped.kind,
      reasonMapped: mapped.mapped,
      reasonDetail: reason,
      settledAt: at,
      settledSeq: input.seq,
      claimSource: record.claimSource ?? 'agent/inbox/claimed',
    }
    applied.push({ requestId: record.requestId, action: 'settled', turn, reason: mapped.kind, outcome: mapped.outcome })
    changed = true
  }

  if (!changed) return ignored(state, 'turn-end-unmatched')
  const stats = { ...state.stats, applied: state.stats.applied + applied.length }
  return { state: { ...state, records, stats }, changed: true, applied, ignored: null }
}

/**
 * Derive the reported outcome. `unknown` is the floor: a record that never
 * reached a matching `turn/end` is never reported as success, no matter how
 * long it has been sitting.
 */
export function deriveOutcome(record, { now = Date.now(), claimTimeoutMs = DEFAULT_CLAIM_TIMEOUT_MS, subscriptionAvailable = true } = {}) {
  const base = { outcome: OUTCOME.UNKNOWN, basis: 'none', reason: 'not-registered', mapped: false, turn: null, state: null }
  if (!record || typeof record !== 'object') return base
  const state = STATE_VALUES.has(record.state) ? record.state : 'registered'

  if (state === 'settled') {
    return {
      outcome: REASON_OUTCOME[record.reasonKind] ?? OUTCOME.UNKNOWN,
      basis: 'turn/end',
      reason: record.reasonKind ?? null,
      mapped: record.reasonMapped === true,
      turn: record.turn ?? null,
      state,
    }
  }
  if (subscriptionAvailable === false) {
    return { ...base, reason: 'subscription-unavailable', state }
  }
  if (state === 'claimed') {
    return { ...base, basis: 'agent/inbox/claimed', reason: 'claimed-without-terminal-event', turn: record.turn ?? null, state }
  }
  const registeredAt = Date.parse(record.registeredAt ?? '')
  if (Number.isFinite(registeredAt) && now - registeredAt > claimTimeoutMs) {
    return { ...base, basis: 'registered', reason: 'claim-timeout', state }
  }
  return { ...base, basis: 'registered', reason: record.messageId ? 'delivered-not-claimed' : 'awaiting-claim', state }
}

function sanitizeRecord(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  if (typeof raw.requestId !== 'string' || !raw.requestId) return null
  if (typeof raw.childSessionId !== 'string' || !raw.childSessionId) return null
  if (typeof raw.workspaceId !== 'string') return null
  return {
    requestId: raw.requestId,
    commandId: typeof raw.commandId === 'string' ? raw.commandId : null,
    workspaceId: raw.workspaceId,
    parentSessionId: typeof raw.parentSessionId === 'string' ? raw.parentSessionId : null,
    childSessionId: raw.childSessionId,
    callerSessionId: typeof raw.callerSessionId === 'string' && raw.callerSessionId ? raw.callerSessionId : null,
    targetSlot: typeof raw.targetSlot === 'string' && raw.targetSlot ? raw.targetSlot : null,
    textHash: typeof raw.textHash === 'string' ? raw.textHash : null,
    taskIdentity: raw.taskIdentity && typeof raw.taskIdentity==='object' ? raw.taskIdentity : null,
    state: STATE_VALUES.has(raw.state) ? raw.state : 'registered',
    registeredAt: typeof raw.registeredAt === 'string' ? raw.registeredAt : null,
    messageId: typeof raw.messageId === 'string' ? raw.messageId : null,
    turn: Number.isInteger(raw.turn) ? raw.turn : null,
    deliveredAt: typeof raw.deliveredAt === 'string' ? raw.deliveredAt : null,
    deliveredSeq: Number.isInteger(raw.deliveredSeq) ? raw.deliveredSeq : null,
    deliverySource: typeof raw.deliverySource === 'string' ? raw.deliverySource : null,
    deliveryRpcId: typeof raw.deliveryRpcId === 'string' ? raw.deliveryRpcId : null,
    deliveryRpcMatch: raw.deliveryRpcMatch === true,
    claimedAt: typeof raw.claimedAt === 'string' ? raw.claimedAt : null,
    claimSource: typeof raw.claimSource === 'string' ? raw.claimSource : null,
    settledAt: typeof raw.settledAt === 'string' ? raw.settledAt : null,
    settledSeq: Number.isInteger(raw.settledSeq) ? raw.settledSeq : null,
    outcome: typeof raw.outcome === 'string' ? raw.outcome : OUTCOME.UNKNOWN,
    reasonKind: typeof raw.reasonKind === 'string' ? raw.reasonKind : null,
    reasonMapped: raw.reasonMapped === true,
    reasonDetail: raw.reasonDetail && typeof raw.reasonDetail === 'object' ? raw.reasonDetail : null,
    callback: raw.callback && typeof raw.callback === 'object' && !Array.isArray(raw.callback) ? {
      status: typeof raw.callback.status === 'string' ? raw.callback.status : 'unknown',
      at: typeof raw.callback.at === 'string' ? raw.callback.at : null,
      requestId: typeof raw.callback.requestId === 'string' ? raw.callback.requestId : null,
      failureCode: typeof raw.callback.failureCode === 'string' ? raw.callback.failureCode : null,
      summaryExcerpt: typeof raw.callback.summaryExcerpt === 'string' ? raw.callback.summaryExcerpt : null,
    } : null,
  }
}

/**
 * Durable, bounded, idempotent outcome table plus the live reducer wiring.
 * Writes are atomic (temp file + rename). A corrupt file degrades to an empty
 * table and records an error; it never throws through to the request path.
 */
export function createCommandOutcomes({ root, clock = () => Date.now(), claimTimeoutMs = DEFAULT_CLAIM_TIMEOUT_MS, limit = MAX_RECORDS, fileName = 'outcomes.json', onSettled = null } = {}) {
  if (typeof root !== 'string' || !root) throw new Error('createCommandOutcomes requires a workspace root')
  const dir = join(root, '.agent-team-manager')
  const path = join(dir, fileName)

  function recordError(scope, error) {
    const entry = { time: new Date(clock()).toISOString(), scope, message: String(error?.message ?? error).slice(0, 500) }
    state.errors = [...(state.errors ?? []), entry].slice(-MAX_ERRORS)
  }

  function loadSync() {
    const base = emptyState()
    let raw
    try { raw = readFileSync(path, 'utf8') } catch (error) {
      if (error?.code === 'ENOENT') return base
      base.errors.push({ time: new Date(clock()).toISOString(), scope: 'read', message: String(error?.message ?? error).slice(0, 500) })
      return base
    }
    try {
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('结局存储格式损坏：根节点不是对象')
      if (!parsed.records || typeof parsed.records !== 'object' || Array.isArray(parsed.records)) throw new Error('结局存储格式损坏：records 不是对象')
      const records = {}
      for (const [key, value] of Object.entries(parsed.records)) {
        const clean = sanitizeRecord(value)
        if (clean) records[key] = clean
      }
      return {
        version: 1,
        records,
        subscription: parsed.subscription && typeof parsed.subscription === 'object' ? parsed.subscription : null,
        errors: Array.isArray(parsed.errors) ? parsed.errors.slice(-MAX_ERRORS) : [],
        stats: { ...base.stats, ...(parsed.stats && typeof parsed.stats === 'object' ? parsed.stats : {}) },
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
      }
    } catch (error) {
      base.errors.push({ time: new Date(clock()).toISOString(), scope: 'read', message: `结局存储损坏，已降级为空表：${String(error?.message ?? error)}`.slice(0, 500) })
      return base
    }
  }

  let state = loadSync()
  let chain = Promise.resolve()
  let lastWrite = chain
  // WB-NEXT-006 (005 review S1): a closed table must never observe or persist
  // again. Without this, a stale table kept alive by a leaked fan-out listener
  // would overwrite a reopened root's outcomes.json with an old snapshot
  // (lost update) after invalidate/close.
  let closed = false
  let subscriptionDisposers = []
  let onSettledHandler = typeof onSettled === 'function' ? onSettled : null

  function serialize() {
    return {
      version: 1,
      updatedAt: new Date(clock()).toISOString(),
      subscription: state.subscription,
      stats: state.stats,
      errors: state.errors.slice(-MAX_ERRORS),
      records: state.records,
    }
  }

  function persist() {
    // A closed table never queues new writes; already-queued writes still
    // complete through flush() so close() never drops a committed record.
    if (closed) return chain
    lastWrite = chain
      .then(async () => {
        await mkdir(dir, { recursive: true })
        await withStoreFileLock(join(dir, 'outcomes.lock'), async () => {
          let disk = null
          try {disk = JSON.parse(await readFile(path, 'utf8'))} catch(error) {
            // Absent/corrupt legacy JSON is recoverable. Directory/permission
            // faults must fail the durable acknowledgement, never look empty.
            if (error.code && error.code !== 'ENOENT') throw error
          }
          const merged = {...(disk?.records ?? {})}
          let conflict = null
          for (const [key, row] of Object.entries(state.records)) {
            try { merged[key] = mergeRecord(merged[key], row) }
            catch(error) {
              if(error.code!=='REQUEST_ID_CONFLICT')throw error
              // Reject this write, but restore only the contradictory in-memory
              // record to disk authority so it cannot poison unrelated requests.
              // The rejecting lastWrite and errors[] still report the conflict.
              state.records = {...state.records,[key]:merged[key]}
              conflict ??= error
            }
          }
          if(conflict)throw conflict
          state.records = evict(merged)
          const temp = join(dir, `outcomes-${randomUUID()}.tmp`)
          try {
            await writeFile(temp, JSON.stringify(serialize(), null, 2), 'utf8')
            const handle = await open(temp, 'r+')
            try {await handle.sync()} finally {await handle.close()}
            await rename(temp, path)
          } finally {await rm(temp, {force:true}).catch(() => {})}
        })
      })
    chain = lastWrite.catch(error => { recordError('write', error) })
    return lastWrite
  }

  function flush() { return chain }

  function subscriptionAvailable() {
    return state.subscription?.available === true
  }

  function persistIfDirty() {
    // Loading the plugin must not create a data file: only real command records
    // (or recorded read failures) are worth writing.
    if (Object.keys(state.records).length === 0 && state.errors.length === 0) return chain
    persist()
    return chain
  }

  function installSubscription(ctx) {
    const startedAt = new Date(clock()).toISOString()
    if (!ctx || typeof ctx.on !== 'function') {
      state.subscription = {
        available: false,
        mechanism: null,
        reason: '宿主未提供 ctx.on：无法订阅 session/event 与 agent/inbox/claimed，所有结局只能停在 unknown',
        startedAt,
      }
      persistIfDirty()
      return { ...state.subscription }
    }
    try {
      const guard = name => (...args) => {
        try { observe(name, ...args) } catch (error) { recordError(`observe:${name}`, error) }
      }
      // Capture the host's unsubscribe handles (cordis ctx.on returns a
      // disposer). close() removes the listeners so an invalidated root's
      // table stops receiving events (005 review S1).
      const offSession = ctx.on('session/event', guard('session/event'))
      const offClaimed = ctx.on('agent/inbox/claimed', guard('agent/inbox/claimed'))
      subscriptionDisposers = [offSession, offClaimed].filter(off => typeof off === 'function')
      state.subscription = {
        available: true,
        mechanism: 'ctx.on',
        events: ['session/event', 'agent/inbox/claimed'],
        reason: null,
        startedAt,
      }
    } catch (error) {
      state.subscription = {
        available: false,
        mechanism: 'ctx.on',
        reason: `订阅注册失败：${String(error?.message ?? error)}`.slice(0, 500),
        startedAt,
      }
    }
    persistIfDirty()
    return { ...state.subscription }
  }

  function observe(name, ...args) {
    // A closed table is inert: it never reduces, never persists, and can
    // therefore never overwrite a reopened root's snapshot (005 review S1).
    if (closed) return { changed: false, ignored: 'closed' }
    const input = name === CLAIMED_CHANNEL
      ? eventFromClaimed(args[0], clock())
      : name === SESSION_CHANNEL
        ? eventFromSession(args[0], args[1])
        : null
    if (input === null) return { changed: false, ignored: 'unhandled-channel' }
    const result = reduceEvent(state, input)
    state = { ...result.state, updatedAt: new Date(clock()).toISOString() }
    if (result.changed) {
      persist() /* handled by chain; durable callers use lastWrite */
      if (typeof onSettledHandler === 'function' && Array.isArray(result.applied)) {
        for (const item of result.applied) {
          if (item?.action !== 'settled') continue
          const settledRecord = Object.values(state.records).find(r => r && r.requestId === item.requestId && r.state === 'settled')
          if (!settledRecord || !settledRecord.callerSessionId || settledRecord.callerSessionId === settledRecord.childSessionId) continue
          if (settledRecord.callback?.status === 'delivered') continue
          const snapshot = { ...settledRecord }
          Promise.resolve().then(() => onSettledHandler({ record: snapshot, table: api })).catch(error => recordError('onSettled', error))
        }
      }
    }
    return { changed: result.changed, applied: result.applied ?? [], ignored: result.ignored ?? null }
  }

  function evict(records) {
    const keys = Object.keys(records)
    if (keys.length <= limit) return records
    const removable = keys
      .map(key => ({ key, record: records[key] }))
      .sort((a, b) => {
        const rank = row => (row.record.state === 'settled' ? 0 : 1)
        if (rank(a) !== rank(b)) return rank(a) - rank(b)
        return String(a.record.registeredAt ?? '').localeCompare(String(b.record.registeredAt ?? ''))
      })
    const keep = new Set(keys)
    for (const { key } of removable) {
      if (keep.size <= limit) break
      keep.delete(key)
    }
    const next = {}
    for (const key of keys) if (keep.has(key)) next[key] = records[key]
    return next
  }

  function register(input = {}) {
    if (closed) throw Object.assign(new Error('结局存储已关闭；请重新解析工作区上下文'), { code: 'STORAGE_UNAVAILABLE', status: 503 })
    if (typeof input.requestId !== 'string' || !input.requestId) throw Object.assign(new Error('requestId 不能为空'), { code: 'INVALID_REQUEST_ID' })
    if (typeof input.childSessionId !== 'string' || !input.childSessionId) throw Object.assign(new Error('childSessionId 不能为空'), { code: 'INVALID_CHILD_SESSION' })
    if (typeof input.workspaceId !== 'string' || !input.workspaceId) throw Object.assign(new Error('workspaceId 不能为空'), { code: 'INVALID_WORKSPACE' })
    const key = keyOf(input.workspaceId, input.requestId)
    const existing = state.records[key]
    if (existing) return { ...existing, duplicate: true }
    const record = {
      requestId: input.requestId,
      commandId: typeof input.commandId === 'string' ? input.commandId : null,
      workspaceId: input.workspaceId,
      parentSessionId: typeof input.parentSessionId === 'string' ? input.parentSessionId : null,
      childSessionId: input.childSessionId,
      callerSessionId: typeof input.callerSessionId === 'string' && input.callerSessionId ? input.callerSessionId : null,
      targetSlot: typeof input.targetSlot === 'string' && input.targetSlot ? input.targetSlot : null,
      textHash: typeof input.textHash === 'string' ? input.textHash : null,
      taskIdentity: input.taskIdentity ?? null,
      state: 'registered',
      registeredAt: new Date(clock()).toISOString(),
      messageId: null,
      turn: null,
      deliveredAt: null,
      deliveredSeq: null,
      deliverySource: null,
      deliveryRpcId: null,
      deliveryRpcMatch: false,
      claimedAt: null,
      claimSource: null,
      settledAt: null,
      settledSeq: null,
      outcome: OUTCOME.UNKNOWN,
      reasonKind: null,
      reasonMapped: false,
      reasonDetail: null,
      callback: null,
    }
    state.records = { ...state.records, [key]: record }
    if (Object.keys(state.records).length > limit) state.records = evict(state.records)
    state.stats = { ...state.stats, registered: (state.stats.registered ?? 0) + 1 }
    state.updatedAt = new Date(clock()).toISOString()
    persist()
    return { ...record, duplicate: false }
  }

  async function registerDurable(input) {
    const record = register(input)
    if (record.duplicate) {
      if (['childSessionId','parentSessionId','textHash','commandId'].some(key => (record[key] ?? null) !== (input[key] ?? null))) {
        throw Object.assign(Error('结局登记请求与原记录冲突'), {code:'REQUEST_ID_CONFLICT',status:409})
      }
      // An earlier asynchronous write may have failed; memory is not an ack.
      persist()
    }
    try {await lastWrite} catch(error) {
      throw Object.assign(Error(`结局持久登记失败：${error.message}`), {code:'STORAGE_UNAVAILABLE',status:503,cause:error})
    }
    return record
  }

  function get({ workspaceId, requestId } = {}) {
    if (typeof workspaceId !== 'string' || typeof requestId !== 'string') return null
    const record = state.records[keyOf(workspaceId, requestId)]
    return record ? { ...record } : null
  }

  function describe({ workspaceId, requestId, now = clock() } = {}) {
    const record = get({ workspaceId, requestId })
    if (!record) return null
    const derived = deriveOutcome(record, { now, claimTimeoutMs, subscriptionAvailable: subscriptionAvailable() })
    return {
      requestId: record.requestId,
      commandId: record.commandId,
      workspaceId: record.workspaceId,
      parentSessionId: record.parentSessionId,
      childSessionId: record.childSessionId,
      callerSessionId: record.callerSessionId ?? null,
      targetSlot: record.targetSlot ?? null,
      textHash: record.textHash,
      taskIdentity: record.taskIdentity,
      state: record.state,
      outcome: derived.outcome,
      reason: derived.reason,
      basis: derived.basis,
      reasonMapped: derived.mapped,
      turn: derived.turn,
      messageId: record.messageId,
      callback: record.callback ?? null,
      subscriptionAvailable: subscriptionAvailable(),
      times: {
        registeredAt: record.registeredAt,
        deliveredAt: record.deliveredAt,
        claimedAt: record.claimedAt,
        settledAt: record.settledAt,
      },
      evidence: {
        deliveredSeq: record.deliveredSeq,
        claimedSeq: record.claimedSeq,
        settledSeq: record.settledSeq,
        deliverySource: record.deliverySource,
        deliveryRpcId: record.deliveryRpcId,
        claimSource: record.claimSource,
        reasonKind: record.reasonKind,
        reasonDetail: record.reasonDetail,
      },
    }
  }

  function list({ workspaceId, limit: count = 20 } = {}) {
    if (typeof workspaceId !== 'string') return []
    const rows = Object.values(state.records).filter(record => record.workspaceId === workspaceId)
    rows.sort((a, b) => String(b.registeredAt ?? '').localeCompare(String(a.registeredAt ?? '')))
    const size = Math.min(Math.max(Number.isInteger(count) ? count : 20, 1), 100)
    return rows.slice(0, size).map(record => describe({ workspaceId, requestId: record.requestId }))
  }

  function disposeSubscription() {
    for (const off of subscriptionDisposers) { try { off() } catch { /* ignore */ } }
    subscriptionDisposers = []
    if (state.subscription?.available === true) {
      state.subscription = { ...state.subscription, available: false, reason: '订阅已随存储关闭移除（invalidate/close）' }
    }
  }

  function recordCallback({ workspaceId, requestId, status, callbackRequestId = null, failureCode = null, summaryExcerpt = null } = {}) {
    if (closed || typeof workspaceId !== 'string' || typeof requestId !== 'string') return null
    const key = keyOf(workspaceId, requestId)
    const record = state.records[key]
    if (!record) return null
    if (record.callback?.status === 'delivered') return { ...record.callback }
    const nextCallback = {
      status: typeof status === 'string' && status ? status : 'unknown',
      at: new Date(clock()).toISOString(),
      requestId: typeof callbackRequestId === 'string' && callbackRequestId ? callbackRequestId : null,
      failureCode: typeof failureCode === 'string' && failureCode ? failureCode : null,
      summaryExcerpt: typeof summaryExcerpt === 'string' && summaryExcerpt ? summaryExcerpt.slice(0, 600) : null,
    }
    state.records = { ...state.records, [key]: { ...record, callback: nextCallback } }
    state.updatedAt = new Date(clock()).toISOString()
    persist()
    return { ...nextCallback }
  }

  function setOnSettled(fn) {
    onSettledHandler = typeof fn === 'function' ? fn : null
  }

  const api = {
    path,
    dir,
    register,
    registerDurable,
    recordCallback,
    setOnSettled,
    get,
    describe,
    list,
    observe,
    installSubscription,
    subscription: () => ({ ...(state.subscription ?? { available: false, reason: '尚未安装订阅' }) }),
    subscriptionAvailable,
    errors: () => state.errors.map(entry => ({ ...entry })),
    stats: () => ({ ...state.stats }),
    recordError,
    reload: () => { if (!closed) state = loadSync() },
    flush,
    // Close removes the shared-subscription listeners FIRST, then flushes the
    // already-queued writes. After close the table is inert (005 review S1).
    close: () => { closed = true; disposeSubscription(); return flush() },
    disposeSubscription,
    claimTimeoutMs,
    limit,
    fileName,
  }
  return api
}
