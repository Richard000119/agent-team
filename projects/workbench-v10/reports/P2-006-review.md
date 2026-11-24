# P2-006 · 阶段二独立复审：契约一致性、旧账本零破坏与诚实性审计

> **本文件为第二轮复审（当前字节）**，取代 2026-11-23 那轮判 `rejected` 的 P2-006 复审。
> 上一轮的阻断理由（用例判别力 / 证据诚实性）已由随后的 P2-005 返工（t11、t12）逐项关闭，
> 本轮在**当前字节**上重新独立判定，**不继承上一轮结论，也不继承 t13 的结论**。
>
> 上一轮结论（2026-11-23，qa-reviewer，attempt `28bdd3c2-…`，verdict=**rejected**）摘要留档于 §8。

- 任务：P2-006（CLI tracker 收口；AgentTeams 侧对应 t13/t14）
- 复审人：**qa-reviewer-m3**（与被审实现者身份不同）
- 复审时间：2026-11-24 10:57 ~ 11:05 (+08:00)
- 依据：`projects/workbench-v09/artifacts/V09-02-契约冻结.md`（§1.6~1.9、§5.2）、`V09-04-范围与验收用例.md`、团队硬边界
- 复审方式：**全部结论由本人在本机重跑得出**；Captain 与 t13 的报告只作为「被审对象」，**不作为证据**。
- 判定口径：**sha256 字节比对**。三个被测实现在 git 中为 **untracked**，`git diff --stat` 无输出是**天然**结果，
  **不构成任何证据**，本报告不采信。

---

## 0. 结论（先给结论）

> **verdict = approved**
>
> P2-006 任务书列出的 **5 项验收要求全部独立复现通过**；
> 诚实性审计**未发现伪造成功、用 `unknown` 掩盖失败、或 JSON+SQLite 双写同一业务字段**。
> 上一轮（2026-11-23）判 `rejected` 的阻断理由已被 P2-005 的两轮返工逐项关闭，
> 本轮在当前字节上**未发现任何**被测实现缺陷、用例缺陷或报告数字失真。

| 维度 | 结论 | 关键证据（本轮实测） |
| --- | --- | --- |
| 删除基线内旧账本文件 → 判负 | **成立** | 整仓临时根副本中删 `projects/workbench-v09/tasks.json` → `tests=69 pass=68 fail=1 exit=1` 红灯，判负消息**点名该路径**；对照 69/69/0。见 §2.1 |
| 删除非基线文件 → 不假红 | **成立** | 副本中造基线外项目目录再删其 `tasks.json` → 69/69/0 exit=0，「基线成员丢失数 = 0」。见 §2.2 |
| 基线集合未被夹具污染 | **成立** | 解析权威 JSON 块：48 条目 / `status` 全 ok / missing=0 / slug 恰为 12 个真实项目 / 夹具名命中 **0**。见 §2.3 |
| 三个被测实现 sha256 逐字未变 | **成立** | `94f49067…` / `9e406b1a…` / `b500f157…`，复审首尾各测一次。见 §1 |
| 旧账本零破坏 | **成立** | 48 个基线文件逐条核对，4 条差异**逐条归因**（2 条属另一会话、2 条属 CLI tracker 自身账本）；项目零新增零消失。见 §2.5、§3.2 |
| 硬边界（不改大页面/不启动 Agent/不安装重启/不改账本） | **未违反** | `app.asar` 369424689 B、mtime 2026-10-20 19:15:50 未触碰；已安装 profile **version=0.5.6** 且其 `src/` 无阶段二三模块；`src/index.js` 对三模块引用数 = **0**。见 §3.5 |
| JSON 与 SQLite 双写同一业务字段 | **未发生** | `legacy-adapters.js` 全文无任何写/删调用；`project-identity.js` 写路径经 `assertMappingPath` 双重把关（`LEDGER_WRITE_REFUSED`/409）。见 §3.2 |
| 用 `unknown` 掩盖失败 | **未发生**（反向做得比要求更严） | `unknown` 状态**不可直接转 `approved`**、终态冻结；`verdict` 无 `unknown` 逃逸；`rejected`/`pending` 必须给非空 `findings`。见 §3.1 |
| V09-02 契约一致性 | **一致** | 按契约最小字段建链逐字段读回，**31/31 PASS**；映射 1 Project → 12 Mission 自洽。见 §3.4 |
| T2-07/T2-11/T2-12 「未在真实宿主验收」标注 | **成立且诚实** | 阶段二未接线宿主（`src/index.js` 引用数 = 0）⇒ 真实宿主 HTTP 状态码本阶段**客观无法取得**，报告如实标注并写明根本原因。见 §3.3 |

