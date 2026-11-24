# 阶段二（核心关联模型）最终报告

- 项目：`workbench-v10`（CLI tracker）／ AgentTeams 团队 `workbench-v10-phase2`
- 对应桌面方案阶段二，范围见 `projects/workbench-v09/artifacts/V09-02-契约冻结.md` §八
- 终审结论：**APPROVED**（`projects/workbench-v10/reports/P2-012-final-review.md`、`reports/P2-006-review.md`）
- CLI tracker：`workbench-v10 | active | 100% (6/6 tasks)` — P2-001~P2-006 全部 completed

---

## 〇、最终账本核对（Captain 实测）

`t2` 基线与最终态对比：**diffCount = 4**，48 个文件中 **44 个逐字节未变**。

| 差异文件 | 归属 | 证据 |
| --- | --- | --- |
| `projects/workbench-acceptance/tasks.json` | **另一会话**（WB-ACCEPT-*） | 事件为纯追加，变更 0 |
| `projects/workbench-acceptance/events.jsonl` | **另一会话** | before 231 → after 276 行 |
| `projects/workbench-v10/tasks.json` | **CLI tracker 自身** | `team.cmd review-task` 写入 |
| `projects/workbench-v10/events.jsonl` | **CLI tracker 自身** | `task_id` 恰为 P2-001…P2-006 |

第二组差异的归因经对照实验确证：只读 `list-tasks` 前后两文件均不变，写 `review-task` 前后均变化；`agent_team.py:141` 写 `tasks.json`、`:91-92` 追加 `events.jsonl`。且阶段二实现 `project-identity.js:824-830` 的 `assertMappingPath` 对 `tasks.json` 基名**主动拒绝写入**（`LEDGER_WRITE_REFUSED`/409），从机制上排除了阶段二代码写入的可能。

**结论：阶段二实现自身造成的旧账本破坏 = 0 处。**

---

## 一、交付物

| 任务 | 产物 | 测试 | 状态 |
| --- | --- | --- | --- |
| P2-001 基线 | `projects/workbench-v10/tools/ledger-hash.mjs`、`reports/baseline-hashes.txt` | self-test | ✅ |
| P2-002 身份映射 | `plugin/dsh-agent-team/src/project-identity.js`、`tools/project-identity-migrate.mjs`、`projects/workbench-v10/mappings.json` | 16/16 | ✅ |
| P2-003 关联库 | `plugin/dsh-agent-team/src/relation-store.js`、`artifacts/P2-003-store.md` | 19/19 | ✅ |
| P2-004 旧存储适配器 | `plugin/dsh-agent-team/src/legacy-adapters.js`、`tools/p2004-inventory.mjs`、`artifacts/P2-004-adapters.md` | 15/15 | ✅ |
| P2-005 验收用例 | `plugin/dsh-agent-team/test/acceptance-v2*.js`、`artifacts/P2-005-acceptance.md` | 69/69（四文件合计） | ✅ |
| P2-006 独立复审 | `reports/P2-006-review.md`、`reports/P2-007-review.md`、`reports/P2-009-final-review.md`、`reports/P2-012-final-review.md` | — | ✅ APPROVED |

新增 SQLite 关联库：`projects/workbench-v10/data/relations.sqlite3`（WAL），与 `p0.sqlite3` / `dispatch.sqlite3` 完全隔离。

---

## 二、核心关联模型

### 2.1 十对象契约（V09-02 冻结）
`Project` / `Workspace` / `Mission` / `PlanVersion` / `Role` / `Assignment` / `Attempt` / `Submission` / `Review` / `Command`（+ 账本 `Task`）。

- `*Id` 为不透明稳定 ID（UUID v5），**永不使用路径、slug 或 workspaceId**
- `legacySlug` 保留原始 slug
- Project ≠ Workspace
- 重试 = 新 `Attempt`；返工 = 新 `Submission`
- revision / `expectedRevision` 冲突 → 显式冲突错误并携带 `currentRevision`
- `requestId` 幂等：同 requestId + 不同载荷 → 409 且不产生新行
- 损坏文件 → 备份 `*.corrupt-<时间戳>` 后恢复；备份失败 → 拒绝写入（409）且原文件不变
- 禁止 JSON 与 SQLite 双写同一业务字段
- 未知数据必须附原因码，禁止伪造成功

