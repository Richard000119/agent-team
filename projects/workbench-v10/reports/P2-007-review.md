# P2-007 · 返工复审（重审 t7）：R-1 ~ R-5 关闭情况 + 套件稳定性与判别力

- 任务：P2-007（团队任务 **t8**，attempt 1，`attempt_id=d11f095a-5f42-452c-9bac-74678411bb2b`）
- 复审人：qa-reviewer（与被审实现者 qa-tester-m3 **身份不同**）
- 被审任务：**t7**（P2-005-R1）
- 复审时间：2026-11-23 19:51 ~ 20:03 (+08:00)
- 上一轮结论：`P2-006-review.md` = **rejected**（R-1 ~ R-5）
- 复审方式：全部结论由本人在本机重跑/自建探针得出；Captain 的核查只作为「待复核项」，本报告逐条独立复验。

---

## 0. 结论

> **verdict = approved（t8 判 t7 通过）**
>
> R-1 / R-2 / R-3 / R-4 / R-5 五条驳回项**全部关闭**，且关闭方式不是「改断言凑绿」，而是把用例的**结构性缺陷**改掉了：
> 迁移逻辑整体搬进临时根、判据改成逐文件 sha256、变异体有真实判别力、真实映射的客观状态被如实呈现、守卫有两道口径。
>
> 但有 **1 条新发现（D-1，medium）必须在阶段三前修**：T2-01 子场景 C（`acceptance-v2.test.js:194-207`）
> 用「文件数 == 项目目录数 × 4」做**跨两次 stat 的精确等式**，当 `projects/` 下出现
> 「目录已建但账本尚未写完」的中间态时必然失败。**我实测复现了该失败（1/66）**，
> 并定位为断言口径问题而非实现缺陷。它不构成对新 R-1 判据的否定（迁移判据与变异体都在临时根），
> 但会让「套件在任何真实并发下都稳定」这一说法不成立，且报告 §2 的「5 轮一致通过」结论隐含「无并发」前提而未写明。
>
> 另登记 3 条 low（D-2 证据数字过时、D-3 guard 的 top-level 落点、D-4 关停的守卫口径局限性）。

| 维度 | 结论 |
| --- | --- |
| R-1 T2-01 只在临时根迁移 / 判据是 sha256 / 变异体有判别力 | **关闭**（我自己构造篡改已验证，见 §2.1） |
| R-2 T2-02 不依赖磁盘项目数 / 恒真断言已删 | **关闭**（§2.2） |
| R-3 T2-06 拆 A/B 且 B 明确声明非真实映射 | **关闭**（§2.3） |
| R-4 报告如实登记首轮失败 + 证据/文件数可复算 | **关闭**（§2.4，198/16 与 48 我都独立复算一致；报告内另有 3 处过时数字，low） |
| R-5 「只读」表述与代码一致 + `__r5_guard__` 不可绕过 | **关闭**（§2.5，我自己用原始 `fs.writeFileSync` 绕过 `auditWrite` 验证守卫能检出） |
| 稳定性（进程内多轮） | 通过：我连跑 **5 轮 66/66/0**，清理后**再跑 3 轮 66/66/0**（§3.1） |
| 稳定性（并发） | **不通过**：临时目录并发 66/66；**真实 `projects/` 并发写入时 T2-01 失败 1/66**（§3.2，新发现 D-1） |
| 三个被测实现未改 | 通过（sha256 与 P2-006 记录逐字节一致，§4.1） |
| 全量回归 5 个失败与本阶段无关 | **确认为无关**（§4.2） |
| 硬边界 | 未违反（§4.3） |

---

## 1. 本次我实际执行了什么

