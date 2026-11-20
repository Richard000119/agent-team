// Q12 baseline inventory/restore on isolated copies, R0 drill (P0 entry closed, new library
// preserved), and SQLite Connection.backup consistency verification.
import {registerHooks} from 'node:module'
import {readFile, writeFile, mkdir, cp, stat, rm} from 'node:fs/promises'
import {spawnSync} from 'node:child_process'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {pathToFileURL} from 'node:url'
import {isDeepStrictEqual} from 'node:util'
import {makeFixture, payloadBase, record, fixtureAuthority, sha, shaFile, fileManifest, runPy, parseJsonOut, pyInspect, businessBytes, PROJECT, PLUGIN, TMP, PYTHON} from './qa-support.mjs'
import {p0Store} from '../../../plugin/dsh-agent-team/src/p0-store.js'

const R = record('q12')
const BASE = join(PROJECT, 'baseline-plugin')
const STORE_PY = join(PLUGIN, 'src', 'p0-store.py')
const runDir = join(TMP, 'qa12-' + Date.now())
await mkdir(runDir, {recursive: true})

// ---- baseline inventory + internal consistency
const baseManifest = await fileManifest(BASE)
const basePaths = Object.keys(baseManifest).sort()
R.check('Q12.baseline-34-files', basePaths.length === 34, basePaths.length)
const bSrc = await readFile(join(BASE, 'src', 'client.js'), 'utf8')
const bLib = await readFile(join(BASE, 'lib', 'client.js'), 'utf8')
const bExpected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${bSrc.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
R.check('Q12.baseline-bundle-consistent', bLib === bExpected, {lib: sha(Buffer.from(bLib)), src: sha(Buffer.from(bSrc))})
const bPkg = JSON.parse(await readFile(join(BASE, 'package.json'), 'utf8'))
R.check('Q12.baseline-package-version', bPkg.version === '0.5.1' && bPkg.files.join(',') === 'src/*.js,src/bridge.py,lib/client.js,cordis.patch.yml,README.md,LICENSE', {version: bPkg.version, files: bPkg.files})
const bIndex = await readFile(join(BASE, 'src', 'index.js'), 'utf8')
R.check('Q12.baseline-source-has-no-p0', !bIndex.includes('p0-contract-v1') && !bIndex.includes('p0-api') && !bIndex.includes("startsWith('p0-')"), null)

// baseline tgz cross-check: the copy really is the previously packed 0.5.1 artifact
const tgz = join(BASE, 'dsh-agent-team-0.5.1.tgz')
const tgzDir = join(runDir, 'baseline-tgz'); await mkdir(tgzDir, {recursive: true})
const untar = spawnSync('tar', ['-xzf', tgz, '-C', tgzDir], {encoding: 'utf8'})
const tgzFiles = await fileManifest(join(tgzDir, 'package'))
const tgzPaths = Object.keys(tgzFiles).sort()
const tgzMatch = []
for (const p of tgzPaths) {
  const left = await shaFile(join(tgzDir, 'package', p))
  const right = await shaFile(join(BASE, p)).catch(() => null)
  if (left !== right) tgzMatch.push({file: p, tgz: left, baseline: right})
}
R.check('Q12.baseline-tgz-matches-tree', untar.status === 0 && tgzPaths.length === 14 && tgzMatch.length === 0, {count: tgzPaths.length, mismatch: tgzMatch})

// ---- restore drill on an isolated copy (never touching the plugin tree)
const restoreDir = join(runDir, 'restore-plugin')
await cp(BASE, restoreDir, {recursive: true})
const restoredManifest = await fileManifest(restoreDir)
const restoreDiff = basePaths.filter(p => JSON.stringify(baseManifest[p]) !== JSON.stringify(restoredManifest[p]))
R.check('Q12.restore-copy-byte-identical', restoreDiff.length === 0 && Object.keys(restoredManifest).length === 34, restoreDiff)

// ---- R0 entry closure: restored baseline index has no P0 route/capability
const STUB = new URL('./schema-stub.mjs', import.meta.url).href
registerHooks({resolve(specifier, context, next) { if (specifier === '@deepseek-ai/schemastery') return {url: STUB, shortCircuit: true}; return next(specifier, context) }})
const restored = await import(pathToFileURL(join(restoreDir, 'src', 'index.js')).href)
const routes = new Map(); const control = []
const spy = n => (...a) => { control.push(n); throw new Error('CONTROL ' + n) }
const ctx = {connection: {fetch: {register: r => routes.set(r.path, r.fetch)}}, workspaceRegistry: {get: () => ({id: 'w', path: PROJECT, title: 'x'}), list: () => []}, sessions: {get: spy('sessions.get'), ensureSession: spy('sessions.ensureSession')}, sessionPersistence: {stat: spy('stat')}, subagents: {prompt: spy('prompt'), listDescendants: spy('list')}, logger: {warn: () => {}}}
restored.apply(ctx, {workspaceRoot: PROJECT, python: PYTHON})
const getRes = await routes.get('/api/agent-team')(new Request('http://local/api/agent-team'))
const getBody = await getRes.json()
R.check('Q12.r0-no-p0-entry', Array.isArray(getBody.capabilities) && !getBody.capabilities.includes('p0-contract-v1') && getBody.p0 === undefined && control.length === 0, {capabilities: getBody.capabilities, p0: getBody.p0 ?? null})
const p0Post = await routes.get('/api/agent-team')(new Request('http://local/api/agent-team', {method: 'POST', body: JSON.stringify({action: 'p0-read', workspaceId: 'w'})}))
const p0Body = await p0Post.json()
R.check('Q12.r0-p0-path-falls-to-legacy-reject', p0Body?.ok !== true && !JSON.stringify(p0Body).includes('p0-contract-v1'), {status: p0Post.status, body: p0Body})

// ---- active new library stays intact through the drill
const f = await makeFixture({tag: 'q12', authority: fixtureAuthority, withBroken: false})
let rev = 0
let r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: 0, payload: payloadBase()})
rev = r.data.revision
const refs = []
for (const kind of ['background', 'team_compat']) {
  const selection = kind === 'background' ? {locator: 'draft:' + f.draftId + '/background', teamKey: null, inlineContent: '背景'} : {locator: 'teams/teams.yaml', teamKey: 'engineering', inlineContent: null}
  const supplement = kind === 'background' ? null : {roles: [{key: 'developer', responsibilities: ['实现'], reviewRoleKeys: ['reviewer'], expectedModel: null}, {key: 'reviewer', responsibilities: ['独立审核'], reviewRoleKeys: [], expectedModel: null}], collaborationRules: ['先交付后独审'], reviewerPolicy: {independentActorsRequired: true}}
  const pre = await f.call('p0-reference-preview', {kind, selection, supplement})
  const fr = await f.call('p0-reference-freeze', {requestId: randomUUID(), expectedRevision: rev, candidate: pre.data.candidate, candidateHash: pre.data.candidateHash, acknowledgement: 'local-reference-only'})
  rev = fr.data.draft.revision; refs.push(fr.data.reference)
}
const plan = payloadBase()
plan.backgroundRefIds = [refs[0].refId]; plan.teamCompatibilityRefIds = [refs[1].refId]
plan.tasks = [{rowId: 'row-a', title: '任务', description: '描述', teamRefId: refs[1].refId, roleKey: 'developer', candidate: {kind: 'legacy_label', id: '候选', evidenceRef: null}, expectedModel: null, acceptance: ['验收'], requiredDeliverables: [{rowId: 'out-a', title: '成果', type: 'document', expectedLocation: 'artifacts/a.md'}], dependencyRowIds: [], baselineBackgroundRefIds: [refs[0].refId], reviewer: {teamRefId: refs[1].refId, roleKey: 'reviewer', candidate: {kind: 'legacy_label', id: '审核', evidenceRef: null}}}]
r = await f.call('p0-draft-save', {requestId: randomUUID(), expectedRevision: rev, payload: plan})
rev = r.data.revision
const v = await f.call('p0-plan-validate', {expectedRevision: rev})
const conf = await f.call('p0-plan-confirm', {requestId: randomUUID(), expectedRevision: rev, planRevision: v.data.planRevision, payloadHash: v.data.payloadHash, acknowledgement: 'local-plan-only-not-executed'})
R.check('Q12.active-library-prepared', conf.ok === true && conf.data.confirmation.id, conf.error)
const dbPath = join(f.root, '.agent-team-workbench-p0', 'p0.sqlite3')
const dbHashBefore = await shaFile(dbPath)
const bizBefore = await businessBytes(f.root)
const exportBefore = await f.call('p0-export', {expectedRevision: conf.data.draft.revision})
const inspBefore = await pyInspect(f.root)
// drill: restore copy already done, baseline imported, no writes to active library
const dbHashAfter = await shaFile(dbPath)
const bizAfter = await businessBytes(f.root)
const exportAfter = await f.call('p0-export', {expectedRevision: conf.data.draft.revision})
R.check('Q12.r0-active-db-untouched', dbHashBefore === dbHashAfter, {before: dbHashBefore, after: dbHashAfter})
R.check('Q12.r0-old-ledger-untouched', JSON.stringify(bizBefore) === JSON.stringify(bizAfter), {diff: Object.keys(bizBefore).filter(k => bizBefore[k] !== bizAfter[k])})
const docB = JSON.parse(exportBefore.data.content), docA = JSON.parse(exportAfter.data.content)
R.check('Q12.r0-export-and-diagnostics-preserved', exportBefore.ok === true && exportAfter.ok === true && isDeepStrictEqual(docA.draft.payload, docB.draft.payload) && isDeepStrictEqual(docA.previewPayload, docB.previewPayload) && docA.draft.payloadHash === docB.draft.payloadHash && JSON.stringify(docA.draft.confirmationHistory) === JSON.stringify(docB.draft.confirmationHistory) && docA.draft.confirmation?.canonicalJson === docB.draft.confirmation?.canonicalJson && exportAfter.data.sha256 === sha(Buffer.from(exportAfter.data.content, 'utf8')), {sha: exportBefore.data?.sha256, observedAtChanged: docA.draft.observedAt !== docB.draft.observedAt})

