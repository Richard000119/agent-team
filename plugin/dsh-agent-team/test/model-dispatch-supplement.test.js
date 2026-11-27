// The dispatch supplement: operators (or an AI draft they paste) can append extra
// instructions. It must be frozen with the body and hashed, never accepted at confirm
// time, and never silently dropped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { makePrompt } from '../src/model-dispatch-adapter.js'
import { createModelDispatchApi } from '../src/model-dispatch-api.js'
import { createDispatchStore } from '../src/model-dispatch-store.js'

const hash = text => 'sha256:' + createHash('sha256').update(text, 'utf8').digest('hex')
const snapshot = { project: { slug: 'demo' }, tasks: { tasks: [{ id: 'T1' }] }, goalText: 'goal' }
const taskRef = { workspaceId: 'w', taskId: 'T1', workspaceKey: 'wk', missionId: 'm', missionGeneration: 'mg', taskEntityId: 't', taskGeneration: 'tg' }

test('makePrompt appends the supplement and hashes the final body', () => {
  const base = makePrompt({ snapshot, taskRef, rootSessionId: 's', workspacePath: 'p' })
  const withExtra = makePrompt({ snapshot, taskRef, rootSessionId: 's', workspacePath: 'p', promptExtra: '只跑 3 个相关用例' })
  assert.ok(withExtra.promptText.includes('补充提示（操作者提供，优先遵守）：'))
  assert.ok(withExtra.promptText.includes('只跑 3 个相关用例'))
  assert.ok(withExtra.promptText.length > base.promptText.length)
  assert.equal(withExtra.promptHash, hash(withExtra.promptText))
  assert.notEqual(withExtra.promptHash, base.promptHash)
})

test('blank supplement changes nothing', () => {
  const base = makePrompt({ snapshot, taskRef, rootSessionId: 's', workspacePath: 'p' })
  const blank = makePrompt({ snapshot, taskRef, rootSessionId: 's', workspacePath: 'p', promptExtra: '   ' })
  assert.equal(blank.promptText, base.promptText)
  assert.equal(blank.promptHash, base.promptHash)
})

function fixture(t) {
  const store = createDispatchStore({ root: mkdtempSync(join(tmpdir(), 'supp-')) })
  const seen = []
  const api = createModelDispatchApi({
    store, readAuth: async () => true, now: () => 0, ttlMs: 100000,
    resolveContext: async () => ({ fingerprint: 'f', parent: { id: 'r' }, cwd: 'c', maxDepth: 1 }),
    resolveDispatchPrompt: async input => {
      seen.push({ role: input.role, promptExtra: input.promptExtra })
      const text = 'body'
      return { taskVersionToken: 'v', templateVersion: 'cli-worker-v4', templateHash: 't', promptText: text, promptHash: hash(text), slug: 'demo', reportPath: 'artifacts/AUDIT-001.md' }
    },
    adapter: { resolveSelection: async x => x, dispatch: async () => { throw new Error('no') } },
    startWorker: async spec => ({ sessionId: spec.sessionId, roleBound: true }),
  })
  t.after(() => store.close())
  const prepare = (id, extra) => api.request({ action: 'prepare', workspaceId: 'w', rootSessionId: 'r', taskRef, role: '后端开发工程师', promptExtra: extra, expectedTaskVersionToken: 'v', choice: { mode: 'explicit', selection: { provider: 'p', model: 'm' } }, requestId: id })
  return { api, prepare, seen }
}

test('the supplement is forwarded once during prepare and frozen into the preview', async t => {
  const f = fixture(t)
  const preview = (await f.prepare('p1', '预算 10 分钟，只跑相关用例')).data
  assert.equal(preview.promptExtra, '预算 10 分钟，只跑相关用例')
  assert.equal(preview.slug, 'demo')
  assert.equal(preview.reportPath, 'artifacts/AUDIT-001.md')
  assert.equal(f.seen[0].promptExtra, '预算 10 分钟，只跑相关用例')
  assert.equal(f.seen[0].role, '后端开发工程师')
  const done = await f.api.request({ action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: 'c1', confirmed: true })
  assert.equal(done.data.status, 'accepted')
  assert.equal(f.seen.length, 2, 'confirm re-reads the source from the frozen preview, not from client input')
})

test('an oversized supplement is rejected before any preview exists', async t => {
  const f = fixture(t)
  const response = await f.prepare('p1', 'x'.repeat(4001))
  assert.equal(response.ok, false)
  assert.equal(response.error.code, 'INVALID_FIELD')
})
