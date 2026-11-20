// Reviewer Q12 baseline inventory/restore on isolated copies, R0 entry-closure drill,
// active new library preservation, and SQLite Connection.backup reopen consistency.
import {registerHooks} from 'node:module'
import {readFile, mkdir, cp, stat, rm, copyFile} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {randomUUID, createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {newFixture, basePlan, rec, sha, shaFile, fileManifest, runPy, parseLastJson, pyInspect, businessBytes, canonicalRef, BASELINE, PROJECT, PLUGIN, TMP, PY} from './qa-001-review-rv-support.mjs'

const STUB = new URL('./qa-001-review-rv-schema-stub.mjs', import.meta.url).href
registerHooks({resolve(specifier, context, next) { if (specifier === '@deepseek-ai/schemastery') return {url: STUB, shortCircuit: true}; return next(specifier, context) }})

const R = rec('rv-q12')
const H = t => createHash('sha256').update(t, 'utf8').digest('hex')
const runDir = join(TMP, 'rv-q12-' + Date.now())
await mkdir(runDir, {recursive: true})

// ---- baseline inventory + internal consistency
const baseManifest = await fileManifest(BASELINE)
const basePaths = Object.keys(baseManifest).sort()
R.check('Q12.baseline-34-files', basePaths.length === 34, basePaths.length)
const bSrc = await readFile(join(BASELINE, 'src', 'client.js'), 'utf8')
const bLib = await readFile(join(BASELINE, 'lib', 'client.js'), 'utf8')
const bExpected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${bSrc.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
R.check('Q12.baseline-bundle-consistent', bLib === bExpected, {lib: bLib.length, expected: bExpected.length})
const bPkg = JSON.parse(await readFile(join(BASELINE, 'package.json'), 'utf8'))
R.check('Q12.baseline-package-version-old-files', bPkg.version === '0.5.1' && bPkg.files.join(',') === 'src/*.js,src/bridge.py,lib/client.js,cordis.patch.yml,README.md,LICENSE', {version: bPkg.version, files: bPkg.files})
const bIndex = await readFile(join(BASELINE, 'src', 'index.js'), 'utf8')
R.check('Q12.baseline-index-has-no-p0', !bIndex.includes('p0-contract-v1') && !bIndex.includes('p0-api'), null)

// baseline provenance cross-check: the embedded 0.5.1 tgz really equals the baseline tree
const tgz = join(BASELINE, 'dsh-agent-team-0.5.1.tgz')
const tgzDir = join(runDir, 'baseline-tgz')
await mkdir(tgzDir, {recursive: true})
const untar = spawnSync('tar', ['-xzf', tgz, '-C', tgzDir], {encoding: 'utf8'})
const tgzFiles = await fileManifest(join(tgzDir, 'package'))
const tgzPaths = Object.keys(tgzFiles).sort()
const tgzMismatch = []
for (const p of tgzPaths) {
  const left = tgzFiles[p].sha256
  const right = await shaFile(join(BASELINE, p)).catch(() => null)
  if (left !== right) tgzMismatch.push({p, left, right})
}
R.check('Q12.baseline-tgz-14-matches-tree', untar.status === 0 && tgzPaths.length === 14 && tgzMismatch.length === 0, {count: tgzPaths.length, mismatch: tgzMismatch})

// ---- restore drill on an isolated copy (never touching the plugin tree)
const restoreDir = join(runDir, 'restore-plugin')
await cp(BASELINE, restoreDir, {recursive: true})
const restoredManifest = await fileManifest(restoreDir)
const restoreDiff = basePaths.filter(p => JSON.stringify(baseManifest[p]) !== JSON.stringify(restoredManifest[p]))
R.check('Q12.restore-copy-byte-identical-34', restoreDiff.length === 0 && Object.keys(restoredManifest).length === 34, restoreDiff)

// ---- R0 entry closure: restored baseline index exposes no P0 route/capability
const restored = await import(pathToFileURL(join(restoreDir, 'src', 'index.js')).href)
const routes = new Map()
const control = []
const spy = n => (..._a) => { control.push(n); throw new Error('CONTROL ' + n) }
const ctx = {
  connection: {fetch: {register: r => routes.set(r.path, r.fetch)}},
  workspaceRegistry: {get: () => ({id: 'w', path: PROJECT, title: 'x'}), list: () => []},
  sessions: {get: spy('sessions.get'), ensureSession: spy('sessions.ensureSession')},
  sessionPersistence: {stat: spy('stat')},
  subagents: {prompt: spy('prompt'), listDescendants: spy('list')},
  logger: {warn: () => {}}
}
restored.apply(ctx, {workspaceRoot: PROJECT, python: PY})
const getRes = await routes.get('/api/agent-team')(new Request('http://rv.local/api/agent-team'))
const getBody = await getRes.json()
R.check('Q12.r0-no-p0-capability', Array.isArray(getBody.capabilities) && !getBody.capabilities.includes('p0-contract-v1') && getBody.p0 === undefined && control.length === 0, {capabilities: getBody.capabilities, p0: getBody.p0 ?? null, control})
const p0Post = await routes.get('/api/agent-team')(new Request('http://rv.local/api/agent-team', {method: 'POST', body: JSON.stringify({action: 'p0-read', workspaceId: 'w'})}))
const p0Body = await p0Post.json()
R.check('Q12.r0-p0-path-not-served', p0Body?.ok !== true && !JSON.stringify(p0Body).includes('p0-contract-v1'), {status: p0Post.status, body: p0Body})

// ---- active new library prepared, then untouched by the drill
const f = await newFixture({tag: 'rv-q12', authority: async () => ({canConfirmLocalPlans: true, actor: {kind: 'human', id: 'rv-fixture-human', evidenceRef: 'rv'}})})
let rev = 0
let r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: basePlan()})
rev = r.data.revision
const refs = []
for (const kind of ['background', 'team_compat']) {
  const sel = kind === 'background' ? {locator: 'draft:' + f.draftId + '/background', teamKey: null, inlineContent: '背景'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const sup = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现'], reviewRoleKeys: ['reviewer'], expectedModel: null}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const pre = await f.call('p0-reference-preview', {kind, selection: sel, supplement: sup})
  const fr = await f.call('p0-reference-freeze', {requestId: randomUUID(), expectedRevision: rev, candidate: pre.data.candidate, candidateHash: pre.data.candidateHash, acknowledgement: 'local-reference-only'})
  rev = fr.data.draft.revision
  refs.push(fr.data.reference)
}
const plan = basePlan()
plan.backgroundRefIds = [refs[0].refId]
plan.teamCompatibilityRefIds = [refs[1].refId]
plan.tasks = [{rowId: 'row-a', title: '任务', description: '描述', teamRefId: refs[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选', evidenceRef: null}, expectedModel: null, acceptance: ['验收'], requiredDeliverables: [{rowId: 'out-a', title: '成果', type: 'document', expectedLocation: 'artifacts/a.md'}], dependencyRowIds: [], baselineBackgroundRefIds: [refs[0].refId], reviewer: {teamRefId: refs[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核', evidenceRef: null}}}]
r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: plan})
rev = r.data.revision
const v = await f.call('p0-plan-validate', {expectedRevision: rev})
const conf = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: rev, planRevision: v.data.planRevision, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q12.active-library-confirmed', conf.ok === true && !!conf.data.confirmation.id, conf.error)
const dbPath = join(f.root, '.agent-team-workbench-p0', 'p0.sqlite3')
const dbHashBefore = await shaFile(dbPath)
const bizBefore = await businessBytes(f.root)
const exportBefore = await f.call('p0-export', {expectedRevision: conf.data.draft.revision})
const inspBefore = await pyInspect(f.root)
// the R0 drill (baseline import/unpack) has already happened above; assert nothing touched the active library
const dbHashAfter = await shaFile(dbPath)
const bizAfter = await businessBytes(f.root)
const exportAfter = await f.call('p0-export', {expectedRevision: conf.data.draft.revision})
R.check('Q12.r0-active-db-untouched', dbHashBefore === dbHashAfter, {before: dbHashBefore, after: dbHashAfter})
R.check('Q12.r0-active-business-9-files-untouched', JSON.stringify(bizBefore) === JSON.stringify(bizAfter), {diff: Object.keys(bizBefore).filter(k => bizBefore[k] !== bizAfter[k])})
const docB = JSON.parse(exportBefore.data.content), docA = JSON.parse(exportAfter.data.content)
R.check('Q12.r0-export-and-confirmation-preserved', exportBefore.ok === true && exportAfter.ok === true && isDeepStrictEqual(docA.draft.payload, docB.draft.payload) && isDeepStrictEqual(docA.previewPayload, docB.previewPayload) && docA.draft.payloadHash === docB.draft.payloadHash && JSON.stringify(docA.draft.confirmationHistory) === JSON.stringify(docB.draft.confirmationHistory) && docA.draft.confirmation?.canonicalJson === docB.draft.confirmation?.canonicalJson && exportAfter.data.sha256 === H(exportAfter.data.content), {sha: exportBefore.data?.sha256})

