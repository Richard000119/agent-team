import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm, mkdir, writeFile, readFile, copyFile, cp, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// These run against the SOURCE entry so they exercise the code under review
// rather than the installed package. The source imports @deepseek-ai/schemastery
// by bare specifier, which Node resolves from the plugin's own node_modules —
// so the import works WITHOUT an installed DSH profile.
//
// The earlier skip gate ("requires DSH_PROFILE_DIR") was stale: it made these
// tests silently skip, which hid them from the counts. Worse, it overloaded
// one variable for two different meanings — the HOST tests need
// DSH_PROFILE_DIR to find the INSTALLED plugin, while these tests must NOT
// have it set, or the host tests fail on a plugin that is not installed.
const ROOT = resolve(process.cwd(), '../..')
// Explicit env vars win; a bare `node --test` / `npm test` sets neither, so
// fall back to the DSH-bundled interpreter (same pattern as
// manager-store-concurrency.test.js and helpers/p0-fixture.js). Without a real
// python the bridge spawns undefined and every rejection gate reads as 500.
const PYTHON = process.env.TEAM_TEST_PYTHON || process.env.DSH_TEST_PYTHON ||
  join(process.env.LOCALAPPDATA || process.env.LocalAppData || '', 'Programs', 'DSH Desktop',
    'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')

const { apply } = await import(pathToFileURL(resolve('src/index.js')).href)

// Build a tracker workspace with one project, one task and one artifact so the
// acceptance route has something real to verify.
//
// The route shells out to the tracker (`agent_team.py`), which must live at the
// workspace root. This test used to use the REAL repository root and create
// `projects/accept-probe-*` inside it, cleaning up afterwards. That left two
// problems: a concurrent suite that fingerprints the repository tree saw the
// transient directory and reported an unattributable change, and a crash
// between create and cleanup would litter the repo.
//
// So the workspace root is now a TEMPORARY directory with a copy of the
// tracker script. The real repository is never written to.

// Ask Windows for the 8.3 (short) spelling of a path. Returns null when the
// filesystem does not expose one.
async function shortNameSpelling(target) {
  if (process.platform !== 'win32') return null
  const { execFileSync } = await import('node:child_process')
  try {
    const out = execFileSync('cmd', ['/c', 'for %I in ("' + target + '") do @echo %~sI'], { encoding: 'utf8' }).trim()
    if (!out || out === target) return null
    return (await realpath(out)) === (await realpath(target)) ? out : null
  } catch { return null }
}

async function makeTracker() {
  const root = await mkdtemp(join(tmpdir(), 'team-accept-root-'))
  await copyFile(join(ROOT, 'agent_team.py'), join(root, 'agent_team.py'))
  // The tracker also resolves `teams/` relative to its own file, so a bare
  // copy of the script is not a working workspace.
  await cp(join(ROOT, 'teams'), join(root, 'teams'), { recursive: true })
  // The tracker enumerates `projects/` relative to its own file; without the
  // directory present it reports no projects at all.
  await mkdir(join(root, 'projects'), { recursive: true })
  const projectSlug = `accept-probe-${process.pid}-${Date.now()}`
  const projectDir = join(root, 'projects', projectSlug)
  await mkdir(join(projectDir, 'artifacts'), { recursive: true })
  await writeFile(join(projectDir, 'artifacts', 'out.md'), 'delivered\n', 'utf8')
  const task = {
    id: 'T-1', title: 'Audit', team: 'engineering', role: 'developer', status: 'review',
    depends_on: [], description: 'd', acceptance_criteria: ['a'],
    artifacts: ['artifacts/out.md'], summary: 'done',
    review: { approved: true, reviewer: 'r', at: '2026-01-01T00:00:00Z' },
    review_history: [],
  }
  await writeFile(join(projectDir, 'tasks.json'), JSON.stringify({ tasks: [task] }), 'utf8')
  await writeFile(join(projectDir, 'project.json'), JSON.stringify({ slug: projectSlug, goal: 'g', status: 'active' }), 'utf8')
  // The tracker snapshot reads these three files; a project missing any of them
  // is reported as an error row instead of a project.
  await writeFile(join(projectDir, 'goal.md'), 'probe goal\n', 'utf8')
  await writeFile(join(projectDir, 'events.jsonl'), '', 'utf8')
  return { root, projectSlug, task }
}

