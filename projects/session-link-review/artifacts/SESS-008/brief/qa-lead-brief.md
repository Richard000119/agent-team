# SESS-008 委派简报（QA Lead → Commander）

- 项目：`D:\技术研发部\agent-team\projects\session-link-review`
- 任务：SESS-008「真实DSH普通会话双向闭环验收」（team=qa，role=test_engineer，当前 status=blocked）
- 简报版本：v1 / 2026-11-27 14:22:56 +08:00
- 作者：QA Lead（本轮只出简报，不启动任何 Agent）
- 用途：Commander 据此创建 **2 个平级子会话**（1 Worker + 1 独立 Reviewer），成员结果由 Commander 路由回 QA Lead，再由 QA Lead 协调独立审核并交团队报告
- 执行深度：只允许一层子会话；Worker/Reviewer **不得**再创建孙 Agent（禁止 `subagent` / `subagent_fork` / workflow）

---

## 0. 一页摘要

| 项 | 内容 |
|---|---|
| Worker | 角色 `test_engineer`，CLI assignee 名 `dsh-acceptance-session` |
| Worker 产物 | `projects\session-link-review\artifacts\SESS-008\qa\`（报告 + 包/加载 + A→B→A 证据 JSON + 跨工作区/重启 + 调用次数表 + raw 日志目录 + scripts） |
| Reviewer | 角色 `security_reviewer`，CLI reviewer 名 `dsh-independent-review`，只读独立复核 |
| Reviewer 产物 | `projects\session-link-review\artifacts\SESS-008\review\`（复核报告 + 独立重跑日志 + 交叉核对 JSON + 反造假检查） |
| 判定粒度 | 四项验收各自只能出 **通过 / 未通过 / 未核实**；`未核实` 必须写原因，不得用"部分通过"含糊 |
| 本轮性质 | **只验收、不实现**：不改源码、不装包、不重启、不发消息 |

---

## 1. 任务边界

### 1.1 四项验收（`tasks.json` 原文，逐条不可合并）

| # | 验收原文 | 可判定的含义（QA Lead 口径） |
|---|---|---|
| AC1 | 记录安装包哈希与已加载状态 | 给出**当前已装包**的 tgz 绝对路径 + SHA256 + 字节数 + 逐文件清单，以及与已装目录的逐文件比对结果；给出"该包在**当前**宿主生命周期中被加载"的证据链，并明确区分"文件级/配方级事实"与"运行期实测" |
| AC2 | A 到 B 再到 A 有真实会话及关联证据 | A、B 是两个**真实存在且可分属不同工作区**的会话；A→B 与 B→A 两条消息的 thread/replyTo/hop/bindingSnapshot/事件链完整；能指出哪些环节只是"投递成功"而**没有**执行/人工验收证据 |
| AC3 | 跨工作区和重启恢复通过 | 跨工作区：消息双方 `workspaceId` 不同且磁盘上属不同会话目录；重启恢复：**写入发生在重启前、读取发生在重启后**，且重启后读到同 ID 同事件链。**只允许使用已发生的 2026-11-27 14:10:58 那一次重启** |
| AC4 | 调用范围次数明确 | 一张可核对的调用次数表：工具/操作 × 次数 × 会话/工作区 × 时间 × 来源（SQLite 行 / 宿主日志 / 本次自述）；`0 次`也要列；不可观测的写"未核实"而非估数 |

### 1.2 只验收、不实现（硬边界）

本轮 Worker/Reviewer 均**不得**：

- 修改 `plugin\dsh-agent-team` 或已装 `node_modules\dsh-agent-team` 的任何文件；
- 安装 / 卸载 / 升级 / 降级 / 重新打包（禁 `npm`/`pnpm` install、pack、deploy）；
- 重启宿主、kill 进程、启停 DSH、切换 profile；
- 调用 `command_message_send` / `command_message_reply` / `command_message_reconcile`，不得向 A 会话或任何会话发消息、不得唤醒 A；
- 修改 `tasks.json` / `events.jsonl` / `management.json` / `workspace.json`；
- 在 `C:\Users\Administrator\AppData\Roaming\dsh-desktop\**` 下写任何文件（只读访问允许）。

**发现缺陷只记录，不修复。** 需要写操作才能验证的项，写"未核实 + 原因"并上报 Commander。

### 1.3 依赖与前置

- 依赖 SESS-007 已 **completed**（2026-11-25T15:48:22+08:00 由 `codex-commander` 复核通过）。
- SESS-008 当前 `blocked`，`block_reason` 记录的是 2026-11-25 的 a2-workbench "打开真实对话" 部署未生效旧状态；**该 block_reason 已过时**：本轮基线（2026-11-27）显示已装包为 `0.7.0-rc.8`，且 14:10:58 已发生一次宿主重启（安装 13:54 → 重启 14:10:58）。Worker 必须按**当前**事实重新取证，不得沿用 2026-11-25 的旧结论。
- `tasks.json` 的 `artifacts` 字段仍指向 0.5.8/0.6.0 时代旧产物（`artifacts\DSH-acceptance-round2.md`、`artifacts\a2-workbench\*`），它们是**历史参照**，不得当作本轮 rc.8 的证据。

---

## 2. 已知基线锚点（QA Lead 2026-11-27 14:19–14:22 只读核对）

> 用法：Worker 必须**自己重算**并在报告中给出原始输出；下列锚点只用于对照。若重算结果与锚点不一致，**以 Worker 自己的原始输出为准**并记录差异原因，**不得为对齐锚点修改原始输出**。Commander 采集的 `artifacts\SESS-008\commander-baseline\*` 也属"待复核输入"，不是结论。

### 2.1 包与加载配方

| 项 | 值 | 证据类型 |
|---|---|---|
| 已装目录 | `C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team` | 文件级 |
| 已装版本 | `0.7.0-rc.8`（`package.json` 文本） | 文件级 |
| 已装文件/字节 | 63 / 1755329 | 文件级（Commander 采集，Worker 必复算） |
| 候选 tgz | `D:\技术研发部\agent-team\projects\workbench-next\artifacts\WB-NEXT-016-rc8\dsh-agent-team-0.7.0-rc.8.tgz` | 文件级 |
| tgz SHA256 | `8B5D6AE3C79AE58D083613C11B0AD59A6847F522C0D76D6792FB32691918DBDE`（基线小写写法同一值） | 文件级（QA Lead 已复算，Worker 再复算） |
| tgz 压缩文件字节 | 502132（解包后 63 文件 / 1755329 字节） | 文件级 |
| 已装 vs tgz | identical=63 / different=0 / onlyInstalled=0 / onlyTgz=0（Commander 采集，**Worker 必须重算**） | 文件级 |
| profile 依赖声明 | `profiles\web\package.json` 中 `"dsh-agent-team": "file:D:/技术研发部/agent-team/projects/workbench-next/artifacts/WB-NEXT-016-rc8/dsh-agent-team-0.7.0-rc.8.tgz"` | 配方级 |
| 加载配方 | `profiles\web\cordis.patch.yml` 含 `- id: dsh-agent-team`，并配置 `workspaceRoot: 'D:\技术研发部\agent-team'` | 配方级 |
| 已装文件 mtime | 最小 `2026-11-19 15:24:40`、最大 `2026-11-27 13:53:57` | 文件级 |

⚠ 陷阱：**不能**用"全部文件 mtime"证明安装时间（最小 mtime 是 11-19，说明有沿用文件）。安装时间只能表述为"最大 mtime 13:53:57 + profile 依赖声明 + README/安装日志"的**推断**。

### 2.2 宿主进程与重启（只允许这一次重启）

| 项 | 值 |
|---|---|
| 端点 | `http://127.0.0.1:43129` |
| 端口持有 PID | **584848**（`Get-NetTCPConnection -LocalPort 43129 -State Listen`） |
| 宿主启动时间 | `2026-11-27 14:10:58`（进程 StartTime） |
| 其它 `DSH Desktop` 进程（**不是宿主，勿混用**） | 571824 / 572000 / 582212（14:10:55）、585560（14:11:16）、587224（14:19:52） |
| 宿主日志 | `C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log`（约 37.9 MB） |
| 重启标记（日志） | `06:10:53.297Z Harness process exited (signal SIGTERM)` → `06:10:58.411Z [desktop] starting` → `06:10:58.411Z [desktop] endpoint http://127.0.0.1:43129` → `06:10:58.585Z Harness process started` |
| 上一宿主 | 由日志反推约 13:57:20 启动（`05:57:50.696Z − 30189ms`），14:10:58 被当前进程取代（**推断**） |

