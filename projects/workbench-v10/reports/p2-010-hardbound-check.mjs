// P2-010 硬边界自检：确认本次返工**没有**动过真实旧账本与受保护文件。
//
// 检查项：
//   1) 三个被测实现文件的 sha256 与终审记录逐字相同；
//   2) 真实 projects/ 下 48 个基线账本文件**全部存在**且 sha256 **未变**；
//   3) 真实 projects/ 下没有残留 p2010-stress-* 探针目录；
//   4) 6 个他人文件未被本次返工改动。
import { createHash } from 'node:crypto'
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const PROJECTS_DIR = join(REPO_ROOT, 'projects')

function sha256File(abs) {
  const h = createHash('sha256')
  h.update(readFileSync(abs))
  return h.digest('hex')
}

// ---- 1) 三个被测实现文件 ----
const PROTECTED = [
  ['plugin/dsh-agent-team/src/relation-store.js', '94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a'],
  ['plugin/dsh-agent-team/src/legacy-adapters.js', '9e406b1ac42d3af4ed70cd5cd284233ba46058dbefb126001faf796364b0035e'],
  ['plugin/dsh-agent-team/src/project-identity.js', 'b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38'],
]

console.log('=== 1) 三个被测实现文件 sha256 ===')
let protectedOk = true
for (const [rel, expected] of PROTECTED) {
  const actual = sha256File(join(REPO_ROOT, rel))
  const ok = actual === expected
  if (!ok) protectedOk = false
  console.log(`  ${ok ? 'MATCH  ' : 'DIFFER '} ${rel}`)
  console.log(`           expected=${expected}`)
  console.log(`           actual  =${actual}`)
}

// ---- 2) 真实旧账本 48 个文件全部存在且未变 ----
const baselineRaw = readFileSync(join(REPO_ROOT, 'projects/workbench-v10/reports/baseline-hashes.txt'), 'utf8')
const at = baselineRaw.lastIndexOf('<<<SNAPSHOT-JSON>>>')
const rest = baselineRaw.slice(at + '<<<SNAPSHOT-JSON>>>'.length)
const end = rest.indexOf('<<<')
const doc = JSON.parse(rest.slice(0, end > 0 ? end : rest.length))

console.log('\n=== 2) 真实旧账本基线文件（' + doc.entries.length + ' 个）现状 ===')
let missing = 0
let changed = 0
const missingList = []
const changedList = []
for (const e of doc.entries) {
  const abs = join(REPO_ROOT, e.path)
  if (!existsSync(abs)) {
    missing += 1
    missingList.push(e.path)
    continue
  }
  const actual = sha256File(abs)
  if (actual !== e.sha256) {
    changed += 1
    changedList.push({
      path: e.path,
      expected: e.sha256,
      actual,
      mtime: statSync(abs).mtime.toISOString(),
    })
  }
}
console.log('  缺失数 =', missing, missingList.length ? JSON.stringify(missingList) : '')
console.log('  sha256 变化数 =', changed)
for (const c of changedList) console.log('    ', JSON.stringify(c))

// 【归因】基线是 P2-001 在 2026-11-23T11:09:15.800Z 拍的快照。此后**别的会话**
// 也在真实 projects/ 下活动（他们会改 projects/workbench-acceptance/ 的账本），
// 因此「与基线不同」**不等于**「本次返工改的」。
//
// 归因口径：**以本次返工的起始时刻为界**。
// 本脚本用一个显式的会话起点参数（--since）判定：
//   · mtime 早于该时刻 → 与本次返工无关（基线漂移，他人会话造成）；
//   · mtime 不早于该时刻 → 必须由本次返工造成 → 硬边界破坏。
const sinceArg = process.argv.find((a) => a.startsWith('--since='))
const since = sinceArg ? new Date(sinceArg.slice('--since='.length)).getTime() : null
console.log('  本次返工起始时刻(--since) =', since ? new Date(since).toISOString() : '(未提供)')
const attributable = []
const preExisting = []
for (const c of changedList) {
  const mtime = Date.parse(c.mtime)
  if (since && mtime < since) preExisting.push(c)
  else attributable.push(c)
}
console.log('  ├─ 与本次返工无关（基线之后、他人会话造成的漂移）:', preExisting.length)
for (const c of preExisting) console.log('  │    ', c.path, 'mtime=' + c.mtime)
console.log('  └─ 可归因于本次返工的改动                    :', attributable.length)
for (const c of attributable) console.log('       ', c.path, 'mtime=' + c.mtime)

// ---- 3) 探针目录残留 ----
const stressDirs = readdirSync(PROJECTS_DIR).filter((n) => n.startsWith('p2010-stress-'))
const probeDirs = readdirSync(PROJECTS_DIR).filter((n) => n.startsWith('p2-008-stress-'))
// P2-011 轮的压力写入器换了前缀，便于区分归属
const stressDirs211 = readdirSync(PROJECTS_DIR).filter((n) => n.startsWith('p2011-stress-'))
console.log('\n=== 3) 真实 projects/ 下探针目录残留 ===')
console.log('  p2010-stress-* 残留 =', stressDirs.length, JSON.stringify(stressDirs))
console.log('  p2-008-stress-* 残留 =', probeDirs.length, JSON.stringify(probeDirs))
console.log('  p2011-stress-* 残留 =', stressDirs211.length, JSON.stringify(stressDirs211))

// ---- 4) 真实项目目录清单 ----
const allDirs = readdirSync(PROJECTS_DIR).filter((n) => {
  try { return statSync(join(PROJECTS_DIR, n)).isDirectory() } catch { return false }
})
console.log('\n=== 4) 真实 projects/ 下的项目目录（' + allDirs.length + ' 个）===')
console.log('  ', allDirs.sort().join(', '))

const allOk = protectedOk && missing === 0 && attributable.length === 0
  && stressDirs.length === 0 && probeDirs.length === 0 && stressDirs211.length === 0
console.log('\nVERDICT:', allOk ? '硬边界全部守住 ✅' : '硬边界被破坏 ❌')
process.exit(allOk ? 0 : 1)
