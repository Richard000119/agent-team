// Reviewer Q08 canonical-v1 cross-language golden + confirmation snapshot immutability /
// planRevision rules / stale rejection / invalidation / cancel / invalid-plan gates.
import {readFile, writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID, createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {newFixture, basePlan, rec, sha, canonicalRef, runPy, parseLastJson, PLUGIN} from './qa-001-review-rv-support.mjs'
import {canonicalize} from '../../../../plugin/dsh-agent-team/src/p0-contract.js'

const R = rec('rv-q08')
const H = t => sha(Buffer.from(t, 'utf8'))
const authority = async () => ({canConfirmLocalPlans: true, actor: {kind: 'human', id: 'rv-fixture-human', evidenceRef: 'reviewer:test-only'}})

// ---- canonical cross-language golden (my encoder vs candidate JS vs candidate Python)
const vectors = [
  {'A': 1, 'Z': '管道|', 'a': 'line1\r\nline2', 'ä': ' 空格 ', '😀': 'emoji 😀', quote: '"\\', nested: {b: [3, null, true, 'x'], a: {'Ω': 'Ω'}}},
  [{'k': 'x'}, [], {}, [1, 2, 3], 'mixed'],
  {'ctrl': '\u0001\u0002\u001f', 'del': '\u007f', 'astral': '𝄞😀', 'whitespace': ' \t\n\r ', 'empty': ''},
  {'1': 'digit', '10': 'ten', 'A': 'upper', 'a': 'lower', 'Ä': 'umlaut', '😀': 'astral'},
  {'nested': [[[{'deep': [null, false, true, 0, -0, 9007199254740991]}]]]},
  'top-level-string |\r\n😀', null, true, 123
]
const py = parseLastJson(await runPy('canonical', [join(PLUGIN, 'src', 'p0-store.py')], JSON.stringify(vectors)), 'canonical')
let all = true
const detail = []
for (let i = 0; i < vectors.length; i++) {
  const mine = canonicalRef(vectors[i])
  const cand = canonicalize(vectors[i])
  const ok = mine === cand && cand === py[i].canonical && H(cand) === py[i].digest
  if (!ok) all = false
  detail.push({i, ok, mineLen: mine.length, pyLen: py[i].canonical.length})
}
R.check('Q08.canonical-3-way-golden', all, detail)
R.check('Q08.canonical-codepoint-key-order', canonicalize({'😀': 1, 'ä': 2, 'a': 3, 'Z': 4, 'A': 5}) === '{"A":5,"Z":4,"a":3,"ä":2,"😀":1}' && canonicalRef({'😀': 1, 'ä': 2, 'a': 3, 'Z': 4, 'A': 5}) === '{"A":5,"Z":4,"a":3,"ä":2,"😀":1}', null)
R.check('Q08.canonical-array-order', canonicalize([3, 1, 2]) === '[3,1,2]' && canonicalRef([3, 1, 2]) === '[3,1,2]', null)
let rejected = 0
for (const bad of [1.5, 9007199254740992, undefined, () => 1, new Date(0)]) {
  try { canonicalize(bad) } catch { rejected++ }
}
R.check('Q08.canonical-js-rejects-5-non-json', rejected === 5, {rejected})
const pyFloat = await runPy('canonical', [join(PLUGIN, 'src', 'p0-store.py')], JSON.stringify([1.5]))
R.check('Q08.canonical-python-rejects-float', pyFloat.code !== 0, {code: pyFloat.code, stdout: pyFloat.stdout.slice(0, 100)})

// ---- confirmation lifecycle on an isolated fixture
const f = await newFixture({tag: 'rv-q08', authority})
let r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: basePlan()})
let rev = r.data.revision
const refs = []
for (const kind of ['background', 'team_compat']) {
  const sel = kind === 'background' ? {locator: 'draft:' + f.draftId + '/background', teamKey: null, inlineContent: '背景 中文\r\n|😀'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const sup = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现 中文|\n'], reviewRoleKeys: ['reviewer'], expectedModel: null}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const pre = await f.call('p0-reference-preview', {kind, selection: sel, supplement: sup})
  const fr = await f.call('p0-reference-freeze', {requestId: randomUUID(), expectedRevision: rev, candidate: pre.data.candidate, candidateHash: pre.data.candidateHash, acknowledgement: 'local-reference-only'})
  rev = fr.data.draft.revision
  refs.push(fr.data.reference)
}
const mk = i => ({rowId: 'row-' + i, title: '任务' + i, description: '描述' + i, teamRefId: refs[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选' + i, evidenceRef: null}, expectedModel: {provider: null, model: '期望' + i, note: '实际unknown'}, acceptance: ['验收' + i], requiredDeliverables: [{rowId: 'out-' + i, title: '成果' + i, type: 'document', expectedLocation: 'artifacts/o' + i + '.md'}], dependencyRowIds: i === 0 ? [] : ['row-0'], baselineBackgroundRefIds: [refs[0].refId], reviewer: {teamRefId: refs[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核' + i, evidenceRef: null}}})
const plan = basePlan()
plan.backgroundRefIds = [refs[0].refId]
plan.teamCompatibilityRefIds = [refs[1].refId]
plan.tasks = [mk(0), mk(1)]
r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: plan})
rev = r.data.revision
let v = await f.call('p0-plan-validate', {expectedRevision: rev})
R.check('Q08.valid-plan', v.ok === true && v.data.valid === true, v.data?.validationErrors ?? v.error)
const pv = v.data.previewPayload
R.check('Q08.validate-canonical-my-encoder', v.data.canonicalJson === canonicalRef(pv) && v.data.payloadHash === H(v.data.canonicalJson), {len: v.data.canonicalJson.length})
const confirmReq = {requestId: randomUUID(), expectedRevision: rev, planRevision: v.data.planRevision, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'}
const conf = await f.call('p0-plan-confirm', confirmReq)
R.check('Q08.confirm-success-local-only-not-executed', conf.ok === true && conf.data.confirmation.executionState === 'not-executed' && conf.data.confirmation.confirmationScope === 'local-plan-only', conf.error)
const confObj = conf.data.confirmation
R.check('Q08.confirmation-canonical-immutable', confObj.canonicalJson === canonicalRef(confObj.previewPayload) && confObj.canonicalJson === canonicalize(confObj.previewPayload) && confObj.payloadHash === H(confObj.canonicalJson) && isDeepStrictEqual(confObj.previewPayload, pv), {len: confObj.canonicalJson.length})
R.check('Q08.confirmation-snapshot-equals-preview', isDeepStrictEqual(confObj.previewPayload, pv) && isDeepStrictEqual(confObj.previewPayload.sourceGuards, pv.sourceGuards) && confObj.referenceSummaries.length === 2 && confObj.referenceSummaries.every(x => typeof x.contentHash === 'string' && typeof x.sourceHash === 'string'), {refs: confObj.referenceSummaries?.length})
const revAfter = conf.data.draft.revision
R.check('Q08.draft-effective-confirmation', conf.data.draft.effectiveConfirmation?.id === confObj.id && conf.data.draft.confirmationStatus === 'confirmed' && conf.data.draft.confirmedPlanRevision === confObj.planRevision, {status: conf.data.draft.confirmationStatus})

// same payload: revision+1 only, confirmation retained
r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: revAfter, payload: plan})
R.check('Q08.same-payload-revision-only', r.ok === true && r.data.revision === revAfter + 1 && r.data.planRevision === confObj.planRevision && r.data.effectiveConfirmation?.id === confObj.id, {revision: r.data?.revision, planRevision: r.data?.planRevision})
rev = r.data.revision

