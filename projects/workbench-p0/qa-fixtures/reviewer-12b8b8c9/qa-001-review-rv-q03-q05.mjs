// Reviewer Q03 true cross-process CAS (two Python processes + third read), Q04 idempotency /
// stale revision / lost-response recovery, Q05 real external kill at BEGIN / pre-COMMIT / post-COMMIT.
import {spawn} from 'node:child_process'
import {writeFile, mkdir, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {newFixture, basePlan, rec, sha, shaFile, pyInspect, pyKill, PY, PY_CAS, PLUGIN, TMP} from './qa-001-review-rv-support.mjs'

const R = rec('rv-q03-q04-q05')
const STORE_PY = join(PLUGIN, 'src', 'p0-store.py')
const H = t => sha(Buffer.from(t, 'utf8'))
const f = await newFixture({tag: 'rv-tx', authority: async () => ({canConfirmLocalPlans: true, actor: {kind: 'human', id: 'rv-fixture-human', evidenceRef: 'reviewer'}})})
const first = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: basePlan()})
R.check('Q03.setup-save-rev1', first.ok === true && first.data.revision === 1, first.error)
const insp0 = await pyInspect(f.root)

// ---------------- Q03 genuine cross-process CAS ----------------
const payloadPath = join(TMP, 'rv-q03-payload-' + Date.now() + '.json')
await writeFile(payloadPath, JSON.stringify(basePlan()), 'utf8')
const barrier = join(TMP, 'rv-q03-barrier-' + Date.now())
await mkdir(barrier, {recursive: true})
const startMs = Date.now() + 3000
function casChild(id, requestId) {
  const child = spawn(PY, ['-X', 'utf8', PY_CAS, STORE_PY, f.root, payloadPath, f.draftId, '1', requestId, String(startMs), barrier, id, f.scope.workspaceKey, f.scope.missionIdentity.missionId, f.scope.missionIdentity.generation], {shell: false, windowsHide: true, env: {...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1'}, stdio: ['ignore', 'pipe', 'pipe']})
  let out = '', err = ''
  child.stdout.on('data', c => { out += c })
  child.stderr.on('data', c => { err += c })
  const done = new Promise(r => child.on('close', (code, signal) => r({code, signal, out, err, pid: child.pid})))
  return {done}
}
const reqA = randomUUID(), reqB = randomUUID()
const a = casChild('A', reqA), b = casChild('B', reqB)
const [ra, rb] = await Promise.all([a.done, b.done])
R.check('Q03.both-children-exit-0', ra.code === 0 && rb.code === 0, {a: {code: ra.code, err: ra.err.slice(0, 300)}, b: {code: rb.code, err: rb.err.slice(0, 300)}})
const pa = JSON.parse(ra.out.trim().split('\n').pop())
const pb = JSON.parse(rb.out.trim().split('\n').pop())
R.check('Q03.distinct-os-processes', ra.pid !== rb.pid && pa.pid === ra.pid && pb.pid === rb.pid, {pidA: ra.pid, pidB: rb.pid, innerA: pa.pid, innerB: pb.pid})
R.check('Q03.clock-barrier-overlap', pa.t0 <= pb.t1 && pb.t0 <= pa.t1, {a: [pa.t0, pa.t1], b: [pb.t0, pb.t1], startMs})
const oks = [pa.result, pb.result].filter(x => x.ok === true)
const conflicts = [pa.result, pb.result].filter(x => x.ok === false && x.error?.code === 'REVISION_CONFLICT' && x.status === 409)
R.check('Q03.exactly-one-success-one-409', oks.length === 1 && conflicts.length === 1, [pa.result.ok, pb.result.ok, pa.result.error?.code, pb.result.error?.code])
const insp1 = await pyInspect(f.root)
R.check('Q03.third-process-read-single-revision', insp1.integrity === 'ok' && insp1.fk.length === 0 && insp1.revisions.length === 1 && insp1.revisions[0][1] === 2 && insp1.counts.draft_versions === insp0.counts.draft_versions + 1 && insp1.counts.requests === insp0.counts.requests + 1, {revision: insp1.revisions[0], versions: insp1.counts.draft_versions, requests: insp1.counts.requests, beforeVersions: insp0.counts.draft_versions, beforeRequests: insp0.counts.requests})
const winner = oks[0]
R.check('Q03.winner-payload-and-hash', winner.data.revision === 2 && isDeepStrictEqual(winner.data.payload, basePlan()) && insp1.revisions[0][3] === winner.data.payloadHash, {hash: winner.data.payloadHash})
let rev = 2

// ---------------- Q04 idempotency / stale / lost response ----------------
const pA = structuredClone(basePlan()); pA.mission.scope = '尝试-甲'
const pB = structuredClone(basePlan()); pB.mission.scope = '尝试-乙'
const rId = randomUUID()
let x = await f.call('p0-draft-save', {requestId: rId, expectedRevision: rev, payload: pA})
R.check('Q04.first-save-rev3', x.ok === true && x.data.revision === 3 && x.replayed === false, {ok: x.ok, revision: x.data?.revision, replayed: x.replayed})
rev = x.data.revision
const inspA = await pyInspect(f.root)
const replay = await f.call('p0-draft-save', {requestId: rId, expectedRevision: 2, payload: pA})
R.check('Q04.same-id-same-body-replayed', replay.ok === true && replay.replayed === true && replay.currentRevision === 3 && (await pyInspect(f.root)).counts.draft_versions === inspA.counts.draft_versions, {replayed: replay.replayed, currentRevision: replay.currentRevision})
const conf = await f.call('p0-draft-save', {requestId: rId, expectedRevision: 2, payload: pB})
R.check('Q04.same-id-different-body-409', conf.ok === false && conf.error.code === 'REQUEST_ID_CONFLICT' && conf.status === 409, conf.error)
const got = await f.call('p0-draft-get')
R.check('Q04.rejected-body-not-persisted', isDeepStrictEqual(got.data.payload, pA) && got.data.revision === 3, {revision: got.data.revision})
const stale = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 2, payload: pB})
R.check('Q04.stale-revision-409-preserves-input', stale.ok === false && stale.error.code === 'REVISION_CONFLICT' && stale.error.currentRevision === 3 && isDeepStrictEqual((await f.call('p0-draft-get')).data.payload, pA), {currentRevision: stale.error.currentRevision})
const lostId = randomUUID()
const lostReq = {...f.scope, action: 'p0-draft-save', draftId: f.draftId, requestId: lostId, expectedRevision: 3, payload: basePlan()}
const killed = await pyKill(f.root, 'kill-after-commit', lostReq)
const inspLost = await pyInspect(f.root)
R.check('Q04.killed-after-commit-integrity-and-rev4', inspLost.integrity === 'ok' && inspLost.revisions[0][1] === 4, {revision: inspLost.revisions[0], pid: killed.pid, signal: killed.signal})
R.check('Q04.kill-was-real-sigkill', killed.signal === 'SIGKILL' || killed.code === null, {code: killed.code, signal: killed.signal})
const recovered = await f.get(lostId)
R.check('Q04.lost-response-recovered-original-id', recovered.ok === true && recovered.data.result.data.revision === 4 && recovered.data.currentRevision === 4, {error: recovered.error, currentRevision: recovered.data?.currentRevision})
const retryLost = await f.call('p0-draft-save', {requestId: lostId, expectedRevision: 3, payload: basePlan()})
R.check('Q04.original-id-retry-replays', retryLost.ok === true && retryLost.replayed === true && retryLost.currentRevision === 4, {error: retryLost.error, replayed: retryLost.replayed})
const staleAfter = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 3, payload: basePlan()})
R.check('Q04.new-id-old-revision-409', staleAfter.ok === false && staleAfter.error.code === 'REVISION_CONFLICT', staleAfter.error?.code)
rev = 4

