# 工作区概览：`D:\技术研发部\agent-team`

> 文档目的：回答一个问题——**这个工作区是做什么的**。
> 取证时间：2026-11-28（本文所有状态取自当日账本实读，非引用转述）。
> 取证范围：`D:\技术研发部\agent-team`（下称「**工作区**」）。仅对 `projects/` 下其他项目做**只读**访问，未修改任何文件。
> 状态口径（由重到轻）：**账本**（`project.json` / `tasks.json` / `events.jsonl`） > **报告**（`reports/`） > **产物**（`artifacts/`）。三者冲突时以账本为准，并在文中标注冲突。
> 术语说明：本目录 `D:\技术研发部\agent-team` 是「**工作区**」；全局总指挥所在的注册目录 `D:\技术研发部\agent-team-uat` 是「**指挥站**」。两者不是同一个东西，本文不混称。

---

## 1. 工作区定位与用途

### 一句话

**这是「DSH 团队指挥台」的工作区：把多轮真实 Agent 团队运行的「项目—任务—审核—产物」账本留在磁盘上，供人核查和复盘的落地现场。**

它同时承载两样东西：**一套可执行的本地任务账本协议**（`agent_team.py` + `protocols/` + `teams/`）和**一份指挥台插件的源码与审计资料**（`plugin/dsh-agent-team/` + 根目录各 `*.md`）；`projects/` 则是这两套东西跑出来的真实履历。

### 职责边界（做什么 / 明确不做什么）

| # | 做什么 | 依据 | 明确不做什么 |
|---|---|---|---|
| 1 | **维护纯文件的任务账本**：一个项目 = 一个目录，任务有 `pending / in_progress / blocked / review / completed / cancelled` 六态，状态变更必须走 CLI 并落 `events.jsonl` | `agent_team.py:20`（`VALID_STATUSES`）、`protocols/task-status.md:16-25`、`protocols/agent-rules.md:9`（「The task ledger is the source of truth」） | 不在无 CLI 支持时手改任务状态（`protocols/agent-rules.md:14`）；不把「Agent 说做完了」当作完成（`protocols/task-status.md:25`） |
| 2 | **定义角色与协作契约**：Commander → Team Lead → Worker / Reviewer 四层职责，任务必须由独立审核员 `review-task` 放行 | `protocols/agent-rules.md:3-9`、`agent_team.py:482-493`（`prompt` 生成的 commander/team-lead/worker/reviewer 角色提示词） | 不伪装成认证过的身份或权限隔离：`AGENTS.md`「Agent roles and CLI names are conventions, not authenticated identities or tool-level permissions」 |
| 3 | **沉淀真实运行的产物与复盘材料**：`projects/<slug>/` 下每轮都有 `goal.md`、`tasks.json`、`reports/`、`artifacts/` | `README.md:262-280`（目录结构）、本文第 2 节实测 16 个 slug | 不把「会话说完成了」当证据——每个结论都要有可点开的路径 |
| 4 | **托管指挥台插件的源码、设计与审计资料** | `README.md:17-27`（三块组成）、`README.md:262-280` | **不修改 DSH 安装包**（`AGENTS.md`：「Do not edit the installed DSH application archive」）；推理一律复用 DSH 已配置模型，不另需密钥（`README.md:4`） |
| 5 | **做跨进程串行化**，保证多 Agent 并行写账本时不互相覆盖 | `agent_team.py:55-105`（`project_lock`）、`README.md:148` | **不是后台常驻调度器**（`README.md:237`：「协调会话必须持续运行，DSH 停了就没有人推进」）；**不是文件系统安全边界**（`README.md:238`：共享工作区的 Agent 能直接改文件）；**不自动重发**——`unknown` 一律按原 ID 查证（`README.md:240`） |

> 一句话边界（`README.md:13` 原文）：**它是让「人做决定、Agent 干活、证据可核」的指挥台，不是后台常驻调度器，也不是文件系统的安全隔离边界。**

---

## 2. 承载项目清单

**枚举方法**：2026-11-28 直接枚举 `D:\技术研发部\agent-team\projects`，得 **16 个子目录**，与采集脚本 `artifacts/collect/state-summary.txt` 末尾「--- slug 数: 16 ---」一致。逐个读取 `project.json`、`tasks.json`、`goal.md`、`events.jsonl` 尾行并统计 `reports/`、`artifacts/` 条目。本文各表中的「N 项」= 该目录的**直接子项**数（非递归文件数；例如 `workbench-next\artifacts` 直接子项 56、递归文件 25,306）。（递归文件数按 Python `os.walk` 口径统计于 2026-11-28T15:09+08:00；PowerShell `Get-ChildItem -Recurse` 在本树仅得 7,386 个文件（另有 1,716 个目录），系深层 `node_modules` 目录致递归提前中止——实测漏计 19,588 条且其中 19,420 条路径长度 < 260、错误流为空，故非 MAX_PATH 260 截断——该口径不可采信；该目录自 2026-11-27 18:28:33 起无新增文件。）
**与采集结果的差异（以本次实读为准）**：`session-link-review` 在采集快照里是 `active` / `SESS-008 in_progress`，但账本最后事件为 `project.completed @ 2026-11-28T14:55:19+08:00`（本次任务启动前约 1 分钟），故本文记为**已归档**。
**「已归档」口径**：CLI 没有 `archived` 状态值。`agent_team.py:474` 的 `finish-project` 在「全部任务 completed + 全部通过审核 + 每个任务有产物」时把 `project.json` 置为 `completed` 并写 `reports/final.md`，本文把该状态称为**已归档**。