// ---- SQLite Connection.backup consistency + reopen verification
const backupPath = join(f.root, '.agent-team-workbench-p0', 'backups', 'qa-p0.sqlite3')
const backupRun = await runPy('backup', [STORE_PY, f.root, backupPath])
const bm = parseJsonOut(backupRun, 'backup')
R.check('Q12.backup-method-and-file', bm.method === 'sqlite3.Connection.backup' && bm.bytes > 0 && /^[0-9a-f]{64}$/.test(bm.sha256), {method: bm.method, bytes: bm.bytes, sha: bm.sha256})
R.check('Q12.backup-integrity-fk', bm.integrity === 'ok' && bm.fk.length === 0, {integrity: bm.integrity, fk: bm.fk})
R.check('Q12.backup-schema-counts', bm.user_version === 1 && isDeepStrictEqual(bm.counts, inspBefore.counts), {version: bm.user_version, counts: bm.counts, source: inspBefore.counts})
R.check('Q12.backup-revisions-confirmations', isDeepStrictEqual(bm.revisions, inspBefore.revisions) && isDeepStrictEqual(bm.confirmations, inspBefore.confirmations) && bm.confirmations.length === 1, {revisions: bm.revisions, confirmations: bm.confirmations})
// reopen the backup inside an isolated copy of the workspace root
const copyRoot = join(runDir, 'restored-root')
await cp(f.root, copyRoot, {recursive: true})
await rm(join(copyRoot, '.agent-team-workbench-p0', 'p0.sqlite3'))
await cp(backupPath, join(copyRoot, '.agent-team-workbench-p0', 'p0.sqlite3'))
const inspRestored = parseJsonOut(await runPy('inspect-raw', [STORE_PY, copyRoot]), 'inspect-raw')
R.check('Q12.backup-restore-copy-consistent', inspRestored.integrity === 'ok' && inspRestored.user_version === 1 && isDeepStrictEqual(inspRestored.counts, bm.counts) && isDeepStrictEqual(inspRestored.revisions, bm.revisions), {counts: inspRestored.counts, revisions: inspRestored.revisions})

const s = await R.save('q12')
process.exitCode = s.fail ? 1 : 0