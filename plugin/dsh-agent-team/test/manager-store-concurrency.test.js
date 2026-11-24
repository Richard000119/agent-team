import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm, mkdir, writeFile, copyFile, cp, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Load-bearing tests for the sixth-round review findings that concern the
// BACKEND rather than the UI.
//
// B8: the client-side tests all SIMULATE a projection failure by handing the
//     client a project that already has `acceptanceError` set. Nothing
//     asserted that the SERVER actually sets it when the projection fails.
//     Without that, the server could stop reporting the failure and the
//     client would calmly announce 「当前没有待决定任务」 while the truth is
//     「无法知道」.
//
// H-1: the idempotency key was `workspaceId + requestId`, which does not
//     match the storage partition `workspaceId + slug + taskId`. Two
//     legitimate acceptances that happened to share a requestId were treated
//     as the same operation: the second was rejected with 409 and never
//     recorded — a user's decision silently lost.
//
// M-2: `mutate` serialised only within one process. Two processes writing
//      concurrently could each read, each append, and each rename over the
//      destination — the second rename wins and the first record is gone.

const ROOT = resolve(process.cwd(), '../..')

// Resolve the tracker python. `scripts/test.mjs` sets TEAM_TEST_PYTHON, but
// a bare `node --test` does not, and the route needs a real interpreter.
// A missing interpreter shows up as an opaque 500 from the bridge, so it is
// resolved here and its absence is a clear test failure.
async function resolvePython() {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const exec = promisify(execFile)
  const candidates = [
    process.env.TEAM_TEST_PYTHON,
    process.env.DSH_TEST_PYTHON,
    join(process.env.LOCALAPPDATA || process.env.LocalAppData || '', 'Programs', 'DSH Desktop',
      'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe'),
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      const { stdout } = await exec(candidate, ['-c', 'import sys;sys.stdout.write("ok")'], { encoding: 'utf8' })
      if (stdout === 'ok') return candidate
    } catch { /* try the next one */ }
  }
  throw new Error('no working python interpreter found for the route test')
}
const PYTHON = await resolvePython()

const { managerStore } = await import(pathToFileURL(resolve('src/manager-store.js')).href)
const { apply } = await import(pathToFileURL(resolve('src/index.js')).href)

// Resolve a REAL node executable.
//
// `process.execPath` in this runtime is the Electron shim (DSH Desktop.exe),
// which cannot run a script argument. Spawning it fails with "Invalid URL".
// Probe the usual locations and pick the first one that reports a Node
// version — the probe must be proven to work, not merely assumed.
async function resolveNodeExe() {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const exec = promisify(execFile)
  const candidates = [
    process.env.TEAM_TEST_NODE,
    'C:\\nvm4w\\nodejs\\node.exe',
    join(process.env.LOCALAPPDATA || process.env.LocalAppData || '', 'Programs', 'nodejs', 'node.exe'),
    process.execPath,
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      const { stdout } = await exec(candidate, ['-e', 'process.stdout.write(process.version)'], { encoding: 'utf8' })
      if (typeof stdout === 'string' && stdout.startsWith('v')) return candidate
    } catch { /* try the next one */ }
  }
  throw new Error('no working node executable found for the concurrency test')
}

