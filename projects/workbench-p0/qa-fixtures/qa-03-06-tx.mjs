// Q03 true cross-process CAS (Python/Python + third process), Q04 idempotency and
// lost-response recovery, Q05 real external kill at BEGIN/pre-COMMIT/post-COMMIT,
// Q06 corrupt / higher-schema / busy / IO-failure / readback-failure boundaries.
import {spawn} from 'node:child_process'
import {readFile, writeFile, mkdir, chmod, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID, createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {makeFixture, payloadBase, record, fixtureAuthority, sha, shaFile, pyInspect, runPy, parseJsonOut, PYTHON, PY_HELPER, PY_CAS_CHILD, PLUGIN, TMP} from './qa-support.mjs'
import {p0Store} from '../../../plugin/dsh-agent-team/src/p0-store.js'

const R = record('q03-q06')
const STORE_PY = join(PLUGIN, 'src', 'p0-store.py')
const H = v => sha(Buffer.from(v, 'utf8'))

const f = await makeFixture({tag: 'qtx', authority: fixtureAuthority, withBroken: false})
const first = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
R.check('Q03.setup-draft', first.ok === true && first.data.revision === 1, first.error)
const payload1 = payloadBase()
const insp0 = await pyInspect(f.root)

// ---------------- Q03 genuine multi-process CAS ----------------
const payloadPath = join(TMP, 'q03-payload-' + Date.now() + '.json')
await writeFile(payloadPath, JSON.stringify(payload1), 'utf8')
const barrier = join(TMP, 'q03-barrier-' + Date.now())
await mkdir(barrier, {recursive: true})
const startMs = Date.now() + 2500
function casChild(id, requestId) {
  const child = spawn(PYTHON, ['-X', 'utf8', PY_CAS_CHILD, STORE_PY, f.root, payloadPath, f.draftId, '1', requestId, String(startMs), barrier, id, f.scope.workspaceKey, f.scope.missionIdentity.missionId, f.scope.missionIdentity.generation], {shell: false, windowsHide: true, env: {...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1'}, stdio: ['ignore', 'pipe', 'pipe']})
  let out = ''; let err = ''
  child.stdout.on('data', c => { out += c }); child.stderr.on('data', c => { err += c })
  const done = new Promise(r => child.on('close', (code, signal) => r({code, signal, out, err, pid: child.pid})))
  return {child, done}
}
const reqA = randomUUID(); const reqB = randomUUID()
const a = casChild('A', reqA); const b = casChild('B', reqB)
const [ra, rb] = await Promise.all([a.done, b.done])
const pa = JSON.parse(ra.out.trim().split('\n').pop()); const pb = JSON.parse(rb.out.trim().split('\n').pop())
R.check('Q03.distinct-python-pids', ra.pid !== rb.pid && pa.pid === ra.pid && pb.pid === rb.pid, {pidA: ra.pid, pidB: rb.pid, innerA: pa.pid, innerB: pb.pid})
R.check('Q03.clock-barrier-overlap', pa.t0 <= pb.t1 && pb.t0 <= pa.t1, {a: [pa.t0, pa.t1], b: [pb.t0, pb.t1], startMs})
const oks = [pa.result, pb.result].filter(x => x.ok === true)
const conflicts = [pa.result, pb.result].filter(x => x.ok === false && x.error?.code === 'REVISION_CONFLICT' && x.status === 409)
R.check('Q03.exactly-one-success-one-conflict', oks.length === 1 && conflicts.length === 1, [pa.result.ok, pb.result.ok, pa.result.error?.code, pb.result.error?.code])
const insp1 = await pyInspect(f.root)
R.check('Q03.third-process-reads-single-version', insp1.integrity === 'ok' && insp1.revisions.length === 1 && insp1.revisions[0][1] === 2 && insp1.counts.draft_versions === insp0.counts.draft_versions + 1 && insp1.counts.requests === insp0.counts.requests + 1, {revision: insp1.revisions[0], versions: insp1.counts.draft_versions, requests: insp1.counts.requests})
const winner = oks[0]
R.check('Q03.winner-payload-and-hash', winner.data.revision === 2 && isDeepStrictEqual(winner.data.payload, payload1) && insp1.revisions[0][3] === winner.data.payloadHash, {payloadHash: winner.data.payloadHash})
const fk = insp1.fk; R.check('Q03.integrity-fk', insp1.integrity === 'ok' && fk.length === 0, {integrity: insp1.integrity, fk})
let rev = 2

// ---------------- Q04 idempotency / stale revision / lost response ----------------
const pA = structuredClone(payload1); pA.mission.scope = '尝试-甲'
const pB = structuredClone(payload1); pB.mission.scope = '尝试-乙'
const rId = randomUUID()
let x = await f.call('p0-draft-save', {requestId: rId, expectedRevision: rev, payload: pA})
R.check('Q04.first-save', x.ok === true && x.data.revision === 3 && x.replayed === false, {ok: x.ok, revision: x.data?.revision, replayed: x.replayed, error: x.error})
rev = x.data.revision
const inspA = await pyInspect(f.root)
const replay = await f.call('p0-draft-save', {requestId: rId, expectedRevision: 2, payload: pA})
R.check('Q04.same-id-same-body-replay', replay.ok === true && replay.replayed === true && replay.currentRevision === 3 && (await pyInspect(f.root)).counts.draft_versions === inspA.counts.draft_versions, {replayed: replay.replayed, currentRevision: replay.currentRevision, error: replay.error})
const conflictId = await f.call('p0-draft-save', {requestId: rId, expectedRevision: 2, payload: pB})
R.check('Q04.same-id-different-body-409', conflictId.ok === false && conflictId.error.code === 'REQUEST_ID_CONFLICT' && conflictId.status === 409, conflictId.error)
const gotAfterConflict = await f.call('p0-draft-get')
R.check('Q04.rejected-body-not-persisted', isDeepStrictEqual(gotAfterConflict.data.payload, pA) && gotAfterConflict.data.revision === 3, {revision: gotAfterConflict.data.revision})
const stale = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 2, payload: pB})
R.check('Q04.stale-revision-409-preserves-input', stale.ok === false && stale.error.code === 'REVISION_CONFLICT' && stale.error.currentRevision === 3 && isDeepStrictEqual((await f.call('p0-draft-get')).data.payload, pA), {currentRevision: stale.error.currentRevision})
const lostId = randomUUID()
const lostReq = {...f.scope, action: 'p0-draft-save', draftId: f.draftId, requestId: lostId, expectedRevision: 3, payload: payloadBase()}
const killed = await (async () => {
  const {pyKill} = await import('./qa-support.mjs')
  return pyKill(f.root, 'kill-after-commit', lostReq)
})()
const inspLost = await pyInspect(f.root)
R.check('Q04.killed-after-commit-integrity', inspLost.integrity === 'ok' && inspLost.revisions[0][1] === 4, {revision: inspLost.revisions[0], killedPid: killed.pid, exit: killed.code})
const recovered = await f.requestGet(lostId)
R.check('Q04.lost-response-recovered-by-original-id', recovered.ok === true && recovered.data.result.data.revision === 4 && recovered.data.currentRevision === 4, {error: recovered.error, currentRevision: recovered.data?.currentRevision})
const retryLost = await f.call('p0-draft-save', {requestId: lostId, expectedRevision: 3, payload: payloadBase()})
R.check('Q04.retry-original-id-replays', retryLost.ok === true && retryLost.replayed === true && retryLost.currentRevision === 4, {error: retryLost.error, replayed: retryLost.replayed, currentRevision: retryLost.currentRevision})
const staleAfter = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 3, payload: payloadBase()})
R.check('Q04.stale-after-commit-409', staleAfter.ok === false && staleAfter.error.code === 'REVISION_CONFLICT', staleAfter.error?.code)
rev = 4

