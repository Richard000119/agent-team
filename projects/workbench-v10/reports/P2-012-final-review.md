# P2-012 阶段二终审（第二轮独立复审 / t13）

> **任务**：workbench-v10 阶段二 —— 在 `plugin/dsh-agent-team/src` 内新增 Project/Mission 稳定身份映射与
> SQLite 关联扩展库（Assignment / Attempt / Submission / Review），接入旧存储只读适配器。
>
> **复审者**：`qa-reviewer-m3`（**独立终审**，与实现者身份不同）
> **复审时点**：2026-11-24 上午（Asia/Shanghai）
> **被审基线**：t12 之后的**当前字节**（不复用 t10 的结论，只复用 t10 的 sha256 记录做「是否被改动」的判定）
> **判定口径**：sha256 字节比对（三个被测实现文件在 git 中是 **untracked**，`git diff --stat` 无输出
> 是**天然**结果，**不构成任何证据**；本轮只认 sha256）
>
> **结论：✅ APPROVED**

---

## 0. 一句话结论

t10 的**唯一**阻断项（F1：「旧账本文件被**删除**时用例无法判负」）经 t11 → t12 两轮返工后，
在**当前字节**上**已实证关闭**；其余硬边界、契约一致性、旧账本零破坏、无双写、无 `unknown` 掩盖
全部**独立复现通过**。全量回归中出现的失败用例，经隔离归因，**无一落在阶段二的四个测试文件上**。

---

## 1. 被审对象的字节基线（本轮实测）

### 1.1 三个被测实现文件 —— 与 t10 记录**逐字相同**

| 文件 | sha256 | 字节 | mtime | 与 t10 比 |
| --- | --- | --- | --- | --- |
| `plugin/dsh-agent-team/src/relation-store.js` | `94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a` | 58718 | 2026-11-23 18:30:49 | **MATCH** |
| `plugin/dsh-agent-team/src/legacy-adapters.js` | `9e406b1ac42d3af4ed70cd5cd284233ba46058dbefb126001faf796364b0035e` | 27372 | 2026-11-23 18:37:26 | **MATCH** |
| `plugin/dsh-agent-team/src/project-identity.js` | `b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38` | 54720 | 2026-11-23 18:04:10 | **MATCH** |

> **推论（重要）**：t11 / t12 两轮返工**只改了测试与报告**，**一个字节都没动被测实现**。
> 因此本轮不存在「实现层的阶段二新缺陷」这一可能性 —— 任何实现缺陷都必须早于 t10 存在，
> 而 t10 未发现实现缺陷。

### 1.2 三个测试文件 —— t12 改过，本轮复测期间**稳定**

| 文件 | sha256 | mtime | 与 t10 比 |
| --- | --- | --- | --- |
| `test/acceptance-v2.test.js` | `1b7e770b23bc7d642f72d1a26dc717a861e8bf61d8cd369d5a995511b8b46d1b` | 2026-11-24 09:58:21 | 已改（t10 为 `361c58b7…`） |
| `test/acceptance-v2-fixtures.mjs` | `5478b5ec761d4f8ff23194e46c8baa8501b898c3fc6f251cbcfd0e48bd9a7fac` | 2026-11-24 09:55:53 | 已改（t10 为 `17e94418…`） |
| `test/acceptance-v2-doubles.mjs` | `7f6ff65095948531bb4368d3c0caecae3887800145f598a906c1e9349bcd8462` | 2026-11-23 18:43:51 | 未改 |

**复审结束时再测一次**：三个实现文件 sha256 仍全部 MATCH，三个测试文件 sha256 仍与本轮开始时一致
（复审期间**没有**被其它会话改动 —— 这点重要，因为复审期间确有其它会话在改 `src/index.js`、
`src/core.js` 等文件）。

---

## 2. 逐项独立核验（A ~ H）

### A. 端到端负例：删真实旧账本文件 → 必须判负 ✅

**手法**：把**整个工作区**（`plugin/` + `projects/`）复制到 `%TEMP%` 临时根，在**副本**里删掉
`projects/workbench-v09/tasks.json`（sha256 `8906961c…c9bad9`，11094 字节，与 Captain 删的同一文件），
再跑**完全相同**的验收命令。

