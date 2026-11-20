// Q02 read-only / identity / raw-byte preservation; Q07 14 entries + full task array;
// Q09 production authority unknown vs fixture authority (separated layers).
import {readFile, writeFile, copyFile} from 'node:fs/promises'
import {join} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {createHash, randomUUID} from 'node:crypto'
import {makeFixture, payloadBase, record, businessBytes, sha, fixtureAuthority as FA, canonicalIndependent, pyInspect, PLUGIN, PYTHON} from './qa-support.mjs'
import {p0Store} from '../../../plugin/dsh-agent-team/src/p0-store.js'
import {createP0Api} from '../../../plugin/dsh-agent-team/src/p0-api.js'
import {canonicalize} from '../../../plugin/dsh-agent-team/src/p0-contract.js'

const fixtureAuthority = FA
const R = record('q02-q07-q09')
const H = v => sha(Buffer.from(v, 'utf8'))

// ---------------- Q02 ----------------
const f = await makeFixture({tag: 'q02', authority: fixtureAuthority, withBroken: false})
const before = await businessBytes(f.root)
const read1 = await f.store.request('p0-read', f.bootstrap)
const raw = read1.data.missions.find(m => m.slug === 'qa-raw')
const conflict = read1.data.missions.find(m => m.slug === 'qa-conflict')
R.check('Q02.mission-raw-present', !!raw && !!conflict, read1.data.missions.map(m => m.slug))
R.check('Q02.metadata-unknown-null', raw.legacy.metadata.unknown?.keep === null && raw.legacy.metadata.topExtension === '顶层扩展', raw.legacy.metadata)
R.check('Q02.tasks-top-extension', raw.legacy.tasksDocument.extension?.keep === ' 顶层 ', raw.legacy.tasksDocument.extension)
const t0 = raw.legacy.tasks[0], t1 = raw.legacy.tasks[1], t2 = raw.legacy.tasks[2]
R.check('Q02.title-original-bytes', t0.title === ' 旧任务 ', t0.title)
R.check('Q02.review-history-duplicates', Array.isArray(t0.review_history) && t0.review_history.length === 2 && t0.review_history[0].feedback === ' 管道|\n ' && JSON.stringify(t0.review_history[0]) === JSON.stringify(t0.review_history[1]), t0.review_history)
R.check('Q02.unknown-array-order', JSON.stringify(t0.unknown) === JSON.stringify(['z', 'z', null]), t0.unknown)
R.check('Q02.depends-array-order', JSON.stringify(t1.depends_on) === JSON.stringify(['OLD-3', 'OLD-1']), t1.depends_on)
R.check('Q02.acceptance-array-order', JSON.stringify(t1.acceptance_criteria) === JSON.stringify(['b', 'a']), t1.acceptance_criteria)
R.check('Q02.null-vs-missing', t1.review === null && !Object.hasOwn(t2, 'created_at'), {review: t1.review, hasCreatedAt: Object.hasOwn(t2, 'created_at')})
const disk = {metadata: await sha(await readFile(join(f.root, 'projects/qa-raw/project.json'))), tasks: await sha(await readFile(join(f.root, 'projects/qa-raw/tasks.json'))), goal: await sha(await readFile(join(f.root, 'projects/qa-raw/goal.md'))), events: await sha(await readFile(join(f.root, 'projects/qa-raw/events.jsonl'))), decisions: await sha(await readFile(join(f.root, 'projects/qa-raw/decisions.json')))}
R.check('Q02.source-hashes-independent', raw.sources.metadata.sha256 === disk.metadata && raw.sources.tasks.sha256 === disk.tasks && raw.sources.goal.sha256 === disk.goal && raw.sources.events.sha256 === disk.events && raw.sources.decisions.sha256 === disk.decisions, disk)
R.check('Q02.goal-dual-source', raw.goalComparison.equivalent === true && raw.goalComparison.metadataHash === H(raw.legacy.metadata.goal) && raw.goalComparison.bodyHash === raw.sources.goal.sha256, raw.goalComparison)
R.check('Q02.goal-conflict-detected', conflict.goalComparison.equivalent === false && conflict.goalComparison.code === 'GOAL_CONFLICT', conflict.goalComparison)
R.check('Q02.events-tail-100-total-unknown', raw.legacy.events.length === 100 && raw.legacy.events[0].index === 5 && raw.legacy.events[99].index === 104 && raw.coverage.events.returned === 100 && raw.coverage.events.total === null && raw.coverage.events.mode === 'tail', {len: raw.legacy.events.length, first: raw.legacy.events[0], coverage: raw.coverage.events})
const manual = raw.legacy.manualContext
R.check('Q02.manual-seven-values', manual && ['goal', 'stack', 'architecture', 'development', 'execution', 'plan', 'knownIssues'].every(k => typeof manual[k] === 'string' && manual[k].includes('中文\r\n|')), manual)
R.check('Q02.manual-decisions-duplicates', JSON.stringify(manual.decisions) === JSON.stringify([{text: '重复'}, {text: '重复'}]), manual.decisions)
R.check('Q02.identity-registered-after-bind', raw.identityStatus === 'registered' && raw.taskIdentities.length === 3 && raw.taskIdentities.every(t => t.identityStatus === 'registered'), {status: raw.identityStatus, tasks: raw.taskIdentities})
R.check('Q02.bad-group-isolated', read1.data.partial === false, {partial: read1.data.partial})

