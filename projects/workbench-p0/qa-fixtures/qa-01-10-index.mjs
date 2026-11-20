// Q01 candidate import identity + Q10 zero-control trap across all P0 actions.
// Independent probe: registers the workspace src/index.js with a QA-only Schemastery
// replacement (never the profile entry, never a silent skip).
import {registerHooks} from 'node:module'
import {readFile} from 'node:fs/promises'
import {createHash, randomUUID} from 'node:crypto'
import assert from 'node:assert/strict'
import {makeFixture, payloadBase, sha, record, PLUGIN, PYTHON} from './qa-support.mjs'
import {fileURLToPath} from 'node:url'
import {resolve} from 'node:path'

const STUB = new URL('./schema-stub.mjs', import.meta.url).href
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/schemastery') return {url: STUB, shortCircuit: true}
    return next(specifier, context)
  }
})

const R = record('q01-q10')
const ENTRY = new URL('../../../plugin/dsh-agent-team/src/index.js', import.meta.url)
const entrySource = await readFile(ENTRY)
const entrySha = sha(entrySource)
const stubSha = sha(await readFile(new URL(STUB)))
const entryPath = fileURLToPath(ENTRY)

R.check('Q01.entry-is-workspace-index', entryPath === resolve(PLUGIN, 'src', 'index.js'), {imported: entryPath, profileEnvPresent: process.env.DSH_PROFILE_DIR !== undefined, profileEnvValue: process.env.DSH_PROFILE_DIR ?? null})
R.check('Q01.not-profile-entry', !entryPath.toLowerCase().includes('profiles'), entryPath)
R.check('Q01.entry-sha-matches-manifest', entrySha.toUpperCase() === '5970ED5085D018A89EDBD795F1F8D21935CFFA5D1476BBC20017D8C4C9AA842A', entrySha)
R.check('Q01.stub-scope-is-schemastery-only', STUB.endsWith('/qa-fixtures/schema-stub.mjs'), {stub: STUB, stubSha})

const {apply} = await import(ENTRY.href)
const f = await makeFixture({tag: 'q01q10', withBroken: false})
const calls = []
const spy = name => (...args) => { calls.push({name, at: new Date().toISOString()}); throw new Error('QA CONTROL CALLED: ' + name) }
const routes = new Map()
const ctx = {
  connection: {fetch: {register: r => { routes.set(r.path, r.fetch) }}},
  workspaceRegistry: {get: id => id === 'fixture-root' ? {id, path: f.root, title: 'QA'} : id === 'other' ? {id, path: process.cwd(), title: 'other'} : null, list: () => [{id: 'fixture-root', path: f.root, title: 'QA'}]},
  sessions: {get: spy('sessions.get'), ensureSession: spy('sessions.ensureSession'), selectModel: spy('sessions.selectModel'), create: spy('sessions.create')},
  sessionPersistence: {stat: spy('sessionPersistence.stat')},
  subagents: {prompt: spy('subagents.prompt'), startActivation: spy('subagents.startActivation'), interrupt: spy('subagents.interrupt'), interruptByParent: spy('subagents.interruptByParent'), send: spy('subagents.send'), listDescendants: spy('subagents.listDescendants')},
  agents: {get: spy('agents.get')},
  llm: {resolveCallConfig: spy('llm.resolveCallConfig')},
  sessionController: {modelCatalog: spy('sessionController.modelCatalog')},
  sessionProjections: {stateOf: spy('sessionProjections.stateOf')},
  logger: {warn: () => {}}
}
apply(ctx, {workspaceRoot: f.root, python: PYTHON})
R.check('Q01.routes-registered', routes.has('/api/agent-team') && routes.has('/api/agent-team/model-dispatch'), [...routes.keys()])
const handler = routes.get('/api/agent-team')
const call = async body => {
  const req = new Request('http://local/api/agent-team', {method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body)})
  const res = await handler(req)
  return {status: res.status, body: await res.json()}
}
const get = await (await handler(new Request('http://local/api/agent-team'))).json()
R.check('Q01.capabilities', Array.isArray(get.capabilities) && get.capabilities.includes('p0-contract-v1'), get.capabilities)
R.check('Q01.production-capabilities', get.p0.confirm === false && get.p0.execute === false && get.p0.modelActual === 'unknown', get.p0)
R.check('Q01.version', get.version === '0.5.1', get.version)

