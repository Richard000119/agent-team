// t5 · 变异体证明矩阵 —— 逐条记录「去掉/挪动守门 ⇒ 测试是否转红」。
//
// 设计纪律（吸取 t5 期间的两次事故）：
//   1. **每个变异体只在 TEMP 副本上做**，绝不写真实仓库路径。
//      副本用绝对路径构造，写操作一律指向副本内部。
//   2. **每个变异体落盘后先 `node --check` 语法自检** —— 假红（语法错误导致
//      全盘失败）同样不合格，必须与「守门被测出」区分开。
//   3. **前置完整性校验**：运行前先比对真实源码的 sha256 与预期值；不一致就
//      拒绝运行（避免在脏文件上做实验，也避免实验留下脏文件）。
//   4. 跑完立刻用 sha256 复核真实源码逐字未变。
//
// 用法：node projects/workbench-v11/reports/t5-mutation-matrix.mjs
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const REPO = fileURLToPath(new URL('../../..', import.meta.url))
const PKG = join(REPO, 'plugin', 'dsh-agent-team')

// 前置完整性校验用的预期值 —— 与 t5 交付版本一致（见 P3-006 报告 §2）。
const EXPECTED_SHA = {
  'src/relation-store.js': 'dffba2a3f4b4bfe35893a700338a53f95149ab6648e5622de5ca1cdc0eab9896',
  'src/loop-store.js': 'd9c5054b253a0303fa0689e768db42a96bd6d09af228e946e89c583b4e44b846',
}

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')

const MUTATIONS = [
  {
    id: 'M1',
    name: '删除 hostVerified 通道守门（缺陷 1 主变异体）',
    file: 'src/relation-store.js',
    from: '  if (src.hostVerified !== undefined && src.hostVerified !== null) {',
    to: '  if (false && src.hostVerified !== undefined && src.hostVerified !== null) {',
    test: 'test/relation-store.test.js',
  },
  {
    id: 'M2',
    name: 'hostVerified 守门改为「静默忽略」（不再抛错，仍继续登记）',
    file: 'src/relation-store.js',
    from: `  if (src.hostVerified !== undefined && src.hostVerified !== null) {
    throw storeFault(
      'PLAN_HOST_VERIFICATION_UNSUPPORTED',`,
    to: `  if (false) {
    throw storeFault(
      'PLAN_HOST_VERIFICATION_UNSUPPORTED',`,
    test: 'test/relation-store.test.js',
  },
  {
    id: 'M3',
    name: '删除 rework 的 taskId 守门（缺陷 2 主变异体）',
    file: 'src/loop-store.js',
    from: '    if (previousTaskId !== taskId) {',
    to: '    if (false && previousTaskId !== taskId) {',
    test: 'test/loop-store.test.js',
  },
  {
    id: 'M4',
    name: '把 rework 的 taskId 守门挪到建 Attempt 之后（顺序约束变异体）',
    file: 'src/loop-store.js',
    from: `    const previousTaskId = previousAttempt.payload.taskId
    if (previousTaskId !== taskId) {
      throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, '返工的 taskId 与被退回提交所属任务不一致', {
        field: 'taskId',
        expected: { missionId: previousAttempt.missionId, taskId: previousTaskId },
        actual: { missionId, taskId },
      })
    }

    let attemptId = previousAttemptId`,
    to: `    const previousTaskId = previousAttempt.payload.taskId

    let attemptId = previousAttemptId`,
    test: 'test/loop-store.test.js',
  },
  {
    id: 'M5',
    name: 'rework 的 taskId 守门只比 missionId（回退到 t3 的半截校验）',
    file: 'src/loop-store.js',
    from: '    if (previousTaskId !== taskId) {',
    to: '    if (previousAttempt.missionId !== missionId) {',
    test: 'test/loop-store.test.js',
  },
]

// ---- 前置完整性校验 --------------------------------------------------------
console.log('=== t5 · 变异体证明矩阵 ===')
console.log('')
console.log('--- 前置完整性校验（真实仓库必须逐字等于交付版本）---')
let preflightOk = true
for (const [rel, expect] of Object.entries(EXPECTED_SHA)) {
  const actual = sha(join(PKG, rel))
  const ok = actual === expect
  if (!ok) preflightOk = false
  console.log(`  ${rel}: ${actual} ${ok ? '✔ MATCH' : `✘ MISMATCH（预期 ${expect}）`}`)
}
if (!preflightOk) {
  console.log('')
  console.log('ABORT：真实源码与交付版本不一致，拒绝在脏文件上做变异实验。')
  process.exit(2)
}
console.log('  ⇒ 前置校验通过，可以开始。')
console.log('')

/** 在 TEMP 副本上跑一个变异体，绝不写真实仓库。 */
function runMutation(m) {
  const work = join(tmpdir(), `t5-mut-${m.id}-`)
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  // 复制整个包（源码 + 测试），副本内的一切写操作都指向这个绝对路径。
  cpSync(PKG, join(work, 'pkg'), { recursive: true })

  const workPkg = join(work, 'pkg')
  const target = join(workPkg, m.file)
  const original = readFileSync(target, 'utf8')

  if (!original.includes(m.from)) {
    return { skipped: `锚点未命中（副本内源码与预期不符）：${m.name}` }
  }
  const mutated = original.replace(m.from, m.to)
  if (mutated === original) {
    return { skipped: `变异体与原文相同：${m.name}` }
  }
  writeFileSync(target, mutated, 'utf8')

  // 语法自检 —— 假红必须被排除。
  let syntaxOk = true
  let syntaxMsg = ''
  try {
    execFileSync(process.execPath, ['--check', target], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (err) {
    syntaxOk = false
    syntaxMsg = `${err.stdout ?? ''}${err.stderr ?? ''}`.slice(0, 400)
  }
  if (!syntaxOk) {
    return { skipped: `语法自检失败（假红，不计入）：${syntaxMsg}` }
  }

  let out = ''
  try {
    out = execFileSync(process.execPath, ['--test', m.test], {
      cwd: workPkg,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch (err) {
    out = `${err.stdout ?? ''}${err.stderr ?? ''}`
  }

  const pick = (re) => {
    const hit = out.match(re)
    return hit ? Number(hit[1]) : -1
  }
  const failing = [...out.matchAll(/^✖ (.+?) \(\d/gm)].map((x) => x[1])

  rmSync(work, { recursive: true, force: true })
  return {
    tests: pick(/^ℹ tests (\d+)$/m),
    pass: pick(/^ℹ pass (\d+)$/m),
    fail: pick(/^ℹ fail (\d+)$/m),
    failing,
  }
}

for (const m of MUTATIONS) {
  const realFile = join(PKG, m.file)
  const beforeHash = sha(realFile)
  const r = runMutation(m)
  const afterHash = sha(realFile)

  console.log(`[${m.id}] ${m.name}`)
  console.log(`      目标文件: ${m.file}`)
  if (r.skipped) {
    console.log(`      SKIP: ${r.skipped}`)
    console.log('')
    continue
  }
  console.log(`      语法自检: PASS（node --check）`)
  console.log(`      结果: tests=${r.tests} pass=${r.pass} fail=${r.fail} ⇒ ${r.fail > 0 ? 'RED ✔（守门被测出）' : 'GREEN ✘（守门未被测出！）'}`)
  if (r.failing.length) {
    console.log('      转红用例:')
    for (const f of [...new Set(r.failing)]) console.log(`        - ${f}`)
  }
  console.log(`      真实仓库未被写入: ${beforeHash === afterHash ? '✔（sha256 逐字一致）' : '✘ 变了！'}`)
  console.log('')
}
