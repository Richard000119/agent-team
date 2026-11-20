// Q11 candidate tarball: identity, 23-file content, isolation unpack, direct package
// read-only + draft SQLite smoke (packaged Python), syntax/compile, bundle recompute.
import {spawnSync, spawn} from 'node:child_process'
import {readFile, writeFile, mkdir, rm, readdir, stat, copyFile} from 'node:fs/promises'
import {readFileSync} from 'node:fs'
import {join, relative, sep} from 'node:path'
import {pathToFileURL} from 'node:url'
import {createHash} from 'node:crypto'
import {makeFixture, payloadBase, record, fixtureAuthority, sha, shaFile, fileManifest, runPy, parseJsonOut, PLUGIN, PROJECT, ARTIFACTS, TMP, PYTHON, NODE} from './qa-support.mjs'
import {canonicalIndependent} from './qa-support.mjs'

const R = record('q11')
const FINAL = join(PROJECT, 'artifacts', 'release', 'r2-readme-repack', 'dsh-agent-team-0.5.1.tgz')
const OLD = join(PROJECT, 'artifacts', 'release', 'dsh-agent-team-0.5.1.tgz')
const manifest = JSON.parse(await readFile(join(ARTIFACTS, 'integration-manifest.json'), 'utf8'))
const unpackRoot = join(TMP, 'qa11-unpacked-' + Date.now())
await mkdir(unpackRoot, {recursive: true})

// identity
R.check('Q11.tarball-size', (await stat(FINAL)).size === 150043, (await stat(FINAL)).size)
const finalSha = await shaFile(FINAL)
R.check('Q11.tarball-sha256', finalSha.toUpperCase() === '7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4', finalSha)
const oldSha = await shaFile(OLD)
R.check('Q11.old-tarball-distinct-and-superseded', (await stat(OLD)).size === 146792 && oldSha.toUpperCase() === 'F04EA69778841C71B8BDB6312DAA08848E293AE194DF20535424A859814CE683' && oldSha !== finalSha, {old: oldSha, size: (await stat(OLD)).size})
R.check('Q11.manifest-final-identity-matches', manifest.tarball.final_candidate.sha256.toUpperCase() === finalSha.toUpperCase() && manifest.tarball.final_candidate.bytes === 150043 && manifest.tarball.final_candidate.absolute_path === FINAL, manifest.tarball.final_candidate.filename)