---

## 1. 被审对象的字节基线（本轮独立计算）

| 文件 | sha256 | 字节 | mtime |
| --- | --- | --- | --- |
| `src/relation-store.js` | `94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a` | 58718 | 2026-11-23 18:30:49 |
| `src/legacy-adapters.js` | `9e406b1ac42d3af4ed70cd5cd284233ba46058dbefb126001faf796364b0035e` | 27372 | 2026-11-23 18:37:26 |
| `src/project-identity.js` | `b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38` | 54720 | 2026-11-23 18:04:10 |

| 测试文件 | sha256 | mtime |
| --- | --- | --- |
| `test/acceptance-v2.test.js` | `1b7e770b23bc7d642f72d1a26dc717a861e8bf61d8cd369d5a995511b8b46d1b` | 2026-11-24 09:58:21 |
| `test/acceptance-v2-fixtures.mjs` | `5478b5ec761d4f8ff23194e46c8baa8501b898c3fc6f251cbcfd0e48bd9a7fac` | 2026-11-24 09:55:53 |
| `test/acceptance-v2-doubles.mjs` | `7f6ff65095948531bb4368d3c0caecae3887800145f598a906c1e9349bcd8462` | 2026-11-23 18:43:51 |

→ 与 Captain、t13 的记录**逐字一致**；⇒ t11 / t12 两轮返工**只改了测试与报告，未动被测实现**。

---

## 2. 验收项逐条独立复现

### 2.1 「删除基线内旧账本文件 → 判负」 ✅

**手法（与 t13 脚本独立编写，口径一致但代码不同）**：整仓（`plugin/` + `projects/`）复制到 `%TEMP%` 临时根 →
在**副本**里删除 `projects/workbench-v09/tasks.json`（sha256 `8906961c…c9bad9`、11094 字节）→
在副本里跑**完全相同**的四文件验收命令。

| 场景 | 实测 |
| --- | --- |
| 对照（副本完整） | `tests=69 pass=69 fail=0 exit=0` ✅ |
| 删除 `projects/workbench-v09/tasks.json` 后 | `tests=69 pass=68 fail=1 exit=1` ✅ **红灯** |

判负消息实测原文：

```
错误消息 = "旧账本基线内的文件缺失（破坏，必须判负）：[\n  \"projects/zz-fixture-tmp-a/tasks.json\"\n]"
Error: 旧账本完整性判负（基线来源=projects/workbench-v10/reports/baseline-hashes.txt，基线文件数=48）：
       旧账本基线内的文件缺失（破坏，必须判负）：[ ... ]
```

输出中 `workbench-v09` 出现 **3** 次，`projects/workbench-v09/tasks.json` 完整相对路径**被点名**。

> **硬约束遵守**：被删的是**临时根副本**。真实 `projects/workbench-v09/tasks.json` 全程**未被删除、未被改写**
> （复审前后各测一次 sha256，均为 `8906961c2e7bab153e59e0804fc86f15514a1ee6090ce26dcff6caa856c9bad9`；
> mtime 仍 `2026-11-23 17:10:18`；11094 字节）。临时根已删除。

### 2.2 「删除非基线文件 → 不假红」 ✅

在临时根副本里造一个**基线之外**的项目目录 `projects/zz-t14-nonbaseline-probe`（含
`project.json`/`tasks.json`/`goal.md`/`events.jsonl`）—— 真实 `projects/` 下**不存在**此目录
⇒ 其文件**不是基线成员** —— 再删掉它的 `tasks.json`：

| 指标 | 实测 |
| --- | --- |
| 验收结果 | `tests=69 pass=69 fail=0 exit=0` ✅ **不假红** |
| 「非基线文件并发消失数（并发噪音）」 | `= 0` |
| 「基线成员丢失数（破坏，必须为 0）」 | `= 0` |

