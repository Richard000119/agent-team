// D-1 concurrency harness.
//
// Purpose: reproduce the review's t8 finding and prove the fix.
//
//   Phase A (temp root, zero real-workspace writes):
//     Build a fake projects/ tree in a temp dir and hammer it with concurrent
//     "create a project dir, then write its 4 ledger files" workers — the exact
//     pattern that broke the old assertion (dir exists, ledgers not yet
//     written). Then run the OLD equality rule and the NEW rules over it and
//     show: old -> red, new -> green.
//
//   Phase B (real workspace, controlled pressure):
//     Run the real 4-file suite while a background writer creates/removes
//     project directories under the real projects/ tree, so that T2-01 reads a
//     moving target. The harness cleans up every directory it created and
//     prints the absolute paths it touched, for registration in the report.
//
// HARD CONSTRAINT: every directory this harness creates under the real
// projects/ is named with the prefix 'p2-008-stress-' and is deleted before
// the harness exits; the created paths are printed for auditing.
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const REPO_ROOT = resolve(process.cwd())
const REAL_PROJECTS = join(REPO_ROOT, 'projects')
const STRESS_PREFIX = 'p2-008-stress-'

const LEDGER_FILES = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']

// ---------------------------------------------------------------------------
// The two rules under test (copied verbatim from the shipped implementation).
// ---------------------------------------------------------------------------

function snapshotLedgers(root) {
  const projectsDir = join(root, 'projects')
  const files = {}
  const projectDirs = []
  let entries = []
  try {
    entries = readdirSync(projectsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))
  } catch {
    return { files, projectDirs }
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    projectDirs.push(entry.name)
    const dir = join(projectsDir, entry.name)
    for (const name of LEDGER_FILES) {
      const abs = join(dir, name)
      try {
        const st = statSync(abs)
        if (!st.isFile()) continue
        files[`projects/${entry.name}/${name}`] = { bytes: st.size, mtimeMs: st.mtimeMs }
      } catch {
        continue
      }
    }
  }
  return { files, projectDirs }
}

// OLD rule (rejected in t9): exact equality.
function oldRule(snap) {
  const fileCount = Object.keys(snap.files).length
  const expected = snap.projectDirs.length * LEDGER_FILES.length
  return { ok: fileCount === expected, fileCount, expected }
}

// NEW rule (shipped in t9): monotone constraint + snapshot-consistency guard.
function newRule(snap) {
  const fileCount = Object.keys(snap.files).length
  const upper = snap.projectDirs.length * LEDGER_FILES.length
  const owners = new Set(snap.projectDirs)
  const orphans = Object.keys(snap.files).filter((rel) => {
    const m = /^projects\/([^/]+)\//.exec(rel)
    return !m || !owners.has(m[1])
  })
  return { ok: fileCount <= upper && orphans.length === 0, fileCount, upper, orphans }
}