// full operation set: bind already done in fixture; run save/freeze/validate/confirm/cancel/export/request-get
let rev = 0
const reqs = {}
let r = await f.call('p0-draft-save', {requestId: (reqs.save = randomUUID()), expectedRevision: 0, payload: payloadBase()})
R.check('Q02.op-save', r.ok === true && r.data.revision === 1, r.error)
rev = r.data.revision
const refs = []
for (const kind of ['background', 'team_compat']) {
  const selection = kind === 'background' ? {locator: 'draft:' + f.draftId + '/background', teamKey: null, inlineContent: 'QA 背景 中文\r\n|😀'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const supplement = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现 中文|\n'], reviewRoleKeys: ['reviewer'], expectedModel: {provider: null, model: null, note: 'actual unknown'}}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  let p = await f.call('p0-reference-preview', {kind, selection, supplement})
  R.check('Q02.op-preview-' + kind, p.ok === true, p.error)
  let fr = await f.call('p0-reference-freeze', {requestId: (reqs['freeze-' + kind] = randomUUID()), expectedRevision: rev, candidate: p.data.candidate, candidateHash: p.data.candidateHash, acknowledgement: 'local-reference-only'})
  R.check('Q02.op-freeze-' + kind, fr.ok === true && typeof fr.data.reference.refId === 'string', fr.error)
  rev = fr.data.draft.revision
  refs.push(fr.data.reference)
}
const plan = payloadBase()
plan.backgroundRefIds = [refs[0].refId]
plan.teamCompatibilityRefIds = [refs[1].refId]
plan.tasks = [{rowId: 'row-a', title: '任务甲', description: '描述甲', teamRefId: refs[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选甲', evidenceRef: null}, expectedModel: {provider: null, model: '期望甲', note: 'actual unknown'}, acceptance: ['验收甲'], requiredDeliverables: [{rowId: 'out-a', title: '成果甲', type: 'document', expectedLocation: 'artifacts/a.md'}], dependencyRowIds: [], baselineBackgroundRefIds: [refs[0].refId], reviewer: {teamRefId: refs[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '独立审核甲', evidenceRef: null}}}]
r = await f.call('p0-draft-save', {requestId: (reqs.plan = randomUUID()), expectedRevision: rev, payload: plan})
R.check('Q02.op-save-plan', r.ok === true, r.error)
rev = r.data.revision
let v = await f.call('p0-plan-validate', {expectedRevision: rev})
R.check('Q02.op-validate', v.ok === true && v.data.valid === true, v.data?.validationErrors ?? v.error)
r = await f.call('p0-plan-confirm', {requestId: (reqs.confirm = randomUUID()), expectedRevision: rev, planRevision: v.data.planRevision, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q02.op-confirm', r.ok === true && r.data.confirmation.executionState === 'not-executed', r.error)
const cid = r.data.confirmation.id
rev = r.data.draft.revision
r = await f.call('p0-plan-cancel', {requestId: (reqs.cancel = randomUUID()), expectedRevision: rev, confirmationId: cid, reason: ' 本地取消 |\n'})
R.check('Q02.op-cancel', r.ok === true && r.data.draft.effectiveConfirmation === null, r.error)
rev = r.data.draft.revision
r = await f.call('p0-export', {expectedRevision: rev})
R.check('Q02.op-export', r.ok === true && r.data.sha256 === H(r.data.content), r.error)
r = await f.store.request('p0-request-get', {contractVersion: 1, workspaceId: f.scope.workspaceId, workspaceKey: f.scope.workspaceKey, missionIdentity: f.scope.missionIdentity, requestId: reqs.confirm})
R.check('Q02.op-request-get', r.ok === true && r.data.result.data.confirmation.id === cid, r.error)
const after = await businessBytes(f.root)
R.check('Q02.business-bytes-unchanged', JSON.stringify(after) === JSON.stringify(before), {diff: Object.keys(before).filter(k => before[k] !== after[k])})

// bad neighbour isolation: a broken sibling must not clear the healthy mission; blocking is per-source
await f.makeBroken()
const read2 = await f.store.request('p0-read', f.bootstrap)
const raw2 = read2.data.missions.find(m => m.slug === 'qa-raw')
R.check('Q02.bad-group-does-not-clear', read2.data.partial === true && read2.data.errors.length === 1 && read2.data.errors[0].scope === 'projects/broken-group' && raw2.legacy.tasks.length === 3 && raw2.legacy.metadata.goal === '目标 中文\r\n|原值', {errors: read2.data.errors, tasks: raw2.legacy.tasks.length})

// copy detection + manual reconciliation modes
const f2 = await makeFixture({tag: 'q02copy', authority: fixtureAuthority, withBroken: false})
await copyFile(join(f.root, '.agent-team-workbench-p0', 'p0.sqlite3'), join(f2.root, '.agent-team-workbench-p0', 'p0.sqlite3'))
const copyRead = await f2.store.request('p0-read', f2.bootstrap)
R.check('Q02.copy-detected-not-silent', copyRead.ok === true && copyRead.data.identityStatus === 'identity_conflict' && copyRead.data.errors.some(e => e.code === 'IDENTITY_RECONCILIATION_REQUIRED'), {status: copyRead.data.identityStatus, errors: copyRead.data.errors.map(e => e.code)})
const f3 = await makeFixture({tag: 'q02reconcile', authority: fixtureAuthority, withBroken: false})
for (const mode of ['restore', 'move']) {
  const fresh = await f3.store.request('p0-read', f3.bootstrap)
  const rr = await f3.store.request('p0-bind', {...f3.scope, mode, requestId: randomUUID(), expectedRevision: f3.bound.binding.revision, candidateHash: fresh.data.bindingCandidateHash, attestation: {label: 'qa', statement: 'qa'}, previousWorkspaceKey: f3.scope.workspaceKey, targetSlug: null})
  R.check('Q02.' + mode + '-requires-manual', rr.ok === false && rr.error.code === 'IDENTITY_RECONCILIATION_REQUIRED', rr.error?.code)
}

// ---------------- Q07 ----------------
const f7 = await makeFixture({tag: 'q07', authority: fixtureAuthority, withBroken: false})
const d7 = randomUUID()
const c7 = (action, extra = {}) => f7.store.request(action, {...f7.scope, draftId: d7, ...extra})
let s7 = await c7('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
R.check('Q07.save-base', s7.ok === true, s7.error)
let rev7 = s7.data.revision
const refs7 = []
for (const kind of ['background', 'team_compat']) {
  const selection = kind === 'background' ? {locator: 'draft:' + d7 + '/background', teamKey: null, inlineContent: '背景 14 入口 中文\r\n|😀'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const supplement = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现 中文|\n'], reviewRoleKeys: ['reviewer'], expectedModel: {provider: null, model: null, note: '仅期望'}}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const p = await c7('p0-reference-preview', {kind, selection, supplement})
  const fr = await c7('p0-reference-freeze', {requestId: randomUUID(), expectedRevision: rev7, candidate: p.data.candidate, candidateHash: p.data.candidateHash, acknowledgement: 'local-reference-only'})
  R.check('Q07.freeze-' + kind, fr.ok === true, fr.error)
  rev7 = fr.data.draft.revision
  refs7.push(fr.data.reference)
}
const plan7 = {
  mission: {slug: 'qa-raw', goal: '目标-14-甲', scope: '范围-乙', exclusions: '排除-丙', priority: 'P2', knowledgeVersionIds: [], teamVersionIds: [], expectedDeliverables: ['交付-丁', '交付-戊'], acceptance: ['验收-己'], constraints: ['约束-庚']},
  background: {goal: '背景-辛', authorizedSources: [{locator: 'projects/qa-raw/material.txt', scope: 'project-file', sha256: null, collectedAt: null, content: '补充-壬', missingReason: null}], content: '背景正文-癸', gaps: ['缺口-子', '缺口-丑']},
  backgroundRefIds: [refs7[0].refId], teamCompatibilityRefIds: [refs7[1].refId], goalResolution: null,
  tasks: [
    {rowId: 'row-a', title: '任务-寅', description: '描述-卯', teamRefId: refs7[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选-辰', evidenceRef: null}, expectedModel: {provider: null, model: '期望-巳', note: 'actual unknown'}, acceptance: ['标准-午'], requiredDeliverables: [{rowId: 'out-a', title: '成果-未', type: 'document', expectedLocation: 'artifacts/a-申.md'}], dependencyRowIds: [], baselineBackgroundRefIds: [refs7[0].refId], reviewer: {teamRefId: refs7[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核-酉', evidenceRef: null}}},
    {rowId: 'row-b', title: '任务-戌', description: '描述-亥', teamRefId: refs7[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选-B', evidenceRef: null}, expectedModel: {provider: null, model: '期望-B', note: 'actual unknown'}, acceptance: ['标准-B'], requiredDeliverables: [{rowId: 'out-b', title: '成果-B', type: 'document', expectedLocation: 'artifacts/b.md'}], dependencyRowIds: ['row-a'], baselineBackgroundRefIds: [refs7[0].refId], reviewer: {teamRefId: refs7[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核-B', evidenceRef: null}}},
    {rowId: 'row-c', title: '任务-C', description: '描述-C', teamRefId: refs7[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选-C', evidenceRef: null}, expectedModel: {provider: null, model: '期望-C', note: 'actual unknown'}, acceptance: ['标准-C'], requiredDeliverables: [{rowId: 'out-c', title: '成果-C', type: 'document', expectedLocation: 'artifacts/c.md'}], dependencyRowIds: ['row-b'], baselineBackgroundRefIds: [refs7[0].refId], reviewer: {teamRefId: refs7[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核-C', evidenceRef: null}}},
    {rowId: 'row-d', title: '任务-D', description: '描述-D', teamRefId: refs7[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选-D', evidenceRef: null}, expectedModel: {provider: null, model: '期望-D', note: 'actual unknown'}, acceptance: ['标准-D'], requiredDeliverables: [{rowId: 'out-d', title: '成果-D', type: 'document', expectedLocation: 'artifacts/d.md'}], dependencyRowIds: ['row-a', 'row-b', 'row-c'], baselineBackgroundRefIds: [refs7[0].refId], reviewer: {teamRefId: refs7[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核-D', evidenceRef: null}}}
  ],
  progressPolicy: {denominator: 'all_legacy_tasks', emptyPercentage: null}
}
s7 = await c7('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev7, payload: plan7})
R.check('Q07.save-full', s7.ok === true, s7.error)
rev7 = s7.data.revision
const v7 = await c7('p0-plan-validate', {expectedRevision: rev7})
R.check('Q07.validate-valid', v7.ok === true && v7.data.valid === true, v7.data?.validationErrors ?? v7.error)
const pv = v7.data.previewPayload
R.check('Q07.preview-canonical-and-hash', v7.data.canonicalJson === canonicalize(pv) && v7.data.canonicalJson === canonicalIndependent(pv) && v7.data.payloadHash === H(v7.data.canonicalJson), {canonicalLen: v7.data.canonicalJson.length, payloadHash: v7.data.payloadHash})
R.check('Q07.preview-full-payload-equality', isDeepStrictEqual(pv.payload, plan7), 'payload deep equal')
R.check('Q07.four-task-order-and-dag', JSON.stringify(pv.payload.tasks.map(t => t.rowId)) === JSON.stringify(['row-a', 'row-b', 'row-c', 'row-d']) && JSON.stringify(pv.payload.tasks[3].dependencyRowIds) === JSON.stringify(['row-a', 'row-b', 'row-c']), pv.payload.tasks.map(t => [t.rowId, t.dependencyRowIds]))
const vals14 = [plan7.mission.slug, plan7.mission.goal, plan7.mission.scope, plan7.mission.exclusions, plan7.mission.priority, plan7.mission.knowledgeVersionIds.length, plan7.mission.expectedDeliverables.length, plan7.mission.acceptance.length, plan7.mission.constraints.length, plan7.mission.teamVersionIds.length, plan7.tasks.length, plan7.tasks[0].dependencyRowIds.length, plan7.tasks[0].candidate.id, plan7.tasks[0].acceptance[0]]
R.check('Q07.14-entries-present', isDeepStrictEqual(pv.payload.mission, plan7.mission) && pv.payload.tasks.every((t, i) => isDeepStrictEqual(t, plan7.tasks[i])), {values: vals14})
R.check('Q07.extra-task-fields', pv.payload.tasks.every(t => 'description' in t && 'roleKey' in t && 'expectedModel' in t && 'requiredDeliverables' in t && 'reviewer' in t && 'baselineBackgroundRefIds' in t), Object.keys(pv.payload.tasks[0]))
R.check('Q07.background-gaps-persisted', JSON.stringify(pv.payload.background.gaps) === JSON.stringify(['缺口-子', '缺口-丑']) && pv.payload.background.content === '背景正文-癸', pv.payload.background)
R.check('Q07.refs-sorted-by-refid', JSON.stringify(pv.resolvedReferences.map(x => x.refId)) === JSON.stringify([...pv.resolvedReferences.map(x => x.refId)].sort()) && pv.resolvedReferences.length === 2, pv.resolvedReferences.map(x => x.refId))
R.check('Q07.source-guards-complete', ['bindingRevision', 'metadataHash', 'goalHash', 'tasksHash', 'teamsHash', 'manualHash'].every(k => k in pv.sourceGuards) && Number.isSafeInteger(pv.sourceGuards.bindingRevision) && [pv.sourceGuards.metadataHash, pv.sourceGuards.goalHash, pv.sourceGuards.tasksHash, pv.sourceGuards.teamsHash, pv.sourceGuards.manualHash].every(h => /^[0-9a-f]{64}$/.test(h)), pv.sourceGuards)
// restart: new store instance, new Python process; recover every field
const store2 = p0Store({root: f7.root, python: PYTHON, confirmAuthority: fixtureAuthority})
const got = await store2.request('p0-draft-get', {...f7.scope, draftId: d7})
R.check('Q07.restart-recover-payload', got.ok === true && isDeepStrictEqual(got.data.payload, plan7) && got.data.revision === rev7, {revision: got.data.revision})
const exp7 = await store2.request('p0-export', {...f7.scope, draftId: d7, expectedRevision: rev7})
const doc7 = JSON.parse(exp7.data.content)
R.check('Q07.restart-export-preview', isDeepStrictEqual(doc7.previewPayload, pv) && isDeepStrictEqual(doc7.draft.payload, plan7), {exportSha: exp7.data.sha256})
const conf7 = await c7('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: rev7, planRevision: v7.data.planRevision, payloadHash: v7.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q07.confirm-complete-preview', conf7.ok === true && isDeepStrictEqual(conf7.data.confirmation.previewPayload, pv) && conf7.data.confirmation.canonicalJson === canonicalIndependent(conf7.data.confirmation.previewPayload) && conf7.data.confirmation.executionState === 'not-executed', conf7.error)

// ---------------- Q09 ----------------
const f9 = await makeFixture({tag: 'q09prod', authority: null, withBroken: false})
const prodApi = createP0Api({store: f9.store, confirmAuthority: null, resolveAuthorizedWorkspace: async id => ({id, path: f9.root}), readSources: async () => (await f9.store.request('p0-read', f9.bootstrap)).data})
R.check('Q09.production-capabilities', prodApi.capabilities.confirm === false && prodApi.capabilities.execute === false && prodApi.capabilities.modelActual === 'unknown', prodApi.capabilities)
let a = await prodApi.handle({...f9.scope, action: 'p0-draft-save', draftId: f9.draftId, requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
R.check('Q09.production-save-draft-ok', a.status === 200, a.body.error)
const rev9 = a.body.data.revision
const bgp = await prodApi.handle({...f9.scope, action: 'p0-reference-preview', draftId: f9.draftId, kind: 'background', selection: {locator: 'draft:' + f9.draftId + '/background', teamKey: null, inlineContent: '背景'}, supplement: null})
R.check('Q09.production-preview-ok', bgp.status === 200, bgp.body.error)
const freeze9 = {...f9.scope, action: 'p0-reference-freeze', draftId: f9.draftId, requestId: randomUUID(), expectedRevision: rev9, candidate: bgp.body.data.candidate, candidateHash: bgp.body.data.candidateHash, acknowledgement: 'local-reference-only'}
a = await prodApi.handle(freeze9)
R.check('Q09.production-freeze-503', a.status === 503 && a.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: a.status, code: a.body.error?.code})
const storeForge = await f9.store.request('p0-reference-freeze', {...freeze9, _authority: {canConfirmLocalPlans: true, actor: {kind: 'human', id: 'forged', evidenceRef: 'forged'}}})
R.check('Q09.forged-injected-authority-ignored', storeForge.ok === false && storeForge.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', storeForge.error?.code)
const badStore = p0Store({root: f9.root, python: PYTHON, confirmAuthority: async () => ({canConfirmLocalPlans: true, actor: {kind: 'unknown', id: 'nobody', evidenceRef: 'none'}})})
const badFreeze = await badStore.request('p0-reference-freeze', freeze9)
R.check('Q09.invalid-actor-503', badFreeze.ok === false && badFreeze.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', badFreeze.error?.code)
const validate9 = await prodApi.handle({...f9.scope, action: 'p0-plan-validate', draftId: f9.draftId, expectedRevision: rev9})
const confirm9 = {...f9.scope, action: 'p0-plan-confirm', draftId: f9.draftId, requestId: randomUUID(), expectedRevision: rev9, planRevision: validate9.body.data.planRevision, payloadHash: validate9.body.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'}
a = await prodApi.handle(confirm9)
R.check('Q09.production-confirm-503', a.status === 503 && a.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: a.status, code: a.body.error?.code})
const read9 = await f9.store.request('p0-read', f9.bootstrap)
R.check('Q09.read-capability-declares-no-authority', read9.data.capabilities.confirm === false && read9.data.capabilities.confirmCapability?.available === false, read9.data.capabilities)

// fixture authority success is a separate test layer only
const f9b = await makeFixture({tag: 'q09fixture', authority: fixtureAuthority, withBroken: false})
const fixApi = createP0Api({store: f9b.store, confirmAuthority: fixtureAuthority, resolveAuthorizedWorkspace: async id => ({id, path: f9b.root}), readSources: async () => (await f9b.store.request('p0-read', f9b.bootstrap)).data})
let b = await fixApi.handle({...f9b.scope, action: 'p0-draft-save', draftId: f9b.draftId, requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
let revF = b.body.data.revision
const fr9 = []
for (const kind of ['background', 'team_compat']) {
  const selection = kind === 'background' ? {locator: 'draft:' + f9b.draftId + '/background', teamKey: null, inlineContent: '背景'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const supplement = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现'], reviewRoleKeys: ['reviewer'], expectedModel: null}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const pre = await fixApi.handle({...f9b.scope, action: 'p0-reference-preview', draftId: f9b.draftId, kind, selection, supplement})
  const fr = await fixApi.handle({...f9b.scope, action: 'p0-reference-freeze', draftId: f9b.draftId, requestId: randomUUID(), expectedRevision: revF, candidate: pre.body.data.candidate, candidateHash: pre.body.data.candidateHash, acknowledgement: 'local-reference-only'})
  R.check('Q09.fixture-freeze-' + kind, fr.status === 200 && fr.body.data.reference.confirmedBy?.id === 'qa-fixture-human', fr.body.error)
  revF = fr.body.data.draft.revision
  fr9.push(fr.body.data.reference)
}
const planF = payloadBase()
planF.backgroundRefIds = [fr9[0].refId]; planF.teamCompatibilityRefIds = [fr9[1].refId]
planF.tasks = [{rowId: 'row-a', title: '任务', description: '描述', teamRefId: fr9[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选', evidenceRef: null}, expectedModel: null, acceptance: ['验收'], requiredDeliverables: [{rowId: 'out-a', title: '成果', type: 'document', expectedLocation: 'artifacts/a.md'}], dependencyRowIds: [], baselineBackgroundRefIds: [fr9[0].refId], reviewer: {teamRefId: fr9[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核', evidenceRef: null}}}]
b = await fixApi.handle({...f9b.scope, action: 'p0-draft-save', draftId: f9b.draftId, requestId: randomUUID(), expectedRevision: revF, payload: planF})
revF = b.body.data.revision
const valF = await fixApi.handle({...f9b.scope, action: 'p0-plan-validate', draftId: f9b.draftId, expectedRevision: revF})
const cf = await fixApi.handle({...f9b.scope, action: 'p0-plan-confirm', draftId: f9b.draftId, requestId: randomUUID(), expectedRevision: revF, planRevision: valF.body.data.planRevision, payloadHash: valF.body.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q09.fixture-confirm-success', cf.status === 200 && cf.body.data.confirmation.confirmationScope === 'local-plan-only' && cf.body.data.confirmation.executionState === 'not-executed' && cf.body.data.confirmation.actor.id === 'qa-fixture-human', {status: cf.status, error: cf.body.error})
const prodAgain = await prodApi.handle(freeze9)
R.check('Q09.production-still-503-after-fixture', prodAgain.status === 503 && prodAgain.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: prodAgain.status})

const s = await R.save('q02-q07-q09')
process.exitCode = s.fail ? 1 : 0