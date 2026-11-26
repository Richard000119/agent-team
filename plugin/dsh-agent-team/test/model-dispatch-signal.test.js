import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createDispatchStore} from '../src/model-dispatch-store.js'
import {createModelDispatchApi} from '../src/model-dispatch-api.js'

// The host's startActivation consumes `signal` unconditionally.
// From the extracted host package (@deepseek-ai/dsh-subagent lib/index.js):
//
//   L3036 async startActivation(spec) { ... }
//   L3042   signal: spec.signal                       <- forwarded verbatim
//   L3047   manager.startLocal(spec)
//   L1674   materialize(): inputs.signal.throwIfAborted()   <- UNCONDITIONAL
//
// The plugin's adapter forwards `signal` straight into startActivation.
// If the API omits it, spec.signal is undefined and
// `undefined.throwIfAborted()` throws TypeError BEFORE the child session is
// created. That is the difference between "accepted" and "actually ran".

// A stand-in for the host's signal consumption, reproducing the exact
// behaviour at dsh-subagent L1674 / L1767.
const hostSignalGate = async (signal) => {
  signal.throwIfAborted() // dsh-subagent L1674
  return {childId: 'child-1', messageId: 'msg-1'}
}

const PROMPT = 'hello'
const promptHash = `sha256:${createHash('sha256').update(PROMPT, 'utf8').digest('hex')}`

function makeApi({signal} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'dispatch-signal-'))
  const store = createDispatchStore({root})
  const seen = {signal: 'NOT-CALLED', calls: 0}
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
        // The host echoes back the reserved childId; the API verifies it
        // matches the id it pre-generated (model-dispatch-api.js L53).
        const result = await hostSignalGate(spec.signal)
        return {...result, childId: spec.childId}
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

test('the API forwards a real AbortSignal to the adapter, and the host signal gate accepts it', async () => {
  const ac = new AbortController()
  const {api, seen, store} = makeApi({signal: ac.signal})

  const preview = await api.request(prepareBody)
  assert.equal(preview.ok, true, `prepare must succeed: ${JSON.stringify(preview.error)}`)

  const confirmed = await api.request({
    action: 'confirm',
    previewId: preview.data.previewId,
    previewHash: preview.data.previewHash,
    requestId: 'c',
    confirmed: true,
  })

  // The signal must have reached the adapter as a real AbortSignal.
  assert.equal(seen.calls, 1, 'the adapter must have been called')
  assert.ok(seen.signal, 'the adapter must receive a signal')
  assert.equal(typeof seen.signal.throwIfAborted, 'function',
    'the signal must be an AbortSignal, not undefined')
  // The API composes its own controller with the caller's signal so that BOTH
  // a client disconnect and an internal timeout can cancel the activation
  // (see model-dispatch-timeout-abort.test.js). The contract is therefore
  // "a live, non-aborted signal reaches the adapter" - not "the caller's
  // signal object is forwarded verbatim".
  assert.equal(seen.signal.aborted, false,
    'the adapter must receive a signal that is not aborted')

  // And the host's own gate must accept it (this is what used to throw).
  assert.equal(confirmed.ok, true, `confirm must succeed: ${JSON.stringify(confirmed.error)}`)
  assert.equal(confirmed.data.status, 'accepted')
  store.close()
})

test('without a signal the host gate throws TypeError - the defect this fix removes', async () => {
  // This is the regression anchor: it documents the exact failure mode.
  await assert.rejects(
    () => hostSignalGate(undefined),
    (e) => e instanceof TypeError && /throwIfAborted/.test(e.message),
    'an undefined signal must reproduce the host TypeError',
  )
})

test('an already-aborted signal cancels before the child session is created', async () => {
  const ac = new AbortController()
  ac.abort(new Error('caller cancelled'))
  const {api, seen, store} = makeApi({signal: ac.signal})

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
  assert.equal(seen.signal.aborted, true, 'the signal must be observable as aborted')
  // The dispatch must not report success when the caller had already cancelled.
  assert.notEqual(confirmed.data?.status, 'accepted',
    'a cancelled dispatch must not be recorded as accepted')
  store.close()
})
