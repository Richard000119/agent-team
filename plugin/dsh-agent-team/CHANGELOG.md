# 变更记录 · dsh-agent-team

## 0.7.20 — 2026-12-01

- **共享项目任务板与阶段进展追踪**（`agent_team.py`、`templates/tracker/agent_team.py`、`src/bridge.py`、`src/project-board.js`、`src/session-link-tools.js`、`src/session-link-runtime.js`、`src/batch-service.js`、`src/index.js`、`src/client.js`）：
  - 账本新增 `progress-task`（记录 `stage` / `progress_note` / `progress_percent` / `progress_updated_at` / `progress_by` / 最近 20 条 `progress_history` 与中间产物）及 `board [--json]` 命令，完全向后兼容旧 `tasks.json`；同步开放 `bridge.py` 与 `/api/agent-team` 的 `project-board` / `task-progress` 接口。
  - 新增 4 个 Agent 工具（工具总数 `16 → 20`）：`project_board_read`（工作区内项目指挥与所有绑定角色只读共享项目任务板，跨区严拒 `403 WORKSPACE_FORBIDDEN`）、`task_progress_update`（角色实时上报阶段进展）、`batch_list_read` / `batch_board_read`（并向本工作区绑定角色 `role:*` 开放 `scope: 'workspace-role'` 只读可见）。
  - 首页「项目任务板 · 实时进展」、任务看板卡片/依赖树与任务详情抽屉直接展示阶段徽标、完成度、最新进展、阶段时间线与关联会话实时工具调用（`latestTool`），支持在抽屉内直接补充阶段进展；无账本任务但有活跃会话时给出明确引导提示。
- **忙碌指挥官回执合并与过时快照派发拦截，减少无效 Token 消耗**（`src/relay-coordinator.js`、`src/project-board.js`、`src/task-dispatch-service.js`、`src/index.js`）：
  - 下游角色回合结束时若指挥官正在执行回合（`running`），回执先暂存为 `deferred` 而非直接将 `t0` 静态文本塞进 `next-turn` 队列；待指挥官 `turn/end` 时自动合并为 1 条回执并附带**投递时刻最新任务板快照（含 `boardRevision`）**。
  - 指挥官回合中若存在未读暂存回执却尝试 `task_dispatch`，在落盘与唤醒下游前直接返回 `409 UNREAD_RELAYS_PENDING` 并将最新回执与快照内联交回（不再重复排队唤醒下一轮）。
  - `project_board_read` 返回 16 位确定性 `boardRevision` 与 `pendingRelays`；`task_dispatch` 支持可选 `expectedBoardRevision` 乐观锁（过期返回 `409 BOARD_SNAPSHOT_STALE`）并在 Agent 会话侧自动拦截对已 `completed` / `cancelled` 任务的重复派发（`409 TASK_ALREADY_COMPLETED` / `TASK_CANCELLED`）。

## 0.7.19 — 2026-12-01

- **禁止指挥层 `sleep` / `Start-Sleep` 轮询导致 `next-turn` 消息堵塞自锁**（`src/identity-prompts.js`、`templates/prompts/identity-descriptors.md`、`protocols/agent-rules.md`）：
  - 在 `project-commander` 与 `overall-commander` 身份提示词、工作区模板及协作协议中明文禁止使用 `sleep` / `Start-Sleep` 空等轮询下游产物或会话状态，避免占住当前回合把 `[[DSH-AGENT-TEAM-RESULT]]` 自动回传与上级指令堵死在 `next-turn` 队列中；同时禁止总指挥要求下级指挥在无可立即派发工作时硬撑回合不结束。
  - 补充 `test/identity-prompts.test.js` 回归断言，保持提示词长度预算合规。

## 0.7.18 — 2026-12-01

- **修复 Windows 访问 WSL2 9P UNC 路径（`\\wsl.localhost\...` / `\\wsl$\...`）的 SQLite URI 与文件锁故障**（`src/sqlite-helper.js`、`src/identity-commit-lock.js`、`src/bridge.py`、`src/p0-store.py`、`src/model-dispatch-adapter.js`）：
  - `toSqliteFileUri()` 对 Windows UNC 路径改输出 `file://localhost//<host>/<share>/...`，修复 SQLite 拒绝非 `localhost` authority（`ERR_SQLITE_ERROR: invalid uri authority: wsl.localhost`）的问题。
  - `openSqliteWritable()` 与非 `immutable` 的 `openSqliteReadOnly()` 识别 WSL UNC 路径后自动附加 `nolock=1`，写库自动将 `WAL` 降级为 `DELETE`，避免 WSL 9P 不支持 Windows 字节区间锁导致 `database is locked` 并留下 0 字节 `dispatch.sqlite3`。
  - `bridge.py`、`p0-store.py` 与 `model-dispatch-adapter.js` 同步改用兼容 WSL UNC 的 SQLite URI 构造（`p0-store.py` 放行本地 WSL UNC，继续拒绝普通远程 SMB 共享）。
