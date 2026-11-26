import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createDispatchStore} from '../src/model-dispatch-store.js'
import {createModelDispatchApi} from '../src/model-dispatch-api.js'

// Defect recorded by the acceptance review of commit c6a54cd:
//
//   model-dispatch-api.js:52 used Promise.race([adapter.dispatch(...), timeout]).
//   When the timeout won, the race settled and the catch block returned the
//   `unknown` record, but the underlying adapter.dispatch call was NEVER
//   cancelled. The host could therefore keep creating the child session AFTER
//   the HTTP response had already returned.
//
//   Only the CLIENT-DISCONNECT path aborted (index.js binds request.signal).
//   The TIMEOUT path did not.
//
// The fix composes an internal AbortController with the caller's signal, so
// the signal actually handed to adapter.dispatch is aborted on either path.
//
// This test asserts the OBSERVABLE consequence: after a timeout, the signal
// the adapter received is aborted. A test that only asserted the returned
// status would pass against the defective code.

const PROMPT = 'hello'
const promptHash = `sha256:${createHash('sha256').update(PROMPT, 'utf8').digest('hex')}`

// Builds an API whose adapter NEVER resolves on its own - it only ends when
// the signal it was given is aborted. That is the shape of a host call that
// is still creating the child session when the deadline passes.
function makeHangingApi({signal, dispatchTimeoutMs = 50} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'dispatch-timeout-'))
  const store = createDispatchStore({root})
  const seen = {signal: 'NOT-CALLED', calls: 0, abortedAt: null}
  const source = {
    taskVersionToken: 'v',
    templateVersion: 'cli-worker-v1',
    templateHash: 't',
    promptText: PROMPT,
    promptHash,
  }
  const api = createModelDispatchApi({
    store,
    authorize: async () => true,
    dispatchTimeoutMs,
    resolveContext: async () => ({
      fingerprint: 'f',
      binding: {},
      parent: {id: 'root'},
      cwd: root,
      maxDepth: 1,
    }),
    resolveDispatchPrompt: async () => source,
    adapter: {
      resolveSelection: async (x) => x,
      dispatch: async (spec) => {
        seen.signal = spec.signal
        seen.calls++
        // Hang until the signal aborts, then report that we observed it.
        await new Promise((resolve) => {
          if (spec.signal?.aborted) {
            seen.abortedAt = 'already-aborted'
            return resolve()
          }
          spec.signal?.addEventListener('abort', () => {
            seen.abortedAt = 'aborted'
            resolve()
          }, {once: true})
        })
        return {childId: spec.childId, messageId: 'msg-1'}
      },
    },
    ...(signal === undefined ? {} : {signal}),
  })
  return {api, seen, store}
}

const prepareBody = {
  action: 'prepare',
  workspaceId: 'w',
  rootSessionId: 'r',
  taskRef: {
    taskId: 't',
    workspaceKey: 'wk',
    missionId: 'm',
    missionGeneration: 'mg',
    taskEntityId: 't',
    taskGeneration: 'tg',
  },
  expectedTaskVersionToken: 'v',
  choice: {mode: 'explicit', selection: {provider: 'p', model: 'm'}},
  requestId: 'p',
}

test('a dispatch timeout aborts the signal the adapter received', async () => {
  const {api, seen, store} = makeHangingApi({dispatchTimeoutMs: 50})

  const preview = await api.request(prepareBody)
  assert.equal(preview.ok, true, `prepare must succeed: ${JSON.stringify(preview.error)}`)

  const confirmed = await api.request({
    action: 'confirm',
    previewId: preview.data.previewId,
    previewHash: preview.data.previewHash,
    requestId: 'c',
    confirmed: true,
  })

  assert.equal(seen.calls, 1, 'the adapter must have been called')
  assert.ok(seen.signal, 'the adapter must receive a signal')
  assert.equal(typeof seen.signal.throwIfAborted, 'function',
    'the signal must be an AbortSignal, not undefined')

  // THE POINT OF THIS TEST: the timeout must have aborted the adapter's
  // signal. Without the fix the adapter keeps running and this stays null.
  assert.equal(seen.signal.aborted, true,
    'the dispatch timeout must abort the signal handed to the adapter')
  assert.equal(seen.abortedAt, 'aborted',
    'the adapter must observe the abort and stop waiting')

  // And the dispatch must not be reported as accepted.
  assert.notEqual(confirmed.data?.status, 'accepted',
    'a timed-out dispatch must not be recorded as accepted')
  store.close()
})

