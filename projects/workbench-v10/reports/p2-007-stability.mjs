// P2-005-R1 stability proof: run the 4-file acceptance suite N consecutive times,
// save each round's raw output under reports/, and summarize pass/fail per round.
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const REPO_ROOT = resolve(process.cwd())
const PLUGIN = join(REPO_ROOT, 'plugin', 'dsh-agent-team')
const REPORTS = join(REPO_ROOT, 'projects', 'workbench-v10', 'reports')
const FILES = [
  'test/project-identity.test.js',
  'test/relation-store.test.js',
  'test/legacy-adapters.test.js',
  'test/acceptance-v2.test.js',
]
const rounds = Number(process.argv[2] ?? 5)

mkdirSync(REPORTS, { recursive: true })

const summary = []
let failedRounds = 0

for (let r = 1; r <= rounds; r += 1) {
  const started = new Date().toISOString()
  let out = ''
  let exitCode = 0
  try {
    out = execFileSync(process.execPath, ['--test', ...FILES], {
      cwd: PLUGIN,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 64 * 1024 * 1024,
    })
  } catch (err) {
    out = `${err.stdout ?? ''}${err.stderr ?? ''}`
    exitCode = typeof err.status === 'number' ? err.status : 1
  }
  const name = `p2-007-stability-round${r}.txt`
  writeFileSync(join(REPORTS, name), out, 'utf8')

  const pick = (label) => {
    const m = out.match(new RegExp(`${label}\\s+(\\d+)\\s*$`, 'm'))
    return m ? Number(m[1]) : null
  }
  const row = {
    round: r,
    startedAt: started,
    finishedAt: new Date().toISOString(),
    exitCode,
    tests: pick('tests'),
    pass: pick('pass'),
    fail: pick('fail'),
    skipped: pick('skipped'),
    rawOutput: `projects/workbench-v10/reports/${name}`,
  }
  summary.push(row)
  if (row.fail !== 0 || exitCode !== 0) failedRounds += 1
  console.log(
    `round ${r}: tests=${row.tests} pass=${row.pass} fail=${row.fail} skipped=${row.skipped} exit=${exitCode} -> ${name}`,
  )
}

const summaryText = JSON.stringify({
  command: `cd plugin/dsh-agent-team && node --test ${FILES.join(' ')}`,
  rounds,
  failedRounds,
  allPassed: failedRounds === 0,
  summary,
}, null, 2)
writeFileSync(join(REPORTS, 'p2-007-stability-summary.json'), summaryText, 'utf8')
console.log(`\n${rounds} rounds done, failedRounds=${failedRounds}, summary written to projects/workbench-v10/reports/p2-007-stability-summary.json`)
process.exit(failedRounds === 0 ? 0 : 1)
