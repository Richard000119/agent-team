// Reviewer Q11 candidate tarball identity/content/isolated unpack/direct packaged Python+SQLite/bundle.
import {spawnSync} from 'node:child_process'
import {readFile, mkdir, rm, readdir, stat} from 'node:fs/promises'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {randomUUID, createHash} from 'node:crypto'
import {newFixture, basePlan, rec, sha, shaFile, fileManifest, runPy, parseLastJson, canonicalRef, PLUGIN, PROJECT, ARTIFACTS, TMP, PY, NODE} from './qa-001-review-rv-support.mjs'

const R = rec('rv-q11')
const FINAL = join(PROJECT, 'artifacts', 'release', 'r2-readme-repack', 'dsh-agent-team-0.5.1.tgz')
const OLD = join(PROJECT, 'artifacts', 'release', 'dsh-agent-team-0.5.1.tgz')
const manifest = JSON.parse(await readFile(join(ARTIFACTS, 'integration-manifest.json'), 'utf8'))
const unpackRoot = join(TMP, 'rv-q11-unpacked-' + Date.now())
await mkdir(unpackRoot, {recursive: true})

const size = (await stat(FINAL)).size
const finalSha = (await shaFile(FINAL)).toUpperCase()
R.check('Q11.tarball-150043', size === 150043, size)
R.check('Q11.tarball-sha-7BA63D57', finalSha === '7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4', finalSha)
const oldSize = (await stat(OLD)).size
const oldSha = (await shaFile(OLD)).toUpperCase()
R.check('Q11.superseded-old-distinct', oldSize === 146792 && oldSha === 'F04EA69778841C71B8BDB6312DAA08848E293AE194DF20535424A859814CE683' && oldSha !== finalSha, {oldSize, oldSha})
R.check('Q11.manifest-identity-matches', manifest.tarball.final_candidate.bytes === 150043 && manifest.tarball.final_candidate.sha256.toUpperCase() === finalSha && manifest.packaged_file_count === 23, {bytes: manifest.tarball.final_candidate.bytes, count: manifest.packaged_file_count})