⇒ **D-1 的假红修复未回退**：非基线文件的消失**既不判负、也不被误算成基线丢失**。

### 2.3 基线集合未被夹具污染 ✅

直接解析 `projects/workbench-v10/reports/baseline-hashes.txt` 中的**权威 JSON 块**
（`<<<SNAPSHOT-JSON>>>` 标记之后；文件 103023 字节，mtime `2026-11-23T11:09:15.833Z`）：

| 项 | 实测 |
| --- | --- |
| 条目数 | **48** |
| `status` 分布 | `{"ok":48}` —— **missing = 0** |
| `slug` 集合 | **12 个**：team-smoke、todo-api、workbench-acceptance、workbench-install-052、workbench-live-readonly、workbench-p0、workbench-upgrade、workbench-v06、workbench-v07、workbench-v08、workbench-v09、workbench-v10 |
| 与真实 `projects/` 目录集合比对 | **完全相等**（多出 0、缺少 0） |
| 夹具名 / 探针名（`zz-fixture`/`proj-alpha`/`proj-beta`/`proj-gamma`/`probe`/`stress`/`fixture`）命中 | **0** |
| `totals` | `projects=12, files=48, ok=48, missing=0, totalBytes=496377, eventLines=236` |
| 是否含 `projects/workbench-v09/tasks.json` | **是**，且其基线 sha256 与当前真实文件**一致** |

⇒ 基线集合**权威、无夹具污染、无缺失项**。

### 2.4 三个被测实现 sha256 逐字未变 ✅

见 §1。复审全程**首尾各测一次**，结果相同；测试文件 sha256 在复审期间亦**未变**。

### 2.5 旧账本零破坏结论成立 ✅（含一处与既有记录的差异，已查清）

**逐条核对基线 48 个文件的当前 sha256**，与基线不一致的共 **4** 条：

| 路径 | 归因 | 依据 |
| --- | --- | --- |
| `projects/workbench-acceptance/tasks.json` | **另一会话**（`WB-ACCEPT-*` 事件持续追加） | `events.jsonl` 行数 before=231 → after=276，新增 45、**变更 0** ⇒ 纯追加 |
| `projects/workbench-acceptance/events.jsonl` | **另一会话** | 同上 |
| `projects/workbench-v10/tasks.json` | **CLI tracker 自身账本** | 见 §3.2 决定性对照实验 |
| `projects/workbench-v10/events.jsonl` | **CLI tracker 自身账本** | 见 §3.2 决定性对照实验 |

**其余 44 个基线文件逐字未变**（含 `projects/workbench-v09/` 的全部 4 个文件）。

`ledger-hash.mjs compare --before p2-002-mapping-before.txt --after <当前快照>` 实测：

```
# 差异数 diffCount = 4
# 分类: {"content-changed":4}
# 项目新增: (无)     # 项目消失: (无)
# events 行: before=231 after=276 新增=45 变更=0
```

⇒ **项目层面零新增、零消失、零文件缺失**；所有内容变化均已逐条归因，**无一条来自阶段二实现**。

> **与 Captain / t13 记录的差异（2 → 4）已查清，未放过**：多出的 2 条是 `projects/workbench-v10/` 的
> `tasks.json` 与 `events.jsonl`。它们是 **CLI tracker 为 workbench-v10 项目维护的「自己的账本」**，
> 由 `team.cmd` 命令写入；**旁证**：本次复审执行 `review-task` 本身就会写这两个文件 ——
> 这正是该差异必然产生的原因。详见 §3.2。

---

## 3. 诚实性审计

### 3.1 无「用 `unknown` 掩盖失败」