**总账（快照时刻 2026-11-28T15:00:24+08:00，即本文档首轮提交瞬间）**：16 个项目 / 87 个任务 = `completed` 72、`review` 4、`in_progress` 3、`pending` 7、`blocked` 1。其中 `review` 4 含本文档自身的 `WS-OVERVIEW-20261128-AT`；`session-link-review` 已于 2026-11-28T14:55:19 完成（见上）。**账本为活文档，复算时以复核时刻为准。**

| # | slug | 目标（`goal.md` 原文摘要） | 当前状态（账本真实措辞） | 状态依据路径 | 关键产物（绝对路径） |
|---|---|---|---|---|---|
| 1 | `session-link-review` | 复核 DSH 工作台普通会话创建与双向通信能力，形成裁定和可执行下一阶段任务 | **已归档**：`project.json.status=completed`；10 个任务全部 `completed` | `projects\session-link-review\project.json`（status=completed）、`tasks.json`（10/10 completed）、`events.jsonl` 末行 `project.completed @ 2026-11-28T14:55:19+08:00` | `D:\技术研发部\agent-team\projects\session-link-review\reports\final.md`；`…\artifacts\SESS-008\qa\acceptance-report.md`；`…\artifacts\会话协作使用手册.md`；`…\artifacts\DECISION.md` |
| 2 | `team-smoke` | 通过真实分层 Agent 验证需求说明的交付与独立审核 | **已归档**：`status=completed`；1 个任务 `completed` | `projects\team-smoke\project.json`；`events.jsonl` 末行 `project.completed @ 2026-11-19T14:50:29+08:00` | `D:\技术研发部\agent-team\projects\team-smoke\reports\final.md`；`…\artifacts\acceptance.md`；`…\artifacts\review.md` |
| 3 | `todo-api` | 实现一个本地 Todo API，支持新增、查询、修改和删除，附设计、自动化测试与独立审查 | **进行中·未开工**：`status=active`；4 个任务全部 `pending`（PROD-001→ENG-001→ENG-002→QA-001 串行依赖） | `projects\todo-api\project.json`；`tasks.json`（4 pending）；`events.jsonl` 末行 `task.created @ 2026-11-19T14:43:32+08:00`（此后无任何事件） | **无产物、无报告**：`projects\todo-api\artifacts\` 与 `reports/` 均为空目录（0 个文件）。目标与任务 ID 同 `README.md:141` 所述 seed-demo 的 Todo API 模板一致 |
| 4 | `ui-004` | 压缩会话协作页的首屏长度与分步骤会话绑定操作 | **进行中**：`status=active`；`UI-004`=`completed`、`UI-004-IMPL`=`in_progress`（assignee=`UI-004-coder`）、`UI-005-IMPL`=`pending` | `projects\ui-004\project.json`；`tasks.json`；`events.jsonl` 末行 `task.created @ 2026-11-27T20:17:45+08:00` | `D:\技术研发部\agent-team\projects\ui-004\artifacts\UI-004\design.md`；`…\artifacts\UI-004-IMPL\review.md`。`reports/` 目录存在但**0 个文件**（无独立复审报告） |
| 5 | `workbench-acceptance` | 让管理者通过工作台查看任务交付与审核并显式记录验收决定，候选源码交付不部署 | **验收中**：`status=active`；`WB-ACCEPT-001`=`completed`、`WB-ACCEPT-002`=`review`（assignee=`captain`） | `projects\workbench-acceptance\project.json`；`tasks.json`；`events.jsonl` 末行 `task.submitted @ 2026-11-23T23:27:59+08:00` | `D:\技术研发部\agent-team\projects\workbench-acceptance\artifacts\implementation.md`；`…\reports\current-progress.md`；`…\reports\what-to-do-now.md`；`…\reports\WB-ACCEPT-002-review.md`（共 13 份报告） |
| 6 | `workbench-install-052` | 在授权下把 0.5.2 候选 r3-v052b 安装进 web profile：六项备份、新路径安装、落地 25/25 复核、重启前后证据 | **阻塞中 + 验收中**：`status=active`；`V08-INSTALL-001`=`completed`、`V08-INSTALL-002`=`blocked`、`V08-FIX-001`/`V08-FIX-002`/`V08-WS-001`=`review`（3 项待审） | `projects\workbench-install-052\project.json`；`tasks.json`（含 `block_reason` 原文）；`events.jsonl` 末行 `task.submitted @ 2026-11-23T13:40:41+08:00` | `D:\技术研发部\agent-team\projects\workbench-install-052\artifacts\install-record.md`；`…\artifacts\post-restart-verification.md`；`…\artifacts\backup-20261123\`（六项备份）。`reports/` 目录存在但**0 个文件** |
| 7 | `workbench-live-readonly` | 只读核验已审定候选包在真实 DSH 环境中的安装可用性、GUI 入口与 HTTP 可观测性，不安装不改配置，如实区分已验证与未验证 | **已归档**：`status=completed`；3 个任务全部 `completed` | `projects\workbench-live-readonly\project.json`；`events.jsonl` 末行 `project.completed @ 2026-11-20T18:52:23+08:00` | `D:\技术研发部\agent-team\projects\workbench-live-readonly\reports\final.md`；`…\reports\root-directive-defects.md`；`…\artifacts\LIVE-001-evidence.json`（artifacts 共 42 项） |
| 8 | `workbench-next` | 工作台多工作区协作与 AI 辅助改进 | **进行中（当前主线）**：`status=active`；25 个任务：22 `completed`、`WB-NEXT-016`=`in_progress`（assignee=`lead`）、`WB-NEXT-017`=`pending`、`WB-NEXT-018`=`pending` | `projects\workbench-next\project.json`；`tasks.json`；`events.jsonl` 末行 `task.started @ 2026-11-26T19:46:31+08:00`（WB-NEXT-016） | `D:\技术研发部\agent-team\projects\workbench-next\reports\remaining-work\commander-supervision.md`（剩余任务调度与验收快照）；`…\reports\engineering.md`；`…\artifacts\WB-NEXT-016\`（含 rc2…rc31 多个候选目录，共 56 项 artifacts） |
| 9 | `workbench-p0` | 实施已审工作台 P0-A 只读兼容底座和 P0-B 小白概览背景草稿结构化计划；真实团队分派独审验证并记录模型能力 | **已归档**：`status=completed`；9 个任务全部 `completed` | `projects\workbench-p0\project.json`；`events.jsonl` 末行 `project.completed @ 2026-11-20T17:01:29+08:00` | `D:\技术研发部\agent-team\projects\workbench-p0\reports\final.md`；`…\artifacts\p0-architecture.md`；`…\artifacts\qa-001-summary.json`（artifacts 161 项 / reports 136 份，本工作区最大） |
| 10 | `workbench-upgrade` | 依据桌面工作台.md 完成以项目为中心的 Agent 工作台升级需求、数据模型、交互设计和渐进迁移方案；以当前真实任务验证任务分派、交付与独立审核 | **已归档**：`status=completed`；5 个任务全部 `completed` | `projects\workbench-upgrade\project.json`；`events.jsonl` 末行 `project.completed @ 2026-11-20T11:22:12+08:00` | `D:\技术研发部\agent-team\projects\workbench-upgrade\reports\final.md`；`…\artifacts\requirements.md`、`data-model.md`、`interaction.md`、`migration-and-trial.md`、`prototype.html` |
| 11 | `workbench-v06` | 补齐工作台 v0.6 数据可得性与产物证据链：宿主 Run 绑定调研、Agent 能力/负载来源调研与证据索引后端实现 | **已归档**：`status=completed`；5 个任务全部 `completed` | `projects\workbench-v06\project.json`；`events.jsonl` 末行 `project.completed @ 2026-11-20T19:13:23+08:00` | `D:\技术研发部\agent-team\projects\workbench-v06\reports\final.md`；`…\artifacts\V06-CAP-001-evidence.json`；`…\artifacts\V06-RUN-001-host-run-capability.md` |
| 12 | `workbench-v07` | 把管理命令从已接收升级为可验证结局：投递前订阅事件、按 requestId 到 turn 归因、暴露 Agent 真实模型路线，并打包 0.5.2 候选（不安装） | **已归档**：`status=completed`；4 个任务全部 `completed` | `projects\workbench-v07\project.json`；`events.jsonl` 末行 `project.completed @ 2026-11-21T00:41:56+08:00` | `D:\技术研发部\agent-team\projects\workbench-v07\reports\final.md`；`…\artifacts\V07-PKG-001-release-checklist.md`；`…\artifacts\release\` |
| 13 | `workbench-v08` | 建立组织模型底层：总指挥/项目指挥官/角色成员三层实体与显式绑定，命令按层级寻址 | **已归档**：`status=completed`；3 个任务全部 `completed` | `projects\workbench-v08\project.json`；`events.jsonl` 末行 `project.completed @ 2026-11-23T17:11:20+08:00` | `D:\技术研发部\agent-team\projects\workbench-v08\reports\final.md`；`…\artifacts\V08-ORG-001-implementation.md`、`V08-ORG-002-hardening.md`、`V08-ORG-003-dispatch.md` |
| 14 | `workbench-v09` | 按桌面方案执行阶段一：现状核验与契约冻结，产出能力矩阵、统一术语、数据权威表、范围与验收用例 | **已归档**：`status=completed`；1 个任务 `completed` | `projects\workbench-v09\project.json`；`events.jsonl` 末行 `project.completed @ 2026-11-23T17:11:21+08:00` | `D:\技术研发部\agent-team\projects\workbench-v09\reports\final.md`；`…\reports\V09-AUDIT-001-acceptance-summary.md`；`…\artifacts\V09-01-capability-matrix.md` ～ `V09-05-分歧清单.md` |
| 15 | `workbench-v10` | 按桌面方案执行阶段二：核心关联模型——建立 projectId 映射表与旧账本零变化证明，新增 Assignment/Attempt/Submission/Review 四张关联表（事务型 SQLite），幂等与修订冲突检测，旧组织/管理存储适配器只读接入；不改大页面、不启动真实 Agent | **已归档**：`status=completed`；6 个任务全部 `completed` | `projects\workbench-v10\project.json`；`events.jsonl` 末行 `project.completed @ 2026-11-24T11:12:38+08:00` | `D:\技术研发部\agent-team\projects\workbench-v10\reports\final.md`；`…\artifacts\P2-002-mapping.md`、`P2-003-store.md`、`P2-004-adapters.md`、`P2-005-acceptance.md`；`…\artifacts\stage2-candidate-2026-11-24T09-50-07-365Z\` |
| 16 | `workspace-overview` | 整理工作区 `D:\技术研发部\agent-team` 的项目全貌文档，说明这个工作区是做什么的 | **进行中（本次任务）**：`status=active`；1 个任务 `WS-OVERVIEW-20261128-AT` 提交前为 `in_progress`、提交后为 `review`（`events.jsonl` 记录 `task.submitted @ 2026-11-28T15:00:24+08:00`；本行所述为首轮提交，修订轮次会追加新事件）；本文档自身任务状态以账本为准 | `projects\workspace-overview\project.json`；`tasks.json`；`events.jsonl`（事件流，含 `task.started @ 2026-11-28T14:56:20+08:00` 与后续 `task.submitted`） | `D:\技术研发部\agent-team\projects\workspace-overview\artifacts\WORKSPACE-OVERVIEW.md`（本文）；`…\artifacts\collect\state.json`、`…\artifacts\collect\state-summary.txt`、`…\artifacts\collect\_collect_state.py`、`…\artifacts\collect\_summarize.py`。`reports/` 目录存在但 **0 个文件** |

**核对结果**：目录实际 slug 数 = **16**，本文条目数 = **16**，**一一对应，无缺项、无多列**。所有 16 个 slug 的状态均可追溯到上文「状态依据路径」列出的账本文件。

**无法核实/缺口（显式声明）**：

- `todo-api`、`ui-004`、`workbench-install-052`、`workspace-overview` 四项的 `reports/` 目录存在但**文件数为 0**，即**没有独立复审报告**（非路径拼写错误，是确实没写）。
- `todo-api` 的 `artifacts/` 同样为空目录，**无任何产物**，因此除目标文本外无可引用的执行证据。
- `workbench-install-052` 的三个 `review` 态任务（V08-FIX-001/002、V08-WS-001）的**审核结论存于 `tasks.json` 的 `review` 字段**（`agent_team.py:417` 写入 `review` + `review_history`），不在 `reports/` 目录中；本文不复制其结论原文，仅记录状态。

---

## 3. 账本与证据位置

### 3.1 项目级账本（每个 slug 一套，根路径 `D:\技术研发部\agent-team\projects\<slug>\`）

| 文件 | 内容 | 写入者 |
|---|---|---|
| `project.json` | `slug` / `goal` / `status` / `created_at`（完成后追加 `completed_at`） | `agent_team.py:474` |
| `tasks.json` | 任务数组：id/title/team/role/status/depends_on/acceptance_criteria/artifacts/review/review_history | `agent_team.py:387`、`417` |
| `goal.md` | 项目目标原文（本文第 2 节「目标」列即取自此） | 人工 |
| `events.jsonl` | 追加式事件流，每行一条 `{at, type, task_id, detail}` | `agent_team.py:108-110` |
| `decisions.json` | 决策记录 | 人工 / CLI |
| `reports/` | 团队报告与最终报告 `final.md`（`finish-project` 自动生成） | `agent_team.py:472` |
| `artifacts/` | 任务产物（`artifact_path()` 强制必须是**项目内相对路径且文件已存在**，见 `agent_team.py:119-126`） | Worker |
| `.agent-team.lock` | 项目级跨进程独占锁文件（见 3.3） | CLI |

**CLI 状态口径**（`protocols/task-status.md:16-23`，与 `agent_team.py:20` 的 `VALID_STATUSES` 一致）：
`pending`（等依赖或等派工） / `in_progress`（已被认领） / `blocked`（需返工或外部输入） / `review`（已提交待独立审核） / `completed`（验收标准已核对并通过审核） / `cancelled`（Commander 显式终止）。

### 3.2 工作区根级数据落盘（插件侧，与 CLI 账本分属两套）

| 目录（绝对路径） | 内容 | 依据 |
|---|---|---|
| `D:\技术研发部\agent-team\.agent-team-manager\` | `management.json`（管理/用户验收记录）、`outcomes.json`（结局证据）、`org.json`、`workspace.json`、`workspaces.json`、`ai-draft.sqlite3` 等 | `README.md:209-215`；实测目录存在（2026-11-28） |
| `D:\技术研发部\agent-team\.agent-team-session-roots\` | `roots.sqlite3`：根会话绑定与代际 | `README.md:213` |
| `D:\技术研发部\agent-team\.agent-team-command-messages\` | `messages.sqlite3`：指挥消息、回合、审核 | `README.md:214` |
| `D:\技术研发部\agent-team\.agent-team-model-dispatch\` | `dispatch.sqlite3`：模型分派预览与回执 | `README.md:215` |
| `D:\技术研发部\agent-team\.agent-team-workbench-p0\` | `p0.sqlite3`：项目准备的本地计划 | `README.md:216` |

> 这些目录**不在 `projects/` 下**，也**不由 CLI 账本写入**；`workbench-acceptance` 报告明确警告不要手改 `.agent-team-manager\management.json`（该文件在跨进程加锁下写入，手改会绕过确认框、指纹核对与幂等检查）——见 `D:\技术研发部\agent-team\projects\workbench-acceptance\reports\what-to-do-now.md:105-113`。

### 3.3 `.agent-team.lock` 的真实作用（据 `agent_team.py` 实现，非推测）

实现在 `D:\技术研发部\agent-team\agent_team.py:55-105` 的 `project_lock(project, timeout=15.0, create=False)` 上下文管理器，完整行为如下：

1. **锁文件路径**：`<项目目录>/.agent-team.lock`（`agent_team.py:73`）。
2. **默认不创建目录**：`create=False`（默认）时，若项目目录不存在直接 `raise ValueError(f"项目不存在: {project.name}")`（`agent_team.py:76-77`）。注释说明历史原因——过去加锁会 `mkdir` 把一个只含 `.agent-team.lock` 的空目录实体化，后续 p0 读取会把它当成半初始化项目并误报 `SOURCE_INVALID`（`agent_team.py:59-67`）。`create=True` 只留给唯一合法的初始化者 `cmd_create_project`（`agent_team.py:74-75`、注释 `agent_team.py:69-71`）。
3. **加锁方式**：Windows 走 `msvcrt.locking(fd, LK_NBLCK, 1)`（若文件长度为 0 则先写入一个字节 `b"0"` 再锁），POSIX 走 `fcntl.flock(fd, LOCK_EX | LOCK_NB)`（`agent_team.py:83-91`）。
4. **等待与超时**：非阻塞获取失败则 `sleep(0.05)` 重试，直到 15 秒截止；超时抛 `ValueError("等待项目锁超时；请确认没有卡住的 DSH Agent 正在更新此项目")`（`agent_team.py:79-96`）。
5. **释放**：`finally` 中解锁（`LK_UNLCK` / `LOCK_UN`）（`agent_team.py:99-105`）。
6. **实际生效范围**：`main()` 对**除 `init` / `create-project` 外的所有子命令**都用 `with project_lock(project):` 包住执行；且加锁前先要求 `project.json` 必须是文件，否则报「项目不存在或缺少 project.json」——注释指出这是为了防止「仅有一个残留 `.agent-team.lock` 的目录」被误当成项目而把锁写进不属于它的目录（`agent_team.py:522-532`）。

**结论**：`.agent-team.lock` 是**同机跨进程的文件级互斥锁**，用于串行化「读—改—写」账本，避免多个 Agent 并行写同一项目时互相覆盖（`README.md:148`：「所有读改写走项目级跨进程锁，多个 Agent 并行时状态不会互相覆盖」）。它**不是**安全边界、**不是**文件隔离、**不保护** `projects/` 之外的源码改动——`AGENTS.md` 明确「CLI project locks serialize state updates; they do not isolate source file edits」，因此并发改同一批源码文件仍须靠任务拆分与串行化。

---

## 4. 当前有效入口与约定

### 4.1 四者关系

```
team.cmd ──(Windows 启动器，找到 DSH 自带 Python)──> agent_team.py ──> projects/<slug>/ 账本
   │                                                      │
   │                                                      └──> protocols/agent-rules.md（规则）+ protocols/task-status.md（状态口径）
   │                                                      └──> teams/teams.yaml（产品/工程/测试三团队定义）
   └── AGENTS.md（Commander 操作约定：先读 README.md 与 protocols/agent-rules.md，再按 CLI 流程走）