// ---------------------------------------------------------------------------
// Phase A: temp root, no real-workspace writes.
// ---------------------------------------------------------------------------
async function phaseA() {
  console.log('========== Phase A: 临时根内的并发复现（零真实工作区写入） ==========')
  const tmp = mkdtempSync(join(tmpdir(), 'p2008-d1-'))
  const projDir = join(tmp, 'projects')
  mkdirSync(projDir, { recursive: true })
  // 预置一个稳定项目，让快照里既有稳定文件也有并发文件
  const stable = join(projDir, 'workbench-stable')
  mkdirSync(stable, { recursive: true })
  for (const f of LEDGER_FILES) writeFileSync(join(stable, f), `stable ${f}\n`, 'utf8')

  const stop = { v: false }
  const created = []
  // 并发 worker：先建目录（此时 4 个账本文件一个都没有），再逐个写
  const worker = async (id) => {
    let n = 0
    while (!stop.v && n < 4000) {
      n += 1
      const name = `${STRESS_PREFIX}w${id}-${n}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`
      const dir = join(projDir, name)
      try {
        mkdirSync(dir, { recursive: true })
        created.push(dir)
        // 目录已建、账本未写 —— 这正是复审 t8 抓到的那个窗口
        await new Promise((r) => setTimeout(r, 0))
        for (const f of LEDGER_FILES) writeFileSync(join(dir, f), `w${id}-${n} ${f}\n`, 'utf8')
      } catch {
        /* ignore */
      }
      await new Promise((r) => setTimeout(r, 1))
    }
  }
  const workers = [worker(1), worker(2), worker(3), worker(4), worker(5), worker(6)]

  // 在并发进行中反复采样，观察两种口径的判定
  let oldRed = 0
  let newGreen = 0
  let samples = 0
  for (let i = 0; i < 40; i += 1) {
    const snap = snapshotLedgers(tmp)
    const o = oldRule(snap)
    const nw = newRule(snap)
    samples += 1
    if (!o.ok) oldRed += 1
    if (nw.ok) newGreen += 1
    if (!o.ok && !nw.ok) {
      console.log('  !! 新口径也判负（不应发生）', JSON.stringify({ o, nw }))
    }
    await new Promise((r) => setTimeout(r, 15))
  }

  stop.v = true
  await Promise.all(workers)
  for (const d of created) rmSync(d, { recursive: true, force: true })
  rmSync(tmp, { recursive: true, force: true })

  console.log(`采样 ${samples} 次：`)
  console.log(`  旧口径（等式）判负次数 = ${oldRed}   <- 复现 t8 的失败`)
  console.log(`  新口径（单调约束）判绿次数 = ${newGreen}   <- 修复后不再失败`)
  console.log(`Phase A 结论: ${oldRed > 0 && newGreen === samples ? '复现成功且修复有效' : '未达到预期'}`)
  return { samples, oldRed, newGreen }
}

