// A plugin-state reset moves `.agent-team-session-roots/roots.sqlite3` away, so the
// browser's local "ensure" record keeps pointing at an operation the server no longer
// knows. `session-root-inspect` and `session-root-abandon` then both answer 404
// OPERATION_NOT_FOUND, and because `rootOperationUncertain` stays true the binding panel
// is blocked forever ("上一步会话操作结果未知，可查证原请求或作废记录" with two dead ends).
//
// A 404 is a conclusive answer, so the local record must be rewritten as resolved rather
// than kept "uncertain". These tests pin that rewrite AND its wiring into the real
// handlers (a helper-only test would not prove the panel actually uses it).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { missingOperationRecord, rootOperationUncertain } from '../src/role-binding-form.js'

const sourceUrl = new URL('../src/client.js', import.meta.url)

const staleEnsure = {
  operationId: '9d97b70b-7850-443d-906a-a308c1b0fa87',
  input: { workspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5', mode: 'new', modelPolicy: 'explicit' },
  operation: {
    action: 'ensure',
    state: 'unknown',
    requestedSessionId: 'session-2746eff9-2874-4900-814a-48e4869c184c',
    sessionId: 'session-2746eff9-2874-4900-814a-48e4869c184c',
    error: { code: 'WORKSPACE_FORBIDDEN' },
  },
}

test('a stale unknown record is uncertain before the rewrite and resolved after it', () => {
  assert.equal(rootOperationUncertain(staleEnsure), true)
  const resolved = missingOperationRecord(staleEnsure, { at: '2026-11-27T06:00:00.000Z' })
  assert.equal(rootOperationUncertain(resolved), false, 'the binding panel must unblock')
  assert.equal(resolved.operation.state, 'rejected')
  assert.equal(resolved.operation.resolvedBy, 'server-not-found')
  assert.equal(resolved.operation.error.code, 'OPERATION_NOT_FOUND')
  assert.equal(resolved.checked, true)
  assert.equal(resolved.serverRecord, 'not-found')
  assert.equal(resolved.checkedAt, '2026-11-27T06:00:00.000Z')
})

test('the rewrite preserves the ids needed to trace or bind the host session by hand', () => {
  const resolved = missingOperationRecord(staleEnsure)
  assert.equal(resolved.operationId, staleEnsure.operationId)
  assert.equal(resolved.operation.requestedSessionId, 'session-2746eff9-2874-4900-814a-48e4869c184c')
  assert.equal(resolved.operation.sessionId, 'session-2746eff9-2874-4900-814a-48e4869c184c')
  assert.deepEqual(resolved.input, staleEnsure.input)
  assert.equal(staleEnsure.operation.state, 'unknown', 'the input record must not be mutated')
})

test('a record with no operation object at all is also resolved', () => {
  const bare = { operationId: 'op-1' }
  assert.equal(rootOperationUncertain(bare), true)
  const resolved = missingOperationRecord(bare)
  assert.equal(rootOperationUncertain(resolved), false)
  assert.equal(resolved.operationId, 'op-1')
  assert.equal(resolved.operation.state, 'rejected')
})

test('the real inspect and abandon handlers both use the rewrite', () => {
  const source = readFileSync(sourceUrl, 'utf8')
  const inspect = source.slice(source.indexOf('function inspectWork'), source.indexOf('function abandonWork'))
  const abandon = source.slice(source.indexOf('function abandonWork'), source.indexOf('function send('))
  assert.ok(inspect.length > 0 && abandon.length > 0, 'handlers must exist in the client source')
  assert.match(inspect, /OPERATION_NOT_FOUND/)
  assert.match(inspect, /missingOperationRecord\(work\)/)
  assert.match(abandon, /OPERATION_NOT_FOUND/)
  assert.match(abandon, /missingOperationRecord\(work\)/)
})
