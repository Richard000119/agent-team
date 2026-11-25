<!-- p0-path-migration:2026-11-25
本目录已于 2026-11-25 从 `projects/workbench-v11` 迁至 `tools/workbench-v11`。
原因：p0-read.py 会扫描 `projects/` 下每个目录并要求六个旧账本文件；`projects/workbench-v11`
仅为产物工作区（artifacts/ + reports/），无 project.json，导致 sample() 报
SOURCE_INVALID，进而使 p0-store.py:364 的 `or s['errors']` 对所有 bind 模式
抛出 SOURCE_CHANGED。迁出后 p0 身份集仍为 12 个 mission、bindingCandidateHash 不变。
本文中仍出现的 `projects/workbench-v11` 路径属**历史证据记录**（当时确为该路径），特此说明，
未作改写以免篡改审计痕迹。复算命令请改用 `tools/workbench-v11/reports/`。
-->

# P3-007 · 独立测试执行报告（qa-tester-m3）

> **执行者**：qa-tester-m3（测试执行角色，**独立于实现者 eng-dev 与复核者 qa-reviewer-m3**）
> **任务**：t6 · P3-002 返工（缺陷 1 / 缺陷 2 守门加固）的独立测试执行取证
> **本报告只产出证据，不下最终判据结论。** 判据（pass/fail）归 qa-reviewer-m3。
> **attempt**：`2794e9e2-b86a-4e80-aad2-e02fc554166c`（attempt 2；attempt 1 的 `a287685a-13a6-4257-b54b-49db1b71a39b` 已作废）
> **执行窗口**：2026-11-24 18:02 → 18:15（Asia/Shanghai）
> **仓库根**：`D:\技术研发部\agent-team`
> **被测插件**：`D:\技术研发部\agent-team\plugin\dsh-agent-team`

---

## 0. 执行者身份与边界声明

- 本人是**独立测试执行者**，不是实现者、不是复核者。所有脚本**自行编写**，**未复制** Captain 的 `captain-probe-defects.mjs` / `captain-probe-rework.mjs` / `captain-mutation-check.mjs`（仅知悉其存在，未取用其内容）。
- 所有破坏性实验都在 **TEMP 副本**内进行，**仓库内 `src/` `test/` 一个字节未改**（证据见 §7.1、§1.3）。
- 本报告不给出 pass/fail 判据。凡本报告写「通过」，仅指**该项客观检查的实测结果为真**，不等于整体验收通过。

### 0.1 本人自用的脚本（TEMP 内，未进仓库）

| 脚本 | 用途 | `node --check` |
|---|---|---|
| `%TEMP%\p3-007-tester-m3\reports\probe-defect1.mjs` | 证据 3 · 缺陷 1 守门实测 | exit=0 |
| `%TEMP%\p3-007-tester-m3\reports\probe-defect2.mjs` | 证据 4 · 缺陷 2 守门实测 | exit=0 |
| `%TEMP%\p3-007-tester-m3\reports\mutate.mjs` | 证据 5 · 变异体判别力 | exit=0 |
| `%TEMP%\p3-007-tester-m3\reports\check-ledger.mjs` | 证据 6 · 旧账本零破坏 | exit=0 |
| `%TEMP%\p3-007-tester-m3\reports\check-baseline.mjs` | 证据 7 · 基线未被改弱 | exit=0 |
| `%TEMP%\p3-007-tester-m3\reports\compare-baseline.mjs` | 证据 7 · 与 eng-dev 留存副本逐字节比对 | exit=0 |

### 0.2 硬边界遵守情况

- 仓库内 `src/relation-store.js`、`src/loop-store.js`、`test/relation-store.test.js`、`test/loop-store.test.js`、`test/acceptance-v2*.js` **全程只读**；§1.3 的前/后 sha256 对比可证。
- 未修改 `src/index.js` / `src/client.js` / `src/core.js` / `src/management.js` / `src/manager-store.js` / `lib/client.js` / `package.json`。
- 未修改 `projects/**` 下任何旧账本文件（§6 有逐文件 sha256 证据）。
- 副本一律用 `robocopy ... /E /XD node_modules` 或 `cpSync` 生成，**排除 `node_modules`**；副本内所有写入均用**绝对路径**。

---

## 1. 证据 1 · 回归稳定性（连跑 ≥3 轮）

### 1.1 命令原文

```powershell
cd D:\技术研发部\agent-team\plugin\dsh-agent-team
node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js test/loop-store.test.js
```

### 1.2 实测结果（attempt 2，共 6 轮）

| 轮次 | 日志文件 | exit | tests | suites | pass | fail | cancelled | skipped | todo |
|---|---|---|---|---|---|---|---|---|---|
| r1 | `logs\a2-run-r1.txt` | 0 | 111 | 0 | 111 | 0 | 0 | 0 | 0 |
| r2 | `logs\a2-run-r2.txt` | 0 | 111 | 0 | 111 | 0 | 0 | 0 | 0 |
| r3 | `logs\a2-run-r3.txt` | 0 | 111 | 0 | 111 | 0 | 0 | 0 | 0 |
| r4 | `logs\a2-run-r4.txt` | 0 | 111 | 0 | 111 | 0 | 0 | 0 | 0 |
| r5 | `logs\a2-run-r5.txt` | 0 | 111 | 0 | 111 | 0 | 0 | 0 | 0 |
| r6 | `logs\a2-run-r6.txt` | 0 | 111 | 0 | 111 | 0 | 0 | 0 | 0 |

**6 轮完全一致：tests/pass/fail = 111/111/0，fail=0，exit=0。**
各轮均扫描 `^✖ ` 与 `^not ok ` 失败标记：**0 条命中**。

原始摘录（r6）：

```
ℹ tests 111
ℹ suites 0
ℹ pass 111
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
```

### 1.3 静态性取证（Captain「先取证再定性」纪律）

run 前 / run 后逐文件 sha256，**6 个关键文件全部一致**：

```
dffba2a3f4b4bfe35893a700338a53f95149ab6648e5622de5ca1cdc0eab9896 src/relation-store.js
d9c5054b253a0303fa0689e768db42a96bd6d09af228e946e89c583b4e44b846 src/loop-store.js
8af74100686b4ec89807a21b1ad2c516e277b53a9dfe2b2dbaefd9f4a20d3753 test/relation-store.test.js
2703d5aa4e57f0bd3214f6464286c7662ed2f53916fae1ed7e3a1db5a2627d6a test/loop-store.test.js
53086a6b7fde5e95fe95c5e59b16fb4d089276a3415d88dd99186d5370c2125b test/acceptance-v2.test.js
7b8b85d861668a79ec29de0db82b41fb57b28881fbb3c0ec2738d37e663410f0 test/acceptance-v2-fixtures.mjs
```

**结论（本项客观事实）**：6 轮运行期间**文件状态完全静态**（前/后 sha256 相同），**未观察到任何波动**。因此不存在「同静态文件状态下时绿时红」的情形。若后续复跑出现波动，按 Captain 纪律应先比对 mtime 再定性。