// ---- Q10: drive every P0 action (success + failure + retry) through the real index route.
let r = await call({...f.bootstrap, action: 'p0-read'})
R.check('Q10.p0-read', r.status === 200 && r.body.ok === true, {status: r.status})
const bindRev = r.body.data.binding.revision
const bindCandidate = r.body.data.bindingCandidateHash
r = await call({contractVersion: 1, workspaceId: 'fixture-root', workspaceKey: f.bound.binding.workspaceKey, missionIdentity: null, action: 'p0-bind', mode: 'extend', requestId: randomUUID(), expectedRevision: bindRev, candidateHash: bindCandidate, attestation: {label: 'qa', statement: 'QA isolated'}, previousWorkspaceKey: null, targetSlug: null})
R.check('Q10.p0-bind', r.status === 200 && r.body.data.binding.revision === bindRev + 1, {status: r.status, error: r.body.error})
const mission = r.body.data.identities.find(i => i.entityKind === 'mission' && i.legacyLocator === 'projects/qa-raw')
const scope = {contractVersion: 1, workspaceId: 'fixture-root', workspaceKey: r.body.data.binding.workspaceKey, missionIdentity: {missionId: mission.entityId, generation: mission.generation}}
const saveReq = randomUUID()
r = await call({...scope, action: 'p0-draft-save', draftId: f.draftId, requestId: saveReq, expectedRevision: 0, payload: payloadBase()})
R.check('Q10.p0-draft-save', r.status === 200 && r.body.data.revision === 1, {status: r.status, error: r.body.error})
let rev = r.body.data.revision
r = await call({...scope, action: 'p0-draft-get', draftId: f.draftId})
R.check('Q10.p0-draft-get', r.status === 200 && r.body.data.revision === 1 && r.body.data.payload.mission.goal === '目标 中文\r\n|原值', {status: r.status})
r = await call({...scope, action: 'p0-reference-preview', draftId: f.draftId, kind: 'background', selection: {locator: 'draft:' + f.draftId + '/background', teamKey: null, inlineContent: 'QA 背景'}, supplement: null})
R.check('Q10.p0-reference-preview', r.status === 200 && typeof r.body.data.candidateHash === 'string', {status: r.status, error: r.body.error})
const bgPreview = r.body.data
const freezeReq = randomUUID()
const freezeBody = {...scope, action: 'p0-reference-freeze', draftId: f.draftId, requestId: freezeReq, expectedRevision: rev, candidate: bgPreview.candidate, candidateHash: bgPreview.candidateHash, acknowledgement: 'local-reference-only'}
r = await call(freezeBody)
R.check('Q10.p0-reference-freeze-503', r.status === 503 && r.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: r.status, code: r.body.error?.code})
r = await call(freezeBody)
R.check('Q10.p0-reference-freeze-retry-503', r.status === 503 && r.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: r.status, code: r.body.error?.code})
r = await call({...scope, action: 'p0-plan-validate', draftId: f.draftId, expectedRevision: rev})
R.check('Q10.p0-plan-validate', r.status === 200 && typeof r.body.data.payloadHash === 'string', {status: r.status})
const payloadHash = r.body.data.payloadHash
const planRevision = r.body.data.planRevision
const confirmBody = {...scope, action: 'p0-plan-confirm', draftId: f.draftId, requestId: randomUUID(), expectedRevision: rev, planRevision, payloadHash, acknowledgement: 'local-plan-only-not-executed'}
r = await call(confirmBody)
R.check('Q10.p0-plan-confirm-503', r.status === 503 && r.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: r.status, code: r.body.error?.code})
r = await call(confirmBody)
R.check('Q10.p0-plan-confirm-retry-503', r.status === 503 && r.body.error.code === 'CONFIRM_AUTHORITY_UNAVAILABLE', {status: r.status, code: r.body.error?.code})
r = await call({...scope, action: 'p0-plan-cancel', draftId: f.draftId, requestId: randomUUID(), expectedRevision: rev, confirmationId: randomUUID(), reason: 'QA cancel without confirmation'})
R.check('Q10.p0-plan-cancel-reject', r.status === 409 && r.body.error.code === 'CONFIRMATION_STALE', {status: r.status, code: r.body.error?.code})
r = await call({...scope, action: 'p0-request-get', requestId: randomUUID()})
R.check('Q10.p0-request-get-404', r.status === 404 && r.body.error.code === 'REQUEST_NOT_FOUND', {status: r.status, code: r.body.error?.code})
r = await call({...scope, action: 'p0-request-get', requestId: saveReq})
R.check('Q10.p0-request-get-saved', r.status === 200 && r.body.data.result.data.revision === 1, {status: r.status, code: r.body.error?.code})
r = await call({...scope, action: 'p0-export', draftId: f.draftId, expectedRevision: rev})
R.check('Q10.p0-export', r.status === 200 && typeof r.body.data.content === 'string' && r.body.data.sha256 === createHash('sha256').update(r.body.data.content, 'utf8').digest('hex'), {status: r.status})
r = await call({...f.bootstrap, action: 'p0-command', argv: ['start-task']})
R.check('Q10.unknown-p0-action-no-legacy', r.status === 400 && r.body.error.code === 'INVALID_FIELD', {status: r.status, code: r.body.error?.code})
r = await call('{broken')
R.check('Q10.malformed-json', r.status === 400 && r.body.error.code === 'INVALID_JSON', {status: r.status, code: r.body.error?.code})
r = await call({...f.bootstrap, action: 'p0-read', _authority: {canConfirmLocalPlans: true}})
R.check('Q10.forged-authority-body-rejected', r.status === 400 && r.body.error.fields?.[0]?.path === '/_authority', {status: r.status})
R.check('Q10.zero-control-calls', calls.length === 0, {count: calls.length, calls})

const s = await R.save('q01-q10')
process.exitCode = s.fail ? 1 : 0
