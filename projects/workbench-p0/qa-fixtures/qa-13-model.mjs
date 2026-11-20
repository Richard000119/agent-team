// Model-dispatch evidence (isolated simulation only): explicit-only, disabled default,
// allowlist, prompt bytes, hostRequestModel=null / verificationStatus=unavailable /
// supplierExecution=unknown, unknown-dispatch recovery without re-dispatch, front-end
// not wired to legacy control, bundle equality. No real Host/session/model is created.
import {readFile, mkdir, rm} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash, randomUUID} from 'node:crypto'
import {isDeepStrictEqual} from 'node:util'
import {record, sha, canonicalIndependent, PLUGIN, TMP} from './qa-support.mjs'
import {createModelDispatchAdapter, validateChoice, makePrompt, canonical, intersectRoutes, sha256 as adSha} from '../../../plugin/dsh-agent-team/src/model-dispatch-adapter.js'
import {createDispatchStore} from '../../../plugin/dsh-agent-team/src/model-dispatch-store.js'
import {createModelDispatchApi} from '../../../plugin/dsh-agent-team/src/model-dispatch-api.js'

const R = record('model')
const H = v => sha(Buffer.from(v, 'utf8'))
const failCode = fn => { try { fn(); return null } catch (e) { return e.code ?? String(e) } }

// ---- default disabled + explicit-only
const disabled = createModelDispatchAdapter({enabled: false, allowedRoutes: []})
const disCat = await disabled.catalog()
R.check('MODEL.disabled-catalog', disCat.status === 'unavailable' && disCat.reason === 'DISABLED' && disCat.groups.length === 0, disCat)
const disRes = await disabled.resolveSelection({provider: 'p', model: 'm'}).then(() => null, e => e.code)
R.check('MODEL.disabled-resolve-503', disRes === 'DISPATCH_DISABLED', disRes)
const rejections = [
  ['inherit-mode', {mode: 'inherit', selection: {provider: 'p', model: 'm'}}],
  ['no-selection', {mode: 'explicit'}],
  ['unknown-key', {mode: 'explicit', selection: {provider: 'p', model: 'm'}, fallback: true}],
  ['missing-model', {mode: 'explicit', selection: {provider: 'p'}}],
  ['empty-provider', {mode: 'explicit', selection: {provider: '', model: 'm'}}],
  ['non-string-effort', {mode: 'explicit', selection: {provider: 'p', model: 'm', reasoningEffort: 3}}]
]
const rejected = rejections.map(([name, choice]) => ({name, code: failCode(() => validateChoice(choice))}))
R.check('MODEL.validate-choice-six-rejections', rejected.every(r => r.code === 'CHOICE_REQUIRED'), rejected)
R.check('MODEL.validate-choice-explicit-ok', JSON.stringify(validateChoice({mode: 'explicit', selection: {provider: 'p', model: 'm', reasoningEffort: 'high'}})) === JSON.stringify({provider: 'p', model: 'm', reasoningEffort: 'high'}), null)

// ---- enabled + allowlist intersection (no real catalog service)
const catalog = () => ({groups: [{id: 'qwen-token-plan-cn', models: [{id: 'deepseek-v4.1-flash', reasoning: {efforts: [{id: 'high'}]}}, {id: 'other'}]}, {id: 'localhost', models: [{id: 'MiniMax-M3'}]}]})
const allowed = [{provider: 'qwen-token-plan-cn', model: 'deepseek-v4.1-flash'}]
let activationCalls = 0
const adapter = createModelDispatchAdapter({enabled: true, allowedRoutes: allowed, catalog, resolveCallConfig: async s => ({provider: s.provider, model: s.model, reasoningEffort: s.reasoningEffort}), startActivation: async spec => { activationCalls++; return {childId: spec.childId, accepted: true} }})
const cat = await adapter.catalog()
R.check('MODEL.catalog-allowed-intersection', cat.status === 'ready' && cat.allowedRoutes.length === 1 && cat.allowedRoutes[0].provider === 'qwen-token-plan-cn', cat.allowedRoutes)
R.check('MODEL.intersect-helper', intersectRoutes(cat.groups, allowed).length === 1, intersectRoutes(cat.groups, allowed))
const deniedRoute = await adapter.resolveSelection({provider: 'localhost', model: 'MiniMax-M3'}).then(() => null, e => e.code)
R.check('MODEL.route-not-allowed-403', deniedRoute === 'ROUTE_NOT_ALLOWED', deniedRoute)
const deniedEffort = await adapter.resolveSelection({provider: 'qwen-token-plan-cn', model: 'deepseek-v4.1-flash', reasoningEffort: 'low'}).then(() => null, e => e.code)
R.check('MODEL.effort-not-allowed', deniedEffort === 'ROUTE_NOT_ALLOWED', deniedEffort)
const mismatchAdapter = createModelDispatchAdapter({enabled: true, allowedRoutes: allowed, catalog, resolveCallConfig: async () => ({provider: 'other', model: 'x'}), startActivation: async () => ({})})
const mismatch = await mismatchAdapter.resolveSelection({provider: 'qwen-token-plan-cn', model: 'deepseek-v4.1-flash'}).then(() => null, e => e.code)
R.check('MODEL.resolve-callconfig-cannot-substitute', mismatch === 'ROUTE_NOT_ALLOWED', mismatch)

