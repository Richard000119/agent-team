// Reviewer Q02 read-only/identity raw preservation + Q07 14 entries / full task array /
// restart recovery, on reviewer-owned isolated fixtures. Business bytes hashed before/after.
import {readFile, writeFile, copyFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID, createHash} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {newFixture, businessBytes, basePlan, rec, sha, shaFile, canonicalRef, PY} from './qa-001-review-rv-support.mjs'
import {p0Store} from '../../../../plugin/dsh-agent-team/src/p0-store.js'

const R = rec('rv-q02-q07')
const H = t => createHash('sha256').update(t, 'utf8').digest('hex')
const authority = async () => ({canConfirmLocalPlans: true, actor: {kind: 'human', id: 'rv-fixture-human', evidenceRef: 'reviewer:test-only'}})
const f = await newFixture({tag: 'rv-q02', authority})
const before = await businessBytes(f.root)

// ---- Q02 raw value preservation (read layer only)
const read = await f.store.request('p0-read', f.bootstrap)
const raw = read.data.missions.find(m => m.slug === 'qa-raw')
R.check('Q02.mission-present', !!raw, read.data.missions.map(m => m.slug))
R.check('Q02.metadata-unknown-null', raw.legacy.metadata.unknown?.keep === null && raw.legacy.metadata.topExtension === '顶层扩展', raw.legacy.metadata)
R.check('Q02.tasks-top-extension', raw.legacy.tasksDocument.extension?.keep === ' 顶层 ', raw.legacy.tasksDocument.extension)
const t0 = raw.legacy.tasks[0], t1 = raw.legacy.tasks[1], t2 = raw.legacy.tasks[2]
R.check('Q02.title-whitespace-preserved', t0.title === ' 旧任务 ', t0.title)
R.check('Q02.review-history-duplicate-order', t0.review_history.length === 2 && t0.review_history[0].feedback === ' 管道|\n ' && JSON.stringify(t0.review_history[0]) === JSON.stringify(t0.review_history[1]), t0.review_history)
R.check('Q02.unknown-array-order', JSON.stringify(t0.unknown) === JSON.stringify(['z', 'z', null]), t0.unknown)
R.check('Q02.depends-array-order', JSON.stringify(t1.depends_on) === JSON.stringify(['OLD-3', 'OLD-1']), t1.depends_on)
R.check('Q02.acceptance-array-order', JSON.stringify(t1.acceptance_criteria) === JSON.stringify(['b', 'a']), t1.acceptance_criteria)
R.check('Q02.null-vs-missing', t1.review === null && !Object.hasOwn(t2, 'created_at'), {review: t1.review, hasCreatedAt: Object.hasOwn(t2, 'created_at')})
const disk = {
  metadata: await shaFile(join(f.root, 'projects/qa-raw/project.json')),
  tasks: await shaFile(join(f.root, 'projects/qa-raw/tasks.json')),
  goal: await shaFile(join(f.root, 'projects/qa-raw/goal.md')),
  events: await shaFile(join(f.root, 'projects/qa-raw/events.jsonl')),
  decisions: await shaFile(join(f.root, 'projects/qa-raw/decisions.json'))
}
R.check('Q02.source-hashes-match-disk', raw.sources.metadata.sha256 === disk.metadata && raw.sources.tasks.sha256 === disk.tasks && raw.sources.goal.sha256 === disk.goal && raw.sources.events.sha256 === disk.events && raw.sources.decisions.sha256 === disk.decisions, disk)
R.check('Q02.goal-dual-source-equivalent', raw.goalComparison.equivalent === true && raw.goalComparison.metadataHash === H(raw.legacy.metadata.goal) && raw.goalComparison.bodyHash === raw.sources.goal.sha256, raw.goalComparison)
R.check('Q02.events-tail-100-total-unknown', raw.legacy.events.length === 100 && raw.legacy.events[0].index === 5 && raw.legacy.events[99].index === 104 && raw.coverage.events.returned === 100 && raw.coverage.events.total === null && raw.coverage.events.mode === 'tail', {len: raw.legacy.events.length, coverage: raw.coverage.events})
const manual = raw.legacy.manualContext
R.check('Q02.manual-seven-values-exact', ['goal', 'stack', 'architecture', 'development', 'execution', 'plan', 'knownIssues'].every(k => manual[k] === ` ${k} 中文\r\n| ` + (['goal', 'stack', 'architecture', 'development', 'execution', 'plan', 'knownIssues'].indexOf(k) + 1)), manual)
R.check('Q02.manual-decisions-duplicate-order', JSON.stringify(manual.decisions) === JSON.stringify([{text: '重复'}, {text: '重复'}]), manual.decisions)
R.check('Q02.identity-registered-after-bind', raw.identityStatus === 'registered' && raw.taskIdentities.length === 3 && raw.taskIdentities.every(t => t.identityStatus === 'registered'), {status: raw.identityStatus, tasks: raw.taskIdentities})
R.check('Q02.no-bad-group-initially', read.data.partial === false, read.data.partial)

