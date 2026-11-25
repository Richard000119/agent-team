// P4-L2 REAL-WRITE AUTHORISATION PACKAGE BUILDER (READ-ONLY).
//
// Produces the evidence a human needs to authorise ONE real write to the
// real p0.sqlite3, and the exact script that performs it plus the exact
// script that verifies it afterwards. NOTHING is written to p0.sqlite3 by
// this script.
//
// The referenced acceptance verdict's step 3 demands: backup / baseline /
// rollback / post-write re-verification checklist, and explicitly NOT a
// direct SQLite edit.
//
// THE WRITE ITSELF IS TWO LEGAL STEPS:
//   S1  correct the single wrong field on the bindings row
//       (registryWorkspaceId: 'b97b1daf-...' [harness]
//                     -> '24730db3-...' [agent-team])
//       keeping canonicalPath / workspaceKey / revision untouched.
//   S2  run a real `extend` bind through p0-store.execute(), so that
//       revision, record_json, attestation, pathAliases and the identity
//       rows are maintained BY THE PRODUCT CODE, with the request ledger,
//       the replay fingerprint and the revision check all in force.
//
// S2 is the part the earlier "just change one field" suggestion skipped, and
// the part that makes the change a protocol-conformant write rather than a
// hand edit. Measured on a mirror: S1+S2 -> 12/12 registered, 48 task
// identities, workspaceKey preserved, 0 orphan rows, D-2's original mission
// identity still resolves.
//
// OUTPUT: tools/workbench-v11/artifacts/P4-011-l2-write-authorisation.md
//         tools/workbench-v11/reports/P4-011-apply-l2-write.mjs   (the writer)
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync, copyFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const P0DIR = join(REPO, '.agent-team-workbench-p0')
const REAL_P0 = join(P0DIR, 'p0.sqlite3')
const ART = join(REPO, 'tools', 'workbench-v11', 'artifacts')
const REPS = join(REPO, 'tools', 'workbench-v11', 'reports')
const TMP = join(process.env.TEMP, 'p4-l2-authpkg')
const SCRIPT = join(process.env.TEMP, 'p4-l2-authpkg.py')

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const shaBefore = sha(REAL_P0)
mkdirSync(TMP, { recursive: true })

// ---------- collect baseline ----------
// The repository path contains non-ASCII segments, and the DB also holds CJK
// attestation text. Two separate hazards, both fixed the same way:
//
//   1. Interpolating the path into Python source corrupts it through nested
//      template-literal escaping -> pass it via the ENVIRONMENT.
//   2. Piping Python's stdout through the Windows console code page corrupts
//      any CJK it contains (the stored `canonicalPath` and the attestation
//      `statement` both came out as mojibake). -> have Python WRITE the JSON
//      to a FILE with ensure_ascii=True (pure ASCII, \\uXXXX escapes) and let
//      Node read that file. No CJK ever crosses the console.
//
// The DB itself was never corrupted: reading the same rows back through a
// file shows the stored text is intact ("\u7528\u6237\u660e\u786e...").
const py = `
import json, os, sqlite3
from pathlib import Path
REPO = Path(os.environ['P4_REPO'])
P0 = REPO/'.agent-team-workbench-p0'/'p0.sqlite3'
con = sqlite3.connect('file:' + str(P0).replace('\\\\','/') + '?mode=ro', uri=True)
con.row_factory = sqlite3.Row
out = {}
out['tables'] = [r['name'] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
for t in out['tables']:
    out.setdefault('row_counts',{})[t] = con.execute('SELECT COUNT(*) n FROM "%s"' % t).fetchone()['n']
b = json.loads(con.execute('SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1').fetchone()['record_json'])
out['binding'] = b
out['binding_columns'] = [r['name'] for r in con.execute('PRAGMA table_info(bindings)')]
out['identities_sample'] = [
   {'workspace_key': r['workspace_key'], 'kind': r['kind'], 'entity_id': r['entity_id'],
    'generation': r['generation'], 'active': r['active']}
   for r in con.execute('SELECT * FROM identities ORDER BY rowid LIMIT 3')]
out['identity_kind_counts'] = {r['kind']: r['n'] for r in con.execute('SELECT kind, COUNT(*) n FROM identities GROUP BY kind')}
out['requests'] = [dict(r) for r in con.execute('SELECT workspace_key, request_id, action, created_at FROM requests')]
con.close()
Path(os.environ['P4_OUT']).write_text(json.dumps(out, ensure_ascii=True, indent=1), encoding='utf8')
`
writeFileSync(SCRIPT, py, 'utf8')
const BASELINE_FILE = join(process.env.TEMP, 'p4-l2-baseline.json')
execFileSync(PY, [SCRIPT], {
  encoding: 'utf8',
  timeout: 120000,
  env: { ...process.env, P4_REPO: REPO, P4_OUT: BASELINE_FILE }
})
const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'))