- **修复项目指挥官查询本工作区角色绑定报 `READ_FORBIDDEN (403)`**（`src/session-root-service.js`）：允许 `project-commander` 在 `session_root_inspect`（列表及按 `bindingId` 查询）中读取本工作区的 `role:*` 绑定，以便按协议复用固定岗位；跨工作区、`overall-commander` 与普通角色越权查询仍严格拒绝。

## 0.7.17 — 2026-11-30

- **流程瘦身与角色边界收紧**（`src/identity-prompts.js`、`templates/prompts/identity-descriptors.md`、`templates/tracker/agent_team.py`）：
  - 明确禁止总指挥/项目指挥代做源码与环境侦察或撰写长篇交接文档，约束单次派工正文 ≤ 1,200 字、只读分析产物 ≤ 300 行，要求派发后立即结束当前回合。
  - 优先复用固定岗位（`role:analyst/dev/qa/reviewer/audit`），禁止同任务反复新建重绑；无写冲突任务勿强绑 `depends_on`，声明依赖时必须等上游审核通过（`completed`）后再派下游。
  - 确立分级审核纪律：仅核心验收未满足、实质结论错误或缺少关键产物/证据时退回，纯格式/编号/措辞问题记非阻塞备注直接放行。
- **自动决策引擎与回传链路防隐患加固**（`src/auto-decision.js`、`src/background-sweeps.js`、`src/core.js`、`src/index.js`）：
  - `resolveDecisionTarget` 新增自定义审核槽位识别（`role:*(reviewer|audit|审核|复核|审计)`）及基于 `excludeSessionId` 的硬防自审守卫。
  - 新增 `recentAssistantText(events, 18000, 8)` 防止多轮交错回复覆盖早先 `[AUTO-DECISION-VERDICT]` 裁决。
  - 新增单会话在途审核并发上限（`maxConcurrentAuditsPerSession`，默认 `1`）、审核超时自动升级止损（`auditTimeoutMinutes`，默认 `20` 分钟）与 `state.dispatched` 200 条有界裁剪。
  - `[[DSH-AGENT-TEAM-RESULT]]` 自动回传附带错误码与 `max-tokens` / `429 RATE_LIMIT` 止损建议；后台巡检补齐 2 小时内 `callerSessionId` 丢失/失败回调的自动补发兜底。
- **账本 CLI 阻塞诊断与效率体检**（`templates/tracker/agent_team.py`）：`start-task` / `status` 直接标出 `[waiting-review-dep]` 审核依赖卡点；新增 `metrics <slug> [--json]` 统计领取/执行/等审/返工耗时、待审队列及超大文本产物告警。

## 0.7.16 — 2026-11-30

- 新增 **全自动决策闭环引擎（`src/auto-decision.js`）** 与后端接口（`auto-decision-status` / `auto-decision-config` / `auto-decision-run`）及 12 秒后台自动巡检（`src/background-sweeps.js`）：
  - **确定性预检门**：每次巡检与首页聚合（`src/overview.js`）自动核验声明产物存在性与独立审阅报告结论，为每条待审项打上真实徽章（`🟢 可通过` / `🔴 应退回` / `🟠 缺产物` / `🟡 待实测` / `🔵 待决策角色核验`）。
  - **独立决策/审计角色自动派审与结构化裁决**：对产物齐备但尚无独立结论的任务，自动派发给已绑定的 `audit` / `reviewer` / 项目指挥会话，解析标准 `[AUTO-DECISION-VERDICT]`（`APPROVE / REJECT / HOLD` + `RISK` + `REASON`）块。
  - **全自动结单、有界自动返工与下游自动唤醒**：预检或决策角色给出低/中风险 `APPROVE` 时自动执行 `review-task --approve`（强制 `reviewer !== assignee`）并唤醒指挥会话推进已解锁的下游 `ready` 任务；缺产物或 `REJECT` 时自动执行 `review-task --reject` 并派发返工指令（默认上限 `maxAutoRework = 2`，超次自动升级给人工，绝不死循环）；真机/实测要求（`HOLD`）或高风险（`HIGH`）绝不盲目放行，直接升级首页「待你决定」。
