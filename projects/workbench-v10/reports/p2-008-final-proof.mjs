// P2-008 final proof: 5 consecutive stability rounds of the Captain acceptance
// command, RUNNING WHILE a background writer hammers the real projects/ tree.
//
// This is the acceptance criterion for D-1: "5 consecutive 66/66 rounds, of
// which at least 1 round passes under real projects/ concurrent-write
// conditions". Here EVERY round runs under concurrency.
//
// The stress writer creates and removes project directories under the real
// projects/ with the prefix 'p2-008-stress-'; every created path is deleted
// before the harness exits and the created paths are printed for auditing.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const REPO = resolve(process.cwd())
const REPORTS = join(REPO, 'projects', 'workbench-v10', 'reports')
const REAL_PROJECTS = join(REPO, 'projects')
const STRESS_PREFIX = 'p2-008-stress-'
const LEDGER_FILES = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']
const ROUNDS = 5

const safeRm = (dir) => {
  for (let i = 0; i < 15; i += 1) {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 })
      return true
    } catch {
      try {
        const { Atomics, Int32Array, SharedArrayBuffer } = globalThis
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 80)
      } catch { /* ignore */ }
    }
  }
  return false
}

// ---- background stress writer on the REAL projects/ tree ----
const touched = []
const created = new Set()
let stop = false
let rounds = 0

function writer() {
  if (stop) return
  rounds += 1
  const name = `${STRESS_PREFIX}${process.pid}-${rounds}`
  const dir = join(REAL_PROJECTS, name)
  try {
    mkdirSync(dir, { recursive: true })
    created.add(dir)
    touched.push(dir)
    for (const f of LEDGER_FILES) writeFileSync(join(dir, f), `stress ${f}\n`, 'utf8')
  } catch { /* ignore */ }
  try {
    const partial = join(REAL_PROJECTS, `${name}-partial`)
    mkdirSync(partial, { recursive: true })
    created.add(partial)
    touched.push(partial)
  } catch { /* ignore */ }
  if (rounds % 3 === 0) {
    for (const d of [...created]) {
      const bn = d.split('-').pop() ?? ''
      if (bn === String(rounds) || bn === `${String(rounds)}-partial`) continue
      if (safeRm(d)) created.delete(d)
    }
  }
}
const timer = setInterval(writer, 15)

const summary = []
let failedRounds = 0
try {
  for (let round = 1; round <= ROUNDS; round += 1) {
    const startedAt = new Date().toISOString()
    // NOTE: must be async — spawnSync blocks the event loop, so the
    // setInterval stress writer would never fire and the round would NOT
    // actually run under concurrency pressure.
    const r = await new Promise((res) => {
      const child = spawn(
        process.execPath,
        ['--test', 'test/project-identity.test.js', 'test/relation-store.test.js', 'test/legacy-adapters.test.js', 'test/acceptance-v2.test.js'],
        { cwd: join(REPO, 'plugin', 'dsh-agent-team'), stdio: ['ignore', 'pipe', 'pipe'] },
      )
      let out = ''
      child.stdout.on('data', (d) => { out += d.toString('utf8') })
      child.stderr.on('data', (d) => { out += d.toString('utf8') })
      child.on('close', (code) => res({ status: code, out }))
    })
    const out = r.out
    const finishedAt = new Date().toISOString()
    const rawName = `p2-008-stability-round${round}.txt`
    writeFileSync(join(REPORTS, rawName), out, 'utf8')
    const num = (re) => Number((out.match(re) || [])[1] ?? 0)
    const entry = {
      round,
      startedAt,
      finishedAt,
      exitCode: r.status,
      tests: num(/^.*tests (\d+)$/m),
      pass: num(/^.*pass (\d+)$/m),
      fail: num(/^.*fail (\d+)$/m),
      skipped: num(/^.*skipped (\d+)$/m),
      rawOutput: rawName,
      underRealProjectsConcurrency: true,
    }
    if (entry.fail > 0 || entry.exitCode !== 0) failedRounds += 1
    summary.push(entry)
    console.log(`round ${round}: tests=${entry.tests} pass=${entry.pass} fail=${entry.fail} exit=${entry.exitCode} (under concurrency)`)
  }
} finally {
  stop = true
  clearInterval(timer)
  let cleaned = 0
  let failed = 0
  const projectsRoot = resolve(REAL_PROJECTS)
  for (const d of created) {
    const abs = resolve(d)
    if (!abs.startsWith(projectsRoot + '\\') && !abs.startsWith(projectsRoot + '/')) { failed += 1; continue }
    if (!abs.split(/[\\/]/).pop().startsWith(STRESS_PREFIX)) { failed += 1; continue }
    if (!existsSync(abs)) continue
    if (safeRm(abs)) cleaned += 1
    else failed += 1
  }
  console.log(`--- stress cleanup: removed=${cleaned} failed=${failed} ---`)
  const leftovers = touched.filter((d) => existsSync(d))
  console.log(`--- leftover check: ${leftovers.length} ---`)
  for (const d of leftovers) console.log('   !! LEFTOVER:', d)
  console.log(`--- stress dirs created in real projects/: ${touched.length} (all under prefix ${STRESS_PREFIX}) ---`)
}

const doc = {
  command: 'cd plugin/dsh-agent-team && node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js',
  note: 'Every round ran WHILE a background writer created/removed project directories under the real projects/ tree (prefix p2-008-stress-).',
  rounds: ROUNDS,
  failedRounds,
  allPassed: failedRounds === 0,
  stress: {
    prefix: STRESS_PREFIX,
    dirsCreated: touched.length,
    dirsLeftover: touched.filter((d) => existsSync(d)).length,
  },
  summary,
}
const sumPath = join(REPORTS, 'p2-008-stability-summary.json')
writeFileSync(sumPath, JSON.stringify(doc, null, 2), 'utf8')
console.log('---')
console.log(`rounds=${ROUNDS} failedRounds=${failedRounds} allPassed=${doc.allPassed}`)
console.log('summary =', sumPath)
process.exit(doc.allPassed ? 0 : 1)
