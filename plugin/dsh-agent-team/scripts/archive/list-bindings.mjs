// 只读：列出当前控制根下的指挥绑定（回答“能不能下发给总指挥”的现场事实）。
//   node scripts/list-bindings.mjs
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const CONTROL = 'D:/技术研发部/agent-team'
const dbFile = join(CONTROL, '.agent-team-session-roots', 'roots.sqlite3')
if (!existsSync(dbFile)) { console.log('roots store missing:', dbFile); process.exit(0) }
const indexPath = join(CONTROL, '.agent-team-manager', 'workspaces.json')
const index = existsSync(indexPath) ? JSON.parse(readFileSync(indexPath, 'utf8')) : { workspaces: [] }
const nameOf = scope => scope === '*' ? '（全局槽位 *）' : (index.workspaces.find(w => w.workspaceId === scope)?.canonicalRoot ?? scope)

const db = new DatabaseSync(dbFile, { readOnly: true })
try {
  const rows = db.prepare('SELECT binding_id,slot,scope,session_id,revision,value FROM bindings').all()
  for (const row of rows) {
    let value = {}
    try { value = JSON.parse(row.value || '{}') } catch { /* keep empty */ }
    console.log(JSON.stringify({
      slot: row.slot,
      scope: row.scope,
      workspace: nameOf(row.scope),
      sessionId: row.session_id,
      revision: row.revision,
      modelState: value.modelState ?? null,
    }))
  }
  if (!rows.length) console.log('(no bindings)')
  const counts = {}
  for (const row of rows) counts[row.slot] = (counts[row.slot] ?? 0) + 1
  console.log('slot counts:', JSON.stringify(counts))
} finally { db.close() }
