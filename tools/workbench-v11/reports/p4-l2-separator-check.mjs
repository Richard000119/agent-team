// Refine: the canonicalPath difference is a PATH SEPARATOR mismatch, not mojibake.
//
//   stored: "D:\技术研发部\agent-team"   (backslashes, codepoints 5c)
//   real  : "D:/技术研发部/agent-team"   (forward slashes, codepoints 2f)
// The CJK codepoints are IDENTICAL (6280 672f 7814 53d1 90e8).
//
// p0-store.py:415 compares `b['canonicalPath'] != str(root)`. What is `root`
// there? It comes from the caller. If the caller passes a POSIX-style root
// (forward slashes) while the binding stores a Windows-style path
// (backslashes), the comparison fails on PURE FORMATTING even though both
// denote the same directory.
//
// This matters for the FIX: rewriting the binding with a backslash path
// would NOT help; the correct value is whatever `root` is at compare time.
//
// READ-ONLY investigation.
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const REPO = 'D:/技术研发部/agent-team'
const P0 = resolve(REPO, '.agent-team-workbench-p0/p0.sqlite3')
const db = new DatabaseSync(`file:${P0.replace(/\\/g, '/')}?mode=ro&immutable=1`)
db.exec('PRAGMA query_only=ON;')
const b = db.prepare('SELECT * FROM bindings').get()

const out = []
out.push('=== 1. what exactly differs ===')
const stored = b.canonical_path
const real = REPO
out.push(`  stored : ${JSON.stringify(stored)}`)
out.push(`  real   : ${JSON.stringify(real)}`)
out.push(`  after normalising separators, equal? = ${stored.replace(/\\/g, '/') === real}`)
out.push(`  => the ONLY difference is the separator character.`)
out.push('')

out.push('=== 2. where does `root` come from at p0-store.py:415? ===')
const py = readFileSync('plugin/dsh-agent-team/src/p0-store.py', 'utf8')
const lines = py.split('\n')
for (let i = 0; i < lines.length; i++) {
  if (/root/.test(lines[i]) && /(enrich_read|read_sources|snapshot)/.test(lines.slice(Math.max(0, i - 6), i).join('\n'))) {
    out.push(`  L${i + 1}: ${lines[i].trim()}`)
  }
}
// find the call chain that supplies root
out.push('  --- root provenance ---')
lines.forEach((l, i) => {
  if (/def enrich_read/.test(l)) out.push(`  L${i + 1}: ${l.trim()}`)
  if (/root\s*=\s*/.test(l) && !/def /.test(l)) out.push(`  L${i + 1}: ${l.trim()}`)
  if (/enrich_read\(/.test(l)) out.push(`  L${i + 1}: ${l.trim()}`)
})
out.push('')

out.push('=== 3. does the p0 bridge pass the root as a string, and in what form? ===')
const bridge = readFileSync('plugin/dsh-agent-team/src/bridge.py', 'utf8').split('\n')
bridge.forEach((l, i) => {
  if (/root/.test(l) && /(workspace|workbench|path)/i.test(l)) out.push(`  bridge L${i + 1}: ${l.trim()}`)
})
out.push('')

out.push('=== 4. the two candidate repair values ===')
out.push(`  (a) Windows form  : ${JSON.stringify(stored)}`)
out.push(`  (b) POSIX form    : ${JSON.stringify(real)}`)
out.push('  Which one equals `str(root)` depends on how the caller passes root.')
out.push('  => the fix must use the SAME form the caller uses, else the guard')
out.push('     still fires. This is a precision point for the repair task.')
out.push('')

out.push('=== 5. registryWorkspaceId is an INDEPENDENT blocker regardless ===')
out.push(`  stored registry_id = ${b.registry_id}  (host workspace "harness")`)
out.push(`  request workspaceId = 24730db3-5382-4239-b570-8ab946ad1bd5  ("agent-team")`)
out.push(`  these are DIFFERENT workspaces -> clause B fires independently of the separator question.`)
out.push('')
out.push('=== 6. zero-write proof for this investigation ===')
const st = existsSync(P0) ? (await import('node:fs')).statSync(P0) : null
out.push(`  p0.sqlite3 bytes=${st?.size} mtime=${st?.mtime.toISOString()}`)
out.push(`  sha256=${createHash('sha256').update(readFileSync(P0)).digest('hex')}`)
out.push('  (must equal the pre-restart baseline 94fd183f… — see the baseline file)')

writeFileSync(join(process.env.TEMP, 'p4-l2-separator.txt'), out.join('\n') + '\n')
process.stdout.write(out.join('\n') + '\n')