test('a caller abort during a hanging dispatch also aborts the adapter signal', async () => {
  const ac = new AbortController()
  const {api, seen, store} = makeHangingApi({signal: ac.signal, dispatchTimeoutMs: 60000})

  const preview = await api.request(prepareBody)
  assert.equal(preview.ok, true, `prepare must succeed: ${JSON.stringify(preview.error)}`)

  const pending = api.request({
    action: 'confirm',
    previewId: preview.data.previewId,
    previewHash: preview.data.previewHash,
    requestId: 'c',
    confirmed: true,
  })

  // Give the adapter a tick to register itself, then cancel.
  await new Promise((r) => setTimeout(r, 20))
  ac.abort(new Error('client disconnected'))

  const confirmed = await pending
  assert.equal(seen.calls, 1, 'the adapter must have been called')
  assert.equal(seen.signal.aborted, true,
    'the client disconnect must abort the signal handed to the adapter')
  assert.notEqual(confirmed.data?.status, 'accepted',
    'a cancelled dispatch must not be recorded as accepted')
  store.close()
})

test('an already-aborted caller signal aborts before the adapter is invoked', async () => {
  const ac = new AbortController()
  ac.abort(new Error('caller cancelled'))
  const {api, seen, store} = makeHangingApi({signal: ac.signal, dispatchTimeoutMs: 60000})

  const preview = await api.request(prepareBody)
  assert.equal(preview.ok, true, `prepare must succeed: ${JSON.stringify(preview.error)}`)

  const confirmed = await api.request({
    action: 'confirm',
    previewId: preview.data.previewId,
    previewHash: preview.data.previewHash,
    requestId: 'c',
    confirmed: true,
  })

  assert.equal(seen.calls, 1, 'the adapter must have been called')
  assert.equal(seen.signal.aborted, true,
    'an already-aborted caller signal must reach the adapter aborted')
  assert.notEqual(confirmed.data?.status, 'accepted',
    'a cancelled dispatch must not be recorded as accepted')
  store.close()
})

test('a dispatch that completes normally is unaffected and reports accepted', async () => {
  // Control action: the fix must not break the normal path.
  const root = mkdtempSync(join(tmpdir(), 'dispatch-timeout-ok-'))
  const store = createDispatchStore({root})
  const seen = {signal: null}
  const source = {
    taskVersionToken: 'v',
    templateVersion: 'cli-worker-v1',
    templateHash: 't',
    promptText: PROMPT,
    promptHash,
  }
  const api = createModelDispatchApi({
    store,
    authorize: async () => true,
    dispatchTimeoutMs: 5000,
    resolveContext: async () => ({
      fingerprint: 'f',
      binding: {},
      parent: {id: 'root'},
      cwd: root,
      maxDepth: 1,
    }),
    resolveDispatchPrompt: async () => source,
    adapter: {
      resolveSelection: async (x) => x,
      dispatch: async (spec) => {
        seen.signal = spec.signal
        spec.signal.throwIfAborted()
        return {childId: spec.childId, messageId: 'msg-1'}
      },
    },
  })

  const preview = await api.request(prepareBody)
  assert.equal(preview.ok, true)
  const confirmed = await api.request({
    action: 'confirm',
    previewId: preview.data.previewId,
    previewHash: preview.data.previewHash,
    requestId: 'c',
    confirmed: true,
  })

  assert.equal(confirmed.ok, true, `confirm must succeed: ${JSON.stringify(confirmed.error)}`)
  assert.equal(confirmed.data.status, 'accepted')
  assert.equal(seen.signal.aborted, false,
    'a completed dispatch must not be aborted')
  store.close()
})
