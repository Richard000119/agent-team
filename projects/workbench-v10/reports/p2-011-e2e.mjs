// P2-011 —— 「真实守门路径」端到端复现（Captain 手法的工作区副本等价物）
//
// Captain 的手法：备份后**真删** `projects/workbench-v09/tasks.json`（11094 字节），
// 跑完整验收命令 → t11（P2-010）之后仍是 tests=68 pass=68 fail=0 exit=0（绿灯）。
//
// 终审硬约束：**不得删除或改写真实旧账本文件**。
// 因此本脚本：
//   ① 把整个 `plugin/` + `projects/` 复制到**临时根**；
//   ② 在临时根里删掉那个**真实基线**旧账本文件（11094 字节，同一个文件）；
//   ③ 在临时根里跑**完全相同的验收命令**；
//   ④ 断言：**必须判负**（fail ≥ 1 且 exit ≠ 0）。
//
// 真实工作区全程只读；脚本结束时会校验真实文件仍完好（11094 字节 + 原 sha256）。
import { mkdtempSync, cpSync, rmSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url)).replace(/^\/([A-Za-z]:)/, '$1')
const VICTIM_REL = 'projects/workbench-v09/tasks.json'
const VICTIM_SHA = '8906961c2e7bab153e59e0804fc86f15514a1ee6090ce26dcff6caa856c9bad9'

function run(cmd, args, cwd) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => { out += d.toString() })
    child.stderr.on('data', (d) => { out += d.toString() })
    child.on('close', (code) => resolve({ code, out }))
  })
}

const tmp = mkdtempSync(join(tmpdir(), 'p2011-e2e-'))
console.log(`临时根: ${tmp}`)
let verdict = 'UNKNOWN'
try {
  cpSync(join(REPO_ROOT, 'plugin'), join(tmp, 'plugin'), { recursive: true })
  cpSync(join(REPO_ROOT, 'projects'), join(tmp, 'projects'), { recursive: true })

  const victim = join(tmp, VICTIM_REL)
  const bytes = statSync(victim).size
  console.log(`临时根内受害文件字节数: ${bytes}`)
  rmSync(victim)
  console.log(`已在临时根内删除: ${VICTIM_REL}`)

  console.log('--- 在临时根内跑完整验收命令 ---')
  const { code, out } = await run(
    process.execPath,
    [
      '--test',
      'test/project-identity.test.js',
      'test/relation-store.test.js',
      'test/legacy-adapters.test.js',
      'test/acceptance-v2.test.js',
    ],
    join(tmp, 'plugin', 'dsh-agent-team'),
  )

  const tests = /tests (\d+)/.exec(out)?.[1] ?? '?'
  const pass = /pass (\d+)/.exec(out)?.[1] ?? '?'
  const fail = /fail (\d+)/.exec(out)?.[1] ?? '?'
  console.log(`临时根内结果: tests=${tests} pass=${pass} fail=${fail} exit=${code}`)

  const hitsMsg = out.includes('旧账本基线内的文件缺失')
  const failedNodes = out.split(/\r?\n/).filter((l) => l.startsWith('✖'))
  console.log('--- 判负用例名 ---')
  failedNodes.slice(0, 8).forEach((l) => console.log('  ' + l))

  const neg = code !== 0 && fail !== '0' && fail !== '?'
  console.log('')
  console.log(neg
    ? `PASS: 删掉基线内旧账本文件后，完整验收命令判负（exit=${code}, fail=${fail}）`
    : 'FAIL: 验收命令仍是绿灯 —— 漏洞未封')
  console.log(hitsMsg
    ? 'PASS: 判负消息命中「旧账本基线内的文件缺失」'
    : 'FAIL: 未见「旧账本基线内的文件缺失」消息')
  verdict = neg && hitsMsg ? 'PASS' : 'FAIL'
} finally {
  rmSync(tmp, { recursive: true, force: true })
  console.log('')
  console.log(`临时根已清理: ${tmp}`)
  const realVictim = join(REPO_ROOT, VICTIM_REL)
  const exists = existsSync(realVictim)
  const b = exists ? statSync(realVictim).size : -1
  const h = exists ? createHash('sha256').update(readFileSync(realVictim)).digest('hex') : ''
  console.log(`真实工作区受害文件: exists=${exists} bytes=${b} sha256=${h}`)
  console.log(h === VICTIM_SHA
    ? 'PASS: 真实文件完好且 sha256 与原值一致'
    : 'FAIL: 真实文件 sha256 不符！')
}

console.log('')
console.log(`VERDICT: ${verdict}`)
process.exit(verdict === 'PASS' ? 0 : 1)
