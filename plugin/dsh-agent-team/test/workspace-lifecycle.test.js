import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, cp, rm, symlink, realpath } from 'node:fs/promises'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { managerStore } from '../src/manager-store.js'
import { createCommandOutcomes } from '../src/command-outcome.js'
import { createSessionRootStore } from '../src/session-root-store.js'
import { createCommandMessageStore } from '../src/command-message-store.js'
import { p0Store } from '../src/p0-store.js'
import { assessRestore, collectObjects, createWorkspaceLifecycle } from '../src/workspace-lifecycle.js'

// WB-NEXT-006 — workspace enable + legacy-data compatible migration, route level.
// Acceptance: INIT-01 (pure-read zero write, idempotent enable, retry without
// polluting A), MIG-01 (old identities/acceptances/messages preserved, roots stays
// the single global authority), MIG-02 (checkpoints, rollback drill on isolated
// copies, old snapshots never overwrite new writes), CTX-03 (006 obligation:
// case/8.3 merge, symlink refusal, explicit fs codes), AUTH-01 (server-side gates,
// no second role authority). Every root is a TEMPORARY isolated directory.

const REPO = resolve('../..')
const PYTHON = process.env.TEAM_TEST_PYTHON || process.env.DSH_TEST_PYTHON ||
  join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
const VERSION = JSON.parse(readFileSync(resolve('package.json'), 'utf8')).version
const { apply } = await import(pathToFileURL(resolve('src/index.js')).href)

const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const MULTI = { multiWorkspaceLedger: true }

for (const version of [1, 2, 999]) {
  test(`MIG roots schema ${version}: version-aware export is read-only and preserves restore guards`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'mig-roots-version-'))
    const control = await mkdtemp(join(tmpdir(), 'mig-roots-export-'))
    const copy = await mkdtemp(join(tmpdir(), 'mig-roots-copy-'))
    const store = createSessionRootStore({ root })
    const file = store.file
    store.reserve({ actor: 'fixture', operationId: 'bind', fingerprint: 'bind', action: 'bind', input: {} })
    const { binding } = store.bind('fixture', 'bind', { slot: 'overall-commander', workspaceId: 'ws', sessionId: 'root', expectedRevision: 0, modelState: 'ready' })
    if (version === 2) {
      store.reserve({ actor: 'fixture', operationId: 'unbind', fingerprint: 'unbind', action: 'unbind', input: {} })
      store.unbind('fixture', 'unbind', { ...binding, expectedRevision: binding.revision })
    }
    store.close()
    if (version !== 2) {
      const db = new DatabaseSync(file)
      try { if (version === 1) db.exec('DROP TABLE slot_revisions'); db.exec(`PRAGMA user_version=${version}`) }
      finally { db.close() }
    }
    const lifecycle = createWorkspaceLifecycle({ controlRoot: control, contexts: { resolveContext: async () => ({ canonicalRoot: root, workspaceId: 'ws' }) } })
    const before = sha(file), filesBefore = readdirSync(join(root, '.agent-team-session-roots')).sort()
    try {
      if (version === 999) {
        const listed = collectObjects(root).find(o => o.kind === 'roots')
        assert.equal(listed.error.code, 'SCHEMA_UNSUPPORTED')
        await assert.rejects(lifecycle.request({ action: 'workspace-migration-export', workspaceId: 'ws', migrationId: 'unsupported' }), error => error.code === 'SCHEMA_UNSUPPORTED' && error.status === 503)
        assert.equal(existsSync(join(control, '.agent-team-manager', 'migrations', 'unsupported', 'export')), false)
      } else {
        const exported = await lifecycle.request({ action: 'workspace-migration-export', workspaceId: 'ws', migrationId: 'version-' + version })
        const entry = exported.objects.find(o => o.kind === 'roots')
        assert.equal(entry.schemaVersion, version)
        assert.equal(entry.counts.bindings, version === 2 ? 0 : 1)
        assert.equal(entry.counts.operations, version === 2 ? 2 : 1)
        if (version === 2) assert.equal(entry.counts.slot_revisions, 1, 'revoked slot tombstone must be inventoried')
        else assert.equal(Object.hasOwn(entry.counts, 'slot_revisions'), false, 'v1 export cannot pretend to migrate revisions')
        const backup = join(exported.exportDir, entry.rel)
        assert.equal(sha(backup), before)
        assert.equal(entry.sha256, before)
        assert.equal(assessRestore({ exportDir: exported.exportDir, targetRoot: root }).canDirectRestore, true)
        assert.equal(sha(file), before, 'export and assessment must not migrate or modify roots')
        await mkdir(join(copy, '.agent-team-session-roots'))
        await cp(backup, join(copy, entry.rel))
        assert.equal(assessRestore({ exportDir: exported.exportDir, targetRoot: copy }).canDirectRestore, true)
        if (version === 2) {
          const restored = createSessionRootStore({ root: copy, readOnly: true })
          try { assert.equal(restored.slotRevisions('ws')['overall-commander:*'], 2); assert.deepEqual(restored.listBindings(), []) }
          finally { restored.close() }
        }
        const changed = createSessionRootStore({ root })
        try { changed.reserve({ actor: 'fixture', operationId: 'new-write', fingerprint: 'new-write', action: 'bind', input: {} }) }
        finally { changed.close() }
        const newer = sha(file)
        const assessment = assessRestore({ exportDir: exported.exportDir, targetRoot: root })
        assert.equal(assessment.canDirectRestore, false, 'new writes cannot be overwritten by the old snapshot')
        assert.equal(assessment.entries.find(e => e.rel === entry.rel).status, 'changed')
        assert.equal(sha(file), newer, 'assessment itself must not write')
        assert.equal(sha(backup), before, 'export baseline remains immutable')
      }
      if (version === 999) assert.equal(sha(file), before)
      assert.deepEqual(readdirSync(join(root, '.agent-team-session-roots')).sort(), filesBefore, 'no WAL or shadow database')
    } finally {
      await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true }); await rm(copy, { recursive: true, force: true })
    }
  })
}

