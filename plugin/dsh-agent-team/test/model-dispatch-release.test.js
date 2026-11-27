// A dispatch that never produced a child must not keep occupying its task forever.
// The status query proves the child is absent and releases the occupancy; only an
// explicit cancel or that proof releases it (a timeout may still create a child).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createModelDispatchApi } from '../src/model-dispatch-api.js'
import { createDispatchStore } from '../src/model-dispatch-store.js'

const text = 'frozen body'
const source = { taskVersionToken: 'v', templateVersion: 'cli-worker-v1', templateHash: 't', promptText: text, promptHash: 'sha256:' + createHash('sha256').update(text).digest('hex') }
const ref = { workspaceId: 'w', taskId: 't', workspaceKey: 'wk', missionId: 'm', missionGeneration: 'mg', taskEntityId: 't', taskGeneration: 'tg' }

function fixture(t, { childStatus = async () => 'absent' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'model-release-'))
  const store = createDispatchStore({ root })
  let calls = 0
  const api = createModelDispatchApi({
    store, readAuth: async () => true, now: () => 0, ttlMs: 100000,
    childStatus,
    resolveContext: async () => ({ fingerprint: 'f', parent: { id: 'r' }, cwd: root, maxDepth: 1 }),
    resolveDispatchPrompt: async () => source,
    adapter: { resolveSelection: async x => x, dispatch: async () => { calls++; throw Object.assign(new Error('host refused'), { code: 'PARENT_NOT_LIVE' }) } },
  })
  t.after(() => { store.close() })
  const prepare = id => api.request({ action: 'prepare', workspaceId: 'w', rootSessionId: 'r', taskRef: ref, expectedTaskVersionToken: 'v', choice: { mode: 'explicit', selection: { provider: 'p', model: 'm' } }, requestId: id })
  return { api, prepare, store, calls: () => calls }
}

test('a failed confirm records the host code instead of unknown', async t => {
  const f = fixture(t)
  const preview = (await f.prepare('p1')).data
  const confirmed = await f.api.request({ action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: 'c1', confirmed: true })
  assert.equal(confirmed.data.status, 'failed')
  assert.equal(confirmed.data.errorCode, 'PARENT_NOT_LIVE')
  assert.equal(confirmed.data.errorMessage, 'host refused')
})

test('status proves the child absent and releases the task for a fresh confirm', async t => {
  const f = fixture(t)
  const first = (await f.prepare('p1')).data
  const failed = (await f.api.request({ action: 'confirm', previewId: first.previewId, previewHash: first.previewHash, requestId: 'c1', confirmed: true })).data
  const second = (await f.prepare('p2')).data
  const blocked = await f.api.request({ action: 'confirm', previewId: second.previewId, previewHash: second.previewHash, requestId: 'c2', confirmed: true })
  assert.equal(blocked.error?.code, 'PENDING_DISPATCH_EXISTS', 'occupancy is kept until the host proves the child is absent')
  const status = await f.api.request({ action: 'status', dispatchId: failed.dispatchId })
  assert.equal(status.data.status, 'failed')
  assert.equal(status.data.hostChild, 'absent')
  assert.equal(status.data.errorCode, 'PARENT_NOT_LIVE', 'the recorded host code is kept')
  const retry = await f.api.request({ action: 'confirm', previewId: second.previewId, previewHash: second.previewHash, requestId: 'c2', confirmed: true })
  assert.equal(retry.ok, true)
  assert.notEqual(retry.data?.dispatchId, failed.dispatchId)
  assert.equal(f.calls(), 2)
})

test('an explicit cancel releases the occupancy', async t => {
  const f = fixture(t, { childStatus: async () => 'unknown' })
  const preview = (await f.prepare('p1')).data
  const failed = (await f.api.request({ action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: 'c1', confirmed: true })).data
  const cancelled = await f.api.request({ action: 'cancel', dispatchId: failed.dispatchId })
  assert.equal(cancelled.ok, true)
  assert.equal(cancelled.data.status, 'failed')
  const again = (await f.prepare('p2')).data
  const retry = await f.api.request({ action: 'confirm', previewId: again.previewId, previewHash: again.previewHash, requestId: 'c2', confirmed: true })
  assert.equal(retry.ok, true)
})

test("listKind exposes dispatch records for the report sweep", async t => {
  const f = fixture(t)
  const preview = (await f.prepare('p1')).data
  await f.api.request({ action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: 'c1', confirmed: true })
  const list = f.store.listKind('dispatch')
  assert.equal(list.length, 1)
  assert.equal(list[0].status, 'failed')
})