// ---- prompt bytes: contract template, independent canonical
const snapshot = {schema: 'cli-model-source-v1', binding: {}, project: {slug: 'qa-raw', goal: '目标 中文\r\n|😀', created_at: '2026-01-01T00:00:00+00:00'}, tasks: {tasks: [{id: 'OLD-1', title: ' 旧任务 ', status: 'completed', acceptance_criteria: [' 甲 ']}]}, goalText: '# 项目目标\n\n目标 中文\r\n|😀\n'}
const prompt = makePrompt({snapshot, taskRef: {taskId: 'OLD-1', workspaceId: 'w'}, rootSessionId: 'root', workspacePath: 'D:\\技术研发部\\agent-team'})
const lines = prompt.promptText.split('\n')
R.check('MODEL.prompt-five-sections', lines.length === 6 && prompt.promptText.endsWith('\n') && !prompt.promptText.includes('{{taskSource}}'), {lines: lines.length, last: lines.at(-2)})
const bodyCanonical = canonicalIndependent({taskRef: {taskId: 'OLD-1', workspaceId: 'w'}, rootSessionId: 'root', workspacePath: 'D:\\技术研发部\\agent-team', project: snapshot.project, task: snapshot.tasks.tasks[0], goalText: snapshot.goalText})
R.check('MODEL.prompt-embeds-independent-canonical', prompt.promptText.includes(bodyCanonical), {len: bodyCanonical.length})
R.check('MODEL.prompt-hash-independent', prompt.promptHash === 'sha256:' + H(prompt.promptText) && prompt.taskVersionToken === 'sha256:' + H(canonicalIndependent(snapshot)), {promptHash: prompt.promptHash})
R.check('MODEL.template-version-frozen', prompt.templateVersion === 'cli-worker-v1' && /^sha256:[0-9a-f]{64}$/.test(prompt.templateHash), prompt.templateVersion)
const activationBefore = activationCalls
const dispatch = await adapter.dispatch({parent: {id: 'parent'}, cwd: 'D:\\技术研发部\\agent-team', prompt: prompt.promptText, selection: {provider: 'qwen-token-plan-cn', model: 'deepseek-v4.1-flash'}, childId: 'child-qa', maxDepth: 1})
R.check('MODEL.dispatch-simulated-single-activation', dispatch.accepted === true && activationCalls === activationBefore + 1 && dispatch.childId === 'child-qa', {activationCalls})