// member list via tar -tzf
const listRun = spawnSync('tar', ['-tzf', FINAL], {encoding: 'utf8'})
const members = listRun.stdout.split(/\r?\n/).filter(Boolean)
R.check('Q11.tar-list-23', listRun.status === 0 && members.length === 23, {status: listRun.status, count: members.length})
R.check('Q11.all-under-package', members.every(m => m.startsWith('package/')), members.filter(m => !m.startsWith('package/')))
const banned = [/^package\/test\//, /^package\/node_modules\//, /^package\/projects\//, /^package\/reports\//, /^package\/artifacts\//, /\.mjs$/, /^package\/scripts\//, /__pycache__/, /\.pyc$/, /\.tgz$/]
const hits = members.filter(m => banned.some(re => re.test(m)))
R.check('Q11.no-excluded-content', hits.length === 0, hits)
R.check('Q11.three-python-same-dir', ['package/src/bridge.py', 'package/src/p0-read.py', 'package/src/p0-store.py'].every(p => members.includes(p)), members.filter(m => m.endsWith('.py')))

// isolated unpack
const untar = spawnSync('tar', ['-xzf', FINAL, '-C', unpackRoot], {encoding: 'utf8'})
R.check('Q11.isolated-unpack', untar.status === 0, {status: untar.status, stderr: untar.stderr})
const pkg = join(unpackRoot, 'package')
const pkgManifest = await fileManifest(pkg)
const pkgFiles = Object.keys(pkgManifest).sort()
R.check('Q11.unpack-23-files', pkgFiles.length === 23, pkgFiles.length)
const manifest24 = Object.fromEntries(manifest.packaged_files.map(f => [f.path, f]))
let mismatch = []
for (const f of pkgFiles) {
  const m = manifest24[f]
  if (!m || m.bytes !== pkgManifest[f].bytes || m.sha256.toUpperCase() !== pkgManifest[f].sha256.toUpperCase()) mismatch.push({file: f, manifest: m ?? null, actual: pkgManifest[f]})
}
R.check('Q11.unpack-hashes-match-manifest', mismatch.length === 0 && Object.keys(manifest24).length === 23, mismatch)
const srcEqual = await Promise.all(pkgFiles.map(async f => (await shaFile(join(PLUGIN, f))) === pkgManifest[f].sha256)); R.check('Q11.unpack-hashes-match-source-tree', srcEqual.every(Boolean), {mismatch: pkgFiles.filter((f, i) => !srcEqual[i])})

// static dependency scan of packaged sources
const jsFiles = pkgFiles.filter(f => f.startsWith('src/') && f.endsWith('.js'))
let importProblems = []
const external = new Set()
for (const f of [...new Set(jsFiles)]) {
  const src = await readFile(join(pkg, f), 'utf8')
  for (const m of src.matchAll(/from\s+'([^']+)'|import\s+'([^']+)'/g)) {
    const spec = m[1] || m[2]
    if (spec.startsWith('node:')) continue
    if (spec.startsWith('.')) {
      const resolved = join(pkg, 'src', spec)
      try { await stat(resolved.endsWith('.js') || resolved.endsWith('.py') ? resolved : resolved + '.js') } catch { importProblems.push({file: f, spec}) }
    } else external.add(spec)
  }
  for (const m of src.matchAll(/new URL\('\.\/([^']+)',\s*import\.meta\.url\)/g)) {
    try { await stat(join(pkg, 'src', m[1])) } catch { importProblems.push({file: f, spec: './' + m[1]}) }
  }
}
R.check('Q11.static-imports-resolve-in-package', importProblems.length === 0, {problems: importProblems, external: [...external]})
R.check('Q11.external-imports-expected', [...external].every(x => ['@deepseek-ai/schemastery', 'react'].includes(x)), [...external])

// node --check on every packaged JS
const checkJs = []
for (const f of [...jsFiles].sort()) {
  const s = spawnSync(NODE, ['--check', join(pkg, f)], {encoding: 'utf8'})
  checkJs.push({file: f, status: s.status, stderr: s.stderr.slice(0, 200)})
}
R.check('Q11.node-check-all-src', checkJs.every(c => c.status === 0), checkJs.filter(c => c.status !== 0))

// Python in-memory compile, no .pyc anywhere
const pycBefore = (await readdir(join(PLUGIN, 'src', '__pycache__')).catch(() => [])).sort()
const compileRun = await runPy('compile', [join(pkg, 'src', 'p0-read.py'), join(pkg, 'src', 'p0-store.py'), join(pkg, 'src', 'bridge.py')])
R.check('Q11.python-in-memory-compile', compileRun.code === 0 && JSON.parse(compileRun.stdout.trim()).every(x => x.ok), {code: compileRun.code, stderr: compileRun.stderr.slice(0, 300)})
const pycAfter = (await readdir(join(PLUGIN, 'src', '__pycache__')).catch(() => [])).sort()
const strayPyc = []
async function findPyc(dir) {
  for (const e of await readdir(dir, {withFileTypes: true})) {
    if (e.isDirectory()) { if (e.name !== '__pycache__') await findPyc(join(dir, e.name)); else strayPyc.push(join(dir, e.name)) }
    else if (e.name.endsWith('.pyc')) strayPyc.push(join(dir, e.name))
  }
}
await findPyc(pkg)
R.check('Q11.no-pyc-in-unpacked', strayPyc.length === 0, strayPyc)
R.check('Q11.workspace-pyc-untouched', JSON.stringify(pycBefore) === JSON.stringify(pycAfter), {before: pycBefore, after: pycAfter})

// bundle recompute exactly like scripts/build.mjs (no build executed)
const srcClient = await readFile(join(pkg, 'src', 'client.js'), 'utf8')
const libClient = await readFile(join(pkg, 'lib', 'client.js'), 'utf8')
const expected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${srcClient.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
R.check('Q11.bundle-byte-identical', libClient === expected, {libBytes: libClient.length, expectedBytes: expected.length, factory: (libClient.match(/factory:/g) || []).length})

// package metadata
const pkgJson = JSON.parse(await readFile(join(pkg, 'package.json'), 'utf8'))
R.check('Q11.package-version-and-files', pkgJson.version === '0.5.1' && pkgJson.files.includes('src/*.py') && pkgJson.files.includes('lib/client.js'), {version: pkgJson.version, files: pkgJson.files})
R.check('Q11.index-version-constant', (await readFile(join(pkg, 'src', 'index.js'), 'utf8')).includes("const version='0.5.1'"), null)

// direct package use: adapter (no host) and packaged p0 store (packaged Python)
const {makePrompt, canonical} = await import(pathToFileURL(join(pkg, 'src', 'model-dispatch-adapter.js')).href)
const snapshot = {schema: 'cli-model-source-v1', binding: {}, project: {slug: 'qa-raw', created_at: '2026-01-01T00:00:00+00:00', goal: '目标'}, tasks: {tasks: [{id: 'OLD-1', title: ' 旧任务 ', status: 'completed'}]}, goalText: '# 项目目标\n\n目标\n'}
const prompt = makePrompt({snapshot, taskRef: {taskId: 'OLD-1'}, rootSessionId: 'root', workspacePath: 'D:\\技术研发部\\agent-team'})
R.check('Q11.packaged-adapter-prompt', prompt.promptText.split('\n').length === 6 && prompt.promptText.endsWith('\n') && prompt.promptText.includes('"taskId":"OLD-1"') && !prompt.promptText.includes('{{taskSource}}'), {hash: prompt.promptHash})
R.check('Q11.packaged-adapter-canonical', canonical({b: 1, a: '😀|\r\n'}) === canonicalIndependent({b: 1, a: '😀|\r\n'}), null)

const packaged = await import(pathToFileURL(join(pkg, 'src', 'p0-store.js')).href)
const f = await makeFixture({tag: 'q11pkg', authority: fixtureAuthority, withBroken: false, storeFactory: opts => packaged.p0Store(opts)})
const pRead = await f.store.request('p0-read', f.bootstrap)
R.check('Q11.packaged-read', pRead.ok === true && pRead.data.missions.some(m => m.slug === 'qa-raw'), pRead.error)
let ps = await f.call('p0-draft-save', {requestId: (await import('node:crypto')).randomUUID(), expectedRevision: 0, payload: payloadBase()})
R.check('Q11.packaged-draft-sqlite-write', ps.ok === true && ps.data.revision === 1, ps.error)
const pg = await f.call('p0-draft-get')
R.check('Q11.packaged-sqlite-roundtrip', pg.ok === true && pg.data.payload.mission.goal === '目标 中文\r\n|原值', pg.error)
const pkgDb = join(f.root, '.agent-team-workbench-p0', 'p0.sqlite3')
R.check('Q11.packaged-sqlite-created', (await stat(pkgDb)).size > 0, (await stat(pkgDb)).size)

// packaged read-only smoke without any DB: must not create the store directory
const f2 = await makeFixture({tag: 'q11ro', authority: fixtureAuthority, withBroken: false, storeFactory: opts => packaged.p0Store(opts)})
await rm(join(f2.root, '.agent-team-workbench-p0'), {recursive: true, force: true})
const roRead = await f2.store.request('p0-read', f2.bootstrap)
let dbDirExists = true
try { await stat(join(f2.root, '.agent-team-workbench-p0')) } catch { dbDirExists = false }
R.check('Q11.packaged-readonly-no-db-created', roRead.ok === true && roRead.data.binding === null && dbDirExists === false, {binding: roRead.data?.binding ?? null, created: dbDirExists})

const s = await R.save('q11')
process.exitCode = s.fail ? 1 : 0