- 首页「快捷处置与任务拉起中心」与「待你决定」新增 **🤖 全自动决策闭环控制条**（一键开启/暂停全自动、立即巡检并结单、策略勾选、最大自动返工次数设置、最近决策审计日志以及单任务「🤖 自动核验裁决」按钮）。

## 0.7.15 — 2026-11-30

- 打通「待你决定 / 快捷处置中心 / 任务详情抽屉」中的真实账本技术审核结单（`review-task --approve` / `--reject`）：提交「审核通过（结单）」直接将 `tasks.json` 状态更新为 `completed` 并立即移出「待你决定」，提交「退回返工」将状态置为 `blocked`，与仅记录个人意向的「用户验收」明确区分；审核前展示声明产物清单并校验审核人不得与执行者同名。
- 修复从「待你决定」事项详情弹窗点击「进入任务分组核验原文」时原弹窗未关闭（缺少 `setModal(null)`）导致返回首页后旧弹窗残留的 Bug。

## 0.7.14 — 2026-11-30

- 修复点击「批量换模型 / 快捷换模型」时因宿主 `model-catalog` 返回的 `efforts` 为 `{ id, name }` 对象而非字符串导致 React #31 渲染崩溃（显示「工作台加载失败」）的问题；归一化处理 `efforts` / `reasoning.efforts` / `reasoningEfforts` 并在换模型弹框外层增加 `SafePane` 错误边界保护，同时修复从首页打开时异步加载 `rootBindings` 后自动全选已绑定会话。

## 0.7.13 — 2026-11-30

- 统一 4 平级主视图顶栏导航：`[首页 | 任务看板 | 成员拓扑 | 档案]` 覆盖首页、任务看板与工具弹窗，减少多层弹窗来回跳转。
- 新增「快捷处置与任务拉起中心」（`src/recovery-center-panel.js`）：首页顶部一屏聚合全部工作区/当前工作区的「需介入（阻塞/退回返工/停滞进行中/疑似 Plan 额度或限流报错）」「待审核」「进行中」「待拉起（依赖就绪）」队列；卡片就地提供 `[一键拉起续跑]`、`[标为阻塞转交]`（直接执行 `block-task`）、`[快捷换模型]`、`[任务详情]`、`[↗ 原生对话]`。
- 新增「快捷/批量换模型」（`BatchModelSwitchModal`）：应对 Plan 额度用尽场景，在首页、任务看板顶栏、任务详情抽屉与成员拓扑选中节点均可一键触发，复用宿主 `model-catalog` + `session-root-model-repair` 逐会话切换备用模型，切完可直接点 `[立即拉起该任务续跑]`。
- 任务看板内下发/抽屉不再退出看板：任务详情抽屉、下发任务弹框与换模型弹框直接在任务看板顶层叠加渲染，关闭后保持停留在当前任务看板与分组上下文；任务详情抽屉内同步补齐 `[标为阻塞（转交/重开）]` 与 `[快捷换模型]`。

## 0.7.12 — 2026-11-30

- 修复 Windows 访问 WSL2 9P 路径（`\\wsl.localhost\...`）时项目锁误报「等待项目锁超时」：`agent_team.py`（及模板 `templates/tracker/agent_team.py`）区分锁竞争与文件系统不支持字节范围锁（`EINVAL`/`ENOSYS`/`EOPNOTSUPP`/`ENOTSUP`），自动降级为原子 `O_CREAT | O_EXCL` 锁文件（`.agent-team.lock.excl`，含死进程/孤儿锁恢复与 token 释放校验）；`src/bridge.py` 与 `src/p0-read.py` 为存量未升级工作区注入兼容锁。
- 修复多工作区模式（`multiWorkspaceLedger`）下目录接口 `workspacesList()` 仅把主控根目录标为 `tracker: true`、导致其他已启用协作的工作区误显「此工作区未启用任务账本」且禁用新建/写入的问题。
- 优化任务看板侧栏会话文案与过滤：将易歧义的「其他工作区会话」更名为「本工作区未绑定会话」并附带说明，同时过滤已有有效绑定的会话以消除加载期闪烁。
- 新增并加固「账本自动同步与宿主唤醒」（`src/ledger-sync-wake.js`、配置 `ledgerSync.enabled`/`ledgerSync.wake`、恢复接口 `ledger-wake-recover`）及同步脚本（`tools/session-link-sync-board.mjs`、`tools/check-resume.ps1`）：解耦 `board.json.lock` 与异步宿主投递 RPC、先做路径越界校验再读文件、干净跳过无看板工作区、补齐基线后新增任务唤醒与结构化唤醒正文、修复恢复目标 JSON 键序误判 `BINDING_STALE` 及关闭状态下 `running` 状态位，并同步更新契约与样式回归守卫测试。

