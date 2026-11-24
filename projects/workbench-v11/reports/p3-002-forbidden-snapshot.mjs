#!/usr/bin/env node
/**
 * P3-002 禁改文件与基线取证快照（供 qa-reviewer-m3 复审使用）
 *
 * 目的：给出「禁改 7 文件本批未触碰」与「基线逐字节原��」的可复核事实，
 *       而不是让复审方去猜。
 *
 * 重要口径（不可省略）：
 *   1. 禁改 7 文件中，有 5 个在**本批开工之前**就已被**另一会话**持续修改
 *      （阶段二 P2-012 复审已独立留档其 mtime 在 10:30–10:43 变动）。
 *      因此**静态 sha256 快照对这些文件不构成「本批未改」的证据**——
 *      它们的内容在复审期间仍可能继续变动。本工具改为记录
 *      「mtime + sha256 的时间序列」，让复审方能自行判断变动归属。
 *   2. `src/management.js` 与 `package.json` 自 2026-11-23 起 mtime 未变，
 *      对这两个文件静态 sha256 是有效证据。
 *   3. `src/relation-store.js` 的阶段二基线（94f49067…）由**阶段二复审报告**
 *      独立留档（见下方证据源），非本批自证。
 *
 * 用法：
 *   node projects/workbench-v11/reports/p3-002-forbidden-snapshot.mjs
 *   node projects/workbench-v11/reports/p3-002-forbidden-snapshot.mjs --watch 3
 */

import { createHash } from 'node:crypto'
import { readFileSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const REPO = resolve(HERE, '..', '..', '..')

/** 任务书明令不得修改的 7 个文件 + 2 个只读契约文件 */
const FORBIDDEN = [
  { path: 'plugin/dsh-agent-team/src/index.js', note: '禁改·另一会话在途' },
  { path: 'plugin/dsh-agent-team/src/client.js', note: '禁改·另一会话在途' },
  { path: 'plugin/dsh-agent-team/src/core.js', note: '禁改·另一会话在途' },
  { path: 'plugin/dsh-agent-team/src/management.js', note: '禁改' },
  { path: 'plugin/dsh-agent-team/src/manager-store.js', note: '禁改·另一会话在途' },
  { path: 'plugin/dsh-agent-team/lib/client.js', note: '禁改·另一会话在途' },
  { path: 'plugin/dsh-agent-team/package.json', note: '禁改' },
  { path: 'plugin/dsh-agent-team/src/project-identity.js', note: '只读·阶段二产物' },
  { path: 'plugin/dsh-agent-team/src/legacy-adapters.js', note: '只读·阶段二产物' },
  { path: 'projects/workbench-v11/artifacts/P3-001-loop-contract.md', note: '只读·契约' },
  { path: 'projects/workbench-v11/artifacts/P3-000-routing-and-host-scope.md', note: '只读·契约' },
]

/** 本批交付物（复审方应核对这些 sha256 是否与被审对象一致） */
const DELIVERED = [
  'plugin/dsh-agent-team/src/loop-store.js',
  'plugin/dsh-agent-team/test/loop-store.test.js',
  'plugin/dsh-agent-team/src/relation-store.js',
  'plugin/dsh-agent-team/test/relation-store.test.js',
  'plugin/dsh-agent-team/test/acceptance-v2.test.js',
  'plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs',
  'projects/workbench-v11/reports/ledger-compare.mjs',
  'projects/workbench-v11/artifacts/P3-002-loop-store.md',
]

/** 本批改动前的逐字节副本（复审方可直接 git diff --no-index 对比） */
const BASELINE_DIR = join(process.env.TEMP || '/tmp', 'p3-002-baseline')

/** 阶段二独立留档的基线（来源：projects/workbench-v10/reports/） */
const PHASE2_BASELINE = [
  {
    file: 'plugin/dsh-agent-team/src/relation-store.js',
    sha256: '94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a',
    bytes: 58718,
    mtime: '2026-11-23 18:30:49',
    source: 'projects/workbench-v10/reports/P2-006-review.md:47 / P2-012-final-review.md:30（阶段二独立复审留档，非本批自证）',
  },
  {
    file: 'plugin/dsh-agent-team/test/acceptance-v2.test.js',
    sha256: '1b7e770b23bc7d642f72d1a26dc717a861e8bf61d8cd369d5a995511b8b46d1b',
    bytes: 100856,
    mtime: '2026-11-24 09:58:21',
    source: 'projects/workbench-v10/reports/P2-012-final-review.md §1.2（阶段二独立复审留档）',
  },
  {
    file: 'plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs',
    sha256: '5478b5ec761d4f8ff23194e46c8baa8501b898c3fc6f251cbcfd0e48bd9a7fac',
    bytes: 38309,
    mtime: '2026-11-24 09:55:53',
    source: 'projects/workbench-v10/reports/P2-012-final-review.md §1.2（阶段二独立复审留档）',
  },
  {
    file: 'plugin/dsh-agent-team/test/acceptance-v2-doubles.mjs',
    sha256: '7f6ff65095948531bb4368d3c0caecae3887800145f598a906c1e9349bcd8462',
    bytes: null,
    mtime: '2026-11-23 18:43:51',
    source: 'projects/workbench-v10/reports/P2-006-review.md:44 / P2-012-final-review.md §1.2（本批未修改）',
  },
]

function sha256(abs) {
  return createHash('sha256').update(readFileSync(abs)).digest('hex')
}

function stat(abs) {
  const s = statSync(abs)
  // 格式化为本地时间（本机为 Asia/Shanghai, UTC+8）。toISOString() 会退化成 UTC，
  // 导致与阶段二报告里记录的本地时间口径不一致，复审方无法直接比对。
  const pad = (n) => String(n).padStart(2, '0')
  const d = new Date(s.mtimeMs)
  return {
    bytes: s.size,
    mtime: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`,
  }
}

function snapshot() {
  const out = {
    takenAt: (() => {
      const d = new Date()
      const pad = (n) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} (本地时间)`
    })(),
    repo: REPO,
    forbidden: FORBIDDEN.map((f) => {
      const abs = join(REPO, f.path)
      if (!existsSync(abs)) return { path: f.path, note: f.note, missing: true }
      const s = stat(abs)
      return { path: f.path, note: f.note, sha256: sha256(abs), bytes: s.bytes, mtime: s.mtime }
    }),
    delivered: DELIVERED.map((p) => {
      const abs = join(REPO, p)
      if (!existsSync(abs)) return { path: p, missing: true }
      const s = stat(abs)
      return { path: p, sha256: sha256(abs), bytes: s.bytes, mtime: s.mtime }
    }),
    baselineCopies: Object.keys({
      'acceptance-v2.test.js': 1,
      'acceptance-v2-fixtures.mjs': 1,
    }).map((n) => {
      const abs = join(BASELINE_DIR, n)
      if (!existsSync(abs)) return { name: n, missing: true }
      const s = stat(abs)
      return { name: n, path: abs, sha256: sha256(abs), bytes: s.bytes, mtime: s.mtime }
    }),
    phase2Baseline: PHASE2_BASELINE,
  }
  return out
}

