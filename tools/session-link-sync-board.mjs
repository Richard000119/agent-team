import { readFile, realpath } from 'node:fs/promises'
import { join, relative, isAbsolute, sep } from 'node:path'
import { withStoreFileLock, writeAtomicFile } from '../plugin/dsh-agent-team/src/store-file-lock.js'

const args = process.argv.slice(2)
function option(name) {
  const idx = args.indexOf(name)
  if (idx < 0 || idx + 1 >= args.length) return null
  const value = args[idx + 1]
  return typeof value === 'string' && value.length > 0 && !value.startsWith('--') ? value : null
}

const rootArg = option('--root')
if (!rootArg) throw new Error('--root required')
const root = await realpath(rootArg)
const boardPath = join(root, '.Codex', 'tasks', 'board.json')
const ledgerName = 'projects/session-link-review/tasks.json'
const ledgerPath = join(root, ledgerName)

async function assertInsideRoot(candidate) {
  const resolved = await realpath(candidate)
  const rel = relative(root, resolved)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) throw new Error('PATH_FORBIDDEN')
  return resolved
}

await assertInsideRoot(ledgerPath)
await assertInsideRoot(boardPath)

await withStoreFileLock(`${boardPath}.lock`, async () => {
  const safeBoardPath = await assertInsideRoot(boardPath)
  const safeLedgerPath = await assertInsideRoot(ledgerPath)
  const board = JSON.parse(await readFile(safeBoardPath, 'utf8'))
  const ledger = JSON.parse(await readFile(safeLedgerPath, 'utf8'))
  if (!Array.isArray(board?.tasks) || !Array.isArray(ledger?.tasks)) throw new Error('INVALID_BOARD_OR_LEDGER')
  const stamp = new Date().toISOString()
  const reason = option('--reason') || 'CLI sync'
  let changed = false
  for (const task of board.tasks) {
    if (String(task.execution_ledger ?? '').replaceAll('\\', '/') !== ledgerName) continue
    const row = ledger.tasks.find(item => item.id === (task.execution_task_id || task.id))
    if (!row) throw new Error(`Missing execution task: ${task.id}`)
    const states = { pending: 'Backlog', review: 'Reviewing' }
    let state = states[row.status] ?? task.state
    if (row.status === 'in_progress') state = task.id === 'SESS-002' ? 'Designing' : ['SESS-001', 'SESS-007', 'SESS-008'].includes(task.id) ? 'Testing' : 'Coding'
    const projection = { state, execution_status: row.status, execution_assignee: row.assignee ?? null, execution_updated_at: row.updated_at ?? null }
    projection.execution_review_passed = row.status === 'completed' && row.review?.approved === true
    const rework = row.status === 'blocked' && row.review?.approved === false
    projection.auto_trigger = task.id.startsWith('SESS-') && task.id !== 'SESS-008' && (!['completed', 'blocked'].includes(row.status) || rework)
    if (row.status === 'review') projection.next_agent = 'code-reviewer'
    if (row.status === 'completed') projection.next_agent = null
    if (rework) { projection.next_agent = 'coder'; projection.state = 'Coding' }
    if (Object.entries(projection).every(([key, value]) => task[key] === value)) continue
    Object.assign(task, projection)
    task.comments ??= []
    task.comments.push({ author: 'codex-commander', at: stamp, body: `${reason}; CLI=${row.status}` })
    task.updated_at = stamp
    changed = true
  }
  if (changed) {
    board.updated_at = stamp
    await writeAtomicFile(safeBoardPath, JSON.stringify(board, null, 2) + '\n')
  }
  console.log(JSON.stringify({ changed }))
})