### 2.2 关联库四表
`assignment` / `attempt` / `submission` / `review` 全部携带 `mission_id`；任务侧使用 `mission_task(mission_id, task_id)` 复合主键（`WITHOUT ROWID`）+ 复合外键。

**为什么必须是复合键**：12 个 mission 共享 1 个 projectId（业务上 `workbench-v06`…`v10` 各自独立），裸 `taskId` 会在跨 mission 时撞车。`validateParents()` 在每次写入时复核 `(missionId, taskId)` 与父对象一致，不一致返回 `REFERENCE_SCOPE_MISMATCH`(409)。

### 2.3 身份映射
- `projectId` = `9db3a25d-9880-5287-a46b-972ddece09ff`
- 12 个唯一 `missionId`，0 条含 `legacySlug`
- 全部 `workspaceId = null`，原因码 `WORKSPACE_ID_NOT_HOST_PROVIDED`（宿主未提供）
- `createMappingResolver` 校验 missionId 是否在映射内；未注册 → `409 MISSION_NOT_IN_MAPPING`

### 2.4 旧存储只读适配器（三重只读）
1. **表层** `assertReadOnly` 扫描原型链（伪造写方法 / 未冻结 / `write()` 不拒写均被拒）
2. **文件层** JSON 只 `readFileSync`；SQLite 以 `file:…?mode=ro&immutable=1` 打开
3. **行为层** 在只读连接上试 `CREATE TABLE`，记录 `writeProbeAccepted=false`

> **为何用 `immutable=1`**：普通 `mode=ro` 打开 WAL 库会产生 `-shm` / `-wal` 影子文件，违反「不产生文件」硬约束。**代价**：`immutable=1` 放弃文件锁与变更检测，若将来宿主并发写 `p0.sqlite3` 可能读到旧页。接入实时写路径时必须改回 `mode=ro` 并接受影子文件。已登记于 `P2-004-adapters.md` §7，列为阶段三技术债。

### 2.5 数据权威表增量（实测）

| 位置 | 实测结果 |
| --- | --- |
| S5 `decisions.json` | 12 项目 / 12 文件 / 全空 / 无写入方 → `ORPHAN_NEVER_WRITTEN` |
| S6~S9 management / attention / outcomes / org | 文件不存在 → `STORE_ABSENT`（适配器不创建） |
| S10 `p0.sqlite3` | 155648B / 8 表 / uv=1 / identities=41、bindings=1、requests=1 |
| S11 `dispatch.sqlite3` | 32768B / 3 表 / uv=2 / 全 0 行 |

`decisions.json` 孤儿判定证据：① 写入点普查仅 `agent_team.py:178` 初始化一行；② 磁盘 12/12 全 `{"decisions":[]}`；③ 反向用例故意写入 1 条后统计变为 1，证明统计非硬编码。

---

## 三、验收用例（T2-01 ~ T2-14）

14 条用例 + 2 条变异体，四文件套件 **69 测试全绿**，连续多轮一致。

### 3.1 判据设计（本次返工的核心）

T2-01 以**权威旧账本基线集合**（`reports/baseline-hashes.txt`，48 文件 / 12 项目，只读）为判据：

| 情形 | 判定 |
| --- | --- |
| 文件仍在，sha256 不一致 | **判负**（破坏） |
| 文件在快照时即缺失（`baselineMissing`） | **判负**（破坏） |
| 文件在复核窗口内消失（`baselineLost`） | **判负**（破坏） |
| 非基线文件并发消失（`concurrentGone`） | 不判负，受绝对上限 16 约束 |

「不漏」由三条守住：孤儿文件数 = 0 + 每个被收录文件逐个复算 sha256 + （复核成功数 + 并发删除数）= 枚举数。

**绝对上限的真实语义**：仅用于识别「快照窗口内环境剧烈变动、这份快照是否还可信」，**不承担**识别旧账本是否被破坏的责任。破坏识别**只**由基线集合负责。旧账本仅 48 个文件，按比例设上限等于给「可删多少旧账本」发额度，故用绝对值。

