import test from 'node:test'
import assert from 'node:assert/strict'
import { withSessionInspect, asHeader, asEvents } from '../src/session-inspect-compat.js'
import { sessionModelEvidence } from '../src/session-root-adapter.js'

// The compatibility layer exists for hosts that register the session registry by
// RPC name (`list`/`events`/`projections`) without the `inspect` entry point this
// plugin reads. Every source is injected, so these tests never touch a host.

const SESSION = 'session-1'
const OTHER = 'session-2'

const selectionEvent = (provider, model) => ({type: 'model/selection', seq: 1, time: 1, data: {provider, model}})

test('a host that already exposes inspect is returned unchanged', () => {
  const native = {inspect: async () => ({meta: {id: SESSION}, events: []}), list: async () => ({})}
  assert.equal(withSessionInspect(native), native)
})

test('the wrapper adds inspect and keeps the other methods bound to the original receiver', async () => {
  const seen = []
  const host = {
    calls: 0,
    async list() { seen.push(this === host); this.calls += 1; return {records: []} },
  }
  const view = withSessionInspect(host)
  assert.equal(typeof view.inspect, 'function')
  assert.ok('inspect' in view)
  await view.list({})
  assert.deepEqual(seen, [true])
  assert.equal(host.calls, 1)
})

test('inspect composes a header from list and flat events from events', async () => {
  const host = {
    list: async () => ({records: [{id: OTHER, cwd: '/elsewhere'}, {id: SESSION, cwd: 'D:\\work', title: 'T'}]}),
    events: async () => ({cursor: 3, hasMore: false, records: [{type: 'event', event: selectionEvent('deepseek', 'chat')}]}),
  }
  const {meta, events} = await withSessionInspect(host).inspect(SESSION)
  assert.equal(meta.id, SESSION)
  assert.equal(meta.cwd, 'D:\\work')
  assert.equal(meta.title, 'T')
  assert.equal(events.length, 1)
  assert.equal(events[0].type, 'model/selection')
})

test('composed events are enough evidence for the model-state contract', async () => {
  const host = {
    list: async () => ({records: [{id: SESSION, cwd: 'D:\\work'}]}),
    events: async () => ({records: [{type: 'event', event: selectionEvent('deepseek', 'chat')}]}),
  }
  const snapshot = await withSessionInspect(host).inspect(SESSION)
  assert.equal(sessionModelEvidence(snapshot.events).modelState, 'ready')
})

test('a session with no selection event reports model-required rather than a guessed default', async () => {
  const host = {
    list: async () => ({records: [{id: SESSION, cwd: 'D:\\work'}]}),
    events: async () => ({records: []}),
  }
  const snapshot = await withSessionInspect(host).inspect(SESSION)
  assert.equal(sessionModelEvidence(snapshot.events).modelState, 'model-required')
  assert.equal(sessionModelEvidence(snapshot.events).selection, null)
})

test('projections supply the header when list has no matching row', async () => {
  const host = {
    list: async () => ({records: []}),
    projections: async () => ({baseline: {header: {id: SESSION, cwd: 'D:\\proj'}}}),
    events: async () => ({records: []}),
  }
  const {meta} = await withSessionInspect(host).inspect(SESSION)
  assert.equal(meta.id, SESSION)
  assert.equal(meta.cwd, 'D:\\proj')
})

test('the live agent session is the last header source', async () => {
  const host = {
    list: async () => ({records: [{id: OTHER, cwd: '/nope'}]}),
    events: async () => ({records: []}),
  }
  const lookup = (key) => key === 'agents' ? {get: (id) => id === SESSION ? {session: {header: {id: SESSION, cwd: 'D:\\agent'}}} : null} : null
  const {meta} = await withSessionInspect(host, {lookup}).inspect(SESSION)
  assert.equal(meta.cwd, 'D:\\agent')
})

test('with no source at all the header stays absent instead of being invented', async () => {
  const {meta, events} = await withSessionInspect({}).inspect(SESSION)
  assert.equal(meta, null)
  assert.deepEqual(events, [])
})

test('a failing source is skipped without failing the read', async () => {
  const host = {
    list: async () => { throw new Error('boom') },
    events: async () => { throw new Error('boom') },
  }
  const {meta, events} = await withSessionInspect(host).inspect(SESSION)
  assert.equal(meta, null)
  assert.deepEqual(events, [])
})

test('page is used when the host still publishes the deprecated reader only', async () => {
  const host = {
    list: async () => ({records: [{id: SESSION, cwd: 'D:\\work'}]}),
    page: async () => ({records: [{type: 'event', event: selectionEvent('p', 'm')}]}),
  }
  const {events} = await withSessionInspect(host).inspect(SESSION)
  assert.equal(events.length, 1)
})

test('an empty or non-string session id yields an empty read instead of a host call', async () => {
  let calls = 0
  const host = {list: async () => { calls += 1; return {records: []} }}
  const view = withSessionInspect(host)
  assert.deepEqual(await view.inspect(''), {meta: null, events: []})
  assert.deepEqual(await view.inspect(undefined), {meta: null, events: []})
  assert.equal(calls, 0)
})

test('the same host object always maps to the same wrapper', () => {
  const host = {list: async () => ({})}
  assert.equal(withSessionInspect(host), withSessionInspect(host))
  assert.notEqual(withSessionInspect(host), withSessionInspect({list: async () => ({})}))
})

test('asHeader prefers a nested header and never rewrites its fields', () => {
  const header = asHeader({header: {id: SESSION, cwd: 'D:\\w', origin: 'subagent'}}, SESSION)
  assert.deepEqual(header, {id: SESSION, cwd: 'D:\\w', origin: 'subagent'})
  assert.equal(asHeader({id: OTHER}, SESSION), null)
  assert.equal(asHeader(null, SESSION), null)
})

test('asEvents accepts both wrapped records and bare events, and drops unknown shapes', () => {
  const events = asEvents({items: [selectionEvent('p', 'm'), {type: 'event', event: {type: 'request/header', data: {}}}, null, {nope: true}]})
  assert.deepEqual(events.map((event) => event.type), ['model/selection', 'request/header'])
})

test('a cwd-bearing source outranks an earlier summary without cwd', async () => {
  const host = {
    list: async () => ({items: [{sessionId: SESSION, agentAvailable: true, updatedAt: 1, running: false, blank: true}]}),
    events: async () => ({records: []}),
  }
  const lookup = (key) => key === 'agents' ? {get: () => ({session: {header: {id: SESSION, cwd: 'D:\\work'}}})} : null
  const {meta} = await withSessionInspect(host, {lookup}).inspect(SESSION)
  assert.equal(meta.cwd, 'D:\\work')
})

test('a summary that publishes only sessionId is still returned so the root check can decide', async () => {
  const gaps = []
  const host = {
    list: async () => ({items: [{sessionId: SESSION, agentAvailable: false, updatedAt: 1, running: false, blank: true}]}),
    events: async () => ({records: []}),
  }
  const {meta} = await withSessionInspect(host, {diagnose: (kind, detail) => gaps.push([kind, detail])}).inspect(SESSION)
  assert.equal(meta.id, SESSION)
  assert.equal(meta.cwd, undefined)
  assert.deepEqual(gaps.map(([kind]) => kind), ['session-inspect-without-cwd'])
})

test('a host that answers no source reports the gap instead of an empty header', async () => {
  const gaps = []
  await withSessionInspect({}, {diagnose: (kind) => gaps.push(kind)}).inspect(SESSION)
  assert.deepEqual(gaps, ['session-inspect-unavailable'])
})
