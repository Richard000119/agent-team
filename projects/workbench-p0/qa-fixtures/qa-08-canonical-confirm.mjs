// Q08 canonical-v1 cross-language golden, confirmation snapshot immutability,
// planRevision rules, stale/old-hash rejection, invalidation, cancel and invalid-plan gates.
import {writeFile, readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {makeFixture, payloadBase, record, fixtureAuthority, sha, canonicalIndependent, pyCanonical, runPy, parseJsonOut, PLUGIN, PYTHON} from './qa-support.mjs'
import {canonicalize} from '../../../plugin/dsh-agent-team/src/p0-contract.js'

const R = record('q08')
const H = v => sha(Buffer.from(v, 'utf8'))

// ---- canonical vectors: emoji / CRLF / pipe / quotes / backslash / whitespace / nesting
const vectors = [
  {'A': 1, 'Z': '管道|', 'a': 'line1\r\nline2', 'ä': ' 空格 ', '😀': 'emoji 😀', quote: '"\\', nested: {b: [3, null, true, 'x'], a: {'Ω': 'Ω'}}},
  [{'k': 'x'}, [], {}, [1, 2, 3], 'mixed'],
  {'ctrl': '\u0001\u0002\u001f', 'del': '\u007f', 'astral': '𝄞😀', 'whitespace': ' \t\n\r ', 'empty': ''},
  {'1': 'digit', '10': 'ten', 'A': 'upper', 'a': 'lower', 'Ä': 'umlaut', '😀': 'astral'},
  {'nested': [[[{'deep': [null, false, true, 0, -0, 9007199254740991]}]]]},
  'top-level-string |\r\n😀',
  null,
  true,
  123
]
const pyOut = await pyCanonical(vectors)
let allMatch = true
const details = []
for (let i = 0; i < vectors.length; i++) {
  const jsInd = canonicalIndependent(vectors[i])
  const jsCand = canonicalize(vectors[i])
  const py = pyOut[i].canonical
  const ok = jsInd === jsCand && jsCand === py && H(jsCand) === pyOut[i].digest
  if (!ok) allMatch = false
  details.push({i, ok, jsCandLen: jsCand.length, pyLen: py.length})
}
R.check('Q08.canonical-cross-language-golden', allMatch, details)
R.check('Q08.canonical-key-order-codepoint', canonicalize({'😀': 1, 'ä': 2, 'a': 3, 'Z': 4, 'A': 5}) === '{"A":5,"Z":4,"a":3,"ä":2,"😀":1}', canonicalize({'😀': 1, 'ä': 2, 'a': 3, 'Z': 4, 'A': 5}))
R.check('Q08.canonical-array-order-preserved', canonicalize([3, 1, 2]) === '[3,1,2]' && canonicalIndependent([3, 1, 2]) === '[3,1,2]', null)
let reject = 0
for (const bad of [1.5, 9007199254740992, undefined, () => 1, new Date(0)]) {
  try { canonicalize(bad) } catch { reject++ }
}
R.check('Q08.canonical-js-rejects-non-json', reject === 5, {rejected: reject})
const pyBad = await runPy('canonical', [join(PLUGIN, 'src', 'p0-store.py')], JSON.stringify([1.5]))
R.check('Q08.canonical-python-rejects-float', pyBad.code !== 0, {code: pyBad.code, stdout: pyBad.stdout.slice(0, 120)})

// ---- confirmation lifecycle on an isolated fixture with fixture authority
const f = await makeFixture({tag: 'q08', authority: fixtureAuthority, withBroken: false})
let rev = 0
let r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
rev = r.data.revision
const refs = []
for (const kind of ['background', 'team_compat']) {
  const selection = kind === 'background' ? {locator: 'draft:' + f.draftId + '/background', teamKey: null, inlineContent: '背景 中文\r\n|😀'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const supplement = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现 中文|\n'], reviewRoleKeys: ['reviewer'], expectedModel: null}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const pre = await f.call('p0-reference-preview', {kind, selection, supplement})
  const fr = await f.call('p0-reference-freeze', {requestId: randomUUID(), expectedRevision: rev, candidate: pre.data.candidate, candidateHash: pre.data.candidateHash, acknowledgement: 'local-reference-only'})
  rev = fr.data.draft.revision
  refs.push(fr.data.reference)
}
const plan = payloadBase()
plan.backgroundRefIds = [refs[0].refId]
plan.teamCompatibilityRefIds = [refs[1].refId]
plan.tasks = [0, 1].map(i => ({rowId: 'row-' + i, title: '任务' + i, description: '描述' + i, teamRefId: refs[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选' + i, evidenceRef: null}, expectedModel: {provider: null, model: '期望' + i, note: '实际unknown'}, acceptance: ['验收' + i], requiredDeliverables: [{rowId: 'out-' + i, title: '成果' + i, type: 'document', expectedLocation: 'artifacts/o' + i + '.md'}], dependencyRowIds: i === 0 ? [] : ['row-0'], baselineBackgroundRefIds: [refs[0].refId], reviewer: {teamRefId: refs[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核' + i, evidenceRef: null}}}))
r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: plan})
rev = r.data.revision
let v = await f.call('p0-plan-validate', {expectedRevision: rev})
R.check('Q08.valid-plan', v.ok === true && v.data.valid === true, v.data?.validationErrors ?? v.error)
const pv = v.data.previewPayload
const confirmReq = {requestId: randomUUID(), expectedRevision: rev, planRevision: v.data.planRevision, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'}
let conf = await f.call('p0-plan-confirm', confirmReq)
R.check('Q08.confirm-success', conf.ok === true && conf.data.confirmation.executionState === 'not-executed' && conf.data.confirmation.confirmationScope === 'local-plan-only', conf.error)
const confObj = conf.data.confirmation
R.check('Q08.confirmation-canonical-immutable', confObj.canonicalJson === canonicalIndependent(confObj.previewPayload) && confObj.canonicalJson === canonicalize(confObj.previewPayload) && confObj.payloadHash === H(confObj.canonicalJson) && isDeepStrictEqual(confObj.previewPayload, pv), {canonicalLen: confObj.canonicalJson.length})
R.check('Q08.confirmation-snapshot-equals-preview', isDeepStrictEqual(confObj.previewPayload, pv) && isDeepStrictEqual(confObj.previewPayload.sourceGuards, pv.sourceGuards) && Array.isArray(confObj.referenceSummaries) && confObj.referenceSummaries.length === 2 && confObj.referenceSummaries.every(x => typeof x.contentHash === 'string' && typeof x.sourceHash === 'string'), {guards: confObj.previewPayload.sourceGuards, refs: confObj.referenceSummaries?.length})
const revAfterConfirm = conf.data.draft.revision
R.check('Q08.draft-effective-confirmation', conf.data.draft.effectiveConfirmation?.id === confObj.id && conf.data.draft.confirmationStatus === 'confirmed' && conf.data.draft.confirmedPlanRevision === confObj.planRevision, {status: conf.data.draft.confirmationStatus})

// same payload: revision+1, planRevision unchanged, confirmation retained
r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: revAfterConfirm, payload: plan})
R.check('Q08.same-payload-revision-only', r.ok === true && r.data.revision === revAfterConfirm + 1 && r.data.planRevision === confObj.planRevision && r.data.effectiveConfirmation?.id === confObj.id, {revision: r.data?.revision, planRevision: r.data?.planRevision})
rev = r.data.revision

