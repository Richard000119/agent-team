import test from 'node:test'
import assert from 'node:assert/strict'
import { registerSessionLinkTools } from '../src/session-link-tools.js'

test('session_root_bind registers deliverIdentity as boolean in tool schema', () => {
  const registered = []
  const handle = registerSessionLinkTools({
    tools: {
      register: def => {
        registered.push(def)
        return () => {}
      },
    },
    defineTool: def => def,
    lookup: () => null,
    registry: { list: () => [] },
    run: async () => ({ ok: true }),
  })
  try {
    const bindTool = registered.find(t => t.name === 'session_root_bind')
    assert.ok(bindTool, 'session_root_bind must be registered')
    assert.equal(bindTool.parameters.deliverIdentity?.type, 'boolean')
    assert.equal(bindTool.parameters.expectedRevision?.type, 'number')
  } finally {
    handle.close()
  }
})