## 0.7.11 — 2026-11-29

- 大幅精简身份与边界提示词（`src/identity-prompts.js` 压缩约 65%，仅保留核心角色边界、顶级角色派工流程与自动回传契约），降低上下文占用与 Token 消耗。
- 取消重复注入身份头：`src/task-dispatch-service.js` 仅在向某个 `(sessionId, slot)` **首次**下发时附带 `[[DSH-AGENT-TEAM-IDENTITY]]`，同一会话与角色的后续指令直接投递纯任务正文，不再重复发送身份说明。

## 0.7.10 — 2026-11-29

- 面向决策者的三层渐进披露改造（降噪防干扰）：
  - 新增无幻觉摘要提取器 `decisionDigest`：自动剥离 `[[DSH-AGENT-TEAM-IDENTITY]]` / `[[DSH-AGENT-TEAM-RESULT]]` 系统协议前缀，优先提取正文中的 `【结论】`、`【阻塞/决策】`、`【证据】` 段落，无结构化标记时安全截断为精简预览。
  - **项目概览（`renderObserve`）**：会话卡片默认只展示 2–3 行决策摘要与阻塞徽章，长回复原文收敛进默认折叠的「展开最新回复全文」。
  - **执行详情（`ExecutionDetail`）**：顶部新增「决策摘要」卡，高亮结论、阻塞与证据；「过程事件与工具调用链」默认折叠，排查时再展开。
  - **全部会话弹框 & 团队实时板**：单行仅显角色与精简进展；全部会话弹框将「已绑定协作角色」置顶展示，未绑定/历史会话折叠至「其他会话」。
  - **下发记录详情（`DispatchRecord`）**：超过 4 行或 240 字的已下发正文默认显示预览，完整正文放入「展开完整下发正文」折叠区。

## 0.7.9 — 2026-11-29

- 修复 `session_root_bind` 工具参数 schema 错误：将 `deliverIdentity` 从 `string` 修正为 `boolean`，解决项目指挥官绑定顶级角色会话时传入 `deliverIdentity: true` 报 `Error: invalid arguments: "deliverIdentity" must be a string` 的问题。
- 升级「批次看板」一致性与可视化展示：顶部同步展示当前工作区正在执行的任务分组（实时账本进度条与状态分布）；批次列表默认将「进行中」批次排在「已关闭」之前，若选中历史已关闭批次而工作区仍有活跃任务分组时显式告警，避免误判已完成；每个目标卡片新增 6 步可视化进度条（`派发 → 接单 → 提交 → 审核 → 回报 → 关批`）并标注关联项目 slug。

## 0.7.8 — 2026-11-29

- 修复执行详情面板（`ExecutionDetail`）每次刷新重复追加「只观察已载入会话的自身事件，不加载冷会话 / 没有任务/Run 绑定，不从文本推断规划、测试或审核阶段」的问题：分离 `limitations` 与 `recent` 列表容器及 React key 前缀（`lim-*` / `evt-*`）并对 `limitations` 去重；限制事件输出 `<pre>` 最大高度与自动换行，避免长内容撑爆弹框。
- 修复 Windows 下中文输出乱码：`agent_team.py`（及插件内置模板 `templates/tracker/agent_team.py`）、`src/bridge.py` 强制 `sys.stdin/stdout/stderr` 以 UTF-8 重配置，`team.cmd` 补充 `PYTHONIOENCODING=utf-8`；对历史已落盘的非 UTF-8 替换字符（`\uFFFD`）在执行详情中标注来源提示。

## 0.7.7 — 2026-11-29