// ---- Q02 full operation set with business bytes untouched
let rev = 0
const reqIds = {}
let r = await f.call('p0-draft-save', {requestId: (reqIds.save = randomUUID()), expectedRevision: 0, payload: basePlan()})
R.check('Q02.op-save', r.ok === true && r.data.revision === 1, r.error)
rev = r.data.revision
const refs = []
for (const kind of ['background', 'team_compat']) {
  const sel = kind === 'background' ? {locator: 'draft:' + f.draftId + '/background', teamKey: null, inlineContent: '复核背景 中文\r\n|😀'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const sup = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现 中文|\n'], reviewRoleKeys: ['reviewer'], expectedModel: null}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const p = await f.call('p0-reference-preview', {kind, selection: sel, supplement: sup})
  R.check('Q02.op-preview-' + kind, p.ok === true, p.error)
  const fr = await f.call('p0-reference-freeze', {requestId: (reqIds['freeze-' + kind] = randomUUID()), expectedRevision: rev, candidate: p.data.candidate, candidateHash: p.data.candidateHash, acknowledgement: 'local-reference-only'})
  R.check('Q02.op-freeze-' + kind, fr.ok === true && typeof fr.data.reference.refId === 'string', fr.error)
  rev = fr.data.draft.revision
  refs.push(fr.data.reference)
}
const plan = basePlan()
plan.backgroundRefIds = [refs[0].refId]
plan.teamCompatibilityRefIds = [refs[1].refId]
plan.tasks = [{rowId: 'row-a', title: '任务甲', description: '描述甲', teamRefId: refs[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选甲', evidenceRef: null}, expectedModel: {provider: null, model: '期望甲', note: 'actual unknown'}, acceptance: ['验收甲'], requiredDeliverables: [{rowId: 'out-a', title: '成果甲', type: 'document', expectedLocation: 'artifacts/a.md'}], dependencyRowIds: [], baselineBackgroundRefIds: [refs[0].refId], reviewer: {teamRefId: refs[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '独立审核甲', evidenceRef: null}}}]
r = await f.call('p0-draft-save', {requestId: (reqIds.plan = randomUUID()), expectedRevision: rev, payload: plan})
R.check('Q02.op-save-plan', r.ok === true, r.error)
rev = r.data.revision
let v = await f.call('p0-plan-validate', {expectedRevision: rev})
R.check('Q02.op-validate', v.ok === true && v.data.valid === true, v.data?.validationErrors ?? v.error)
r = await f.call('p0-plan-confirm', {requestId: (reqIds.confirm = randomUUID()), expectedRevision: rev, planRevision: v.data.planRevision, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q02.op-confirm', r.ok === true && r.data.confirmation.executionState === 'not-executed', r.error)
const cid = r.data.confirmation.id
rev = r.data.draft.revision
r = await f.call('p0-plan-cancel', {requestId: (reqIds.cancel = randomUUID()), expectedRevision: rev, confirmationId: cid, reason: ' 本地取消 |\n'})
R.check('Q02.op-cancel', r.ok === true && r.data.draft.effectiveConfirmation === null, r.error)
rev = r.data.draft.revision
r = await f.call('p0-export', {expectedRevision: rev})
R.check('Q02.op-export-content-sha', r.ok === true && r.data.sha256 === H(r.data.content), r.error)
r = await f.get(reqIds.confirm)
R.check('Q02.op-request-get-original-id', r.ok === true && r.data.result.data.confirmation.id === cid, r.error)
const after = await businessBytes(f.root)
R.check('Q02.business-9-files-byte-unchanged', JSON.stringify(after) === JSON.stringify(before), {diff: Object.keys(before).filter(k => before[k] !== after[k]), keys: Object.keys(before).length})

// ---- Q02 broken sibling isolation + goal conflict + copy detection
await (async () => {
  const fs = await import('node:fs/promises')
  await fs.mkdir(join(f.root, 'projects', 'broken-group'))
  await writeFile(join(f.root, 'projects', 'broken-group', 'project.json'), '{')
  await writeFile(join(f.root, 'projects', 'broken-group', 'tasks.json'), JSON.stringify({tasks: []}))
  await writeFile(join(f.root, 'projects', 'broken-group', 'goal.md'), '# 项目目标\n\n坏组\n')
  await writeFile(join(f.root, 'projects', 'broken-group', 'events.jsonl'), '')
  await writeFile(join(f.root, 'projects', 'broken-group', 'decisions.json'), JSON.stringify({decisions: []}))
})()
const read2 = await f.store.request('p0-read', f.bootstrap)
const raw2 = read2.data.missions.find(m => m.slug === 'qa-raw')
R.check('Q02.broken-sibling-isolated', read2.data.partial === true && read2.data.errors.length === 1 && read2.data.errors[0].scope === 'projects/broken-group' && raw2.legacy.tasks.length === 3 && raw2.legacy.metadata.goal === '复核目标 中文\r\n|原值', {errors: read2.data.errors, tasks: raw2.legacy.tasks.length})

const fConf = await newFixture({tag: 'rv-q02conf', authority})
await writeFile(join(fConf.root, 'projects', 'qa-raw', 'goal.md'), '# 项目目标\n\n乙目标不同\n')
const readConf = await fConf.store.request('p0-read', fConf.bootstrap)
const cRaw = readConf.data.missions.find(m => m.slug === 'qa-raw')
R.check('Q02.goal-conflict-detected', cRaw.goalComparison.equivalent === false && cRaw.goalComparison.code === 'GOAL_CONFLICT', cRaw.goalComparison)

const fCopy = await newFixture({tag: 'rv-q02copy', authority})
await copyFile(join(f.root, '.agent-team-workbench-p0', 'p0.sqlite3'), join(fCopy.root, '.agent-team-workbench-p0', 'p0.sqlite3'))
const copyRead = await fCopy.store.request('p0-read', fCopy.bootstrap)
R.check('Q02.copied-db-detected-manual', copyRead.ok === true && copyRead.data.identityStatus === 'identity_conflict' && copyRead.data.errors.some(e => e.code === 'IDENTITY_RECONCILIATION_REQUIRED'), {status: copyRead.data.identityStatus, errors: copyRead.data.errors.map(e => e.code)})

// ---- Q07 14 entries + 4-task DAG + extra fields + restart + confirm snapshot
const f7 = await newFixture({tag: 'rv-q07', authority})
const d7 = randomUUID()
const c7 = (action, extra = {}) => f7.store.request(action, {...f7.scope, draftId: d7, ...extra})
let s7 = await c7('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: basePlan()})
let rev7 = s7.data.revision
const refs7 = []
for (const kind of ['background', 'team_compat']) {
  const sel = kind === 'background' ? {locator: 'draft:' + d7 + '/background', teamKey: null, inlineContent: '背景 14 入口 中文\r\n|😀'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const sup = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现 中文|\n'], reviewRoleKeys: ['reviewer'], expectedModel: {provider: null, model: null, note: '仅期望'}}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const p = await c7('p0-reference-preview', {kind, selection: sel, supplement: sup})
  const fr = await c7('p0-reference-freeze', {requestId: randomUUID(), expectedRevision: rev7, candidate: p.data.candidate, candidateHash: p.data.candidateHash, acknowledgement: 'local-reference-only'})
  rev7 = fr.data.draft.revision
  refs7.push(fr.data.reference)
}
const mk = (id, title, deps, cand) => ({rowId: id, title, description: '描述-' + id, teamRefId: refs7[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: cand, evidenceRef: null}, expectedModel: {provider: null, model: '期望-' + id, note: 'actual unknown'}, acceptance: ['标准-' + id], requiredDeliverables: [{rowId: 'out-' + id, title: '成果-' + id, type: 'document', expectedLocation: 'artifacts/' + id + '.md'}], dependencyRowIds: deps, baselineBackgroundRefIds: [refs7[0].refId], reviewer: {teamRefId: refs7[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核-' + id, evidenceRef: null}}})
const plan7 = {
  mission: {slug: 'qa-raw', goal: '目标-14-甲', scope: '范围-乙', exclusions: '排除-丙', priority: 'P2', knowledgeVersionIds: [], teamVersionIds: [], expectedDeliverables: ['交付-丁', '交付-戊'], acceptance: ['验收-己'], constraints: ['约束-庚']},
  background: {goal: '背景-辛', authorizedSources: [{locator: 'projects/qa-raw/material.txt', scope: 'project-file', sha256: null, collectedAt: null, content: '补充-壬', missingReason: null}], content: '背景正文-癸', gaps: ['缺口-子', '缺口-丑']},
  backgroundRefIds: [refs7[0].refId], teamCompatibilityRefIds: [refs7[1].refId], goalResolution: null,
  tasks: [mk('row-a', '任务-寅', [], '候选-辰'), mk('row-b', '任务-戌', ['row-a'], '候选-B'), mk('row-c', '任务-C', ['row-b'], '候选-C'), mk('row-d', '任务-D', ['row-a', 'row-b', 'row-c'], '候选-D')],
  progressPolicy: {denominator: 'all_legacy_tasks', emptyPercentage: null}
}
s7 = await c7('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev7, payload: plan7})
R.check('Q07.save-full-plan', s7.ok === true, s7.error)
rev7 = s7.data.revision
const v7 = await c7('p0-plan-validate', {expectedRevision: rev7})
R.check('Q07.valid-plan', v7.ok === true && v7.data.valid === true, v7.data?.validationErrors ?? v7.error)
const pv = v7.data.previewPayload
R.check('Q07.preview-canonical-my-encoder', v7.data.canonicalJson === canonicalRef(pv) && v7.data.payloadHash === H(v7.data.canonicalJson), {len: v7.data.canonicalJson.length})
R.check('Q07.preview-full-payload-equality', isDeepStrictEqual(pv.payload, plan7), 'deep equal')
R.check('Q07.four-task-order-dag', JSON.stringify(pv.payload.tasks.map(t => t.rowId)) === JSON.stringify(['row-a', 'row-b', 'row-c', 'row-d']) && JSON.stringify(pv.payload.tasks[3].dependencyRowIds) === JSON.stringify(['row-a', 'row-b', 'row-c']), pv.payload.tasks.map(t => [t.rowId, t.dependencyRowIds]))
const vals14 = [plan7.mission.slug, plan7.mission.goal, plan7.mission.scope, plan7.mission.exclusions, plan7.mission.priority, plan7.mission.knowledgeVersionIds.length, plan7.mission.expectedDeliverables.length, plan7.mission.acceptance.length, plan7.mission.constraints.length, plan7.mission.teamVersionIds.length, plan7.tasks.length, plan7.tasks[0].dependencyRowIds.length, plan7.tasks[0].candidate.id, plan7.tasks[0].acceptance[0]]
R.check('Q07.14-entries-all-exact', isDeepStrictEqual(pv.payload.mission, plan7.mission) && pv.payload.tasks.every((t, i) => isDeepStrictEqual(t, plan7.tasks[i])), {vals14})
R.check('Q07.extra-task-fields-present', pv.payload.tasks.every(t => 'description' in t && 'roleKey' in t && 'expectedModel' in t && 'requiredDeliverables' in t && 'reviewer' in t && 'baselineBackgroundRefIds' in t), Object.keys(pv.payload.tasks[0]))
R.check('Q07.background-gaps-persisted', JSON.stringify(pv.payload.background.gaps) === JSON.stringify(['缺口-子', '缺口-丑']) && pv.payload.background.content === '背景正文-癸', pv.payload.background)
R.check('Q07.resolved-refs-sorted', JSON.stringify(pv.resolvedReferences.map(x => x.refId)) === JSON.stringify([...pv.resolvedReferences.map(x => x.refId)].sort()) && pv.resolvedReferences.length === 2, pv.resolvedReferences.map(x => x.refId))
R.check('Q07.source-guards-6-keys', ['bindingRevision', 'metadataHash', 'goalHash', 'tasksHash', 'teamsHash', 'manualHash'].every(k => k in pv.sourceGuards) && Number.isSafeInteger(pv.sourceGuards.bindingRevision) && ['metadataHash', 'goalHash', 'tasksHash', 'teamsHash', 'manualHash'].every(k => /^[0-9a-f]{64}$/.test(pv.sourceGuards[k])), pv.sourceGuards)
const store2 = p0Store({root: f7.root, python: PY, confirmAuthority: authority})
const got = await store2.request('p0-draft-get', {...f7.scope, draftId: d7})
R.check('Q07.new-store-instance-recovers-payload', got.ok === true && isDeepStrictEqual(got.data.payload, plan7) && got.data.revision === rev7, {revision: got.data.revision, error: got.error})
const exp7 = await store2.request('p0-export', {...f7.scope, draftId: d7, expectedRevision: rev7})
const doc7 = JSON.parse(exp7.data.content)
R.check('Q07.new-instance-export-preview', isDeepStrictEqual(doc7.previewPayload, pv) && isDeepStrictEqual(doc7.draft.payload, plan7) && exp7.data.sha256 === H(exp7.data.content), {sha: exp7.data.sha256})
const conf7 = await c7('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: rev7, planRevision: v7.data.planRevision, payloadHash: v7.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q07.confirm-snapshot-equals-full-preview', conf7.ok === true && isDeepStrictEqual(conf7.data.confirmation.previewPayload, pv) && conf7.data.confirmation.canonicalJson === canonicalRef(conf7.data.confirmation.previewPayload) && conf7.data.confirmation.executionState === 'not-executed', conf7.error)

const s = await R.save()
process.exitCode = s.fail ? 1 : 0