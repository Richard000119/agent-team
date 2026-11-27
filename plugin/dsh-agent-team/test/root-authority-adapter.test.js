import test from 'node:test'
import assert from 'node:assert/strict'
import {createComposedAdapter} from '../src/root-authority.js'

// The owner-scope authority is what `project-commanders-ensure` calls. It used to build an
// inspect-only adapter, so `session-root-service.ensureRoot` died on
// `adapter.available is not a function` before it could ever create a session.
test('authority adapter exposes the whole host surface the root service calls', () => {
  const adapter = createComposedAdapter({lookup: () => ({create(){}, inspect(){}, selectModel(){}})})
  for (const name of ['available', 'inspect', 'create', 'selectModel']) assert.equal(typeof adapter[name], 'function', name)
  assert.equal(adapter.available(), true)
})

test('authority adapter reports availability as false when the controller is absent', () => {
  const adapter = createComposedAdapter({lookup: () => undefined})
  assert.equal(adapter.available(), false)
  assert.throws(() => adapter.create({}), error => error.code === 'HOST_UNAVAILABLE')
})

test('inspect still degrades to the persisted log and keeps its diagnostics', async () => {
  const events = [{type: 'model/selection', data: {provider: 'deepseek-official', model: 'deepseek-flash'}}]
  const adapter = createComposedAdapter({
    lookup: key => key === 'sessionPersistence'
      ? {stat: async id => ({header: {sessionId: id}}), open: async () => ({read: async () => ({events, eventState: 'ok'}), close: async () => {}})}
      : undefined,
  })
  const result = await adapter.inspect('session-1')
  assert.equal(result.meta.sessionId, 'session-1')
  assert.deepEqual(result.events, events)
  assert.ok(Array.isArray(adapter.diagnostics) && adapter.diagnostics.length > 0)
})
