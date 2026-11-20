// Reviewer Q01 candidate identity + Q09 production authority gate + Q10 zero-control,
// driven through the real workspace src/index.js route with a reviewer-owned Schemastery stub.
import {registerHooks} from 'node:module'
import {readFile} from 'node:fs/promises'
import {createHash, randomUUID} from 'node:crypto'
import {fileURLToPath} from 'node:url'
import {join, resolve} from 'node:path'
import {newFixture, basePlan, rec, sha, shaFile, PLUGIN, PY, canonicalRef} from './qa-001-review-rv-support.mjs'
import {p0Store} from '../../../../plugin/dsh-agent-team/src/p0-store.js'
import {createP0Api} from '../../../../plugin/dsh-agent-team/src/p0-api.js'

const STUB = new URL('./qa-001-review-rv-schema-stub.mjs', import.meta.url).href
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/schemastery') return {url: STUB, shortCircuit: true}
    return next(specifier, context)
  }
})

const R = rec('rv-q01-q09-q10')
const ENTRY = new URL('../../../../plugin/dsh-agent-team/src/index.js', import.meta.url)
const entryPath = fileURLToPath(ENTRY)
const entrySha = sha(await readFile(ENTRY))
const env = JSON.parse(await readFile(resolve(PLUGIN, '..', '..', 'projects', 'workbench-p0', 'artifacts', 'qa-001-env.json'), 'utf8'))

R.check('Q01.entry-is-workspace-plugin-index', entryPath === resolve(PLUGIN, 'src', 'index.js'), {entry: entryPath, profileEnvPresent: process.env.DSH_PROFILE_DIR !== undefined, profileEnv: process.env.DSH_PROFILE_DIR ?? null})
R.check('Q01.not-profile-entry', !entryPath.toLowerCase().includes('profiles'), entryPath)
R.check('Q01.entry-sha-equals-env-manifest', entrySha.toUpperCase() === env.env.productManifest['src/index.js'].sha256.toUpperCase(), {sha: entrySha, env: env.env.productManifest['src/index.js'].sha256})
R.check('Q01.entry-bytes-equal-env', (await readFile(ENTRY)).length === env.env.productManifest['src/index.js'].bytes, (await readFile(ENTRY)).length)
R.check('Q01.stub-is-reviewer-owned-schemastery-only', STUB.includes('qa-001-review-rv-schema-stub.mjs') && (await shaFile(new URL(STUB))) === sha(await readFile(new URL(STUB))), STUB)

const {apply} = await import(ENTRY.href)
const f = await newFixture({tag: 'rv-q01', authority: null})
const control = []
const spy = name => (..._a) => { control.push(name); throw new Error('REVIEWER CONTROL TRAP HIT: ' + name) }
const routes = new Map()
const ctx = {
  connection: {fetch: {register: r => routes.set(r.path, r.fetch)}},
  effect: () => {},
  workspaceRegistry: {get: id => id === 'reviewer-ws' ? {id, path: f.root, title: 'reviewer'} : null, list: () => [{id: 'reviewer-ws', path: f.root, title: 'reviewer'}]},
  sessions: {get: spy('sessions.get'), ensureSession: spy('sessions.ensureSession'), selectModel: spy('sessions.selectModel'), create: spy('sessions.create')},
  sessionPersistence: {stat: spy('sessionPersistence.stat')},
  subagents: {prompt: spy('subagents.prompt'), startActivation: spy('subagents.startActivation'), interrupt: spy('subagents.interrupt'), interruptByParent: spy('subagents.interruptByParent'), send: spy('subagents.send'), listDescendants: spy('subagents.listDescendants')},
  agents: {get: spy('agents.get')},
  llm: {resolveCallConfig: spy('llm.resolveCallConfig')},
  sessionController: {modelCatalog: spy('sessionController.modelCatalog')},
  sessionProjections: {stateOf: spy('sessionProjections.stateOf')},
  logger: {warn: () => {}}
}
apply(ctx, {workspaceRoot: f.root, python: PY})
R.check('Q01.routes-registered', routes.has('/api/agent-team') && routes.has('/api/agent-team/model-dispatch'), [...routes.keys()])
const handler = routes.get('/api/agent-team')
const call = async body => {
  const req = new Request('http://reviewer.local/api/agent-team', {method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body)})
  const res = await handler(req)
  return {status: res.status, body: await res.json()}
}
const getBody = await (await handler(new Request('http://reviewer.local/api/agent-team'))).json()
R.check('Q01.capabilities-p0', Array.isArray(getBody.capabilities) && getBody.capabilities.includes('p0-contract-v1'), getBody.capabilities)
R.check('Q01.production-capabilities-closed', getBody.p0?.confirm === false && getBody.p0?.execute === false && getBody.p0?.modelActual === 'unknown', getBody.p0)
R.check('Q01.version-0.5.1', getBody.version === '0.5.1', getBody.version)