// confirm idempotency on a valid plan (one confirmation record only)
const dC = randomUUID()
const cc = (action, extra = {}) => f.store.request(action, {...f.scope, draftId: dC, ...extra})
await cc('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
let revC = 1
const refsC = []
for (const kind of ['background', 'team_compat']) {
  const selection = kind === 'background' ? {locator: 'draft:' + dC + '/background', teamKey: null, inlineContent: '背景'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const supplement = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现'], reviewRoleKeys: ['reviewer'], expectedModel: null}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const pre = await cc('p0-reference-preview', {kind, selection, supplement})
  const fr = await cc('p0-reference-freeze', {requestId: randomUUID(), expectedRevision: revC, candidate: pre.data.candidate, candidateHash: pre.data.candidateHash, acknowledgement: 'local-reference-only'})
  revC = fr.data.draft.revision; refsC.push(fr.data.reference)
}
const planC = payloadBase()
planC.backgroundRefIds = [refsC[0].refId]; planC.teamCompatibilityRefIds = [refsC[1].refId]
planC.tasks = [{rowId: 'row-a', title: '任务', description: '描述', teamRefId: refsC[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选', evidenceRef: null}, expectedModel: null, acceptance: ['验收'], requiredDeliverables: [{rowId: 'out-a', title: '成果', type: 'document', expectedLocation: 'artifacts/a.md'}], dependencyRowIds: [], baselineBackgroundRefIds: [refsC[0].refId], reviewer: {teamRefId: refsC[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核', evidenceRef: null}}}]
const sC = await cc('p0-draft-save', {requestId: randomUUID(), expectedRevision: revC, payload: planC})
revC = sC.data.revision
const vC = await cc('p0-plan-validate', {expectedRevision: revC})
const confReq = {requestId: randomUUID(), expectedRevision: revC, planRevision: vC.data.planRevision, payloadHash: vC.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'}
const c1 = await cc('p0-plan-confirm', confReq)
R.check('Q04.confirm-first', c1.ok === true, c1.error)
const confCount1 = (await pyInspect(f.root)).counts.confirmations
const replayC = await cc('p0-plan-confirm', confReq)
R.check('Q04.confirm-same-id-replayed', replayC.ok === true && replayC.replayed === true && replayC.currentRevision === c1.data.draft.revision, {replayed: replayC.replayed, currentRevision: replayC.currentRevision})
const c2 = await cc('p0-plan-confirm', {...confReq, requestId: randomUUID(), expectedRevision: c1.data.draft.revision})
const confCount2 = (await pyInspect(f.root)).counts.confirmations
R.check('Q04.confirm-new-id-single-record', c2.ok === true && c2.data.confirmation.id === c1.data.confirmation.id && confCount1 === confCount2, {sameId: c2.data.confirmation?.id === c1.data.confirmation.id, before: confCount1, after: confCount2})
const c3 = await cc('p0-plan-confirm', {...confReq, requestId: confReq.requestId, expectedRevision: revC, planRevision: vC.data.planRevision + 9, payloadHash: vC.data.payloadHash})
R.check('Q04.confirm-same-id-different-intent-409', c3.ok === false && c3.error.code === 'REQUEST_ID_CONFLICT', c3.error?.code)
rev = (await f.call('p0-draft-get')).data.revision

// ---------------- Q05 real external kill at three points ----------------
for (const mode of ['kill-begin', 'kill-before-commit', 'kill-after-commit']) {
  const before = await pyInspect(f.root)
  const rid = randomUUID()
  const req = {...f.scope, action: 'p0-draft-save', draftId: f.draftId, requestId: rid, expectedRevision: rev, payload: payloadBase()}
  const {pyKill} = await import('./qa-support.mjs')
  const k = await pyKill(f.root, mode, req)
  const after = await pyInspect(f.root)
  const q = await f.requestGet(rid)
  const draft = await f.call('p0-draft-get')
  R.check('Q05.' + mode + '.integrity', after.integrity === 'ok' && after.fk.length === 0, {integrity: after.integrity, fk: after.fk, pid: k.pid, code: k.code, signal: k.signal})
  if (mode === 'kill-after-commit') {
    R.check('Q05.' + mode + '.exactly-once', q.ok === true && q.data.result.data.revision === rev + 1 && draft.data.revision === rev + 1 && after.counts.draft_versions === before.counts.draft_versions + 1 && after.counts.requests === before.counts.requests + 1, {revision: draft.data.revision, request: q.ok, versions: after.counts.draft_versions})
    rev = draft.data.revision
  } else {
    R.check('Q05.' + mode + '.rollback', q.ok === false && q.error.code === 'REQUEST_NOT_FOUND' && draft.data.revision === rev && after.counts.draft_versions === before.counts.draft_versions && after.counts.requests === before.counts.requests, {revision: draft.data.revision, requestCode: q.error?.code, versions: after.counts.draft_versions})
  }
  const after2 = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: payloadBase()})
  R.check('Q05.' + mode + '.locks-released-write-ok', after2.ok === true && after2.data.revision === rev + 1, after2.error)
  rev = after2.data.revision
}