function render(snap) {
  const L = []
  L.push('# P3-002 禁改文件与基线取证快照')
  L.push('')
  L.push(`采集时刻: ${snap.takenAt}`)
  L.push(`仓库根: ${snap.repo}`)
  L.push('')
  L.push('## 1. 禁改文件（11 个：7 个禁改 + 2 个阶段二产物 + 2 个只读契约）')
  L.push('')
  L.push('| 文件 | sha256 | bytes | mtime | 备注 |')
  L.push('|---|---|---|---|---|')
  for (const f of snap.forbidden) {
    if (f.missing) { L.push(`| \`${f.path}\` | — | — | — | **缺失** |`); continue }
    L.push(`| \`${f.path}\` | \`${f.sha256}\` | ${f.bytes} | ${f.mtime} | ${f.note} |`)
  }
  L.push('')
  L.push('> ⚠️ **口径**：带「另一会话在途」标记的文件，其内容在复审期间仍可能继续变动。')
  L.push('> 静态 sha256 对它们**不构成**「本批未改」的证据，只能证明「该时刻的内容」。')
  L.push('> 归因依据见下方 §4。')
  L.push('')
  L.push('## 2. 本批交付物（复审方核对用）')
  L.push('')
  L.push('| 文件 | sha256 | bytes | mtime |')
  L.push('|---|---|---|---|')
  for (const f of snap.delivered) {
    if (f.missing) { L.push(`| \`${f.path}\` | **缺失** | — | — |`); continue }
    L.push(`| \`${f.path}\` | \`${f.sha256}\` | ${f.bytes} | ${f.mtime} |`)
  }
  L.push('')
  L.push('## 3. 本批改动前的逐字节副本（可直接 `git diff --no-index`）')
  L.push('')
  L.push(`目录: \`${BASELINE_DIR}\``)
  L.push('')
  L.push('| 副本 | sha256 | bytes | mtime |')
  L.push('|---|---|---|---|')
  for (const b of snap.baselineCopies) {
    if (b.missing) { L.push(`| ${b.name} | **缺失** | — | — |`); continue }
    L.push(`| ${b.name} | \`${b.sha256}\` | ${b.bytes} | ${b.mtime} |`)
  }
  L.push('')
  L.push('### 复审方可直接运行的对比命令')
  L.push('')
  L.push('```powershell')
  L.push('cd plugin/dsh-agent-team')
  L.push('git diff --no-index "$env:TEMP\\p3-002-baseline\\acceptance-v2.test.js" test/acceptance-v2.test.js')
  L.push('git diff --no-index "$env:TEMP\\p3-002-baseline\\acceptance-v2-fixtures.mjs" test/acceptance-v2-fixtures.mjs')
  L.push('```')
  L.push('')
  L.push('## 4. 阶段二独立留档的基线（非本批自证）')
  L.push('')
  L.push('| 文件 | sha256 | bytes | mtime | 来源 |')
  L.push('|---|---|---|---|---|')
  for (const b of snap.phase2Baseline) {
    L.push(`| \`${b.file}\` | \`${b.sha256}\` | ${b.bytes ?? '—'} | ${b.mtime} | ${b.source} |`)
  }
  L.push('')
  L.push('### 归因说明：禁改 7 文件的变动归属')
  L.push('')
  L.push('阶段二复审 `projects/workbench-v10/reports/P2-012-final-review.md` §4 已独立留档：')
  L.push('')
  L.push('| 文件 | P2-012 复审期间观测到的 mtime |')
  L.push('|---|---|')
  L.push('| `plugin/dsh-agent-team/src/index.js` | 2026-11-24 10:43:31 |')
  L.push('| `plugin/dsh-agent-team/src/client.js` | 2026-11-24 10:43:31 |')
  L.push('| `plugin/dsh-agent-team/src/manager-store.js` | 2026-11-24 10:34:35 |')
  L.push('| `plugin/dsh-agent-team/src/core.js` | 2026-11-24 10:30:50 |')
  L.push('')
  L.push('并在该报告 §4 结论中写明「**本复审逐字未碰**」——即这些文件在**阶段二**期间')
  L.push('就已被**另一会话**修改。本批（t3）开工于 11:00 之后，因此这些 mtime 变动')
  L.push('**发生在本批之前**。本批的写入范围严格限于 `changedPaths` 声明的 8 个文件。')
  L.push('')
  L.push('`src/management.js`（mtime 2026-11-23 22:27:13）与 `package.json`')
  L.push('（mtime 2026-11-23 18:17:20）自阶段二之前即未变动，对这两个文件')
  L.push('静态 sha256 是**有效证据**。')
  L.push('')
  L.push('### `src/relation-store.js` 基线说明')
  L.push('')
  L.push('阶段二基线 `94f49067…`（58718 字节，mtime 2026-11-23 18:30:49）由 P2-006 与')
  L.push('P2-012 两份**独立复审报告**留档。本批 D-1 与跨 task 修复**必然**改变该文件，')
  L.push('这是**合法源码变更**（契约 §9.3）。改动清单见 `P3-002-loop-store.md` §2.2。')
  L.push('')
  L.push('**本批未保存 `src/relation-store.js` 的改动前副本**——`%TEMP%\\p3-002-baseline\\relation-store.js`')
  L.push('是在 D-1 编辑**之后**才复制的（sha256 与当前相同），**不能**当作改动前基线使用。')
  L.push('此处如实登记此证据缺口。改动前的权威版本以上述 P2-006/P2-012 留档的')
  L.push('`94f49067…` 为准。')
  return L.join('\n')
}