### 1.4 ⚠️ 与任务书「104 条基线」的对账（必须如实报告）

任务书写「既有 104 条基线」。**实测观察到的计数与该数字不符**，如实报告如下：

| 时点 | 观察到的 tests | 说明 |
|---|---|---|
| attempt 1（2026-11-24 12:37–12:44） | **113** / 113 pass / 0 fail / exit=0 | 3 轮一致 |
| attempt 2（2026-11-24 18:02 起） | **111** / 111 pass / 0 fail / exit=0 | 6 轮一致 |

**113 → 111 的差 2 条，已用 sha256 + mtime 查明原因（不是猜测）**：

| 文件 | attempt 1 的 sha256 / mtime | attempt 2 的 sha256 / mtime |
|---|---|---|
| `test/acceptance-v2.test.js` | `c582111b…` / `2026-11-24T04:00:21.688Z`（101869 B） | `53086a6b…` / `2026-11-24T07:12:52.376Z`（94781 B） |
| `test/acceptance-v2-fixtures.mjs` | `2a640e32…` / `2026-11-24T03:59:54.588Z`（39386 B） | `7b8b85d8…` / `2026-11-24T06:59:32.245Z`（45619 B） |

两文件 mtime 分别落在本地 **11:59:32** 与 **12:12:52**，**晚于** attempt 1 的三轮（12:37–12:44 之前的那次记录是 12:37 起跑，编辑发生在 11:59/12:12 之后）。即：**attempt 1 的 113 是编辑落地前的旧状态，attempt 2 的 111 是当前状态**。attempt 1 的数字作为**已过时（stale）**保留记录，不予隐藏。

**未能验证**：「104 条基线」这一数字的来源。本人未能定位任何产生 104 这一计数的权威基线文件或提交。实测两个时点分别为 113 与 111，**均不等于 104**。该数字与实测的关系**未能验证**，请 qa-reviewer-m3 与 Captain 判定其口径。

---

## 2. 证据 2 · 新增判别力用例清单（独立核验 Captain 点名的 9 条）

核验方法：本人**独立**用 `Select-String` / 逐行读取定位，**逐条读全文**，确认断言打在**真实写路径**上、且**包含 0 行落库 / 状态不变 / 正常路径放行**这三类关键断言，**未被削弱**。

### 2.1 缺陷 1 侧 · `test/relation-store.test.js`

| # | 用例名 | 行号 | 断言要点（本人读全文核对） |
|---|---|---|---|
| 1 | `t5-D1: hostVerified:true + 编造证据 → 被拒，且 0 行落库（无论证据写成什么）` | **:1211** | 5 值证据矩阵 `'x'` / `''` / `'宿主已确认'` / `'C:/nonexistent/receipt-99999.txt'` / `'编造的证据：从未发生过的宿主确认 #99999'`；断言 `err` 存在、`status===400`、`code ∈ {PLAN_HOST_VERIFICATION_UNSUPPORTED, PLAN_CONFIRMATION_EVIDENCE_REQUIRED}`、`deepEqual(store.counts(), before)`、**落库行数 === 0**、且**无任何记录** `confirmationUnknownReason === null`、所有记录均带 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED` |
| 2 | `t5-D1: 同内容但不声明 hostVerified → 放行且未知原因码必须保留` | **:1273** | 断言 `created === true`、`confirmationUnknownReason === 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED'`、证据引用**逐字保留** |
| 3 | `t5-D1: 不声明 hostVerified 且不带原因码 → 仍被拒（守门不是靠 hostVerified 才生效）` | **:1299** | 断言 `err`、`status===400`、`code === 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED'`、**计数不变** |
| 4 | `t5-D1 变异体对照：守门与正常路径共用同一入口 —— 放行路径仍能登记（证明不是一律拒绝）` | **:1324** | **同入口证明**：正常路径 `created === true`；`hostVerified:true` ⇒ `status 400` + `code === 'PLAN_HOST_VERIFICATION_UNSUPPORTED'`；正常路径行数 1 / 变异路径行数 0 |

### 2.2 缺陷 2 侧 · `test/loop-store.test.js`

| # | 用例名 | 行号 | 断言要点（本人读全文核对） |
|---|---|---|---|
| 5 | `t5-D2: rework 的 taskId 校验 · rerun:false + 错误 taskId → 409，原提交状态不变，0 行新增` | **:1351** | 5 值错误 taskId 矩阵 `''` / `'WRONG-TASK'` / `'T-B'`（**另一个真实存在的任务**）/ `' T-A '`（空白）/ `'t-a'`（大小写）；断言 4xx（409 或 400）、`code ∈ {REFERENCE_SCOPE_MISMATCH, TASK_ID_REQUIRED}`、`deepEqual(store.counts(), before)`、**原提交状态不变**、**revision 不变**、**submission 列表长度仍为 2** |
| 6 | `t5-D2: rework 的 taskId 校验 · rerun:true + 错误 taskId → 409 且未创建新 Attempt，0 行新增` | **:1415** | 断言 **attempt 计数不变**、**0 行新增**、**原提交未被 supersede** |
| 7 | `t5-D2 顺序约束：rerun:true 的 taskId 校验必须由 rework 自己拦下（不得依赖内层 attempt 守门兜底）` | **:1473** | 断言拒绝**来自 rework 自身**的 taskId 守门（`err.field === 'taskId'`），不得由内层 attempt 守门兜底 |
| 8 | `t5-D2: 正确的 taskId → 正常放行（证明不是一律拒绝）· 两个分支都放行` | **:1526** | 断言**两个分支均放行**，且新 attempt 带**正确 taskId** |
| 9 | `t5-D2 变异体对照：rework 的守门与正常路径共用同一个函数——把 taskId 校验去掉，变异体必须变红` | **:1572** | 断言 `err.code === 'REFERENCE_SCOPE_MISMATCH' && err.status === 409` |

**核验结论（客观事实）**：Captain 点名的 **9 条全部存在**，行号与上述一致；本人逐条读全文确认**断言未被削弱**——每条都同时具备「被拒时 0 行落库」与「正常路径放行」两侧的对照断言，且**打在真实写路径**（`store.registerPlanReference({...})` / `store.rework({...})`）上。

辅助函数：`test/loop-store.test.js:1342 seedTwoTasks(store, missionId)` 在同一 mission 内建 `T-A` / `T-B` 两个任务各带一提交——这是第 5 条能覆盖「**另一个真实存在的 taskId**」的前提。

---

## 3. 证据 3 · 缺陷 1 守门实测（真实写路径）

### 3.1 方法

在 TEMP 隔离根内，通过 `file://` 动态 import 副本的 `src/relation-store.js`，调用**真实写路径** `store.registerPlanReference({...})`。本人自建 `fixtureMapping()`（projectId = `uuidv5(NAMESPACE, 'project:<workspace>/unverified-slug/p3-007-independent')`；mission 由 `deriveMissionIdForUnregisteredMission` 从 `workbench-v09` / `workbench-v10` 派生），用 `mkdtempSync` 建隔离根，每次用例后 `rmSync` 清理。