// ---- unknown recovery: no rebuild / no re-dispatch; status triple
const root = join(TMP, 'model-store-' + Date.now())
await mkdir(root, {recursive: true})
const preview = {taskRef: {workspaceKey: randomUUID(), missionId: randomUUID(), missionGeneration: randomUUID(), taskEntityId: randomUUID(), taskGeneration: randomUUID()}, selectionResolved: {provider: 'qwen-token-plan-cn', model: 'deepseek-v4.1-flash'}, workspaceId: 'fixture-root', rootSessionId: 'root', expiresAt: Date.now() + 60000}
let store = createDispatchStore({root})
const fp1 = adSha(canonical({k: 1}))
const prepared = store.prepare(randomUUID(), fp1, preview)
R.check('MODEL.store-prepare', prepared.previewId && prepared.revision === 1, {previewId: prepared.previewId})
const fp2 = adSha(canonical({k: 2}))
const reserved = store.reserve(prepared.previewId, randomUUID(), fp2)
R.check('MODEL.store-reserve-unknown', reserved.created === true && reserved.dispatch.status === 'unknown' && reserved.dispatch.hostRequestModel === null && reserved.dispatch.verificationStatus === 'unavailable', {status: reserved.dispatch.status, hostRequestModel: reserved.dispatch.hostRequestModel, verificationStatus: reserved.dispatch.verificationStatus})
store.close()
store = createDispatchStore({root})
const recoverNew = store.recover(prepared.previewId, randomUUID(), adSha(canonical({k: 3})))
R.check('MODEL.unknown-recovery-same-dispatch', recoverNew.dispatchId === reserved.dispatch.dispatchId && recoverNew.childId === reserved.dispatch.childId, {same: recoverNew.dispatchId === reserved.dispatch.dispatchId})
R.check('MODEL.unknown-recovery-no-rebuild', (() => { const again = store.recover(prepared.previewId, randomUUID(), adSha(canonical({k: 4}))); return again.dispatchId === reserved.dispatch.dispatchId })(), null)
const api = createModelDispatchApi({store, adapter, readAuth: async () => true, resolveContext: async () => ({}), resolveDispatchPrompt: async () => ({}), now: () => Date.now()})
const statusRes = await api.request({action: 'status', dispatchId: reserved.dispatch.dispatchId})
R.check('MODEL.status-triple', statusRes.ok === true && statusRes.data.hostRequestModel === null && statusRes.data.verificationStatus === 'unavailable' && statusRes.data.supplierExecution === 'unknown', statusRes.data)
const confirmDuringUnknown = await api.request({action: 'confirm', previewId: prepared.previewId, previewHash: prepared.previewHash, requestId: randomUUID(), confirmed: true})
R.check('MODEL.confirm-recovers-without-redispatch', confirmDuringUnknown.ok === true && confirmDuringUnknown.data.dispatchId === reserved.dispatch.dispatchId && activationCalls === activationBefore + 1, {dispatch: confirmDuringUnknown.data?.dispatchId, activationCalls})
store.close()

// ---- front-end not wired to legacy control; explicit-only in source
const srcClient = await readFile(join(PLUGIN, 'src', 'client.js'), 'utf8')
const libClient = await readFile(join(PLUGIN, 'lib', 'client.js'), 'utf8')
const modelFnStart = srcClient.indexOf('async function modelApi(body, signal)')
const modelFnEnd = srcClient.indexOf('const MANAGER_CSS', modelFnStart)
const modelFn = modelFnStart >= 0 && modelFnEnd > modelFnStart ? srcClient.slice(modelFnStart, modelFnEnd) : ''
const legacyTokens = ['agent-message', 'agent-interrupt', 'management-dispatch', 'selectModel', 'ensureSession', 'interruptByParent']
const legacyHits = legacyTokens.filter(t => modelFn.includes(t))
R.check('MODEL.frontend-model-path-isolated', modelFn.length > 0 && legacyHits.length === 0 && modelFn.includes('MODEL_API') && (srcClient.match(/modelApi\(/g) || []).length > 3, {fnLen: modelFn.length, legacyHits, calls: (srcClient.match(/modelApi\(/g) || []).length, legacySurfaceStillPresent: legacyTokens.filter(t => srcClient.includes(t))})
R.check('MODEL.frontend-model-dispatch-route', srcClient.includes('/api/agent-team/model-dispatch') && srcClient.includes('function ModelDispatch') && srcClient.includes("mode: 'explicit'") && !srcClient.includes("mode: 'inherit'"), {hasRoute: srcClient.includes('/api/agent-team/model-dispatch'), hasComponent: srcClient.includes('function ModelDispatch'), explicitChoice: srcClient.includes("mode: 'explicit'")})
R.check('MODEL.frontend-no-inherit-fallback-mode', !/mode\s*:\s*['"]inherit['"]/.test(srcClient) && !/fallback\s*:\s*true/.test(srcClient), null)
const expectedLib = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${srcClient.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
R.check('MODEL.bundle-matches-source', libClient === expectedLib, {lib: sha(Buffer.from(libClient)), src: sha(Buffer.from(srcClient))})
R.check('MODEL.source-hashes', sha(Buffer.from(srcClient)) === '4903fb251c33a0d19801029824ec1e6ae7b4be6d23bca9b5d5a083af49bcdfbf' && sha(Buffer.from(libClient)) === 'b3651a08119959dd0ec18ba924ad0c7b39057c00192164b81f278737953c414b', {src: sha(Buffer.from(srcClient)), lib: sha(Buffer.from(libClient))})
R.check('MODEL.runtime-not-accepted', true, {runtimeDispatchAccepted: 'not-run', hostRequestModel: null, supplierExecution: 'unknown', note: 'no real Host/session/model created by QA'})

const s = await R.save('model')
process.exitCode = s.fail ? 1 : 0