### 2.3 存储（只读结构已核对）

`D:\技术研发部\agent-team\.agent-team-session-roots\roots.sqlite3`（45056 字节）

- 表：`bindings` / `operations` / `slot_revisions`；行数 2 / 5 / 2
- `bindings` 列（snake_case）：`binding_id, slot, scope, session_id, revision, value`
  - `project-commander`，scope=`24730db3-5382-4239-b570-8ab946ad1bd5`，rev **2**，session=`session-c44cb228-abd0-4532-be41-91786174037c`
  - `overall-commander`，scope=`*`，rev **1**，session=`session-11f22f91-9eac-4d9b-8f9b-075834db1250`
- `operations` 列：`actor, operation_id, fingerprint, state, value`；5 行均为 `actor=owner`、`state=created`，含 2 次 `ensure` 与 3 次 `bind`

`D:\技术研发部\agent-team\.agent-team-command-messages\messages.sqlite3`（36864 字节）

- 表：`messages` / `message_events` / `delivery_attempts`；行数 2 / 7 / 2
- `messages` 列（**snake_case，务必按此取字段**）：`message_id, thread_id, reply_to, idempotency_key, fingerprint, sender_role, sender_workspace_id, sender_session_id, recipient_role, recipient_workspace_id, recipient_session_id, binding_snapshot, kind, content, delivery_status, review_status, created_at, delivered_at, failure_code, failure_message, response_state, execution_state, hop`
- 两行关键值：