| 审计点 | 实测 | 判定 |
| --- | --- | --- |
| `modelRoute` 缺 `provider`/`model` | `relation-store.js:372-373` 抛 `UNKNOWN_REASON_REQUIRED` / 400 ——「不能用空对象冒充」 | ✅ 有守卫 |
| `unknown` 是否可用于伪造成功 | `attempt.executionStatus` **允许** `unknown`（L73），但它**不是**逃逸口：`TRANSITIONS.attempt`（L1288-1296）中 `unknown: ['running','ended','failed','cancelled']` —— **不可直接转 `approved`**；`ended`/`failed`/`cancelled` 均为**冻结终态**（`ended: []`），历史不可改写 | ✅ 无法通向成功 |
| `review.verdict` 是否含 `unknown` 逃逸 | L75 枚举严格为 `['pending','approved','rejected']` | ✅ 无逃逸 |
| 空结论掩盖问题 | `relation-store.js:564-565`：`verdict === 'rejected' \|\| 'pending'` 且 `findings` 为空 ⇒ 抛 `FINDINGS_REQUIRED` / 400（「不许用空结论掩盖问题」） | ✅ 有守卫 |
| 状态机 | `assertTransition`（L1302-1307）对非法迁移抛 `STATUS_TRANSITION_INVALID` / 409 | ✅ 白名单收紧 |
| `update` 是否禁止 last-write-wins | 必须带整数 `expectedRevision`，否则 `EXPECTED_REVISION_REQUIRED` / 400 | ✅ |
| `list` 是否可无过滤全量拖库 | 必须带 `missionId` 或显式 `all:true`，否则 `FILTER_REQUIRED` / 400 | ✅ |

### 3.2 无「JSON + SQLite 双写同一业务字段」

| 审计点 | 实测 |
| --- | --- |
| `legacy-adapters.js`（旧存储适配器） | 全文**无任何** `writeFileSync`/`appendFileSync`/`rmSync`/`unlinkSync`/`mkdirSync`/`renameSync` —— **纯只读** |
| `project-identity.js` 写路径 | 经 `assertMappingPath`（L824-830）**双重把关**：① 目标基名命中 `LEDGER_FILES`（`project.json`/`tasks.json`/`goal.md`/`events.jsonl`）⇒ 抛 `LEDGER_WRITE_REFUSED` / **409**；② 目标必须在允许根（`projects/workbench-v10/`）之内。写入采用 `tmp` + `rename` 原子替换 |
| `relation-store.js` | 只写 SQLite；`mkdirSync`/`unlinkSync` 用于库文件自身维护，**不触账本** |
| 业务字段归属 | 契约字段统一落在 SQLite 的 `payload` JSON 列（源码注释 `relation-store.js:327`）；**JSON 侧无同一业务字段的第二份可写副本** ⇒ 不存在双写同一字段的情形 |

**`projects/workbench-v10/tasks.json` 差异的归因 —— 决定性对照实验**：

| 实验 | 观测 |
| --- | --- |
| 执行**只读**命令 `.\team.cmd list-tasks workbench-v10` 前后 | `tasks.json` 变化 = **False**；`events.jsonl` 变化 = **False** |
| 执行**写**命令 `.\team.cmd review-task workbench-v10 P2-005 --approve …` 前后 | `tasks.json` 变化 = **True**；`events.jsonl` 变化 = **True** |
| CLI tracker 源码 | `agent_team.py:141` → `atomic_json(project / "tasks.json", …)`；`agent_team.py:91-92` → 追加 `events.jsonl`；`agent_team.py:47` → `atomic_json` 实现 |
| 事件内容 | `workbench-v10/events.jsonl` 的事件类型**全部**为 `project.created / task.created / task.started / task.submitted / task.reviewed`，`task_id` 为 `P2-001…P2-006` —— 即 **CLI tracker 的任务流水** |
| 阶段二实现 | `assertMappingPath` 对 `tasks.json` 基名**主动拒绝写入**（`LEDGER_WRITE_REFUSED`/409） |

⇒ **`projects/workbench-v10/tasks.json` + `events.jsonl` 是 CLI tracker 为 workbench-v10 这个项目维护的
「自己的账本」，由 `team.cmd` 命令写入，与阶段二实现无因果关系。**

### 3.3 无伪造成功 / 报告与实测一致