// ---- Q10: full P0 action surface through the real route, success + failure + retry.
let r = await call({...f.bootstrap, action: 'p0-read'})
R.check('Q10.p0-read', r.status === 200 && r.body.ok === true, {status: r.status, error: r.body.error})
const bindRev = r.body.data.binding.revision
const bindCandidate = r.body.data.bindingCandidateHash
r = await call({contractVersion: 1, workspaceId: 'reviewer-ws', workspaceKey: f.bound.binding.workspaceKey, missionIdentity: null, action: 'p0-bind', mode: 'extend', requestId: randomUUID(), expectedRevision: bindRev, candidateHash: bindCandidate, attestation: {label: 'reviewer', statement: 'independent review'}, previousWorkspaceKey: null, targetSlug: null})
R.check('Q10.p0-bind-extend', r.status === 200 && r.body.data.binding.revision === bindRev + 1, {status: r.status, error: r.body.error})
const mission = r.body.data.identities.find(i => i.entityKind === 'mission' && i.legacyLocator === 'projects/qa-raw')
const scope = {contractVersion: 1, workspaceId: 'reviewer-ws', workspaceKey: r.body.data.binding.workspaceKey, missionIdentity: {missionId: mission.entityId, generation: mission.generation}}
const saveId = randomUUID()
r = await call({...scope, action: 'p0-draft-save', draftId: f.draftId, requestId: saveId, expectedRevision: 0, payload: basePlan()})
R.check('Q10.p0-draft-save', r.status === 200 && r.body.data.revision === 1, {status: r.status, error: r.body.error})
let rev = r.body.data.revision
r = await call({...scope, action: 'p0-draft-get', draftId: f.draftId})
R.check('Q10.p0-draft-get-roundtrip', r.status === 200 && r.body.data.revision === 1 && r.body.data.payload.mission.goal === '复核目标 中文\r\n|原值', {status: r.status, error: r.body.error})
r = await call({...scope, action: 'p0-reference-preview', draftId: f.draftId, kind: 'background', selection: {locator: 'draft:' + f.draftId + '/background', teamKey: null, inlineContent: '复核背景'}, supplement: null})
R.check('Q10.p0-reference-preview', r.status === 200 && typeof r.body.data.candidateHash === 'string', {status: r.status, error: r.body.error})
const bg = r.body.data
const freezeBody = {...scope, action: 'p0-reference-freeze', draftId: f.draftId, requestId: randomUUID(), expectedRevision: rev, candidate: bg.candidate, candidateHash: bg.candidateHash, acknowledgement: 'local-reference-only'}
r = await call(freezeBody)
R.check('Q10.p0-reference-freeze-503', r.status === 503 && r.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: r.status, code: r.body.error?.code})
r = await call(freezeBody)
R.check('Q10.p0-reference-freeze-retry-503', r.status === 503 && r.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: r.status, code: r.body.error?.code})
r = await call({...scope, action: 'p0-plan-validate', draftId: f.draftId, expectedRevision: rev})
R.check('Q10.p0-plan-validate', r.status === 200 && typeof r.body.data.payloadHash === 'string', {status: r.status, error: r.body.error})
const payloadHash = r.body.data.payloadHash
const planRevision = r.body.data.planRevision
const confirmBody = {...scope, action: 'p0-plan-confirm', draftId: f.draftId, requestId: randomUUID(), expectedRevision: rev, planRevision, payloadHash, acknowledgement: 'local-plan-only-not-executed'}
r = await call(confirmBody)
R.check('Q10.p0-plan-confirm-503', r.status === 503 && r.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: r.status, code: r.body.error?.code})
r = await call(confirmBody)
R.check('Q10.p0-plan-confirm-retry-503', r.status === 503 && r.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: r.status, code: r.body.error?.code})
r = await call({...scope, action: 'p0-plan-cancel', draftId: f.draftId, requestId: randomUUID(), expectedRevision: rev, confirmationId: randomUUID(), reason: 'reviewer cancel without confirmation'})
R.check('Q10.p0-plan-cancel-409', r.status === 409 && r.body.error.code === 'CONFIRMATION_STALE', {status: r.status, code: r.body.error?.code})
r = await call({...scope, action: 'p0-request-get', requestId: randomUUID()})
R.check('Q10.p0-request-get-404', r.status === 404 && r.body.error.code === 'REQUEST_NOT_FOUND', {status: r.status, code: r.body.error?.code})
r = await call({...scope, action: 'p0-request-get', requestId: saveId})
R.check('Q10.p0-request-get-saved', r.status === 200 && r.body.data.result.data.revision === 1, {status: r.status, code: r.body.error?.code})
r = await call({...scope, action: 'p0-export', draftId: f.draftId, expectedRevision: rev})
R.check('Q10.p0-export-sha', r.status === 200 && typeof r.body.data.content === 'string' && r.body.data.sha256 === createHash('sha256').update(r.body.data.content, 'utf8').digest('hex'), {status: r.status, error: r.body.error})
r = await call({...f.bootstrap, action: 'p0-command', argv: ['start-task']})
R.check('Q10.unknown-p0-action-not-legacy', r.status === 400 && r.body.error.code === 'INVALID_FIELD', {status: r.status, code: r.body.error?.code})
r = await call('{broken json')
R.check('Q10.malformed-json-400', r.status === 400 && r.body.error.code === 'INVALID_JSON', {status: r.status, code: r.body.error?.code})
r = await call({...f.bootstrap, action: 'p0-read', _authority: {canConfirmLocalPlans: true}})
R.check('Q10.forged-authority-body-rejected', r.status === 400 && r.body.error.fields?.[0]?.path === '/_authority', {status: r.status, fields: r.body.error?.fields})
R.check('Q10.zero-control-calls', control.length === 0, {count: control.length, control})