| 场景 | 结果 |
| --- | --- |
| 对照（副本完整） | `tests=69 pass=69 fail=0 exit=0` ✅ |
| 删除 `projects/workbench-v09/tasks.json` 后 | `tests=69 pass=68 fail=1 exit=1` ✅ **红灯** |

判负消息命中「**旧账本基线内的文件缺失（破坏，必须判负）**」并**点名该路径**。

> **硬约束遵守**：被删的是**临时根副本**。真实 `projects/workbench-v09/tasks.json`
> 全程 **未被删除、未被改写**（复审结束后复测 sha256 仍为 `8906961c…c9bad9`）。
> 临时根在脚本结束时已删除（`existsSync(root) === false`）。

### B. 不假红：删**非基线**文件不得误判 ✅

函数级 10 场景实验（自建，含修正后版本）结果 **10/10 PASS**：

| 场景 | 期望 | 实测 |
| --- | --- | --- |
| 删 1 个非基线文件 | 判绿，`concurrentGone=1` | ✅ |
| 删 16 个非基线文件（= 上限） | 判绿，`concurrentGone=16` | ✅ |
| 删 17 个非基线文件（> 上限） | 判负，消息「非基线文件并发消失数 17 超过上限 16」 | ✅ |
| 干净根不动 | 判绿，无假红 | ✅ |

> **D-1 的假红修复未回退。** 注：v1 版实验设计有三处缺陷（非实现缺陷，已自行修正并登记）：
> ① 非基线噪音文件命名为 `f0.json` 而非 4 个规范账本名之一 → `snapshotLedgers` 不枚举它 →
>    `concurrentGone` 恒为 0 → B2/B3 失去意义；② 内容篡改场景在**快照之前**篡改 →
>    快照记录的就是篡改后的值 → 比对同义反复；③ 「对照」场景同样的次序错误。
> 修正后（先快照、后篡改；噪音文件改用 `tasks.json`）10/10 PASS。

### C. 两条删除路径**分别**判负 ✅

| 路径 | 机制 | 实测 |
| --- | --- | --- |
| (a) **快照时即缺失** | `classifyMissingFromSnapshot(snapshot, baselineSet)` → `baselineMissing` | 判负，消息点名路径 ✅ |
| (b) **复核窗口内消失** | `classifyVanished(files, baselineSet)` → `baselineLost` | 判负，消息「旧账本基线内的文件被删除（破坏，必须判负）」✅ |
| (b) + 20 个非基线同时消失 | 基线优先 | 判负并**点名基线文件** ✅ |

> 这正是 t10 阻断项的核心：**t10 之前**，被删文件若在快照前就不存在，则它**根本不在快照里**，
> 比对永远看不见它 → 全绿。t12 的 `classifyMissingFromSnapshot` 是**反向**核对基线集合
> （基线里的每个路径**都应当**出现在快照里），才补上了这个洞。

### D. 真实守门与变异体**共用同一份判据代码** ✅

- 重跑 `projects/workbench-v10/reports/p2-011-same-code-path-proof.mjs` → **8/8 PASS**，
  VERDICT「真实守门与变异体共用同一份判据代码（verifyLedgerIntegrity）」。
- **本轮独立结构复核**（不依赖该脚本）：真实守门段
  （`acceptance-v2.test.js:296-334`）**无内联 `sha256File` 复核循环**、**无内联 ENOENT 捕获**
  （仅注释中出现 ENOENT 字样；唯一的 `sha256File` 调用在 `:167`，属临时根映射，与守门无关）；
  `verifyLedgerIntegrity` 被调用 4 次、`classifyVanished` 1 次。

### E. F2 / F3 / F4 / F5 / F6 逐条 ✅