// ---------------- Q06 corrupt / higher schema / busy / IO / readback ----------------
const fCorrupt = await makeFixture({tag: 'q06corrupt', authority: fixtureAuthority, withBroken: false})
await fCorrupt.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
const dbPath = join(fCorrupt.root, '.agent-team-workbench-p0', 'p0.sqlite3')
await writeFile(dbPath, 'this is not a sqlite database')
const corruptHashBefore = await shaFile(dbPath)
let bad = await fCorrupt.call('p0-draft-get')
R.check('Q06.corrupt-db-503', bad.ok === false && bad.status === 503 && bad.error.code === 'STORAGE_CORRUPT', {status: bad.status, code: bad.error?.code})
R.check('Q06.corrupt-db-not-rebuilt', (await shaFile(dbPath)) === corruptHashBefore, {bytes: (await readFile(dbPath)).length})

const fSchema = await makeFixture({tag: 'q06schema', authority: fixtureAuthority, withBroken: false})
await fSchema.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
const hi = await runPy('schema-high', [STORE_PY, fSchema.root, '2'])
R.check('Q06.higher-schema-prepared', hi.code === 0, hi.stderr)
const inspHiRaw = await runPy('inspect-raw', [STORE_PY, fSchema.root]); const inspHi = parseJsonOut(inspHiRaw, 'inspect-raw')
bad = await fSchema.call('p0-draft-get')
R.check('Q06.higher-schema-503', bad.ok === false && bad.status === 503 && bad.error.code === 'SCHEMA_UNSUPPORTED', {status: bad.status, code: bad.error?.code})
const inspHi2 = parseJsonOut(await runPy('inspect-raw', [STORE_PY, fSchema.root]), 'inspect-raw'); R.check('Q06.higher-schema-preserved', inspHi.user_version === 2 && inspHi2.user_version === 2 && inspHi2.counts.drafts === 1, {user_version: inspHi.user_version, second: inspHi2.user_version, drafts: inspHi2.counts.drafts})