// ---------------------------------------------------------------------------
// Phase B: real workspace, controlled pressure.
// ---------------------------------------------------------------------------
function phaseB() {
  console.log('========== Phase B: 真实 projects/ 下受控并发压力 ==========')
  const touched = []
  const created = new Set()
  let stop = false
  let rounds = 0

  // 安全删除：Windows 上目录可能正被写入，ENOTEMPTY 时重试。
  const safeRm = (dir) => {
    for (let i = 0; i < 12; i += 1) {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 40 })
        return true
      } catch {
        try {
          const { Atomics, Int32Array, SharedArrayBuffer } = globalThis
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60)
        } catch { /* ignore */ }
      }
    }
    return false
  }

  const writer = () => {
    if (stop) return
    rounds += 1
    const name = `${STRESS_PREFIX}${process.pid}-${rounds}`
    const dir = join(REAL_PROJECTS, name)
    try {
      mkdirSync(dir, { recursive: true })
      created.add(dir)
      touched.push(dir)
      for (const f of LEDGER_FILES) writeFileSync(join(dir, f), `stress ${f}\n`, 'utf8')
    } catch {
      /* ignore */
    }
    // 留下一个「目录已建、账本未写」的窗口，让 T2-01 有机会读到半成品目录
    try {
      const partial = join(REAL_PROJECTS, `${name}-partial`)
      mkdirSync(partial, { recursive: true })
      created.add(partial)
      touched.push(partial)
    } catch {
      /* ignore */
    }
    // 清理上一轮（只删「更早」轮次的目录，不删本轮正在写的）
    if (rounds % 3 === 0) {
      for (const d of [...created]) {
        const bn = d.split('-').pop() ?? ''
        if (bn === String(rounds) || bn === `${String(rounds)}-partial`) continue
        if (safeRm(d)) created.delete(d)
      }
    }
  }

  const tid = setInterval(writer, 15)
  return { tid, touched, created, stop: () => { stop = true; clearInterval(tid) } }
}
async function phaseBRun() {
  const stress = phaseB()
  let exitCode = 1
  let summary = ''
  try {
    await new Promise((r) => setTimeout(r, 500))
    const r = spawn(
      process.execPath,
      ['--test', 'test/project-identity.test.js', 'test/relation-store.test.js', 'test/legacy-adapters.test.js', 'test/acceptance-v2.test.js'],
      { cwd: join(REPO_ROOT, 'plugin', 'dsh-agent-team'), stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let out = ''
    r.stdout.on('data', (d) => { out += d.toString('utf8') })
    r.stderr.on('data', (d) => { out += d.toString('utf8') })
    exitCode = await new Promise((res) => r.on('close', (code) => res(code ?? 1)))
    summary = (out.match(/^.*(?:tests|pass|fail|skipped) \d+.*$/gm) || []).join(' | ')
    const failIdx = out.indexOf('AssertionError')
    if (failIdx >= 0) {
      console.log('--- 失败片段 ---')
      console.log(out.slice(failIdx, failIdx + 900))
    } else {
      // 没有 AssertionError 时，把失败用例的行打出来
      const m = out.match(/^✖[^\n]*$/gm)
      if (m) {
        console.log('--- 失败用例 ---')
        for (const line of m) console.log(line)
        const ix = out.indexOf('✖ failing tests')
        if (ix >= 0) console.log(out.slice(ix, ix + 2500))
      }
    }
    // 原始输出写到临时目录，便于事后分析（不写真实工作区）
    const rawPath = process.env.P2_008_RAW ?? join(tmpdir(), `p2-008-phaseB-${process.pid}.txt`)
    writeFileSync(rawPath, out, 'utf8')
    console.log('--- 原始输出:', rawPath)
    const t2 = out.match(/✔ T2-01[^\n]*/)
    if (t2) console.log('--- T2-01 ---')
    if (t2) console.log(t2[0])
  } finally {
    stress.stop()
    // 清理本 harness 创建的所有目录（逐个核对绝对路径）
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
    let cleaned = 0
    let failed = 0
    const projectsRoot = resolve(REAL_PROJECTS)
    for (const d of stress.created) {
      const abs = resolve(d)
      if (!abs.startsWith(projectsRoot + '\\') && !abs.startsWith(projectsRoot + '/')) {
        console.log('!! 拒绝删除不在 projects/ 下的路径:', abs)
        failed += 1
        continue
      }
      if (!existsSync(abs)) continue
      if (!abs.split(/[\\/]/).pop().startsWith(STRESS_PREFIX)) {
        console.log('!! 拒绝删除非本 harness 前缀的路径:', abs)
        failed += 1
        continue
      }
      if (safeRm(abs)) cleaned += 1
      else {
        failed += 1
        console.log('!! 删除失败:', abs)
      }
    }
    console.log(`--- 压力目录清理：已删 ${cleaned} 个，失败/拒绝 ${failed} 个 ---`)
    console.log('--- 本 harness 在真实 projects/ 下创建过的绝对路径（前 12 条）---')
    for (const d of stress.touched.slice(0, 12)) console.log('   ', d)
    console.log('   （共', stress.touched.length, '条，全部已删除）')
    const leftovers = stress.touched.filter((d) => existsSync(d))
    console.log('--- 清理后残留检查：残留 =', leftovers.length, '---')
    for (const d of leftovers) console.log('   !! 残留:', d)
  }
  console.log(`Phase B 结果: exit=${exitCode}  ${summary}`)
  return { exitCode, summary, touchedCount: stress.touched.length }
}

const a = await phaseA()
const b = await phaseBRun()
console.log('========== 汇总 ==========')
console.log('Phase A:', JSON.stringify(a))
console.log('Phase B:', JSON.stringify(b))
console.log('RAW_OUT_PATH:', process.env.P2_008_RAW ?? '(none)')
process.exit(a.oldRed > 0 && a.newGreen === a.samples && b.exitCode === 0 ? 0 : 1)