| 项 | 要求 | 实测 | 位置 |
| --- | --- | --- | --- |
| **F2** | 删除「400+ 文件」「任何破坏都表现为内容变化」两句**假断言** | 两句**仅以"被更正的引文"形式**出现，正文不再有活的假断言；并写明**为何为假**（旧账本只有 48 个文件，「删除」这一破坏形态**根本不表现为内容变化**） | `acceptance-v2.test.js:144-148`；报告 L525/L527/L528/L1339/L94 |
| **F3** | `classifyVanished` 返回 `baselineLost` / `concurrentGone` **分别计数、分别断言** | 已实现，实验与实测均确认 | `acceptance-v2-fixtures.mjs:112-130`；报告 L507-508、L1342 |
| **F4** | 字节数加**采集时点**限定 | 已加：正文 §3 说明段 + §3 证据表行 + §8 复算表三处均注明「**采集时点值，非不变量**…**不作为验收判据**」 | 报告 L405-412、L1048、L1206 |
| **F5** | `UNKNOWN_REASON_REQUIRED` **回归用例** | 已加，**7 个场景**（①空对象 ②只给 provider ③unknownReason 空串 ④拒绝后不留半条记录 ⑤附合法 unknownReason 被接受且保留且不凭空补 provider/model ⑥完整 provider+model ⑦patch 路径同样受约束） | `relation-store.test.js:315-383` |
| **F6** | 夹具名与真实目录名**永不相交** | 已改用 `zz-fixture-tmp-` 前缀（`FIXTURE_SLUG_PREFIX`，A/B/C 三个 slug）；旧名 `proj-alpha/beta/gamma` 只在注释里作为「为何改名」的历史说明 | `acceptance-v2.test.js:62-65`、`:194` |

> 报告 L1345 写「7 个场景」——**准确**（我第一遍只数到 6，漏了 ④「拒绝后不得产生半条记录」）。

### F. 全量回归归因 ✅

**全量跑法**（37 个 `*.test.js` 显式文件列表）：

```
tests=311  pass=299  fail=11  skipped=1   exit=1
```

> t12 报的是 `322/307/14 fail/1 skipped`。**总数对不上是正常的** —— 复审期间确有其它会话在改
> 测试文件（例如 `task-acceptance-banner.test.js` 的 mtime 在我复审进行到一半时变成了
> `10:31:57`，即**正在被写入**）。因此我**不采信任何一方的总数**，只做**归因**。

**失败用例按源文件归类**（用失败用例名反查源码归属）：

| 源文件 | 失败数 | 归属 |
| --- | --- | --- |
| `command-outcome-client.test.js` | 1 | 非阶段二 |
| `host.test.js` | 1 | 非阶段二 |
| `model-client.test.js` | 1 | 非阶段二 |
| `p0-client.test.js` | 1 | 非阶段二 |
| `task-acceptance-route.test.js` | 6 | 非阶段二 |
| **阶段二四个测试文件** | **0** | — |

**决定性隔离证据**：`task-acceptance-route.test.js` **单独跑**（不带任何阶段二文件）就是
`tests=8 pass=2 fail=6 exit=1`，失败原因是 `actual: 500, expected: 404/409` ——
**宿主路由层自己抛错**，该文件只 `import` 了 `src/index.js`，**不 import 任何阶段二模块**。
⇒ 这 6 个失败**与阶段二无因果关系**，是其它会话在途改动所致。

**任务点名的 `task-acceptance-banner.test.js`**：
- 单独跑 → `tests=8 pass=8 fail=0 exit=0` ✅
- 与阶段二四个文件同跑 → `tests=77 pass=77 fail=0 exit=0` ✅

> t12 报的「banner 单跑 8/8 绿、与其他文件同跑 6 个失败」**本轮未复现** —— 那是复审期间
> 其它会话**正在写入**该文件造成的瞬态（文件 mtime `10:31:57`）。本轮该文件无论单跑还是
> 与阶段二同跑都全绿。**这本身就是「那批失败不属于阶段二」的旁证。**

**阶段二四个文件隔离跑（单独跑）**：

```
project-identity.test.js   tests=16 pass=16 fail=0 skipped=0 exit=0
relation-store.test.js     tests=20 pass=20 fail=0 skipped=0 exit=0
legacy-adapters.test.js    tests=15 pass=15 fail=0 skipped=0 exit=0
acceptance-v2.test.js      tests=18 pass=18 fail=0 skipped=0 exit=0
                                 合计 69 / 69 / 0
```

### G. 并发稳定性 ✅

**手法**：与 t11 同机制（异步 `spawn` + `setInterval` 压力写入器，反复建目录/写文件/删目录，
制造「快照与复核之间消失」），但**整个仓库复制到临时根**，压力写入器**只写临时根的 `projects/`**。

