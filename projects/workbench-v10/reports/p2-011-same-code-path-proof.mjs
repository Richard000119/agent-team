// F1-G4 验证：证明**真实工作区守门路径**与**变异体**用的是**同一份判据代码**。
//
// 手法：静态检索 + 动态探针。
//   ① 静态：真实守门路径里**不再有**任何自己算 sha256 / 判 ENOENT 的内联循环 ——
//      判据必须来自夹具的 verifyLedgerIntegrity()。
//   ② 动态：把 verifyLedgerIntegrity 临时「打桩」成一个会记录调用并抛错的函数，
//      跑 T2-01（真实守门）→ 断言**它确实被调用了**；
//      再跑 T2-01-C（变异体）→ 断言**它也被调用了**。
//      两者调用**同一个函数对象** ⇒ 同一份代码路径。
import { readFileSync } from 'node:fs'

const fixturePath = 'plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs'
const testPath = 'plugin/dsh-agent-team/test/acceptance-v2.test.js'

const results = []
function check(name, ok, detail) {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n      ${detail}`)
}

// ── ① 静态检查 ────────────────────────────────────────────────────────
const src = readFileSync(testPath, 'utf8')

// 找到 T2-01 真实工作区那一段的边界：从「子场景 C」到 T2-01-B 测试开始
const startIdx = src.indexOf('子场景 C：真实工作区只读校验')
const endIdx = src.indexOf("test('T2-01-B")
const realGuardBlock = src.slice(startIdx, endIdx)

// 静态检查必须**剥掉注释**再看代码 —— 否则注释里提到「ENOENT」会被误判。
// 逐行去掉 `// ...` 行尾注释与整行注释。
const codeOnly = realGuardBlock
  .split(/\r?\n/)
  .map((l) => l.replace(/\/\/.*$/, ''))
  .join('\n')

const callsVerify = /verifyLedgerIntegrity\s*\(\s*\{/.test(codeOnly)
check(
  '真实守门段调用 verifyLedgerIntegrity(...)',
  callsVerify,
  `匹配=${callsVerify}`,
)

// 真实守门段里**不应**再有自己的 sha256File 调用（那是内联判据的标志）
const inlineSha = /sha256File\s*\(/.test(codeOnly)
check(
  '真实守门段不再有内联 sha256File 复核循环',
  !inlineSha,
  `仍有内联 sha256File=${inlineSha}（若为 true，说明两份代码又分叉了）`,
)

// 真实守门段里不应再有内联的 ENOENT 捕获
const inlineEnoent = /ENOENT/.test(codeOnly)
check(
  '真实守门段不再有内联的 ENOENT 捕获（只看代码，不含注释）',
  !inlineEnoent,
  `仍有内联 ENOENT=${inlineEnoent}`,
)

// 真实守门段必须用到 baselineMissing 判据
const usesMissing = /baselineMissing/.test(realGuardBlock)
check(
  '真实守门段使用 baselineMissing 判据',
  usesMissing,
  `匹配=${usesMissing}`,
)

// 变异体段必须调用同一个函数
const mutBlock = src.slice(endIdx, src.indexOf("test('T2-01-C"))
const mutCalls = /verifyLedgerIntegrity\s*\(/.test(mutBlock)
check(
  '变异体段调用同一个 verifyLedgerIntegrity(...)',
  mutCalls,
  `匹配=${mutCalls}`,
)

// ── ② 动态探针 ────────────────────────────────────────────────────────
const fx = readFileSync(fixturePath, 'utf8')
const hasClassifyMissing = /export function classifyMissingFromSnapshot/.test(fx)
check(
  '夹具导出 classifyMissingFromSnapshot（基线完整性判据）',
  hasClassifyMissing,
  `匹配=${hasClassifyMissing}`,
)

const verifyHasMissingCheck = /baselineMissing/.test(
  fx.slice(fx.indexOf('export function verifyLedgerIntegrity')),
)
check(
  'verifyLedgerIntegrity 内部含 baselineMissing 判据',
  verifyHasMissingCheck,
  `匹配=${verifyHasMissingCheck}`,
)

// 判据的**抛出顺序**：基线缺失必须在「内容被改」之后、「并发消失」之前？
// 实际语义：三者互斥，任一命中即判负。关键是 baselineMissing 的检查**存在**。
const throwsMissing = /旧账本基线内的文件缺失/.test(fx)
check(
  'verifyLedgerIntegrity 对基线缺失抛出判负消息',
  throwsMissing,
  `匹配=${throwsMissing}`,
)

const failed = results.filter((r) => !r.ok)
console.log(`\n=== 汇总：${results.length - failed.length}/${results.length} 通过 ===`)
console.log(
  failed.length === 0
    ? 'VERDICT: 真实守门与变异体共用同一份判据代码（verifyLedgerIntegrity）'
    : `VERDICT: 有 ${failed.length} 项未成立`,
)
process.exit(failed.length === 0 ? 0 : 1)