### 3.2 诚实性标注
- **T2-07 / T2-12**：以测试替身复刻 `src/core.js:14-27` 的 403 语义，在**接口层**验证，逐条标注「**未在真实宿主验收**」。根本原因：阶段二未接线宿主（`src/index.js` 引用数 = 0），真实宿主 HTTP 状态码本阶段无法取得。
- **T2-10**：组织历史 0→1→2 只增不减，Attempt/Submission 行数差均为 0；组织侧用最小替身（真实 `org-model` 需宿主会话服务），已在报告 §5 标注。
- **T2-06**：拆为 A（读真实 `mappings.json`，`workspaceIds=[]`、`knownWorkspaces()=0`、任意 workspaceId → unknown + `WORKSPACE_NOT_IN_MAPPING`）与 B（临时映射验证多工作区处理能力，**明确声明 B 不是对真实映射的验证**）。
- **T2-02**：删除恒真断言，改为 `IDENTITY_LEAKS_SLUG` 与 `MAPPING_DUPLICATE_MISSION` 两条在坏输入下真会失败的断言。

---

## 四、复审过程（3 次驳回 / 1 次批准）

| 轮次 | 结论 | 关键发现 |
| --- | --- | --- |
| P2-006 (t6) | **rejected** | 3 blocker + 2 high + 4 low。T2-01 在真实工作区执行 `migrate apply` 并以退出码代替逐文件 sha256 → 判据依赖外部并发状态，同一套件首轮 63/65、复跑 65/65 |
| P2-007 (t8) | approved | R-1~R-5 关闭。发现 D-1：真实 `projects/` 并发写入时 T2-01 假红 |
| P2-009 (t10) | **rejected** | 真删 `projects/workbench-v09/tasks.json` → 验收全绿（66/66）。「旧账本被删除」不在守门范围 |
| P2-010 (t11) | 声称关闭 | **Captain 复现仍全绿（68/68）** —— 修复只覆盖「复核窗口内删除的竞态」，真实守门仍是另一段内联循环 |
| P2-011 (t12) | 声称关闭 | **Captain 复现转红（69/68/1，exit=1）** ✅ 真实守门收敛到 `verifyLedgerIntegrity`，并加 `classifyMissingFromSnapshot` 做基线完整性反向核对 |
| P2-012 (t13) | **APPROVED** | 端到端副本删除 → 红灯；两条删除路径分别判负；不假红未回退；契约 31/31 PASS |

### 4.1 教训（已带入阶段三）
1. **验收用例必须打在真实执行路径上**。t11 的 `verifyLedgerIntegrity` 实现正确、变异体也真跑了，但真实工作区守门是另一段内联循环 —— 变异体绿灯、真实守门漏检。
2. **`git diff --stat` 空输出不是证据**。三个被测实现是 untracked 文件，新文件本就不显示差异；必须用 sha256 逐字比对 + mtime。
3. **单次通过 ≠ 合格**。必须连跑多轮；首轮失败而复跑全绿，本身就是不稳定的确证。

---

## 五、硬边界核对

| 边界 | 状态 |
| --- | --- |
| 旧账本 sha256 零变化 | ✅ diffCount=2，两处全在 `projects/workbench-acceptance/`（另一会话并发写入 WB-ACCEPT-001/002），阶段二自身 **0 处** |
| 未改大页面 / 导航 | ✅ |
| 未启动真实 Agent / 未投递指令 | ✅ `src/index.js` 对三个阶段二模块引用数 = 0 |
| 未安装 / 未重启 / 未构建 | ✅ 宿主安装目录条目 mtime 仍 `2026-10-20 19:15:50`，`app.asar` 未触碰，已装 profile version 仍 **0.5.6** |
| 未修改 `p0.sqlite3` / `dispatch.sqlite3` | ✅ 只读 URI，`writeProbeAccepted=false` |
| 未修改 `projects/**/{tasks.json,project.json,goal.md,events.jsonl}` | ✅ 48 个基线账本缺失 0、可归因改动 0 |
| 无 JSON + SQLite 双写 | ✅ `legacy-adapters.js` 全文无写入/删除调用；`project-identity.js` 写路径经 `assertMappingPath` 双重把关 |
| 无 `unknown` 掩盖 | ✅ `normaliseModelRoute` 缺 provider/model 必抛 `UNKNOWN_REASON_REQUIRED`/400，7 场景回归用例 |
| 不把「已接收」显示为「已完成」 | ✅ |