| 审计点 | 实测 |
| --- | --- |
| P2-006 验收报告 `P2-005-acceptance.md` 的 T2-07/T2-11/T2-12 | 标注「⚠️ 未在真实宿主验收」并写明根本原因：阶段二三个模块在 `src/index.js` 中**引用数 = 0** ⇒ 真实宿主**不可能**取得真实 HTTP 状态码。**这是诚实标注，不是隐瞒** |
| 该标注是否成立 | 实测 `src/index.js` 对 `relation-store`/`legacy-adapters`/`project-identity` 的命中行数均为 **0**；`src/` 内三模块**只被彼此引用** ⇒ 阶段二代码在真实宿主**没有入口**，也确实**从未启动真实 Agent** |
| 映射文档缺失值是否留空冒充 | `projects[0].name = ''` **同时**带 `nameUnknownReason = PROJECT_NAME_NOT_IN_LEDGER`；`workspaceId = ''` **同时**带 `workspaceIdUnknownReason = WORKSPACE_ID_NOT_HOST_PROVIDED`（并注明「不得用目录名/路径冒充」）⇒ **缺失一律显式标注原因** |
| `mappings.json` 的 `stats` 是否自洽 | `stats = {projects:1, missions:12, uniqueProjectIds:1, uniqueMissionIds:12, uniqueProjectIdLegacySlug:12, uniqueWorkspaceKeyEntityId:8}`；实测 `projects` 数组长度 **1**、`missions` 数组长度 **12**、12 个 mission 的 `projectId` **全部**等于唯一 `projectId` `9db3a25d-9880-5287-a46b-972ddece09ff`、12 个 `missionId` **全不重复**、`legacySlug` 集合与真实 `projects/` 目录集合**完全相等** ⇒ **自洽** |

### 3.4 契约一致性（vs `projects/workbench-v09/artifacts/V09-02-契约冻结.md`）

**契约原文**（V09-02）：
- §1.6 Assignment 最小字段：`assignmentId`、`taskId`、`roleId`、`executorRef`、`assignmentStatus`
- §1.7 Attempt 最小字段：`attemptId`、`taskId`、`assignmentId`、`planVersionId`、`sessionRef`、`executionStatus`、`modelRoute`（可为 null 并附原因）、`previousAttemptId`
- §1.8 Submission 最小字段：`submissionId`、`attemptId`、`artifactRefs[]`、`verificationEvidence[]`、`summary`、`submittedBy`
- §1.9 Review 最小字段：`reviewId`、`submissionId`、`reviewerRef`、`verdict`、`findings[]`

**实测方式**：真实起 `relation-store`，按契约最小字段建完整链，逐字段**读回**核对 ⇒ **31/31 PASS**：

| 组 | 结果 |
| --- | --- |
| Assignment 最小字段 | **5/5** 齐备（另加 `status` 列） |
| Attempt 最小字段 | **8/8** 齐备（`executionStatus` 为服务端字段，默认 `created`） |
| Submission 最小字段 | **6/6** 齐备（`verificationEvidence` 为**字符串数组**，`EVIDENCE_INVALID`/400 拒绝非数组） |
| Review 最小字段 | **5/5** 齐备 |
| 不变量 | 返工产生**新** Submission（`supersedesId` 指向旧，旧仍可读）；重试产生**新** Attempt（`previousAttemptId` 指向旧）；改计划**不改**旧 Attempt 的 `planVersionId`；换人 → 新 Assignment + 旧 Assignment 仍在表 + **Attempt 数不变**；外键完整性（`validateParents` + 复合 FK）；`mission_task` 复合主键 `WITHOUT ROWID` |

**P2-002 映射表 ↔ P2-003 关系表一致性**：1 个 Project → 12 个 Mission，12 个 mission 的 `projectId` 全等、
`missionId` 全不重复、`legacySlug` 集合与真实目录集合完全相等 ⇒ **一致，无偏离**。

### 3.5 硬边界 ✅

| 边界 | 实测 |
| --- | --- |
| 不安装 / 不重启 | 宿主 `resources/app.asar` = 369424689 字节、mtime **2026-10-20 19:15:50**（远早于阶段二 2026-11-23）⇒ **未被触碰**；已安装 profile `dsh-agent-team` **version = 0.5.6**、mtime `2026-11-23 13:38:17`（阶段二开工前），其 `src/` 中 `relation-store.js`/`legacy-adapters.js`/`project-identity.js` **均不存在** ⇒ **阶段二从未被安装**；5 个候选宿主插件目录中 4 个根本不存在 |
| 不启动真实 Agent / 不投递真实指令 | `src/index.js` 对三模块引用数 = **0** ⇒ 真实宿主无入口 |
| 不改大页面 | 阶段二三实现 sha256 逐字未变；`src/index.js`/`src/core.js`/`src/client.js`/`src/management.js`/`src/manager-store.js`/`lib/client.js` 的 `M` 状态**属另一会话**（复审期间 mtime 仍在变动：10:30–10:43） |
| 不修改真实旧账本 | 全部破坏性实验在 `%TEMP%` 副本内；真实 `projects/workbench-v09/tasks.json` sha256 与 mtime 均未变；真实 `projects/` 仍 **12** 个目录，**探针/压力目录残留 = 0** |