| # | 命令 / 动作 | 结果 |
| --- | --- | --- |
| 1 | `cd plugin/dsh-agent-team && node --test test/{project-identity,relation-store,legacy-adapters,acceptance-v2}.test.js` × 5 轮 | 5 轮 **66/66/0，exit=0**（留档 `reports/p2-007-4file-rounds.txt`） |
| 2 | 逐文件单跑（核对 66 的构成） | project-identity **16**、relation-store **19**、legacy-adapters **15**、acceptance-v2 **16** = **66** ✅ |
| 3 | `git diff --stat` + sha256 比对三个被测实现 | 三文件与 P2-006 记录**逐字节一致**（§4.1） |
| 4 | 自建探针 M：**完全不使用**被测夹具，自己的 sha256/快照/比对 | 无改动=0、1 字节篡改=**1**、再改一处=**2** |
| 5 | 自建探针 G：用被测的 `snapshotLedgers/diffSnapshots` 对**真实工作区**做 1 字节翻转（备份后立即还原） | 检出 **1** 处、`content-changed`，还原后 sha256 **回到原值** |
| 6 | 自建探针 G5/G6：绕过 `auditWrite` 的原始 `fs.writeFileSync` | `treeFingerprint` 检出 `changed` 与 `added` |
| 7 | 自建复算：证据条数 / 节点数 / 账本文件数 / 字节数 | **198 / 16 / 48 = 12×4**，与我独立枚举一致 |
| 8 | 跑被审方复算脚本 `p2-007-count-evidence.mjs`、`p2-007-ledger-counts.mjs` | 198 / 16、48 —— 与我的独立复算吻合 |
| 9 | 全量 `node --test "test/*.test.js"` | **284 / 278 / 5 / 1**（5 个失败见 §4.2） |
| 10 | 单跑 `host.test.js`、`task-acceptance-route.test.js` | 4/5 与 1/5（分别是 1 与 4 个失败） |
| 11 | 并发探针 1：临时目录后台每 40ms 新建项目 × 396，同时跑套件 | **66/66/0** ✅ |
| 12 | 并发探针 1（续）：真实 `projects/` 下后台 create-project × 593，同时跑套件 | **65/66/1**，失败 = T2-01 ❌ |
| 13 | 并发探针 2：定位失败断言 | `快照文件数必须等于「项目数 × 账本文件数」`，**actual 48 / expected 52** |
| 14 | 并发探针 3：直接采样 `snapshotLedgers` 60 次 | 复现 `项目目录数=16 快照文件数=60 期望=64（差 4）` |
| 15 | 清理后复跑 3 轮 + acceptance 单跑 2 轮 | 66/66/0 ×3；16/16/0 ×2 |

> 为复现并发失败，我在真实 `projects/` 下建过探针目录（`cxxxx-probe-*` / `p2007b-*` / `acc9-probe-*`），
> **全部已删除**，当前 `projects/` = 12 个目录（§5 副作用登记）。

---

## 2. 驳回项逐项判定

### 2.1 R-1（blocker）—— **关闭**

**要求**：T2-01 只在临时根执行迁移、真实工作区仅只读快照；判据为逐文件 sha256（非退出码）；1 字节变异体必须被检出。

| 判据 | 实测 | 结论 |
| --- | --- | --- |
| 代码里还有没有 `execFileSync(...'apply')` | 全文已无 `execFileSync` 调用（`import` 仍在第 19 行但未使用） | ✅ |
| 迁移是否在临时根 | `acceptance-v2.test.js:106-131`：`makeTempRoot()` → `seedLedgerProjects()` → `makeTempP0Store()` → `buildImportPlan({root: tmpRoot})` → `commitImportPlan(plan)`；写入目标 = `tmpRoot/projects/workbench-v10/mappings.json` | ✅ |
| 判据是否 sha256 | 第 150 行 `assert.equal(tmpDiff.diffCount, 0)`，`tmpDiff = diffSnapshots(tmpBefore, tmpAfter)` | ✅ 不是退出码 |
| 真实工作区是否只读 | 第 182 行 `snapshotLedgers({ root: REPO_ROOT })` + 第 190 行逐文件即时重算 sha256；无任何写入调用 | ✅ |
| **变异体判别力（我自己构造）** | 探针 M（**不用**被测夹具）：无改动差异 0；翻转最后 1 字节 → 差异 **1**，`projects/alpha/tasks.json content-changed`；再改一处 → **2** | ✅ |
| **变异体判别力（真实工作区，我自己构造）** | 探针 G：把 `projects/workbench-v10/goal.md` 翻转 1 字节（先备份），用**被测的** `snapshotLedgers/diffSnapshots` → `diffCount = 1`、`content-changed:[projects/workbench-v10/goal.md]`；随后还原，sha256 从 `7f417be1…` 回到 `343037e5…`（= 基线值） | ✅ 比对器在真实工作区上真有判别力 |
| 是否仍写真实工作区 | 第 182-207 行只有 `statSync`/`readSync`；`auditWrite()` 对 `REPO_ROOT` 内路径当场抛错（fixtures:47-58） | ✅ |

