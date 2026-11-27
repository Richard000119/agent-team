// Role identity: the operator picks a role at dispatch time; it is frozen into the
// preview, becomes the worker's session identity (role:<name>) and appears in the
// generated title through the prompt's first line.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createModelDispatchApi } from '../src/model-dispatch-api.js'
import { createDispatchStore } from '../src/model-dispatch-store.js'

const text = 'frozen body'
const source = () => ({ taskVersionToken: 'v', templateVersion: 'cli-worker-v2', templateHash: 't', promptText: text, promptHash: 'sha256:' + createHash('sha256').update(text).digest('hex') })
const ref = { workspaceId: 'w', taskId: 'T1', workspaceKey: 'wk', missionId: 'm', missionGeneration: 'mg', taskEntityId: 't', taskGeneration: 'tg' }

function fixture(t) {
  const store = createDispatchStore({ root: mkdtempSync(join(tmpdir(), 'role-')) })
  const started = []
  const api = createModelDispatchApi({
    store, readAuth: async () => true, now: () => 0, ttlMs: 100000,
    childStatus: async () => 'present',
    resolveContext: async () => ({ fingerprint: 'f', parent: { id: 'r' }, cwd: 'c', maxDepth: 1 }),
    resolveDispatchPrompt: async () => source(),
    adapter: { resolveSelection: async x => x, dispatch: async () => { throw new Error('subagent path must not run') } },
    startWorker: async spec => { started.push(spec); return { sessionId: spec.sessionId, roleBound: true } },
  })
  t.after(() => store.close())
  const prepare = (id, role) => api.request({ action: 'prepare', workspaceId: 'w', rootSessionId: 'r', taskRef: ref, role, expectedTaskVersionToken: 'v', choice: { mode: 'explicit', selection: { provider: 'p', model: 'm' } }, requestId: id })
  return { api, prepare, started }
}

test('the chosen role is frozen into the preview and forwarded to the worker', async t => {
  const f = fixture(t)
  const preview = (await f.prepare('p1', '后端开发工程师')).data
  assert.equal(preview.role, '后端开发工程师')
  const done = await f.api.request({ action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: 'c1', confirmed: true })
  assert.equal(done.data.status, 'accepted')
  assert.equal(done.data.role, '后端开发工程师')
  assert.equal(done.data.roleBound, true)
  assert.equal(f.started[0].role, '后端开发工程师')
})

test('omitting the role keeps the dispatch valid and records no role', async t => {
  const f = fixture(t)
  const preview = (await f.prepare('p1', '')).data
  assert.equal(preview.role, null)
  const done = await f.api.request({ action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: 'c1', confirmed: true })
  assert.equal(done.data.status, 'accepted')
  assert.equal(done.data.role, null)
})

test('a role that is not a plain short string is rejected', async t => {
  const f = fixture(t)
  const response = await f.prepare('p1', 123)
  assert.equal(response.ok, false)
  assert.equal(response.error.code, 'INVALID_FIELD')
})