// each key-field change: planRevision+1, confirmation invalidated but history preserved
const mutations = [
  ['mission-goal', p => { p.mission.goal = '目标-改' }],
  ['background-content', p => { p.background.content = '背景-改' }],
  ['task-title', p => { p.tasks[0].title = '任务-改' }],
  ['task-candidate', p => { p.tasks[0].candidate.id = '候选-改' }],
  ['task-dependency', p => { p.tasks[1].dependencyRowIds = [] }]
]
let lastPlan = confObj.planRevision
for (const [name, mutate] of mutations) {
  const p = structuredClone(plan)
  mutate(p)
  r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: p})
  const hist = r.data.confirmationHistory ?? []
  R.check('Q08.invalidate-' + name, r.ok === true && r.data.planRevision === lastPlan + 1 && r.data.effectiveConfirmation === null && hist.some(x => x.id === confObj.id) && hist.some(x => x.kind === 'invalidated' && x.confirmation_id === confObj.id), {planRevision: r.data?.planRevision, expected: lastPlan + 1, effective: r.data?.effectiveConfirmation ?? null, histKinds: hist.map(x => x.kind)})
  lastPlan = r.data.planRevision
  rev = r.data.revision
}
// old confirmation hash and stale planRevision are rejected
v = await f.call('p0-plan-validate', {expectedRevision: rev})
const staleHash = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: rev, planRevision: v.data.planRevision, payloadHash: confObj.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.old-payload-hash-409', staleHash.ok === false && staleHash.error.code === 'CONFIRMATION_STALE', staleHash.error?.code)
const stalePlanRev = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: rev, planRevision: v.data.planRevision + 5, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.stale-plan-revision-409', stalePlanRev.ok === false && stalePlanRev.error.code === 'CONFIRMATION_STALE', stalePlanRev.error?.code)
const staleRevision = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: 1, planRevision: v.data.planRevision, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.stale-expected-revision-409', staleRevision.ok === false && staleRevision.error.code === 'REVISION_CONFLICT' && staleRevision.error.currentRevision === rev, {code: staleRevision.error?.code, currentRevision: staleRevision.error?.currentRevision})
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
  const badConf = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: saved.data.revision, planRevision: val.data.planRevision, payloadHash: val.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
  R.check('Q08.reject-' + name, val.ok === true && val.data.valid === false && badConf.ok === false && badConf.status === 400 && val.data.validationErrors.length > 0, {valid: val.data?.valid, code: badConf.error?.code, errors: val.data?.validationErrors?.map(e => e.code)})
  rev = saved.data.revision
}
const badPriority = structuredClone(plan); badPriority.mission.priority = 'P9'
const badPrio = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: badPriority})
R.check('Q08.reject-illegal-priority-at-save', badPrio.ok === false && badPrio.status === 400 && badPrio.error.code === 'INVALID_FIELD', {code: badPrio.error?.code, status: badPrio.status})