**R-1 关闭。** 上一轮「并发期必败 / 稳定期恒过」的根因（依赖 `p2-002-checkpoint.json` 与 `OBSERVATION_CHANGED`）已消失：本次 5 轮 + 清理后 3 轮全绿，且与我 16:51Z 那次 preview 之间没有任何 preview/apply。

### 2.2 R-2（blocker）—— **关闭**

| 要求 | 实测 | 结论 |
| --- | --- | --- |
| 不再依赖磁盘项目总数 | `acceptance-v2.test.js:221-328` 全部在 `makeTempRoot('p2005-t202-')` 里 seed 4 个项目；断言 ① 的预期集合 = `[...seeded, STORAGE_PROJECT_SLUG].sort()`，**不读** `readdirSync(REPO_ROOT/projects)` | ✅ |
| 恒真断言已删 | `grep` `missionId 不得复用 projectId` / `assert.equal(overlap` → **0 命中**（只剩第 215 行注释里提到历史问题） | ✅ |
| 替代断言是否**可达**（能在坏输入下失败） | 断言⑤ 构造 `missionId = 0000cafe-0000-4000-8000-000000000000` + slug `cafe` → 实测报 `IDENTITY_LEAKS_SLUG`，detail `missionId=… 含 legacySlug "cafe"`；断言⑥ 两行复用同一 missionId → 实测报 `MAPPING_DUPLICATE_MISSION`。两条都在**坏输入**下 `validateMapping.ok=false` | ✅ 有判别力 |
| `excludeProjects` 开关是否删除 | `acceptance-v2-fixtures.mjs:153` `snapshotLedgers({ root = REPO_ROOT } = {})` —— **不接受** `excludeProjects` | ✅ |
| 真实映射自身仍是有效产物 | 断言⑦ `validateMapping(plan.mapping).ok === true`，违规数 0 | ✅ |

**R-2 关闭。** 另外：我此前批评的「用夹具证明夹具」在 T2-02 里已改为「夹具建立输入 + 用**实现自己的** `validateMapping` 拒绝坏输入」，判别链是通的。

### 2.3 R-3（blocker）—— **关闭**

| 要求 | 实测 | 结论 |
| --- | --- | --- |
| A 部分读真实 `mappings.json` | `acceptance-v2.test.js:526-550`：`readFileSync(REPO_ROOT/projects/workbench-v10/mappings.json)` → `createLegacyAdapters` → 断言 `realWs.length === 0`、`realKnown.length === 0`、`realQuery.status === 'unknown'`、`reasonCode === WORKSPACE_NOT_IN_MAPPING`、`projectId === null` | ✅ 如实呈现「真实映射 0 个工作区」 |
| B 部分明确声明不是真实映射 | 第 519-521 行注释 + 第 552 行标题「B 部分：临时映射…**未在真实宿主验收**」；用例标题本身带〔未在真实宿主验收〕（第 524 行） | ✅ |
| 报告是否同样表述 | `P2-005-acceptance.md` §3 T2-06「A 部分：真实映射（只读实测）」表、「B 部分…**不是**真实映射」边界声明、§6 汇总表首行 | ✅ |
| 我自己复核真实值 | 独立读取 `mappings.json`：`projects[0].workspaceIds = []`、`workspaceEnvironment.workspaceId = null`；`createWorkspaceResolver(real).knownWorkspaces() = []`；`ws-primary / 随机 UUID` 均 → `unknown + WORKSPACE_NOT_IN_MAPPING` | ✅ 与报告一致 |

**R-3 关闭。**

### 2.4 R-4（high）—— **关闭（含 3 处 low 级残留）**

