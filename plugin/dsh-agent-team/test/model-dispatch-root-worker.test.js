// Plan B: the dispatched worker is a TOP-LEVEL session (its own identity in the sidebar),
// not a subagent of the commander. When the host can create sessions, confirm goes through
// startWorker and records the created session id as the dispatch child.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createModelDispatchApi } from '../src/model-dispatch-api.js'
import { createDispatchStore } from '../src/model-dispatch-store.js'

const text = 'frozen worker prompt'
const source = { taskVersionToken: 'v', templateVersion: 'cli-worker-v1', templateHash: 't', promptText: text, promptHash: 'sha256:' + createHash('sha256').update(text).digest('hex') }
const ref = { workspaceId: 'w', taskId: 'AUDIT-001', workspaceKey: 'wk', missionId: 'm', missionGeneration: 'mg', taskEntityId: 't', taskGeneration: 'tg' }

function fixture(t, { fail = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'model-root-worker-'))
  const store = createDispatchStore({ root })
  const started = []
  const api = createModelDispatchApi({
    store, readAuth: async () => true, now: () => 0, ttlMs: 100000,
    childStatus: async () => 'present',
    resolveContext: async () => ({ fingerprint: 'f', parent: { id: 'r' }, cwd: root, maxDepth: 1 }),
    resolveDispatchPrompt: async () => source,
    adapter: { resolveSelection: async x => x, dispatch: async () => { throw new Error('subagent path must not run') } },
    startWorker: async spec => {
      started.push(spec)
      if (fail) throw Object.assign(new Error(fail), { code: fail })
      return { sessionId: spec.sessionId }
    },
  })
  t.after(() => { store.close() })
  const prepare = id => api.request({ action: 'prepare', workspaceId: 'w', rootSessionId: 'r', taskRef: ref, expectedTaskVersionToken: 'v', choice: { mode: 'explicit', selection: { provider: 'p', model: 'm' } }, requestId: id })
  return { api, prepare, started }
}

test('confirm creates a top-level worker session and records it as the child', async t => {
  const f = fixture(t)
  const preview = (await f.prepare('p1')).data
  const done = await f.api.request({ action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: 'c1', confirmed: true })
  assert.equal(done.data.status, 'accepted')
  assert.equal(done.data.workerKind, 'root-session')
  assert.match(done.data.childId, /^session-/, 'the recorded child is the real top-level session id')
  assert.equal(f.started.length, 1)
  assert.equal(f.started[0].prompt, text)
  assert.deepEqual(f.started[0].selection, { provider: 'p', model: 'm' })
  assert.match(f.started[0].sessionId, /^session-/)
})

test('a worker creation failure is recorded with its code and stays retryable', async t => {
  const f = fixture(t, { fail: 'DELIVERY_REJECTED' })
  const preview = (await f.prepare('p1')).data
  const failed = await f.api.request({ action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: 'c1', confirmed: true })
  assert.equal(failed.data.status, 'failed')
  assert.equal(failed.data.errorCode, 'DELIVERY_REJECTED')
})