- 修复任务看板「成员拓扑图」在仅有顶级角色绑定会话（`role:*`）、无子会话（`members.length === 0`）时误显示「未发现成员」而不渲染拓扑树的问题；支持点击顶级角色节点查看会话 ID 并跳转原生聊天窗口。
- 修复任务看板「批次看板」请求 `batch-board` / `batch-artifacts` / `batch-close` 时多余携带 `workspaceId` 触发 `UNKNOWN_FIELD` 报错的问题。
- 优化「批量设置」中「关闭选中的 N 个目录协作」按钮视觉区分（红色警示样式 `atw-danger`）与折叠标题说明。

## 0.7.6 — 2026-11-29

- 强化项目指挥与总指挥身份契约：明确要求项目指挥官通过 `session_root_inspect` / `session_root_ensure` / `session_root_bind(slot:"role:<key>")` / `task_dispatch` 创建并派发顶级角色执行会话，禁止用匿名子会话或文本标签替代顶级角色会话。
- 下游执行结果自动回传：派发登记持久化上游 `callerSessionId` 与 `targetSlot`，下游回合结束（`turn/end`）时自动提取最终回复摘要，以 `[[DSH-AGENT-TEAM-RESULT]]` 结构化消息幂等回传给上游项目指挥官或总指挥官，并在下发追踪中展示回传状态与摘要预览。
- 成员拓扑图修复：`collab-status` 返回各工作区 `role:*` 顶级绑定，成员拓扑正确展示 `parentId=null` 的顶级角色执行会话；全局视角下不再将总指挥重复展示在第二层。
- 支持关闭团队协作：新增可逆的 `workspace-disable` 与批量 `workspaces-disable` 接口及工作区状态/批量设置页面操作入口，关闭仅移除启用标记并原位保留 `projects/*` 账本与历史数据。
- 新增执行进度总览：指挥舱首页新增「执行进度总览」面板，任务看板顶部新增总体进度条与状态分布，一屏掌握总体完成度、各项目进度与推进中/待审核/阻塞任务详情。

## 0.7.5 — 2026-11-29

- 自上而下三层 XMind 组织架构图：将成员拓扑图（顶层「成员拓扑」主视图与任务看板「Agent 团队 / 成员拓扑图」）重构为自上而下的组织架构布局——第 1 行全局总指挥（顶部居中）→ 第 2 行各工作区项目指挥（横向展开）→ 第 3 行各项目下的有身份执行角色/成员（横向展开）；改为顶部色条卡片与卡片正下方圆形折叠/展开钮，修复通用按钮样式覆盖顶部色条与折叠钮高度的问题。
- 清洗成员拓扑卡片副标题：自动过滤 `[[DSH-AGENT-TEAM-IDENTITY]]` 原始身份前缀，全局总指挥与项目指挥卡片分别展示「全局统筹指挥站」或工作区路径（保留人工自定义标题）。
- 创建/绑定指挥支持切换目标工作区：在「选择角色与会话」表单新增「目标工作区」下拉选择器，仅展示已启用协作目录（并提示隐藏的未启用目录数），切换时自动加载目标目录的根会话、模型与绑定快照并保留已选角色（项目指挥 / 总指挥）与操作模式（新建 / 核对）；「指挥站与工作区的指挥」弹窗亦为各已启用工作区提供直达「创建/更换项目指挥」入口。

## 0.7.4 — 2026-11-29

- 全工作台主视图切换：在首页、成员拓扑、档案、任务看板与工具弹窗顶栏均提供统一的 `[首页 | 成员拓扑]` 切换入口。
- 强身份 XMind 成员拓扑图：新增 `src/topology-panel.js` 与 `buildIdentifiedOrgTree`，以点阵画布与水平圆角曲线分支展示「全局总指挥 → 工作区项目指挥 → 角色分组 / 有身份成员」，自动过滤匿名无身份会话与未启用/未绑定目录并如实计数，支持折叠展开、画布缩放与节点钻取；任务看板内「Agent 团队 / 成员拓扑图」同步统一为 XMind 样式。
- 任务看板与依赖树升级：新增 `src/task-tree.js` 并在任务看板提供「状态看板 / 依赖树 / 成员拓扑图」切换（支持可开工/上游阻塞/缺失依赖/菱形 DAG 引用/循环依赖检测）；重构任务看板左侧「协作工作区」为分组卡片并支持侧栏一键收起/展开，右侧合并紧凑 Hero 与内联统计条。
- 切换与批量设置优化：「切换指挥站 / 工作区」仅展示已启用协作的目录；「批量设置」展示全部注册目录并重构为卡片网格、状态筛选条、快捷勾选与分步操作面板。
- 会话聚焦与宿主同步：点击任务看板侧栏会话默认留在工作台内聚焦观察，右侧独立提供 `↗` 按钮显式跳转原生聊天窗口；从 DSH 原生侧栏切回工作台时若工作区不一致提供一键同步轻提示。
- 性能与模块化：新增 `src/bridge-runner.js`（racy-safe 快照缓存 + 统一并发闸门）、声明式 `scripts/client-bundle.mjs` 与无头 Edge Playwright 端到端冒烟测试；拆出 `background-sweeps.js`、`collab-handlers.js`、`batch-read-models.js`、`org-profiles.js`、`batch-board-panel.js`、`p0-workbench-panel.js`、`model-dispatch-panel.js`。