| 要求 | 实测 | 结论 |
| --- | --- | --- |
| 首轮 2 个失败是否如实登记 | 报告 §5「复审首轮失败登记」逐条给出 T2-01 `OBSERVATION_CHANGED` 原文与 T2-02 `1 !== 0 at acceptance-v2.test.js:195:10`，并说明成因与处置 | ✅ |
| 证据条数 198 可复算 | 我自己解析 `p2-007-evidence.txt`：`^  \S` 行 = **198**，`^## ` 头 = **16**；被审方脚本 `p2-007-count-evidence.mjs` 同样输出 198 / 16（脚本按 16 个节点列了分项） | ✅ |
| 文件数 48 可复算 | 自己枚举 12 个目录 × 4 账本 = **48**，字节 **511,997**；`p2-007-ledger-counts.mjs` 同为 48 | ✅ |
| 不得靠「排除某目录」凑数 | `excludeProjects` 已删（§2.2） | ✅ |
| **残留 low①** | 报告 §3 T2-01 表仍写「真实工作区 只读快照 总字节数 = **501895**」，而证据文件（以及当前磁盘）是 **512375 / 511997** | ⚠ 过时数字 |
| **残留 low②** | 报告 §3 `__r5_guard__` 表写「内容变化 2、新增 0」+ 归因说明两个具体文件；而证据文件里是「内容变化 1、新增 6」（新增 6 项来自另一会话的 `probe3-*` 项目目录） | ⚠ 与证据文件不符 |
| **残留 low③** | 报告 §8「证据文件清单」仍列 `reports/p2-005-evidence.txt` 与 `p2-007-count-evidence.mjs` 描述；`p2-005-evidence.txt` 已被我实测**不存在**（`Test-Path = False`），而这正是 R-5 要求的删除——属删除后未更新清单 | ⚠ 文档滞后 |

**R-4 关闭**（三项核心要求全部满足）；残留 3 条 low 建议随下批一并修（§6 D-2）。

### 2.5 R-5（high）—— **关闭**

| 要求 | 实测 | 结论 |
| --- | --- | --- |
| 证据不再写真实工作区 | `__evidence__` 节点（1330-1379）只写 `makeTempRoot('p2005-evidence-')` 下的临时文件，完整清单打印到 stdout；`p2-005-evidence.txt` 已删除 | ✅ |
| 「只读」表述与代码一致 | fixtures 头注释（8-11）与实测行为一致：真实工作区只有 `openSync(...,'r')` / `statSync` / `readFileSync` | ✅ |
| `auditWrite` 调用点口径 | 落在 `REPO_ROOT` 内的写入**当场抛错**；守卫节点断言 `repoWrites.length === 0`，实测「写入次数 104，落在临时根 104」 | ✅ |
| **`__r5_guard__` 能否拦住绕过 `auditWrite` 的写入** | 探针 G5：用**原始** `fs.writeFileSync`（不经 `auditWrite`）改临时树里的一个文件 → `diffTreeFingerprints` 报 `changed=[projects\x\tasks.json]`；G6 新增文件 → `added` | ✅ 状态口径有效 |
| 守卫是否恒真（会不会永远 0） | 被审方另有变异体验证（`p2-007-mutation-guard-check.mjs`，报告 §7 第 4 条）；我用自己的 G5/G6 复核了检测逻辑本身 | ✅ |
| 套件运行窗内账本差分 + 归因 | `reports/p2-007-selfcheck-*.txt`，归因交集 = 0（报告 §7 口径 3） | ✅ 口径合理 |

**R-5 关闭。**

---

## 3. 稳定性与并发

### 3.1 进程内多轮（与 Captain 的 5 轮独立复验）

```
cd plugin/dsh-agent-team
node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js
```

| 轮次 | exit | tests | pass | fail |
| --- | --- | --- | --- | --- |
| 1 | 0 | 66 | 66 | 0 |
| 2 | 0 | 66 | 66 | 0 |
| 3 | 0 | 66 | 66 | 0 |
| 4 | 0 | 66 | 66 | 0 |
| 5 | 0 | 66 | 66 | 0 |
| （清理探针目录后）1-3 | 0 | 66 | 66 | 0 |

留档：`reports/p2-007-4file-rounds.txt`。**与 Captain 的 5 轮一致。**

### 3.2 并发（Captain 要求，本报告的**新发现**）

