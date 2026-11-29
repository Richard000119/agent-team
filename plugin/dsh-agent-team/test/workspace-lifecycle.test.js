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
import { withIdentityCommitLock, IDENTITY_COMMIT_LOCK_DIRECTORY } from '../src/identity-commit-lock.js'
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

test('portable install enables a registered workspace with an independent control root', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'team-portable-'))
  const root = join(temp, 'registered workspace')
  const data = join(temp, 'user data')
  const control = join(data, 'dsh-agent-team')
  const envKey = process.platform === 'win32' ? 'LOCALAPPDATA' : 'XDG_DATA_HOME'
  const previous = process.env[envKey]
  process.env[envKey] = data
  try {
    await mkdir(root)
    const host = makeHost({ rows: [{ id: 'portable', path: root, sessionIds: [] }] })
    assert.deepEqual(readdirSync(root), [])
    const enabled = await host.post({ action: 'workspace-enable', workspaceId: 'portable', requestId: 'enable-portable', confirmed: true })
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body))
    assert.equal(existsSync(join(root, 'agent_team.py')), true)
    assert.equal(existsSync(join(control, '.agent-team-manager', 'workspaces.json')), true)
    assert.equal(existsSync(join(root, '.agent-team-manager', 'workspaces.json')), false)
    const snapshot = await host.post({ action: 'snapshot', workspaceId: 'portable' })
    assert.equal(snapshot.status, 200, JSON.stringify(snapshot.body))
  } finally {
    if (previous === undefined) delete process.env[envKey]
    else process.env[envKey] = previous
    await rm(temp, { recursive: true, force: true })
  }
})

