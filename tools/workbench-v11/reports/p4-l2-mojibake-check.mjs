// Verify the canonicalPath mojibake hypothesis rigorously.
//
// The binding stores canonicalPath as "D:\\鎶€鏈鍙戦儴\\agent-team" while the
// real repo root is "D:\\技术研发部\\agent-team". Are these the same path after
// Unicode normalisation, or genuinely different strings?
//
// Also test: does the stored path RESOLVE to an existing directory? A path that
// contains mojibake usually does not exist on disk.
//
// READ-ONLY.
import { DatabaseSync } from 'node:sqlite'
import { resolve, join } from 'node:path'
import { existsSync, statSync } from 'node:fs'
import { writeFileSync } from 'node:fs'

const REPO = 'D:/技术研发部/agent-team'
const P0 = resolve(REPO, '.agent-team-workbench-p0/p0.sqlite3')
const db = new DatabaseSync(`file:${P0.replace(/\\/g, '/')}?mode=ro&immutable=1`)
db.exec('PRAGMA query_only=ON;')
const b = db.prepare('SELECT * FROM bindings').get()

const out = []
const stored = b.canonical_path
const real = REPO

out.push('=== string comparison ===')
out.push(`  stored canonical_path : ${JSON.stringify(stored)}`)
out.push(`  real repo root        : ${JSON.stringify(real)}`)
out.push(`  strict equal          = ${stored === real}`)
out.push(`  length stored/real    = ${stored.length} / ${real.length}`)
out.push('')

out.push('=== codepoints of the differing region ===')
const norm = (s) => s.normalize('NFC')
out.push(`  NFC equal             = ${norm(stored) === norm(real)}`)
const sa = [...stored]; const ra = [...real]
out.push(`  stored codepoints     = ${sa.map((c) => c.codePointAt(0).toString(16)).join(' ')}`)
out.push(`  real   codepoints     = ${ra.map((c) => c.codePointAt(0).toString(16)).join(' ')}`)
out.push('')

out.push('=== does the stored path exist on disk? ===')
const storedNorm = stored.replace(/\\/g, '/')
out.push(`  stored path exists    = ${existsSync(storedNorm)}`)
out.push(`  real path exists      = ${existsSync(real)}`)
if (!existsSync(storedNorm)) {
  out.push('  => the stored path points at a directory that DOES NOT EXIST')
  out.push('  => the mojibake is real corruption, not a display artefact')
}
out.push('')

out.push('=== what the corruption looks like ===')
// The classic pattern: UTF-8 bytes of CJK decoded as GBK (or vice versa).
const repaired = Buffer.from(stored, 'latin1').toString('utf8')
out.push(`  latin1->utf8 repair attempt: ${JSON.stringify(repaired)}`)
out.push(`  repair == real?           = ${repaired === real}`)
out.push('')
out.push('=== conclusion ===')
if (stored !== real && !existsSync(storedNorm)) {
  out.push('  canonicalPath is genuinely corrupted (mojibake): it differs byte-wise')
  out.push('  from the real root AND does not resolve to an existing directory.')
  out.push('  => guard clause A (canonicalPath != str(root)) fires for a REASON,')
  out.push('     not spuriously: the recorded path is wrong.')
} else {
  out.push('  canonicalPath may be a formatting difference only; needs the')
  out.push('  binding row inspected further.')
}

writeFileSync(join(process.env.TEMP, 'p4-l2-mojibake.txt'), out.join('\n') + '\n')
process.stdout.write(out.join('\n') + '\n')