// ---------------------------------------------------------------------------
// H-1: the same requestId used for two DIFFERENT acceptances must work.
// ---------------------------------------------------------------------------
test('the same requestId can be used for two different acceptances (H-1)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'team-store-h1-'))
  try {
    const store = managerStore(root)
    const first = await store.recordTaskAcceptance({
      workspaceId: 'ws-1', slug: 'project-a', taskId: 'T-1', submissionKey: 'k1',
      decision: 'accepted', confirmed: true, requestId: 'REQ-1',
    })
    assert.equal(first.decision, 'accepted')

    // A DIFFERENT task in the SAME project, reusing the requestId. This is a
    // legitimate, separate acceptance. The old key treated it as a duplicate
    // and rejected it with 409, so the decision was never recorded.
    const second = await store.recordTaskAcceptance({
      workspaceId: 'ws-1', slug: 'project-a', taskId: 'T-2', submissionKey: 'k2',
      decision: 'accepted', confirmed: true, requestId: 'REQ-1',
    })
    assert.equal(second.taskId, 'T-2', 'the second acceptance must be recorded, not rejected')
    assert.notEqual(second.id, first.id)

    // A DIFFERENT project, reusing the requestId. Also legitimate.
    const third = await store.recordTaskAcceptance({
      workspaceId: 'ws-1', slug: 'project-b', taskId: 'T-1', submissionKey: 'k3',
      decision: 'changes_requested', confirmed: true, requestId: 'REQ-1',
    })
    assert.equal(third.slug, 'project-b')

    // All three must be on disk.
    const rowsA = await store.taskAcceptances('ws-1', 'project-a')
    assert.equal(rowsA.length, 2, 'both acceptances in project-a must be stored')
    const rowsB = await store.taskAcceptances('ws-1', 'project-b')
    assert.equal(rowsB.length, 1, 'the acceptance in project-b must be stored')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the same requestId with a different payload in the SAME task is still refused (H-1, idempotency kept)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'team-store-h1b-'))
  try {
    const store = managerStore(root)
    const first = await store.recordTaskAcceptance({
      workspaceId: 'ws-1', slug: 'project-a', taskId: 'T-1', submissionKey: 'k1',
      decision: 'accepted', confirmed: true, requestId: 'REQ-1',
    })
    // The SAME (workspace, slug, taskId, requestId) with a DIFFERENT decision
    // is a genuine conflict: a retry that changed its payload.
    await assert.rejects(
      () => store.recordTaskAcceptance({
        workspaceId: 'ws-1', slug: 'project-a', taskId: 'T-1', submissionKey: 'k1',
        decision: 'changes_requested', confirmed: true, requestId: 'REQ-1',
      }),
      /同一请求ID不能用于不同验收操作/,
    )
    // The stored record must still be the ORIGINAL one.
    const rows = await store.taskAcceptances('ws-1', 'project-a')
    assert.equal(rows.length, 1)
    assert.equal(rows[0].decision, 'accepted')
    assert.equal(rows[0].id, first.id)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the same requestId with the SAME payload is idempotent (H-1, retry does not duplicate)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'team-store-h1c-'))
  try {
    const store = managerStore(root)
    const payload = {
      workspaceId: 'ws-1', slug: 'project-a', taskId: 'T-1', submissionKey: 'k1',
      decision: 'accepted', confirmed: true, requestId: 'REQ-1',
    }
    const first = await store.recordTaskAcceptance(payload)
    const retry = await store.recordTaskAcceptance({ ...payload })
    assert.equal(retry.id, first.id, 'a retry must return the original record')
    const rows = await store.taskAcceptances('ws-1', 'project-a')
    assert.equal(rows.length, 1, 'a retry must not create a second record')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// M-2: concurrent writers in SEPARATE PROCESSES must not lose records.
//
// Each worker is its own NODE process with its own managerStore instance, so
// each has its own promise chain. Nothing serialises them — which is exactly
// the situation the single-process chain could not handle.
// ---------------------------------------------------------------------------
test('concurrent writers in separate processes do not lose records (M-2)', async () => {
  const root = await mkdtemp(join(tmpdir(), 'team-store-m2-'))
  try {
    const { execFile } = await import('node:child_process')
    const { promisify } = await import('node:util')
    const exec = promisify(execFile)

    const workers = 4
    const perWorker = 8
    // `process.execPath` in this runtime points at the Electron shim
    // (DSH Desktop.exe), not at Node. Spawning it with a script argument
    // fails with "Invalid URL". Use the real node binary.
    const nodeExe = await resolveNodeExe()

    // ---------------------------------------------------------------------
    // The BARRIER. Every worker announces that it is ready and waits until
    // all of them have announced. They then leave together, so their
    // read-modify-write windows overlap — the exact condition the lock
    // exists for.
    //
    // Without this barrier the test was a coin flip: the reviewer removed
    // the lock entirely and this test still passed 7 times out of 10, which
    // made the battery report a FALSE POSITIVE kill.
    //
    // A second ingredient makes the collision unambiguous rather than
    // merely likely: each worker holds the store's read-modify-write
    // window open for a fixed delay, so the windows overlap by
    // construction. The delay is applied INSIDE the store's own mutate
    // callback, which is exactly the region the lock protects.
    //
    // The delay is installed through the store's test-only `onMutate`
    // seam, which runs after the read and before the write. It was
    // previously described here but never implemented, which is why the
    // test still failed about 1 run in 25.
    // ---------------------------------------------------------------------
    const script = [
      "import { managerStore } from '" + pathToFileURL(resolve('src/manager-store.js')).href + "'",
      "import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs'",
      "import { join } from 'node:path'",
      'const root = process.argv[2]',
      'const worker = process.argv[3]',
      'const perWorker = Number(process.argv[4])',
      'const barrier = join(root, "barrier")',
      'const gate = join(barrier, "go")',
      'mkdirSync(barrier, { recursive: true })',
      'const store = managerStore(root, { onMutate: async () => {',
      // Hold the read-modify-write window open so that two processes
      // genuinely overlap inside it. Without this the windows are a few
      // hundred microseconds wide and often do NOT overlap, which makes
      // the test a coin flip rather than a proof.
      '  await new Promise(r => setTimeout(r, 60))',
      '} })',
      // Announce readiness, then wait for the gate.
      "writeFileSync(join(barrier, worker), 'ready', 'utf8')",
      'while (!existsSync(gate)) await new Promise(r => setTimeout(r, 5))',
      'for (let i = 0; i < perWorker; i++) {',
      '  await store.recordTaskAcceptance({',
      "    workspaceId: 'ws-1', slug: 'project-a',",
      "    taskId: 'T-' + worker + '-' + i,",
      "    submissionKey: 'k' + i, decision: 'accepted',",
      "    confirmed: true, requestId: 'W' + worker + '-' + i,",
      '  })',
      '}',
    ].join('\n')

    const scriptPath = join(root, 'worker.mjs')
    await writeFile(scriptPath, script, 'utf8')

    const running = Array.from({ length: workers }, (_, w) =>
      exec(nodeExe, [scriptPath, root, String(w), String(perWorker)], { encoding: 'utf8' }))

    // Wait until EVERY worker has announced, then open the gate so they all
    // start writing at the same moment.
    const barrierDir = join(root, 'barrier')
    const deadline = Date.now() + 30000
    while (Date.now() < deadline) {
      let ready = 0
      try {
        const { readdir } = await import('node:fs/promises')
        ready = (await readdir(barrierDir)).filter(f => f !== 'go').length
      } catch { /* not created yet */ }
      if (ready >= workers) break
      await new Promise(r => setTimeout(r, 20))
    }
    await writeFile(join(barrierDir, 'go'), 'go', 'utf8')

    const results = await Promise.allSettled(running)
    const errors = results.filter(r => r.status === 'rejected')
    assert.equal(errors.length, 0, `workers failed: ${errors.map(e => e.reason?.message).join(' | ')}`)

    const store = managerStore(root)
    const rows = await store.taskAcceptances('ws-1', 'project-a')
    assert.equal(rows.length, workers * perWorker,
      `expected ${workers * perWorker} records, got ${rows.length} — concurrent writes lost records`)

    // The COUNT alone could match by coincidence. The IDENTITIES must all be
    // present too — a lost-and-duplicated pair would keep the count right.
    const seen = new Set(rows.map(row => row.requestId))
    assert.equal(seen.size, workers * perWorker,
      `expected ${workers * perWorker} distinct records, got ${seen.size} — a record was lost or duplicated`)

    // No orphan temp files may be left behind.
    const managerDir = join(root, '.agent-team-manager')
    const files = await readdir(managerDir)
    const orphans = files.filter(f => f.endsWith('.tmp'))
    assert.deepEqual(orphans, [], `orphan temp files left behind: ${orphans.join(', ')}`)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// B8: a projection failure must be VISIBLE on the server.
// ---------------------------------------------------------------------------
test('a failed acceptance projection sets acceptanceError on the project (B8)', async () => {
  // Make the projection fail by breaking the artifact the evidence index
  // must read. The server catches that, and MUST publish the failure so the
  // client can say 「无法统计」 instead of 「没有待决定任务」.
  const root = await mkdtemp(join(tmpdir(), 'team-accept-b8-'))
  try {
    await copyFile(join(ROOT, 'agent_team.py'), join(root, 'agent_team.py'))
    await cp(join(ROOT, 'teams'), join(root, 'teams'), { recursive: true })
    await mkdir(join(root, 'projects'), { recursive: true })
    const projectSlug = `b8-probe-${process.pid}-${Date.now()}`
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
    await writeFile(join(projectDir, 'goal.md'), 'b8 goal\n', 'utf8')
    await writeFile(join(projectDir, 'events.jsonl'), '', 'utf8')

    const routes = new Map()
    const workspace = { id: 'ws-1', title: 'Team', path: root, sessionIds: ['root'] }
    const ctx = {
      get: name => ctx[name],
      effect: () => {},
      logger: { warn() {}, info() {}, error() {} },
      connection: { fetch: { register: r => routes.set(r.path, r) } },
      workspaceRegistry: { get: id => (id === 'ws-1' ? workspace : undefined), list: () => [workspace] },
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
    apply(ctx, { workspaceRoot: root, python: PYTHON })
    const route = routes.get('/api/agent-team')

    const snapshot = async () => {
      const response = await route.fetch(new Request('http://test.local/api/agent-team', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'snapshot', workspaceId: 'ws-1' }),
      }))
      return { status: response.status, body: await response.json() }
    }

    // Baseline: the artifact is readable, so the projection SUCCEEDS and
    // there is no acceptanceError. Without this control the test could pass
    // for the wrong reason.
    const before = await snapshot()
    assert.equal(before.status, 200, `baseline snapshot failed: ${JSON.stringify(before.body)}`)
    const beforeProject = before.body.projects.find(p => p.slug === projectSlug)
    assert.ok(beforeProject, 'the project must be present in the baseline snapshot')
    assert.equal(beforeProject.acceptanceError, undefined,
      'a healthy project must NOT carry an acceptanceError')
    assert.ok(beforeProject.tasks.length > 0, 'the baseline must project tasks')

    // Now make the PROJECTION fail deterministically, while the bridge still
    // succeeds.
    //
    // Three ways were measured and rejected:
    //   - a MISSING artifact is tolerated by the evidence index, so nothing
    //     fails;
    //   - a corrupt `tasks.json` makes the BRIDGE fail, so the whole request
    //     500s before the projection is ever reached;
    //   - a project directory that is not a directory also fails in the
    //     BRIDGE (bridge.py reports it as an error row, not a project).
    //
    // What does work: a CORRUPT acceptance store. The projection reads the
    // store via metadata.taskAcceptances(...); the store refuses to parse a
    // damaged file, and the server must publish that failure rather than
    // letting the client read a missing acceptance record as "approved but
    // not yet accepted".
    const managerDir = join(root, '.agent-team-manager')
    await mkdir(managerDir, { recursive: true })
    await writeFile(join(managerDir, 'management.json'), '{ corrupt store', 'utf8')

    const after = await snapshot()
    assert.equal(after.status, 200, `snapshot failed: ${JSON.stringify(after.body)}`)
    const project = after.body.projects.find(p => p.slug === projectSlug)
    assert.ok(project, 'the project must be present in the snapshot')

    // The failure must be PUBLISHED.
    assert.ok(project.acceptanceError,
      'a failed projection must set acceptanceError — otherwise the client cannot tell "nothing to decide" from "cannot know"')
    assert.ok(String(project.acceptanceError).length > 0, 'acceptanceError must carry a reason')

    // And every task must carry an explicit null, so the client cannot read
    // a missing field as "approved but not yet accepted".
    for (const t of project.tasks || []) {
      assert.equal(t.userAcceptance, null,
        'a task whose acceptance state could not be projected must carry userAcceptance === null')
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