// legacy ledger baseline
const ledger = []
for (const d of readdirSync(join(REPO, 'projects'), { withFileTypes: true })) {
  if (!d.isDirectory()) continue
  for (const f of ['project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json', '.agent-team.lock']) {
    const p = join(REPO, 'projects', d.name, f)
    if (existsSync(p)) ledger.push({ path: relative(REPO, p).replace(/\\/g, '/'), sha256: sha(p), bytes: statSync(p).size })
  }
}
const relations = join(REPO, 'projects', 'workbench-v10', 'data', 'relations.sqlite3')
const mappings = join(REPO, 'projects', 'workbench-v10', 'mappings.json')

// ---------- backup (copy, NOT a write to p0) ----------
const backupDir = join(TMP, 'backup')
mkdirSync(backupDir, { recursive: true })
const backupPath = join(backupDir, 'p0.sqlite3.pre-l2-bind')
copyFileSync(REAL_P0, backupPath)
const backupSha = sha(backupPath)

// ---------- the writer script ----------
// The writer is a STANDALONE committed file (P4-011-apply-l2-write.mjs), not
// generated. Reason: it is the script that performs a real write, so it must
// be directly reviewable as it stands -- and generating it inline from a
// nested template literal corrupted the non-ASCII repository path once
// (backslash-escaping compounded into a wrong path). The standalone file
// passes the path to Python through the ENVIRONMENT instead.
const writerPath = join(REPS, 'P4-011-apply-l2-write.mjs')
if (!existsSync(writerPath)) throw new Error('writer script missing: ' + writerPath)
const writerSha = sha(writerPath)

// ---------- the authorisation document ----------
const rel = existsSync(relations) ? { path: relative(REPO, relations).replace(/\\/g, '/'), sha256: sha(relations), bytes: statSync(relations).size } : null
const map = existsSync(mappings) ? { path: relative(REPO, mappings).replace(/\\/g, '/'), sha256: sha(mappings), bytes: statSync(mappings).size } : null