const list = spawnSync('tar', ['-tzf', FINAL], {encoding: 'utf8'})
const members = list.stdout.split(/\r?\n/).filter(Boolean)
R.check('Q11.tar-list-23-under-package', list.status === 0 && members.length === 23 && members.every(m => m.startsWith('package/')), {status: list.status, count: members.length, outside: members.filter(m => !m.startsWith('package/'))})
const banned = [/^package\/test\//, /^package\/node_modules\//, /^package\/projects\//, /^package\/reports\//, /^package\/artifacts\//, /\.mjs$/, /^package\/scripts\//, /__pycache__/, /\.pyc$/, /\.tgz$/]
const hits = members.filter(m => banned.some(re => re.test(m)))
R.check('Q11.no-excluded-content', hits.length === 0, hits)
R.check('Q11.three-python-same-src-dir', ['package/src/bridge.py', 'package/src/p0-read.py', 'package/src/p0-store.py'].every(p => members.includes(p)), members.filter(m => m.endsWith('.py')))

const untar = spawnSync('tar', ['-xzf', FINAL, '-C', unpackRoot], {encoding: 'utf8'})
R.check('Q11.isolated-unpack-exit0', untar.status === 0, {status: untar.status, stderr: untar.stderr})
const pkg = join(unpackRoot, 'package')
const pkgManifest = await fileManifest(pkg)
const pkgFiles = Object.keys(pkgManifest).sort()
R.check('Q11.unpack-23-files', pkgFiles.length === 23, pkgFiles.length)
const byPath = Object.fromEntries(manifest.packaged_files.map(f => [f.path, f]))
const mismatch = []
for (const f of pkgFiles) {
  const m = byPath[f]
  if (!m || m.bytes !== pkgManifest[f].bytes || m.sha256.toUpperCase() !== pkgManifest[f].sha256.toUpperCase()) mismatch.push({f, manifest: m ?? null, actual: pkgManifest[f]})
}
R.check('Q11.unpack-hashes-equal-manifest', mismatch.length === 0 && Object.keys(byPath).length === 23, mismatch)
const sourceMismatch = []
for (const f of pkgFiles) {
  const left = pkgManifest[f].sha256.toUpperCase()
  const right = (await shaFile(join(PLUGIN, f))).toUpperCase()
  if (left !== right) sourceMismatch.push({f, left, right})
}
R.check('Q11.unpack-equals-workspace-source-23', sourceMismatch.length === 0, sourceMismatch)

const jsFiles = pkgFiles.filter(f => f.startsWith('src/') && f.endsWith('.js'))
const checkJs = jsFiles.map(f => ({f, r: spawnSync(NODE, ['--check', join(pkg, f)], {encoding: 'utf8'})}))
R.check('Q11.node-check-all-src-js', checkJs.every(c => c.r.status === 0), checkJs.filter(c => c.r.status !== 0).map(c => ({f: c.f, err: c.r.stderr.slice(0, 200)})))

const pycBefore = (await readdir(join(PLUGIN, 'src', '__pycache__')).catch(() => [])).sort()
const compileRun = await runPy('compile', [join(pkg, 'src', 'p0-read.py'), join(pkg, 'src', 'p0-store.py'), join(pkg, 'src', 'bridge.py')])
R.check('Q11.python-memory-compile-3', compileRun.code === 0 && JSON.parse(compileRun.stdout.trim()).every(x => x.ok), {code: compileRun.code, stderr: compileRun.stderr.slice(0, 300)})
const pycAfter = (await readdir(join(PLUGIN, 'src', '__pycache__')).catch(() => [])).sort()
R.check('Q11.workspace-pyc-untouched', JSON.stringify(pycBefore) === JSON.stringify(pycAfter), {before: pycBefore, after: pycAfter})
async function findPyc(dir) {
  const out = []
  async function walk(d) {
    for (const e of await readdir(d, {withFileTypes: true})) {
      const p = join(d, e.name)
      if (e.isDirectory()) { if (e.name === '__pycache__') out.push(p); else await walk(p) } else if (e.name.endsWith('.pyc')) out.push(p)
    }
  }
  await walk(dir)
  return out
}
R.check('Q11.no-pyc-in-unpacked', (await findPyc(pkg)).length === 0, (await findPyc(pkg)))

const srcClient = await readFile(join(pkg, 'src', 'client.js'), 'utf8')
const libClient = await readFile(join(pkg, 'lib', 'client.js'), 'utf8')
const expected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${srcClient.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
R.check('Q11.bundle-recompute-byte-identical', libClient === expected, {lib: libClient.length, expected: expected.length, factory: (libClient.match(/factory:/g) || []).length})

const pkgJson = JSON.parse(await readFile(join(pkg, 'package.json'), 'utf8'))
R.check('Q11.package-files-and-version', pkgJson.version === '0.5.1' && pkgJson.files.includes('src/*.py') && pkgJson.files.includes('lib/client.js'), {version: pkgJson.version, files: pkgJson.files})
R.check('Q11.index-version-constant', (await readFile(join(pkg, 'src', 'index.js'), 'utf8')).includes("const version='0.5.1'"), null)

const adapter = await import(pathToFileURL(join(pkg, 'src', 'model-dispatch-adapter.js')).href)
const snapshot = {schema: 'cli-model-source-v1', binding: {}, project: {slug: 'qa-raw', created_at: '2026-01-01T00:00:00+00:00', goal: '目标'}, tasks: {tasks: [{id: 'OLD-1', title: ' 旧任务 ', status: 'completed'}]}, goalText: '# 项目目标\n\n目标\n'}
const prompt = adapter.makePrompt({snapshot, taskRef: {taskId: 'OLD-1'}, rootSessionId: 'root', workspacePath: 'D:\\技术研发部\\agent-team'})
R.check('Q11.packaged-adapter-prompt-5lines-lf', prompt.promptText.split('\n').length === 6 && prompt.promptText.endsWith('\n') && prompt.promptText.includes('"taskId":"OLD-1"') && !prompt.promptText.includes('{{taskSource}}'), {hash: prompt.promptHash, lines: prompt.promptText.split('\n').length})
R.check('Q11.packaged-adapter-canonical', adapter.canonical({b: 1, a: '😀|\r\n'}) === canonicalRef({b: 1, a: '😀|\r\n'}), null)

const packaged = await import(pathToFileURL(join(pkg, 'src', 'p0-store.js')).href)
const f = await newFixture({tag: 'rv-q11pkg', authority: async () => ({canConfirmLocalPlans: true, actor: {kind: 'human', id: 'rv', evidenceRef: 'rv'}}), storeFactory: null})
// rebuild the same fixture but with the PACKAGED store module
const f2 = await (async () => {
  const {mkdtemp, mkdir, writeFile, copyFile} = await import('node:fs/promises')
  const root = await mkdtemp(join(TMP, 'rv-q11pkg2-'))
  await mkdir(join(root, 'projects', 'qa-raw'), {recursive: true})
  await mkdir(join(root, 'teams'), {recursive: true})
  await mkdir(join(root, '.agent-team-manager'), {recursive: true})
  await copyFile(join(f.root, 'agent_team.py'), join(root, 'agent_team.py'))
  await copyFile(join(f.root, 'teams', 'teams.yaml'), join(root, 'teams', 'teams.yaml'))
  for (const n of ['project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json', 'material.txt']) await copyFile(join(f.root, 'projects', 'qa-raw', n), join(root, 'projects', 'qa-raw', n))
  await copyFile(join(f.root, '.agent-team-manager', 'management.json'), join(root, '.agent-team-manager', 'management.json'))
  const store = packaged.p0Store({root, python: PY, confirmAuthority: null})
  const bootstrap = {contractVersion: 1, workspaceId: 'reviewer-ws', workspaceKey: null, missionIdentity: null}
  const read = await store.request('p0-read', bootstrap)
  if (!read.ok) throw new Error('packaged read failed ' + JSON.stringify(read))
  const bound = await store.request('p0-bind', {...bootstrap, mode: 'register', requestId: randomUUID(), expectedRevision: 0, candidateHash: read.data.bindingCandidateHash, attestation: {label: 'rv', statement: 'reviewer'}, previousWorkspaceKey: null, targetSlug: null})
  if (!bound.ok) throw new Error('packaged bind failed ' + JSON.stringify({e: bound.error, errs: read.data.errors}))
  const mission = bound.data.identities.find(i => i.entityKind === 'mission' && i.legacyLocator === 'projects/qa-raw')
  const scope = {contractVersion: 1, workspaceId: 'reviewer-ws', workspaceKey: bound.data.binding.workspaceKey, missionIdentity: {missionId: mission.entityId, generation: mission.generation}}
  return {root, store, scope, bootstrap, read}
})()
R.check('Q11.packaged-store-read', f2.read.ok === true && f2.read.data.missions.some(m => m.slug === 'qa-raw'), f2.read.error)
const draftId = randomUUID()
const ps = await f2.store.request('p0-draft-save', {...f2.scope, action: 'p0-draft-save', draftId, requestId: randomUUID(), expectedRevision: 0, payload: basePlan()})
R.check('Q11.packaged-store-sqlite-write', ps.ok === true && ps.data.revision === 1, ps.error)
const pg = await f2.store.request('p0-draft-get', {...f2.scope, action: 'p0-draft-get', draftId})
R.check('Q11.packaged-store-sqlite-roundtrip', pg.ok === true && pg.data.payload.mission.goal === '复核目标 中文\r\n|原值', pg.error)
R.check('Q11.packaged-sqlite-file-created', (await stat(join(f2.root, '.agent-team-workbench-p0', 'p0.sqlite3'))).size > 0, null)

// packaged read-only smoke without any DB: no store directory may be created
const f3root = join(TMP, 'rv-q11ro-' + Date.now())
await mkdir(join(f3root, 'projects', 'qa-raw'), {recursive: true})
await mkdir(join(f3root, 'teams'), {recursive: true})
await mkdir(join(f3root, '.agent-team-manager'), {recursive: true})
await (await import('node:fs/promises')).copyFile(join(f.root, 'agent_team.py'), join(f3root, 'agent_team.py'))
await (await import('node:fs/promises')).copyFile(join(f.root, 'teams', 'teams.yaml'), join(f3root, 'teams', 'teams.yaml'))
for (const n of ['project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json', 'material.txt']) await (await import('node:fs/promises')).copyFile(join(f.root, 'projects', 'qa-raw', n), join(f3root, 'projects', 'qa-raw', n))
await (await import('node:fs/promises')).copyFile(join(f.root, '.agent-team-manager', 'management.json'), join(f3root, '.agent-team-manager', 'management.json'))
const roStore = packaged.p0Store({root: f3root, python: PY, confirmAuthority: null})
const roRead = await roStore.request('p0-read', {contractVersion: 1, workspaceId: 'reviewer-ws', workspaceKey: null, missionIdentity: null})
let dbDirExists = true
try { await stat(join(f3root, '.agent-team-workbench-p0')) } catch { dbDirExists = false }
R.check('Q11.packaged-readonly-no-db-created', roRead.ok === true && roRead.data.binding === null && dbDirExists === false, {binding: roRead.data?.binding ?? null, created: dbDirExists})

const s = await R.save()
process.exitCode = s.fail ? 1 : 0