---

## 4. 复审运行结果

| 项 | 结果 |
| --- | --- |
| **Verify 命令**（`node --test` 四文件）连跑 3 轮 | 轮1 `tests=69 pass=69 fail=0 skipped=0 exit=0`；轮2 同；轮3 同 ✅ |
| 端到端删除实验（`p2014-e2e.mjs`） | **9/9 PASS** |
| 基线纯度 + 旧账本归因（`p2014-baseline2.mjs`） | **10/10 PASS** |
| 契约一致性（`p2012-ct3.mjs`） | **31/31 PASS** |
| 全量回归归因（t13 轮） | `tests=311 pass=299 fail=11 skipped=1`；失败全部落在 `command-outcome-client(1)`/`host(1)`/`model-client(1)`/`p0-client(1)`/`task-acceptance-route(6)`；**阶段二四个测试文件 0 失败**；决定性隔离 —— `task-acceptance-route.test.js` **单独跑即 8 tests / 2 pass / 6 fail**（`actual 500` vs `expected 404/409`），且只 `import` `src/index.js`，**不 import 任何阶段二模块** |
| 并发稳定性（t13 轮） | 整仓临时根 + 压力写入器 **5/5 轮 69/69**，压力目录创建 7740、残留 0 |

---

## 5. 如实登记的两处非阻断表述瑕疵

均已由 t13 确认、本轮复核维持，**不构成驳回理由**：

| 编号 | 文件 / 行 | 问题 | 建议 |
| --- | --- | --- | --- |
| **N1** | `projects/workbench-v10/reports/p2-011-same-code-path-proof.mjs:1` | 文件头自称做「动态探针（打桩）」，实现却是把真实守门段切出来剥注释后做**静态**字符串比对，无任何运行期注入 | 非阻断，可不改。若要改：把「动态探针（打桩）」改为「静态源码结构核验」，或补一个真正的运行期打桩。**实质结论已由本轮独立实测证实**（真实守门与变异体确实共用 `verifyLedgerIntegrity`），故不要求返工 |
| **N2** | `projects/workbench-v10/artifacts/P2-005-acceptance.md:1116` | 把三个 sha256 与「`git diff --stat` 对三者无输出」并列作为证据。三个文件为 **untracked**，该命令无输出是**天然**结果，单独**不构成**「未改动」的证明力 | 非阻断，可不改。若要改：删掉该旁证，或降级为「（仅作参考，对 untracked 文件无证明力）」。**同一行已给出 sha256**，有效证据齐备，故不要求返工 |

---

## 6. 本次复审的副作用登记（如实）

| 项 | 内容 |
| --- | --- |
| **真实 `projects/` 下创建探针目录** | **无**。全部破坏性/并发实验均在 `%TEMP%` 副本内完成 |
| **删除或改写真实旧账本文件** | **无**。真实 `projects/workbench-v09/tasks.json` sha256 复测仍 `8906961c…c9bad9`、mtime 仍 `2026-11-23 17:10:18`、11094 字节；真实 `projects/` 仍 **12** 个目录，**探针/压力残留 = 0** |
| **CLI tracker 自身账本被写入** | `projects/workbench-v10/tasks.json`、`projects/workbench-v10/events.jsonl` —— 由 `.\team.cmd review-task` **写入**（记录 P2-005 / P2-006 的审核动作），**非我直接编辑**，亦**非阶段二实现**所致（§3.2 已证） |
| **本复审的交付产物** | **1 个文件**：`projects/workbench-v10/reports/P2-006-review.md`（本文件，覆盖同名的上一轮旧版复审） |
| **`%TEMP%` 内的产物** | `p2014-e2e.mjs`、`p2014-baseline.mjs`（首版，JSON 解析器有缺陷，已废弃）、`p2014-baseline2.mjs`（修正版）、`p2014-mappings.mjs`、`p2014-ledger-after.txt` —— 全部在仓库外 |
| **临时根** | 3 个（`p2014-e2e-*`），**均已删除** |
| **安装 / 重启 / 构建 / 投递真实指令** | **无**。全程只有 `node --test`、本地只读脚本与 `team.cmd` 的 review 命令 |

