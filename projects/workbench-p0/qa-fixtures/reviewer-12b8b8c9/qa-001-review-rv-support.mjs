// Independent Reviewer probe support (session 12b8b8c9). Not product code.
// All fixture writes stay under projects/workbench-p0/qa-fixtures/reviewer-12b8b8c9/**
// and evidence under projects/workbench-p0/artifacts/qa-001-review-*.
import {mkdtemp, mkdir, writeFile, readFile, copyFile, readdir, stat, rm} from 'node:fs/promises'
import {createHash, randomUUID} from 'node:crypto'
import {join, resolve, relative, sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'

export const RV = fileURLToPath(new URL('./', import.meta.url))
export const WS = resolve(RV, '..', '..', '..', '..')
export const PLUGIN = resolve(WS, 'plugin', 'dsh-agent-team')
export const PROJECT = resolve(WS, 'projects', 'workbench-p0')
export const ARTIFACTS = resolve(PROJECT, 'artifacts')
export const BASELINE = resolve(PROJECT, 'baseline-plugin')
export const TMP = resolve(RV, 'tmp')
export const PY = process.env.TEAM_TEST_PYTHON || join(process.env.LOCALAPPDATA ?? '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
export const NODE = process.execPath
export const PY_HELPER = resolve(RV, 'qa-001-review-rv-py.py')
export const PY_CAS = resolve(RV, 'qa-001-review-rv-cas.py')
export const WS_ID = 'reviewer-ws'

export const sha = b => createHash('sha256').update(b).digest('hex')
export const shaFile = async p => sha(await readFile(p))
export const shaText = t => sha(Buffer.from(t, 'utf8'))
export const sleep = ms => new Promise(r => setTimeout(r, ms))

// Independent canonical-v1 encoder (spec: sorted code points, JSON scalars, safe ints only).
export function canonicalRef(value) {
  const seen = new Set()
  const keyCmp = (a, b) => {
    const x = Array.from(a), y = Array.from(b)
    for (let i = 0; i < Math.min(x.length, y.length); i++) {
      const d = x[i].codePointAt(0) - y[i].codePointAt(0)
      if (d) return d
    }
    return x.length - y.length
  }
  const enc = v => {
    if (v === null) return 'null'
    const t = typeof v
    if (t === 'boolean') return v ? 'true' : 'false'
    if (t === 'string') return JSON.stringify(v)
    if (t === 'number') {
      if (!Number.isSafeInteger(v)) throw new TypeError('rv canonical: non-safe integer')
      return Object.is(v, -0) ? '0' : String(v)
    }
    if (t !== 'object') throw new TypeError('rv canonical: unsupported ' + t)
    if (seen.has(v)) throw new TypeError('rv canonical: cycle')
    seen.add(v)
    let out
    if (Array.isArray(v)) out = '[' + v.map(enc).join(',') + ']'
    else {
      const proto = Object.getPrototypeOf(v)
      if (proto !== Object.prototype && proto !== null) throw new TypeError('rv canonical: plain object required')
      out = '{' + Object.keys(v).sort(keyCmp).map(k => JSON.stringify(k) + ':' + enc(v[k])).join(',') + '}'
    }
    seen.delete(v)
    return out
  }
  return enc(value)
}

export function rec(name) {
  const checks = []
  return {
    name,
    check(id, ok, detail = null) {
      checks.push({id, ok: !!ok, detail: detail === undefined ? null : detail})
      console.log(`${ok ? 'PASS' : 'FAIL'} ${id}${detail === null || detail === undefined ? '' : ' :: ' + (typeof detail === 'string' ? detail : JSON.stringify(detail))}`)
      return !!ok
    },
    checks,
    async save() {
      const fail = checks.filter(c => !c.ok).length
      const s = {name, at: new Date().toISOString(), node: process.version, python: PY, pid: process.pid, checks, pass: checks.length - fail, fail, total: checks.length}
      await mkdir(ARTIFACTS, {recursive: true})
      const dest = resolve(ARTIFACTS, `qa-001-review-${name}.json`)
      await writeFile(dest, JSON.stringify(s, null, 2) + '\n', 'utf8')
      console.log(`EVIDENCE ${dest}`)
      console.log(`SUMMARY ${name} checks=${s.total} pass=${s.pass} fail=${s.fail}`)
      return s
    }
  }
}

export function basePlan(slug = 'qa-raw') {
  return {
    mission: {slug, goal: '复核目标 中文\r\n|原值', scope: '复核范围', exclusions: '不执行', priority: 'P1', knowledgeVersionIds: [], teamVersionIds: [], expectedDeliverables: ['复核交付'], acceptance: ['复核标准 |甲'], constraints: ['仅授权资料']},
    background: {goal: '复核背景目标', authorizedSources: [], content: '复核背景\n正文|😀', gaps: ['缺口复核']},
    backgroundRefIds: [], teamCompatibilityRefIds: [], goalResolution: null, tasks: [],
    progressPolicy: {denominator: 'all_legacy_tasks', emptyPercentage: null}
  }
}

function taskRecord(id, title, status, extra = {}) {
  return {id, title, team: 'engineering', role: 'developer', status, depends_on: [], description: '历史任务 ' + id, acceptance_criteria: ['历史标准'], artifacts: [], summary: '', review: null, review_history: [], created_at: '2026-01-02T00:00:00+00:00', ...extra}
}

export async function newFixture({tag = 'rv', authority = null, broken = false} = {}) {
  await mkdir(TMP, {recursive: true})
  const root = await mkdtemp(join(TMP, tag + '-'))
  await mkdir(join(root, 'projects', 'qa-raw'), {recursive: true})
  await mkdir(join(root, 'teams'), {recursive: true})
  await mkdir(join(root, '.agent-team-manager'), {recursive: true})
  await copyFile(join(WS, 'agent_team.py'), join(root, 'agent_team.py'))
  await copyFile(join(WS, 'teams', 'teams.yaml'), join(root, 'teams', 'teams.yaml'))
  const goal = '复核目标 中文\r\n|原值'
  const project = {slug: 'qa-raw', goal, created_at: '2026-01-01T00:00:00+00:00', status: 'active', unknown: {keep: null}, topExtension: '顶层扩展'}
  const review = {approved: true, at: '重复时间', feedback: ' 管道|\n '}
  const t1 = taskRecord('OLD-1', ' 旧任务 ', 'completed', {unknown: ['z', 'z', null], review, review_history: [review, review], extraField: {keep: 1}})
  const t2 = taskRecord('OLD-2', '任务二', 'pending', {depends_on: ['OLD-3', 'OLD-1'], acceptance_criteria: ['b', 'a']})
  const t3 = taskRecord('OLD-3', '任务三', 'in_progress')
  delete t3.created_at
  const tasksDoc = {updated_at: '2026-01-01T00:00:00+00:00', extension: {keep: ' 顶层 '}, tasks: [t1, t2, t3]}
  const files = {
    'project.json': JSON.stringify(project),
    'tasks.json': JSON.stringify(tasksDoc),
    'goal.md': '# 项目目标\n\n' + goal + '\n',
    'events.jsonl': Array.from({length: 105}, (_, i) => JSON.stringify({index: i})).join('\n'),
    'decisions.json': JSON.stringify({decisions: [{text: ' 决策|\r\n'}, {text: '重复'}, {text: '重复'}]}),
    'material.txt': '授权背景全文 中文\r\n|😀'
  }
  for (const [name, content] of Object.entries(files)) await writeFile(join(root, 'projects', 'qa-raw', name), content)
  const ctxKeys = ['goal', 'stack', 'architecture', 'development', 'execution', 'plan', 'knownIssues']
  const manual = Object.fromEntries(ctxKeys.map((k, i) => [k, ` ${k} 中文\r\n| ` + (i + 1)]))
  await writeFile(join(root, '.agent-team-manager', 'management.json'), JSON.stringify({contexts: {[WS_ID]: {...manual, source: 'manual', updatedAt: null, decisions: [{text: '重复'}, {text: '重复'}]}}, commands: []}))
  const store = (await import('../../../../plugin/dsh-agent-team/src/p0-store.js')).p0Store({root, python: PY, confirmAuthority: authority})
  const bootstrap = {contractVersion: 1, workspaceId: WS_ID, workspaceKey: null, missionIdentity: null}
  const read = await store.request('p0-read', bootstrap)
  if (!read.ok) throw new Error('rv fixture read failed ' + JSON.stringify({error: read.error, errors: read.data?.errors}))
  const bound = await store.request('p0-bind', {...bootstrap, mode: 'register', requestId: randomUUID(), expectedRevision: 0, candidateHash: read.data.bindingCandidateHash, attestation: {label: 'reviewer-12b8b8c9', statement: 'independent review fixture only'}, previousWorkspaceKey: null, targetSlug: null})
  if (!bound.ok) throw new Error('rv fixture bind failed ' + JSON.stringify({error: bound.error, readErrors: read.data?.errors, hash: read.data?.bindingCandidateHash, missions: read.data?.missions?.map(m => m.slug)}))
  const mission = bound.data.identities.find(i => i.entityKind === 'mission' && i.legacyLocator === 'projects/qa-raw')
  if (!mission) throw new Error('rv fixture mission identity missing')
  const scope = {contractVersion: 1, workspaceId: WS_ID, workspaceKey: bound.data.binding.workspaceKey, missionIdentity: {missionId: mission.entityId, generation: mission.generation}}
  const draftId = randomUUID()
  return {
    root, store, scope, draftId, bootstrap, read: read.data, bound: bound.data,
    call: (action, extra = {}) => store.request(action, {...scope, draftId, ...extra}),
    get: requestId => store.request('p0-request-get', {...scope, requestId}),
    path: (...p) => join(root, ...p)
  }
}

export async function businessBytes(root, slug = 'qa-raw') {
  const list = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json', 'material.txt']
  const map = {}
  for (const n of list) map[`projects/${slug}/${n}`] = await shaFile(join(root, 'projects', slug, n))
  map['teams/teams.yaml'] = await shaFile(join(root, 'teams', 'teams.yaml'))
  map['.agent-team-manager/management.json'] = await shaFile(join(root, '.agent-team-manager', 'management.json'))
  map['agent_team.py'] = await shaFile(join(root, 'agent_team.py'))
  return map
}

export async function fileManifest(dir) {
  const out = {}
  async function walk(d) {
    for (const e of await readdir(d, {withFileTypes: true})) {
      const p = join(d, e.name)
      if (e.isDirectory()) { await walk(p); continue }
      if (!e.isFile()) continue
      const rel = relative(dir, p).split(sep).join('/')
      const s = await stat(p)
      out[rel] = {bytes: s.size, sha256: await shaFile(p)}
    }
  }
  await walk(dir)
  return out
}

export function runPy(mode, args = [], input = null, {timeout = 180000} = {}) {
  return new Promise(finish => {
    const child = spawn(PY, ['-X', 'utf8', PY_HELPER, mode, ...args], {shell: false, windowsHide: true, cwd: TMP, env: {...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1'}, stdio: ['pipe', 'pipe', 'pipe']})
    const out = [], err = []
    const timer = setTimeout(() => child.kill(), timeout)
    child.stdout.on('data', c => out.push(c))
    child.stderr.on('data', c => err.push(c))
    child.on('error', e => { clearTimeout(timer); finish({code: -1, stdout: '', stderr: String(e), pid: null}) })
    child.on('close', code => { clearTimeout(timer); finish({code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'), pid: child.pid}) })
    child.stdin.end(input === null ? '' : (typeof input === 'string' ? input : JSON.stringify(input)))
  })
}

export function parseLastJson(r, label) {
  const line = r.stdout.trim().split('\n').filter(Boolean).pop()
  try { return JSON.parse(line) } catch { throw new Error(`${label}: non-JSON stdout code=${r.code} stdout=${JSON.stringify(r.stdout.slice(0, 400))} stderr=${JSON.stringify(r.stderr.slice(0, 600))}`) }
}

export async function pyInspect(root) {
  const r = await runPy('inspect', [resolve(PLUGIN, 'src', 'p0-store.py'), root])
  if (r.code !== 0) throw new Error('inspect failed ' + r.stderr)
  return parseLastJson(r, 'inspect')
}

export async function pyKill(root, mode, request, {markerMs = 30000} = {}) {
  const child = spawn(PY, ['-X', 'utf8', PY_HELPER, mode, resolve(PLUGIN, 'src', 'p0-store.py'), root], {shell: false, windowsHide: true, env: {...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1'}, stdio: ['pipe', 'pipe', 'pipe']})
  let stdout = '', stderr = ''
  const marker = new Promise((ok, no) => {
    const timer = setTimeout(() => no(new Error('rv kill marker timeout: ' + stderr)), markerMs)
    child.stdout.on('data', c => { stdout += c; if (stdout.includes('MARKER')) { clearTimeout(timer); ok() } })
    child.stderr.on('data', c => { stderr += c })
    child.on('error', e => { clearTimeout(timer); no(e) })
  })
  const done = new Promise(r => child.on('close', (code, signal) => r({code, signal})))
  child.stdin.write(JSON.stringify(request) + '\n')
  await marker
  const killedAt = new Date().toISOString()
  child.kill('SIGKILL')
  const exit = await done
  return {pid: child.pid, killedAt, ...exit, stdout, stderr}
}

export function rvRm(p) {
  if (!p.startsWith(TMP)) throw new Error('refuse rm outside reviewer tmp: ' + p)
  return rm(p, {recursive: true, force: true})
}