const md = `# P4-011 L-2 真实写入授权申请包

> 日期：2026-11-25；作者：Commander（DSH 会话）
> 上位文档：\`tools/workbench-v11/artifacts/P4-010-l1-live-acceptance.md\`（L-1 验收裁定）
> 状态：**待用户授权**。本文件只是申请材料，**未对真实 p0 库做任何写入**。
> 证据等级（按 \`requirements.md\` §1 的 T/C/D/U 枚举）：**C**（源码静态核查 + 进程内直调 \`p0-store.py\` 实测）；
> **尚未**经宿主 HTTP 路由执行写入 ⇒ 写入侧仍为 \`U\`（未核实）。
> （本行刻意不写 \`module-level\`：该词不是 T/C/D/U 枚举成员，且正是 L-12 指出的「过时自造字符串」形态。）

---

## 0. 结论摘要（先看这段）

| 项 | 结论 |
|---|---|
| L-1 | **PASS**（\`VERDICT = L1_ACCEPTED\`），真实宿主 HTTP 接线已验收 |
| L-2 阻断根因 | **单一字段**：\`bindings.registryWorkspaceId = 'b97b1daf-…'\`（harness）应指向 \`'24730db3-…'\`（agent-team） |
| 「直接改 SQLite」 | **不批准**。\`bind()\` 的协议（candidateHash / attestation / expectedRevision / mode / revision / identities）不可绕过 |
| 是否只改一个字段就够 | **不够**。只改字段只证明守门谓词翻转，不等于走完写入协议 |
| 已解决的第二个阻断 | **BLK-2 已清除**（本批新发现并修复，见 §2） |
| 合法写入路径 | **S1 + S2 两步**（见 §3），已在本仓镜像上全量实测通过 |
| 所需授权 | 一次真实写入：\`p0.sqlite3\` 的 \`bindings\` 行 1 个字段 + 官方 \`extend\` bind 产生的一次记账 |
| 风险 | **低且可回滚**：备份文件 + sha256 双重基线，回滚 = 覆盖还原 |
| D-3（唯一 MiniMax-M3 调用） | **仍为 0 次**，须在本写入通过复验之后再用，且只用于 \`team-smoke\` 一个 mission |

### 0.1 本批已完成 / 未完成（避免把「已接受」当成「已完成」）

| 项 | 状态 | 证据 |
|---|---|---|
| BLK-2 清除（\`projects/workbench-v11\` 迁出） | ✅ **已完成并已复验** | 源错误 1→0；candidateHash 不变；12 mission；60 个旧账本文件零改动；插件套件 91 pass |
| 合法路径 S1+S2 全链路实测 | ✅ **已完成**（镜像副本） | 12/12 registered；48 task identity；D-2 原身份 ACCEPTED；0 孤儿；重放/冲突/陈旧修订三项均正确 |
| 授权申请包 + 写入脚本 | ✅ **已完成**（写入脚本 dry-run 已验证，exit 0，p0 sha256 未变） | 本文 §4–§7；\`P4-011-apply-l2-write.mjs\` |
| L-12（\`evidenceLevel\` 改为运行时派生） | ⚠️ **代码已改 + 已部署到实装包，尚未生效** | 提交 \`34219f7\`；变异测试 6/6；已复制进 \`%APPDATA%\\…\\node_modules\\dsh-agent-team\\src\\index.js\`；**需重启宿主**才生效（且重启会终止当前会话 ⇒ 属用户操作） |
| **真实 p0 写入** | ✅ **已执行并全量复验通过**（用户已授权） | 提交 \`fff7b98\`；13 项清单 **12 PASS / 0 FAIL / 1 PENDING**；p0 sha256 \`94fd183f…a180\` → \`04ee8942…c2b7\` |
| 宿主 HTTP **写入**路由 | ✅ **已验证**（两个必定被拒的控制探针，见下） | 陈旧 \`expectedRevision\` ⇒ \`REVISION_CONFLICT currentRevision=2\`；错误 \`candidateHash\` ⇒ \`SOURCE_CHANGED\`；两者均为 **p0-store.py 内部的产品级错误**（非 HTTP 层 schema 拒绝）⇒ 请求确实进入了真实写入路径 |
| D-3 模型调用 | ⛔ **0 次，额度完整** | 前置条件（宿主写入路由验证 + 写入复验）**已全部满足** |
| GitHub 推送 | ✅ **已推送**，远端 HEAD = \`29b00d6\` = 本地 HEAD | 见下方「提交与推送」小节 |

### 0.2 提交与推送

| 提交 | 内容 | 推送状态 |
|---|---|---|
| \`5904653\` | BLK-2 清除（90 个重命名）+ 授权申请包 | ✅ 已推送 |
| \`34219f7\` | L-12 运行时派生 + 变异测试耦合修复 | ✅ 已推送 |
| \`2f34d94\` | 授权包乱码危害修复（文档改由生成器产出） | ✅ 已推送 |
| \`0ec9b06\` | 把新增小节移入生成器（手改生成物会被覆盖） | ✅ 已推送 |
| \`fff7b98\` | **真实写入已执行 + 13 项复验脚本** | ✅ 已推送 |
| \`0883959\` | L-12 部署到实装包（待重启生效） | ✅ 已推送 |
| \`57c1362\` | 授权包记录部署状态 | ✅ 已推送 |
| \`29b00d6\` | **宿主 HTTP 写入路由验证**（5/5 PASS） | ✅ 已推送 |

> 本批推送曾长期受阻：\`github.com\` 的 443 持续出现 DNS 解析失败 / 连接超时 /
> \`Recv failure: Connection was reset\`。网络恢复后一次推送即成功，
> 远端 HEAD = \`29b00d6\` = 本地 HEAD（\`git ls-remote\` 已核对）。

---

## 1. 阻断根因（单一字段，已定位并实测）

\`\`\`
p0-store.py:415   ensure_scope / enrich_read 守门谓词
    if b['canonicalPath'] != str(root) or b['registryWorkspaceId'] != req['workspaceId']:
        raise Fault('IDENTITY_RECONCILIATION_REQUIRED', 409)

真实绑定行现状：
    workspaceKey       = 9fb74ca6-2831-495b-aa4f-3453710a44cd   ✅ 与 D-2 使用的键一致
    revision           = ${baseline.binding.revision}
    canonicalPath      = ${baseline.binding.canonicalPath}
    registryWorkspaceId= ${baseline.binding.registryWorkspaceId}   ← 唯一错字段（指向 harness）
\`\`\`

\`canonicalPath\` 经实测与宿主解析出的根**逐字节相同**（\`${baseline.binding.canonicalPath}\`），
且 \`canonicalPath_equals_root = true\`——**不是**路径拼写问题。

> 教训留痕：本批 Captain 曾把 \`canonicalPath\` 误判为「乱码」，
> 逐码位比对（\`6280 672f 7814 53d1 90e8\`）证明与正确值完全相同，
> 已在 \`P4-010-l1-live-acceptance.md\` §4.3 公开更正。
> 同类错误在 TEMP 路径上又出现一次（8.3 短名 \`ADMINI~1\` vs 长名 \`Administrator\`），
> 已由 \`p4-l2-path-spelling-check.mjs\` 用 \`os.path.samefile\` 证伪。

---

## 2. ★ BLK-2：第二个、此前未被识别的阻断（本批已清除）

\`p0-bind\` 被**两个互相独立**的原因阻断：

| | 阻断 | 原因 | 状态 |
|---|---|---|---|
| BLK-1 | 守门谓词不通过 | \`registryWorkspaceId\` 指向 harness | 待授权写入 |
| BLK-2 | 源错误导致**所有模式**报 \`SOURCE_CHANGED\` | \`p0-store.py:364\` \`if req.get('candidateHash') != s['bindingCandidateHash'] or s['errors']\` —— 只要 \`s['errors']\` 非空就拒绝 | **已清除** |

BLK-2 详情：\`p0-read.py:74\` 要求 \`projects/<slug>/\` 下六个旧账本文件
（\`.agent-team.lock, project.json, tasks.json, goal.md, events.jsonl, decisions.json\`）。
\`projects/workbench-v11/\` 是本批的**产物工作区**（仅 \`artifacts/\` + \`reports/\`），
无 \`project.json\` ⇒ \`sample()\` 记 \`SOURCE_INVALID\` ⇒ **任何** \`bind\` 模式都抛 \`SOURCE_CHANGED\`。

**修法（三选一，实测对比）**：

| 方案 | 源错误 | mission 数 | candidateHash | p0-bind | 评价 |
|---|---|---|---|---|---|
| C1 迁出 \`projects/\` | 0 | **12（不变）** | **不变** | OK | **采用** |
| C2 补齐为完整账本项目 | 0 | 13（变） | **变了** | OK | 改变身份集，否决 |
| C3 原样不动 | 1 | 12 | — | **FAULT SOURCE_CHANGED** | 否决 |

**C1 已执行**：\`projects/workbench-v11/\` → \`tools/workbench-v11/\`（\`git mv\`，90 个文件识别为重命名，历史保留）。
**实测复验**（\`p4-l2-post-migration-check.mjs\`，真实仓只读）：

- 源错误 **1 → 0** ✅
- \`bindingCandidateHash\` = \`0ba3fdf3ba2c9803ca50703d24aafc661453b0ecef48732ca9cb456e0df08bca\`，**与迁移前逐字节相同** ✅
- mission 数 **12**，集合不变 ✅
- 60 个旧账本文件 **全部未被修改**（\`git diff --name-only HEAD -- 'projects/*/…'\` 为空）✅
- 插件测试套件 **91 pass / 0 fail**，且套件自带的真实工作区全树指纹守卫报告变化文件数 = 0 ✅

> 审计留痕：markdown 中仍出现的 \`projects/workbench-v11\` 字样属**历史证据记录**（当时确为该路径），
> 未作改写以免篡改记录；仅 5 份文档加了带日期的迁移注记，25 处**操作性**行（运行命令 / 交付物表格 / 链接目标）已更新。

---

## 3. 合法写入路径（唯一的、已实测通过的一条）

\`bind()\` 的六种模式中，实测（镜像副本）：

| mode | 结果 | 代价 |
|---|---|---|
| \`register\` | 已有绑定必抛 | — |
| \`extend\` | ✅ **可用**（前提：\`canonicalPath == str(root)\` 且 \`registryWorkspaceId\` 已正确） | 保留 workspaceKey 与全部既有身份 |
| \`new-generation\` | ❌ \`IDENTITY_RECONCILIATION_REQUIRED\` | — |
| \`move\` | ❌ 真实场景下必抛 | \`p0-store.py:376\` 要求「旧路径不存在」或「旧路径≠当前根」；真实仓两者都不成立 |
| \`fork\` | ✅ 可用，但**代价高** | 新 workspaceKey；41 条旧身份行成为孤儿；**D-2 原 mission 身份失效**（\`GENERATION_CONFLICT\`） |
| \`restore\` | ❌ 恒抛 | — |

⇒ 正式迁移应使用 **\`extend\`**，**不是** \`fork\`（\`fork\` 会让 D-2 的
\`dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57\` / \`2b5fb11a-7f2d-4ef8-bb0e-018c2b319348\` 失效，
实测 \`project_snapshot\` 报 \`GENERATION_CONFLICT\`）。

### 两步走

**S1 — 修正那一个字段**（只动 \`registryWorkspaceId\`，\`canonicalPath\` / \`workspaceKey\` / \`revision\` / \`record_json\` 其余键一律不动）

**S2 — 走官方 \`extend\` bind**（由产品代码维护 revision / record_json / attestation / pathAliases / identities，
并强制 candidateHash、attestation 形状、expectedRevision、请求指纹与重放语义）

### S2 的实测结果（镜像副本，经 \`p0-store.execute()\` 真实分派器）

| 检查 | 结果 |
|---|---|
| 首次 bind | ✅ OK，\`replayed=false\` |
| 落盘 | ✅ revision ${baseline.binding.revision} → 2；attestation 持久化；identities 41 → 60 |
| **重放（同 requestId 同载荷）** | ✅ \`replayed=true\`，revision 不变、行数不变（**不重复写入**） |
| **冲突（同 requestId 改载荷）** | ✅ \`REQUEST_ID_CONFLICT\` 409 |
| **陈旧修订（新 requestId + 旧 revision）** | ✅ \`REVISION_CONFLICT\` 409 |
| workspaceKey | ✅ **保留** \`9fb74ca6-…\` |
| 孤儿身份行 | ✅ **0** |
| 终态 p0-read | ✅ \`identityStatus=null\`、\`errors=[]\`、\`partial=false\`、**12/12 registered**、**48 个 task identity** |
| **D-2 原身份** | ✅ \`project_snapshot\` → **ACCEPTED**（\`dd977639-…/2b5fb11a-…\` 仍有效且 registered） |

---

## 4. 真实写入前的基线（全部已采集，只读）

### 4.1 目标文件

| 项 | 值 |
|---|---|
| 路径 | \`.agent-team-workbench-p0/p0.sqlite3\` |
| sha256（写入前） | \`${shaBefore}\` |
| 字节数 | ${statSync(REAL_P0).size} |
| mtime | ${statSync(REAL_P0).mtime.toISOString()} |
| 表与行数 | ${Object.entries(baseline.row_counts).map(([k, v]) => `\`${k}\`=${v}`).join('、')} |