| 轮次 | 压力目录创建数 | 清理后残留 | 验收结果 |
| --- | --- | --- | --- |
| 1 | 2093 | 0 | `69/69/0 exit=0` ✅ |
| 2 | 1553 | 0 | `69/69/0 exit=0` ✅ |
| 3 | 1332 | 0 | `69/69/0 exit=0` ✅ |
| 4 | 1282 | 0 | `69/69/0 exit=0` ✅ |
| 5 | 1480 | 0 | `69/69/0 exit=0` ✅ |
| 合计 | **7740** | **0** | **5/5 轮全绿** |

> **硬约束遵守**：**真实 `projects/` 一个字节都没写**。复审结束后核对真实 `projects/` 仍是
> **12 个目录**（team-smoke / todo-api / workbench-*），**无任何 `p2012-stress-*` / `p2-008-stress-*`
> / 探针目录残留**。临时根已删除（`existsSync(root) === false`）。
>
> t11 的归档输出（真实 `projects/` 压力，11072 个目录、残留 0、5 轮 69/69）与本轮**独立复现一致**。

### H. 阶段二整体可交付性 ✅

#### H1. 契约一致性（vs `projects/workbench-v09/artifacts/V09-02-契约冻结.md`）

**实测方式**：起一个真实的 `relation-store`，用契约 §1.6~1.9 要求的**最小字段**建一条完整链
（assignment → attempt → submission → review），**逐字段读回核对**。

| 契约节 | 最小字段 | 实测 |
| --- | --- | --- |
| §1.6 Assignment | `assignmentId`、`taskId`、`roleId`、`executorRef`、`assignmentStatus` | **5/5 齐备** ✅ |
| §1.7 Attempt | `attemptId`、`taskId`、`assignmentId`、`planVersionId`、`sessionRef`、`executionStatus`、`modelRoute`、`previousAttemptId` | **8/8 齐备** ✅ |
| §1.8 Submission | `submissionId`、`attemptId`、`artifactRefs`、`verificationEvidence`、`summary`、`submittedBy` | **6/6 齐备** ✅ |
| §1.9 Review | `reviewId`、`submissionId`、`reviewerRef`、`verdict`、`findings` | **5/5 齐备** ✅ |

**契约不变量实测**：

| 不变量 | 实测 |
| --- | --- |
| 返工产生**新** Submission，旧的不被替换（`supersedesId` 指向旧） | ✅ |
| 重试产生**新** Attempt，旧的不被覆盖（`previousAttemptId` 指向旧） | ✅ |
| 改计划**不改**旧 Attempt 的 `planVersionId` | ✅ |
| 换人 → 新 Assignment + 旧 Assignment 仍在表 + Attempt 数不变 | ✅ |
| Attempt 必须记录 `planVersionId` | ✅ |
| Review 必须指向某次 `submissionId` | ✅ |
| 外键完整性（`validateParents` + `foreign_keys=ON` + 复合 FK） | ✅ |
| `mission_task` 复合主键 `WITHOUT ROWID` | ✅ |

**实数 31/31 通过。**

> 注：契约的最小字段以**两种形式**并存 —— 可查询的**散列**（`executor_kind`/`executor_id`、
> `verdict`、`model_route` 等）+ 承载契约字段的 JSON `payload` 列
> （源码注释 `relation-store.js:327` 明写「the `payload` JSON column holds the contract fields」）。
> 实测表结构：
> ```
> mission_task: mission_id, task_id, created_at
> assignment:   assignment_id, mission_id, task_id, role_id, executor_kind, executor_id,
>               controllable, revision, created_at, updated_at, source, data_version,
>               request_id, status, payload
> attempt:      attempt_id, task_id, mission_id, assignment_id, plan_version_id,
>               previous_attempt_id, session_ref, model_route, …, status, payload
> submission:   submission_id, attempt_id, mission_id, supersedes_id, submitted_by, …, payload
> review:       review_id, submission_id, mission_id, reviewer_kind, reviewer_id, verdict, …, payload
> ```
> `payload` 中的字段**读回时完整保留**（非"接受后丢弃"）。契约要求的 `executorRef`/`reviewerRef`
> 落在 `executor_kind`+`executor_id` / `reviewer_kind`+`reviewer_id` 两列，语义等价。

#### H2. 旧账本零破坏 ✅

