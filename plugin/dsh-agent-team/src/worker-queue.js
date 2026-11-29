// Commander-driven dispatch queue. A bound commander (project or overall) writes one JSON
// line here; the plugin processes it through the SAME owner route the workbench panel uses,
// so authorization, freezing and receipts stay in one place. The cursor makes the queue
// append-only and crash-safe: a line is only consumed after its result is recorded.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { openSqliteReadOnly } from './sqlite-helper.js'

export function queuePaths(root) {
  const dir = join(root, '.agent-team-model-dispatch')
  return { dir, queue: join(dir, 'queue.jsonl'), cursor: join(dir, 'queue.cursor.json'), results: join(dir, 'queue.results.jsonl') }
}

export function appendCommand(root, entry) {
  const { dir, queue } = queuePaths(root)
  mkdirSync(dir, { recursive: true })
  appendFileSync(queue, JSON.stringify({ ...entry, at: new Date().toISOString() }) + '\n', 'utf8')
}

export function readCommands(root) {
  const { queue, cursor } = queuePaths(root)
  if (!existsSync(queue)) return { entries: [], offset: 0, ends: [] }
  const text = readFileSync(queue, 'utf8')
  let offset = 0
  try { offset = JSON.parse(readFileSync(cursor, 'utf8')).offset ?? 0 } catch { /* first run */ }
  if (!Number.isInteger(offset) || offset < 0 || offset > text.length) offset = 0
  const rest = text.slice(offset)
  const lines = rest.split('\n')
  if (!rest.endsWith('\n')) lines.pop()
  const entries = []
  // `ends[i]` is the cursor offset right after entries[i]; the caller advances the cursor
  // entry by entry so a crash or a slow tick never re-reads an already-recorded line.
  const ends = []
  let position = offset
  for (const line of lines) {
    position += line.length + 1
    if (!line.trim()) continue
    try { entries.push(JSON.parse(line)); ends.push(position) } catch { /* malformed line stays unreadable but does not block the queue */ }
  }
  const nextOffset = rest.endsWith('\n') ? offset + rest.length : offset + rest.lastIndexOf('\n') + 1
  return { entries, offset: nextOffset, ends }
}

export function advanceCursor(root, offset) {
  const { dir, cursor } = queuePaths(root)
  mkdirSync(dir, { recursive: true })
  writeFileSync(cursor, JSON.stringify({ offset }), 'utf8')
}

export function appendResult(root, result) {
  const { dir, results } = queuePaths(root)
  mkdirSync(dir, { recursive: true })
  appendFileSync(results, JSON.stringify({ ...result, at: new Date().toISOString() }) + '\n', 'utf8')
}

// Resolve the identity tuple the dispatch contract requires, from the registered P0 store.
// The caller only supplies the human-facing (slug, taskId); nothing identity-bearing is
// trusted from the queue line.
export function resolveTaskRef(root, { slug, taskId }) {
  if (typeof slug !== 'string' || !slug || typeof taskId !== 'string' || !taskId) return { error: 'INVALID_ARGS' }
  const database = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
  if (!existsSync(database)) return { error: 'P0_ABSENT' }
  const db = openSqliteReadOnly(database, { immutable: false })
  try {
    const row = db.prepare('SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1').get()
    if (!row) return { error: 'P0_NOT_REGISTERED' }
    const binding = JSON.parse(row.record_json)
    const mission = db.prepare("SELECT entity_id, generation FROM identities WHERE kind='mission' AND locator=? AND active=1").get(`projects/${slug}`)
    if (!mission) return { error: 'MISSION_NOT_FOUND' }
    const task = db.prepare("SELECT entity_id, generation FROM identities WHERE kind='task' AND locator=? AND active=1").get(`${mission.entity_id}/${taskId}`)
    if (!task) return { error: 'TASK_NOT_FOUND' }
    return {
      taskRef: {
        workspaceId: binding.registryWorkspaceId,
        workspaceKey: binding.workspaceKey,
        missionId: mission.entity_id,
        missionGeneration: mission.generation,
        taskEntityId: task.entity_id,
        taskGeneration: task.generation,
        taskId,
      },
    }
  } catch (error) {
    return { error: 'P0_READ_FAILED', detail: error?.message ?? String(error) }
  } finally {
    db.close()
  }
}