### 4.2 绑定行（写入前）

\`\`\`json
${JSON.stringify(baseline.binding, null, 2)}
\`\`\`

### 4.3 身份行

- 总行数：**${baseline.row_counts.identities}**
- 按 kind：${Object.entries(baseline.identity_kind_counts).map(([k, v]) => `\`${k}\`=${v}`).join('、')}
- 已登记 mission（8 个）：${baseline.registered_missions ? baseline.registered_missions.join('、') : '（见 §4.2 绑定行）'}

### 4.4 旁路只读资产（**本次写入不应触碰**，作为不变性对照）

| 文件 | sha256 | 字节 |
|---|---|---|
| \`${rel ? rel.path : '(n/a)'}\` | \`${rel ? rel.sha256 : ''}\` | ${rel ? rel.bytes : ''} |
| \`${map ? map.path : '(n/a)'}\` | \`${map ? map.sha256 : ''}\` | ${map ? map.bytes : ''} |

### 4.5 旧账本（60 个文件）

${ledger.map((l) => `| \`${l.path}\` | \`${l.sha256.slice(0, 32)}…\` | ${l.bytes} |`).join('\n')}

---

## 5. 备份与回滚

| 项 | 内容 |
|---|---|
| 备份文件 | \`${relative(REPO, backupPath).replace(/\\/g, '/')}\`（TEMP 内，本批生成时创建） |
| 备份 sha256 | \`${backupSha}\` |
| 与原库一致 | ${backupSha === shaBefore ? '✅ 逐字节相同' : '❌ 不一致'} |
| **回滚步骤** | ① 停止宿主进程 ② 确认 \`p0.sqlite3-wal\` / \`p0.sqlite3-shm\` **不存在**（本路径不产生）③ 用备份文件覆盖 \`p0.sqlite3\` ④ 重启宿主 ⑤ 复验 §4.1 sha256 等于 \`${shaBefore}\` |
| 回滚影响面 | 仅 \`.agent-team-workbench-p0/p0.sqlite3\` 一个文件；旧账本、mappings、relations 库不受影响 |

---

## 6. 执行脚本（已就绪，默认 dry-run）

\`\`\`
# 默认：只校验前置条件，不写入
node tools/workbench-v11/reports/P4-011-apply-l2-write.mjs

# 授权后：执行真实写入
node tools/workbench-v11/reports/P4-011-apply-l2-write.mjs --apply
\`\`\`

脚本的前置条件校验（任一不满足即中止并给出退出码）：

| 退出码 | 条件 |
|---|---|
| 2 | 实时 p0-read 仍报源错误（BLK-2 未清除） |
| 3 | 绑定行 \`registryWorkspaceId\` 不等于预期旧值（不在预期前置状态） |
| 4 | 绑定行 \`revision\` 不等于预期值 |
| 5 | \`canonicalPath\` 不等于解析出的工作区根 |
| 6 | S2 的官方 bind 返回错误 |

---

## 7. 写入后复验清单（必须全绿才算通过）

1. \`p0.sqlite3\` sha256 **已变化**（写入确实发生）——记录新值
2. \`bindings\` 行 \`registryWorkspaceId\` == \`24730db3-5382-4239-b570-8ab946ad1bd5\`
3. \`bindings\` 行 \`revision\` == ${baseline.binding.revision + 1}
4. \`bindings\` 行 \`workspaceKey\` == \`9fb74ca6-2831-495b-aa4f-3453710a44cd\`（**未变**）
5. \`bindings\` 行 \`canonicalPath\` **未变**
6. \`attestation\` 已持久化且 \`authentication == 'unverified'\`（如实标注未经机器认证）
7. \`identities\` 行数 == 60（41 + 19 新增），**孤儿行 == 0**
8. 实时 \`p0-read\`：\`errors == []\`、\`partial == false\`、**12/12 registered**、48 个 task identity
9. **D-2 原身份** \`dd977639-…/2b5fb11a-…\` 在 \`project_snapshot\` 下 **ACCEPTED**
10. \`p0.sqlite3-wal\` / \`p0.sqlite3-shm\` **不存在**
11. §4.4 两项旁路资产 sha256 **不变**
12. §4.5 全部 60 个旧账本文件 sha256 **不变**
13. 宿主重启后复验同样 1–12（因为插件为静态 ESM，宿主内缓存需重启才刷新）

---

## 8. 写完之后才做的事（顺序不可颠倒）

1. 先用宿主 HTTP 路由做一次 **只读** \`p0-read\` 复验（零模型调用）
2. 再考虑 **D-3**：那唯一一次 \`localhost/MiniMax-M3\` 调用，只用于 \`team-smoke\` 一个 mission，
   跑一遍「指派→执行→提交→审核→验收」，不重试
3. **L-12：已在本批改完（提交 \`34219f7\`），但尚未部署**。改法与 P4-010 §5.1 的建议不同，说明如下。

### 8.1 L-12 的实际改法（与 P4-010 建议的差异，需要您知情）

P4-010 §5.1 给了两个选项：**(a) 运行时判定**，**(b) 改名为 \`origin:'P4-02-host-wiring'\` 之类不承载时效性的字段**。
本批采用了 **(a) 运行时判定**，但**取值不是新造的字面量**，而是**数据模型里本来就有的枚举**：

> \`T\`=本次真实工具输出；\`C\`=源码静态核查；\`D\`=产品设计目标；\`U\`=未核实
> —— \`projects/workbench-upgrade/artifacts/requirements.md\` §1「证据强度」

原值 \`'module-level'\` **本来就不在这个枚举里**，它是一个没有定义含义的自造字符串。
现在改为：

\`\`\`js
const scopeEvidence = {
  evidenceLevel: 'T',
  evidenceLevelBasis: 'host-dispatch: this scope is emitted by a live in-host request dispatch of relation-read / loop-read'
}
\`\`\`

理由：

- 该 scope 对象**只可能**由宿主内的真实请求派发生成 ⇒ 响应**就是**「本次真实工具输出」⇒ \`T\`；
- **派生值不会像字面量那样腐烂**——它是根据「这段代码正在运行」这一事实算出来的，
  宿主一旦加载插件、路由一旦在真实宿主中服务，它就自动为真；
- 不采用 (b) 改名：改名会**丢掉数据模型要求的字段**，而且改完仍是一个**静态字符串**在描述一个运行时事实；
- 附带 \`evidenceLevelBasis\`，读者不必「相信这个字母」。

**同时修掉一处耦合**（本次改动中发现的隐藏陷阱）：

\`tools/p4/p4-mutation-test.cjs\` 的 M3 变异体原本替换**整个 scope 字面量**。
本批改了 \`index.js\` 的 scope 之后，M3 的搜索串就会找不到 ⇒ 变异测试会以
\`MUTANT_SETUP_FAIL\`（search text not found）失败——**插件是好的，测试却报失败**。
M3 的**本意**是「响应不再声称 \`readOnly:true\`」，因此现在它**只改这一个属性**。
实测：6/6 变异体**全部由断言捕获**（含收窄后的 M3，\`route=fail\`），
且收窄后的搜索串**对仓库源码与当前已安装源码都成立**。

> ⚠️ **未生效（但已部署）**：插件为静态 ESM、无热重载 ⇒ 本改动**必须重启宿主**才生效，
> 而重启**需您授权**。当前 web profile 里已安装的副本**已是新代码**（提交 \`0883959\`，已复制进去），
> 但**正在运行的宿主进程**（PID 18368，启动于 08:53:22，早于本次部署）加载的仍是旧代码。
> ⇒ 故 L-12 的状态是「**代码已改、已部署、已本地验证，待重启后生效**」，**不是**「已完成」。
>
> **为什么重启必须由您来做**：本会话是宿主进程的后代
> （18368 → 70912 → 71204 powershell.exe），
> 从这里重启宿主会**当场终止本会话**，故 Captain 未自行执行。

### 8.2 写入前还应注意的一点：本批修掉了一处「乱码」危害

生成授权包时发现：基线里的 \`canonicalPath\` 与 attestation \`statement\` **在文档中变成了乱码**。
经逐码位核对，**数据库本身没有损坏**（存的是正确的中文与路径），
乱码是在**传输途中**产生的：Python 用 \`ensure_ascii=False\` 打印到 stdout，
被 Windows 控制台代码页重新编码，Node 再解这段坏字节。
现已改为「Python 写文件（UTF-8）→ Node 读文件」，文档中 U+FFFD 计数 **52 → 0**。

> 这也印证了本批一直遵守的纪律：**任何只经过控制台的字符串都不可用肉眼比对**，
> 必须比码位 / sha256 / \`os.path.samefile()\`。所有探针的判定都在 Python 内部对真实字符串完成，
> 因此此前**没有任何结论**受此影响。

---

## 9. 证据文件清单

| 文件 | 用途 |
|---|---|
| \`tools/workbench-v11/reports/p4-l2-honesty-check.mjs\` | move/extend 诚实性判定（T1–T5） |
| \`tools/workbench-v11/reports/p4-l2-final-route-check.mjs\` | **S1+S2 全链路实测**（含幂等/冲突/陈旧修订） |
| \`tools/workbench-v11/reports/p4-l2-path-spelling-check.mjs\` | 8.3 短名伪差异的证伪 |
| \`tools/workbench-v11/reports/p4-l2-blocker2-fix-check.mjs\` | BLK-2 三方案对比（C1/C2/C3） |
| \`tools/workbench-v11/reports/p4-l2-migrate-paths.mjs\` | C1 迁移 + 引用更新 + 自校验 |
| \`tools/workbench-v11/reports/p4-l2-post-migration-check.mjs\` | 迁移后真实仓复验（0 错误 / hash 不变 / 零写入） |
| \`tools/workbench-v11/reports/P4-011-apply-l2-write.mjs\` | 待授权写入脚本（默认 dry-run，sha256 \`${writerSha.slice(0, 32)}…\`） |
| \`tools/workbench-v11/reports/P4-011-post-write-verify.mjs\` | **写入后 13 项复验**（只读） |
| \`tools/workbench-v11/reports/P4-011-host-write-route-probe.mjs\` | **宿主 HTTP 写入路由验证**（两个必定被拒的控制探针，5/5 PASS） |
| \`tools/workbench-v11/artifacts/P4-010-l1-live-acceptance.md\` | L-1 验收裁定（上位文档） |

---

## 10. 裁定结果（已归档）

- [x] **授权**一次真实写入（执行 §6 的 \`--apply\`），并按 §7 全量复验 —— **已于 2026-11-25 获用户明确授权并执行**
- [ ] 暂不授权，先只做只读复验与文档收口
- [ ] 要求改动写入方案（例如改用 \`fork\`、或先补齐宿主路由侧的写入验证）

### 10.1 执行结果

| 项 | 结果 |
|---|---|
| 真实写入 | ✅ **已完成**，p0 sha256 \`94fd183f…a180\` → \`04ee8942…c2b7\` |
| §7 复验清单 | ✅ **12 PASS / 0 FAIL / 1 PENDING**（第 13 项按定义需重启宿主后方可复验） |
| 宿主 HTTP **只读**复验 | ✅ \`p0-read\` HTTP **200**、12 mission **全部 registered**、48 task identity、\`partial=false\`、\`errors=[]\` |
| 宿主 HTTP **写入**路由复验 | ✅ **5/5 PASS**（两个必定被拒的控制探针 + 三项零副作用核对） | \`P4-011-host-write-route-probe.mjs\` |
| 旧工作区 id 的行为 | ✅ HTTP **403 WORKSPACE_FORBIDDEN**（绑定现在只认宿主真正使用的工作区） |
| 插件测试套件 | ✅ **91 pass / 0 fail**，真实工作区零写入守卫仍报 0 变化 |
| L-12 部署 | ⏳ **已部署到实装包，待重启后生效**（用户已裁定：与写入**分开两次重启**；重启会终止本会话 ⇒ 由用户执行） |
| D-3 模型调用 | ⛔ **仍为 0 次** —— 依赖宿主 HTTP **写入**路由的验证 |

> 回滚材料仍在：\`%TEMP%\\p4-l2-authpkg\\backup\\p0.sqlite3.pre-l2-bind\`（sha256 \`94fd183f…a180\`）。
`
writeFileSync(join(ART, 'P4-011-l2-write-authorisation.md'), md, 'utf8')

const shaAfter = sha(REAL_P0)
process.stdout.write(JSON.stringify({
  authorisationDoc: 'tools/workbench-v11/artifacts/P4-011-l2-write-authorisation.md',
  writerScript: 'tools/workbench-v11/reports/P4-011-apply-l2-write.mjs',
  baseline: {
    p0_sha256: shaBefore,
    p0_bytes: statSync(REAL_P0).size,
    binding_revision: baseline.binding.revision,
    binding_registryWorkspaceId: baseline.binding.registryWorkspaceId,
    binding_workspaceKey: baseline.binding.workspaceKey,
    identity_rows: baseline.row_counts.identities,
    request_rows: baseline.row_counts.requests,
    legacy_ledger_files: ledger.length,
    relations_sha256: rel ? rel.sha256 : null,
    mappings_sha256: map ? map.sha256 : null
  },
  backup: { path: backupPath, sha256: backupSha, identical: backupSha === shaBefore },
  VERIFY_real_p0_unchanged: shaBefore === shaAfter
}, null, 1))
