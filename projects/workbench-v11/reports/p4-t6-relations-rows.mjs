// P4-006 (t6): independent verification of the L-4 clarification —
// "自创建起 6 张表始终 0 行" (data layer never written) while
// "mtime 前移" is only a file-byte-level artifact.
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { statSync } from 'node:fs'

const p = resolve('projects/workbench-v10/data/relations.sqlite3')
const db = new DatabaseSync(`file:${p}?mode=ro&immutable=1`)
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name)
console.log('=== relations.sqlite3 row counts (read-only, immutable=1) ===')
let total = 0
for (const n of tables) {
  try {
    const c = db.prepare(`SELECT count(*) c FROM "${n}"`).get().c
    if (n !== 'user_version') total += c
    console.log(`  ${n.padEnd(16)} rows=${c}`)
  } catch (e) {
    console.log(`  ${n.padEnd(16)} -> ${e.message}`)
  }
}
console.log(`  TOTAL data rows across all tables = ${total}`)
db.close()
const st = statSync(p)
console.log(`\n  CreationTime   = ${st.birthtime.toISOString()}`)
console.log(`  LastWriteTime = ${st.mtime.toISOString()}`)
console.log(`  Length        = ${st.size}`)