// ---- Q09: production authority gate (separate fixture / api instance, no session control).
const f9 = await newFixture({tag: 'rv-q09', authority: null})
const prod = createP0Api({store: f9.store, confirmAuthority: null, resolveAuthorizedWorkspace: async id => ({id, path: f9.root}), readSources: async () => (await f9.store.request('p0-read', f9.bootstrap)).data})
R.check('Q09.production-capabilities', prod.capabilities.confirm === false && prod.capabilities.execute === false && prod.capabilities.modelActual === 'unknown', prod.capabilities)
let a = await prod.handle({...f9.scope, action: 'p0-draft-save', draftId: f9.draftId, requestId: randomUUID(), expectedRevision: 0, payload: basePlan()})
R.check('Q09.production-draft-save-allowed', a.status === 200, a.body.error)
const rev9 = a.body.data.revision
const pre = await prod.handle({...f9.scope, action: 'p0-reference-preview', draftId: f9.draftId, kind: 'background', selection: {locator: 'draft:' + f9.draftId + '/background', teamKey: null, inlineContent: '复核背景'}, supplement: null})
R.check('Q09.production-preview-allowed', pre.status === 200, pre.body.error)
const freeze9 = {...f9.scope, action: 'p0-reference-freeze', draftId: f9.draftId, requestId: randomUUID(), expectedRevision: rev9, candidate: pre.body.data.candidate, candidateHash: pre.body.data.candidateHash, acknowledgement: 'local-reference-only'}
a = await prod.handle(freeze9)
R.check('Q09.production-freeze-503', a.status === 503 && a.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: a.status, code: a.body.error?.code})
const forged = await f9.store.request('p0-reference-freeze', {...freeze9, _authority: {canConfirmLocalPlans: true, actor: {kind: 'human', id: 'forged', evidenceRef: 'forged'}}})
R.check('Q09.forged-store-authority-ignored', forged.ok === false && forged.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', forged.error?.code)
const badStore = p0Store({root: f9.root, python: PY, confirmAuthority: async () => ({canConfirmLocalPlans: true, actor: {kind: 'unknown', id: 'nobody', evidenceRef: 'none'}})})
const badFreeze = await badStore.request('p0-reference-freeze', freeze9)
R.check('Q09.invalid-actor-503', badFreeze.ok === false && badFreeze.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', badFreeze.error?.code)
const val9 = await prod.handle({...f9.scope, action: 'p0-plan-validate', draftId: f9.draftId, expectedRevision: rev9})
a = await prod.handle({...f9.scope, action: 'p0-plan-confirm', draftId: f9.draftId, requestId: randomUUID(), expectedRevision: rev9, planRevision: val9.body.data.planRevision, payloadHash: val9.body.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q09.production-confirm-503', a.status === 503 && a.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: a.status, code: a.body.error?.code})
const read9 = await f9.store.request('p0-read', f9.bootstrap)
R.check('Q09.read-declares-no-authority', read9.data.capabilities.confirm === false && read9.data.capabilities.confirmCapability?.available === false, read9.data.capabilities)

// fixture authority success is explicitly a different layer; production stays 503 afterwards.
const f9f = await newFixture({tag: 'rv-q09f', authority: async () => ({canConfirmLocalPlans: true, actor: {kind: 'human', id: 'rv-fixture-human', evidenceRef: 'reviewer:test-only'}})})
const fix = createP0Api({store: f9f.store, confirmAuthority: async () => ({canConfirmLocalPlans: true, actor: {kind: 'human', id: 'rv-fixture-human', evidenceRef: 'reviewer:test-only'}}), resolveAuthorizedWorkspace: async id => ({id, path: f9f.root}), readSources: async () => (await f9f.store.request('p0-read', f9f.bootstrap)).data})
let b = await fix.handle({...f9f.scope, action: 'p0-draft-save', draftId: f9f.draftId, requestId: randomUUID(), expectedRevision: 0, payload: basePlan()})
let revF = b.body.data.revision
const refs = []
for (const kind of ['background', 'team_compat']) {
  const sel = kind === 'background' ? {locator: 'draft:' + f9f.draftId + '/background', teamKey: null, inlineContent: '复核背景 中文'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const sup = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现'], reviewRoleKeys: ['reviewer'], expectedModel: null}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const p = await fix.handle({...f9f.scope, action: 'p0-reference-preview', draftId: f9f.draftId, kind, selection: sel, supplement: sup})
  const fr = await fix.handle({...f9f.scope, action: 'p0-reference-freeze', draftId: f9f.draftId, requestId: randomUUID(), expectedRevision: revF, candidate: p.body.data.candidate, candidateHash: p.body.data.candidateHash, acknowledgement: 'local-reference-only'})
  R.check('Q09.fixture-freeze-' + kind, fr.status === 200 && fr.body.data.reference.confirmedBy?.id === 'rv-fixture-human', fr.body.error)
  revF = fr.body.data.draft.revision
  refs.push(fr.body.data.reference)
}
const planF = basePlan()
planF.backgroundRefIds = [refs[0].refId]
planF.teamCompatibilityRefIds = [refs[1].refId]
planF.tasks = [{rowId: 'row-a', title: '任务', description: '描述', teamRefId: refs[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选', evidenceRef: null}, expectedModel: null, acceptance: ['验收'], requiredDeliverables: [{rowId: 'out-a', title: '成果', type: 'document', expectedLocation: 'artifacts/a.md'}], dependencyRowIds: [], baselineBackgroundRefIds: [refs[0].refId], reviewer: {teamRefId: refs[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核', evidenceRef: null}}}]
b = await fix.handle({...f9f.scope, action: 'p0-draft-save', draftId: f9f.draftId, requestId: randomUUID(), expectedRevision: revF, payload: planF})
revF = b.body.data.revision
const vF = await fix.handle({...f9f.scope, action: 'p0-plan-validate', draftId: f9f.draftId, expectedRevision: revF})
const cF = await fix.handle({...f9f.scope, action: 'p0-plan-confirm', draftId: f9f.draftId, requestId: randomUUID(), expectedRevision: revF, planRevision: vF.body.data.planRevision, payloadHash: vF.body.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q09.fixture-confirm-success', cF.status === 200 && cF.body.data.confirmation.confirmationScope === 'local-plan-only' && cF.body.data.confirmation.executionState === 'not-executed' && cF.body.data.confirmation.actor.id === 'rv-fixture-human', {status: cF.status, error: cF.body.error})
const again = await prod.handle(freeze9)
R.check('Q09.production-still-503-after-fixture-success', again.status === 503 && again.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: again.status})

// canonical cross-check of the confirmation snapshot uses my own encoder, not the candidate's.
const confObj = cF.body.data.confirmation
R.check('Q09.confirmation-canonical-matches-reviewer-encoder', confObj.canonicalJson === canonicalRef(confObj.previewPayload) && confObj.payloadHash === createHash('sha256').update(confObj.canonicalJson, 'utf8').digest('hex'), {len: confObj.canonicalJson?.length})

const s = await R.save()
process.exitCode = s.fail ? 1 : 0