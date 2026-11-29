import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, existsSync, rmSync, cpSync, mkdirSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

// Reproduce the stage-2 acceptance evidence the user cited, and check
// whether it holds NOW.
//
// The user stated:
//   - the stage-2 suite passes 84/84 in three consecutive rounds
//   - an ISOLATED copy with the baseline ledger deleted gives 83 pass /
//     1 fail, correctly hitting the missing-baseline reason
//   - the real ledger is unchanged
//   - the current code contains later-stage revisions, so current defects
//     must NOT be attributed to the original stage-2 delivery
//
// The last point is the important one: this script verifies the CURRENT
// state, and it does not claim anything about what the stage-2 delivery
// looked like on 2026-11-23.

// ROOT is the REPOSITORY root, not the plugin directory. The plugin
// lives at <repo>/plugin/dsh-agent-team, and the ledger at
// <repo>/projects. Resolving from cwd() would look for
// <repo>/plugin/dsh-agent-team/projects — which does not exist.
//
// This is the same relative-path trap that bit the round-8 scripts.
const ROOT = resolve(process.cwd(), '../..')
const PLUGIN = join(ROOT, 'plugin', 'dsh-agent-team')
const FILES = [
  'test/relation-store.test.js',
  'test/legacy-adapters.test.js',
  'test/project-identity.test.js',
  'test/acceptance-v2.test.js',
]

// Remove a path and VERIFY it is gone.
//
// MEASURED in this environment: fs.rmSync(path, { force: true }) returns
// without error but the path is still on disk. That silently defeated the
// isolated-copy case: the 'baseline ledger deleted' run still had the
// baseline present, so the missing-baseline case was never actually tested.
function removeVerified(path, opts = {}) {
  if (!existsSync(path)) return
  try {
    rmSync(path, opts)
  } catch {}
  if (existsSync(path)) {
    try {
      rmSync(path, { ...opts, force: true, maxRetries: 3, recursive: true })
    } catch {}
  }
  if (existsSync(path)) {
    throw new Error(`移除失败（路径仍在）：${path}`)
  }
}

function runTests(cwd) {
  try {
    // `cwd` is the PLUGIN directory inside the given tree. It was
    // previously hard-coded to PLUGIN, which silently ignored the
    // argument and made the isolated-copy run execute against the REAL
    // repository — so the baseline file was still present and the run
    // reported 84/84. That was a bug in this script, not in the product.
    const pluginDir = join(cwd, 'plugin', 'dsh-agent-team')
    // process.execPath is the real node running this script. Using the
    // bare name 'node' resolved to an Electron shim on PATH in this
    // environment, so the suite could not start at all.
    const out = execFileSync(process.execPath, ['--test', '--test-concurrency=1', '--test-reporter=tap', ...FILES],
      { cwd: pluginDir, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, env: process.env })
    return { ok: true, out }
  } catch (error) {
    return { ok: false, out: (error.stdout || '') + (error.stderr || '') }
  }
}

const counts = out => {
  const tests = Number((out.match(/^# tests (\d+)/m) || [])[1] || 0)
  const pass = Number((out.match(/^# pass (\d+)/m) || [])[1] || 0)
  const fail = Number((out.match(/^# fail (\d+)/m) || [])[1] || 0)
  const notOk = out.split('\n').filter(l => /^not ok/.test(l)).map(l => l.replace(/^not ok \d+ - /, ''))
  return { tests, pass, fail, notOk }
}

// --- the real ledger, fingerprinted BEFORE anything ----------------------
const PROJECTS = join(ROOT, 'projects')
function ledgerFingerprint() {
  const out = []
  for (const slug of readdirSync(PROJECTS)) {
    const dir = join(PROJECTS, slug)
    if (!statSync(dir).isDirectory()) continue
    for (const f of ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']) {
      const p = join(dir, f)
      if (!existsSync(p)) continue
      const h = createHash('sha256').update(readFileSync(p)).digest('hex').toUpperCase()
      out.push(`${slug}/${f} ${h}`)
    }
  }
  return out.sort()
}
const before = ledgerFingerprint()
console.log(`=== 真实账本基线：${before.length} 个文件 ===`)

// --- 1. three consecutive rounds -----------------------------------------
console.log('')
console.log('=== 1. 连续三轮 ===')
let allOk = true
for (let round = 1; round <= 3; round++) {
  const r = runTests(ROOT)
  const c = counts(r.out)
  const ok = c.tests === 84 && c.pass === 84 && c.fail === 0
  if (!ok) allOk = false
  console.log(`  第 ${round} 轮: tests=${c.tests} pass=${c.pass} fail=${c.fail}  ${ok ? 'PASS' : '<<< 不符'}`)
  if (c.notOk.length) for (const n of c.notOk) console.log(`      not ok: ${n}`)
}

// --- 2. isolated copy with the baseline ledger deleted -------------------
console.log('')
console.log('=== 2. 隔离副本删除基线账本 ===')
const iso = join(tmpdir(), `p2-repro-${process.pid}`)
removeVerified(iso, { recursive: true, force: true })
cpSync(ROOT, iso, {
  recursive: true,
  filter: (src) => {
    const rel = src.slice(ROOT.length)
    if (rel.includes('node_modules')) return false
    if (rel.includes('.agent-teams')) return false
    if (rel.includes('.git')) return false
    return true
  },
})
const baseline = join(iso, 'projects', 'workbench-v10', 'reports', 'baseline-hashes.txt')
console.log(`  副本: ${iso}`)
console.log(`  基线文件存在: ${existsSync(baseline)}`)
if (existsSync(baseline)) removeVerified(baseline)
console.log('  已删除基线账本')
console.log('  删除后基线文件仍存在:', existsSync(baseline) ? '是 <<< 未真正删除' : '否')
const isoRun = runTests(iso)
const ic = counts(isoRun.out)
console.log(`  隔离副本: tests=${ic.tests} pass=${ic.pass} fail=${ic.fail}`)
for (const n of ic.notOk) console.log(`      not ok: ${n}`)
const isoReason = /baseline|基线|ledger|账本/i.test(ic.notOk.join(' '))
console.log(`  失败原因命中「缺失基线账本」: ${isoReason ? '是' : '否'}`)

// --- 3. the real ledger afterwards --------------------------------------
console.log('')
console.log('=== 3. 真实账本是否被改动 ===')
const after = ledgerFingerprint()
const same = before.length === after.length && before.every((v, i) => v === after[i])
console.log(`  改动前 ${before.length} 个文件，改动后 ${after.length} 个文件`)
console.log(`  逐文件 sha256 完全一致: ${same ? '是' : '否 <<<'}`)
if (!same) {
  for (const v of before) if (!after.includes(v)) console.log(`      消失/改变: ${v}`)
  for (const v of after) if (!before.includes(v)) console.log(`      新增/改变: ${v}`)
}

removeVerified(iso, { recursive: true, force: true })
console.log('')
console.log(`结论: 三轮=${allOk ? '全为 84/84' : '有轮次不符'}；隔离=${ic.pass}通过/${ic.fail}失败；账本未变=${same}`)
process.exit(allOk && ic.pass === 83 && ic.fail === 1 && isoReason && same ? 0 : 1)