用仓库自带 `projects/workbench-v10/tools/ledger-hash.mjs` 取当前快照，与**最早的真实基线**
`p2-002-mapping-before.txt`（2026-11-23T09:53:31Z）比对：

```
diffCount = 2   分类 {"content-changed":2}
  content-changed | projects/workbench-acceptance/tasks.json
  content-changed | projects/workbench-acceptance/events.jsonl
```

- 48 个基线文件里 **46 个逐字未变**；
- 变动的 2 个**全部**落在 `projects/workbench-acceptance/` —— 属另一并发会话
  （P2-006 已定位：该会话 18:27–18:44 持续往 `workbench-acceptance/` 追加 `WB-ACCEPT-*` 事件），
  **与阶段二无关**；
- `projects/` 目录数仍是 **12**，无新增/消失项目。

**阶段二自身的零写入证据（`__r5_guard__` 实跑）**：

```
真实工作区 本用例是否写入           = false
落在临时根内的写入次数               = 144
全树指纹 内容变化的文件数             = 0
全树指纹 新增的文件数                 = 0
全树指纹 消失的文件数                 = 0
全树差异中可归因于本套件的项数         = 0
全树差异中不可归因于本套件的项数       = 0
```

写入审计表中**每一条**的 `insideRepo` 均为 `false`（被测代码写的确全是临时根）。

#### H3. 硬边界 ✅