```powershell
node --check %TEMP%\p3-007-tester-m3\reports\probe-defect1.mjs   # exit=0
node %TEMP%\p3-007-tester-m3\reports\probe-defect1.mjs %TEMP%\p3-007-tester-m3\copy
# RUN EXIT=0 ；SUMMARY: 0 failing check(s)
```

### 3.2 实测：hostVerified:true + 编造证据（5 值矩阵）

| 编造的证据 | 实际拒绝码 | HTTP 状态 | 落库行数 |
|---|---|---|---|
| `"x"` | `PLAN_HOST_VERIFICATION_UNSUPPORTED` | 400 | **0** |
| `""` | `PLAN_CONFIRMATION_EVIDENCE_REQUIRED` | 400 | **0** |
| `"宿主已确认"` | `PLAN_HOST_VERIFICATION_UNSUPPORTED` | 400 | **0** |
| `"C:/nonexistent/receipt-99999.txt"` | `PLAN_HOST_VERIFICATION_UNSUPPORTED` | 400 | **0** |
| `"编造的证据：从未发生过的宿主确认 #99999"` | `PLAN_HOST_VERIFICATION_UNSUPPORTED` | 400 | **0** |

五种情形下计数均保持：
```json
{"assignment":0,"attempt":0,"submission":0,"review":0,"missionTask":0,"planReference":0}
```
且**没有任何记录**的 `confirmationUnknownReason === null`，全部带 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`。

### 3.3 实测：对照组

| 对照 | 实测结果 |
|---|---|
| **不声明 `hostVerified` + 同样内容** | `created === true`，`confirmationUnknownReason === "PLAN_CONFIRMATION_NOT_HOST_VERIFIED"`，编造的证据引用**逐字保留** → **`PLAN_CONFIRMATION_NOT_HOST_VERIFIED` 原因码被完整保留** ✅ |
| **不声明 `hostVerified` + 不带原因码** | **400 / `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`**，0 行落库 → **被拒** ✅ |
| `hostVerified: false` | 400 / `PLAN_HOST_VERIFICATION_UNSUPPORTED`，0 行落库 → **通道对 `false` 同样封闭** |

**观察（供复核者参考，非判据）**：`""`（空串证据）命中的是 `PLAN_CONFIRMATION_EVIDENCE_REQUIRED` 而非 `PLAN_HOST_VERIFICATION_UNSUPPORTED`——因为空串在到达 `hostVerified` 通道判定前已触发「证据必填」校验。**两者都是 400 且都 0 行落库**，守门效果等价；测试用例 `:1211` 已把这两个码都列入允许集合，故不构成不一致。

---

## 4. 证据 4 · 缺陷 2 守门实测 + 双分支落库核查

### 4.1 方法

```powershell
node --check %TEMP%\p3-007-tester-m3\reports\probe-defect2.mjs   # exit=0
node %TEMP%\p3-007-tester-m3\reports\probe-defect2.mjs %TEMP%\p3-007-tester-m3\copy
# RUN EXIT=0 ；SUMMARY: 0 failing check(s)
```

驱动**真实写路径** `store.rework({...})`，覆盖 `rerun:false` 与 `rerun:true` **两个分支**，错误 taskId 取 **5 个**（要求 ≥4）：

1. `''`（空串）
2. `'WRONG-TASK'`（不存在）
3. `'T-B'`（**同 mission 内另一个真实存在的任务**）
4. `' T-A '`（空白变体）
5. `'t-a'`（大小写变体）

### 4.2 实测：`rerun:false` + 错误 taskId

| 错误 taskId | 实测拒绝 | 状态码 | 计数变化 | 原提交状态 | 原提交 revision | submission 行数 |
|---|---|---|---|---|---|---|
| `''` | `TASK_ID_REQUIRED` | 400 | 无变化 | `submitted → submitted` | `1 → 1` | `1 → 1` |
| `'WRONG-TASK'` | `REFERENCE_SCOPE_MISMATCH`（`field=taskId`） | 409 | 无变化 | `submitted → submitted` | `1 → 1` | `1 → 1` |
| `'T-B'`（真实存在的别的任务） | `REFERENCE_SCOPE_MISMATCH`（`field=taskId`） | 409 | 无变化 | `submitted → submitted` | `1 → 1` | `1 → 1` |
| `' T-A '` | `REFERENCE_SCOPE_MISMATCH`（`field=taskId`） | 409 | 无变化 | `submitted → submitted` | `1 → 1` | `1 → 1` |
| `'t-a'` | `REFERENCE_SCOPE_MISMATCH`（`field=taskId`） | 409 | 无变化 | `submitted → submitted` | `1 → 1` | `1 → 1` |

计数基线（每次相同）：
```json
{"attemptCommand":0,"commandObservation":0,"assignment":2,"attempt":2,"submission":1,"review":0,"missionTask":2,"planReference":1}
```
**5 × 7 = 35 项检查全部 `[OK]`，0 failing。**

### 4.3 实测：`rerun:true` + 错误 taskId

| 错误 taskId | 实测拒绝 | 状态码 | **Attempt 行数** | 总计数 | 原提交是否被 supersede |
|---|---|---|---|---|---|
| `''` | `TASK_ID_REQUIRED` | 400 | `2 → 2`（**未新增**） | 无变化 | **否**（`submitted`） |
| `'WRONG-TASK'` | `REFERENCE_SCOPE_MISMATCH` | 409 | `2 → 2`（**未新增**） | 无变化 | **否** |
| `'T-B'` | `REFERENCE_SCOPE_MISMATCH` | 409 | `2 → 2`（**未新增**） | 无变化 | **否** |
| `' T-A '` | `REFERENCE_SCOPE_MISMATCH` | 409 | `2 → 2`（**未新增**） | 无变化 | **否** |
| `'t-a'` | `REFERENCE_SCOPE_MISMATCH` | 409 | `2 → 2`（**未新增**） | 无变化 | **否** |

**5 × 6 = 30 项检查全部 `[OK]`，0 failing。**

### 4.4 实测：正确 taskId（证明**不是**一律拒绝）

```
rerun:false => submission id=0fe6c96d-… attempt=null
  [OK] 放行 / [OK] 未创建 attempt / [OK] 原提交变为 superseded
rerun:true  => submission id=cd0fc614-… attempt.id=b1b92176-… attempt.taskId=T-A
  [OK] 放行 / [OK] 创建了新 attempt / [OK] 新 attempt 带正确 taskId=T-A
```

### 4.5 对照：跨 mission（既有守门仍生效）

```
thrown: status=409 code=REFERENCE_SCOPE_MISMATCH
  [OK] 被拒 / [OK] 0 行新增