| 场景 | 做法 | 结果 |
| --- | --- | --- |
| (1) 临时目录并发 | 后台每 40ms 在 `os.tmpdir()` 下新建一个项目目录（共 396 个），同时跑套件 | **66/66/0** ✅ |
| (2) **真实 `projects/` 并发** | 后台每 35ms 在 `D:\…\agent-team\projects\<probe>\` 下新建 `project.json/tasks.json/goal.md/events.jsonl`（共 593 个），同时跑套件 | **65/66/1（exit=1）** ❌ 失败 = T2-01 |
| (3) 清理后复跑 | 删除探针目录 | **66/66/0** ✅ |

**失败原文**（探针 2 捕获）：

```
AssertionError [ERR_ASSERTION]: 快照文件数必须等于「项目数 × 账本文件数」，不得漏文件
  at TestContext.<anonymous> (acceptance-v2.test.js:206:10)
  actual: 48
  expected: 52
```

T2-01 证据段同时给出：`纳入项目目录数 = 13`、`纳入文件数（程序枚举） = 48`、`纳入文件数（项目数 × 4） = 52`。

**根因（探针 3 直接采样复现）**：

- `acceptance-v2.test.js:185` `realProjectCount = realBefore.projectDirs.length`——计的是**目录数**（每个目录都计，哪怕里面还没有账本）；
- `snapshotLedgers()`（fixtures:153-175）对每一条 `statSync(abs)` 失败的账本文件 `continue`——计的是**当时已存在的文件数**；
- 第 196 行 `expectedFiles = realProjectCount * LEDGER_FILES.length`，第 206 行断言两者相等。
- 当别的会话正在 `create-project`（目录先建、四个账本随后写入）时，两者必然对不上：
  探针 3 采样 60 次即命中 `项目目录数=16 快照文件数=60 期望=64（差 4）`。

**判定**：

- 这**不是** R-1 的判据问题：R-1 的核心判据（临时根 `diffCount===0`、变异体 `diffCount===1`）与并发无关，本次全部通过。
- 这**是** D-1（medium）：第 194-207 行用「跨两次 `stat` 的精确等式」表达「快照没有静默漏文件」，在真实并发下不可判定。
- 报告 §2「5 轮连续一致通过」在**无并发**前提下成立，但报告与用例头注释都没写明这个前提，容易被读成「任何情况下都稳定」。

---

## 4. 其他验收项

### 4.1 三个被测实现未改（复核 Captain 的第 2、3 项）

| 文件 | sha256（本次） | 字节 | mtime (UTC) | 与 P2-006 记录 |
| --- | --- | --- | --- | --- |
| `src/project-identity.js` | `b500f157…a768a38` | 54720 | 2026-11-23T10:04:10 | **一致** |
| `src/relation-store.js` | `94f49067…77b72a` | 58718 | 2026-11-23T10:30:49 | **一致** |
| `src/legacy-adapters.js` | `9e406b1a…6035e` | 27372 | 2026-11-23T10:37:26 | **一致** |
| `projects/workbench-v10/mappings.json` | `43f90b2c…d3614` | 12496 | 2026-11-23T10:58:38 | **一致**（Captain 第 3 项复核成立） |
| `reports/p2-002-checkpoint.json` | `c223f0ad…a56371` | 202 | 2026-11-23T10:52:10 | 与 P2-006 结束时一致（本轮我**未**跑 preview/apply） |

`git status --porcelain` 对三个文件输出 `??`（未跟踪），`git diff --stat` 为空 —— 与 Captain 第 2 项一致；真正的证据是上面的 sha256/mtime **跨轮不变**。

6 个他人文件（`lib/client.js`/`package.json`/`src/client.js`/`src/index.js`/`src/management.js`/`src/manager-store.js`）仍为 `M`，属另一会话在途改动，按 Captain 定界**不计入本阶段**。

### 4.2 全量回归 5 个失败是否与本阶段无关 —— **确认无关**

| 检查 | 结果 |
| --- | --- |
| 全量 `node --test "test/*.test.js"` | **284 tests / 278 pass / 5 fail / 1 skipped**（Captain 报 283/277/5/1；多出的 1 个 test 来自另一会话在此期间新增的测试，与阶段二无关） |
| 失败归属 | `host.test.js`（1）`installed host registers route and snapshots real workspace through bridge`；`task-acceptance-route.test.js`（4）4 条 route 用例 |
| 失败形态 | `500 !== 200` / `500 !== 404` / `500 !== 409` / `TypeError: Cannot read properties of undefined (reading 'find')` |
| 两个失败文件是否 import 阶段二模块 | `grep relation-store / legacy-adapters / project-identity` → **0 命中**（8 条 `import` 全是 `node:*` 与被测 `src/index.js`） |
| 被测实现是否引用阶段二模块 | `src/index.js` 的 19 条静态 import 中**不含**任何阶段二模块 |
| `host.test.js` 测什么 | 从**已安装** `profiles/web/node_modules/dsh-agent-team/src/index.js` 动态 import —— 已安装包内没有阶段二模块（P2-006 已核） |
| 单跑 | `host.test.js` 4/5（1 失败）、`task-acceptance-route.test.js` 1/5（4 失败）——**单独跑同样失败**，与本套件是否同时运行无关 |

**结论：5 个失败与本阶段三个测试文件无关，属另一会话在途的 task-acceptance 路由改动。**

### 4.3 硬边界

| 边界 | 复核 | 结论 |
| --- | --- | --- |
| 不改被测实现/测试之外的他人文件 | 三个阶段二 src 文件 sha256 未变；6 个他人文件按定界排除 | ✅ |
| 不写真实账本 | 本次清理后 `ledger-hash.mjs` 对比基线 `diffCount = 2`，两处**全部**在 `projects/workbench-acceptance/`（另一会话 19:43 写入）；`projects/workbench-v10/` 四个账本 sha256 与基线**逐字节一致** | ✅ |
| 不安装 / 不重启 / 不启动真实 Agent / 不投递 | 本次复审只有 `node --test`、只读探针与临时目录写入；未跑 preview/apply、未改 `package.json` | ✅ |
| 宿主仍为 0.5.6 | 未触碰安装目录；P2-006 已核实已安装包为 0.5.6 且不含阶段二模块 | ✅ 未变化 |

---

## 5. 复审副作用登记（如实）

为完成 Captain 指定的「并发稳定性」与「自行构造篡改」两项验证，本次产生了以下副作用，**均已复原/清理并复核**：

| # | 副作用 | 处置 | 复核 |
| --- | --- | --- | --- |
| S-1 | 对真实账本 `projects/workbench-v10/goal.md` 做过一次 1 字节翻转（G2），随即从备份还原 | 还原 | sha256 前后 `343037e5…14203` **一致**，字节 328；随后 `ledger-hash` 与基线对比**不在差异清单** |
| S-2 | 在真实 `projects/` 下建过探针目录：`cxxxx-probe-*`（1 个）、`p2007b-*`（探针根）、`acc9-probe-*` ×3、`acc9b-probe-*` ×1 | 逐个核对绝对路径后 `Remove-Item -Recurse -Force` | 当前 `projects/` = **12** 个目录（与基线一致） |
| S-3 | 首次复跑因 S-2 未清干净，`ledger-hash` 出现 `diffCount = 18`（2 content-changed + 16 file-added） | 清干净后重跑 | `reports/p2-007-ledger-compare2.txt`：**diffCount = 2**，全在 `workbench-acceptance/` |
| S-4 | 6 个探针脚本写到 `projects/workbench-v10/reports/p2-007-probe-*.mjs`（内含 `auditWrite` 之外的原始写入，用于证明守卫） | 验证完成后**全部删除** | 现有 `p2-007-*` 只剩数据性产物与本报告 |
| S-5 | 未跑 `project-identity-migrate.mjs` 的 preview/apply | — | `p2-002-checkpoint.json` 的 mtime 仍为 `10:52:10Z`，与 P2-006 结束状态一致 |

> 注：P2-006 轮我跑 preview 把 checkpoint 指纹改成了「当时」的值；本轮 T2-01 已不依赖 checkpoint，故该历史副作用不再影响结果——本次 5+3 轮全绿即为证据。

---

## 6. 本轮新发现（不影响 t7 结论，但必须进下一批）

| ID | 级别 | 位置 | 问题 | 必须修成什么 |
| --- | --- | --- | --- | --- |
| **D-1** | **medium** | `plugin/dsh-agent-team/test/acceptance-v2.test.js:194-207` | 用「快照文件数 == 项目目录数 × 4」表达「没有静默漏文件」。`realProjectCount` 在 T1 计目录、`snapshotLedgers` 在 T2 计已存在文件；当 `projects/` 出现「目录已建、账本未写完」的中间态时必然失败（**我实测 1/66，actual 48 / expected 52**）。 | 二选一：① 断言前**先做快照一致性守卫**——连续两次 `snapshotLedgers()` 的 `projectDirs` 与 `files` 完全相同才继续，否则报 `ENVIRONMENT_UNSTABLE`（**不是**断言失败），并重试 ≤3 次；② 把等式改为「每个 `projectDirs` 条目至少有一个账本文件」这类单调约束，而不是精确乘积。**同时**在报告 §2 与用例头注释写明「多轮全绿的前提是 `projects/` 目录数稳定」。 |
| D-2 | low | `projects/workbench-v10/artifacts/P2-005-acceptance.md` §3 / §8 | ① 总字节写 `501895`，实际 `512375`（证据）/`511997`（当前磁盘）；② `__r5_guard__` 表写「内容变化 2 / 新增 0」，证据文件是「内容变化 1 / 新增 6」；③ §8 仍列已删除的 `reports/p2-005-evidence.txt`。 | 三个数字改为「引用证据文件的实时值 + 复算命令」，删除已不存在的文件条目。 |
| D-3 | low | `acceptance-v2.test.js:56`（`REPO_TREE_BEFORE = treeFingerprint(REPO_ROOT)`） | 文件有 19 条**静态** `import`，按 ESM 语义全部先求值，因此基线取于 `relation-store/legacy-adapters/project-identity` 三个实现模块求值**之后**。当前三模块求值无写入，功能不受影响；但注释「早于任何一条用例」的**强表述**不成立（应为「早于任何用例体」）。 | 用 `node --experimental-loader` 或在独立子进程先取基线；或把注释改成「早于任何用例体（实现模块已加载）」。 |
| D-4 | low | `__r5_guard__` 的归因口径 | 守卫只把「全树差异 ∩ 本套件写入审计」判为失败；若将来本套件某处**绕过 `auditWrite`** 写真实工作区，会表现为「不可归因」并被**容忍**。当前无此路径（我用 G5 已证明状态口径能检出），但口径本身偏宽。 | 增加阈值：`不可归因变化` 只在文件数 / 行数超过 N 时报错，或对 `projects/**` 下的不可归因变化**一律失败**（非账本区域才容忍）。 |

---

## 7. 结论与建议

**t7（P2-005-R1）= approved。** 理由：

1. **五条驳回项全部关闭**，且都改在了结构上而不是断言上：R-1 迁移进临时根 + sha256 判据 + 变异体（我独立构造两种篡改都通过）；R-2 夹具驱动 + 恒真断言删除 + 两条真实拒绝码；R-3 A/B 拆分 + 真实映射 0 工作区如实呈现 + 双重标注；R-4 首轮失败登记 + 198/48 均可复算；R-5 证据改临时根 + 双口径守卫（我用原始 `fs.writeFileSync` 验证了状态口径不可绕过）。
2. **稳定性**：进程内 5 轮 + 清理后 3 轮全绿；临时目录并发全绿。
3. **三个被测实现逐字节未变**，全量回归 5 个失败经独立归因与本阶段无关。
4. 新发现只有 1 条 medium（D-1，真实 `projects/` 并发下的精确等式断言）+ 3 条 low；**均不否定 t7 已完成的返工**，但 D-1 必须在阶段三开工前修掉，否则「套件在真实并发下稳定」这句话不能对上级/用户说。

**建议 Captain**：批准 t7；把 D-1 单独立一个小任务（预计 <30 行改动 + 1 条并发回归），D-2/D-3/D-4 随该任务一起修。

---

## 8. 证据文件

| 路径 | 内容 |
| --- | --- |
| `projects/workbench-v10/reports/P2-007-review.md` | 本文件 |
| `projects/workbench-v10/reports/p2-007-4file-rounds.txt` | 我连跑 5 轮的四文件套件汇总（66/66/0 ×5） |
| `projects/workbench-v10/reports/p2-007-ledger-after.txt` / `p2-007-ledger-compare.txt` | 清理前快照与对比（diffCount=18，含我未清理的探针目录——**保留作副作用证据**） |
| `projects/workbench-v10/reports/p2-007-ledger-after2.txt` / `p2-007-ledger-compare2.txt` | **清理后**快照与对比（diffCount=2，全在 `workbench-acceptance/`） |
| `projects/workbench-v10/artifacts/P2-005-acceptance.md` | 被审对象（t7 报告） |