```

- **`team.cmd`**（`D:\技术研发部\agent-team\team.cmd`，22 行）：纯启动器。它按序寻找 Python：①环境变量 `AGENT_TEAM_PYTHON`；②`%LocalAppData%\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe`（DSH 自带 runtime）；③`py -3`；④`python`。都不可用则打印「Python 3.10+ not found」并 `exit /b 2`。执行时统一带 `-X utf8` 并设 `PYTHONUTF8=1`。**不要依赖系统 `python` 别名**（`AGENTS.md`「Entry point」；`README.md:135`）。
- **`agent_team.py`**（`D:\技术研发部\agent-team\agent_team.py`，538 行，零依赖）：账本 CLI。14 个子命令：`init` / `create-project` / `add-task` / `seed-demo` / `list-tasks` / `status` / `ready` / `start-task` / `block-task` / `complete-task` / `review-task` / `report` / `finish-project` / `prompt`（`agent_team.py:497-513`）。`prompt` 负责按角色生成提示词：`commander` / `team-lead` / `worker` / `reviewer`。
- **`AGENTS.md`**（`D:\技术研发部\agent-team\AGENTS.md`）：Commander 的**操作约定**，规定「read README.md and protocols/agent-rules.md first」、`create-project` 选 slug、`add-task` 必须先建依赖、Commander 直接创建所有 Lead/Worker/Reviewer 会话（当前运行时只有一层子会话深度）、跨团队通信经 Commander 路由。
- **`protocols/agent-rules.md`**（`D:\技术研发部\agent-team\protocols\agent-rules.md`）：**行为规范**。层级（Commander→Team Lead→Worker/Reviewer，账本是唯一真值）、10 条必做行为（读目标与账本再动手、`start-task` 认领、依赖未完成不得开工、产物写项目目录并提交路径、提交后必须交独立审核、拒绝后回到 blocked 并记录可执行反馈、**不得声称未曾实际产生的测试/工具调用/产物**、阻塞上报 Commander、prompt 保持精简、全部任务完成且 QA 证据核对后才可宣告完成），以及 DSH 委派契约（建子 Agent 时须附角色提示词 + 具体任务 + 文件 + 产物路径 + 验收标准 + 早报阻塞）。

### 4.2 正确启动顺序（先读哪些、命令怎么走、什么算完成）

**第 0 步 · 先读**（顺序不可跳）：
1. `D:\技术研发部\agent-team\README.md`（§1 边界、§4 状态口径、§5 快速开始）
2. `D:\技术研发部\agent-team\protocols\agent-rules.md`（行为规范）
3. `D:\技术研发部\agent-team\AGENTS.md`（Commander 约定）
4. 目标项目的 `projects\<slug>\goal.md` + `tasks.json`

**第 1 步 · 建项目与任务**（`AGENTS.md` Commander execution 1–3）：
```bat
.\team.cmd create-project "<用户目标原文>" --slug <小写短slug>
.\team.cmd prompt commander <slug>          :: 生成指挥提示词
.\team.cmd add-task <slug> <ID> "<标题>" --team <team> --role <role> --acceptance "<判据1>|<判据2>" [--depends-on <ID>,<ID>]
```
依赖必须**先存在**再声明（`AGENTS.md` 第 3 条）。

**第 2 步 · 选可开工任务**：`.\team.cmd ready <slug> [--team <team>]`——只返回 `pending`/`blocked` 且依赖全部 `completed` 的任务（`agent_team.py:436`）。

**第 3 步 · 认领**：`.\team.cmd start-task <slug> <TASK-ID> --assignee <你的角色名>`。**只能从 `pending`/`blocked` 启动**（`agent_team.py:383`），且依赖必须全部 `completed`（`agent_team.py:384`）。认领时清空 `review` 与 `block_reason`（`agent_team.py:387`）。

**第 4 步 · 执行并提交**：
```bat
.\team.cmd complete-task <slug> <TASK-ID> --summary "<结果摘要>" --artifact artifacts/<相对路径> --needs-review
```
`--artifact` 必须是**项目内相对路径且文件已存在**（`agent_team.py:119-126`），可重复传。

**第 5 步 · 独立审核**（由 Reviewer 或 Team Lead 执行，不是执行者自审）：
```bat
.\team.cmd review-task <slug> <TASK-ID> --approve --reviewer <审核员> --feedback "<证据齐全的具体反馈>"
```
`--approve` → 任务转 `completed`；`--reject` → 转 `blocked` 并把反馈留在 `review_history`（`agent_team.py:417`）。

**第 6 步 · 收尾**：
```bat
.\team.cmd report <slug> <team> --summary "<团队摘要>"
.\team.cmd finish-project <slug> --summary "<最终摘要>"
```
`finish-project` 的**全部前置校验**（`agent_team.py:465-473`）：全部任务 `completed` → 每任务有 `review.approved` → 每任务有 `artifacts` → 每个 artifact 路径实际存在 → 摘要非空。全部通过才写 `reports/final.md`、把 `project.json.status` 置 `completed`、追加 `project.completed` 事件。

### 4.3 「什么算完成」（三重判据，不是一句「做完了」）

依据 `protocols/task-status.md:25` 原文：**A task is not complete because an agent says it is complete.** 完整判据为：

1. **账本里是 `completed`**（不是 `review`，不是 `in_progress`）；
2. **必需产物真实存在**（`artifacts/` 下有文件，路径可打开）；
3. **需要审核处已记录审核证据**（`review.approved` 与 `review_history`）。

项目级完成 = 上三条对**每个**任务成立 + `finish-project` 通过全部校验。
补充：`protocols/agent-rules.md:22`「Commander declares project completion only after all required tasks are completed and QA evidence is checked.」

---

## 5. 已知限制与未决项

> 本节**只引用已有报告/缺陷清单的原文结论**，不新造判断；每条给出可点开的来源路径。

### 5.1 团队指挥台缺陷清单（`D:\技术研发部\agent-team\团队指挥台缺陷清单-0.6.0-cockpit.3.md`，取证时间 2026-11-26，取证对象为实装插件 0.6.0-cockpit.3）

**分级原文摘要（§零）**：P0 阻断 2 条（D-01、D-02）／P1 严重 4 条（D-03～D-06）／P2 中等 5 条（D-07～D-11）／P3 轻微 3 条（D-12～D-14）。

**原文「最关键的三条」**：
1. **D-01**：顶级会话链路从未真正跑通——`roots.sqlite3` 中 `bindings = 0`，唯一一条操作卡在 `state=unknown`。整套跨工作区指挥能力实际不可用。
2. **D-02**：模型侧只能建「指挥」，不能建「成员」——`slot` 枚举里没有成员角色，且没有「一步建员」组合动作。
3. **D-06**：三条「向成员发消息」通道语义不一致，且只有一条对模型开放。

**原文「共同根因」（§六）**：v0.5.8 引入的 session-link（顶级会话指挥）链路是**按「人操作 UI」设计的**，模型侧只暴露了原语（ensure/bind/send），没有暴露**组合动作**。v0.6 cockpit 又继续深化 UI 而未补模型侧。

**原文「未取证事项（本文未做断言）」（§八）**，6 条：①`state=unknown` 的具体 error code/message 未读取；②`templates/` 是否被 `src/` 运行时代码引用未确认；③`relation-store.js`（85KB）/ `loop-store.js`（42KB）/ `project-identity.js`（55KB）三个大模块内部缺陷未审；④`p0-store.py`（48KB Python 账本）内部缺陷未审；⑤GUI 实际渲染与点击发送/中断的端到端行为未在已登录 GUI 中验证；⑥实装插件与源码的**逐文件** sha256 一致性未逐文件比对。

### 5.2 版本口径冲突（必须知道，否则会拿旧结论否定新代码）

- 缺陷清单针对 **0.6.0-cockpit.3**，取证时间 **2026-11-26**（文件头「取证时间/取证对象/对照源码」段）。
- 但 `D:\技术研发部\agent-team\README.md:6-11` 记：源码版本 **`0.7.0-rc.32`**（以 `plugin/dsh-agent-team/package.json` 为准，**重新验收中**）、装盘版本 **`0.7.0-rc.20`** 已于 2026-11-27 17:04 装入 web profile（63 个文件与 tgz 逐字节一致）但**待重启宿主加载**、**发布状态：未发布**。
- **结论**：缺陷清单的结论**不自动适用于 0.7.0-rc.x**；引用时须带上版本与取证日期。**未决**：0.7.0-rc.32 的重新验收结论尚未产出（README §8 列出的现场验收卡尚未完成）。

### 5.3 `session-link-review` 最终报告必须随结论转达的保留（`D:\技术研发部\agent-team\projects\session-link-review\reports\final.md`，2026-11-28T14:55:19+08:00）

原文四条保留：
> ①运行期实际加载的插件版本=**未核实**（HTTP 401 门禁无版本查询通道），不得写"实测运行版本=0.7.0-rc.X"；
> ②SESS-008 **不得表述为"双向闭环通过"**，execution_state=unknown、reply 行 response_state=pending、A 未做插件级正式回复；
> ③重启证据**只取 06:10:58Z/14:10:58 本地那一次**，当日 16 次宿主启动属应用级 reload（他因）；
> ④AC4 进程数 7 为**瞬时采样**，稳定可复现的是监听 PID 757080@16:15:16。

该报告同时给出下一步建议：冻结 plugin 工作树并发改动后重跑一次装载验证，按冻结后的版本号重出候选包。

### 5.4 `workbench-acceptance` 报告的业务侧未决（`D:\技术研发部\agent-team\projects\workbench-acceptance\reports\`）

- `current-progress.md` 原文：「**六个阶段里，阶段一、二有实物交付，阶段三在做，阶段四到六没开始；48 个任务里 39 个已完成，但你的业务验收只覆盖了 1 个（2.6%）。**」
- `what-to-do-now.md` 原文：横跨 11 个历史项目的 39 项「审核已通过」成果**从没有人做过业务验收**；「哪些历史成果还算数、哪些可以归档（标 archived/excluded，不删），只有业务负责人知道」；**未决的界面问题**：宿主偏好 `{"mode":"model"}` 使打开停在「模型分派」页，而验收入口只在「当前项目」视图里，「从模型分派看，没有任何提示说有 39 项在等你」。
- 同一报告第五部分原文：「**本会话没有浏览器控制工具，所以真实浏览器里的渲染我无法验证。**」——已验证的是宿主加载 0.5.7、能力表含 `task-acceptance`、投影正确、39 项算得出来、5 个产物核实通过、六种拒绝的原文、写入闸门、幂等冲突、错误行不污染其它项目、验收存储写入与清空；**未验证**的是横幅实际观感、按钮手感、抽屉排版、点「接受」后的界面确切变化。
- **操作禁令（原文）**：不要手动编辑 `.agent-team-manager\management.json`（绕过了确认框、指纹核对、幂等检查）；不要动 `projects\<slug>\tasks.json`（那是账本，插件不写它，你也别写）。

### 5.5 `workbench-install-052` 的阻塞原因（账本原文，`tasks.json` → `V08-INSTALL-002.block_reason`）

> 验收第 2、3 条（command-outcome 的 subscription.available / stats.claimedEvents 实测、GUI 只读观测）位于 owner 鉴权之后，本会话无 owner 凭据，匿名请求一律 401，无法在机器侧完成；需界面侧观察或改验收口径。已完成的第 1 条（重启后 25/25）见 `post-restart-verification.md`。

同项目另有 3 个任务处于 `review`（V08-FIX-001 / V08-FIX-002 / V08-WS-001），即**三个发布号（0.5.3 / 0.5.5 / 0.5.6）的修复任务已交付待审**，审核结论存于 `tasks.json` 的 `review` 字段。

### 5.6 `workbench-next` 当前未决（`D:\技术研发部\agent-team\projects\workbench-next\`）

- 账本：`WB-NEXT-016`（冻结候选并执行真实 DSH 多工作区现场验收）=`in_progress`，`WB-NEXT-017`（独立复核最终候选与证据）=`pending`，`WB-NEXT-018`（打包发布与回退演练）=`pending`。
- `reports\engineering.md` 摘要原文：「整体 workbench-next 仍 **active**，真实宿主/模型/GUI 与主线发布**未验**。」；同一报告多处标注「仅源码交付，不代表真实 DSH 模型/GUI/装盘验收」「未部署/未真实模型/未GUI」。
- `reports\remaining-work\commander-supervision.md`（2026-11-26 快照）原文记录：「新 CUA 通道已能读取 DSH 窗口与 AX；进入插件页时检测物理 Escape，执行者立即停止全部桌面控制……本轮后续不再发桌面输入，代码和隔离测试继续，**016 尚未启动**。」以及「另纯 Node 多进程复现 Windows 锁 wx 暂态 EPERM……不删除或抢占别人的锁」「中文短 TMP 的 rmSync 成功却不删也由纯 Node 双盘独立复现，单列当前环境限制」。

### 5.7 仓库级验证现状与承诺边界（`D:\技术研发部\agent-team\README.md`）

- **§8 验证现状**：插件 JS 用例 789 例，**787 通过 / 1 跳过 / 1 失败**；唯一失败 `test/host.test.js`——「已装 profile 里 `@deepseek-ai/schemastery` 是空目录（环境缺依赖），与代码无关」；客户端打包 `node scripts/build.mjs` 连跑两次 SHA256 一致（`822e314b…`）。原文同时指出：「仍缺的真实证据：同一候选包在真实 DSH 上的安装/加载、模型与跨区闭环、重启、原生 200% 缩放与系统弹层，须按现场验收卡现场采证，**自动化测试替代不了**。」
- **§9 边界与不承诺**（7 条原文）：不是后台调度器；不是安全边界；不伪造模型调用；不自动重发（`unknown` 只按原 ID 查证）；没有跨库 exactly-once；**不猜**（缺事件、缺身份、缺来源一律显示未知，没有来源的数量不显示为 `0`，也不给项目打综合健康分）；不改宿主。
- **§4 状态口径**：「缺来源就写「未知」，不换算成零、不换算成成功。」

### 5.8 本次文档自身的未决项（UNKNOWN）

- `ui-004` 的 `UI-004-IMPL`（`in_progress`）与 `UI-005-IMPL`（`pending`）**没有独立复审报告**（`reports/` 为空目录），因此其**验收结论 UNKNOWN**，只知状态。
- `todo-api` 除目标文本外**无任何产物或报告**，其**可交付性 UNKNOWN**；是否仍需交付、如何归属（seed-demo 模板 vs 真实需求）需项目指挥官裁定。
- `workbench-next` 的 `WB-NEXT-016` 现场验收结论**尚未产出**，`WB-NEXT-016-rc31` 之后的最终候选版本号与现场证据 UNKNOWN。
- 全工作区**没有一份统一的「哪些历史成果已归档」决定**（5.4 原文：39 项待决定，只覆盖了 1 项），故第 2 节中「已归档」一词**仅指 CLI 的 `finish-project` 状态**，不代表业务归档裁定。

---

## 附：本文取证方法与自检

| 动作 | 落点 |
|---|---|
| 枚举 `projects/` 并逐个读账本 | `projects\workspace-overview\artifacts\collect\state.json`、`state-summary.txt`（采集脚本 `_collect_state.py` / `_summarize.py`） |
| 独立复核枚举结果 | 2026-11-28 重新枚举 → 16 个 slug，与采集快照「slug 数: 16」一致；`session-link-review` 状态因时序差已更新（见第 2 节说明） |
| 锁语义 | 读 `D:\技术研发部\agent-team\agent_team.py:55-105`、`:119-126`、`:366-474`、`:482-513`、`:522-532` 源码 |
| CLI 启动链 | 读 `D:\技术研发部\agent-team\team.cmd` 全文（22 行） |
| 协作规范 | 读 `D:\技术研发部\agent-team\protocols\agent-rules.md`（26 行）、`protocols\task-status.md`（25 行）、`AGENTS.md`（25 行）、`README.md`（291 行） |
| 缺陷与未决 | 读 `团队指挥台缺陷清单-0.6.0-cockpit.3.md`（506 行，§零/§六/§八）、`projects\session-link-review\reports\final.md`、`projects\workbench-acceptance\reports\current-progress.md` 与 `what-to-do-now.md`、`projects\workbench-next\reports\engineering.md` 与 `reports\remaining-work\commander-supervision.md`、`projects\workbench-install-052\artifacts\install-record.md`、`projects\team-smoke\reports\final.md` |

**未修改**：`projects/` 下任何其他 slug 的文件、任何账本文件、任何插件源码。所有新增内容只写在 `projects\workspace-overview\artifacts\` 之下。
