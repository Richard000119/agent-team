// The role picker ("组织候选根会话") and root binding list sessions through
// `session-root-list`, which inspects every session id in the workspace registry. The
// live `sessionController.inspect` only answers for an attached agent, so before this
// fallback every cold session was skipped — after a restart the picker silently listed
// zero sessions and the org/role binding form could not be submitted at all.
//
// These tests pin the adapter that the real root authority uses (createInspectAdapter):
// live inspect first, persisted header for cold sessions, and the original live error
// preserved when the session genuinely does not exist.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createInspectAdapter } from '../src/root-authority.js'

const header = { id: 'session-cold', cwd: 'D:/ws', title: 'cold' }

const controllerThrows = error => ({ inspect: async () => { throw error } })
const persistence = stat => ({ stat })

test('a cold session falls back to the persisted header when live inspect fails', async () => {
  const adapter = createInspectAdapter({
    lookup: key => key === 'sessionController'
      ? controllerThrows(Object.assign(new Error('not live'), { code: 'SESSION_NOT_FOUND' }))
      : key === 'sessionPersistence'
        ? persistence(async id => ({ header: { ...header, id } }))
        : null,
  })
  const view = await adapter.inspect('session-cold')
  assert.equal(view.meta.id, 'session-cold')
  assert.deepEqual(view.events, [], 'no events are invented for a cold session')
})

test('a live session keeps its own events and unions the durable model evidence', async () => {
  // Live inspect answers with control-plane events only; the model this session actually
  // chose is recorded in the durable log. Returning live alone is what left a bound
  // commander permanently `model-required`.
  let statCalls = 0
  const adapter = createInspectAdapter({
    lookup: key => key === 'sessionController'
      ? { inspect: async id => ({ meta: { ...header, id }, events: [{ type: 'session/event' }] }) }
      : {
          stat: async () => (statCalls += 1, { header: { ...header, id: 'session-live' } }),
          open: async () => ({
            read: async () => ({ eventState: 'ok', events: [{ type: 'model/selection', data: { provider: 'deepseek-official', model: 'deepseek-flash' } }] }),
            close: async () => {},
          }),
        },
  })
  const view = await adapter.inspect('session-live')
  assert.equal(statCalls, 1, 'the durable log is consulted for the missing evidence')
  assert.equal(view.meta.id, 'session-live', 'the live header stays authoritative')
  assert.deepEqual(view.events.map(event => event.type), ['model/selection', 'session/event'])
})

test('a live session with no readable durable log still answers with its own events', async () => {
  const adapter = createInspectAdapter({
    lookup: key => key === 'sessionController'
      ? { inspect: async id => ({ meta: { ...header, id }, events: [{ type: 'session/event' }] }) }
      : { stat: async () => null },
  })
  const view = await adapter.inspect('session-live')
  assert.equal(view.events.length, 1)
})

test('a genuinely missing session preserves the original live error', async () => {
  const original = Object.assign(new Error('gone'), { code: 'SESSION_NOT_FOUND' })
  const adapter = createInspectAdapter({
    lookup: key => key === 'sessionController' ? controllerThrows(original) : persistence(async () => null),
  })
  await assert.rejects(() => adapter.inspect('session-missing'), error => error === original)
})

test('a failing persistence store does not mask the live error', async () => {
  const original = Object.assign(new Error('boom'), { code: 'SESSION_NOT_FOUND' })
  const adapter = createInspectAdapter({
    lookup: key => key === 'sessionController'
      ? controllerThrows(original)
      : persistence(async () => { throw new Error('disk') }),
  })
  await assert.rejects(() => adapter.inspect('x'), error => error === original)
})

test('without a live controller the agent registry answers first', async () => {
  const adapter = createInspectAdapter({
    lookup: key => key === 'agents' ? { get: id => ({ session: { header: { ...header, id } } }) } : null,
  })
  const view = await adapter.inspect('session-agent')
  assert.equal(view.meta.id, 'session-agent')
})

test('a session unknown everywhere still raises SESSION_NOT_FOUND', async () => {
  const adapter = createInspectAdapter({ lookup: () => null })
  await assert.rejects(() => adapter.inspect('nope'), error => error.code === 'SESSION_NOT_FOUND')
})
