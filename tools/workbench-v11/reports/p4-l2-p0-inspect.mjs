// Read-only p0 inspection for the L-2 acceptance check.
// Uses file:...?mode=ro&immutable=1 so the DB can never be written, and prints
// to stdout via process.stdout.write (PowerShell's pipeline was swallowing it).
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'

const path = resolve(process.argv[2] ?? '.agent-team-workbench-p0/p0.sqlite3')
const uri = `file:${path.replace(/\\/g, '/')}?mode=ro&immutable=1`
const db = new DatabaseSync(uri)
db.exec('PRAGMA query_only=ON;')

const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()
const out = []
for (const t of tables) {
  let n = 'ERR'
  try { n = db.prepare(`SELECT COUNT(*) AS n FROM "${t.name}"`).get().n } catch { /* ignore */ }
  out.push({ table: t.name, rows: n })
}
process.stdout.write(JSON.stringify(out, null, 1) + '\n')

// identities sample — what is actually registered
try {
  const cols = db.prepare('PRAGMA table_info(identities)').all().map((c) => c.name)
  process.stdout.write('\nidentities columns: ' + cols.join(', ') + '\n')
  const rows = db.prepare('SELECT * FROM identities LIMIT 5').all()
  for (const r of rows) process.stdout.write('  ' + JSON.stringify(r).slice(0, 300) + '\n')
  const total = db.prepare('SELECT COUNT(*) AS n FROM identities').get().n
  process.stdout.write('identities total = ' + total + '\n')
} catch (e) {
  process.stdout.write('identities err: ' + e.message + '\n')
}