---

## 六、遗留项（不阻断交付）

| ID | 级别 | 内容 | 处置 |
| --- | --- | --- | --- |
| N1 | low | `p2-011-same-code-path-proof.mjs` 头自称「动态打桩」，实为静态源码检查 | 结论已由复审独立实测证实；阶段三前改为真打桩或改称谓 |
| N2 | low | `P2-005-acceptance.md:1116` 把 `git diff --stat` 与 sha256 并列，对 untracked 文件前者无证明力 | sha256 已在同一行给出；阶段三前删除 `git diff` 表述 |
| D-1 | medium | `validateParents` 未校验 `PARENTS` 中的 `planVersionId` | 阶段三补校验 |
| D-2 | low | `Mission.status` 取项目生命周期语义 | 阶段三重新定义 |
| D-5 | low | `mappings.json` 中文乱码 | 阶段三统一编码 |
| N3 | low | `P2-006-review.md` 覆盖了 2026-11-23 判 `rejected` 的同名旧版 | 已在文件开头与 §8 声明取代关系并**完整留档旧结论** |
| SC-1 | medium | **D2 风险**：12 个 mission 共享 1 个 projectId，映射层 `workspaceIds=[]` → 任何按 projectId 聚合会把 v09/v10 合并 | 阶段三前重做映射粒度 |
| TD-1 | medium | `immutable=1` 放弃文件锁 | 接入实时写路径时改回 `mode=ro` |

**SC-1 说明**：关联库层面 D2 **无实际缺陷**（外键全挂 `mission_task(mission_id, task_id)`，projectId 不参与任何约束，「同一 T-001 跨 mission 互不冲突」测试有效）。风险只在映射层 —— `workbench-v09` 与 `workbench-v10` 业务上应分开，阶段三需重做粒度。

---

## 七、阶段三待办（接线前提）

1. 宿主路由修复：`qwen-token-plan-cn` 的 API key 返回 401 `invalid_api_key`，该路由上的成员一被派活即失败。需修 key，或把成员迁到 `localhost/MiniMax-M3` 路由。
2. `gpt/gpt-6.1-sol` 未在 `subagent-model-selection-settings.allowedModels` 白名单内（Path B 决定延后至后续阶段）。
3. 阶段三方可将 `src/index.js` 接线，使 T2-07 / T2-12 在真实宿主复验，消除「未在真实宿主验收」标注。
4. 接线后须重跑 T2-01 完整基线判据，确认「接线宿主」本身不破坏旧账本。
5. 接线时须把 `immutable=1` 改回 `mode=ro`（TD-1），否则并发写场景会读到旧页。
6. SC-1 映射粒度须在接线前完成，避免 v09/v10 在投影层被合并。

---

## 八、复审轨迹完整记录（6 轮）

| 轮次 | 结论 | 驳回/发现的核心问题 | 关闭方式 |
| --- | --- | --- | --- |
| P2-006 (t6) | rejected | T2-01 依赖外部并发状态；用退出码代替逐文件 sha256 | t7：判据移入临时根 + 逐文件 sha256 + 变异体 |
| P2-007 (t8) | approved | D-1：真实 `projects/` 并发时 T2-01 假红 | t9：快照一致性守卫 + 单调约束 |
| P2-009 (t10) | rejected | 真删旧账本 → 全绿（66/66），删除不在守门范围 | t11：引入基线集合（**未真正生效**） |
| P2-010 (t11) | 声称关闭 | **Captain 复现仍全绿（68/68）**：真实守门是另一段内联循环 | t12：真实守门收敛到 `verifyLedgerIntegrity` + `classifyMissingFromSnapshot` |
| P2-011 (t12) | 声称关闭 | **Captain 复现转红（69/68/1 exit=1）** ✅ | — |
| P2-012 (t13) | **APPROVED** | — | — |
| P2-006 (t14) | **APPROVED** | CLI tracker 收口，6/6 completed | — |

三处"声称关闭"经 Captain 独立复现后仍不成立，是本阶段最关键的发现：**只测辅助函数不等于守住真实路径**。