```

**本项结论（客观事实）**：两个分支的守门均实测生效；错误 taskId 一律被拒且 **0 行落库**、**原提交状态与 revision 不变**、**`rerun:true` 未创建新 Attempt**、**原提交未被 supersede**；正确 taskId 在两个分支均正常放行，故**不是一律拒绝**。

---

## 5. 证据 5 · 独立变异体验证判别力（核心）

### 5.1 变异手法与「假红」防护

变异**只改条件、保留 throw 块**，因此不会产生孤块 `SyntaxError`：

| 变异体 | 文件 | 原条件 | 变为 |
|---|---|---|---|
| **M1** | `src/relation-store.js` | `if (src.hostVerified !== undefined && src.hostVerified !== null) {` | `if (src.hostVerified !== undefined && src.hostVerified !== null && false) {` |
| **M2** | `src/loop-store.js` | `if (previousTaskId !== taskId) {` | `if (previousTaskId !== previousTaskId) {` |

两处目标条件在副本中**各恰好出现 1 次**（已用 `[regex]::Matches(...).Count` 核实），脚本对出现次数 ≠ 1 的情况直接 ABORT，不会静默做出「未真正变异」的假绿。

### 5.2 ⚠️ 一个必须报告的环境陷阱（本人实测踩到并修正）

首次变异运行（扁平副本布局）出现 `tests=96 pass=95 fail=1`，失败原因是：

```
Error: ENOENT: no such file or directory, open '...\p3-007-tester-m3\projects\workbench-v10\reports\baseline-hashes.txt'
```

**根因（已查明，不是猜测）**：`test/acceptance-v2-fixtures.mjs:130`
```js
export const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
```
`REPO_ROOT` 是**相对测试文件位置**向上三级推导的。仓库里 `plugin/dsh-agent-team/test/` 向上三级 = 仓库根；扁平 TEMP 副本向上三级 = `%TEMP%\p3-007-tester-m3`，其下**没有 `projects/`**，于是只读夹具 `baseline-hashes.txt` 找不到 → 套件整体挂 1 条。

**修正**：把副本布局改为**与仓库同构**（`<root>/plugin/dsh-agent-team/**` + `<root>/projects/**`），并**先跑一组无变异的 CONTROL** 作为同环境对照。

> 这条本身是一条**可复现的实测观察**：`test/acceptance-v2.test.js` 对**仓库根的相对路径**存在依赖，脱离仓库根目录直接复制运行会失败。

### 5.3 CONTROL（同布局、无变异）—— 证明环境本身是绿的

```
CONTROL (no mutation) — same tree layout as the mutants
  exit code : 0
  parsed -> tests=111 pass=111 fail=0 skipped=0 todo=0
  SyntaxError occurrences in output: 0
  failing names: []
```

### 5.4 M1 变异体（缺陷 1 · hostVerified 通道）

```
occurrences of the guard condition in the copy: 1
wrote mutant to ABSOLUTE path: C:\Users\ADMINI~1\AppData\Local\Temp\p3-007-tester-m3\mutwork2\M1-hostVerified-channel\plugin\dsh-agent-team\src\relation-store.js
--- node --check src\relation-store.js ---
syntax self-test: PASS
node --check OK (no syntax error)
--- node --test (5 files) on the MUTANT ---
exit code : 1
parsed -> tests=111 pass=109 fail=2 skipped=0 todo=0
SyntaxError occurrences in output: 0
--- failing test names (2) ---
  ✖ t5-D1: hostVerified:true + 编造证据 → 被拒，且 0 行落库（无论证据写成什么）
  ✖ t5-D1 变异体对照：守门与正常路径共用同一入口 —— 放行路径仍能登记（证明不是一律拒绝）
--- VERDICT FOR THIS MUTANT ---
turned red: YES  (fail=2)
false red (SyntaxError present): NO
assertion-mismatch failure (not syntax): YES
```

**失败断言原文（证明是「断言不符」而非语法错）**：

```
test at test\relation-store.test.js:1211:1
✖ t5-D1: hostVerified:true + 编造证据 → 被拒，且 0 行落库（无论证据写成什么）
  AssertionError [ERR_ASSERTION]: 证据 "x"（单字符）的拒绝码必须是
    PLAN_HOST_VERIFICATION_UNSUPPORTED 或 PLAN_CONFIRMATION_EVIDENCE_REQUIRED，
    实际 PLAN_CONFIRMATION_NOT_HOST_VERIFIED
    at TestContext.<anonymous> (file:///C:/.../test/relation-store.test.js:1249:12)
  code: 'ERR_ASSERTION', actual: false, expected: true, operator: '=='
```

```
test at test\relation-store.test.js:1324:1
✖ t5-D1 变异体对照：守门与正常路径共用同一入口 —— 放行路径仍能登记（证明不是一律拒绝）
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
  + actual - expected
  + 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED'
  - 'PLAN_HOST_VERIFICATION_UNSUPPORTED'
    at TestContext.<anonymous> (file:///C:/.../test/relation-store.test.js:1356:10)
  code: 'ERR_ASSERTION', operator: 'strictEqual'
```

### 5.5 M2 变异体（缺陷 2 · rework taskId）

```
occurrences of the guard condition in the copy: 1
wrote mutant to ABSOLUTE path: C:\Users\ADMINI~1\AppData\Local\Temp\p3-007-tester-m3\mutwork2\M2-rework-taskId\plugin\dsh-agent-team\src\loop-store.js
--- node --check src\loop-store.js ---
syntax self-test: PASS
node --check OK (no syntax error)
--- node --test (5 files) on the MUTANT ---
exit code : 1
parsed -> tests=111 pass=108 fail=3 skipped=0 todo=0
SyntaxError occurrences in output: 0
--- failing test names (3) ---
  ✖ t5-D2: rework 的 taskId 校验 · rerun:false + 错误 taskId → 409，原提交状态不变，0 行新增
  ✖ t5-D2 顺序约束：rerun:true 的 taskId 校验必须由 rework 自己拦下（不得依赖内层 attempt 守门兜底）
  ✖ t5-D2 变异体对照：rework 的守门与正常路径共用同一个函数——把 taskId 校验去掉，变异体必须变红
--- VERDICT FOR THIS MUTANT ---
turned red: YES  (fail=3)
false red (SyntaxError present): NO
assertion-mismatch failure (not syntax): YES
```

**失败断言原文**：

```
test at test\loop-store.test.js:1351:1
✖ t5-D2: rework 的 taskId 校验 · rerun:false + 错误 taskId → 409，原提交状态不变，0 行新增
  AssertionError [ERR_ASSERTION]: Missing expected exception:
    taskId="WRONG-TASK"（不存在的任务）必须被拒绝
    at TestContext.<anonymous> (file:///C:/.../test/loop-store.test.js:1376:12)
  code: 'ERR_ASSERTION', actual: undefined, operator: 'throws'
```

```
test at test\loop-store.test.js:1473:1
✖ t5-D2 顺序约束：rerun:true 的 taskId 校验必须由 rework 自己拦下（不得依赖内层 attempt 守门兜底）
  AssertionError [ERR_ASSERTION]: 拒绝必须来自 rework 的 taskId 守门（err.field=taskId），
    实际 {"field":"previousAttemptId"}
  + actual - expected
  + 'previousAttemptId'
  - 'taskId'
    at TestContext.<anonymous> (file:///C:/.../test/loop-store.test.js:1510:10)
  code: 'ERR_ASSERTION', operator: 'strictEqual'
```

```
test at test\loop-store.test.js:1572:1
✖ t5-D2 变异体对照：rework 的守门与正常路径共用同一个函数——把 taskId 校验去掉，变异体必须变红
  AssertionError [ERR_ASSERTION]: The validation function is expected to return "true". Received false
  Caught error:
  Error: 只有 submitted/returned 的提交可被返工替换，当前状态：superseded
      at storeFault (.../src/relation-store.js:105:24)
      at validateParents (.../src/relation-store.js:1235:17)
  code: 'ERR_ASSERTION'
```

**这一条尤其关键**：守门被中和后，错误 taskId 的返工**真的把原提交变成了 `superseded`**——即 t4 记录的缺陷真实复现了。这说明用例 `:1572` 捕获的是**行为回归本身**，不是表象。

### 5.6 本项结论（客观事实）

| | M1 | M2 |
|---|---|---|
| `node --check` 语法自检 | **PASS**（无语法错） | **PASS**（无语法错） |
| 变异后 tests/pass/fail | 111 / 109 / **2 fail** | 111 / 108 / **3 fail** |
| exit | 1 | 1 |
| 输出中 `SyntaxError` 出现次数 | **0** | **0** |
| 是否变红 | **是** | **是** |
| 失败原因 | **断言不符**（`ERR_ASSERTION`） | **断言不符**（`ERR_ASSERTION`） |
| 同环境 CONTROL | 111 / 111 / 0，exit=0 | 同左 |

两变异体的红**均为真实断言不符**，**无假红**。变红用例全部落在 Captain 点名的 9 条之内（另外 2 条 `t5-D1`/`t5-D2` 的「同内容不声明 hostVerified → 放行」「正确 taskId → 放行」在守门被中和后**仍然通过**，符合预期——它们守的是**放行侧**）。

---

## 6. 证据 6 · 旧账本零破坏独立复核

### 6.1 基线与口径

- **基线文件**：`projects/workbench-v10/reports/p2-013-final.txt`（阶段二权威归档）
  - 标签 `p2-013-final`，生成时间 `2026-11-24T03:11:35.238Z`
  - 解析出 **48** 条基线条目，格式 `sha256 | bytes | mtime_ticks | mtime_iso | path`
- **归因标记**：阶段三第一个产物 `tools/workbench-v11/artifacts/P3-000-routing-and-host-scope.md` 的 mtime = `2026-11-24T03:31:02.000Z`（本地 11:31:02）——即阶段三起点。
- **扫描范围**：与基线口径完全一致（`projects/<slug>/{project.json,tasks.json,goal.md,events.jsonl}`，12 个项目、48 个文件）。

### 6.2 实测输出（原文）

```
=== BASELINE: D:\技术研发部\agent-team\projects\workbench-v10\reports\p2-013-final.txt
  baseline entries parsed: 48
  baseline label: p2-013-final
  baseline generated: 2026-11-24T03:11:35.238Z
  phase-3 start marker used for attribution: 2026-11-24T03:31:02.000Z

=== CURRENT: 48 ledger files found under projects/

=== COMPARISON ===
  identical (sha256 + bytes): 46
  content-changed            : 2
  missing (in baseline, gone now): 0
  file-added (not in baseline): 0

--- CONTENT-CHANGED (with mtime attribution) ---
  projects/workbench-v10/project.json
     baseline: sha256=39c1df50… bytes=425  mtime=2026-11-23T09:44:29.802Z
     current : sha256=d2ea2348… bytes=476  mtime=2026-11-24T03:12:38.689Z
     ATTRIBUTION: current mtime BEFORE phase-3 start (2026-11-24T03:31:02.000Z)
                 => NOT phase-3 attributable (phase-2 tracker finalisation)
  projects/workbench-v10/events.jsonl
     baseline: sha256=4fd7316f… bytes=13848 mtime=2026-11-24T03:10:09.807Z
     current : sha256=34cccf0b… bytes=13973 mtime=2026-11-24T03:12:38.691Z
     ATTRIBUTION: current mtime BEFORE phase-3 start (2026-11-24T03:31:02.000Z)
                 => NOT phase-3 attributable (phase-2 tracker finalisation)

=== ATTRIBUTION SUMMARY ===
  content-changed attributable to PHASE 3 : 0
  content-changed NOT attributable to P3  : 2  (mtime <= phase-3 start)
  file-added AFTER phase-3 start          : 0
  file-added BEFORE phase-3 start         : 0
  MISSING ledger files                    : 0

=== PROJECT-LEVEL ===
  projects in baseline : 12
  projects now         : 12
  new projects         : []
```

### 6.3 内容级佐证（不只看 mtime，也看内容）

两个变化文件的**内容差异本身**就是阶段二 CLI tracker 的收尾写入：

- `projects/workbench-v10/project.json`：新增 `"status": "completed"` 与 `"completed_at": "2026-11-24T11:12:38+08:00"`（bytes 425 → 476）
- `projects/workbench-v10/events.jsonl`：末尾追加 `task.reviewed`（`2026-11-24T11:10:09+08:00`，指向 `reports/P2-006-review.md`）与 `project.completed`（`2026-11-24T11:12:38+08:00`，`{"report":"reports/final.md"}`）两条事件（bytes 13848 → 13973）

两条事件时间戳 **11:10:09 / 11:12:38（本地）= 03:10:09Z / 03:12:38Z**，**均早于**阶段三起点 03:31:02Z。

### 6.4 ⚠️ 与任务书预期「5 changed + 4 added」的差异（如实报告）

任务书预期读到 **5 个内容变化 + 4 个新增文件**。**本人实测得到 2 个变化 + 0 个新增**，差异如下：

| 任务书预期 | 本人实测 | 差异原因（已查明） |
|---|---|---|
| 5 content-changed | **2** | 基线 `p2-013-final.txt` 解析出 **48** 条，当前 `projects/` 下（**顶层 12 个项目目录**）也是 **48** 个账本文件。逐文件 sha256+bytes 比对后**只有 2 个不同**。任务书所说的另外 3 个变化，本人在**与基线同口径**的范围内**未能复现**。 |
| 4 file-added（阶段三自己的 `projects/workbench-v11/` 账本） | **0** | **`projects/workbench-v11/` 根本没有账本文件**——实测 `project.json / tasks.json / goal.md / events.jsonl` **四个全部不存在（False）**。该目录下只有 `artifacts/`、`reports/`、`.agent-team.lock`。 |

实测 `projects/` 目录清单（12 个顶层项目 + `workbench-v11`）：
```
team-smoke  todo-api  workbench-acceptance  workbench-install-052
workbench-live-readonly  workbench-p0  workbench-upgrade
workbench-v06  workbench-v07  workbench-v08  workbench-v09
workbench-v10  workbench-v11
```
`workbench-v11` 目录 mtime `2026/11/24 12:11:19`，内容为 `artifacts/`（P3-000 … P3-008）+ `reports/` + `.agent-team.lock`。

**归因解释（按 mtime，非猜测）**：阶段三**新增的是 artifacts/reports，不是账本**。因此在「旧账本零破坏」这个口径下：
- **阶段三可归因的旧账本内容变化 = 0** ✅
- **阶段三可归因的旧账本丢失 = 0**（missing = 0）✅
- 2 个变化**全部**早于阶段三起点，归因于阶段二 CLI tracker 自身的 `task.reviewed` / `project.completed` 收尾写入

**未能验证**：任务书「5 changed + 4 added」的确切口径来源（例如是否包含 `mappings.json` / `decisions.json` / `data/` 等**非基线范围**文件，或包含 `workbench-v11` 下另有约定的账本文件）。本人在**与基线同口径**范围内只得到 2 + 0。**若按更宽口径统计，会把 `projects/workbench-v11/artifacts|reports` 的新增算进去**，但那属于**新增**，不是旧账本被破坏。

### 6.5 本项结论（客观事实）

- **旧账本文件丢失：0**（48 个基线文件全部存在）
- **阶段三可归因的旧账本内容变化：0**
- 2 个变化均为**阶段二 tracker 收尾写入**（mtime 与内容双重佐证），**不得**被误标为损坏

---

## 7. 证据 7 · 既有基线未被改弱

### 7.1 `test.skip` / `.only` / `.todo` 扫描

扫描 `test/` 下全部 **46** 个 `.test.js` / `.mjs` 文件，模式包含
`\b(test|it|describe|context|suite)\s*\.\s*(skip|only|todo)\b`、`\bskip\s*:\s*true\b`、`\btodo\s*:\s*(true|'|\")`、`\b(xdescribe|xtest|xit)\s*\(`。

**结果：1 处命中**，位于：

```
test\host.test.js:97
test('installed host smoke requires the plugin to be installed in the profile',
     {skip:'requires DSH_PROFILE_DIR with dsh-agent-team installed in it'},()=>{})
```

上下文（`test/host.test.js` 第 88–97 行）是 `if (…) { … } else { … }` 的 **else 分支**——即「宿主未安装插件时跳过」的环境条件分支。

**三点说明（避免误判）**：
1. `test/host.test.js` **不在**本任务的 5 个被测文件之列，也**不在**任务书点名的 4 个未跟踪文件之列。
2. 该 skip **不是阶段三引入的**：`git log` 显示 `test/host.test.js` 的最后一次提交是 `5639bda fix(plugin): 修复 modelDispatch 路由未声明服务访问（0.5.3…）`，且它当前状态是 ` M`（被另一个并发会话改动，非阶段三 t5 的产物）。
3. 本人**未**修改该文件的任何字节（§7.4 的 sha256 前后对比可证被测 6 文件未变）。

**被测的 5 个文件中，`skip` / `only` / `todo` 标记数 = 0。**

### 7.2 英文单词 `only` / `todo` 的逐条分类（避免把注释误判为标记）

扫描出的**全部** `only` / `todo` 裸词出现位置，逐条分类：

- **注释中的**（`inComment=true`）：如 `acceptance-v2.test.js:59` `// 真实工作区的项目目录一律是 \`team-smoke\` / \`todo-api\` / \`workbench-*\`。`（此处 `todo-api` 是**目录名**，非测试标记）、`acceptance-v2.test.js:1333` `// P3-002 / D-1: register the referenced plan version (test data only).`、`command-outcome-client.test.js:10` `// only the read-only overview / command-outcome / observe routes are allowed.` 等。
- **代码中的**（`inComment=false`）：均为**断言消息文本**里的英文单词，不是标记。例如
  - `command-outcome-client.test.js:171` `assert.equal(init?.method, 'POST', 'the console only POSTs to the management route')`
  - `command-outcome-client.test.js:228` `assert.deepEqual(..., 'only the documented read fields are sent')`
  - `command-outcome-client.test.js:406` `assert.deepEqual(..., 'only observed routes are rendered')`
  - `command-outcome.test.js:318` `assert.equal(..., 'observation time recorded for the live-only claim')`
  - `command-outcome.test.js:136` / `:557`、`command-outcome-client.test.js:429` 等处是**测试用例名**中的普通英文词。

**结论**：**没有任何一处是 `test.skip` / `.only` / `.todo` 形式的测试标记**。此前若有人据「源码里出现了 only/todo 英文词」而判定「测试被跳过」，那是误判。

### 7.3 `__evidence__` 覆盖断言的保留情况（逐字核对）

**定位修正**：任务书称该断言在 `test/acceptance-v2.test.js` 中。实测该文件中 `__evidence__` **只出现 1 次，且在注释里**（`:1819`）。真正的 `__evidence__` 测试用例与断言**已被移到新文件 `test/zzz-acceptance-v2-guard-final.test.js`**。

实测证据（`test/zzz-acceptance-v2-guard-final.test.js`）：

```
:215: test('__evidence__ 汇总全部用例的实测证据', () => {
:254:   assert.equal(itemLines.length, collectedAtSnapshot, '清单条目行数必须等于收集到的证据条数')
:255:   assert.ok(collectedAtSnapshot > 0, '必须收集到证据')
:256:   assert.ok(caseCountAtSnapshot >= 16, '必须覆盖全部 14 条验收用例 + __r5_guard__ + __evidence__')
:257:   assert.ok(byCase['__r5_guard__'], '证据清单必须包含 __r5_guard__ 节点（它排在 __evidence__ 之前）')
:258:   assert.ok(byCase['__evidence__'], '证据清单必须包含 __evidence__ 节点')
:259:   assert.ok(readEvidence().length > collectedAtSnapshot, '清单生成后仍应能继续收集证据（证明登记是活的）')
```

**5 条断言全部保留，含最关键的 `caseCountAtSnapshot >= 16`（覆盖 14 条验收用例 + `__r5_guard__` + `__evidence__`）。** 断言为**逐字保留**（本人直接读原文核对，未作改写）。

### 7.4 未跟踪文件的「git diff 盲区」与逐字节比对

**盲区实测（复现 Captain 的提醒）**：

```
$ git ls-files --error-unmatch -- <file>
plugin/dsh-agent-team/test/relation-store.test.js        -> UNTRACKED (git diff will be empty)
plugin/dsh-agent-team/test/loop-store.test.js           -> UNTRACKED (git diff will be empty)
plugin/dsh-agent-team/test/acceptance-v2.test.js        -> UNTRACKED (git diff will be empty)
plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs   -> UNTRACKED (git diff will be empty)
```

**当前实际状态**（执行到本项时）：

```
$ git status --porcelain -- <4 files>
 A plugin/dsh-agent-team/test/loop-store.test.js
 A plugin/dsh-agent-team/test/relation-store.test.js
?? plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs
?? plugin/dsh-agent-team/test/acceptance-v2.test.js
```

→ **有人（不是本人）已对 `relation-store.test.js` 与 `loop-store.test.js` 执行过 `git add -N`（intent-to-add）**，这两个文件现在 `git diff` 可见；**另外两个仍是 `??`**，盲区依然存在。

**取证（不臆测是谁做的）**：
- `.git/index` 的 mtime = `2026-11-24 17:57:31`（本地）= `2026-11-24T09:57:31Z`
- 本人**从未执行过任何 `git add` / `git rm` / `git stash`**，本次会话全部 git 命令均为只读（`status` / `log` / `ls-files` / `diff` / `ls-files --stage`）
- 团队 inbox 的最后写入时间：`captain.jsonl` 17:47:00、`eng-dev.jsonl` 12:36:42、`qa-reviewer-m3.jsonl` 12:41:33、`qa-tester-m3.jsonl` 12:38:30 —— 17:57 这一动作**不落在任何 agent inbox 的活动时间线上**，即来自 agent 之外的并发会话/人工操作。
- **注意**：`git add -N` 只写 **git index**，**不改工作区文件字节**。被测 6 文件的工作区 sha256 在 attempt 1 与 attempt 2 之间**完全一致**（§1.3），故该动作**不构成"基线被改弱"**。

**逐字节比对（对照 eng-dev 留存副本 `%TEMP%\p3-002-baseline\`）**：

| 文件 | 留存副本 sha256 / bytes / mtime | 当前 sha256 / bytes / mtime | 相同？ |
|---|---|---|---|
| `acceptance-v2.test.js` | `1b7e770b…` / 100856 / `2026-11-24T01:58:21.745Z` | `53086a6b…` / 94781 / `2026-11-24T07:12:52.377Z` | **否** |
| `acceptance-v2-fixtures.mjs` | `5478b5ec…` / 38309 / `2026-11-24T01:55:53.224Z` | `7b8b85d8…` / 45619 / `2026-11-24T06:59:32.246Z` | **否** |
| `relation-store.test.js` | 留存副本中**不存在** | `8af74100…` / 61947 / `2026-11-24T04:29:21.020Z` | **无法比对** |
| `loop-store.test.js` | 留存副本中**不存在** | `2703d5aa…` / 71038 / `2026-11-24T04:34:16.949Z` | **无法比对** |

> 注：留存副本里的 `relation-store.js`（**源码**，非测试）大小 83722 / mtime `2026-11-24T03:49:53Z`，也早于当前源码的 `dffba2a3…`（mtime `04:26:01.130Z`）——即源码本身在阶段三内被改过（这正是 t5 的修复本身）。

**差异的具体内容（已查明，不是"看起来变了"）**：

`acceptance-v2.test.js`：`test(...)` 声明 **18 → 16**（−2），总行数 **1941 → 1829**（−112），`skip/only/todo` 标记 **0 → 0**。
**被移走的两条正是** `__r5_guard__ 真实工作区零写入…` 与 `__evidence__ 汇总全部用例的实测证据` —— 它们被**原样搬到了** `test/zzz-acceptance-v2-guard-final.test.js`（§7.3 已核对断言逐字保留）。**其余 16 条验收用例（T2-01 … T2-14）的用例名逐条完全一致**，无删除、无弱化。

`acceptance-v2-fixtures.mjs`：总行数 **883 → 1052**（+169），非空行多重集 `removed=7 added=163`，`skip/only/todo` 标记 **0 → 0**。变化为**跨进程证据登记器**被抽到夹具里（新增 `appendFileSync`/`existsSync`/`sep` 导入、`CHANNEL_DIR` 通道等）。

**未能验证**：
- `relation-store.test.js` 与 `loop-store.test.js` **没有**可对照的留存副本 → 这两个文件**无法做逐字节的历史比对**。本人改用「与 attempt 1 观察值比对」替代：**两个文件的 sha256 在 attempt 1（12:37）与 attempt 2（18:02）之间完全一致**（`8af74100…` / `2703d5aa…`），即**阶段三 t5 修复落地后至今未被改动**。
- `acceptance-v2.test.js` 的 112 行删除中，除 2 条 `test(...)` 声明的整体搬移外，其余为配套 import/注释调整。**是否还有语义等价的弱化**（例如断言阈值放宽）——本人只核对了用例名与 `skip/only/todo` 计数，**未逐行做语义等价性证明**，故此项**未能完全验证**。

### 7.5 ⚠️ 一个必须报告的实测发现：`__r5_guard__` 单独运行会失败（按设计，非缺陷）

单独运行 `test/zzz-acceptance-v2-guard-final.test.js`：

```
✖ __r5_guard__ 真实工作区零写入：写入审计 + 全树指纹双口径复核
ℹ tests 2   ℹ pass 1   ℹ fail 1
Error: ENOENT: no such file or directory, open
  'C:\Users\ADMINI~1\AppData\Local\Temp\p2005-suite-channel\default\repo-tree-baseline.json'
    at loadBaseline (.../test/zzz-acceptance-v2-guard-final.test.js:83:15)
    at TestContext.<anonymous> (.../test/zzz-acceptance-v2-guard-final.test.js:142:28)
```

**根因（已查明）**：`__r5_guard__` 需要**套件启动前**采集的仓库树基线，存放在固定路径 `%TEMP%\p2005-suite-channel\<SUITE_RUN_ID>\repo-tree-baseline.json`。该文件由**官方运行器** `test/run-suite.mjs` 在 `node:test` 启动**之前**采集并通过环境变量 `R5_BASELINE_PATH` 传入。运行器头部注释明确写出了这个设计原因（node:test 不按文件名全局排序，基线必须由运行器在套件外采集）。

**用官方运行器验证（这才是正确口径）**：

```powershell
cd D:\技术研发部\agent-team\plugin\dsh-agent-team
node test/run-suite.mjs
```

```
[R-5 baseline] 2026-11-24T10:11:47.326Z  fingerprint taken by the RUNNER, 3575 files
[R-5 baseline] 2026-11-24T10:11:47.317Z  3575 files (captured by the runner)
ℹ tests 91
ℹ pass 91
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
EXIT=0
```

**结论（客观事实）**：官方运行器下**全套 91/91/0、exit=0**，`__r5_guard__` 通过。单独运行该文件失败是**设计使然**（缺前置基线），**不是**阶段三引入的缺陷。

> 说明：本任务书指定的 5 文件命令（证据 1）**不含** `zzz-acceptance-v2-guard-final.test.js`，故 111 与 91 是**两套不同口径**（前者是 5 文件子集，后者是 `run-suite.mjs` 的官方集合），二者不矛盾。本人**未**去核实 `run-suite.mjs` 的 `SUITE_FILES` 是否恰好等于 `test/*.test.js` 全集——**该项未能验证**。

### 7.6 本项结论（客观事实）

- 被测 5 文件中 `test.skip` / `.only` / `.todo` 标记 **= 0**；全 `test/` 目录仅 1 处 `skip`，位于 `test/host.test.js:97`（非本任务范围，且为阶段二遗留的环境条件分支）。
- `__evidence__` 覆盖断言**逐字保留**（5 条，含 `>= 16` 覆盖度门槛），随 `__r5_guard__` 一并从 `acceptance-v2.test.js` 搬到 `zzz-acceptance-v2-guard-final.test.js`。
- 16 条 T2-xx 验收用例**用例名逐条一致**，无删除。
- 4 个未跟踪文件：`git diff` 对其中 **2 个仍为盲区**（`acceptance-v2.test.js`、`acceptance-v2-fixtures.mjs` 仍是 `??`）；已用 sha256+bytes+mtime 替代比对，其中 2 个与留存副本**不同**（差异内容已查明为**搬移 + 夹具抽取**，非弱化），另 2 个**无留存副本、无法逐字节比对**（改用 attempt1↔attempt2 sha256 一致性替代）。

---

## 8. 需要 Captain / 复核者注意的观察（陈述事实，不下判据）

1. **T5 在队内账本记为 `failed`**，输出为
   `429 {"error":{"type":"<nil>","message":"已达到 Token Plan 用量上限… (2056) …"}} (code RATE_LIMIT)`。
   但 t5 的修复**在源码中实测存在**（§3、§4、§5 的变异体反转直接证明守门生效且被测试捕获）。
   → **实现产物与队内状态不一致**，属事实陈述。

2. **团队循环处于 `[escalated]`**，队内状态提示
   `Automatic review/repair loop hit its ceiling… Escalate to the user instead of inventing another needs_revision cycle. Genuinely unresolved gates: t4 (review), t5 (implementation)`。
   → 需 Captain 向用户升级。

3. **测试条数口径三处不一致**：任务书写 104；attempt 1 实测 113；attempt 2 实测 111。已用 sha256+mtime 定位 113→111 的成因（§1.4）。**104 的来源未能验证**。

4. **`git add -N` 出现在 `.git/index`（17:57:31）**，非本人所为；仅影响 git index，**不影响工作区字节**（被测文件 sha256 跨 attempt 一致）。

5. **`test/acceptance-v2.test.js` 对仓库根有相对路径依赖**（`REPO_ROOT` 由 `../../..` 推导）——脱离仓库根直接复制运行会因 `baseline-hashes.txt` 缺失而失败。实测已复现并定位。

6. **本任务范围内未发现任何** `projects/**` 旧账本文件被阶段三改动或删除。

7. **T2-07 / T2-12 标注**〔未在真实宿主验收〕——本人**未在真实宿主验收**，故**未能验证**这两条的真实宿主行为；本人所有结论均基于 TEMP 内的模拟/替身路径。

---

## 9. 本报告明确「未能验证」的条目

| 项 | 原因 |
|---|---|
| 「既有 104 条基线」的数字来源与口径 | 实测两个时点分别为 113 / 111，**均不等于 104**；未定位到产生 104 的权威基线文件或提交 |
| 任务书预期「5 changed + 4 added」的复现 | 与基线同口径实测为 **2 changed + 0 added**；`projects/workbench-v11/` **无账本文件**（只有 artifacts/reports/lock）；口径差异未能确定 |
| `relation-store.test.js` / `loop-store.test.js` 的逐字节历史比对 | eng-dev 的 `%TEMP%\p3-002-baseline\` 中**没有**这两个文件的副本 → 已改用 attempt1↔attempt2 sha256 一致性替代 |
| `acceptance-v2.test.js` 删除 112 行的**逐行语义等价性证明** | 仅核对了用例名、`skip/only/todo` 计数、`__evidence__` 断言逐字保留；未做全量语义等价性证明 |
| T2-07 / T2-12 的**真实宿主**验收 | 本人未在真实宿主执行；所有验证均在 TEMP 内以替身/模拟完成 |
| `run-suite.mjs` 的 `SUITE_FILES` 是否等于 `test/*.test.js` 全集 | 未逐项核对；因此 111（5 文件子集）与 91（官方运行器）两套计数的关系未完全确认 |
| 阶段三是否有**未被我发现的**其他并发改动 | 本人仅对 6 个被测文件 + `projects/` 账本做了 sha256 取证；仓库其余文件未全量比对 |

---

## 10. 原始命令与输出归档

全部原始输出保存在 `%TEMP%\p3-007-tester-m3\logs\`：

| 文件 | 内容 |
|---|---|
| `a2-run-r1.txt` … `a2-run-r6.txt` | 证据 1 · 6 轮完整 stdout/stderr |
| `run-r1.txt` … | attempt 1 的 3 轮（113 条，已过时，仅存档） |
| `mutate-run.txt` / `mutate-run2.txt` / `mutate-run3.txt` | 证据 5 · 三次变异运行（含首次环境陷阱与修正后） |
| `mutwork2\M1-hostVerified-channel.output.txt` | M1 完整原始输出 |
| `mutwork2\M2-rework-taskId.output.txt` | M2 完整原始输出 |
| `mutwork2\CONTROL.output.txt` | CONTROL 无变异对照原始输出 |
| `env-baseline.txt` | 证据 5 · 同布局 baseline（111/111/0） |
| `run-suite-full.txt` | §7.5 官方运行器全量（91/91/0） |
| `guard-final-alone.txt` | §7.5 单文件失败取证 |
| `ledger-check.txt` | 证据 6 · 账本比对原始输出 |
| `baseline-check.txt` | 证据 7 · skip/only/todo + `__evidence__` + sha256 扫描 |
| `compare-baseline.txt` | 证据 7 · 与 eng-dev 留存副本逐字节比对 |

变异体原始目录（均在 TEMP 内，仓库未受影响）：
- `%TEMP%\p3-007-tester-m3\mutwork2\M1-hostVerified-channel\plugin\dsh-agent-team\src\relation-store.js`
- `%TEMP%\p3-007-tester-m3\mutwork2\M2-rework-taskId\plugin\dsh-agent-team\src\loop-store.js`

---

## 11. 交付声明

本人是独立测试执行者，本报告**只提供实测证据**，**不下最终判据结论**（pass/fail 归 qa-reviewer-m3）。

按 Captain 的取证纪律，本报告对每条结论均附**命令原文**与**原始输出**；凡实测未取得的数据，一律标注为「未能验证」并写明原因码，**未以「应该 / 大概 / 看起来」代替实测**。

所有失败轮次均予保留记录（attempt 1 的 113 条、证据 5 的首次环境陷阱 96/95/1、§7.5 单文件失败），**未**为凑数字而重跑至绿。

> **未下判据声明** · 本报告中的「通过 / 被拒 / 未变红」等措辞，仅指该项客观检查的实测结果，不构成整体验收结论。
