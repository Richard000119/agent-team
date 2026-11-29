// The commander queue is append-only and crash-safe: a line is consumed only after its
// result is recorded, and identity is resolved from the registered P0 store, never trusted
// from the queue line itself.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { appendFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { advanceCursor, appendCommand, appendResult, readCommands, resolveTaskRef } from '../src/worker-queue.js'

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'wq-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function seedP0(root) {
  const dir = join(root, '.agent-team-workbench-p0')
  mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(join(dir, 'p0.sqlite3'))
  db.exec(`CREATE TABLE bindings (binding_id TEXT PRIMARY KEY, record_json TEXT NOT NULL);
CREATE TABLE identities (workspace_key TEXT, kind TEXT, locator TEXT, generation TEXT, entity_id TEXT, parent_mission_id TEXT, active INTEGER, source_origin_json TEXT);`)
  db.prepare('INSERT INTO bindings VALUES (?,?)').run('b1', JSON.stringify({ workspaceKey: 'wk-1', registryWorkspaceId: 'ws-1', canonicalPath: root }))
  db.prepare('INSERT INTO identities VALUES (?,?,?,?,?,?,?,?)').run('wk-1', 'mission', 'projects/demo', 'mg-1', 'm-1', null, 1, '{}')
  db.prepare('INSERT INTO identities VALUES (?,?,?,?,?,?,?,?)').run('wk-1', 'task', 'm-1/T-1', 'tg-1', 't-1', 'm-1', 1, '{}')
  db.close()
}

test('commands are append-only and a line without newline stays unconsumed', t => {
  const root = workspace(t)
  appendCommand(root, { op: 'dispatch-worker', slug: 'demo', taskId: 'T-1' })
  appendCommand(root, { op: 'dispatch-worker', slug: 'demo', taskId: 'T-2' })
  const first = readCommands(root)
  assert.equal(first.entries.length, 2)
  assert.equal(first.entries[0].slug, 'demo')

  // Simulate a crash after reading but before advancing: nothing is lost.
  const again = readCommands(root)
  assert.equal(again.entries.length, 2)
  advanceCursor(root, first.offset)
  assert.equal(readCommands(root).entries.length, 0)

  // A partially written line is not consumed.
  appendFileSync(join(root, '.agent-team-model-dispatch', 'queue.jsonl'), '{"op":"dispatch-worker"')
  const partial = readCommands(root)
  assert.equal(partial.entries.length, 0)
  assert.equal(partial.offset, first.offset)
})

test('results are appended separately from the queue', t => {
  const root = workspace(t)
  appendResult(root, { op: 'dispatch-worker', ok: false, error: 'COMMANDER_NOT_BOUND' })
  const lines = readFileSync(join(root, '.agent-team-model-dispatch', 'queue.results.jsonl'), 'utf8').trim().split('\n')
  assert.equal(lines.length, 1)
  assert.equal(JSON.parse(lines[0]).error, 'COMMANDER_NOT_BOUND')
})

test('resolveTaskRef builds the identity tuple from the registered P0 store', t => {
  const root = workspace(t)
  seedP0(root)
  const ok = resolveTaskRef(root, { slug: 'demo', taskId: 'T-1' })
  assert.deepEqual(ok.taskRef, {
    workspaceId: 'ws-1',
    workspaceKey: 'wk-1',
    missionId: 'm-1',
    missionGeneration: 'mg-1',
    taskEntityId: 't-1',
    taskGeneration: 'tg-1',
    taskId: 'T-1',
  })
})

test('resolveTaskRef refuses unknown mission/task and an absent P0 store', t => {
  const root = workspace(t)
  assert.equal(resolveTaskRef(root, { slug: 'demo', taskId: 'T-1' }).error, 'P0_ABSENT')
  seedP0(root)
  assert.equal(resolveTaskRef(root, { slug: 'nope', taskId: 'T-1' }).error, 'MISSION_NOT_FOUND')
  assert.equal(resolveTaskRef(root, { slug: 'demo', taskId: 'NOPE' }).error, 'TASK_NOT_FOUND')
  assert.equal(resolveTaskRef(root, { slug: '', taskId: 'T-1' }).error, 'INVALID_ARGS')
})

test('per-entry end offsets let the caller advance past exactly one recorded line', t => {
  const root = workspace(t)
  appendCommand(root, { op: 'dispatch-worker', slug: 'demo', taskId: 'T-1' })
  appendFileSync(join(root, '.agent-team-model-dispatch', 'queue.jsonl'), '{not json}\n')
  appendCommand(root, { op: 'dispatch-worker', slug: 'demo', taskId: 'T-2' })
  const read = readCommands(root)
  assert.equal(read.entries.length, 2)
  assert.equal(read.ends.length, 2)
  assert.ok(read.ends[0] < read.ends[1] && read.ends[1] === read.offset)
  // A slow/crashed batch after recording only the first entry resumes at the second.
  advanceCursor(root, read.ends[0])
  const resumed = readCommands(root)
  assert.deepEqual(resumed.entries.map(entry => entry.taskId), ['T-2'])
  assert.equal(resumed.ends[0], read.ends[1])
})

test('absent queue returns consistent empty shape including ends[]', t => {
  const root = workspace(t)
  assert.deepEqual(readCommands(root), { entries: [], offset: 0, ends: [] })
})