const fBusy = await makeFixture({tag: 'q06busy', authority: fixtureAuthority, withBroken: false})
let savedBusy = await fBusy.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
const busyRev = savedBusy.data.revision
const busyChild = spawn(PYTHON, ['-X', 'utf8', PY_HELPER, 'busy', STORE_PY, fBusy.root], {shell: false, windowsHide: true, env: {...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1'}, stdio: ['pipe', 'pipe', 'pipe']})
let busyOut = ''
await new Promise((resolveBusy, rejectBusy) => {
  const timer = setTimeout(() => rejectBusy(new Error('busy marker timeout')), 20000)
  busyChild.stdout.on('data', c => { busyOut += c; if (busyOut.includes('MARKER')) { clearTimeout(timer); resolveBusy() } })
  busyChild.stderr.on('data', c => { busyOut += c })
})
const busyStart = Date.now()
const busyReqId = randomUUID()
const busyRes = await fBusy.call('p0-draft-save', {requestId: busyReqId, expectedRevision: busyRev, payload: payloadBase()})
const busyMs = Date.now() - busyStart
busyChild.stdin.end('\n')
await new Promise(r => busyChild.on('close', r))
R.check('Q06.busy-503-unknown', busyRes.ok === false && busyRes.status === 503 && busyRes.error.code === 'STORAGE_BUSY' && busyRes.error.retryable === true, {status: busyRes.status, code: busyRes.error?.code, waitedMs: busyMs})
R.check('Q06.busy-no-partial-write', (await fBusy.call('p0-draft-get')).data.revision === busyRev, {revision: busyRev})
const busyRetry = await fBusy.call('p0-draft-save', {requestId: busyReqId, expectedRevision: busyRev, payload: payloadBase()})
R.check('Q06.busy-original-id-retry-ok', busyRetry.ok === true && busyRetry.data.revision === busyRev + 1, busyRetry.error)
const busyRev2 = busyRetry.data.revision

for (const mode of ['full', 'ioerr']) {
  const beforeIo = await pyInspect(fBusy.root)
  const r = await runPy(mode, [STORE_PY, fBusy.root], {...fBusy.scope, action: 'p0-draft-save', draftId: fBusy.draftId, requestId: randomUUID(), expectedRevision: busyRev2, payload: payloadBase()})
  const res = parseJsonOut(r, mode)
  const afterIo = await pyInspect(fBusy.root)
  R.check('Q06.' + mode + '-no-fake-success', res.ok === false && res.status === 503 && res.error.code === 'STORAGE_UNAVAILABLE' && afterIo.revisions[0][1] === busyRev2 && afterIo.counts.draft_versions === beforeIo.counts.draft_versions && afterIo.counts.requests === beforeIo.counts.requests, {code: res.error?.code, status: res.status, revision: afterIo.revisions[0][1]})
}
const rbRun = await runPy('readback-fail', [STORE_PY, fBusy.root], {...fBusy.scope, action: 'p0-draft-save', draftId: fBusy.draftId, requestId: randomUUID(), expectedRevision: busyRev2, payload: payloadBase()})
const rbRes = parseJsonOut(rbRun, 'readback-fail')
R.check('Q06.readback-fail-unknown', rbRes.ok === false && rbRes.status === 503 && rbRes.error.code === 'STORAGE_RESULT_UNKNOWN', {code: rbRes.error?.code, status: rbRes.status})
R.check('Q06.readback-fail-committed-data-present', (await fBusy.call('p0-draft-get')).data.revision === busyRev2 + 1, {revision: busyRev2 + 1})

// real read-only file attribute (not an ACL denial); record exactly what SQLite returns
const fRo = await makeFixture({tag: 'q06ro', authority: fixtureAuthority, withBroken: false})
await fRo.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
const roDb = join(fRo.root, '.agent-team-workbench-p0', 'p0.sqlite3')
await chmod(roDb, 0o444)
let roRes, roErr = null
try { roRes = await fRo.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 1, payload: payloadBase()}) } catch (e) { roErr = String(e) }
await chmod(roDb, 0o666)
R.check('Q06.readonly-attribute-observed', roErr === null && roRes.ok === false && roRes.status === 503, {code: roRes?.error?.code ?? null, status: roRes?.status ?? null, threw: roErr})
const roAfter = await fRo.call('p0-draft-get')
R.check('Q06.readonly-data-intact', roAfter.ok === true && roAfter.data.revision === 1, {revision: roAfter.data?.revision ?? null, code: roAfter.error?.code})

const s = await R.save('q03-q06')
process.exitCode = s.fail ? 1 : 0