---

## 7. 判定

### ✅ APPROVED

**理由**：

1. **P2-006 五项验收要求全部独立复现通过**：删基线内旧账本文件 → 红灯并点名路径（§2.1）；
   删非基线文件 → 不假红（§2.2）；基线集合 48 条 / 12 slug / 0 夹具名 / missing=0（§2.3）；
   三个实现 sha256 逐字未变（§2.4）；旧账本零破坏且 4 条差异**逐条归因完毕**（§2.5）。
2. **诚实性审计无黑点**：无 `unknown` 掩盖失败（`unknown` 无法通向 `approved`，终态冻结）（§3.1）；
   无 JSON+SQLite 双写同一业务字段（§3.2）；映射缺失值一律显式带 `*UnknownReason`；
   `stats` 与容器内容自洽（§3.3）。
3. **契约一致性与映射一致性**：31/31 PASS；1 Project → 12 Mission，`projectId` 全等、`missionId` 全不重复、
   `legacySlug` 集合与真实目录集合完全相等（§3.4）。
4. **硬边界全部守住**：宿主 `app.asar` 未触碰、已安装 profile 仍 **0.5.6** 且不含阶段二模块、
   `src/index.js` 引用数 = 0（不可能启动真实 Agent）、真实账本未改、探针残留 0（§3.5）。
5. **与既有记录的差异已查清而非放过**：`diffCount` 由 2 变 4 的原因（CLI tracker 自身账本）
   已用**决定性对照实验**（只读命令不改账本 / 写命令改账本 + `agent_team.py:47/91/141` 源码）
   证明，**不归因于阶段二**（§3.2）。

**遗留（不阻断，已登记）**：N1、N2 —— 见 §5，均为**表述层面**问题，实质结论已由独立实测支撑，**不要求返工**。

**另需 Captain 知悉**：T2-07 / T2-11 / T2-12 因阶段二**未接线宿主**（`src/index.js` 引用数 = 0），
真实宿主 HTTP 状态码在本阶段**客观无法取得**；报告已如实标注「未在真实宿主验收」并写明根本原因 ——
属**诚实标注**；后续接线到宿主时需再验一次。

---

## 8. 上一轮 P2-006 复审结论留档（2026-11-23，已被本轮取代）

> 复审人 qa-reviewer，attempt `28bdd3c2-cb51-4cca-804d-bb3056d48daf`，verdict = **rejected**。
>
> 其阻断理由（针对 **2026-11-23 的旧字节**）：
> ① `acceptance-v2.test.js` 有 11 条断言在真实工作区下无从表达其声称的失败模式（用自造夹具替代真实映射/真实组织数据）；
> ② 用例把「跑一次真实迁移 `apply`」写进用例，导致 T2-01 **在并发状态下必败、在稳定状态下恒过**；
> ③ 1 条报告数字与磁盘不符、2 处必败用例的解释缺失。
>
> **本轮核对**：① ② 已被 P2-005 的返工关闭 —— 用例改为在**临时根**中跑迁移（真实工作区只做只读 snapshot）、
> 判据改为**逐文件 sha256 比对**、并新增 T2-01-B / T2-01-C 两个变异体与「不假红」对照；
> ③ 已由本轮 §2.5 / §3.3 的逐条实测核对确认无残留。
> ⇒ 上一轮的阻断理由**已全部关闭**，本轮在当前字节上**未发现任何**被测实现缺陷、用例缺陷或报告数字失真。

---

*复审者：`qa-reviewer-m3` ｜ 独立复审 ｜ 只读复审，未修改被测实现 / 测试 / 账本 ｜ 2026-11-24*