async function trackerRoot(prefix, { slug = 'legacy', initialized = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  await cp(join(REPO, 'agent_team.py'), join(root, 'agent_team.py'))
  await cp(join(REPO, 'teams'), join(root, 'teams'), { recursive: true })
  const projectDir = join(root, 'projects', slug)
  await mkdir(projectDir, { recursive: true })
  const task = { id: 'T-1', title: 'Audit', team: 'engineering', role: 'developer', status: 'review', depends_on: [], description: 'd', acceptance_criteria: ['a'], artifacts: [], summary: 'done', review: { approved: true, reviewer: 'r', at: '2026-01-01T00:00:00Z' }, review_history: [] }
  await writeFile(join(projectDir, 'tasks.json'), JSON.stringify({ tasks: [task] }))
  await writeFile(join(projectDir, 'project.json'), JSON.stringify({ slug, goal: 'old-goal', status: 'active', created_at: '2026-01-01T00:00:00+00:00' }))
  await writeFile(join(projectDir, 'goal.md'), '# 项目目标\n\nold-goal\n')
  await writeFile(join(projectDir, 'events.jsonl'), '')
  await writeFile(join(projectDir, 'decisions.json'), JSON.stringify({ decisions: [] }))
  if (initialized) {
    await mkdir(join(root, '.agent-team-manager'), { recursive: true })
    await writeFile(join(root, '.agent-team-manager', 'workspace.json'), JSON.stringify({ schemaVersion: 1, enabledAt: new Date().toISOString(), requestId: randomUUID() }))
  }
  return root
}

function makeHost({ rows, controlRoot, features, python = PYTHON }) {
  const routes = new Map()
  const map = new Map(rows.map(r => [r.id, r]))
  const headerFor = id => { const row = rows.find(r => (r.sessionIds ?? []).includes(id)); return row ? { cwd: row.path, title: row.title } : null }
  const ctx = {
    connection: { fetch: { register: r => routes.set(r.path, r) } },
    workspaceRegistry: { get: id => map.get(id), list: () => [...map.values()], _map: map },
    sessions: { get: id => { const h = headerFor(id); return h ? { header: h, snapshotEvents: () => [] } : undefined } },
    sessionPersistence: { stat: async id => { const h = headerFor(id); return h ? { header: h } : null } },
    subagents: {
      listDescendants: async rootId => { const row = rows.find(r => (r.sessionIds ?? []).includes(rootId)); return row ? [{ kind: 'child', id: 'child-' + row.id, parentId: rootId, mode: 'continuable', label: 'W', activity: 'inactive' }] : [] },
      prompt: async () => ({ messageId: 'msg-1' }), interruptByParent: () => {},
    },
    sessionController: { inspect: async id => ({ meta: { id } }), prompt: async () => ({ messageId: 'msg-1' }) },
    logger: { warn: () => {} },
    on: () => () => {},
  }
  apply(ctx, { workspaceRoot: controlRoot, python, ...(features ? { features } : {}) })
  const route = routes.get('/api/agent-team')
  const post = async body => { const response = await route.fetch(new Request('http://test/api/agent-team', { method: 'POST', body: JSON.stringify(body) })); return { status: response.status, body: await response.json() } }
  return { ctx, registry: ctx.workspaceRegistry, post }
}

// Register the old root in p0 (the pre-existing stable-identity authority), so the
// migration ADOPTS those identities instead of minting new ones (c1 §1.4).
async function seedP0(root, workspaceId) {
  const store = p0Store({ root, python: PYTHON })
  const bootstrap = { contractVersion: 1, workspaceId, workspaceKey: null, missionIdentity: null }
  const read = await store.request('p0-read', bootstrap)
  assert.equal(read.ok, true, JSON.stringify(read))
  const bound = await store.request('p0-bind', { ...bootstrap, mode: 'register', requestId: randomUUID(), expectedRevision: 0, candidateHash: read.data.bindingCandidateHash, attestation: { label: 'fixture', statement: '旧数据登记' }, previousWorkspaceKey: null, targetSlug: null })
  assert.equal(bound.ok, true, JSON.stringify(bound))
}

// Old single-root data: acceptance history, a reserved command, an outcome record,
// an org.json (v2), global roots bindings and a cross-commander message.
async function seedOldData(root, workspaceId) {
  await seedP0(root, workspaceId)
  const manager = managerStore(root)
  await manager.recordTaskAcceptance({ workspaceId, slug: 'legacy', taskId: 'T-1', submissionKey: 'sk-1', decision: 'accepted', note: 'old acceptance', requestId: 'acc-1', confirmed: true })
  await manager.reserve({ workspaceId, requestId: 'cmd-1', fingerprint: 'fp-1', action: 'provide-context', target: {}, text: 'old command' })
  const outcomes = createCommandOutcomes({ root })
  outcomes.register({ workspaceId, requestId: 'cmd-1', childSessionId: 'child-old', parentSessionId: 'root-old', textHash: 'h' })
  await outcomes.flush(); outcomes.close()
  await writeFile(join(root, '.agent-team-manager', 'org.json'), JSON.stringify({ version: 2, overallCommander: null, projects: {}, history: [], requests: {}, dispatches: {} }))
  const roots = createSessionRootStore({ root })
  roots.reserve({ actor: 'fixture', operationId: 'op-overall', fingerprint: 'fp-o', action: 'bind', input: { mode: 'existing' } })
  roots.bind('fixture', 'op-overall', { slot: 'overall-commander', workspaceId, sessionId: 'root-old', expectedRevision: 0, modelState: 'ready' })
  roots.close()
  const messages = createCommandMessageStore({ root })
  messages.create({ idempotencyKey: 'idem-1', content: 'old message', senderSessionId: 'root-old', recipientSessionId: 'root-other', senderRole: 'overall-commander', recipientRole: 'project-commander', senderWorkspaceId: workspaceId, recipientWorkspaceId: 'ws-other', kind: 'notice' })
  messages.close()
}

// Byte-identity list for the migration invariant. outcomes.json is excluded on
// purpose: opening a context refreshes its subscription metadata (pre-existing
// 005 behaviour); its RECORDS are asserted preserved separately below.
const oldStoreFiles = root => [
  '.agent-team-manager/management.json', '.agent-team-manager/org.json',
  '.agent-team-session-roots/roots.sqlite3', '.agent-team-command-messages/messages.sqlite3',
  'projects/legacy/project.json', 'projects/legacy/tasks.json', 'projects/legacy/goal.md', 'projects/legacy/events.jsonl',
]

test('INIT-01: pure reads create nothing; enable builds one structure and replays idempotently', async () => {
  const rootA = await trackerRoot('init-a-')
  const rootB = await mkdtemp(join(tmpdir(), 'init-b-'))
  const control = await mkdtemp(join(tmpdir(), 'init-control-'))
  const rows = [{ id: 'ws-a', title: 'A', path: rootA, sessionIds: ['root-a'] }, { id: 'ws-b', title: 'B', path: rootB, sessionIds: [] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    // Pure reads on the empty root B: zero files, zero directories, zero WAL.
    for (const action of ['workspace-status', 'snapshot', 'observe']) {
      const result = await host.post({ action, workspaceId: 'ws-b' })
      assert.equal(result.status, 200, JSON.stringify(result.body))
      assert.deepEqual(readdirSync(rootB), [], `${action} must not create files`)
    }
    assert.equal((await host.post({ action: 'overview' })).status, 200)
    assert.deepEqual(readdirSync(rootB), [], 'overview must not create files in B')
    const status = await host.post({ action: 'workspace-status', workspaceId: 'ws-b' })
    assert.equal(status.body.workspace.initialized, false)
    assert.equal(status.body.workspace.registered, true)
    assert.equal(status.body.workspace.writable, true)

    // confirmed gate, then the real enable.
    assert.equal((await host.post({ action: 'workspace-enable', workspaceId: 'ws-b', requestId: 'en-1' })).body.code, 'CONFIRM_REQUIRED')
    assert.deepEqual(readdirSync(rootB), [])
    const enabled = await host.post({ action: 'workspace-enable', workspaceId: 'ws-b', requestId: 'en-1', confirmed: true })
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body))
    assert.equal(enabled.body.replayed, false)
    assert.equal(enabled.body.workspace.initialized, true)
    assert.equal(enabled.body.workspace.trackerVersion, VERSION)
    for (const rel of ['agent_team.py', 'teams/teams.yaml', 'projects', '.agent-team-manager/workspace.json', 'projects/workbench-v10/mappings.json']) {
      assert.ok(existsSync(join(rootB, rel)), `enable must create ${rel}`)
    }
    assert.equal(sha(join(rootB, 'agent_team.py')), sha(join(REPO, 'agent_team.py')), 'tracker comes from the bundled template')
    const markerBytes = sha(join(rootB, '.agent-team-manager', 'workspace.json'))
    const mappingBytes = sha(join(rootB, 'projects/workbench-v10/mappings.json'))

    // Repeated submits: same requestId replays; another requestId is a no-op receipt.
    const replay = await host.post({ action: 'workspace-enable', workspaceId: 'ws-b', requestId: 'en-1', confirmed: true })
    assert.equal(replay.status, 200)
    assert.equal(replay.body.replayed, true)
    assert.equal(sha(join(rootB, '.agent-team-manager', 'workspace.json')), markerBytes, 'replay never rewrites the marker')
    assert.equal(sha(join(rootB, 'projects/workbench-v10/mappings.json')), mappingBytes)
    const other = await host.post({ action: 'workspace-enable', workspaceId: 'ws-b', requestId: 'en-2', confirmed: true })
    assert.equal(other.status, 200)
    assert.equal(other.body.replayed, true)
    assert.equal(other.body.workspace.requestId, 'en-1', 'no second structure / no marker rewrite')
    // Same requestId with a different payload is a conflict.
    const conflict = await host.post({ action: 'workspace-enable', workspaceId: 'ws-b', requestId: 'en-1', confirmed: true, profileId: 'other' })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.code, 'REQUEST_ID_CONFLICT')

    // The enabled root really runs the tracker: create a project through the bridge.
    const snap = await host.post({ action: 'snapshot', workspaceId: 'ws-b' })
    assert.equal(snap.body.initialized, true)
    assert.deepEqual(snap.body.projects, [])
    const created = await host.post({ action: 'command', workspaceId: 'ws-b', argv: ['create-project', '演示目标', '--slug', 'demo'] })
    assert.equal(created.status, 200, JSON.stringify(created.body))
    const snap2 = await host.post({ action: 'snapshot', workspaceId: 'ws-b' })
    assert.ok(snap2.body.projects.some(p => p.slug === 'demo'))

    // Global index: one entry per canonical root, no task content copied.
    const index = JSON.parse(await readFile(join(control, '.agent-team-manager', 'workspaces.json'), 'utf8'))
    assert.equal(index.workspaces.length, 2)
    const entryB = index.workspaces.find(w => w.workspaceId === 'ws-b')
    assert.equal(entryB.initialized, true)
    assert.ok(!('tasks' in entryB) && !('projects' in entryB), 'index never copies task content')
  } finally {
    await rm(rootA, { recursive: true, force: true }); await rm(rootB, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('INIT-01: a failed enable is checkpointed and retryable; root A is never polluted; missing python is explicit', async () => {
  const rootA = await trackerRoot('initfail-a-')
  const rootC = await mkdtemp(join(tmpdir(), 'initfail-c-'))
  const control = await mkdtemp(join(tmpdir(), 'initfail-control-'))
  await mkdir(join(rootC, 'projects', 'workbench-v10'), { recursive: true })
  await writeFile(join(rootC, 'projects', 'workbench-v10', 'mappings.json'), '{corrupt')
  const rows = [{ id: 'ws-a', title: 'A', path: rootA, sessionIds: ['root-a'] }, { id: 'ws-c', title: 'C', path: rootC, sessionIds: [] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  const aFiles = readdirSync(rootA).sort()
  const aHashes = aFiles.filter(f => statSync(join(rootA, f)).isFile()).map(f => [f, sha(join(rootA, f))])
  try {
    const failed = await host.post({ action: 'workspace-enable', workspaceId: 'ws-c', requestId: 'en-c', confirmed: true })
    assert.equal(failed.status, 409, JSON.stringify(failed.body))
    assert.equal(failed.body.code, 'MAPPING_CORRUPT')
    const checkpoint = JSON.parse(await readFile(join(rootC, '.agent-team-manager', 'migrations', 'enable-en-c', 'checkpoint.json'), 'utf8'))
    assert.equal(checkpoint.stage, 'failed')
    assert.equal(checkpoint.error.code, 'MAPPING_CORRUPT')
    assert.ok(!existsSync(join(rootC, '.agent-team-manager', 'workspace.json')), 'failure leaves the root uninitialized')
    // Write gate stays closed server-side (no UI involved).
    const gated = await host.post({ action: 'command', workspaceId: 'ws-c', argv: ['create-project', 'x', '--slug', 'x'] })
    assert.equal(gated.status, 409)
    assert.equal(gated.body.code, 'WORKSPACE_NOT_INITIALIZED')
    // A is untouched by C's failure.
    assert.deepEqual(readdirSync(rootA).sort(), aFiles)
    for (const [f, hash] of aHashes) assert.equal(sha(join(rootA, f)), hash, `A/${f} must be unchanged`)

    // Repair and retry with the SAME requestId: resumes, no second structure.
    await rm(join(rootC, 'projects', 'workbench-v10'), { recursive: true })
    const retried = await host.post({ action: 'workspace-enable', workspaceId: 'ws-c', requestId: 'en-c', confirmed: true })
    assert.equal(retried.status, 200, JSON.stringify(retried.body))
    assert.equal(readdirSync(join(rootC, '.agent-team-manager')).filter(f => f === 'workspace.json').length, 1)
    const done = JSON.parse(await readFile(join(rootC, '.agent-team-manager', 'migrations', 'enable-en-c', 'checkpoint.json'), 'utf8'))
    assert.equal(done.stage, 'completed')

    // Missing python: explicit PYTHON_UNAVAILABLE, zero writes, never the control root.
    const empty = await mkdtemp(join(tmpdir(), 'initfail-nopy-'))
    const noPy = makeHost({ rows: [{ id: 'ws-nopy', title: 'N', path: empty, sessionIds: [] }], controlRoot: control, features: MULTI, python: '' })
    const denied = await noPy.post({ action: 'workspace-enable', workspaceId: 'ws-nopy', requestId: 'en-nopy', confirmed: true })
    assert.equal(denied.status, 503)
    assert.equal(denied.body.code, 'PYTHON_UNAVAILABLE')
    assert.deepEqual(readdirSync(empty), [])
    await rm(empty, { recursive: true, force: true })
  } finally {
    await rm(rootA, { recursive: true, force: true }); await rm(rootC, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('MIG-01: upgrade keeps old identities/acceptances/messages; roots stays the single global authority', async () => {
  const rootA = await trackerRoot('mig1-a-')   // control root IS the old single root
  await seedOldData(rootA, 'ws-a')
  const rows = [{ id: 'ws-a', title: 'A', path: rootA, sessionIds: ['root-old'] }]
  const host = makeHost({ rows, controlRoot: rootA, features: MULTI })
  const before = Object.fromEntries(oldStoreFiles(rootA).map(rel => [rel, sha(join(rootA, rel))]))
  try {
    const preview = await host.post({ action: 'workspace-migration-preview', workspaceId: 'ws-a', migrationId: 'mig-1' })
    assert.equal(preview.status, 200, JSON.stringify(preview.body))
    assert.equal(preview.body.dryRun, true)
    const ledger = preview.body.ownership.find(o => o.kind === 'ledger' && o.slug === 'legacy')
    assert.ok(ledger, 'ownership lists the old ledger')
    assert.equal(ledger.counts.tasks, 1)
    const manager = preview.body.ownership.find(o => o.kind === 'manager')
    assert.equal(manager.counts.taskAcceptances, 1)
    assert.ok(preview.body.conflicts.some(c => c.kind === 'IDENTITY_MISSING' && c.slug === 'legacy'))
    for (const [rel, hash] of Object.entries(before)) assert.equal(sha(join(rootA, rel)), hash, `dry-run must not change ${rel}`)

    const exported = await host.post({ action: 'workspace-migration-export', workspaceId: 'ws-a', migrationId: 'mig-1' })
    assert.equal(exported.status, 200, JSON.stringify(exported.body))
    const rootsObject = exported.body.objects.find(o => o.kind === 'roots')
    assert.equal(rootsObject.schemaVersion, 2)
    assert.equal(rootsObject.counts.bindings, 1)
    assert.equal(rootsObject.counts.slot_revisions, 1)
    const messagesObject = exported.body.objects.find(o => o.kind === 'messages')
    assert.equal(messagesObject.schemaVersion, 2)
    assert.equal(messagesObject.counts.messages, 1)
    assert.ok(existsSync(join(exported.body.exportDir, '.agent-team-session-roots', 'roots.sqlite3')), 'rollback backup copy exists')

    const applied = await host.post({ action: 'workspace-migration-apply', workspaceId: 'ws-a', migrationId: 'mig-1', confirmed: true })
    assert.equal(applied.status, 200, JSON.stringify(applied.body))
    assert.equal(applied.body.verification.identityPreserved, true)
    assert.equal(applied.body.verification.added + applied.body.verification.adopted, 1, 'the old ledger mission is adopted once')
    assert.equal(applied.body.verification.adopted, 1, 'p0-registered identity is ADOPTED, not regenerated')
    // Old stores are byte-identical: no re-key, no overwrite, no bulk move.
    for (const [rel, hash] of Object.entries(before)) assert.equal(sha(join(rootA, rel)), hash, `apply must not change ${rel}`)
    const mapping = JSON.parse(await readFile(join(rootA, 'projects/workbench-v10/mappings.json'), 'utf8'))
    assert.ok(mapping.missions.some(m => m.legacySlug === 'legacy'))
    const acceptances = await managerStore(rootA).taskAcceptances('ws-a', 'legacy')
    assert.equal(acceptances.length, 1)
    assert.equal(acceptances[0].note, 'old acceptance')
    // Outcome RECORDS survive (subscription metadata may refresh on open).
    const outcomesDisk = JSON.parse(await readFile(join(rootA, '.agent-team-manager', 'outcomes.json'), 'utf8'))
    const outcomeRecords = Object.values(outcomesDisk.records)
    assert.equal(outcomeRecords.length, 1)
    assert.equal(outcomeRecords[0].requestId, 'cmd-1')
    assert.equal(outcomeRecords[0].childSessionId, 'child-old')

    // Re-apply is idempotent: mapping bytes identical, replayed receipt.
    const mappingHash = sha(join(rootA, 'projects/workbench-v10/mappings.json'))
    const again = await host.post({ action: 'workspace-migration-apply', workspaceId: 'ws-a', migrationId: 'mig-1', confirmed: true })
    assert.equal(again.status, 200)
    assert.equal(again.body.replayed, true)
    assert.equal(sha(join(rootA, 'projects/workbench-v10/mappings.json')), mappingHash)

    // roots authority intact: overall scope='*' unique, session occupation unique.
    const roots = createSessionRootStore({ root: rootA })
    try {
      const bindings = roots.listBindings()
      assert.equal(bindings.length, 1)
      assert.equal(bindings[0].scope, '*')
      roots.reserve({ actor: 'fixture', operationId: 'op-2', fingerprint: 'fp-2', action: 'bind', input: {} })
      assert.throws(() => roots.bind('fixture', 'op-2', { slot: 'overall-commander', workspaceId: 'ws-a', sessionId: 'root-new', expectedRevision: 0, modelState: 'ready' }), e => e.code === 'BINDING_STALE')
      roots.reserve({ actor: 'fixture', operationId: 'op-3', fingerprint: 'fp-3', action: 'bind', input: {} })
      assert.throws(() => roots.bind('fixture', 'op-3', { slot: 'project-commander', workspaceId: 'ws-a', sessionId: 'root-old', expectedRevision: 0, modelState: 'ready' }), e => e.code === 'SESSION_ALREADY_BOUND')
    } finally { roots.close() }
  } finally {
    await rm(rootA, { recursive: true, force: true })
  }
})

test('MIG-01: the org-absent fixture migrates without fabricating org.json', async () => {
  const rootD = await trackerRoot('mig1-noorg-')
  await seedP0(rootD, 'ws-d')
  const control = await mkdtemp(join(tmpdir(), 'mig1-noorg-control-'))
  const rows = [{ id: 'ws-d', title: 'D', path: rootD, sessionIds: [] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    assert.ok(!existsSync(join(rootD, '.agent-team-manager', 'org.json')))
    const preview = await host.post({ action: 'workspace-migration-preview', workspaceId: 'ws-d', migrationId: 'mig-noorg' })
    assert.equal(preview.status, 200)
    assert.equal(preview.body.ownership.find(o => o.kind === 'org').exists, false)
    const applied = await host.post({ action: 'workspace-migration-apply', workspaceId: 'ws-d', migrationId: 'mig-noorg', confirmed: true })
    assert.equal(applied.status, 200, JSON.stringify(applied.body))
    assert.ok(!existsSync(join(rootD, '.agent-team-manager', 'org.json')), 'org.json is never fabricated')
    assert.ok(existsSync(join(rootD, 'projects/workbench-v10/mappings.json')))
  } finally {
    await rm(rootD, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('MIG-02: failed apply is locatable by checkpoint; old snapshots never overwrite new writes (isolated drill)', async () => {
  const rootD = await trackerRoot('mig2-d-', { initialized: false })   // tracker present, NOT enabled
  const control = await mkdtemp(join(tmpdir(), 'mig2-control-'))
  await seedP0(rootD, 'ws-d')
  await managerStore(rootD).recordTaskAcceptance({ workspaceId: 'ws-d', slug: 'legacy', taskId: 'T-1', submissionKey: 'sk', decision: 'accepted', note: 'keep', requestId: 'acc-d', confirmed: true })
  const rows = [{ id: 'ws-d', title: 'D', path: rootD, sessionIds: [] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    await host.post({ action: 'workspace-migration-preview', workspaceId: 'ws-d', migrationId: 'mig-2' })
    const exported = await host.post({ action: 'workspace-migration-export', workspaceId: 'ws-d', migrationId: 'mig-2' })
    assert.equal(exported.status, 200)
    const baselineManager = exported.body.objects.find(o => o.kind === 'manager').sha256

    // Simulated failure: corrupt mapping makes apply refuse; checkpoint locates it.
    await mkdir(join(rootD, 'projects', 'workbench-v10'), { recursive: true })
    await writeFile(join(rootD, 'projects', 'workbench-v10', 'mappings.json'), '{broken')
    const failed = await host.post({ action: 'workspace-migration-apply', workspaceId: 'ws-d', migrationId: 'mig-2', confirmed: true })
    assert.equal(failed.status, 409)
    const checkpoint = JSON.parse(await readFile(join(rootD, '.agent-team-manager', 'migrations', 'mig-2', 'checkpoint.json'), 'utf8'))
    assert.equal(checkpoint.stage, 'failed')
    assert.equal(checkpoint.error.code, 'MAPPING_CORRUPT')
    // Write gate closed while uninitialized.
    assert.equal((await host.post({ action: 'context-save', workspaceId: 'ws-d', context: { goal: 'x' } })).body.code, 'WORKSPACE_NOT_INITIALIZED')
    await rm(join(rootD, 'projects', 'workbench-v10'), { recursive: true })
    const retried = await host.post({ action: 'workspace-migration-apply', workspaceId: 'ws-d', migrationId: 'mig-2', confirmed: true })
    assert.equal(retried.status, 200, JSON.stringify(retried.body))

    // New write AFTER migration.
    assert.equal((await host.post({ action: 'context-save', workspaceId: 'ws-d', context: { goal: 'new-goal' } })).status, 200)
    const liveManagerHash = sha(join(rootD, '.agent-team-manager', 'management.json'))
    assert.notEqual(liveManagerHash, baselineManager)

    // Rollback assessment refuses a direct old-snapshot overwrite (c3 §3.4 rule 2).
    const assessment = assessRestore({ exportDir: exported.body.exportDir, targetRoot: rootD })
    assert.equal(assessment.canDirectRestore, false)
    const managerEntry = assessment.entries.find(e => e.rel === '.agent-team-manager/management.json')
    assert.equal(managerEntry.status, 'changed')
    assert.equal(managerEntry.directRestoreAllowed, false)
    assert.ok(assessment.entries.find(e => e.rel === 'projects/legacy/tasks.json').status === 'unchanged')

    // Incremental export captures the new writes; the old baseline stays intact.
    const incremental = await host.post({ action: 'workspace-migration-export', workspaceId: 'ws-d', migrationId: 'mig-3' })
    assert.equal(incremental.status, 200)
    assert.notEqual(incremental.body.objects.find(o => o.kind === 'manager').sha256, baselineManager)
    assert.equal(sha(join(exported.body.exportDir, '.agent-team-manager', 'management.json')), baselineManager, 'old export preserved')

    // Data-rollback drill on an ISOLATED COPY: restoring the baseline there matches
    // hashes, while the live root keeps its new writes (never overwritten).
    const copy = await mkdtemp(join(tmpdir(), 'mig2-restore-copy-'))
    const manifest = JSON.parse(await readFile(join(exported.body.exportDir, 'manifest.json'), 'utf8'))
    for (const object of manifest.objects) {
      if (!object.exists) continue
      const rels = object.kind === 'ledger' ? object.files.map(f => f.rel) : [object.rel]
      for (const rel of rels) {
        await mkdir(join(copy, rel, '..'), { recursive: true })
        await cp(join(exported.body.exportDir, rel), join(copy, rel))
      }
    }
    const copyAssessment = assessRestore({ exportDir: exported.body.exportDir, targetRoot: copy })
    assert.equal(copyAssessment.canDirectRestore, true, 'baseline restores cleanly onto an isolated copy')
    assert.equal(sha(join(rootD, '.agent-team-manager', 'management.json')), liveManagerHash, 'live root keeps new writes')
    assert.equal((await host.post({ action: 'context', workspaceId: 'ws-d' })).body.context.goal, 'new-goal')
    await rm(copy, { recursive: true, force: true })

    // Code-rollback drill (separate from data rollback): default flags restore the
    // single-root behaviour on the SAME data, without touching any store.
    const legacyHost = makeHost({ rows, controlRoot: rootD })   // multiWorkspaceLedger defaults false
    const snap = await legacyHost.post({ action: 'snapshot', workspaceId: 'ws-d' })
    assert.equal(snap.status, 200)
    assert.ok(snap.body.projects.some(p => p.slug === 'legacy'), 'single-root tracker snapshot restored')
    assert.equal(snap.body.initialized, undefined, 'legacy snapshot shape restored')
    assert.equal((await legacyHost.post({ action: 'context', workspaceId: 'ws-d' })).body.context.goal, 'new-goal', 'data rollback NOT performed by code rollback')
  } finally {
    await rm(rootD, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('CTX-03 (006): equivalent roots merge in the index; symlinks and fs failures keep real codes', async () => {
  const rootB = await mkdtemp(join(tmpdir(), 'ctx03-006-b-'))
  const control = await mkdtemp(join(tmpdir(), 'ctx03-006-control-'))
  const canonical = await realpath(rootB)
  const rows = [{ id: 'ws-b', title: 'B', path: rootB, sessionIds: [] }]
  let caseEquivalent = false
  if (process.platform === 'win32') {
    const upper = rootB.toUpperCase()
    const upperReal = await realpath(upper).catch(() => null)
    if (upperReal && upperReal.toLowerCase() === canonical.toLowerCase()) { rows.push({ id: 'ws-b-upper', title: 'BU', path: upper, sessionIds: [] }); caseEquivalent = true }
  }
  const outside = await mkdtemp(join(tmpdir(), 'ctx03-006-out-'))
  const rootE = await mkdtemp(join(tmpdir(), 'ctx03-006-e-'))
  const rootF = await mkdtemp(join(tmpdir(), 'ctx03-006-f-'))
  let linkedProjects = false, linkedChild = false
  try { await symlink(outside, join(rootE, 'projects'), 'junction'); linkedProjects = existsSync(join(rootE, 'projects')) } catch { linkedProjects = false }
  await mkdir(join(rootF, 'projects', 'real'), { recursive: true })
  try { await symlink(outside, join(rootF, 'projects', 'evil'), 'junction'); linkedChild = existsSync(join(rootF, 'projects', 'evil')) } catch { linkedChild = false }
  rows.push({ id: 'ws-missing', title: 'M', path: join(control, 'no-such-root'), sessionIds: [] })
  if (linkedProjects) rows.push({ id: 'ws-e', title: 'E', path: rootE, sessionIds: [] })
  if (linkedChild) rows.push({ id: 'ws-f', title: 'F', path: rootF, sessionIds: [] })
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    const enabled = await host.post({ action: 'workspace-enable', workspaceId: 'ws-b', requestId: 'en-b', confirmed: true })
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body))
    if (caseEquivalent) {
      const viaUpper = await host.post({ action: 'workspace-enable', workspaceId: 'ws-b-upper', requestId: 'en-b-upper', confirmed: true })
      assert.equal(viaUpper.status, 200)
      assert.equal(viaUpper.body.replayed, true, 'equivalent root is already enabled — no second structure')
      const index = JSON.parse(await readFile(join(control, '.agent-team-manager', 'workspaces.json'), 'utf8'))
      const bEntries = index.workspaces.filter(w => w.canonicalRoot.toLowerCase() === canonical.toLowerCase())
      assert.equal(bEntries.length, 1, 'equivalent roots are never double-registered')
      assert.ok(bEntries[0].workspaceIds.includes('ws-b-upper'), 'alias ID recorded on the merged entry')
    }
    if (linkedProjects) {
      const denied = await host.post({ action: 'workspace-enable', workspaceId: 'ws-e', requestId: 'en-e', confirmed: true })
      assert.equal(denied.status, 403)
      assert.equal(denied.body.code, 'PATH_FORBIDDEN')
    }
    if (linkedChild) {
      const preview = await host.post({ action: 'workspace-migration-preview', workspaceId: 'ws-f', migrationId: 'mig-f' })
      assert.equal(preview.status, 200)
      assert.ok(preview.body.conflicts.some(c => c.kind === 'PATH_FORBIDDEN'), 'dry-run lists the path violation')
      const denied = await host.post({ action: 'workspace-migration-apply', workspaceId: 'ws-f', migrationId: 'mig-f', confirmed: true })
      assert.equal(denied.status, 403)
      assert.equal(denied.body.code, 'PATH_FORBIDDEN', 'apply never writes a violating root as an identity')
    }
    const missing = await host.post({ action: 'workspace-enable', workspaceId: 'ws-missing', requestId: 'en-m', confirmed: true })
    assert.equal(missing.status, 403)
    assert.match(missing.body.code, /^WORKSPACE_FORBIDDEN:/, 'fs failure keeps the underlying code')
  } finally {
    await rm(rootB, { recursive: true, force: true }); await rm(rootE, { recursive: true, force: true }); await rm(rootF, { recursive: true, force: true })
    await rm(outside, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('AUTH-01 (006): enable creates no second role authority; write gates are server-side', async () => {
  const rootA = await trackerRoot('auth-a-')
  await seedOldData(rootA, 'ws-a')
  const rootB = await mkdtemp(join(tmpdir(), 'auth-b-'))
  const rootC = await trackerRoot('auth-c-', { initialized: false })   // tracker present, no enable marker
  const control = await mkdtemp(join(tmpdir(), 'auth-control-'))
  const rootsHash = sha(join(rootA, '.agent-team-session-roots', 'roots.sqlite3'))
  const rows = [{ id: 'ws-a', title: 'A', path: rootA, sessionIds: ['root-old'] }, { id: 'ws-b', title: 'B', path: rootB, sessionIds: [] }, { id: 'ws-c', title: 'C', path: rootC, sessionIds: [] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    // Uninitialized root WITH tracker: write gates refuse WORKSPACE_NOT_INITIALIZED.
    assert.equal((await host.post({ action: 'context-save', workspaceId: 'ws-c', context: { goal: 'x' } })).body.code, 'WORKSPACE_NOT_INITIALIZED')
    assert.equal((await host.post({ action: 'attention', workspaceId: 'ws-c', operation: 'create', kind: 'decision', title: 't', detail: 'd' })).body.code, 'WORKSPACE_NOT_INITIALIZED')
    assert.equal((await host.post({ action: 'command', workspaceId: 'ws-c', argv: ['create-project', 'x', '--slug', 'x'] })).body.code, 'WORKSPACE_NOT_INITIALIZED')
    // Empty root (no tracker): the capability gate reports TRACKER_ABSENT.
    const command = await host.post({ action: 'command', workspaceId: 'ws-b', argv: ['create-project', 'x', '--slug', 'x'] })
    assert.equal(command.body.code, 'CAPABILITY_UNAVAILABLE')
    assert.equal(command.body.reasons.ledgerRead, 'TRACKER_ABSENT')
    // Forged ID and directory fields are refused.
    assert.equal((await host.post({ action: 'workspace-enable', workspaceId: 'forged', requestId: 'r', confirmed: true })).body.code, 'WORKSPACE_FORBIDDEN')
    assert.equal((await host.post({ action: 'workspace-enable', workspaceId: 'ws-b', requestId: 'r', confirmed: true, root: control })).body.code, 'UNKNOWN_FIELD')

    const enabled = await host.post({ action: 'workspace-enable', workspaceId: 'ws-b', requestId: 'en-b', confirmed: true })
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body))
    assert.ok(!existsSync(join(rootB, '.agent-team-session-roots')), 'no per-root roots authority is ever created')
    assert.ok(!existsSync(join(rootB, '.agent-team-command-messages')), 'messages stay global')
    // The old global roots authority is byte-identical after enable.
    assert.equal(sha(join(rootA, '.agent-team-session-roots', 'roots.sqlite3')), rootsHash)
    const roots = createSessionRootStore({ root: rootA, readOnly: true })
    try {
      const bindings = roots.listBindings()
      assert.equal(bindings.length, 1)
      assert.equal(bindings[0].slot, 'overall-commander')
      assert.equal(bindings[0].scope, '*')
    } finally { roots.close() }
  } finally {
    await rm(rootA, { recursive: true, force: true }); await rm(rootB, { recursive: true, force: true }); await rm(rootC, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('global index failure is rebuildable from the registry and local markers', async () => {
  const rootA = await trackerRoot('rebuild-a-')
  const control = await mkdtemp(join(tmpdir(), 'rebuild-control-'))
  const rows = [{ id: 'ws-a', title: 'A', path: rootA, sessionIds: [] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    const enabled = await host.post({ action: 'workspace-enable', workspaceId: 'ws-a', requestId: 'en-a', confirmed: true })
    assert.equal(enabled.status, 200)
    // Corrupt the index: status reports the fact without writing (pure read).
    const indexPath = join(control, '.agent-team-manager', 'workspaces.json')
    await writeFile(indexPath, '{corrupt')
    const status = await host.post({ action: 'workspace-status', workspaceId: 'ws-a' })
    assert.equal(status.status, 200)
    assert.equal(status.body.indexAvailable, false)
    assert.equal(await readFile(indexPath, 'utf8'), '{corrupt', 'status never rebuilds (zero write)')
    // The next write-path touch (enable replay) rebuilds from registry + markers.
    const replay = await host.post({ action: 'workspace-enable', workspaceId: 'ws-a', requestId: 'en-a', confirmed: true })
    assert.equal(replay.status, 200)
    assert.equal(replay.body.replayed, true)
    const rebuilt = JSON.parse(await readFile(indexPath, 'utf8'))
    const entry = rebuilt.workspaces.find(w => w.workspaceId === 'ws-a')
    assert.ok(entry, 'registry + local marker rebuild the entry')
    assert.equal(entry.initialized, true)
    assert.ok(entry.projectId === null || typeof entry.projectId === 'string')
    const after = await host.post({ action: 'workspace-status', workspaceId: 'ws-a' })
    assert.equal(after.body.indexAvailable, true)
  } finally {
    await rm(rootA, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})