// source guard change after a fresh confirmation: validate/confirm must fail closed
const p2 = structuredClone(plan)
const s2 = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: p2})
const v2 = await f.call('p0-plan-validate', {expectedRevision: s2.data.revision})
const c2 = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: s2.data.revision, planRevision: v2.data.planRevision, payloadHash: v2.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.pre-guard-confirm', c2.ok === true, c2.error)
const tasksPath = join(f.root, 'projects', 'qa-raw', 'tasks.json')
const originalTasks = await readFile(tasksPath, 'utf8')
const changed = JSON.parse(originalTasks); changed.tasks[0].title = '来源被改'
await writeFile(tasksPath, JSON.stringify(changed), 'utf8')
const guardVal = await f.call('p0-plan-validate', {expectedRevision: c2.data.draft.revision})
R.check('Q08.source-guard-change-validate-409', guardVal.ok === false && guardVal.error.code === 'SOURCE_CHANGED', guardVal.error?.code)
const guardConfirm = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: c2.data.draft.revision, planRevision: v2.data.planRevision, payloadHash: v2.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q08.source-guard-change-confirm-409', guardConfirm.ok === false && guardConfirm.error.code === 'SOURCE_CHANGED', guardConfirm.error?.code)
const staleDraft = await f.call('p0-draft-get')
R.check('Q08.source-guard-change-marks-stale', staleDraft.ok === true && staleDraft.data.stale === true && staleDraft.data.effectiveConfirmation === null, {stale: staleDraft.data?.stale, effective: staleDraft.data?.effectiveConfirmation ?? null})
await writeFile(tasksPath, originalTasks, 'utf8')

const s = await R.save('q08')
process.exitCode = s.fail ? 1 : 0