## 0.7.3 — 2026-11-29

- 组织写操作（`org-bind` / `org-unbind`）不再留下永远停在 `reserved` 的记录：失败当场落 `rejected`，成功把组织侧回执也结算为 `created`。
- 新增 `org-reconcile`（查证：只读目标槽位，把结论写回记录）与 `org-abandon`（作废本地记录，宿主绑定不动、不新建会话），都需要 `confirmed:true`，并在 `OPERATION_CAPABILITY` 登记以支持多工作区模式。
- 组织面板新增「未结算的组织写操作」列表，逐条给出查证与作废入口，并显示查证结论（`ORG_WRITE_UNVERIFIED` / `ORG_SLOT_CHANGED` / `ORG_UNBIND_UNVERIFIED`）。
- 组织视图回传 `orgOperations`（含 `unsettled` 标记）。
- 后台轮询与派发队列加固：抽离 `src/poll-scheduler.js`（`pollEvery` 防重入 + 同错误码去重告警）替换全部 `setInterval`；`worker-queue.js` 返回逐条结束偏移 `ends[]` 并逐条推进游标；修复多工作区下 `reportToCommander` 误读控制根库的问题并释放 `reportWorkStores` SQLite 句柄。
- 存储底座统一：抽取 `src/sqlite-helper.js`（统一 `node:sqlite` 惰性加载、`pathToFileURL` 只读 URI 编码与 `busy_timeout=5000` / `synchronous=FULL` PRAGMA 模板，迁移 8 个存储模块）；统一 `manager-store.js` 复用加固后的 `src/store-file-lock.js`（Windows 瞬时错误重试、唯一 token、孤儿锁恢复、防忙等超时与公共 `writeAtomicFile`）。
- 前端与工程护栏：移除 `src/client.js` 残留 BOM 与重复键 `ROLE_NOT_BOUND`，项目页轮询在 `document.hidden` 时暂停；新增 `npm run lint`（零依赖静态检查）、全量动作能力表契约测试与 `templates/tracker/` 哈希一致性校验；归档历史阶段脚本与根目录过程文档。
## 0.7.2（2026-11-29）

修第二处样式问题：工作台导航（任务看板 / AI 草稿 / 档案 / 指挥官 / 工具 / 操作指南）的文字色用的是正文字灰
`--atw-muted`（#61666b），浅色界面上看起来就是一片深灰黑，和主按钮、链接都分不开。

- .atw-mission-nav 的导航项改用链接色 `--atw-accent-text`，hover 走主强调色并带浅底与边框，键盘焦点补可见轮廓。
- 回归护栏 test/nav-style.test.js：源码与构建产物都必须用链接色、不得回退到正文字灰，六个入口与禁用态都在。

## 0.7.1（2026-11-29）

修一处样式回归：状态胶囊只有「已就绪」和「未知」两种样式，data-state="inactive"（未绑定、未启用）没有规则，
于是继承了父级正文字色，看板上「项目指挥 · 未绑定」等标签显示成黑色实心文字。

- .atw-status-chip 增加中性底色，补齐 [data-state=inactive]：灰色文字 + 常态边框 + 轻微底色。
- 全局指挥官未设置时，胶囊文案按状态显示「未设置」或「未设置：绑定会话不存在」，不再只有「未绑定」。

## 0.7.0（2026-11-29）

批次可追踪性从设计走到现场可用：一条原始下发能查到每个目标的任务、指定产物版本、审核与回报，目标没结项时显示原因与下一步。

### 新增

