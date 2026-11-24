// P2-010 并发稳定性证明（真实 projects/ 压力 + 新基线判据）。
//
// 目的：证明本次返工**同时**满足两条硬要求：
//   ① 「删除基线内的真实旧账本文件」→ 验收判负（F1）；
//   ② 真实并发下「别的会话建了又删自己的临时目录」→ 验收**不**假红
//      （D-1 的假红修复**不得回退**）。
//
// 【绝不触碰真实账本】
// 压力写入器只在真实 projects/ 下创建 **p2010-stress-** 前缀的临时项目目录，
// 并在写入过程中反复删除它们 —— 这正是 D-1 复现实验里造出的「并发消失」。
// 它**绝不**删除 projects/ 下任何既有项目的文件。
// 退出时逐个核对绝对路径（必须在 projects/ 之内且带 p2010-stress- 前缀）后删除，
// 并打印创建数与残留数，供报告如实登记。
//
// 用法：node projects/workbench-v10/reports/p2-010-concurrency-proof.mjs [rounds]
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const PROJECTS_DIR = join(REPO_ROOT, 'projects')
const STRESS_PREFIX = 'p2010-stress-'
const ROUNDS = Number(process.argv[2] || 3)

const LEDGER_FILES = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']

function safeRm(abs) {
  for (let i = 0; i < 15; i += 1) {
    try {
      rmSync(abs, { recursive: true, force: true })
      return true
    } catch {
      const until = Date.now() + 60
      while (Date.now() < until) { /* busy wait */ }
    }
  }
  return false
}

/** 压力写入器：在真实 projects/ 下反复建目录 + 写文件 + 删目录。 */
function startStressWriter(stopSignal) {
  const created = []
  const pid = process.pid
  let round = 0
  const timer = setInterval(() => {
    round += 1
    const slug = `${STRESS_PREFIX}${pid}-${round}`
    const dir = join(PROJECTS_DIR, slug)
    try {
      mkdirSync(dir, { recursive: true })
      created.push(dir)
      // 写一半账本文件就删掉 —— 这正是 D-1 复现里造出的「目录已建、
      // 账本尚未写齐就被删」以及「快照与复核之间消失」的形态。
      writeFileSync(join(dir, 'project.json'), `{"slug":"${slug}"}\n`, 'utf8')
      writeFileSync(join(dir, 'tasks.json'), '{"tasks":[]}\n', 'utf8')
      if (round % 2 === 0) {
        // 立刻删掉：制造「并发消失」
        safeRm(dir)
      }
      if (round % 7 === 0) {
        // 补写齐再删：制造「目录存在但文件不全」的形态
        for (const f of LEDGER_FILES) {
          if (!existsSync(join(dir, f))) writeFileSync(join(dir, f), '{}\n', 'utf8')
        }
        safeRm(dir)
      }
    } catch {
      /* 并发下的竞态，忽略 */
    }
  }, 15)
  stopSignal.stop = () => clearInterval(timer)
  stopSignal.created = created
  return stopSignal
}

/** 清理所有 p2010-stress- 目录，逐个核对绝对路径。 */
function cleanupStress(created) {
  let removed = 0
  let skipped = 0
  for (const abs of created) {
    const resolved = resolve(abs)
    const base = resolved.split(/[\\/]/).pop()
    const inside = resolved.startsWith(PROJECTS_DIR + '\\') || resolved.startsWith(PROJECTS_DIR + '/')
    if (!inside || !base.startsWith(STRESS_PREFIX)) {
      skipped += 1
      console.log('  SKIP (路径核对失败):', resolved)
      continue
    }
    if (safeRm(resolved)) removed += 1
  }
  // 兜底：扫描并清掉任何残留的 p2010-stress-* 目录
  let leftovers = []
  try {
    leftovers = readdirSync(PROJECTS_DIR).filter((n) => n.startsWith(STRESS_PREFIX))
    for (const n of leftovers) {
      const abs = resolve(join(PROJECTS_DIR, n))
      if (!abs.startsWith(PROJECTS_DIR)) continue
      safeRm(abs)
    }
  } catch { /* ignore */ }
  const stillThere = readdirSync(PROJECTS_DIR).filter((n) => n.startsWith(STRESS_PREFIX))
  return { removed, skipped, leftoverBefore: leftovers.length, leftoverAfter: stillThere.length, stillThere }
}

/** 跑一轮 Captain 验收命令（异步 spawn —— spawnSync 会阻塞事件循环，
 *  压力写入器的 setInterval 永远不会被调度，那样就测不到真并发）。 */
function runAcceptance() {
  return new Promise((resolvePromise) => {
    const child = spawn(
      process.execPath,
      [
        '--test',
        'test/project-identity.test.js',
        'test/relation-store.test.js',
        'test/legacy-adapters.test.js',
        'test/acceptance-v2.test.js',
      ],
      { cwd: join(REPO_ROOT, 'plugin', 'dsh-agent-team'), stdio: ['ignore', 'pipe', 'pipe'] },
    )
    let out = ''
    child.stdout.on('data', (d) => { out += d.toString() })
    child.stderr.on('data', (d) => { out += d.toString() })
    child.on('close', (code) => resolvePromise({ code, out }))
  })
}

function parseCounts(out) {
  const g = (re) => {
    const m = out.match(re)
    return m ? Number(m[1]) : null
  }
  return {
    tests: g(/tests (\d+)/),
    pass: g(/pass (\d+)/),
    fail: g(/fail (\d+)/),
    skipped: g(/skipped (\d+)/),
  }
}

const rounds = []
let totalCreated = 0
let totalRemoved = 0
let leftoverTotal = 0

for (let r = 1; r <= ROUNDS; r += 1) {
  console.log(`\n=== 第 ${r}/${ROUNDS} 轮：真实 projects/ 并发压力下跑验收命令 ===`)
  const stress = startStressWriter({})
  // 让压力写入器先跑起来，产生真实的并发写入
  await new Promise((r2) => setTimeout(r2, 400))
  const res = await runAcceptance()
  stress.stop()
  const c = parseCounts(res.out)
  const cl = cleanupStress(stress.created)
  totalCreated += stress.created.length
  totalRemoved += cl.removed
  leftoverTotal += cl.leftoverAfter

  console.log('  压力写入器创建的目录数 :', stress.created.length)
  console.log('  清理后残留数           :', cl.leftoverAfter)
  console.log('  验收结果               :', JSON.stringify(c), 'exit=', res.code)
  const ok = res.code === 0 && c.fail === 0 && c.tests !== null && cl.leftoverAfter === 0
  console.log('  本轮结论               :', ok ? 'PASS ✅' : 'FAIL ❌')
  rounds.push({ round: r, counts: c, exitCode: res.code, stressDirs: stress.created.length, leftover: cl.leftoverAfter, ok })
}

console.log('\n=== 汇总 ===')
for (const r of rounds) {
  console.log(`  第${r.round}轮: ${r.counts.tests} tests / ${r.counts.pass} pass / ${r.counts.fail} fail  exit=${r.exitCode}  压力目录=${r.stressDirs} 残留=${r.leftover}`)
}
console.log('  压力目录合计创建 =', totalCreated, ' 清理 =', totalRemoved, ' 残留合计 =', leftoverTotal)
const allPass = rounds.every((r) => r.ok)
console.log('\nVERDICT:', allPass ? `${rounds.length}/${rounds.length} 轮在真实并发压力下全部通过（D-1 假红修复未回退）` : '存在失败轮次 ❌')
process.exit(allPass ? 0 : 1)