test('rc2: real lifecycle routes require explicit slug decisions, reject drift, and resume registration', async () => {
  const root = await trackerRoot('rc2-identity-', { initialized: false })
  const control = await mkdtemp(join(tmpdir(), 'rc2-identity-control-'))
  const host = makeHost({ rows: [{ id: 'ws-rc2', path: root, sessionIds: [] }], controlRoot: control, features: MULTI })
  try {
    await seedP0(root, 'ws-rc2')
    assert.equal((await host.post({ action: 'workspace-enable', workspaceId: 'ws-rc2', requestId: 'initial', confirmed: true })).status, 200)
    const dir = join(root, 'projects', 'new-one')
    await cp(join(root, 'projects', 'legacy'), dir, { recursive: true })
    const meta = JSON.parse(await readFile(join(dir, 'project.json'), 'utf8'))
    meta.slug = 'new-one'
    await writeFile(join(dir, 'project.json'), JSON.stringify(meta))
    const bytes = sha(join(dir, 'tasks.json'))
    const preview = () => host.post({ action: 'workspace-migration-preview', workspaceId: 'ws-rc2', migrationId: 'register' })
    const beforeControl = readdirSync(join(control, '.agent-team-manager')).sort()
    let pre = await preview()
    assert.equal(pre.status, 200, JSON.stringify(pre.body))
    assert.deepEqual(readdirSync(join(control, '.agent-team-manager')).sort(), beforeControl, 'preview writes no control log')
    assert.deepEqual(pre.body.identityRegistration.candidates.map(r => r.legacySlug), ['new-one'])
    const submit = (id, decision) => host.post({ action: 'workspace-migration-apply', workspaceId: 'ws-rc2', migrationId: id, confirmed: true, ...(decision ? { identityDecision: decision } : {}) })
    assert.equal((await submit('unconfirmed')).body.code, 'IMPORT_INCOMPLETE')
    const decision = { fingerprint: pre.body.identityRegistration.fingerprint, newProjectSlugs: ['new-one'] }
    assert.equal((await submit('duplicate', { ...decision, newProjectSlugs: ['new-one', 'new-one'] })).body.code, 'IDENTITY_DECISION_INVALID')
    assert.equal((await submit('unknown', { ...decision, newProjectSlugs: ['forged'] })).body.code, 'IDENTITY_DECISION_INVALID')
    assert.equal((await submit('existing', { ...decision, newProjectSlugs: ['legacy'] })).body.code, 'IDENTITY_DECISION_INVALID')
    assert.equal((await submit('forged', { ...decision, fingerprint: 'forged' })).body.code, 'OBSERVATION_CHANGED')
    await writeFile(join(dir, 'tasks.json'), '{"tasks":[],"note":"drift"}')
    assert.equal((await submit('drift', decision)).body.code, 'OBSERVATION_CHANGED')
    pre = await preview()
    const valid = { ...decision, fingerprint: pre.body.identityRegistration.fingerprint }
    const accepted = await submit('register', valid)
    assert.equal(accepted.status, 200, JSON.stringify(accepted.body))
    assert.equal(accepted.body.verification.added, 1)
    const mappingPath = join(root, 'projects/workbench-v10/mappings.json')
    const mappingHash = sha(mappingPath)
    const replay = await submit('register', valid)
    assert.equal(replay.status, 200, JSON.stringify(replay.body))
    assert.equal(replay.body.replayed, true)
    assert.equal(sha(mappingPath), mappingHash)
    assert.notEqual(sha(join(dir, 'tasks.json')), bytes, 'fixture drift was intentional')
    assert.equal(await readFile(join(dir, 'tasks.json'), 'utf8'), '{"tasks":[],"note":"drift"}', 'registration never edits tasks')
    const freshHost = makeHost({ rows: [{ id: 'ws-rc2', path: root, sessionIds: [] }], controlRoot: control, features: MULTI })
    const resumed = await freshHost.post({ action: 'workspace-migration-apply', workspaceId: 'ws-rc2', migrationId: 'register', confirmed: true, identityDecision: valid })
    assert.equal(resumed.status, 200, JSON.stringify(resumed.body))
    assert.equal(sha(mappingPath), mappingHash)
    // Restore the prepared-but-not-acknowledged checkpoint window and restart.
    const checkpointFile = join(root, '.agent-team-manager/migrations/register/checkpoint.json')
    const checkpoint = JSON.parse(await readFile(checkpointFile, 'utf8'))
    checkpoint.steps = checkpoint.steps.filter(step => step.step !== 'identity')
    checkpoint.stage = 'in-progress'
    await writeFile(checkpointFile, JSON.stringify(checkpoint))
    const interrupted = await freshHost.post({ action: 'workspace-migration-apply', workspaceId: 'ws-rc2', migrationId: 'register', confirmed: true, identityDecision: valid })
    assert.equal(interrupted.status, 200, JSON.stringify(interrupted.body))
    assert.equal(sha(mappingPath), mappingHash)
    // The enable route consumes the same read-only preflight contract.
    await rm(join(root, '.agent-team-manager/workspace.json'))
    await cp(dir, join(root, 'projects', 'enable-new'), { recursive: true })
    await writeFile(join(root, 'projects/enable-new/project.json'), JSON.stringify({ ...meta, slug: 'enable-new' }))
    const enablePre = await preview()
    const enableDecision = { fingerprint: enablePre.body.identityRegistration.fingerprint, newProjectSlugs: ['enable-new'] }
    const enabled = await freshHost.post({ action: 'workspace-enable', workspaceId: 'ws-rc2', requestId: 'explicit-enable', confirmed: true, identityDecision: enableDecision })
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body))
    const enabledReplay = await freshHost.post({ action: 'workspace-enable', workspaceId: 'ws-rc2', requestId: 'explicit-enable', confirmed: true, identityDecision: enableDecision })
    assert.equal(enabledReplay.status, 200, JSON.stringify(enabledReplay.body))
    // A p0 identity appearing after preview, even inactive, is not a new-project candidate.
    const blockedDir = join(root, 'projects', 'inactive-one')
    await cp(dir, blockedDir, { recursive: true })
    await writeFile(join(blockedDir, 'project.json'), JSON.stringify({ ...meta, slug: 'inactive-one' }))
    const candidate = await preview()
    const db = new DatabaseSync(join(root, '.agent-team-workbench-p0/p0.sqlite3'))
    try {
      const row = db.prepare("SELECT * FROM identities WHERE kind='mission' LIMIT 1").get()
      const keys = Object.keys(row)
      const copied = { ...row, locator: 'projects/inactive-one', entity_id: randomUUID(), active: 0 }
      db.prepare(`INSERT INTO identities (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(...keys.map(key => copied[key]))
    } finally { db.close() }
    const inactivePre = await preview()
    assert.equal(inactivePre.body.identityRegistration.candidates.length, 0)
    const inactive = await submit('inactive', { fingerprint: inactivePre.body.identityRegistration.fingerprint, newProjectSlugs: ['inactive-one'] })
    assert.equal(inactive.body.code, 'IDENTITY_DECISION_INVALID')
    const stale = await submit('inactive-stale', { fingerprint: candidate.body.identityRegistration.fingerprint, newProjectSlugs: ['inactive-one'] })
    assert.equal(stale.body.code, 'OBSERVATION_CHANGED')
  } finally {
    await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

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

test('INIT-01: a failed enable is checkpointed and retryable; root A is never polluted; empty python falls back', async () => {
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

    // Empty python: the resolver walks config -> DSH_PYTHON -> bundled runtime -> PATH
    // names, so an empty (or stale) configured value is no longer a hard failure on a
    // host that has an interpreter. The 503 PYTHON_UNAVAILABLE contract now belongs to
    // the resolver's unresolved branch ('' -> core.js:92), asserted with injected
    // candidates in test/python-resolver.test.js.
    const empty = await mkdtemp(join(tmpdir(), 'initfallback-nopy-'))
    const noPy = makeHost({ rows: [{ id: 'ws-nopy', title: 'N', path: empty, sessionIds: [] }], controlRoot: control, features: MULTI, python: '' })
    const fallback = await noPy.post({ action: 'workspace-enable', workspaceId: 'ws-nopy', requestId: 'en-nopy', confirmed: true })
    assert.equal(fallback.status, 200, JSON.stringify(fallback.body))
    assert.equal(fallback.body.workspace.initialized, true, 'an empty configured python falls back to a real interpreter')
    assert.ok(existsSync(join(empty, '.agent-team-manager', 'workspace.json')))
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
    await rm(rootA, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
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

test('rc2 recovery: committed mapping survives lost response/restart, exact replay only, external drift refuses', async () => {
  const root = await trackerRoot('rc2-recovery-', { initialized: false })
  const control = await mkdtemp(join(tmpdir(), 'rc2-recovery-control-'))
  const workspaceId = 'ws-recovery'
  const contexts = { resolveContext: async () => ({ workspaceId, canonicalRoot: root, initialized: existsSync(join(root, '.agent-team-manager/workspace.json')) }), invalidate() {} }
  let broken = false
  const registry = { list() { if (broken) throw Error('simulated index failure after identity commit / response lost'); return [{ id: workspaceId, path: root }] } }
  const fresh = () => createWorkspaceLifecycle({ contexts, registry, controlRoot: control })
  try {
    await seedP0(root, workspaceId)
    const lifecycle = fresh()
    const preview = await lifecycle.request({ action: 'workspace-migration-preview', workspaceId })
    const original = { action: 'workspace-enable', workspaceId, requestId: 'lost-response', confirmed: true, identityDecision: { fingerprint: preview.identityRegistration.fingerprint, newProjectSlugs: [] } }
    broken = true
    await assert.rejects(lifecycle.request(original), /simulated index failure/)
    broken = false
    const restarted = fresh()
    const checkpoint = join(root, '.agent-team-manager/migrations/enable-lost-response/checkpoint.json')
    const checkpointBefore = sha(checkpoint)
    const recovery = await restarted.request({ action: 'workspace-migration-preview', workspaceId, enableRequestId: original.requestId })
    assert.equal(recovery.recovery.safeReplay, true)
    assert.equal(recovery.recovery.identityCommitted, true)
    assert.deepEqual(recovery.recovery.payload, original)
    assert.notEqual(recovery.identityRegistration.fingerprint, original.identityDecision.fingerprint)
    assert.equal(sha(checkpoint), checkpointBefore, 'recovery query cannot write checkpoints')
    // Model a crash immediately after mapping rename, before identity/marker
    // checkpointing. The durable prepare proof must recover without a marker.
    const savedCheckpoint = JSON.parse(await readFile(checkpoint, 'utf8'))
    const preparedOnly = { ...savedCheckpoint, steps: savedCheckpoint.steps.filter(step => !['identity', 'marker'].includes(step.step)) }
    await writeFile(checkpoint, JSON.stringify(preparedOnly))
    await rm(join(root, '.agent-team-manager/workspace.json'))
    const preparedRecovery = await fresh().request({ action: 'workspace-migration-preview', workspaceId, enableRequestId: original.requestId })
    assert.equal(preparedRecovery.recovery.safeReplay, true, JSON.stringify(preparedRecovery.recovery))
    assert.equal(preparedRecovery.workspace.initialized, false)
    await assert.rejects(restarted.request({ ...original, identityDecision: { ...original.identityDecision, newProjectSlugs: ['other'] } }), error => error.code === 'REQUEST_ID_CONFLICT')
    const ledger = join(root, 'projects/legacy/tasks.json'), ledgerBefore = sha(ledger)
    const replay = await restarted.request(original)
    assert.equal(replay.ok, true)
    assert.equal(sha(ledger), ledgerBefore)
    // External drift must refuse resumed recovery. Mapping is compared by bytes,
    // p0 by its logical authority: a normal SQLite checkpoint rewrites the DB/WAL
    // physically without changing identity, so physical bytes are not the invariant.
    {
      const file = join(root, 'projects/workbench-v10/mappings.json')
      if (existsSync(file)) {
        const before = await readFile(file)
        await writeFile(file, Buffer.concat([before, Buffer.from('\n')]))
        assert.equal((await fresh().request({ action: 'workspace-migration-preview', workspaceId, requestId: original.requestId })).recovery?.safeReplay ?? false, false, 'mapping drift must refuse')
        await assert.rejects(fresh().request(original), error => ['OBSERVATION_CHANGED', 'MAPPING_UNREADABLE'].includes(error.code))
        await writeFile(file, before)
      }
    }
    {
      const file = join(root, '.agent-team-workbench-p0/p0.sqlite3')
      if (existsSync(file)) {
        const db = new DatabaseSync(file)
        try { db.exec('UPDATE identities SET active=0') } finally { db.close() }
        assert.equal((await fresh().request({ action: 'workspace-migration-preview', workspaceId, requestId: original.requestId })).recovery?.safeReplay ?? false, false, 'p0 authority drift must refuse')
        await assert.rejects(fresh().request(original), error => ['OBSERVATION_CHANGED', 'MAPPING_UNREADABLE'].includes(error.code))
        const restore = new DatabaseSync(file)
        try { restore.exec('UPDATE identities SET active=1') } finally { restore.close() }
      }
    }
    await writeFile(ledger, JSON.stringify({ tasks: [] }))
    const drift = await fresh().request({ action: 'workspace-migration-preview', workspaceId, requestId: original.requestId })
    assert.equal(drift.recovery.safeReplay, false)
    await assert.rejects(fresh().request(original), error => error.code === 'OBSERVATION_CHANGED')
  } finally { await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true }) }
})

test('rc2 recovery: rc1 failed before identity is explicitly abandonable without deleting server history', async () => {
  const root = await mkdtemp(join(tmpdir(), 'rc1-recovery-'))
  const control = await mkdtemp(join(tmpdir(), 'rc1-recovery-control-'))
  const workspaceId = 'rc1'
  const contexts = { resolveContext: async () => ({ workspaceId, canonicalRoot: root, initialized: false }), invalidate() {} }
  try {
    const original = { action: 'workspace-enable', workspaceId, requestId: 'old-rc1', confirmed: true }
    const failed = createWorkspaceLifecycle({ contexts, controlRoot: control, templateDir: join(root, 'absent-template') })
    await assert.rejects(failed.request(original), error => error.code === 'STORAGE_UNAVAILABLE')
    const checkpoint = join(root, '.agent-team-manager/migrations/enable-old-rc1/checkpoint.json'), before = sha(checkpoint)
    const query = { action: 'workspace-migration-preview', workspaceId, enableRequestId: original.requestId }
    const lifecycle = createWorkspaceLifecycle({ contexts, controlRoot: control })
    const recovery = await lifecycle.request(query)
    assert.equal(recovery.recovery.canEndLegacyIntent, true)
    assert.equal(recovery.recovery.safeReplay, false)
    assert.deepEqual(recovery.recovery.payload, original)
    assert.equal(sha(checkpoint), before)
    const rc1Prepared = JSON.parse(await readFile(checkpoint, 'utf8'))
    rc1Prepared.steps.push({ step: 'identity-prepared', detail: { plannedMappingSha256: 'not-committed' } })
    await writeFile(checkpoint, JSON.stringify(rc1Prepared))
    const preparedBefore = sha(checkpoint)
    assert.equal((await lifecycle.request(query)).recovery.canEndLegacyIntent, true, 'prepare without mapping is not a committed identity')
    // UI ending the local intent does not issue a server delete or mutate history.
    const preview = await lifecycle.request({ action: 'workspace-migration-preview', workspaceId })
    await lifecycle.request({ action: 'workspace-enable', workspaceId, requestId: 'explicit-new-id', confirmed: true, identityDecision: { fingerprint: preview.identityRegistration.fingerprint, newProjectSlugs: [] } })
    assert.equal(sha(checkpoint), preparedBefore)
    assert.equal((await lifecycle.request(query)).recovery.canEndLegacyIntent, false, 'marker now blocks abandonment proof')
  } finally { await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true }) }
})

test('legacy local intent absent from server can end only while identity authority is untouched', async () => {
  const root = await mkdtemp(join(tmpdir(), 'legacy-local-only-'))
  const control = await mkdtemp(join(tmpdir(), 'legacy-local-control-'))
  const workspaceId = 'legacy-local'
  const contexts = { resolveContext: async () => ({ workspaceId, canonicalRoot: root, initialized: false }), invalidate() {} }
  const lifecycle = createWorkspaceLifecycle({ contexts, controlRoot: control })
  const query = { action: 'workspace-migration-preview', workspaceId, enableRequestId: 'saved-only-in-browser' }
  try {
    const first = await lifecycle.request(query)
    assert.equal(first.recovery.found, false)
    assert.equal(first.recovery.absenceVerified, true)
    assert.equal(first.recovery.canEndLegacyIntent, true)
    assert.equal(first.recovery.safeReplay, false)
    assert.equal(first.recovery.payload, undefined, 'server cannot invent a missing request payload')
    assert.equal(existsSync(join(root, '.agent-team-manager')), false, 'preview does not create a checkpoint')
    await mkdir(join(root, '.agent-team-manager'), { recursive: true })
    await writeFile(join(root, '.agent-team-manager/workspace.json'), JSON.stringify({ requestId: 'another-request' }))
    const withMarker = await lifecycle.request(query)
    assert.equal(withMarker.recovery.canEndLegacyIntent, false, 'an enable marker removes absence proof')
  } finally { await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true }) }
})

test('legacy local intent can end with a readable empty p0 database, but not with hidden rows', async () => {
  const root = await mkdtemp(join(tmpdir(), 'legacy-empty-p0-'))
  const control = await mkdtemp(join(tmpdir(), 'legacy-empty-p0-control-'))
  const workspaceId = 'legacy-empty-p0'
  const dbPath = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
  const contexts = { resolveContext: async () => ({ workspaceId, canonicalRoot: root, initialized: false }), invalidate() {} }
  const lifecycle = createWorkspaceLifecycle({ contexts, controlRoot: control })
  const query = { action: 'workspace-migration-preview', workspaceId, enableRequestId: 'saved-only-in-browser' }
  try {
    await mkdir(join(root, '.agent-team-workbench-p0'))
    const db = new DatabaseSync(dbPath)
    try {
      db.exec('CREATE TABLE bindings(workspace_key TEXT, project_id TEXT, registry_id TEXT, canonical_path TEXT, revision INTEGER)')
      db.exec('CREATE TABLE identities(workspace_key TEXT, kind TEXT, locator TEXT, entity_id TEXT, generation TEXT, active INTEGER, parent_mission_id TEXT, source_origin_json TEXT)')
      db.exec('CREATE TABLE drafts(draft_id TEXT)')
      db.exec('CREATE TABLE confirmations(confirmation_id TEXT)')
    } finally { db.close() }
    const before = sha(dbPath)
    const empty = await lifecycle.request(query)
    assert.equal(empty.recovery.found, false)
    assert.equal(empty.recovery.absenceVerified, true)
    assert.equal(empty.recovery.canEndLegacyIntent, true)
    assert.equal(sha(dbPath), before, 'preview preserves the p0 authority bytes')
    const populated = new DatabaseSync(dbPath)
    try { populated.exec("INSERT INTO drafts VALUES('hidden-plan')") } finally { populated.close() }
    const after = await lifecycle.request(query)
    assert.equal(after.recovery.absenceVerified, false)
    assert.equal(after.recovery.canEndLegacyIntent, false, 'non-identity p0 rows also block abandonment')
    await writeFile(dbPath, 'not a SQLite database')
    const unreadable = await lifecycle.request(query)
    assert.equal(unreadable.recovery.absenceVerified, false)
    assert.equal(unreadable.recovery.canEndLegacyIntent, false, 'unreadable p0 cannot prove an empty authority')
  } finally { await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true }) }
})

test('completed legacy request without identityDecision offers exact original replay', async () => {
  const root = await mkdtemp(join(tmpdir(), 'legacy-committed-'))
  const control = await mkdtemp(join(tmpdir(), 'legacy-committed-control-'))
  const workspaceId = 'legacy-committed'
  const contexts = { resolveContext: async () => ({ workspaceId, canonicalRoot: root, initialized: existsSync(join(root, '.agent-team-manager/workspace.json')) }), invalidate() {} }
  const lifecycle = createWorkspaceLifecycle({ contexts, controlRoot: control })
  const original = { action: 'workspace-enable', workspaceId, requestId: 'legacy-id', confirmed: true }
  try {
    assert.equal((await lifecycle.request(original)).ok, true)
    const preview = await lifecycle.request({ action: 'workspace-migration-preview', workspaceId, enableRequestId: original.requestId })
    assert.equal(preview.recovery.found, true)
    assert.equal(preview.recovery.safeReplay, true)
    assert.equal(preview.recovery.canEndLegacyIntent, false)
    assert.deepEqual(preview.recovery.payload, original)
    assert.equal((await lifecycle.request(original)).replayed, true)
    const markerPath = join(root, '.agent-team-manager/workspace.json')
    const marker = JSON.parse(await readFile(markerPath, 'utf8'))
    marker.fingerprint = 'different'
    await writeFile(markerPath, JSON.stringify(marker))
    assert.equal((await lifecycle.request({ action: 'workspace-migration-preview', workspaceId, enableRequestId: original.requestId })).recovery.safeReplay, false)
  } finally { await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true }) }
})

test('proof lock: released p0 generation/active changes reject original enable marker replay', async () => {
  for (const update of ['generation=generation+1', 'active=0']) {
    const root = await trackerRoot('proof-lock-drift-', { initialized: false })
    const control = await mkdtemp(join(tmpdir(), 'proof-lock-control-'))
    const workspaceId = 'proof-lock'
    const contexts = { resolveContext: async () => ({ workspaceId, canonicalRoot: root, initialized: existsSync(join(root, '.agent-team-manager/workspace.json')) }), invalidate() {} }
    const fresh = () => createWorkspaceLifecycle({ contexts, controlRoot: control })
    try {
      await seedP0(root, workspaceId)
      const preview = await fresh().request({ action: 'workspace-migration-preview', workspaceId })
      const original = { action: 'workspace-enable', workspaceId, requestId: 'original', confirmed: true, identityDecision: { fingerprint: preview.identityRegistration.fingerprint, newProjectSlugs: [] } }
      assert.equal((await fresh().request(original)).ok, true)
      assert.equal(existsSync(join(root, IDENTITY_COMMIT_LOCK_DIRECTORY)), false)
      const mapping = join(root, 'projects/workbench-v10/mappings.json'), ledger = join(root, 'projects/legacy/tasks.json')
      const mappingBefore = sha(mapping), ledgerBefore = sha(ledger)
      const db = new DatabaseSync(join(root, '.agent-team-workbench-p0/p0.sqlite3'))
      try { db.exec(`UPDATE identities SET ${update} WHERE kind='mission'`) } finally { db.close() }
      const recovery = await fresh().request({ action: 'workspace-migration-preview', workspaceId, enableRequestId: 'original' })
      assert.equal(recovery.recovery.safeReplay, false)
      await assert.rejects(fresh().request(original), error => error.code === 'OBSERVATION_CHANGED')
      assert.equal(sha(mapping), mappingBefore)
      assert.equal(sha(ledger), ledgerBefore)
    } finally { await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true }) }
  }
})

test('proof lock: same-request lifecycle instances exclude checkpoint writers and preserve prepared recovery', async () => {
  for (const action of ['workspace-enable', 'workspace-migration-apply']) {
    const root = await trackerRoot('proof-lock-concurrent-', { initialized: false })
    const control = await mkdtemp(join(tmpdir(), 'proof-lock-control-'))
    const workspaceId = 'proof-concurrent'
    const contexts = { resolveContext: async () => ({ workspaceId, canonicalRoot: root, initialized: existsSync(join(root, '.agent-team-manager/workspace.json')) }), invalidate() {} }
    let atIndex = false, checkingWrites = false
    const registry = { list() {
      if (!checkingWrites) return []
      atIndex = true
      assert.equal(existsSync(join(root, IDENTITY_COMMIT_LOCK_DIRECTORY)), true, 'lock covers persisted identity proof and marker')
      const checkpoint = JSON.parse(readFileSync(checkpointPath, 'utf8'))
      assert.ok(checkpoint.steps.find(step => step.step === 'identity').detail.recoveryProof)
      const db = new DatabaseSync(join(root, '.agent-team-workbench-p0/p0.sqlite3'))
      try { assert.throws(() => db.exec("UPDATE identities SET generation=generation+1 WHERE kind='mission'"), /locked|busy/i) } finally { db.close() }
      return []
    } }
    const fresh = () => createWorkspaceLifecycle({ contexts, registry, controlRoot: control })
    const id = action === 'workspace-enable' ? 'enable-same' : 'same'
    const checkpointPath = join(root, '.agent-team-manager/migrations', id, 'checkpoint.json')
    try {
      await seedP0(root, workspaceId)
      const preview = await fresh().request({ action: 'workspace-migration-preview', workspaceId })
      const payload = { action, workspaceId, confirmed: true, ...(action === 'workspace-enable' ? { requestId: 'same' } : { migrationId: 'same' }), identityDecision: { fingerprint: preview.identityRegistration.fingerprint, newProjectSlugs: [] } }
      checkingWrites = true
      await withIdentityCommitLock(root, async () => {
        await assert.rejects(fresh().request(payload), error => error.code === 'IDENTITY_COMMIT_LOCKED')
        assert.equal(existsSync(checkpointPath), false, 'no checkpoint is created before acquiring the root+p0 lock')
      })
      const results = await Promise.allSettled([fresh().request(payload), fresh().request(payload)])
      assert.equal(results.filter(result => result.status === 'fulfilled').length, 1)
      assert.equal(results.find(result => result.status === 'rejected').reason.code, 'IDENTITY_COMMIT_LOCKED')
      assert.equal(atIndex, true)
      const saved = JSON.parse(await readFile(checkpointPath, 'utf8'))
      assert.equal(saved.steps.filter(step => step.step === 'reserve' || step.step === 'resolved').length, 1)
      assert.equal(saved.steps.filter(step => step.step === 'identity-prepared').length, 1, 'losing instance cannot overwrite prepared')
      const mapping = join(root, 'projects/workbench-v10/mappings.json'), before = sha(mapping)
      // Restore the durable crash window after mapping rename, before identity acknowledgement.
      saved.steps = saved.steps.filter(step => !['identity', 'marker', 'index'].includes(step.step))
      saved.stage = 'in-progress'
      await writeFile(checkpointPath, JSON.stringify(saved))
      if (action === 'workspace-enable') await rm(join(root, '.agent-team-manager/workspace.json'))
      assert.equal((await fresh().request(payload)).ok, true, 'original request recovers from prepared proof')
      assert.equal(sha(mapping), before, 'recovery preserves original identity bytes')
    } finally { await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true }) }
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

test('rc2 recovery: a failed attempt that carried an identityDecision is abandonable before commit', async () => {
  // Regression: abandonment used to require the absence of identityDecision. A failed
  // enable that already carried one therefore closed both recovery paths (safeReplay
  // needs a commit; ending the legacy intent was refused), stranding the panel.
  const root = await mkdtemp(join(tmpdir(), 'rc1-decision-recovery-'))
  const control = await mkdtemp(join(tmpdir(), 'rc1-decision-recovery-control-'))
  const workspaceId = 'rc1d'
  const contexts = { resolveContext: async () => ({ workspaceId, canonicalRoot: root, initialized: false }), invalidate() {} }
  const fresh = () => createWorkspaceLifecycle({ contexts, controlRoot: control })
  try {
    const preview = await fresh().request({ action: 'workspace-migration-preview', workspaceId })
    const original = { action: 'workspace-enable', workspaceId, requestId: 'old-decision', confirmed: true, identityDecision: { fingerprint: preview.identityRegistration.fingerprint, newProjectSlugs: [] } }
    const failed = createWorkspaceLifecycle({ contexts, controlRoot: control, templateDir: join(root, 'absent-template') })
    await assert.rejects(failed.request(original), error => error.code === 'STORAGE_UNAVAILABLE')
    const checkpoint = join(root, '.agent-team-manager/migrations/enable-old-decision/checkpoint.json'), before = sha(checkpoint)
    const record = JSON.parse(await readFile(checkpoint, 'utf8'))
    assert.equal(record.stage, 'failed')
    assert.ok(!record.steps?.some(step => ['identity', 'marker', 'index'].includes(step.step)), 'the commit step must be absent')
    const query = { action: 'workspace-migration-preview', workspaceId, enableRequestId: original.requestId }
    const recovery = await fresh().request(query)
    assert.equal(recovery.recovery.found, true)
    assert.equal(recovery.recovery.safeReplay, false)
    assert.equal(recovery.recovery.canEndLegacyIntent, true, 'an uncommitted failed attempt stays abandonable even with a saved identityDecision')
    assert.deepEqual(recovery.recovery.payload, original)
    assert.equal(sha(checkpoint), before, 'read-only recovery must not touch server history')
    const second = await fresh().request({ action: 'workspace-migration-preview', workspaceId })
    await fresh().request({ action: 'workspace-enable', workspaceId, requestId: 'explicit-new-id', confirmed: true, identityDecision: { fingerprint: second.identityRegistration.fingerprint, newProjectSlugs: [] } })
    assert.equal((await fresh().request(query)).recovery.canEndLegacyIntent, false, 'a committed marker blocks abandonment proof')
    assert.equal(sha(checkpoint), before, 'the abandoned request history is never deleted')
  } finally {
    await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

﻿// ---------------------------------------------------------------------------
// rc2 repair: workspace-reset-plugin-state (A 方案)
// Only plugin state moves into a backup directory; projects/* business files stay
// byte-identical. Every root below is a TEMPORARY isolated directory.
// ---------------------------------------------------------------------------

const resetBackupDirs = root => {
  const dir = join(root, '.agent-team-manager', 'reset-backups')
  return existsSync(dir) ? readdirSync(dir).sort() : []
}

async function seedResetState(root, workspaceId) {
  // Extra plugin state beyond what enable creates: roots/messages/dispatch stores,
  // a root-level workspaces index, org.json, management.json and a project lock.
  const roots = createSessionRootStore({ root })
  roots.reserve({ actor: 'fixture', operationId: 'reset-overall', fingerprint: 'fp-reset', action: 'bind', input: {} })
  roots.bind('fixture', 'reset-overall', { slot: 'overall-commander', workspaceId, sessionId: 'root-reset', expectedRevision: 0, modelState: 'ready' })
  roots.close()
  const messages = createCommandMessageStore({ root })
  messages.create({ idempotencyKey: 'idem-reset', content: 'reset fixture', senderSessionId: 'root-reset', recipientSessionId: 'root-other', senderRole: 'overall-commander', recipientRole: 'project-commander', senderWorkspaceId: workspaceId, recipientWorkspaceId: 'ws-other', kind: 'notice' })
  messages.close()
  await mkdir(join(root, '.agent-team-model-dispatch'), { recursive: true })
  await writeFile(join(root, '.agent-team-model-dispatch', 'dispatch.sqlite3'), 'reset-dispatch-fixture')
  await writeFile(join(root, '.agent-team-manager', 'workspaces.json'), JSON.stringify({ schemaVersion: 1, updatedAt: new Date().toISOString(), workspaces: [] }))
  await writeFile(join(root, '.agent-team-manager', 'org.json'), JSON.stringify({ version: 2, overallCommander: null, projects: {}, history: [], requests: {}, dispatches: {} }))
  await managerStore(root).recordTaskAcceptance({ workspaceId, slug: 'legacy', taskId: 'T-1', submissionKey: 'sk-reset', decision: 'accepted', note: 'reset fixture', requestId: 'acc-reset', confirmed: true })
  await writeFile(join(root, 'projects', 'legacy', '.agent-team.lock'), 'locked')
}

test('rc2 reset (A): identity authority moves into the backup, task files stay byte-identical', async () => {
  const root = await trackerRoot('reset-a-', { initialized: false })
  const control = await mkdtemp(join(tmpdir(), 'reset-a-control-'))
  const workspaceId = 'ws-a'
  const rows = [{ id: workspaceId, title: 'A', path: root, sessionIds: [] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  const requestId = 'reset-0001-aaaa'
  try {
    await seedP0(root, workspaceId)
    assert.equal((await host.post({ action: 'workspace-enable', workspaceId, requestId: 'reset-enable', confirmed: true })).status, 200)
    await seedResetState(root, workspaceId)
    const mappingFile = join(root, 'projects/workbench-v10/mappings.json')
    const mappingSha = sha(mappingFile)
    const taskFile = join(root, 'projects/legacy/tasks.json')
    const taskBefore = await readFile(taskFile)
    const ledgerBefore = {}
    for (const dirent of readdirSync(join(root, 'projects'), { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue
      for (const name of ['project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json']) {
        const file = join(root, 'projects', dirent.name, name)
        if (existsSync(file)) ledgerBefore[`projects/${dirent.name}/${name}`] = sha(file)
      }
    }
    // Wrong confirmation: refused before anything is created or moved.
    const wrong = await host.post({ action: 'workspace-reset-plugin-state', workspaceId, confirmName: 'not-my-workspace', requestId: 'reset-wrong' })
    assert.equal(wrong.status, 400)
    assert.equal(wrong.body.code, 'CONFIRM_NAME_MISMATCH')
    assert.equal(sha(mappingFile), mappingSha, 'a refused confirmation moves nothing')
    assert.deepEqual(resetBackupDirs(root), [], 'a refused confirmation creates no backup directory')

    const reset = await host.post({ action: 'workspace-reset-plugin-state', workspaceId, confirmName: 'A', requestId })
    assert.equal(reset.status, 200, JSON.stringify(reset.body))
    assert.equal(reset.body.ok, true)
    assert.equal(reset.body.replayed, false)
    assert.match(reset.body.backupDir, /^\.agent-team-manager\/reset-backups\//, reset.body.backupDir)
    assert.ok(reset.body.backupDir.endsWith('reset-00'), 'backup name carries the first 8 requestId chars: ' + reset.body.backupDir)
    const backupPath = join(root, reset.body.backupDir)
    const expectedFrom = [
      'projects/workbench-v10/mappings.json', '.agent-team-workbench-p0',
      '.agent-team-manager/workspace.json', '.agent-team-manager/management.json',
      '.agent-team-manager/workspaces.json', '.agent-team-manager/org.json',
      '.agent-team-manager/migrations', '.agent-team-session-roots',
      '.agent-team-command-messages', '.agent-team-model-dispatch',
      'projects/legacy/.agent-team.lock',
    ].sort()
    assert.deepEqual(reset.body.moved.map(item => item.from).sort(), expectedFrom)
    for (const item of reset.body.moved) {
      assert.equal(existsSync(join(root, item.from)), false, `${item.from} must be moved away`)
      assert.equal(existsSync(join(root, item.to)), true, `${item.to} must exist in the backup`)
      assert.match(item.sha256, /^[0-9a-f]{64}$/)
      assert.ok(item.bytes >= 0)
      assert.ok(['file', 'dir'].includes(item.kind))
      assert.equal(item.to, `${reset.body.backupDir}/${item.from}`)
    }
    // The identity authority is provably inside the backup (same bytes).
    assert.equal(sha(join(backupPath, 'projects/workbench-v10/mappings.json')), mappingSha)
    assert.ok(existsSync(join(backupPath, '.agent-team-workbench-p0', 'p0.sqlite3')))
    // Task content is untouched, in place and byte-identical.
    assert.deepEqual(await readFile(taskFile), taskBefore)
    for (const [rel, hash] of Object.entries(ledgerBefore)) assert.equal(sha(join(root, rel)), hash, `reset must not change ${rel}`)
    const keptByRel = Object.fromEntries(reset.body.kept.ledgerFiles.map(file => [file.rel, file.sha256]))
    for (const [rel, hash] of Object.entries(ledgerBefore)) assert.equal(keptByRel[rel], hash)
    assert.ok(reset.body.kept.projects.includes('legacy'))
    assert.ok(existsSync(join(root, 'agent_team.py')), 'tracker runtime is kept')
    assert.ok(existsSync(join(root, 'teams/teams.yaml')), 'teams are kept')
    assert.equal(existsSync(join(root, 'projects/legacy/project.json')), true)
    // Receipt + checkpoint are durable and report success.
    const receiptPath = join(root, '.agent-team-manager', 'reset-receipts', `${requestId}.json`)
    const receipt = JSON.parse(await readFile(receiptPath, 'utf8'))
    assert.equal(receipt.ok, true)
    assert.equal(receipt.code, null)
    assert.equal(receipt.stage, 'completed')
    assert.equal(receipt.backupDir, reset.body.backupDir)
    assert.equal(receipt.moved.length, expectedFrom.length)
    assert.equal(existsSync(join(root, reset.body.checkpointPath)), true)
    assert.equal(existsSync(join(root, IDENTITY_COMMIT_LOCK_DIRECTORY)), false, 'the reset lock is released')
    // The workspace is back to the un-enabled four-state view.
    const status = await host.post({ action: 'workspace-status', workspaceId })
    assert.equal(status.status, 200, JSON.stringify(status.body))
    assert.equal(status.body.workspace.initialized, false)

    // Preview after reset is a first backfill: no candidates, no identity ambiguity.
    const preview = await host.post({ action: 'workspace-migration-preview', workspaceId })
    assert.equal(preview.status, 200, JSON.stringify(preview.body))
    assert.equal(preview.body.identityRegistration.candidates.length, 0)
    assert.equal(preview.body.ownership.find(object => object.kind === 'mapping').exists, false)
    assert.equal(preview.body.importPreview.existing, 0)
    assert.equal(preview.body.conflicts.some(conflict => ['IDENTITY_AMBIGUOUS', 'P0_IDENTITY_CONFLICT'].includes(conflict.kind)), false)
    assert.equal(preview.body.importPreview.stopped.some(row => row.issues.some(issue => /IDENTITY_AMBIGUOUS|P0_IDENTITY_CONFLICT|身份歧义/.test(issue))), false)

    // Same requestId replays without moving anything twice (title or ID both accepted).
    const replay = await host.post({ action: 'workspace-reset-plugin-state', workspaceId, confirmName: workspaceId, requestId })
    assert.equal(replay.status, 200, JSON.stringify(replay.body))
    assert.equal(replay.body.replayed, true)
    assert.equal(replay.body.backupDir, reset.body.backupDir)
    assert.deepEqual(replay.body.moved.map(item => item.from), reset.body.moved.map(item => item.from))
    assert.equal(resetBackupDirs(root).length, 1, 'a replay never creates a second backup')
    assert.equal(readdirSync(join(root, '.agent-team-manager', 'reset-receipts')).length, 1)
    // A fresh requestId after everything moved is a no-op: no new directory at all.
    const noop = await host.post({ action: 'workspace-reset-plugin-state', workspaceId, confirmName: 'A', requestId: 'reset-0002-bbbb' })
    assert.equal(noop.status, 200, JSON.stringify(noop.body))
    assert.deepEqual(noop.body.moved, [])
    assert.equal(noop.body.backupDir, null)
    assert.equal(resetBackupDirs(root).length, 1)
    assert.equal(sha(join(root, 'projects/legacy/tasks.json')), ledgerBefore['projects/legacy/tasks.json'])
  } finally {
    await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('rc2 reset: no plugin state means zero writes (no directory is initialised)', async () => {
  const empty = await mkdtemp(join(tmpdir(), 'reset-empty-'))
  const tracker = await trackerRoot('reset-nostate-', { initialized: false })
  const control = await mkdtemp(join(tmpdir(), 'reset-empty-control-'))
  const rows = [
    { id: 'ws-empty', title: 'Empty', path: empty, sessionIds: [] },
    { id: 'ws-nostate', title: 'NoState', path: tracker, sessionIds: [] },
  ]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    assert.deepEqual(readdirSync(empty), [])
    const first = await host.post({ action: 'workspace-reset-plugin-state', workspaceId: 'ws-empty', confirmName: 'Empty', requestId: 'empty-1' })
    assert.equal(first.status, 200, JSON.stringify(first.body))
    assert.equal(first.body.ok, true)
    assert.deepEqual(first.body.moved, [])
    assert.equal(first.body.backupDir, null)
    assert.equal(first.body.receiptPath, null)
    assert.equal(first.body.checkpointPath, null)
    assert.deepEqual(readdirSync(empty), [], 'reset must not initialise any directory on an empty root')
    assert.ok(!existsSync(join(empty, '.agent-team-manager')))
    assert.equal(existsSync(join(empty, IDENTITY_COMMIT_LOCK_DIRECTORY)), false)

    const beforeTracker = readdirSync(tracker).sort()
    const second = await host.post({ action: 'workspace-reset-plugin-state', workspaceId: 'ws-nostate', confirmName: 'NoState', requestId: 'empty-2' })
    assert.equal(second.status, 200, JSON.stringify(second.body))
    assert.deepEqual(second.body.moved, [])
    assert.deepEqual(readdirSync(tracker).sort(), beforeTracker, 'a tracker root without plugin state is untouched')
    assert.ok(!existsSync(join(tracker, '.agent-team-manager')))
    assert.ok(!existsSync(join(tracker, '.agent-team-workbench-p0')))
    assert.ok(existsSync(join(tracker, 'projects/legacy/tasks.json')), 'task content stays')
  } finally {
    await rm(empty, { recursive: true, force: true }); await rm(tracker, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('rc2 reset shares the identity-commit lock with enable', async () => {
  const root = await trackerRoot('reset-lock-', { initialized: false })
  const control = await mkdtemp(join(tmpdir(), 'reset-lock-control-'))
  const workspaceId = 'ws-lock'
  const rows = [{ id: workspaceId, title: 'Lock', path: root, sessionIds: [] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  const canonical = await realpath(root)
  try {
    // A reset writer holds the same directory `withIdentityCommitLock` uses.
    await mkdir(join(root, IDENTITY_COMMIT_LOCK_DIRECTORY))
    try {
      const deniedReset = await host.post({ action: 'workspace-reset-plugin-state', workspaceId, confirmName: 'Lock', requestId: 'lock-reset-1' })
      assert.equal(deniedReset.status, 409)
      assert.equal(deniedReset.body.code, 'IDENTITY_COMMIT_LOCKED')
      const deniedEnable = await host.post({ action: 'workspace-enable', workspaceId, requestId: 'lock-enable-1', confirmed: true })
      assert.equal(deniedEnable.status, 409)
      assert.equal(deniedEnable.body.code, 'IDENTITY_COMMIT_LOCKED')
    } finally { await rm(join(root, IDENTITY_COMMIT_LOCK_DIRECTORY), { recursive: true, force: true }) }
    // The real enable/apply lock excludes reset as well.
    const deniedByEnable = await withIdentityCommitLock(canonical, async () => host.post({ action: 'workspace-reset-plugin-state', workspaceId, confirmName: 'Lock', requestId: 'lock-reset-2' }))
    assert.equal(deniedByEnable.status, 409)
    assert.equal(deniedByEnable.body.code, 'IDENTITY_COMMIT_LOCKED')
    // After the holder releases, the reset proceeds normally.
    const released = await host.post({ action: 'workspace-reset-plugin-state', workspaceId, confirmName: 'Lock', requestId: 'lock-reset-3' })
    assert.equal(released.status, 200, JSON.stringify(released.body))
    assert.equal(released.body.ok, true)
  } finally {
    await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('rc2 reset: a partial failure leaves a RESET_PARTIAL receipt and never reports success', async () => {
  const root = await trackerRoot('reset-partial-', { initialized: false })
  const control = await mkdtemp(join(tmpdir(), 'reset-partial-control-'))
  const outside = await mkdtemp(join(tmpdir(), 'reset-partial-outside-'))
  const workspaceId = 'ws-partial'
  const rows = [{ id: workspaceId, title: 'Partial', path: root, sessionIds: [] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  const lockLink = join(root, 'projects', 'evil', '.agent-team.lock')
  let linked = false
  const taskSha = sha(join(root, 'projects/legacy/tasks.json'))
  try {
    await mkdir(join(root, '.agent-team-manager'), { recursive: true })
    await writeFile(join(root, '.agent-team-manager', 'workspace.json'), JSON.stringify({ schemaVersion: 1, enabledAt: new Date().toISOString() }))
    await writeFile(join(root, '.agent-team-manager', 'org.json'), JSON.stringify({ version: 2, overallCommander: null, projects: {}, history: [], requests: {}, dispatches: {} }))
    await mkdir(join(root, 'projects', 'evil'))
    try { await symlink(outside, lockLink, 'junction'); linked = existsSync(lockLink) } catch { linked = false }
    if (!linked) return   // junction creation is not available on this host; nothing to assert
    const failed = await host.post({ action: 'workspace-reset-plugin-state', workspaceId, confirmName: 'Partial', requestId: 'partial-1' })
    assert.equal(failed.status, 500, JSON.stringify(failed.body))
    assert.equal(failed.body.code, 'RESET_PARTIAL')
    assert.match(failed.body.error, /RESET_PARTIAL/)
    assert.match(failed.body.error, /PATH_FORBIDDEN/)
    assert.match(failed.body.error, /reset-receipts/, 'the failure message carries the receipt path for recovery')
    const receiptPath = join(root, '.agent-team-manager', 'reset-receipts', 'partial-1.json')
    const receipt = JSON.parse(await readFile(receiptPath, 'utf8'))
    assert.equal(receipt.ok, false)
    assert.equal(receipt.code, 'RESET_PARTIAL')
    assert.equal(receipt.stage, 'failed')
    assert.equal(receipt.moved.length, 2, 'workspace.json and org.json moved before the refusal')
    assert.equal(existsSync(join(root, '.agent-team-manager', 'workspace.json')), false)
    assert.ok(existsSync(join(root, receipt.backupDir, '.agent-team-manager', 'workspace.json')))
    assert.equal(sha(join(root, 'projects/legacy/tasks.json')), taskSha, 'task bytes stay identical through a failed reset')
    // Replaying the failed requestId must not move again, and must not claim success.
    const replay = await host.post({ action: 'workspace-reset-plugin-state', workspaceId, confirmName: 'Partial', requestId: 'partial-1' })
    assert.equal(replay.status, 500)
    assert.equal(replay.body.code, 'RESET_PARTIAL')
    assert.equal(JSON.parse(await readFile(receiptPath, 'utf8')).moved.length, 2, 'a replay never repeats the move')
    // Removing the violating link lets a NEW requestId finish the job.
    await rm(lockLink, { recursive: true, force: true })
    await writeFile(join(root, 'projects', 'legacy', '.agent-team.lock'), 'locked')
    const retried = await host.post({ action: 'workspace-reset-plugin-state', workspaceId, confirmName: 'Partial', requestId: 'partial-2' })
    assert.equal(retried.status, 200, JSON.stringify(retried.body))
    assert.deepEqual(retried.body.moved.map(item => item.from), ['projects/legacy/.agent-team.lock'])
    assert.equal(existsSync(join(root, '.agent-team-manager', 'workspace.json')), false)
  } finally {
    await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true })
  }
})