// each key-field change: planRevision+1, effective confirmation invalidated, history retained
const mutations = [
  ['mission-goal', p => { p.mission.goal = '目标-改' }],
  ['background-content', p => { p.background.content = '背景-改' }],
  ['task-title', p => { p.tasks[0].title = '任务-改' }],
  ['task-candidate', p => { p.tasks[0].candidate.id = '候选-改' }],
  ['task-dependency', p => { p.tasks[1].dependencyRowIds = [] }]
]
let lastPlanRev = confObj.planRevision
for (const [name, mutate] of mutations) {
  const p = structuredClone(plan)
  mutate(p)
  r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: p})
  const hist = r.data.confirmationHistory ?? []
  R.check('Q08.invalidate-' + name, r.ok === true && r.data.planRevision === lastPlanRev + 1 && r.data.effectiveConfirmation === null && hist.some(x => x.id === confObj.id) && hist.some(x => x.kind === 'invalidated' && x.confirmation_id === confObj.id), {planRevision: r.data?.planRevision, expected: lastPlanRev + 1, effective: r.data?.effectiveConfirmation ?? null, kinds: hist.map(x => x.kind)})
  lastPlanRev = r.data.planRevision
  rev = r.data.revision
}
v = await f.call('p0-plan-validate', {expectedRevision: rev})
const staleHash = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: rev, planRevision: v.data.planRevision, payloadHash: confObj.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.old-hash-409-confirmation-stale', staleHash.ok === false && staleHash.error.code === 'CONFIRMATION_STALE', staleHash.error?.code)
const stalePlan = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: rev, planRevision: v.data.planRevision + 5, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.stale-plan-revision-409', stalePlan.ok === false && stalePlan.error.code === 'CONFIRMATION_STALE', stalePlan.error?.code)
const staleRev = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: 1, planRevision: v.data.planRevision, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.stale-expected-revision-409-current', staleRev.ok === false && staleRev.error.code === 'REVISION_CONFLICT' && staleRev.error.currentRevision === rev, {code: staleRev.error?.code, currentRevision: staleRev.error?.currentRevision})
const fresh = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: rev, planRevision: v.data.planRevision, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.reconfirm-new-snapshot', fresh.ok === true && fresh.data.confirmation.id !== confObj.id, fresh.error)
const cancel = await f.call('p0-plan-cancel', {requestId: randomUUID(), expectedRevision: fresh.data.draft.revision, confirmationId: fresh.data.confirmation.id, reason: ' 本地取消 |\n'})
R.check('Q08.cancel-keeps-history', cancel.ok === true && cancel.data.draft.effectiveConfirmation === null && cancel.data.draft.confirmationHistory.some(x => x.id === fresh.data.confirmation.id) && cancel.data.draft.confirmationHistory.some(x => x.kind === 'cancelled'), {status: cancel.data?.draft?.confirmationStatus})
rev = cancel.data.draft.revision