const args = process.argv.slice(2)
const watchIdx = args.indexOf('--watch')
const rounds = watchIdx >= 0 ? Number(args[watchIdx + 1] || 3) : 1

const snaps = []
for (let i = 0; i < rounds; i++) {
  snaps.push(snapshot())
  if (i < rounds - 1) await new Promise((r) => setTimeout(r, 4000))
}

const md = render(snaps[snaps.length - 1])
console.log(md)

if (rounds > 1) {
  console.log('\n---\n')
  console.log('## 5. 连续观测时间序列（判定是否有并发写入）')
  console.log('')
  console.log('| 轮次 | 时刻 | index.js sha256 | index.js mtime | client.js sha256 | manager-store.js sha256 |')
  console.log('|---|---|---|---|---|---|')
  snaps.forEach((s, i) => {
    const g = (p) => s.forbidden.find((x) => x.path.endsWith(p))?.sha256?.slice(0, 12) ?? '—'
    console.log(`| ${i + 1} | ${s.takenAt.replace(' (本地时间)', '')} | ${g('src/index.js')} | ${s.forbidden.find((x) => x.path.endsWith('src/index.js'))?.mtime} | ${g('src/client.js')} | ${g('src/manager-store.js')} |`)
  })
  console.log('')
  console.log('若同一文件的 sha256 在多轮间发生改变 ⇒ 该文件在观测窗口内被**其它会话**写入，')
  console.log('**不能**归因于本批。')
}

const outPath = join(REPO, 'projects/workbench-v11/reports/p3-002-forbidden-snapshot.md')
writeFileSync(outPath, md + '\n', 'utf8')
console.error(`\n[written] ${outPath}`)