function makeHost({ workspaceRoot, workspaceId = 'ws-1', configuredRoot = workspaceRoot, extraWorkspaces = [] }) {
  const routes = new Map()
  const workspace = { id: workspaceId, title: 'Team', path: workspaceRoot, sessionIds: ['root'] }
  // The registry may hold MORE workspaces than the one the plugin manages.
  // The plugin must refuse any of them, because the acceptance record
  // belongs to the tracker workspace ledger and nowhere else.
  const registered = [workspace, ...extraWorkspaces]
  const ctx = {
    get: name => ctx[name],
    effect: () => {},
    logger: { warn() {}, info() {}, error() {} },
    connection: { fetch: { register: r => routes.set(r.path, r) } },
    workspaceRegistry: { get: id => registered.find(w => w.id === id), list: () => registered },
    sessions: { get: () => undefined },
    sessionPersistence: { stat: async () => ({ header: {} }) },
    subagents: {
      listDescendants: async () => [], prompt: async () => ({ messageId: 'm' }),
      interruptByParent: () => {}, startActivation: async () => ({ childId: 'c' }),
      getProvider: () => ({ name: 'spawn', capabilities: { agentOptions: true, depthLimit: 1 }, prepareContinuable: () => ({}) }),
      resolveMaxDepth: () => 1,
    },
    agents: { get: () => undefined },
    llm: { resolveCallConfig: async s => s },
    sessionController: { modelCatalog: async () => ({ groups: [] }) },
    sessionProjections: { stateOf: () => null },
  }
  apply(ctx, { workspaceRoot: configuredRoot, python: PYTHON })
  return routes.get('/api/agent-team')
}

const post = (route, body) => route.fetch(new Request('http://test.local/api/agent-team', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}))

test('the acceptance route refuses a workspace that is not the tracker workspace', async () => {
  const { root, projectSlug, task } = await makeTracker()
  const otherRoot = await mkdtemp(join(tmpdir(), 'team-accept-other-'))
  try {
    // The tracker workspace is the CONFIGURED root, and the request names a
    // DIFFERENT registered workspace. That is the authorisation failure:
    // the workspace exists, but the plugin does not manage it.
    //
    // The distinction matters. "This workspace has no tracker" (400) is a
    // setup problem; "this workspace is not the one you may act on" (403)
    // is a permission problem. They need different fixes from the reader.
    const route = makeHost({
      workspaceRoot: root,
      workspaceId: 'ws-1',
      configuredRoot: root,
      extraWorkspaces: [{ id: 'ws-2', title: 'Other', path: otherRoot, sessionIds: ['other'] }],
    })
    const response = await post(route, {
      action: 'task-acceptance', workspaceId: 'ws-2', slug: projectSlug, taskId: task.id,
      submissionKey: 'k', decision: 'accepted', confirmed: true, requestId: 'r1',
    })
    // The workspace is refused before anything is recorded.
    //
    // The status is pinned to 403, not merely ">= 400". A 403 says "this
    // workspace is not yours to act on"; a 404 would say "that task does
    // not exist" — a different problem with a different fix, and one that
    // would mislead whoever reads the error.
    assert.equal(response.status, 403, `expected 403 for an unmanaged workspace, got ${response.status}`)
    const body = await response.json()
    assert.equal(body.ok, false)
    assert.equal(body.receipt, undefined)
  } finally {
    await rm(root, { recursive: true, force: true })
    await rm(otherRoot, { recursive: true, force: true })
  }
})