// invalid plans: save allowed, validate false, confirm rejected
const variants = [
  ['empty-deliverables', p => { p.tasks[0].requiredDeliverables = [] }],
  ['empty-acceptance', p => { p.tasks[0].acceptance = [] }],
  ['self-cycle', p => { p.tasks[0].dependencyRowIds = ['row-0'] }],
  ['dangling-dependency', p => { p.tasks[1].dependencyRowIds = ['row-x'] }],
  ['same-worker-reviewer', p => { p.tasks[0].reviewer.candidate.id = p.tasks[0].candidate.id }]
]
for (const [name, mutate] of variants) {
  const p = structuredClone(plan)
  mutate(p)
  const saved = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: p})
  const val = await f.call('p0-plan-validate', {expectedRevision: saved.data.revision})
  const bad = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: saved.data.revision, planRevision: val.data.planRevision, payloadHash: val.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
  R.check('Q08.reject-' + name, val.ok === true && val.data.valid === false && bad.ok === false && bad.status === 400 && val.data.validationErrors.length > 0, {valid: val.data?.valid, code: bad.error?.code, errors: val.data?.validationErrors?.map(e => e.code)})
  rev = saved.data.revision
}
const badPrio = structuredClone(plan); badPrio.mission.priority = 'P9'
const bp = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: badPrio})
R.check('Q08.illegal-priority-rejected-at-save', bp.ok === false && bp.status === 400 && bp.error.code === 'INVALID_FIELD', {code: bp.error?.code, status: bp.status})

// source guard change after a fresh confirmation must fail closed and mark the draft stale
const p2 = structuredClone(plan)
const s2 = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: p2})
const v2 = await f.call('p0-plan-validate', {expectedRevision: s2.data.revision})
const c2 = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: s2.data.revision, planRevision: v2.data.planRevision, payloadHash: v2.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.pre-guard-confirm-ok', c2.ok === true, c2.error)
const tasksPath = join(f.root, 'projects', 'qa-raw', 'tasks.json')
const originalTasks = await readFile(tasksPath, 'utf8')
const changed = JSON.parse(originalTasks); changed.tasks[0].title = '来源被改'
await writeFile(tasksPath, JSON.stringify(changed), 'utf8')
const gv = await f.call('p0-plan-validate', {expectedRevision: c2.data.draft.revision})
R.check('Q08.source-guard-change-validate-409', gv.ok === false && gv.error.code === 'SOURCE_CHANGED', gv.error?.code)
const gc = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: c2.data.draft.revision, planRevision: v2.data.planRevision, payloadHash: v2.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.source-guard-change-confirm-409', gc.ok === false && gc.error.code === 'SOURCE_CHANGED', gc.error?.code)
const sd = await f.call('p0-draft-get')
R.check('Q08.source-guard-change-draft-stale', sd.ok === true && sd.data.stale === true && sd.data.effectiveConfirmation === null, {stale: sd.data?.stale, effective: sd.data?.effectiveConfirmation ?? null})
await writeFile(tasksPath, originalTasks, 'utf8')

const s = await R.save()
process.exitCode = s.fail ? 1 : 0