| message_id | kind | hop | delivery | response_state | execution_state | created_at (Z) | delivered_at (Z) | 方向 |
|---|---|---|---|---|---|---|---|---|
| `beac14bd-1c35-429d-a016-ce4f1f1b1360`（=thread_id） | request | 1 | accepted | **replied** | **unknown** | 06:04:46.943 | 06:04:46.982 | overall-commander（0020014b…/session-11f22f91）→ project-commander（24730db3…/session-c44cb228） |
| `900979d8-92da-4f0f-bf47-02c322e421a1` | reply | 2 | accepted | **pending** | **unknown** | 06:04:51.834 | 06:04:51.958 | project-commander → overall-commander，`reply_to=beac14bd…` |

- 7 条 `message_events`：request 侧 `created → dispatching → delivery(accepted) → replied{replyMessageId=900979d8…}`；reply 侧 `created → dispatching → delivery(accepted)`
- 2 条 `delivery_attempts` 均 accepted：`fa13e48f-7b66-4fdc-aa4f-5fdaf0dc9737`、`fb1cdcc8-e420-43be-bfd5-071557fef635`

`D:\技术研发部\agent-team\.agent-team-manager\management.json`（跟踪器命令台账，**与插件消息工具不是一回事**）

- `contexts=0`、`commands=1`、`taskAcceptances=1`
- 唯一 command：op `401d65b3-1b7f-4697-b924-69fedaf9aa50`，status=`accepted`，createdAt `2026-11-27T06:14:18.703Z`，target=`session-c44cb228…`，mechanism=`session-controller-prompt`，binding rev2

⚠ **陷阱**：`commander-baseline\baseline.md` 里 `messages` 行**字段全为 None**，因为采集脚本用 camelCase 键（`messageId/kind/hop`）去取 snake_case 列。Worker 若照抄 `baseline.md` 会产出"字段为空"或臆造字段值。必须以 SQLite 原始列为准重取。

### 2.4 会话实体（跨工作区的磁盘证据）

| 会话 | 磁盘路径（会话文件） | 字节 / mtime |
|---|---|---|
| A = `session-11f22f91-9eac-4d9b-8f9b-075834db1250` | `...\harness\sessions\--D-~6280~672F~7814~53D1~90E8-agent-team-uat--\session-11f22f91-…\session.v4.jsonl.zstd` | 543530 / **2026-11-27 14:05:09.865** |
| B = `session-c44cb228-abd0-4532-be41-91786174037c` | `...\harness\sessions\--D-~6280~672F~7814~53D1~90E8-agent-team--\session-c44cb228-…\session.v4.jsonl.zstd` | 534698 / 14:20:36（**仍在增长**） |