test('the acceptance route rejects a task that does not exist', async () => {
  const { root, projectSlug } = await makeTracker()
  try {
    const route = makeHost({ workspaceRoot: root, workspaceId: 'ws-1' })
    const response = await post(route, {
      action: 'task-acceptance', workspaceId: 'ws-1', slug: projectSlug, taskId: 'NOPE',
      submissionKey: 'k', decision: 'accepted', confirmed: true, requestId: 'r1',
    })
    assert.equal(response.status, 404)
    const body=await response.json()
    assert.equal(body.code,'TASK_NOT_FOUND')
    assert.match(body.error,/任务不存在/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the acceptance route refuses a decision whose submission fingerprint does not match', async () => {
  const { root, projectSlug, task } = await makeTracker()
  try {
    const route = makeHost({ workspaceRoot: root, workspaceId: 'ws-1' })
    const response = await post(route, {
      action: 'task-acceptance', workspaceId: 'ws-1', slug: projectSlug, taskId: task.id,
      submissionKey: 'stale-key', decision: 'accepted', confirmed: true, requestId: 'r1',
    })
    assert.equal(response.status, 409)
    const body=await response.json()
    assert.equal(body.code,'SUBMISSION_STALE')
    assert.match(body.error,/已变化/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the acceptance route refuses a decision without the explicit confirmation', async () => {
  const { root, projectSlug, task } = await makeTracker()
  try {
    const route = makeHost({ workspaceRoot: root, workspaceId: 'ws-1' })
    // The fingerprint must be correct first, so the confirmation check is the
    // only remaining reason for a refusal.
    const snapshot = await post(route, { action: 'snapshot', workspaceId: 'ws-1' })
    const project = (await snapshot.json()).projects.find(row => row.slug === projectSlug)
    const key = project.tasks.find(row => row.id === task.id).userAcceptance.submissionKey
    const response = await post(route, {
      action: 'task-acceptance', workspaceId: 'ws-1', slug: projectSlug, taskId: task.id,
      submissionKey: key, decision: 'accepted', confirmed: false, requestId: 'r1',
    })
    assert.equal(response.status, 400)
    const body=await response.json()
    assert.equal(body.code,'CONFIRM_REQUIRED')
    assert.match(body.error,/确认/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the acceptance route refuses a decision when the acceptance record cannot be read', async () => {
  // The server-side gate under test: the acceptance state must be READABLE at
  // write time. The client refuses to submit when the record could not be
  // projected, but the client is not a boundary — the store may fail when the
  // snapshot was produced and recover by the time the write arrives. Without
  // this gate the route would write a receipt it cannot bind to the ledger.
  const { root, projectSlug, task } = await makeTracker()
  const storePath = join(root, '.agent-team-manager', 'management.json')
  let original = null
  try {
    const route = makeHost({ workspaceRoot: root, workspaceId: 'ws-1' })
    const snapshot = await post(route, { action: 'snapshot', workspaceId: 'ws-1' })
    const project = (await snapshot.json()).projects.find(row => row.slug === projectSlug)
    const key = project.tasks.find(row => row.id === task.id).userAcceptance.submissionKey
    // Break the acceptance store so reading the acceptance records throws —
    // the same condition that makes the projection null on the snapshot side.
    original = await readFile(storePath, 'utf8').catch(() => null)
    await mkdir(join(root, '.agent-team-manager'), { recursive: true })
    await writeFile(storePath, '{ not json', 'utf8')
    const response = await post(route, {
      action: 'task-acceptance', workspaceId: 'ws-1', slug: projectSlug, taskId: task.id,
      submissionKey: key, decision: 'accepted', confirmed: true, requestId: 'r-gate',
    })
    assert.equal(response.status, 409)
    const body = await response.json()
    assert.equal(body.ok, false)
    assert.equal(body.code,'ACCEPTANCE_RECORD_UNREADABLE')
    assert.equal(body.receipt, undefined, 'nothing may be recorded when the acceptance state is unknown')
    assert.match(body.error, /验收记录无法读取/)
  } finally {
    if (original === null) await rm(storePath, { force: true })
    else await writeFile(storePath, original, 'utf8')
    await rm(root, { recursive: true, force: true })
  }
})

test('the acceptance route refuses a decision when the evidence index cannot be read', async () => {
  // The second source the projection joins. The task ledger itself is always
  // readable (the bridge read it to find the task), but the evidence index is
  // read separately — and the write path must refuse when it cannot be read,
  // otherwise a receipt could be written against facts nobody could verify.
  const { root, projectSlug, task } = await makeTracker()
  try {
    const route = makeHost({ workspaceRoot: root, workspaceId: 'ws-1' })
    const snapshot = await post(route, { action: 'snapshot', workspaceId: 'ws-1' })
    const project = (await snapshot.json()).projects.find(row => row.slug === projectSlug)
    const key = project.tasks.find(row => row.id === task.id).userAcceptance.submissionKey
    // Replace the artifact with a directory: the evidence index cannot hash it.
    await rm(join(root, 'projects', projectSlug, 'artifacts', 'out.md'), { force: true })
    await mkdir(join(root, 'projects', projectSlug, 'artifacts', 'out.md'), { recursive: true })
    const response = await post(route, {
      action: 'task-acceptance', workspaceId: 'ws-1', slug: projectSlug, taskId: task.id,
      submissionKey: key, decision: 'accepted', confirmed: true, requestId: 'r-evidence',
    })
    assert.equal(response.status, 409)
    const body = await response.json()
    assert.equal(body.code,'ARTIFACT_UNVERIFIED')
    assert.equal(body.receipt, undefined, 'nothing may be recorded when the evidence cannot be verified')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the acceptance route refuses a decision when a declared artifact cannot be read', async () => {
  // The gate under test: an acceptance may only be recorded when every
  // declared artifact has been verified as readable. Without this the route
  // would happily accept a delivery whose original cannot be opened.
  const { root, projectSlug, task } = await makeTracker()
  try {
    const route = makeHost({ workspaceRoot: root, workspaceId: 'ws-1' })
    const snapshot = await post(route, { action: 'snapshot', workspaceId: 'ws-1' })
    const project = (await snapshot.json()).projects.find(row => row.slug === projectSlug)
    const key = project.tasks.find(row => row.id === task.id).userAcceptance.submissionKey
    // Replace the artifact with a directory: reading it as a file now fails.
    await rm(join(root, 'projects', projectSlug, 'artifacts', 'out.md'), { force: true })
    await mkdir(join(root, 'projects', projectSlug, 'artifacts', 'out.md'), { recursive: true })
    const response = await post(route, {
      action: 'task-acceptance', workspaceId: 'ws-1', slug: projectSlug, taskId: task.id,
      submissionKey: key, decision: 'accepted', confirmed: true, requestId: 'r1',
    })
    assert.equal(response.status, 409)
    const body = await response.json()
    assert.equal(body.ok, false)
    assert.equal(body.code,'ARTIFACT_UNVERIFIED')
    assert.equal(body.receipt, undefined, 'nothing may be recorded for an unreadable delivery')
    assert.match(body.error, /未完整核实/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// Regression guard for the Windows 8.3 short-name defect.
//
// The workbench decides "is this the tracker workspace?" by comparing the path
// the host registered against the realpath of the configured root. On Windows
// the same directory can be spelled two ways, and `resolve()` does not expand
// the 8.3 short form. When the two spellings differed, the snapshot answered
// `{ok:true, projects:[], tracker:false}` — an EMPTY task list with no error
// — and every acceptance decision was refused with "task does not exist".
//
// The user-visible symptom is the empty list, so the guard is written against
// the route, not against the path helper alone.
test('the snapshot is not empty when the workspace is spelled the Windows 8.3 way', async () => {
  const { root, projectSlug } = await makeTracker()
  try {
    const canonical = await realpath(root)
    const short = await shortNameSpelling(canonical)
    if (!short) {
      // This machine exposes no 8.3 alias for the temp directory. The
      // core-level guard covers the comparison; this one cannot reproduce the
      // spelling here.
      assert.ok(true, 'no 8.3 alias available for the temp directory')
      return
    }
    // Register the workspace under the SHORT spelling while the plugin is
    // configured with the canonical root — exactly the mismatch that broke it.
    const route = makeHost({ workspaceRoot: short, workspaceId: 'ws-1' })
    const snapshot = await post(route, { action: 'snapshot', workspaceId: 'ws-1' })
    assert.equal(snapshot.status, 200)
    const body = await snapshot.json()
    assert.equal(body.tracker, true, 'the short spelling must still be recognized as the tracker workspace')
    assert.ok(Array.isArray(body.projects) && body.projects.length > 0, 'the task list must not be empty')
    assert.ok(body.projects.some(row => row.slug === projectSlug), 'the probe project must be visible')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a recorded acceptance carries its provenance (identityVerified is false, the source is explicit)', async () => {
  const { root, projectSlug, task } = await makeTracker()
  try {
    const route = makeHost({ workspaceRoot: root, workspaceId: 'ws-1' })
    // The fingerprint must come from a real snapshot. A made-up key is
    // refused with 409 '任务提交或交付原文已变化' — the guard working.
    const snapshot = await post(route, { action: 'snapshot', workspaceId: 'ws-1' })
    const project = (await snapshot.json()).projects.find(row => row.slug === projectSlug)
    const key = project.tasks.find(row => row.id === task.id).userAcceptance.submissionKey
    const response = await post(route, {
      action: 'task-acceptance', workspaceId: 'ws-1', slug: projectSlug, taskId: task.id,
      submissionKey: key, decision: 'accepted', confirmed: true, requestId: 'r-prov',
    })
    assert.equal(response.status, 200)
    const body = await response.json()
    // The route returns the stored record directly as `receipt`.
    const record = body.receipt
    assert.ok(record, 'the response must carry the stored record')
    // The workbench does NOT authenticate the operator. The record says so
    // explicitly rather than letting it look verified.
    assert.equal(record.identityVerified, false)
    assert.equal(record.source, 'workbench-explicit-request')
    // The requestId is kept, so a retry of the SAME decision is idempotent.
    assert.equal(record.requestId, 'r-prov')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
