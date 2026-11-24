// Run the D-1 concurrency reproduction N times and keep every raw output.
// Any run whose Phase B fails is preserved for analysis.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const REPO = resolve(process.cwd())
const REPORTS = join(REPO, 'projects', 'workbench-v10', 'reports')
const N = Number(process.argv[2] ?? 3)

const scratch = join(tmpdir(), 'p2-008-repro')
rmSync(scratch, { recursive: true, force: true })
mkdirSync(scratch, { recursive: true })

const summary = []
for (let i = 1; i <= N; i += 1) {
  const raw = join(scratch, `phaseB-run${i}.txt`)
  process.env.P2_008_RAW = raw
  const r = spawnSync(
    process.execPath,
    [join(REPORTS, 'p2-008-concurrency-repro.mjs')],
    { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, P2_008_RAW: raw }, timeout: 1800000, maxBuffer: 256 * 1024 * 1024 },
  )
  const out = (r.stdout ?? '').toString('utf8') + (r.stderr ?? '').toString('utf8')
  const a = out.match(/Phase A: (\{.*\})/)?.[1] ?? '?'
  const b = out.match(/Phase B: (\{.*?\})/)?.[1] ?? '?'
  const phaseBExit = out.match(/Phase B 结果: exit=(\d+)/)?.[1] ?? '?'
  const failed = out.match(/^✖ [^\n]*$/gm) ?? []
  const failDetail = failed.length ? failed.join(' ;; ') : '(none)'
  summary.push({ run: i, exit: r.status, phaseBExit, a, b, failed: failDetail })
  console.log(`run ${i}: harness exit=${r.status} phaseB exit=${phaseBExit} failed=[${failDetail}]`)
  console.log(`   ${a}`)
  console.log(`   ${b}`)
  if (existsSync(raw)) {
    // 复制到 reports/（仓库内，但属于本任务的可写范围）
    const dest = join(REPORTS, `p2-008-phaseB-run${i}.txt`)
    copyFileSync(raw, dest)
    console.log('   raw ->', dest)
  }
}

console.log('=== SUMMARY ===')
for (const s of summary) console.log(JSON.stringify(s))
const allOk = summary.every((s) => s.phaseBExit === '0')
console.log(allOk ? 'ALL RUNS PASSED under concurrency' : 'SOME RUNS FAILED')
process.exit(allOk ? 0 : 1)
