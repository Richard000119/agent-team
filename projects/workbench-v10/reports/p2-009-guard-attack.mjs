// P2-009 独立复审 · 场景 G：__r5_guard__ 全树指纹能否兜住「旧账本文件被删」
//
// 攻击：真实工作区里删掉一个**非 workbench-v10** 项目目录下的账本文件，
//       看 __r5_guard__ 的 D-4 三级守卫是否判负。
//
// 做法：把真实 projects/ 树复制到临时根，在临时根里删文件，
//       然后用**真实的** diffTreeFingerprints + suiteWritableRepoPrefixes
//       复刻 __r5_guard__ 的归因判定逻辑。
import { mkdtempSync, rmSync, mkdirSync, readdirSync, copyFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  REPO_ROOT, treeFingerprint, diffTreeFingerprints,
  suiteWritableRepoPrefixes,
} from '../../../plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs'

function copyTree(src, dst) {
  mkdirSync(dst, { recursive: true })
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, e.name); const d = join(dst, e.name)
    if (e.isDirectory()) copyTree(s, d)
    else if (e.isFile()) copyFileSync(s, d)
  }
}

const SUITE_WRITABLE_PREFIXES = suiteWritableRepoPrefixes()
const norm = (p) => p.replace(/\\/g, '/')

function guardVerdict(before, after) {
  const treeDiff = diffTreeFingerprints(before, after)
  const allDiffPaths = [...treeDiff.changed, ...treeDiff.added, ...treeDiff.removed]
  // 套件没有登记过任何写入（攻击场景：外部删除）
  const auditPaths = new Set()
  const attributable = allDiffPaths.filter((rel) => auditPaths.has(join(REPO_ROOT, rel)))
  const unattributable = allDiffPaths.filter((rel) => !auditPaths.has(join(REPO_ROOT, rel)))
  const suspicious = unattributable.filter((rel) => {
    const n = norm(rel)
    return SUITE_WRITABLE_PREFIXES.some((prefix) => {
      const p = norm(prefix)
      return n === p || n.startsWith(p.endsWith('/') ? p : p + '/')
    })
  })
  const failures = []
  if (attributable.length !== 0) failures.push(`attributable=${attributable.length}`)
  if (suspicious.length !== 0) failures.push(`suspicious=${suspicious.length} ${JSON.stringify(suspicious)}`)
  return { treeDiff, attributable, unattributable, suspicious, failures }
}

console.log('=== 场景 G-1：删除 workbench-v10/tasks.json（套件可写前缀内） ===')
{
  const root = mkdtempSync(join(tmpdir(), 'p2009-g1-'))
  try {
    copyTree(join(REPO_ROOT, 'projects'), join(root, 'projects'))
    const before = treeFingerprint(root)
    unlinkSync(join(root, 'projects', 'workbench-v10', 'tasks.json'))
    const after = treeFingerprint(root)
    // 注意：treeDiff 用的是 root-relative 路径，而 suspicious 判定用 join(REPO_ROOT, rel)
    const g = guardVerdict(before, after)
    console.log(`  removed = ${JSON.stringify(g.treeDiff.removed)}`)
    console.log(`  suspicious = ${JSON.stringify(g.suspicious)}`)
    console.log(`  failures = ${JSON.stringify(g.failures)}`)
    console.log(`  => __r5_guard__ 会判负吗？ ${g.failures.length > 0 ? 'YES' : 'NO'}`)
  } finally { rmSync(root, { recursive: true, force: true }) }
}

console.log('\n=== 场景 G-2：删除 workbench-v09/tasks.json（套件可写前缀外） ===')
{
  const root = mkdtempSync(join(tmpdir(), 'p2009-g2-'))
  try {
    copyTree(join(REPO_ROOT, 'projects'), join(root, 'projects'))
    const before = treeFingerprint(root)
    unlinkSync(join(root, 'projects', 'workbench-v09', 'tasks.json'))
    const after = treeFingerprint(root)
    const g = guardVerdict(before, after)
    console.log(`  removed = ${JSON.stringify(g.treeDiff.removed)}`)
    console.log(`  suspicious = ${JSON.stringify(g.suspicious)}`)
    console.log(`  failures = ${JSON.stringify(g.failures)}`)
    console.log(`  => __r5_guard__ 会判负吗？ ${g.failures.length > 0 ? 'YES' : 'NO'}`)
    console.log(`  套件可写前缀 = ${JSON.stringify(SUITE_WRITABLE_PREFIXES)}`)
  } finally { rmSync(root, { recursive: true, force: true }) }
}

console.log('\n=== 场景 G-3：删除一个「基线旧账本」集合之外的新文件（对照） ===')
{
  const root = mkdtempSync(join(tmpdir(), 'p2009-g3-'))
  try {
    copyTree(join(REPO_ROOT, 'projects'), join(root, 'projects'))
    const before = treeFingerprint(root)
    // 造一个并发方自己的目录 + 文件，模拟「并发新增后被删」
    mkdirSync(join(root, 'projects', 'p2-009-stress-x'), { recursive: true })
    const after0 = treeFingerprint(root)
    const mid = guardVerdict(before, after0)
    console.log(`  (新增外部目录) added=${JSON.stringify(mid.treeDiff.added)} suspicious=${JSON.stringify(mid.suspicious)} failures=${JSON.stringify(mid.failures)}`)
  } finally { rmSync(root, { recursive: true, force: true }) }
}