- 两个会话目录的上级 workspace 目录名不同，分别对应 `D:\技术研发部\agent-team-uat`（存在）与 `D:\技术研发部\agent-team`。
- workspaceId 对应关系（用于 AC3 交叉核对）：B（`session-c44cb228`）所在 `agent-team` 目录 ↔ `24730db3-5382-4239-b570-8ab946ad1bd5`（与 `bindings.project-commander.scope` 一致）；A（`session-11f22f91`）所在 `agent-team-uat` 目录 ↔ `0020014b-12a0-4848-b921-dd733eefbd98`（与消息 `sender_workspace_id` 一致）。Worker 必须自己用两侧数据闭合这一对应，不要直接抄。
- 会话文件为 `session.v4.jsonl.zstd`（zstd 压缩）。**不要求**解压读取；如 Worker/Reviewer 额外用 Node 24 的 zstd 能力抽查，须在报告中说明并用只读方式复制到 `qa\raw\` 后再解压，**禁止**在会话目录内写入。
- A 会话文件 mtime `14:05:09` **晚于** reply 投递 `06:04:51.958Z` → 只能作为"A 会话在该投递后有活动"的旁证，**不等于** A 读到/理解了内容。

### 2.5 运行期已加载证据与已知噪声

| 事实 | 值 |
|---|---|
| 当前生命周期内插件活动 | 日志 `06:11:57.533Z、06:12:02.539Z、06:12:07.536Z、06:12:12.532Z` 共 **4 条** `dsh-agent-team: team request failed: 请选择主会话，而不是成员会话`（之后到 14:20 未见新的同类行） |
| 未归因加载错误 | `06:11:05.110Z` 起多组 `Error [ERR_UNSUPPORTED_ESM_URL_SCHEME] … Received protocol 'c:'`，**日志未标明归属插件** |
| owner 门禁 | `GET /api/agent-team` 无 owner 凭据 → **401**（Commander 观测；Worker 可复验 1 次，记录状态码与响应体前 200 字节） |
| 运行期版本字符串 | **不可读**（401）。"已加载"只能是"推断 + 运行期旁证"，不能写成"实测运行版本 = 0.7.0-rc.8" |

---

## 3. Worker 指派

### 3.1 身份与目录

- 角色：`test_engineer`；CLI assignee 名：`dsh-acceptance-session`（Commander 创建会话时使用该名字登记）
- 任务：SESS-008；产物根目录（项目内相对）：`artifacts\SESS-008\qa\`
- 绝对路径：`D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\qa\`
- 只读输入：`artifacts\SESS-008\commander-baseline\`（baseline.md / baseline.json / host-evidence.md / capture_baseline.py）、`tasks.json`、`goal.md`、本简报
- 宿主只读访问：`C:\Users\Administrator\AppData\Roaming\dsh-desktop\**`（**禁写**）

### 3.2 产物清单（≥6，全部落在 `artifacts\SESS-008\qa\`）

| # | 文件 / 目录 | 必含内容 |
|---|---|---|
| 1 | `acceptance-report.md` | 主报告：四项判定表、摘要、证据索引、限制清单、"未做的事"声明 |
| 2 | `package-and-load.md` + `package-hashes.json` | tgz 路径/SHA256/压缩字节；已装 63 文件逐文件 `{path,bytes,sha256}`；已装 vs tgz 比对（identical/different/onlyInstalled/onlyTgz）；load recipe（profile 依赖行 + `cordis.patch.yml` 的 `- id:` 片段原文）；运行期旁证（日志切片 + 工具可用性）；401 复验记录；已装 mtime min/max |
| 3 | `abca-evidence.json` | 两条消息的**全部关键字段原值**（含 content 摘要与 binding_snapshot 摘要）、7 条 events、2 条 attempts、thread/reply_to/hop 关联、A/B 会话磁盘路径与 mtime、双方 workspaceId 对照 |
| 4 | `cross-workspace-restart.md` | 时间线：写入（13:59–14:14）< 重启（14:10:58）< 读取（14:16 与 QA 本次）；PID/端口/StartTime；两次读取同 ID 同事件链的对照；明确声明"未制造第二次重启" |
| 5 | `call-ledger.md` | 调用次数表（见 AC4），每行给来源；0 次项单列；不可观测项标"未核实" |
| 6 | `raw\` | 原样命令输出（文件名 `YYYYMMDD-HHMMSS-<主题>.log`）：hash 清单、SQLite dump、进程/端口、日志切片、401 探测、目录 mtime 扫描 |
| 7 | `scripts\` | 可复跑脚本（`hash_tree.py` / `dump_stores.py` / `host_facts.ps1` 等），Reviewer 必须能用同一脚本独立重跑 |

要求：
- 每个数字/哈希/ID 在 markdown 里都能追到 `raw\` 或 JSON 的原始行号/字段。
- 报告时间统一 `+08:00` 本地时间，同时保留 ISO `Z` 原值。
- `raw\` 只允许追加，不得事后编辑；如必须截断，另存并注明截断位置与原因。

### 3.3 执行步骤（建议顺序，可复跑）

1. 记录**开工前**环境快照：`tasks.json` SHA256、两个 SQLite 的字节数与行数、宿主 PID/StartTime、当前时间。
2. AC1：重算 tgz SHA256 → 递归 63 文件清单 → 与已装目录逐文件比对 → 抄录 load recipe → 复验一次 `GET /api/agent-team`（记录 401）→ 收运行期旁证（日志切片 + 本会话可见的 `command_message_*` 工具清单）。
3. AC2：`mode=ro` dump 两个 SQLite 的相关表 → 生成 `abca-evidence.json` → 核对 A/B 会话磁盘路径与 mtime。
4. AC3：构造时间线并核对"写入 < 重启 < 读取"；确认 PID 仍 584848；**不做任何重启动作**。
5. AC4：生成 `call-ledger.md`，含 Commander 基线与本轮自身调用（自报，注明来源）。
6. 自检：四项判定 + 限制 + "未做的事" 声明；确认项目目录内除 `artifacts\SESS-008\qa\` 外无任何修改（给出 mtime 扫描证据）。
7. 按 §8 模板回复 Commander（≤20 行），不贴长日志。

### 3.4 工具与运行规范

- Python 用宿主自带解释器（不要依赖 `python` 别名）：
  `C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe`
- SQLite 一律：`sqlite3.connect("file:<posix路径>?mode=ro", uri=True)`；行工厂 `sqlite3.Row`；**禁止任何写语句/PRAGMA 写入/VACUUM**。
- 所有探针脚本存 `qa\scripts\`，执行输出同时落 `qa\raw\`。
- 允许至多 **1 次** `command_message_inspect`（只读查询，不算发消息）；失败就记录错误原文并判"未核实"。**禁止** `send` / `reply` / `reconcile`。
- 单次命令超时/失败照实记录，不重试超过 2 次，不隐去失败日志。

---

## 4. Reviewer 指派

### 4.1 独立性要求

- 角色：`security_reviewer`；CLI reviewer 名：`dsh-independent-review`（不得与 Worker 同名同会话）
- 产物目录：`artifacts\SESS-008\review\`（**不得**复用或改写 `qa\` 下任何文件；只读引用 Worker 产物）
- 只读边界与 §1.2 完全相同；额外要求：**不得**在 `qa\` 目录写文件，不得"帮 Worker 补齐证据"。
- Reviewer 必须**自己重跑**关键命令，产出自己的原始日志；不得只读 Worker 的报告就下结论。

### 4.2 必须独立重跑的最小命令集

1. tgz SHA256 + 已装目录 63 文件递归 SHA256 → 与 `qa\package-hashes.json` 逐字段比对（identical/different/only* 四个计数 + 差异文件清单必须为空）。
2. 两个 SQLite `mode=ro` 重开：`messages`=2、`message_events`=7、`delivery_attempts`=2、`bindings`=2、`operations`=5、`slot_revisions`=2；核对两条消息的 `message_id / thread_id / reply_to / hop / response_state / execution_state / created_at / delivered_at / sender|recipient workspace+session`。
3. `Get-NetTCPConnection -LocalPort 43129 -State Listen` → PID → `Get-Process -Id <pid>` 的 StartTime，确认仍为 **584848 / 14:10:58**（变了就是环境变更，直接退回并上报）。
4. `harness.log` 切片：重启 4 行标记、4 条 `请选择主会话`（14:11:57–14:12:12）、未归因 ESM 错误（14:11:05）——逐条核对"有/无"，不得只信 Worker 的摘录。
5. 一次 `GET /api/agent-team`，记录状态码（期望 401）与响应体前 200 字节。
6. A/B 会话文件路径、字节数、mtime 复核。
7. 对 Worker 的每个产物文件计算 SHA256 并写入 `review\cross-check.json`（防事后改写）。

### 4.3 反造假检查清单（必须逐条给结论）

- [ ] 消息数仍为 2、事件数仍为 7、尝试数仍为 2（若变多 → 说明有人发了消息，直接退回 P0）
- [ ] 没有 `created_at` 晚于 Commander 基线采集时刻（14:18:16 +08）的新消息
- [ ] `tasks.json` 未被 Worker 修改（比对 Worker 开工前记录的 SHA256；且 SESS-008 状态未被 Worker 改成 completed）
- [ ] 已装目录 63 文件 SHA256 与 tgz 一致（无安装/卸载痕迹）；profile `package.json` 依赖行未变
- [ ] 宿主 PID/StartTime 未变（无重启）；`harness.log` 中没有 14:20 之后新的 `Harness process started`
- [ ] Worker 报告里**抽 ≥10 个**数字类断言（哈希/ID/时间/计数），逐个追到 `raw\` 原始行或 JSON 字段；追不到即记问题
- [ ] Worker 的 `raw\` 日志时间戳单调、同值跨文件一致，无明显拼接痕迹
- [ ] Worker 未在 `artifacts\SESS-008\qa\` 之外新增文件（mtime 扫描）
- [ ] 未出现"已加载 = 实测运行版本"、"投递成功 = 人工验收通过"、"周期重试（每5秒）持续"这类升级表述
- [ ] 所有 `未核实` 项都带原因，且没有被写进"通过"行

### 4.4 Reviewer 产物

| # | 文件 | 必含 |
|---|---|---|
| 1 | `review-report.md` | 结论（通过/退回）+ 四项逐项裁定 + 与 Worker 判定的差异 + 问题清单（P0/P1/P2，含文件与证据位置）+ 剩余限制 |
| 2 | `independent-rerun.log`（或 `raw\` 下分主题日志） | Reviewer 自己跑的命令与原始输出 |
| 3 | `cross-check.json` | 每项 `{claim, expected, actual, match, source}` |
| 4 | `anti-fabrication.md` | §4.3 全部勾选项结论 |

**退回条件（任一满足即退回，不得给"有条件通过"）**：任一哈希/ID/时间无法追溯原始数据；发现新消息或新事件；发现宿主被重启或包被改动；把推断写成实测；把"投递 accepted"写成"闭环验收通过"；缺少四项中任一判定。

---

## 5. 验收 ↔ 证据映射

| 验收 | 主产物 | 必须能核对的原始数据 | Reviewer 复核动作 |
|---|---|---|---|
| **AC1** 包哈希与已加载状态 | `qa\package-and-load.md`、`qa\package-hashes.json`、`qa\raw\*-hashes.log`、`qa\raw\*-http401.log` | tgz SHA256（期望 `8b5d6ae3…18dbde`）+ 压缩字节 502132；63 文件 `{bytes,sha256}`；identical=63 / different=0；profile 依赖行原文；`cordis.patch.yml` 的 `- id: dsh-agent-team` 片段；已装 mtime min/max；401 复验记录；日志 4 条插件告警时间戳 | 重算哈希与计数；比对四个计数；检查是否把"推断加载"写成实测；检查是否宣称"零加载错误" |
| **AC2** A→B→A 关联 | `qa\abca-evidence.json`、`qa\acceptance-report.md`、`qa\raw\*-messages.log` | 2 条消息全字段；thread_id=`beac14bd…`；`reply_to` 指向；hop=1/2；`binding_snapshot` 双方 bindingId/revision；7 事件链；2 attempts；A/B 会话磁盘路径与 mtime；双方 workspaceId | 重取 SQLite 逐字段比对；确认 `reply` 的 `response_state=pending`、两条 `execution_state=unknown` 被如实记录；确认没有把 A 侧"未核实"写成通过 |
| **AC3** 跨工作区 + 重启恢复 | `qa\cross-workspace-restart.md`、`qa\raw\*-host.log`、`qa\raw\*-sessions.log` | senderWorkspaceId `0020014b…` ≠ recipientWorkspaceId `24730db3…`；两个不同 workspace 会话目录；写入时间 < 14:10:58 < 读取时间；PID 584848 / StartTime 14:10:58；日志 4 行重启标记 | 复核时间线不等式；确认只有 1 次重启；确认 PID 未变；确认没有制造第二次重启 |
| **AC4** 调用范围次数 | `qa\call-ledger.md`、`qa\raw\*-ledger-src.log` | 消息/尝试行数（2/2）；management.json 1 条 command（`401d65b3…`，14:14:18，session-controller-prompt）；本轮 QA 自身调用自述；`send=0`、`reconcile=0`、`session_root_*=0`（本轮）、模型分派=0 | 用行数与日志反推次数，检查是否与表一致；检查"0 次"是否真的列出；检查不可观测项是否被标"未核实" |
| 全局 | `qa\acceptance-report.md` 四项判定 | — | 四项齐全、每项三选一、`未核实` 带原因、限制清单未被解释为通过 |

---

## 6. 硬约束（红线，违反即整份验收作废）

1. **不得重启宿主**。重启恢复只能引用**已观测到的 2026-11-27 14:10:58 一次重启**（重启前写入 / 重启后读取）。禁止 kill / 启停 / 切换 profile / 触发二次重启。若发现宿主 PID 在验收期间变化 → 记录为环境变更并上报 Commander，**不得**自称完成"第二次恢复验证"。
2. **不得安装/卸载/升级/降级/打包**；不得改 profile 的 `package.json`、`cordis.patch.yml`。
3. **SQLite 必须 `mode=ro` 只读**；禁止 INSERT/UPDATE/DELETE/PRAGMA 写/VACUUM；禁止打开 WAL 写入模式。
4. **不得发新指挥消息、不得唤醒 A 会话**：禁 `command_message_send / reply / reconcile`；`command_message_inspect` 最多 1 次且只读。
5. 不得修改 `tasks.json` / `events.jsonl` / `management.json` / `workspace.json` / 插件源码 / 已装目录。
6. **不得伪造或补写未发生的记录**；`raw\` 必须原样保留；无法验证的写"未核实"并说明原因（缺凭据/缺事件/被门禁拦截）。
7. 所有新文件只能写在 `projects\session-link-review\artifacts\SESS-008\qa\`（Worker）或 `...\review\`（Reviewer）；路径用 Windows 形式。
8. 不得创建孙 Agent（禁 `subagent`/`subagent_fork`/workflow）；不得 `claim_task`/`complete_task`/`review_task`，也不得改任务台账 —— 任务状态由 Commander 处理。
9. 单项判定只允许 **通过 / 未通过 / 未核实**；Reviewer 结论只允许 **通过 / 退回**。
10. 失败、超时、401、空结果都要照实记录，不得省略或美化。

---

## 7. 已知限制（Worker/Reviewer 必须如实记录，**禁止解释成通过**）

1. **owner 门禁 401**：无 owner 凭据时 `GET /api/agent-team`（及 `/api/agent-team/session-link`）返回 401，运行期 `capabilities` 与运行期版本字符串**不可读**。因此 AC1 的"已加载状态"只能是"文件/配方事实 + 运行期旁证 + 推断"，不得表述为实测。
2. **`请选择主会话，而不是成员会话`**：当前宿主生命周期日志中实测 **4 条**（14:11:57.533–14:12:12.532Z），之后到 14:20 未见新的同类行。不得写成"每 5 秒持续重试"或"功能失效"。
3. **A 侧回复内容未经人工验收**：数据层只有"投递 `accepted` + 关联 `reply_to`"；B→A 的 `response_state=pending`、两条 `execution_state=unknown`；A 是否真读到/理解内容**未核实**。
4. **未归因 ESM 加载错误**：14:11:05.110Z 起 `ERR_UNSUPPORTED_ESM_URL_SCHEME (Received protocol 'c:')`，日志未标明归属插件。**不得**宣称"零加载错误"，也**不得**断言"与本插件无关"（未核实）。
5. **安装时间只能推断**：已装文件 mtime 最小值 11-19（沿用旧文件），只能用最大 mtime 13:53:57 + profile 依赖声明 + README 记录推断为 13:54，且须标注"推断"。
6. **A 会话可能有人工干预**：A 所在 workspace 目录（`agent-team-uat`）mtime 14:05:30、A 会话文件 mtime 14:05:09，无法排除人工操作；不能把"会话有活动"当作自动化闭环证据。
7. **旧产物与本轮不同构建**：`artifacts\DSH-acceptance-round2.md`、`artifacts\a2-workbench\*`、`artifacts\bootstrap-fix\*` 属 0.5.8/0.6.0 时代，与本轮 `0.7.0-rc.8` 不是同一构建，只能作历史参照。
8. **浏览器端 UI 未验证**：无 owner 凭据、不得打开/驱动界面，仅能验证后端工具与存储；"左侧会话列表可打开对话框"一类 UI 结论本轮**不在范围**，写"未核实"。
9. **Worker 自身是成员会话**：其工作台请求可能被同一门禁拒绝；这是**环境事实**，不是"插件不可用"，不得据此判 AC1 不通过，应记入限制。

---

## 8. 交接格式（回复给 Commander，不贴长日志）

**Worker（≤20 行）**

```
SESS-008 Worker 完成（test_engineer / dsh-acceptance-session）
摘要：<2–3 句，只写做到什么，不写结论口号>
产物（相对 projects\session-link-review\）：
- artifacts\SESS-008\qa\acceptance-report.md
- artifacts\SESS-008\qa\package-and-load.md / package-hashes.json
- artifacts\SESS-008\qa\abca-evidence.json
- artifacts\SESS-008\qa\cross-workspace-restart.md
- artifacts\SESS-008\qa\call-ledger.md
- artifacts\SESS-008\qa\raw\ 、artifacts\SESS-008\qa\scripts\
四项判定：
1) 安装包哈希与已加载状态 = 通过/未通过/未核实（一句话依据）
2) A→B→A 真实会话与关联 = …
3) 跨工作区与重启恢复 = …
4) 调用范围次数 = …
限制：<逐条列出未核实项及原因>
未做的事：未重启 / 未安装 / 未发消息 / 未改 tasks.json / 未改源码
```

**Reviewer（≤20 行）**

```
SESS-008 独立复核：通过 / 退回
证据核对：包哈希=一致或差异（63/63，sha256=…）｜SQLite=2消息/7事件/2尝试｜进程=584848@14:10:58 未变｜日志=重启4行+4条重试均在｜401=复现/未复现
逐项：1) … 2) … 3) … 4) …（与 Worker 判定是否一致）
发现的问题：[P0/P1/P2] 问题 + 位置 + 证据 + 须修
与 Worker 判定差异：<逐条，无则写"无">
产物：artifacts\SESS-008\review\review-report.md、cross-check.json、anti-fabrication.md、raw\*
```

Commander 收到两份回复后：路由回 QA Lead → QA Lead 汇总团队报告并给最终裁定。

---

## 9. QA Lead 给 Commander 的三点提醒（最容易出假证据的地方）

1. **"已加载状态"极易被写成本轮被禁的实测结论。** 运行期版本/能力被 401 挡住，唯一干净的链路是"tgz 哈希 + 63 文件逐字节一致 + profile 依赖与 patch 配方 + 当前生命周期内的插件活动旁证"，结论必须落成"推断/旁证"。同时日志里 14:11:05 有一组未归因的 ESM 加载错误，**不能**顺手写成"无加载错误"。验收产物里只要出现"实测运行版本 = 0.7.0-rc.8"即为造证。
2. **"A→B→A"最容易被降级成"两条 accepted"。** 真实数据只证明两跳投递成功 + `reply_to` 关联：reply 自身 `response_state=pending`、两条 `execution_state=unknown`，A 侧没有任何回执事件。把"投递 accepted"写成"双向闭环通过/A 已回复并验收"是第二个雷。另有一个直接的抄错源：`commander-baseline\baseline.md` 的 messages 行全是 `None`（脚本用 camelCase 取 snake_case 列），照抄就会得到空字段或手填字段。
3. **"重启恢复"容易拿错进程、拿错重启。** 机器上同时有 6 个 `DSH Desktop` 进程（含 QA 自己的 14:19:52 新进程），只有 **PID 584848（端口 43129）@ 14:10:58** 是宿主；若用"最新进程启动时间"或"文件 mtime"当重启证据，时间线立刻失真。而且本轮**只允许**引用这一次已发生的重启，Worker 若为了让"重启后读取"更漂亮而再重启一次，整个 SESS-008 直接作废。