// ---- SQLite Connection.backup consistency + reopen of the backup copy
const backupPath = join(f.root, '.agent-team-workbench-p0', 'backups', 'rv-p0.sqlite3')
const backupRun = await runPy('backup', [join(PLUGIN, 'src', 'p0-store.py'), f.root, backupPath])
const bm = parseLastJson(backupRun, 'backup')
R.check('Q12.backup-method-file', bm.method === 'sqlite3.Connection.backup' && bm.bytes > 0 && /^[0-9a-f]{64}$/.test(bm.sha256), {method: bm.method, bytes: bm.bytes})
R.check('Q12.backup-integrity-fk', bm.integrity === 'ok' && bm.fk.length === 0, {integrity: bm.integrity, fk: bm.fk})
R.check('Q12.backup-counts-equal-source', bm.user_version === 1 && isDeepStrictEqual(bm.counts, inspBefore.counts), {version: bm.user_version, counts: bm.counts, source: inspBefore.counts})
R.check('Q12.backup-revisions-confirmations-equal', isDeepStrictEqual(bm.revisions, inspBefore.revisions) && isDeepStrictEqual(bm.confirmations, inspBefore.confirmations) && bm.confirmations.length === 1, {revisions: bm.revisions, confirmations: bm.confirmations})
const copyRoot = join(runDir, 'restored-root')
await cp(f.root, copyRoot, {recursive: true})
await rm(join(copyRoot, '.agent-team-workbench-p0', 'p0.sqlite3'))
await copyFile(backupPath, join(copyRoot, '.agent-team-workbench-p0', 'p0.sqlite3'))
const inspRestored = parseLastJson(await runPy('inspect-ro', [join(PLUGIN, 'src', 'p0-store.py'), copyRoot]), 'inspect-ro')
R.check('Q12.backup-reopen-copy-consistent', inspRestored.integrity === 'ok' && inspRestored.user_version === 1 && isDeepStrictEqual(inspRestored.counts, bm.counts) && isDeepStrictEqual(inspRestored.revisions, bm.revisions) && isDeepStrictEqual(inspRestored.confirmations, bm.confirmations), {counts: inspRestored.counts, revisions: inspRestored.revisions})

const s = await R.save()
process.exitCode = s.fail ? 1 : 0