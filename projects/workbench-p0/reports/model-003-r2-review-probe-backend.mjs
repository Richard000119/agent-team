// MODEL-003 R2 review probe A — does the in-place "re-prepare" actually succeed on the REAL backend
// after SOURCE_OR_TEMPLATE_CHANGED? Real store + real api + a source resolver whose token moves.
import { writeFile, mkdtemp } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PLUGIN = 'D:/技术研发部/agent-team/plugin/dsh-agent-team/'
const OUT = 'D:/技术研发部/agent-team/projects/workbench-p0/reports/model-003-r2-review-probe-backend-utf8.txt'
const imp = p => import(pathToFileURL(PLUGIN + p).href)
const sha = s => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex')
const results = []
const check = (id, ok, detail) => { results.push({ id, ok, detail }); return ok }

const PROMPT_A = '冻结正文A\r\n中文|数据\n'
const PROMPT_B = '冻结正文B（来源已变化）\r\n中文|数据\n'
const makeSource = (token, text) => ({
  taskVersionToken: token, templateVersion: 'cli-worker-v1', templateHash: 'sha256:tpl',
  promptText: text, promptHash: `sha256:${sha(text)}`,
  sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: { 'projects/workbench-p0/tasks.json': token } },
})
const taskRef = { workspaceId: 'w', workspaceKey: randomUUID(), missionId: randomUUID(), missionGeneration: randomUUID(), taskEntityId: randomUUID(), taskGeneration: randomUUID(), taskId: 'MODEL-003' }

const dir = await mkdtemp(join(tmpdir(), 'm003-r2-'))
const { createDispatchStore } = await imp('src/model-dispatch-store.js')
const { createModelDispatchApi } = await imp('src/model-dispatch-api.js')
const store = createDispatchStore({ root: dir })
const server = { source: makeSource('sha256:T1', PROMPT_A), dispatchCalls: 0 }
const api = createModelDispatchApi({
  store, authorize: async () => true,
  resolveContext: async () => ({ fingerprint: 'ctx-fp', binding: {}, parent: { id: 'root' }, cwd: dir, maxDepth: 1 }),
  resolveDispatchPrompt: async () => server.source,
  adapter: { resolveSelection: async s => s, dispatch: async ({ childId }) => { server.dispatchCalls++; return { childId } } },
})
const prepareBody = token => ({ action: 'prepare', workspaceId: 'w', rootSessionId: 'r', taskRef, expectedTaskVersionToken: token, choice: { mode: 'explicit', selection: { provider: 'p', model: 'm' } }, requestId: randomUUID() })
const confirmBody = (p, id = randomUUID()) => ({ action: 'confirm', previewId: p.previewId, previewHash: p.previewHash, requestId: id, confirmed: true })

// 1. prepare against T1
const p1 = (await api.request(prepareBody('sha256:T1'))).data
check('B1 prepare with the current token succeeds and freezes prompt A', !!p1?.previewId && p1.taskVersionToken === 'sha256:T1', { token: p1?.taskVersionToken })

// 2. the task source changes server-side
server.source = makeSource('sha256:T2', PROMPT_B)

// 3. the old preview can no longer be confirmed
const c1 = await api.request(confirmBody(p1))
check('B2 after the source change the old preview confirm is 409 SOURCE_OR_TEMPLATE_CHANGED', c1.ok === false && c1.status === 409 && c1.error.code === 'SOURCE_OR_TEMPLATE_CHANGED', { code: c1.error?.code, dispatchCalls: server.dispatchCalls })

// 4. the UI's in-place re-prepare re-sends the client's OLD token (src/client.js prepare() uses source.taskVersionToken)
const rePrepareOld = await api.request(prepareBody('sha256:T1'))
check('B3 the UI in-place re-prepare (old token, new requestId) is rejected again with the SAME 409 on the real api', rePrepareOld.ok === false && rePrepareOld.status === 409 && rePrepareOld.error.code === 'SOURCE_OR_TEMPLATE_CHANGED', { code: rePrepareOld.error?.code })

// 5. only a refreshed token (i.e. the operator also pressing 读取任务来源) makes it succeed
const rePrepareFresh = await api.request(prepareBody('sha256:T2'))
const p2 = rePrepareFresh.data
check('B4 re-prepare succeeds only after the source token is refreshed', rePrepareFresh.ok === true && !!p2?.previewId && p2.taskVersionToken === 'sha256:T2', { ok: rePrepareFresh.ok, token: p2?.taskVersionToken })
check('B5 the refreshed preview has a new previewId and freezes the new prompt', p2 && p2.previewId !== p1.previewId && p2.promptHash === `sha256:${sha(PROMPT_B)}`, { old: p1.previewId, fresh: p2?.previewId })

// 6. confirming the fresh preview creates exactly once; the stale preview still cannot be confirmed
const okConfirm = await api.request(confirmBody(p2))
check('B6 the fresh preview confirms (accepted) and creates exactly one dispatch', okConfirm.ok === true && okConfirm.data.status === 'accepted' && server.dispatchCalls === 1, { status: okConfirm.data?.status, dispatchCalls: server.dispatchCalls })
const staleAgain = await api.request(confirmBody(p1))
check('B7 the old preview never revives (still 409, no second create)', staleAgain.ok === false && staleAgain.status === 409 && server.dispatchCalls === 1, { code: staleAgain.error?.code, dispatchCalls: server.dispatchCalls })

// 7. same-id retry of the fresh confirm stays idempotent
const sameBody = confirmBody(p2, randomUUID())
const first = await api.request(sameBody)
const retry = await api.request(sameBody)
check('B8 same-id byte-identical confirm retry is idempotent (one create)', first.ok && retry.ok && first.data.dispatchId === retry.data.dispatchId && server.dispatchCalls === 1, { dispatchCalls: server.dispatchCalls })

store.close()
const failed = results.filter(r => !r.ok)
await writeFile(OUT, JSON.stringify({ probe: 'model-003 R2 real-backend re-prepare effectiveness', at: new Date().toISOString(), results, failed: failed.map(f => f.id) }, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ total: results.length, failed: failed.map(f => f.id), dispatchCalls: server.dispatchCalls }, null, 2))