// confirm idempotency: one confirmation record only
const dC = randomUUID()
const cc = (action, extra = {}) => f.store.request(action, {...f.scope, draftId: dC, ...extra})
await cc('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: basePlan()})
let revC = 1
const refsC = []
for (const kind of ['background', 'team_compat']) {
  const sel = kind === 'background' ? {locator: 'draft:' + dC + '/background', teamKey: null, inlineContent: '背景'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const sup = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现'], reviewRoleKeys: ['reviewer'], expectedModel: null}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const pre = await cc('p0-reference-preview', {kind, selection: sel, supplement: sup})
  const fr = await cc('p0-reference-freeze', {requestId: randomUUID(), expectedRevision: revC, candidate: pre.data.candidate, candidateHash: pre.data.candidateHash, acknowledgement: 'local-reference-only'})
  revC = fr.data.draft.revision
  refsC.push(fr.data.reference)
}
const planC = basePlan()
planC.backgroundRefIds = [refsC[0].refId]
planC.teamCompatibilityRefIds = [refsC[1].refId]
planC.tasks = [{rowId: 'row-a', title: '任务', description: '描述', teamRefId: refsC[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选', evidenceRef: null}, expectedModel: null, acceptance: ['验收'], requiredDeliverables: [{rowId: 'out-a', title: '成果', type: 'document', expectedLocation: 'artifacts/a.md'}], dependencyRowIds: [], baselineBackgroundRefIds: [refsC[0].refId], reviewer: {teamRefId: refsC[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核', evidenceRef: null}}}]
const sC = await cc('p0-draft-save', {requestId: randomUUID(), expectedRevision: revC, payload: planC})
revC = sC.data.revision
const vC = await cc('p0-plan-validate', {expectedRevision: revC})
const confReq = {requestId: randomUUID(), expectedRevision: revC, planRevision: vC.data.planRevision, payloadHash: vC.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'}
const c1 = await cc('p0-plan-confirm', confReq)
R.check('Q04.confirm-first-ok', c1.ok === true, c1.error)
const cCount1 = (await pyInspect(f.root)).counts.confirmations
const replayC = await cc('p0-plan-confirm', confReq)
R.check('Q04.confirm-same-id-replayed', replayC.ok === true && replayC.replayed === true && replayC.currentRevision === c1.data.draft.revision, {replayed: replayC.replayed, currentRevision: replayC.currentRevision})
const c2 = await cc('p0-plan-confirm', {...confReq, requestId: randomUUID(), expectedRevision: c1.data.draft.revision})
const cCount2 = (await pyInspect(f.root)).counts.confirmations
R.check('Q04.confirm-new-id-single-record', c2.ok === true && c2.data.confirmation.id === c1.data.confirmation.id && cCount1 === cCount2, {sameId: c2.data.confirmation?.id === c1.data.confirmation.id, before: cCount1, after: cCount2})
const c3 = await cc('p0-plan-confirm', {...confReq, requestId: confReq.requestId, expectedRevision: revC, planRevision: vC.data.planRevision + 9, payloadHash: vC.data.payloadHash})
R.check('Q04.confirm-same-id-different-intent-409', c3.ok === false && c3.error.code === 'REQUEST_ID_CONFLICT', c3.error?.code)
rev = (await f.call('p0-draft-get')).data.revision

// ---------------- Q05 real external kill at three phases ----------------
for (const mode of ['kill-begin', 'kill-before-commit', 'kill-after-commit']) {
  const before = await pyInspect(f.root)
  const rid = randomUUID()
  const req = {...f.scope, action: 'p0-draft-save', draftId: f.draftId, requestId: rid, expectedRevision: rev, payload: basePlan()}
  const k = await pyKill(f.root, mode, req)
  const after = await pyInspect(f.root)
  const q = await f.get(rid)
  const draft = await f.call('p0-draft-get')
  R.check('Q05.' + mode + '.integrity-ok-fk-empty', after.integrity === 'ok' && after.fk.length === 0, {integrity: after.integrity, fk: after.fk, pid: k.pid, code: k.code, signal: k.signal})
  R.check('Q05.' + mode + '.external-sigkill', k.signal === 'SIGKILL' || k.code === null, {code: k.code, signal: k.signal})
  if (mode === 'kill-after-commit') {
    R.check('Q05.' + mode + '.exactly-once-recovered', q.ok === true && q.data.result.data.revision === rev + 1 && draft.data.revision === rev + 1 && after.counts.draft_versions === before.counts.draft_versions + 1 && after.counts.requests === before.counts.requests + 1, {revision: draft.data.revision, request: q.ok, versions: after.counts.draft_versions, beforeVersions: before.counts.draft_versions})
    rev = draft.data.revision
  } else {
    R.check('Q05.' + mode + '.rolled-back-no-request', q.ok === false && q.error.code === 'REQUEST_NOT_FOUND' && draft.data.revision === rev && after.counts.draft_versions === before.counts.draft_versions && after.counts.requests === before.counts.requests, {revision: draft.data.revision, requestCode: q.error?.code, versions: after.counts.draft_versions})
  }
  const after2 = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: basePlan()})
  R.check('Q05.' + mode + '.locks-released-next-write-ok', after2.ok === true && after2.data.revision === rev + 1, after2.error)
  rev = after2.data.revision
}

const s = await R.save()
process.exitCode = s.fail ? 1 : 0