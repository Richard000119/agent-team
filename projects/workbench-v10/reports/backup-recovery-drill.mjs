// ISOLATED DRILL ONLY. Not a production backup/restore feature or deployment tool.
// Run: node projects/workbench-v10/reports/backup-recovery-drill.mjs
// All mutable data and evidence remain in a newly allocated absolute TEMP root.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, existsSync, statSync, readdirSync, lstatSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join, dirname, relative, isAbsolute, sep } from 'node:path'
import { createRelationStore, createMappingResolver, DEFAULT_DB_RELATIVE, KINDS } from '../../../plugin/dsh-agent-team/src/relation-store.js'
import { ID_NAMESPACE, uuidv5, deriveMissionIdForUnregisteredMission } from '../../../plugin/dsh-agent-team/src/project-identity.js'

const tempRoot = resolve(mkdtempSync(join(tmpdir(), 'workbench-backup-drill-')))
assert.ok(isAbsolute(tempRoot))
const evidence = []
const handles = new Set()
function inside(path) {
  assert.ok(isAbsolute(path), `not absolute: ${path}`)
  const abs = resolve(path)
  assert.ok(abs.startsWith(tempRoot + sep), `outside allocated TEMP: ${abs}`)
  // Every mutable descendant must be a plain path, not a symlink escape.
  let cursor = abs
  while (cursor !== tempRoot) {
    if (existsSync(cursor)) assert.equal(lstatSync(cursor).isSymbolicLink(), false, cursor)
    cursor = dirname(cursor)
  }
  return abs
}
function put(path, value) { inside(path); mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, value) }
function json(path, value) { put(path, JSON.stringify(value, null, 2) + '\n') }
function cp(from, to) { inside(from); inside(to); mkdirSync(dirname(to), { recursive: true }); copyFileSync(from, to) }
function sha(path) { return createHash('sha256').update(readFileSync(path)).digest('hex') }
function note(test, data) { evidence.push({ test, ...data }); console.log(JSON.stringify(evidence.at(-1))) }
function open(root) {
  inside(root)
  const store = createRelationStore({ root, resolver: createMappingResolver(mapping) })
  handles.add(store)
  return store
}
function close(store) { store.close(); handles.delete(store) }
const DB = DEFAULT_DB_RELATIVE.replaceAll('\\', '/')
const files = [DB, 'projects/workbench-v10/tasks.json', 'projects/workbench-v10/events.jsonl', 'mappings.json', 'projects/workbench-v10/post-backup-events.jsonl']
function hashes(root) { return Object.fromEntries(files.map(f => [f, sha(join(root, f))])) }
function allHashes(root) {
  const out = {}
  function walk(dir) {
    for (const name of readdirSync(dir).sort()) {
      const p = join(dir, name); inside(p)
      if (statSync(p).isDirectory()) walk(p)
      else out[relative(root, p).replaceAll('\\', '/')] = sha(p)
    }
  }
  walk(root); return out
}
function parseEvents(text) { return text.trim() ? text.trim().split(/\r?\n/).map(line => JSON.parse(line)) : [] }
function dedup(events) {
  const seen = new Map()
  for (const event of events) {
    assert.ok(typeof event.eventId === 'string' && event.eventId)
    if (seen.has(event.eventId)) assert.deepEqual(seen.get(event.eventId), event, 'same eventId with conflicting content')
    else seen.set(event.eventId, event)
  }
  return [...seen.values()]
}
function jsonl(events) { return events.map(e => JSON.stringify(e)).join('\n') + (events.length ? '\n' : '') }
const projectId = uuidv5(ID_NAMESPACE, 'project:<workspace>/unverified-slug/backup-recovery-drill')
const mapping = {
  schemaVersion: 1, mappingId: 'isolated-backup-drill-fixture',
  projects: [{ projectId }],
  missions: ['drill-a', 'drill-b'].map(legacySlug => ({ legacySlug, projectId, missionId: deriveMissionIdForUnregisteredMission({ projectId, legacySlug }) })),
}
let expectedChains
function chain(store, missionId) {
  const taskId = 'T-001', planVersionId = 'fixture-plan-v1', sessionId = `fixture-session-${missionId}`
  store.registerPlanReference({ missionId, planVersionId, revision: 1, contentHash: 'sha256:drill-fixture-only', confirmationStatus: 'confirmed', confirmationEvidenceRef: 'backup-recovery-drill.mjs#fixture', confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED', source: 'manual' })
  const assignmentInput = { missionId, taskId, roleId: 'developer', executorRef: { kind: 'session', sessionId }, requestId: `assignment-${missionId}` }
  const assignment = store.create('assignment', assignmentInput).record
  assert.equal(store.create('assignment', assignmentInput).idempotent, true)
  const attempt = store.create('attempt', { missionId, taskId, assignmentId: assignment.id, planVersionId, sessionRef: { kind: 'session', sessionId }, requestId: `attempt-${missionId}` }).record
  const submission = store.create('submission', { missionId, attemptId: attempt.id, artifactRefs: ['fixture-artifact'], verificationEvidence: ['fixture-only'], summary: 'isolated backup drill', submittedBy: { kind: 'session', sessionId }, requestId: `submission-${missionId}` }).record
  const review = store.create('review', { missionId, submissionId: submission.id, reviewerRef: { kind: 'external', label: 'fixture-reviewer' }, verdict: 'approved', requestId: `review-${missionId}` }).record
  return { missionId, taskId, assignment, attempt, submission, review }
}
// Validate only a scratch clone: opening the public store can initialize schema/checkpoint.
// Never open the destination or original backups during validation.
function validateSet(root) {
  const checkRoot = resolve(mkdtempSync(join(tempRoot, 'validation-')))
  for (const f of files) cp(join(root, f), join(checkRoot, f))
  const probe = new DatabaseSync(inside(join(checkRoot, DB)))
  try {
    assert.equal(probe.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    assert.deepEqual(probe.prepare('PRAGMA foreign_key_check').all(), [])
  } finally { probe.close() }
  assert.deepEqual(JSON.parse(readFileSync(join(checkRoot, 'mappings.json'), 'utf8')), mapping)
  const tasks = JSON.parse(readFileSync(join(checkRoot, files[1]), 'utf8')).tasks
  const store = open(checkRoot)
  try {
    for (const kind of KINDS) assert.equal(store.list(kind, { all: true }).length, 2)
    for (const c of expectedChains) {
      const a = store.get('assignment', c.assignment.id), t = store.get('attempt', c.attempt.id)
      const s = store.get('submission', c.submission.id), r = store.get('review', c.review.id)
      assert.deepEqual(a, c.assignment); assert.deepEqual(t, c.attempt)
      assert.deepEqual(s, c.submission); assert.deepEqual(r, c.review)
      assert.equal(t.assignmentId, a.id); assert.equal(s.attemptId, t.id); assert.equal(r.submissionId, s.id)
      assert.equal(t.missionId, c.missionId); assert.equal(t.taskId, c.taskId)
      assert.equal(store.getPlanReference(t.planVersionId, c.missionId).confirmationStatus, 'confirmed')
      assert.ok(tasks.some(task => task.missionId === c.missionId && task.taskId === c.taskId))
      assert.equal(store.list('assignment', { missionId: c.missionId, taskId: c.taskId }).length, 1)
    }
    assert.equal(dedup(parseEvents(readFileSync(join(checkRoot, files[2]), 'utf8'))).length, 2)
  } finally { close(store) }
}
function manifest(root, mode) { json(join(root, 'manifest.json'), { version: 1, mode, files: hashes(root) }) }
function verifyBackup(root) {
  const m = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'))
  assert.equal(m.version, 1)
  assert.deepEqual(Object.keys(m.files).sort(), [...files].sort(), 'exact backup allowlist')
  for (const f of files) assert.equal(sha(join(root, f)), m.files[f], `backup hash mismatch: ${f}`)
  validateSet(root)
}
// One shared restore path for success, injected post-install failure, and bad backups.
// Caller-controlled, synchronous, stopped-writer drill; byte rollback is NOT crash-atomic.
function restore(backup, target, { injectValidationFailure = false, failAfterInstall = null } = {}) {
  verifyBackup(backup) // Fail before modifying destination.
  const original = new Map(files.map(f => [f, readFileSync(join(target, f))]))
  const stage = resolve(mkdtempSync(join(tempRoot, 'restore-stage-')))
  for (const f of files) cp(join(backup, f), join(stage, f))
  const oldEvents = dedup(parseEvents(readFileSync(join(stage, files[2]), 'utf8')))
  const oldIds = new Set(oldEvents.map(e => e.eventId))
  const currentEvents = dedup(parseEvents(original.get(files[2]).toString('utf8')))
  for (const event of currentEvents.filter(e => oldIds.has(e.eventId))) {
    assert.deepEqual(oldEvents.find(e => e.eventId === event.eventId), event, 'eventId conflict across generations')
  }
  const future = dedup([...parseEvents(original.get(files[4]).toString('utf8')), ...currentEvents.filter(e => !oldIds.has(e.eventId))])
  put(join(stage, files[2]), jsonl(oldEvents))
  put(join(stage, files[4]), jsonl(future))
  validateSet(stage)
  let installed = 0
  try {
    for (const f of files) {
      cp(join(stage, f), join(target, f)); installed++
      if (installed === failAfterInstall) throw new Error(`INJECTED_SWITCH_FAILURE_${installed}`)
    }
    assert.equal(installed, files.length)
    validateSet(target)
    if (injectValidationFailure) throw new Error('INJECTED_POST_INSTALL_VALIDATION_FAILURE')
    return { installed, activeEventIds: oldEvents.map(e => e.eventId), separatelySavedEventIds: future.map(e => e.eventId) }
  } catch (err) {
    for (const [f, bytes] of original) put(join(target, f), bytes)
    err.installed = installed
    throw err
  }
}

console.log(`TEMP_ROOT=${tempRoot}`)
try {
  const live = join(tempRoot, 'live'), online = join(tempRoot, 'online-backup'), cold = join(tempRoot, 'cold-backup')
  const store = open(live)
  store.counts() // initialize schema first, then checkpoint only the empty baseline
  const sql = new DatabaseSync(inside(store.dbPath)); handles.add(sql)
  sql.exec('PRAGMA wal_autocheckpoint=0; PRAGMA wal_checkpoint(TRUNCATE)')
  expectedChains = mapping.missions.map(m => chain(store, m.missionId))
  const events = mapping.missions.map((m, i) => ({ eventId: `fixture-event-${i}`, missionId: m.missionId, taskId: 'T-001', type: 'fixture-created' }))
  json(join(live, files[1]), { fixtureOnly: true, tasks: expectedChains.map(c => ({ missionId: c.missionId, taskId: c.taskId, assignmentId: c.assignment.id, status: 'snapshot' })) })
  put(join(live, files[2]), jsonl([events[0], events[0], events[1]]))
  json(join(live, files[3]), mapping); put(join(live, files[4]), '')
  const walPath = store.dbPath + '-wal'
  assert.ok(existsSync(walPath) && statSync(walPath).size > 32)
  const raw = join(tempRoot, 'main-file-only.sqlite3'); cp(store.dbPath, raw)
  const rawProbe = new DatabaseSync(raw)
  let mainOnlyRows
  try { mainOnlyRows = rawProbe.prepare('SELECT COUNT(*) AS n FROM assignment').get().n } finally { rawProbe.close() }
  assert.equal(mainOnlyRows, 0, 'main-only copy must lack commits still in WAL')
  const liveRows = sql.prepare('SELECT COUNT(*) AS n FROM assignment').get().n
  assert.equal(liveRows, 2)
  const walHashBefore = sha(walPath), walBytes = statSync(walPath).size
  inside(join(online, DB)); mkdirSync(dirname(join(online, DB)), { recursive: true })
  sql.exec(`VACUUM INTO '${join(online, DB).replaceAll("'", "''")}'`)
  assert.equal(sha(walPath), walHashBefore, 'VACUUM must not checkpoint away the proof')
  const vacuumProbe = new DatabaseSync(join(online, DB), { readOnly: true })
  let vacuumRows
  try { vacuumRows = vacuumProbe.prepare('SELECT COUNT(*) AS n FROM assignment').get().n } finally { vacuumProbe.close() }
  assert.equal(vacuumRows, 2)
  for (const f of files.filter(f => f !== DB)) cp(join(live, f), join(online, f))
  manifest(online, 'online-vacuum-with-explicit-cross-file-write-barrier'); verifyBackup(online)
  note('online VACUUM includes uncheckpointed commits', { mainOnlyRows, liveRows, vacuumRows, walBytes, walHashBefore, walHashAfter: sha(walPath), backup: online })
  // No more writes; close both connections before any cold file copy.
  sql.close(); handles.delete(sql); close(store)
  assert.equal(handles.size, 0)
  assert.ok(!existsSync(walPath) || statSync(walPath).size === 0)
  for (const f of files) cp(join(live, f), join(cold, f))
  assert.deepEqual(hashes(live), hashes(cold))
  manifest(cold, 'stopped-writer-all-connections-closed-cold-copy'); verifyBackup(cold)
  note('closed cold backup', { backup: cold, connectionsOpen: handles.size, sha256: hashes(cold) })

  function target(name) {
    const root = join(tempRoot, name)
    for (const f of files) cp(join(cold, f), join(root, f))
    const changed = open(root)
    const c = expectedChains[0]
    changed.update('assignment', c.assignment.id, { expectedRevision: 1, patch: { assignmentStatus: 'revoked' } })
    close(changed)
    json(join(root, files[1]), { tasks: [{ missionId: c.missionId, taskId: c.taskId, status: 'newer-state' }] })
    const later = { eventId: 'fixture-later-event', type: 'after-backup', missionId: c.missionId, taskId: c.taskId }
    put(join(root, files[2]), jsonl([...events, events[0], later, later])); put(join(root, files[4]), '')
    return root
  }
  for (const [label, backup] of [['online', online], ['cold', cold]]) {
    const destination = target(`restore-success-${label}`)
    const restored = restore(backup, destination)
    validateSet(destination)
    assert.deepEqual(parseEvents(readFileSync(join(destination, files[2]), 'utf8')), events)
    const separate = parseEvents(readFileSync(join(destination, files[4]), 'utf8'))
    assert.equal(separate.length, 1); assert.equal(separate[0].eventId, 'fixture-later-event')
    note(`restore ${label}: relations verified; duplicate events removed; future event quarantined`, { destination, ...restored, sha256: hashes(destination) })
  }
  const rollbackTarget = target('restore-injected-failure')
  const before = allHashes(rollbackTarget); json(join(tempRoot, 'rollback-before-sha256.json'), before)
  assert.throws(() => restore(cold, rollbackTarget, { injectValidationFailure: true }), err => err.message === 'INJECTED_POST_INSTALL_VALIDATION_FAILURE' && err.installed === files.length)
  const after = allHashes(rollbackTarget); json(join(tempRoot, 'rollback-after-sha256.json'), after)
  assert.deepEqual(after, before, 'every pre-restore file byte hash and file membership must match')
  note('injected validation failure rolled back entire installed set', { destination: rollbackTarget, installedBeforeFailure: files.length, identical: true, before, after })
  for (let failAfterInstall = 1; failAfterInstall <= files.length; failAfterInstall++) {
    const previous = allHashes(rollbackTarget)
    assert.throws(() => restore(cold, rollbackTarget, { failAfterInstall }), err => err.message === `INJECTED_SWITCH_FAILURE_${failAfterInstall}` && err.installed === failAfterInstall)
    const recovered = allHashes(rollbackTarget)
    assert.deepEqual(recovered, previous)
    json(join(tempRoot, `switch-failure-${failAfterInstall}-sha256.json`), { failAfterInstall, lastInstalledFile: files[failAfterInstall - 1], before: previous, after: recovered, identical: true })
    note('each file-switch boundary failure rolled back', { failAfterInstall, lastInstalledFile: files[failAfterInstall - 1], identical: true })
  }
  for (const corrupt of [false, true]) {
    const bad = join(tempRoot, corrupt ? 'bad-sqlite-valid-hash' : 'bad-hash')
    for (const f of [...files, 'manifest.json']) cp(join(cold, f), join(bad, f))
    put(join(bad, DB), Buffer.from('deliberately corrupt sqlite backup\n'))
    if (corrupt) manifest(bad, 'deliberately-corrupt-with-matching-manifest')
    const previous = allHashes(rollbackTarget)
    let rejection
    assert.throws(() => restore(bad, rollbackTarget), err => { rejection = err.message; return corrupt ? /not a database|malformed/i.test(err.message) : /backup hash mismatch/.test(err.message) })
    assert.deepEqual(allHashes(rollbackTarget), previous)
    note(corrupt ? 'corrupt SQLite rejected despite matching manifest' : 'hash mismatch rejected', { backup: bad, rejection, destinationUnchanged: true })
  }
  const limitations = [
    'Drill-only restore/manifest logic is local to this script; relationStore exposes no production coordinated backup/restore API.',
    'All identities/plans/tasks/events are synthetic fixtures, not host-confirmed production authority.',
    'Online database VACUUM works with open connections; cross-file snapshot consistency uses an explicit stopped-writes barrier, not concurrent writer locking.',
    'Synchronous caught-error byte rollback only; no claim of power-loss/crash atomicity, cross-process exclusion, fsync durability, or production size/performance readiness.',
    'SHA256 proves byte consistency, not backup authenticity; a trusted/signed manifest and retention/encryption policy are out of scope.',
    'Future events are saved separately, never replayed into historical task/database state automatically. No automatic reconciliation.',
    'All TEMP evidence is deliberately retained; this script deletes no paths and opens no production database.',
  ]
  json(join(tempRoot, 'evidence.json'), { status: 'PASS', node: process.version, tempRoot, evidence, limitations })
  console.log(JSON.stringify({ status: 'PASS', evidence: join(tempRoot, 'evidence.json'), limitations }))
} catch (err) {
  console.error(err.stack)
  json(join(tempRoot, 'failure.json'), { status: 'FAIL', message: err.message, stack: err.stack, evidence })
  process.exitCode = 1
} finally {
  for (const handle of handles) { try { handle.close() } catch {} }
}