- **批次（batch）动作族**，18 个动作全部由 `/api/agent-team` 提供，`batch-api` 对每个动作做精确字段校验：
  - 建批与派发：`batch-create`、`batch-dispatch-target`、`batch-reconcile`、`batch-attach-dispatch`；
  - 接单：`batch-accept-target`、`batch-accept-reconcile`，接单要求目标工作区当前的项目指挥（会话主体 + 槽位 + 绑定三元组），控制台 owner 一律拒绝；
  - 交付链：`task-submit`、`task-review`、`batch-report-target`，审核按主体键判独立性，同一主体审自己返回 `SELF_REVIEW_FORBIDDEN`；
  - 收口：`batch-waive-target`（显式豁免，记录理由/范围/主体/时间，保留未结算查证项）、`batch-close`（逐目标必须采纳当前回报或显式豁免，同一事务校验 revision 与目标快照，写 `close_decision` 与 `basisHash`）；
  - 只读：`batch-get`、`batch-list`、`batch-board`、`batch-artifacts`、`batch-summary`。
- **共享看板与产物索引（P1）**：项目页新增「批次看板」标签，按批次列出目标、派发回执、账本任务、提交版本与清单哈希、审核结论与独立性依据、回报、未回报原因；每行给出角色化的下一步提示（`guideFor`：项目指挥 / 执行者 / 独立审核者）与可复制模板；产物索引可展开每个提交的 manifest、冻结位置与审核记录。
- **多行下发草稿**：`src/batch-draft.js` 提供分段解析（`### 目标编号` 分段），按原格式保留正文（含 CRLF、行尾空格、段内空行），解析失败保留原稿并只显示一条错误；草稿按工作区 + 批次存 localStorage。
- **关批依据可回看**：`batch-close` 写入的 `close_decision` 现在同时出现在 `batch-board` 与 `batch-get`（此前 `batch-get` 缺该列），关批后可回看每目标采纳的回报或豁免、依据哈希。

### 现场修复（2026-11-29 排查后）

- **总指挥作用域**：`overall-commander` 的作用域是 `*`，此前只在它登记的那一行出现。现在每个工作区行都能看到总指挥状态；「指挥站」标记只看绑定所在行。
- **没有真实会话就不算已设置**：绑定记录存在还不够，要 `sessions.get` 或会话持久化能看到 header 才算已设置；否则按未设置处理并给出 `overallState`（`unbound` / `session-missing` / `ready`），界面标题改「全局指挥官」并说明未设置原因。现场那条指向 1 字节空壳会话的幽灵绑定已解除。
- **未绑定项目指挥的提示**：`guideFor` 增加「目标工作区还没有项目指挥：先绑定再下发」，不再提示一条一定会被 `ROLE_NOT_BOUND` 拒绝的派发；看板行同时显示实时指挥（会话、绑定、代数）或「未绑定」。
- **只有下发没有回执**：6 条卡在 `dispatching` 的 `pc-ensure-*` 与 1 条 unknown 已用同一 operationId 重放 `session-root-ensure` 查证后作废（9/9 结算），证据 `projects/batch-traceability/artifacts/BT-ACCEPT-01/evidence/stuck-ops-settle.json`。

### 验收

- 现场验收（BT-ACCEPT-01）四条标准经四轮独立审核通过：两条真实链路（`fe58bc6f` 接单→提交→独立审核→回报→关批 9/9；`7296359b` 自审 409 + 关批只读守卫 12/12）、重启重建 7/7、全量套件 1195 例（1192 通过、3 跳过、0 失败）。
- 账本：`%LOCALAPPDATA%\dsh-agent-team\.agent-team-manager\batch-traceability\batches.sqlite3`；验收档案 `projects/batch-traceability/artifacts/BT-ACCEPT-01/`。

### 已知边界

- **投递未知**（`unknown`）没有产出现场样本：`batch-reconcile` 与 `ATTEMPT_UNSETTLED` 关批守卫只有单测覆盖。
- **独立性**：现场审核是 `owner-peer`（`distinct` 为真、`verified` 为假），还没走到 `host-live-share` 三元组核验。
- **冻结产物落点**：按 `canonicalRoot` 落在工作区根的 `artifacts/<task-id>/submissions/<submission-id>/deliverables/`，与契约 §6 的 `evidence/`、`review/` 子目录仍有偏差。
- **前端无自动化**：批次看板的行为由 API 层用例与构建产物逐字节一致断言覆盖，没有浏览器端用例。

## 0.6.x 及更早

详见 `docs/` 下各阶段契约与 `projects/*/reports/` 的阶段报告。
