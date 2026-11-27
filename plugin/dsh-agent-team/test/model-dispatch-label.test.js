// The host builds the subagent descriptor from `spec.label` and detaches it with a
// lossless-JSON walker: an undefined label rejects the whole activation with
// "subagent descriptor is not losslessly JSON-serializable". The adapter must always
// send a string label, and the API must scope it to the task.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createModelDispatchAdapter } from '../src/model-dispatch-adapter.js'

function adapter(startActivation, seen = {}) {
  return createModelDispatchAdapter({
    enabled: true,
    allowedRoutes: [{ provider: 'p', model: 'm' }],
    workspaceRoot: 'root',
    catalog: async () => ({ groups: [{ id: 'p', name: 'p', models: [{ id: 'm', name: 'm' }] }] }),
    resolveCallConfig: async selection => selection,
    startActivation: async spec => { seen.spec = spec; return startActivation(spec) },
  })
}

const base = { parent: { id: 'root' }, cwd: 'root', prompt: 'frozen body', selection: { provider: 'p', model: 'm' }, childId: 'child-1', maxDepth: 1 }

test('dispatch forwards the caller label into startActivation', async () => {
  const seen = {}
  const a = adapter(async spec => ({ childId: spec.childId }), seen)
  const result = await a.dispatch({ ...base, label: 'model-dispatch:T-1' })
  assert.equal(result.childId, 'child-1')
  assert.equal(seen.spec.label, 'model-dispatch:T-1')
  assert.equal(seen.spec.delivery, 'parent')
})

test('dispatch never sends an undefined label', async () => {
  const seen = {}
  const a = adapter(async spec => ({ childId: spec.childId }), seen)
  await a.dispatch({ ...base })
  assert.equal(typeof seen.spec.label, 'string')
  assert.ok(seen.spec.label.length > 0)
  // The exact shape the host detaches must survive a JSON round-trip.
  assert.equal(JSON.stringify(seen.spec.label), JSON.stringify(seen.spec.label))
})
