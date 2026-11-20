// QA-001 independent probe support. Nothing here is product code; writes stay in
// projects/workbench-p0/qa-fixtures/** and artifacts/qa-001-*.
import {mkdtemp, mkdir, writeFile, readFile, copyFile, readdir, stat, rm, chmod} from 'node:fs/promises'
import {createHash, randomUUID} from 'node:crypto'
import {join, resolve, relative, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {tmpdir} from 'node:os'

export const QA_DIR = fileURLToPath(new URL('./', import.meta.url))
export const WORKSPACE = resolve(QA_DIR, '..', '..', '..')
export const PROJECT = resolve(WORKSPACE, 'projects', 'workbench-p0')
export const PLUGIN = resolve(WORKSPACE, 'plugin', 'dsh-agent-team')
export const TMP = resolve(QA_DIR, 'tmp')
export const ARTIFACTS = resolve(PROJECT, 'artifacts')
export const REPORTS = resolve(PROJECT, 'reports')

export const PYTHON = process.env.TEAM_TEST_PYTHON || join(process.env.LOCALAPPDATA ?? '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
export const NODE = process.execPath
export const PY_HELPER = resolve(QA_DIR, 'qa-p0-python.py')
export const PY_CAS_CHILD = resolve(QA_DIR, 'qa-cas-child.py')

const utf8 = new TextDecoder('utf-8', {fatal: true})
export const sha = b => createHash('sha256').update(b).digest('hex')
export const shaFile = async p => sha(await readFile(p))
export const now = () => new Date().toISOString()
export const pid = () => process.pid

export function record(name) {
  const checks = []
  return {
    name,
    check(id, ok, detail = null) {
      checks.push({id, ok: !!ok, detail: detail === undefined ? null : detail})
      console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === undefined || detail === null ? '' : ' :: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`)
      return !!ok
    },
    fail(id, detail) { return this.check(id, false, detail) },
    checks,
    summary() {
      const fail = checks.filter(c => !c.ok).length
      return {name, at: now(), node: process.version, python: PYTHON, pid: process.pid, checks, fail, pass: checks.length - fail, total: checks.length}
    },
    async save(evidenceName) {
      const s = this.summary()
      await mkdir(ARTIFACTS, {recursive: true})
      const dest = resolve(ARTIFACTS, `qa-001-${evidenceName}.json`)
      await writeFile(dest, JSON.stringify(s, null, 2) + '\n', 'utf8')
      console.log(`EVIDENCE ${dest}`)
      console.log(`SUMMARY ${evidenceName} checks=${s.total} pass=${s.pass} fail=${s.fail}`)
      return s
    }
  }
}

// Independent canonical-v1 (not importing the candidate implementation).
export function canonicalIndependent(value) {
  const seen = new Set()
  const enc = v => {
    if (v === null) return 'null'
    const t = typeof v
    if (t === 'boolean') return v ? 'true' : 'false'
    if (t === 'string') return JSON.stringify(v)
    if (t === 'number') { if (!Number.isSafeInteger(v)) throw new TypeError('unsafe/float number'); return Object.is(v, -0) ? '0' : String(v) }
    if (t !== 'object') throw new TypeError('unsupported type ' + t)
    if (seen.has(v)) throw new TypeError('cycle')
    seen.add(v)
    let out
    if (Array.isArray(v)) out = '[' + v.map(enc).join(',') + ']'
    else {
      const proto = Object.getPrototypeOf(v)
      if (proto !== Object.prototype && proto !== null) throw new TypeError('plain object required')
      const keys = Object.keys(v).sort((a, b) => {
        const A = Array.from(a, ch => ch.codePointAt(0)); const B = Array.from(b, ch => ch.codePointAt(0))
        for (let i = 0; i < Math.min(A.length, B.length); i++) if (A[i] !== B[i]) return A[i] - B[i]
        return A.length - B.length
      })
      out = '{' + keys.map(k => JSON.stringify(k) + ':' + enc(v[k])).join(',') + '}'
    }
    seen.delete(v)
    return out
  }
  return enc(value)
}

export function payloadBase(slug = 'qa-raw') {
  return {
    mission: {slug, goal: '目标 中文\r\n|原值', scope: '范围 |比较', exclusions: '不执行\n保留', priority: 'P1', knowledgeVersionIds: [], teamVersionIds: [], expectedDeliverables: ['报告 |甲'], acceptance: ['标准\r\n乙'], constraints: ['仅授权资料']},
    background: {goal: '背景目标', authorizedSources: [], content: '背景\n正文|😀', gaps: ['缺口待说明']},
    backgroundRefIds: [], teamCompatibilityRefIds: [], goalResolution: null, tasks: [],
    progressPolicy: {denominator: 'all_legacy_tasks', emptyPercentage: null}
  }
}

const REVIEW = {approved: true, at: '重复时间', feedback: ' 管道|\n '}
function taskDoc() {
  const t1 = {id: 'OLD-1', title: ' 旧任务 ', team: 'engineering', role: 'developer', status: 'completed', depends_on: [], description: '中文\r\n|', acceptance_criteria: [' 甲 '], artifacts: [], summary: '', review: REVIEW, review_history: [REVIEW, REVIEW], unknown: ['z', 'z', null], created_at: '2026-01-02T00:00:00+00:00', extraField: {keep: 1}}
  const t2 = {id: 'OLD-2', title: '任务二', team: 'qa', role: 'test_engineer', status: 'pending', depends_on: ['OLD-3', 'OLD-1'], description: '描述二', acceptance_criteria: ['b', 'a'], artifacts: ['artifacts/b.md'], summary: '', review: null, review_history: [], created_at: '2026-01-03T00:00:00+00:00'}
  const t3 = {id: 'OLD-3', title: '任务三', team: 'product', role: 'analyst', status: 'in_progress', depends_on: [], description: '描述三', acceptance_criteria: ['c'], artifacts: [], summary: '', review_history: []}
  return {extension: {keep: ' 顶层 '}, tasks: [t1, t2, t3]}
}

export async function makeFixture({tag = 'qa', authority = null, withBroken = true, withConflict = true, storeFactory = null} = {}) {
  await mkdir(TMP, {recursive: true})
  const root = await mkdtemp(join(TMP, tag + '-'))
  const slug = 'qa-raw'
  await mkdir(join(root, 'projects', slug), {recursive: true})
  await mkdir(join(root, 'teams'))
  await mkdir(join(root, '.agent-team-manager'))
  await copyFile(resolve(WORKSPACE, 'agent_team.py'), join(root, 'agent_team.py'))
  await copyFile(resolve(WORKSPACE, 'teams', 'teams.yaml'), join(root, 'teams', 'teams.yaml'))
  const project = {slug, goal: '目标 中文\r\n|原值', created_at: '2026-01-01T00:00:00+00:00', status: 'active', unknown: {keep: null}, topExtension: '顶层扩展'}
  const files = {
    'project.json': JSON.stringify(project),
    'tasks.json': JSON.stringify(taskDoc()),
    'goal.md': '# 项目目标\n\n' + project.goal + '\n',
    'events.jsonl': Array.from({length: 105}, (_, i) => JSON.stringify({index: i})).join('\n'),
    'decisions.json': JSON.stringify({decisions: [{text: ' 决策|\r\n'}, {text: '重复'}, {text: '重复'}]}),
    'material.txt': '授权背景全文 中文\r\n|😀'
  }
  for (const [name, content] of Object.entries(files)) await writeFile(join(root, 'projects', slug, name), content)
  if (withConflict) {
    await mkdir(join(root, 'projects', 'qa-conflict'))
    await writeFile(join(root, 'projects', 'qa-conflict', 'project.json'), JSON.stringify({slug: 'qa-conflict', goal: '甲目标', created_at: '2026-02-01T00:00:00+00:00', status: 'active'}))
    await writeFile(join(root, 'projects', 'qa-conflict', 'tasks.json'), JSON.stringify({tasks: []}))
    await writeFile(join(root, 'projects', 'qa-conflict', 'goal.md'), '# 项目目标\n\n乙目标\n')
    await writeFile(join(root, 'projects', 'qa-conflict', 'events.jsonl'), '')
    await writeFile(join(root, 'projects', 'qa-conflict', 'decisions.json'), JSON.stringify({decisions: []}))
  }
  async function makeBroken() {
    await mkdir(join(root, 'projects', 'broken-group'))
    await writeFile(join(root, 'projects', 'broken-group', 'project.json'), '{')
    await writeFile(join(root, 'projects', 'broken-group', 'tasks.json'), JSON.stringify({tasks: []}))
    await writeFile(join(root, 'projects', 'broken-group', 'goal.md'), '# 项目目标\n\n坏组\n')
    await writeFile(join(root, 'projects', 'broken-group', 'events.jsonl'), '')
    await writeFile(join(root, 'projects', 'broken-group', 'decisions.json'), JSON.stringify({decisions: []}))
  }
  const context = Object.fromEntries(['goal', 'stack', 'architecture', 'development', 'execution', 'plan', 'knownIssues'].map((k, i) => [k, ` ${k} 中文\r\n| ` + (i + 1)]))
  await writeFile(join(root, '.agent-team-manager', 'management.json'), JSON.stringify({contexts: {'fixture-root': {...context, source: 'manual', updatedAt: null, decisions: [{text: '重复'}, {text: '重复'}]}}, commands: []}))
  const factory = storeFactory || ((opts) => p0Store(opts))
  const store = factory({root, python: PYTHON, confirmAuthority: authority})
  const bootstrap = {contractVersion: 1, workspaceId: 'fixture-root', workspaceKey: null, missionIdentity: null}
  const read = await store.request('p0-read', bootstrap)
  if (!read.ok) throw new Error('fixture read failed ' + JSON.stringify(read))
  const bound = await store.request('p0-bind', {...bootstrap, mode: 'register', requestId: randomUUID(), expectedRevision: 0, candidateHash: read.data.bindingCandidateHash, attestation: {label: 'qa-fixture', statement: 'QA isolated fixture only'}, previousWorkspaceKey: null, targetSlug: null})
  if (!bound.ok) throw new Error('fixture bind failed ' + JSON.stringify({bound, readErrors: read.data.errors, partial: read.data.partial, candidateHash: read.data.bindingCandidateHash, missions: read.data.missions.map(m => m.slug)}))
  const mission = bound.data.identities.find(i => i.entityKind === 'mission' && i.legacyLocator === 'projects/qa-raw')
  const scope = {contractVersion: 1, workspaceId: 'fixture-root', workspaceKey: bound.data.binding.workspaceKey, missionIdentity: {missionId: mission.entityId, generation: mission.generation}}
  const draftId = randomUUID()
  if (withBroken) await makeBroken()
  return {
    root, store, scope, draftId, bootstrap, read: read.data, bound: bound.data, makeBroken,
    call: (action, extra = {}) => store.request(action, {...scope, draftId, ...extra}),
    requestGet: (requestId) => store.request('p0-request-get', {...scope, requestId}),
    path: (...p) => join(root, ...p)
  }
}

export const fixtureAuthority = async () => ({canConfirmLocalPlans: true, actor: {kind: 'human', id: 'qa-fixture-human', evidenceRef: 'qa-fixture:local-test-only'}})

// p0Store is imported lazily so package-layer probes can supply their own module.
import {p0Store} from '../../../plugin/dsh-agent-team/src/p0-store.js'

export async function businessBytes(root, slug = 'qa-raw') {
  const map = {}
  const list = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json', 'material.txt']
  for (const n of list) map[`projects/${slug}/${n}`] = sha(await readFile(join(root, 'projects', slug, n)))
  map['teams/teams.yaml'] = sha(await readFile(join(root, 'teams', 'teams.yaml')))
  map['.agent-team-manager/management.json'] = sha(await readFile(join(root, '.agent-team-manager', 'management.json')))
  map['agent_team.py'] = sha(await readFile(join(root, 'agent_team.py')))
  return map
}

export async function fileManifest(dir, {ignore = []} = {}) {
  const out = {}
  async function walk(d) {
    for (const e of await readdir(d, {withFileTypes: true})) {
      const p = join(d, e.name)
      if (e.isDirectory()) { await walk(p); continue }
      if (!e.isFile()) continue
      const rel = relative(dir, p).split(sep).join('/')
      if (ignore.some(x => rel === x || rel.startsWith(x))) continue
      const s = await stat(p)
      out[rel] = {bytes: s.size, sha256: await shaFile(p), mtime: s.mtime.toISOString()}
    }
  }
  await walk(dir)
  return out
}

export function runPy(mode, args = [], input = null, {timeout = 120000, cwd = WORKSPACE} = {}) {
  return new Promise(resolvePromise => {
    const child = spawn(PYTHON, ['-X', 'utf8', PY_HELPER, mode, ...args], {shell: false, windowsHide: true, cwd, env: {...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1'}, stdio: ['pipe', 'pipe', 'pipe']})
    const out = []; const err = []; let killed = false
    const timer = setTimeout(() => { killed = true; child.kill() }, timeout)
    child.stdout.on('data', c => out.push(c))
    child.stderr.on('data', c => err.push(c))
    child.on('error', e => { clearTimeout(timer); resolvePromise({code: -1, stdout: '', stderr: String(e), killed}) })
    child.on('close', code => { clearTimeout(timer); resolvePromise({code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), killed, pid: child.pid}) })
    if (input !== null) child.stdin.end(typeof input === 'string' ? input : JSON.stringify(input))
    else child.stdin.end()
  })
}

export function parseJsonOut(r, label) {
  try { return JSON.parse(r.stdout.trim().split('\n').filter(Boolean).pop()) } catch (e) { throw new Error(`${label}: non-JSON stdout. code=${r.code} stdout=${JSON.stringify(r.stdout.slice(0, 500))} stderr=${JSON.stringify(r.stderr.slice(0, 500))}`) }
}

export async function pyInspect(root) {
  const r = await runPy('inspect', [resolve(PLUGIN, 'src', 'p0-store.py'), root])
  if (r.code !== 0) throw new Error('inspect failed ' + r.stderr)
  return parseJsonOut(r, 'inspect')
}

export async function pyCanonical(vectors) {
  const r = await runPy('canonical', [resolve(PLUGIN, 'src', 'p0-store.py')], JSON.stringify(vectors))
  if (r.code !== 0) throw new Error('canonical failed ' + r.stderr)
  return parseJsonOut(r, 'canonical')
}

export function sleep(ms) { return new Promise(r => setTimeout(r, ms)) }

export async function pyKill(root, mode, request, {waitMarkerMs = 20000} = {}) {
  const child = spawn(PYTHON, ['-X', 'utf8', PY_HELPER, mode, resolve(PLUGIN, 'src', 'p0-store.py'), root], {shell: false, windowsHide: true, env: {...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1'}, stdio: ['pipe', 'pipe', 'pipe']})
  let stdout = ''; let stderr = ''
  const marker = new Promise((resolveMarker, rejectMarker) => {
    const timer = setTimeout(() => rejectMarker(new Error('marker timeout; stderr=' + stderr)), waitMarkerMs)
    child.stdout.on('data', c => { stdout += c; if (stdout.includes('MARKER')) { clearTimeout(timer); resolveMarker(stdout) } })
    child.stderr.on('data', c => { stderr += c })
    child.on('error', e => { clearTimeout(timer); rejectMarker(e) })
  })
  const done = new Promise(r => child.on('close', (code, signal) => r({code, signal, stdout, stderr})))
  child.stdin.write(JSON.stringify(request) + '\n')
  await marker
  const killedAt = now()
  child.kill('SIGKILL')
  const exit = await done
  return {pid: child.pid, killedAt, ...exit}
}

export async function rmdirSafe(p) {
  if (!p.startsWith(TMP)) throw new Error('refusing rm outside qa tmp: ' + p)
  await rm(p, {recursive: true, force: true})
}
