// Captain probe for B-6 (run-suite.mjs truncation) — SELF-CONTAINED version.
//
// It does NOT nest the wrapper. It runs the raw `node --test` child ONCE with
// a large maxBuffer and measures the child's true stdout size, then compares
// that against Node's documented 1 MiB spawnSync default.
//
//   child stdout size  >  1 MiB  =>  the wrapper's output is truncated,
//                                   the TAP summary is cut off,
//                                   the wrapper cannot derive its counters,
//                                   and it exits 1 even though every test passed.
//
// READ-ONLY with respect to the repo: the suite writes only into TEMP roots.
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..', '..')
const PLUGIN = join(REPO, 'plugin', 'dsh-agent-team')
const SUITE_FILES = readdirSync(join(PLUGIN, 'test'))
  .filter((f) => f.endsWith('.test.js'))
  .map((f) => join('test', f))
  .sort()

const DEFAULT_MAXBUFFER = 1024 * 1024

console.log(`node ${process.version}`)
console.log(`spawnSync default maxBuffer : ${DEFAULT_MAXBUFFER} bytes (1 MiB)`)
console.log(`suite files (${SUITE_FILES.length}) : ${SUITE_FILES.join(', ')}`)
console.log('')
console.log('--- running the raw child ONCE with a 64 MiB cap ---')

const r = spawnSync(
  process.execPath,
  ['--test', '--test-concurrency=1', ...SUITE_FILES],
  {
    cwd: PLUGIN,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env },
  },
)

const out = (r.stdout || '') + (r.stderr || '')
const bytes = Buffer.byteLength(out, 'utf8')

const summary = out.match(/^# (tests|pass|fail|skipped|todo|duration_ms) .*$/gm) || []
const hasSummary = summary.some((l) => l.startsWith('# tests '))

console.log(`child exit status        : ${r.status}`)
console.log(`child stdout+stderr size : ${bytes} bytes`)
console.log(`TAP summary present      : ${hasSummary}`)
console.log('')
console.log('--- TAP summary (from the untruncated run) ---')
for (const line of summary) console.log('  ' + line)
console.log('')
console.log('--- what the wrapper (1 MiB default) would receive ---')
const truncated = Buffer.from(out, 'utf8').subarray(0, DEFAULT_MAXBUFFER).toString('utf8')
const truncatedHas = truncated.includes('# tests ')
console.log(`  bytes delivered by wrapper : ${Buffer.byteLength(truncated, 'utf8')} (capped at ${DEFAULT_MAXBUFFER})`)
console.log(`  TAP summary present there  : ${truncatedHas}`)
console.log('')
console.log(`VERDICT: child output is ${(bytes / DEFAULT_MAXBUFFER).toFixed(2)}x the 1 MiB cap`)
console.log(`  wrapper would DELIVER the summary? ${truncatedHas ? 'yes' : 'NO — summary is cut off'}`)
console.log(`  wrapper's exit code would be   : ${truncatedHas ? r.status : '1 (fallback: res.status is undefined when the child is killed by the buffer cap)'}`)
process.exit(0)