| 边界 | 实测 |
| --- | --- |
| **不安装、不重启** | 宿主安装目录 `C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\` 下**全部**条目 mtime 均为 `2026-10-20 19:15:50`（远早于阶段二 2026-11-23）；`resources/app.asar` 369424689 字节，mtime 同为 `2026-10-20 19:15:50` —— **未被触碰** |
| **宿主仍为 0.5.6** | 已安装 profile `…\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team\package.json` → `"version": "0.5.6"`，mtime `2026-11-23 13:38:17`（阶段二开工前）。已安装 `src/` 目录中**不含** `relation-store.js`/`legacy-adapters.js`/`project-identity.js` ⇒ 阶段二**从未被安装**。仓库内 `package.json` 的 `0.5.7` 是**仓库源码版本**，其 `git diff` 仅 `"version"` 一行（0.5.6→0.5.7），属另一会话（Captain 已在 P2-006 §6 定界），且**从未安装** |
| **不启动真实 Agent / 不投递真实指令** | 阶段二三个模块在 `src/index.js` 中**引用数 = 0**，在 `src/` 内**只被彼此引用**（`legacy-adapters→relation-store` 1 处、`relation-store→project-identity` 3 处）⇒ 阶段二代码**在真实宿主里根本没有入口**，不可能启动真实 Agent |
| **不改大页面** | 宿主侧目录（`apps/`、`src/`、`lib/`、`packages/`）在阶段一时间窗内的改动扫描结果见 §4；阶段二三个实现文件 sha256 **MATCH**，`src/index.js` / `src/core.js` / `src/client.js` / `src/management.js` / `src/manager-store.js` / `lib/client.js` / `package.json` 的 `M` 状态**属另一会话**（复审期间这些文件的 mtime 仍在变动，如 `src/index.js` = `10:43:31`、`src/core.js` = `10:30:50`、`src/manager-store.js` = `10:34:35`，明显是**在途**改动），阶段二未触碰 |
| **不修改任何真实旧账本文件** | 全部破坏性实验均在 `%TEMP%` 副本内完成；真实 `projects/workbench-v09/tasks.json` sha256 复测仍为 `8906961c…c9bad9` |

#### H4. 无 JSON + SQLite 双写 ✅

- `legacy-adapters.js`（旧存储适配器）**只读**：全文（剥注释后）**无任何**
  `writeFileSync`/`appendFileSync`/`rmSync`/`unlinkSync`/`mkdirSync`/`renameSync` ✅
- `project-identity.js` 的写路径经 `assertMappingPath()` **双重把关**：
  ① 基名命中 `LEDGER_FILES`（`project.json`/`tasks.json`/`goal.md`/`events.jsonl`）⇒ 抛
  `LEDGER_WRITE_REFUSED` / 409；② 目标必须在 `projects/workbench-v10/` 之内 ⇒ 抛
  `MAPPING_*` 错误。写入采用 `tmp` + `rename` 原子替换 ✅
- `relation-store.js` 只写 SQLite（`mkdirSync`/`unlinkSync` 用于库文件自身维护，不触账本）✅

#### H5. 无 `unknown` 掩盖 ✅

`relation-store.js:363-378` `normaliseModelRoute()`：缺 `provider`/`model` 时
**必须**附非空 `unknownReason`，否则抛 `UNKNOWN_REASON_REQUIRED` / 400
（源码注释直引契约 §1.7「可为 null 并附原因」）。**有回归用例守着**（F5，7 场景）。
另有 `executionStatus` 严格枚举（`created/delivering/accepted/running/ended/failed/cancelled/unknown`）、
`update` 必须带 `expectedRevision`（禁止 last-write-wins）、`list` 必须带过滤条件等，
均为**白名单式**收紧，不存在「随便填个值蒙混过关」的路径。

---

## 3. 复审期间发现的、两处**非阻断**的表述瑕疵

以下两项**不影响功能、不影响判定**，登记但**不构成驳回理由**；如 Captain 希望报告文字更严谨可择机修正。

### 3.1 `p2-011-same-code-path-proof.mjs` 头部自称「dynamic probe（打桩）」，实现是**纯静态**源码检查

- 文件：`projects/workbench-v10/reports/p2-011-same-code-path-proof.mjs`
- 位置：文件头注释（第 1–10 行附近）与 `reports/p2-011-same-code-path-proof-out.txt`
- 现象：注释声称做「动态探针（打桩）」，实际实现是把真实守门段**切出来剥注释后做字符串比对**，
  没有任何运行期注入。
- **为何不构成阻断**：该脚本的**实质结论已由我独立实测证实**（§2-D：我用自己的结构复核 +
  10/10 函数级实验 + 端到端 e2e，证明真实守门与变异体确实共用 `verifyLedgerIntegrity`）。
  脚本本身只是"证据工具的自我描述"写得比实际做的事更强。
- **如需修正**：把文件头「动态探针（打桩）」改为「静态源码结构核验」，或补一个真正的运行期打桩。
  **不要求**，因为结论已有独立证据。

### 3.2 报告 §7 的「三个实现未被改动」把 `git diff --stat` 与 sha256 并列作为证据

- 文件：`projects/workbench-v10/artifacts/P2-005-acceptance.md`
- 位置：**第 1116 行**
- 原文要点：列出三个 sha256 的同时，附「`git diff --stat` 对三者**无输出**」。
- **为何不构成阻断**：同一行**已经给出了 sha256**，而 sha256 才是有效证据；三个文件是
  **untracked**（`git status` 显示 `??`），`git diff --stat` 无输出是**天然**结果，
  单独看它**不能**证明"未改动"。它只是**冗余且弱**的一条旁证，不构成假陈述。
  （本复审的 Captain 口径更正 —— "untracked ⇒ `git diff --stat` 空输出不是证据" ——
  已在本轮全部改用 sha256。）
- **如需修正**：把该句的 `git diff --stat` 旁证删掉或降级为「（仅作参考，对 untracked 文件无证明力）」。

> 除上述两处外，**未发现被测实现缺陷、未发现用例缺陷、未发现报告数字失真**。

---

## 4. 复审期间真实工作区的并发改动（登记，非本复审所致）

复审期间（2026-11-24 09:5x–10:4x）其它会话**正在**修改工作区文件，本复审**逐字未碰**：

| 文件 | mtime（复审期间观测） |
| --- | --- |
| `plugin/dsh-agent-team/src/index.js` | 2026-11-24 10:43:31 |
| `plugin/dsh-agent-team/src/client.js` | 2026-11-24 10:43:31 |
| `plugin/dsh-agent-team/src/manager-store.js` | 2026-11-24 10:34:35 |
| `plugin/dsh-agent-team/src/core.js` | 2026-11-24 10:30:50 |
| `plugin/dsh-agent-team/test/task-acceptance-banner.test.js` | 2026-11-24 10:31:57 |
| `plugin/dsh-agent-team/test/manager-store-concurrency.test.js` | 2026-11-24 10:16:06 |

这解释了 t12 报的 `322/307/14 fail` 与本轮实测 `311/299/11 fail` 的**总数差异**，
以及 `task-acceptance-banner.test.js` 在 t12 时的瞬态失败。**归因结论不受影响**
（失败用例无一落在阶段二四个文件上，见 §2-F）。

---

## 5. 本复审的副作用登记（如实）

| 项 | 内容 |
| --- | --- |
| **真实 `projects/` 下创建探针目录** | **无**。所有破坏性/并发实验均在 `%TEMP%` 副本内进行 |
| **删除或改写真实旧账本文件** | **无**。真实 `projects/workbench-v09/tasks.json` sha256 复测仍为 `8906961c…c9bad9`；真实 `projects/` 仍是 12 个目录，48 个基线文件里 46 个逐字未变（2 个变化属另一会话，见 §2-H2） |
| **仓库内新增/修改的文件** | **仅 1 个**：`projects/workbench-v10/reports/P2-012-final-review.md`（本文件） |
| **`%TEMP%` 内的产物** | `p2012-inspect-baseline.mjs`、`p2012-exp-abc2.mjs`、`p2012-e2e.mjs`、`p2012-conc.mjs`、`p2012-hardbound2.mjs`、`p2012-ct3.mjs`、`p2012-attribute.mjs`、`p2012-parse-tap2.mjs`、`p2012-shape.mjs`、`p2012-contract.mjs`、`p2012-contract-run2.mjs`、`p2012-suite-r{1,2,3}.txt`、`p2012-samecode.txt`、`p2012-fullreg{2,3}.*`、`p2012-route-solo.txt`、`p2012-banner-*.txt`、`p2012-accept-only.txt`、`p2012-guard.txt`、`p2012-ledger-after.txt` |
| **临时根** | 创建 2 个（`p2012-exp2-*`、`p2012-e2e-*`）与 1 个并发用（`p2012-conc-*`），**均已删除**（`existsSync === false`） |
| **安装 / 重启 / 构建 / 投递真实指令** | **无**。全程只有 `node --test` 与本地只读脚本 |

---

## 6. 判定

### ✅ APPROVED

**理由**：

1. **t10 的唯一阻断项（F1）已实证关闭**，且是在**两个方向**上关闭的：
   快照时即缺失（`baselineMissing`）与复核窗口内消失（`baselineLost`）**分别**判负，
   端到端在**整仓副本**里实测 `69/68/1 exit=1` 红灯并点名路径（§2-A、§2-C）。
2. **D-1 假红修复未回退**：非基线并发消失 ≤ 16 判绿、> 16 判负，10/10 实测通过（§2-B）。
3. **真实守门与变异体共用同一份判据代码**，无内联复核循环、无内联 ENOENT 捕获（§2-D）。
4. **F2/F3/F4/F5/F6 逐条关闭**（§2-E）。
5. **全量回归的失败无一落在阶段二四个测试文件上**，并以
   `task-acceptance-route.test.js` **单独跑即失败**作为决定性隔离证据（§2-F）。
6. **并发稳定性 5/5 轮 69/69**，真实 `projects/` 零残留（§2-G）。
7. **契约最小字段与不变量 31/31 实测通过**（§2-H1）。
8. **旧账本零破坏**、**硬边界全部守住**、**无双写**、**无 `unknown` 掩盖**（§2-H2~H5）。

**遗留（不阻断，已登记）**：
- §3.1 —— `p2-011-same-code-path-proof.mjs` 头部自称「动态打桩」，实为静态检查（结论已有独立证据）。
- §3.2 —— 报告 L1116 把 `git diff --stat` 与 sha256 并列；对 untracked 文件前者无证明力（sha256 已在同一行给出）。
- **未在真实宿主验收**：T2-07 / T2-11 / T2-12 依赖宿主路由层，而阶段二三个模块
  `src/index.js` 引用数 = 0 ⇒ 真实宿主的 HTTP 状态码在本阶段**客观无法取得**。
  报告 L1100-1108 已如实标注「⚠️ 未在真实宿主验收」并写明根本原因 ——
  **这是诚实标注，不是隐瞒**；后续接线到宿主时需要再验一次。

---

*复审者：qa-reviewer-m3 ｜ 独立终审 ｜ 只读复审，未修改被测实现 / 用例 / 账本 ｜ 2026-11-24*
