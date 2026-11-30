# 团队指挥台

DSH 原生工作台插件，支持注册工作区查看与启用、普通会话创建/绑定、任务下发、持久回执查证和 AI 草稿。所有推理复用 DSH 已配置模型，无需新密钥。协调会话须持续运行；插件不是后台常驻调度器，也不是共享文件系统的安全隔离边界。

## 版本与交付状态

当前源码清单版本为 **0.7.16**（完整变更日志见 [CHANGELOG.md](CHANGELOG.md)）。

`0.7.1`–`0.7.16` 相对 `0.7.0` 装盘基线的主要演进：

- **0.7.16**：新增 **「全自动决策闭环（`src/auto-decision.js`）」** 与首页实时预检徽章：后台每 12 秒自动对开启全自动的工作区执行「确定性产物与独立报告预检 → 自动派发绑定决策/审计角色（`audit`/`reviewer`/项目指挥）输出结构化裁决 → 低中风险自动 `review-task --approve` 结单并唤醒下游就绪任务 / 缺产物或退回自动 `review-task --reject` 并有界派发返工（默认最多 2 次） → 仅将真机验证（HOLD）、高风险（HIGH）及超次返工项升级给首页待你决定」；首页「快捷处置与任务拉起中心」新增全自动开关、策略配置、审计日志与一键立即巡检。

- **0.7.15**：在「待你决定」事项弹窗、首页「快捷处置中心」和「任务详情抽屉」中补齐真实账本审核结单（`review-task --approve / --reject`），审核通过直接将任务改为 `completed` 并实时移出待办，退回返工改为 `blocked`；修复点击「进入任务分组核验原文」后旧弹窗残留 Bug。

- **0.7.14**：修复「批量换模型 / 快捷换模型」弹框因宿主 `model-catalog` 返回 `{ id, name }` 格式的 `efforts` 对象触发 React #31 导致工作台崩溃的问题，并补齐异步绑定加载后自动预选与 `SafePane` 容错边界。

- **0.7.13**：顶栏重构为 **`[首页 | 任务看板 | 成员拓扑 | 档案]`** 4 平级主视图；首页新增 **「快捷处置与任务拉起中心」**（一屏聚合阻塞/停滞/待审核/待拉起任务与额度报错会话，卡片内直接一键续跑、标阻塞转交与换模型）；新增 **「快捷/批量换模型」**（应对 Plan 额度用尽，切完即续跑）；任务看板内打开任务抽屉/下发/换模型改为原地叠加，不再强制退回首页。

- **0.7.12**：修复 Windows 访问 WSL2 9P 工作区（`\\wsl.localhost\...`）因 `msvcrt.locking` 报 `EINVAL` 导致的 15 秒项目锁伪超时（新增 `.agent-team.lock.excl` 原子降级锁与 `bridge.py`/`p0-read.py` 存量兼容）；修复多工作区模式下非主控已启用目录被误标 `tracker: false` 显示「未启用任务账本」的问题；将侧栏「其他工作区会话」更名为「本工作区未绑定会话」；新增并加固账本自动同步与宿主唤醒模块 `src/ledger-sync-wake.js`（默认关闭，支持锁解耦、无看板工作区跳过、基线后新增任务唤醒与安全恢复）。

- **0.7.11**：将总指挥/项目指挥/角色身份提示词精简 ~65%，并改为每个 `(sessionId, slot)` 仅首次下发时附带身份头，后续指令直接发送纯任务正文，大幅减少 Token 浪费与上下文噪音。

- **0.7.10**：面向决策者的三层渐进披露改造——新增 `decisionDigest` 清洗系统协议前缀并优先提取 `【结论】`/`【阻塞】`/`【证据】`；项目概览会话卡片、执行详情过程日志、全部会话历史列表及长下发正文全部默认收敛折叠，降低信息噪音。

- **0.7.9**：修复 `session_root_bind` 的 `deliverIdentity` 工具参数 schema 类型误标为 `string` 导致的绑定报错；升级「批次看板」一致性展示（同步展示工作区活跃任务分组实时进度、进行中批次优先排序、历史已关闭批次防误判提醒与 6 步可视化进度条）。

- **0.7.8**：修复执行详情中 `limitations` 说明文案因兄弟层 React `key=index` 冲突导致随刷新重复叠加的问题，并约束事件输出块高度与换行；强制 `agent_team.py` / `bridge.py` / `team.cmd` 在 Windows 下以 UTF-8 输出，根治任务列表中文乱码。

- **0.7.7**：修复任务看板「成员拓扑图」在无子会话时未渲染已绑定顶级角色会话（`role:*`）的问题；修复「批次看板」因请求多余携带 `workspaceId` 导致的 `UNKNOWN_FIELD` 报错；增强批量设置中「关闭协作」按钮视觉区分。

- **0.7.6**：强化项目指挥官创建/绑定顶级角色执行会话的身份契约；新增下游回合结束自动结果回传（`[[DSH-AGENT-TEAM-RESULT]]`）；修复成员拓扑图缺少顶级角色成员及总指挥一二级重复展示问题；新增可逆「关闭协作」（单工作区 + 批量设置，保留账本与历史）；指挥舱首页与任务看板新增「执行进度总览」与总体进度条。

- **0.7.5**：成员拓扑图升级为**自上而下三层 XMind 组织架构图**（第 1 行全局总指挥 → 第 2 行各工作区项目指挥 → 第 3 行项目下有身份执行角色），改为顶部色条卡片与下方圆形折叠钮并清洗 `[[DSH-AGENT-TEAM-IDENTITY]]` 原始前缀副标题；「创建/绑定指挥」支持直接切换目标工作区并保留已选角色与模式。
- **0.7.4**：全局视图统一 **`[首页 | 成员拓扑]`** 切换与强身份 XMind 成员拓扑图；任务看板支持 **状态看板 / 依赖树 / 成员拓扑图** 三视图切换、分组卡片式「协作工作区」侧栏与一键收起/展开；点击会话默认站内聚焦，保留独立 `↗` 按需跳转原生聊天，并新增宿主工作区切换同步提示条；切换指挥站/工作区仅显示已启用目录，批量设置承载全量目录筛选与勾选；完成剩余大文件模块化拆解（`batch-read-models.js`、`org-profiles.js`）。
- **0.7.1–0.7.3**：SQLite 事务加固、跨进程写锁与桥接安全校验、客户端模块化拆包（声明式 `scripts/client-bundle.mjs`）、`npm run lint` 架构守卫、Playwright 浏览器冒烟测试与 `scripts/verify-package.mjs` 逐文件打包核验。

以下是 `0.7.0` 系列关键里程碑记录（安装包移除作者机器路径，自动验证 Python，包含工作区启用恢复、指挥角色模型守门、指挥站/工作区术语与跨目录下发总指挥修复）：

rc.16 把 Worker 改为**顶级会话**（方案 B，用户裁定）：

- 模型分派不再创建指挥的子会话，而是用 `sessionController.create` 建一个**根会话**，`selectModel` 固定所选模型，再用 `sessionController.prompt` 投递冻结正文；
- 该会话出现在左侧边栏，可点进去、可续聊；它自己派生的子会话用于协助它完成任务（【后端开发工程师】→【功能A】/【功能B】的层级语义）；
- 分派记录标 `workerKind:'root-session'`，`childId` 为真实顶级会话 id；宿主缺少 create/selectModel 时回退到旧的子会话激活路径；
- 失败仍记录 `errorCode`（如 `DELIVERY_REJECTED`），任务占用保持到显式放弃或宿主证明不存在。

rc.15 修复激活被宿主拒绝的根因：startActivation 必须带字符串 label，否则宿主用 snapshotSubagentDescriptor 校验时报 subagent descriptor is not losslessly JSON-serializable（undefined 不是无损 JSON）。适配器现在总是发送 label，API 传 model-dispatch:<taskId>。

rc.14 释放失败分派占用的任务：

1. model-dispatch-store 新增 elease(dispatchId)：删除 occupancy 行，死分派不再永久占用任务；
2. 只有两种路径会释放：**status 回查宿主证明子会话不存在**，或操作者**显式放弃**（新增 cancel 动作与「放弃该分派并释放占用」按钮）；超时失败**不自动释放**（宿主可能仍在创建），避免重复建子会话；
3. 「显式放弃未决请求」现在也会调用 cancel 释放服务端占用，不再只清本地记录。

rc.13 让「确认下发」的失败可见、可查：

1. **查询分派状态不再空转**。客户端原来用 `dispatch?.dispatchId` 做守卫，重开页面后只有未决 `operation`（含 dispatchId）而 `dispatch` 为空，点击直接 return、毫无反馈。现在取 `dispatch?.dispatchId || operation?.dispatchId`，并且每次查询都给出可见结论；`accepted` / `failed` 会解除未决请求。
2. **失败不再被吞成 unknown**。`confirm` 的 catch 过去无条件返回预留记录（status `unknown`），所以“没创建子会话”和“还在创建”无法区分。现在记录 `status:'failed'`、`errorCode`、`errorMessage`，并写一行 `[dsh-agent-team] model dispatch failed …` 到宿主日志；超时单独标记 `DISPATCH_TIMEOUT`。
3. **status 回查宿主**：`agents.get → sessions.get → sessionPersistence.stat` 判定 `present/absent`；`absent` 直接判 `failed` 并标 `CHILD_NOT_FOUND`，不再无限 `unknown`。

rc.12 让根会话自动对齐已绑定：

1. `rootId` 自愈：当前值不在候选里**或属于辅助会话**时，按 `当前会话 → 已绑定指挥 → 第一条` 重新选择；此前仅判断“是否在候选里”，过滤后仍可能保留旧值。
2. 模型分派 ① 段新增显式提示与 **「改用已绑定的指挥会话」** 按钮：根会话不是本工作区已绑定指挥时，直接说明会 `ROLE_NOT_BOUND` 并允许一键切换，不必回 Agent 页。

rc.11 让「Commander 根会话」可选、可认：

1. **显示真实标题**。会话 header 不带标题，DSH 的标题在会话投影里（活会话 `sessionProjections.cachedSnapshot`，冷会话 `sessionProjectionCache.cachedSnapshot`）。`session-root-list` 现在按投影补标题，下拉里看到的是「优化自动回复链路」这类标题而不是裸 id。见 `test/root-session-list-sources.test.js`。
2. **过滤辅助会话**：`mnemon-task-v1-*` / `mnemon-review-v1-*` / `mnemon-run-v1-*` 不再出现在 Commander 候选中（它们由其他插件创建，永远不是指挥）。
3. **默认优先已绑定会话**：`当前会话 → 已绑定指挥 → 第一条`，并按 `【当前指挥】` / `【总指挥】` / `【当前会话】` 标注，避免一进来就选中未绑定会话导致模型分派 `ROLE_NOT_BOUND`。

rc.10 加固「候选根会话」的来源并补一条错误提示：

1. **注册表不给 `sessionIds` 时不再空列表**。`session-root-list` 优先用工作区注册表的 `sessionIds`，为空时回退到 `sessions` 服务的目录；并且**始终并入已有绑定会话**，保证「重绑当前指挥」永远可选。见 `test/root-session-list-sources.test.js`。
2. **`ROLE_NOT_BOUND` 给出可执行提示**：模型分派读取目录时，若当前根会话不是该工作区已绑定的指挥会话，直接说明「先绑定或在 Agent 页切到已绑定会话」，不再只丢错误码。

rc.9 修两处：

1. **冷会话列不进根会话下拉**。`session-root-list` 逐个 `inspect` 注册表里的会话，而活的 `sessionController.inspect` 只对已附着 Agent 的会话作答——重启后所有会话都是冷的，于是被静默跳过，列表为空，组织/角色绑定面板无法提交。现在 `createInspectAdapter` 在 live inspect 失败时回退到**持久化 header**（id/cwd/origin/parentSession 仍是权威身份），事件数组留空、不臆造模型状态；会话确实不存在时仍保留原始错误。见 `test/cold-session-inspect.test.js`。
2. **绑定按钮文案歧义**。已存在绑定时按钮改为「更新绑定到候选会话」并明确显示「当前已绑定：… · 版本 N」；禁用原因前缀从「暂不能保存绑定：」改为「未保存（需先满足）：」，避免把前置条件读成保存结果。

rc.8 修复「绑定指挥官」的未知操作死锁：重置会把 `.agent-team-session-roots/roots.sqlite3` 一起移走，浏览器却仍保存着 `state=unknown` 的 `session-root-ensure` 记录；此后「查证原请求」和「作废记录」都会因服务端查不到该操作而 404，面板永久停在「上一步会话操作结果未知」。现在把 `OPERATION_NOT_FOUND` 当作**结论**而不是失败：就地改写本地记录为 `rejected`（保留 operationId 与 requestedSessionId），解除 `uncertain` 闸门，可重新新建或核对待绑会话；不重建、不重发。见 `test/root-operation-recovery.test.js`。

rc.7 修复「重置插件状态 → 启用团队协作」死循环：重置留下的**空 P0 库**（有文件、无 binding、无身份行）此前被判定为 `P0_STORE_MISSING_BINDING`（不可用），导致每个项目目录都 STOP、候选为空、启用必然 `IMPORT_INCOMPLETE`。现在按**可证为空**处理——库不存在，或可读且 binding/identities 全空——视为空权威：映射文档未被触碰时直接完成首次反填；映射已有内容时仍按显式候选让用户确认。有身份行却缺 binding、或库损坏，仍然拒绝生成（不重键、不造第二个身份）。见 `test/empty-p0-authority.test.js`。

rc.6 的装盘记录见工作区 `projects/workbench-next/artifacts/WB-NEXT-016-rc6/install-record.md`，安装与加载状态以宿主实测为准。

历史 `0.5.8-session-link.1` 是普通会话协作候选快照，`0.5.2` 是更早的模型分派集成快照。其“17个JS”“tracker全由原工作区提供”“缺bootstrap”等描述仅适用当时版本。

## 开始使用

DSH 侧栏选择「工作台 → 团队指挥台」。全视图提供 **`[首页 | 成员拓扑]`** 顶栏切换：首页区分工作区、项目身份与任务分组，主入口为「创建/绑定指挥」「下发任务」；「成员拓扑」以 XMind 水平分支架构图展示有明确身份的指挥与角色成员；任务看板支持 **状态看板 / 依赖树 / 成员拓扑图** 切换，左侧「协作工作区」可一键收起，点击会话默认站内聚焦并由独立 `↗` 按钮按需打开原生聊天窗口。

1. 「切换指挥站 / 工作区」仅展示已启用团队协作的目录；需要查看或启用未启用目录时，打开「批量设置」按状态筛选与勾选。查看不初始化目标根，启用前先做只读身份预检，对歧义目录逐项确认登记。
2. 核对已有普通根会话时保留原模型，无需重新选择；模型未知仍可绑定，但禁止下发。新建会话须显式选模，失败保留原会话 ID，通过模型核对/修复恢复。无任务分组也能协作。
3. 首页直接下发与当前任务预填进入同一三步表单：目标、正文、确认/回执。任务关联可选。
4. 分别核对登记、投递、执行和业务审核，unknown 按原 ID 查询，不自动重发。
5. 在任务、组织角色、消息表单使用 AI 预览；采用只填本地表单，创建/保存/发送另行确认。

详见[会话与下发](docs/session-collaboration.md)、[AI草稿](docs/ai-drafts.md)、[升级迁移回退](docs/upgrade-rollback.md)、[真实DSH验收卡](docs/host-acceptance.md)。

## 默认配置

| 配置 | 默认值 | 说明 |
|---|---|---|
| features.multiWorkspaceLedger | 自动控制根为 true，显式控制根为 false | 开启后按注册工作区规范根路由；关闭保留单根兼容形态 |
| features.unifiedCommandEntry | true | 统一指挥入口 |
| features.unifiedDispatch | false | 新统一下发关闭；原ID查询/查证仍可用 |
| features.aiDraft | false | AI生成关闭，人工表单可用 |
| modelDispatch.enabled | false | 独立模型分派能力 |

modelDispatch 的 allowedRoutes/allowedRootSessionIds/allowedWorkspaceIds 默认空数组，模型目录还与宿主目录取交集。默认值不等于宿主实际配置；开关不授予未注册路径/未绑定会话权限。通过正常插件配置和能力响应核实，不修改源码硬开。

未设置 `workspaceRoot` 时，Windows 使用 `%LOCALAPPDATA%/dsh-agent-team`，其他平台使用 `$XDG_DATA_HOME/dsh-agent-team`（未设置时使用 `~/.local/share/dsh-agent-team`）。控制根保存全局状态，多根目标来自 DSH 注册表。升级时，已有有效 `workspaceRoot` 可保留以沿用旧状态。跨机迁移时，如需保留全局记录，请备份控制根，完成迁移后明确配置目标路径，并核对工作区和会话绑定。roots/messages 保持全局权威；业务账本、管理与结局记录按根隔离。新根启用从包内模板补缺，已启用根使用自己的 tracker 和数据，不要求所有项目依赖 agent-team 原根。

## 解释状态

宿主 accepted 仅接收；回合 succeeded 仅正常结束。task.review、task.userAcceptance、消息审核分别有来源。identityVerified:false 明示未认证人工意向，不能充当已认证用户验收或整体通过。缺事件/身份/来源显示未知；读取失败保留快照和时间，超过60秒标陈旧。失败刷新不授权旧目标。

unknown、断网、超时、重启不证明未执行；清浏览器恢复记录不能撤销已接收操作。真实供应商执行、安装加载、模型及跨区闭环、重启、原生200%缩放和OS交互须对同一候选包现场验收。

## 运行与包资源

宿主提供 Cordis、客户端连接与 React；Node 须支持 ESM 和 node:sqlite。Python 按 `config.python`、`DSH_PYTHON`、本机内置 Python、系统命令的顺序检测，要求 Python 3.10 以上且可导入 `sqlite3`。自定义安装位置可通过前两项指定。

| 资源 | 用途 |
|---|---|
| src/*.js | 服务、存储、会话、下发、AI、客户端模块，按实际包清单计数 |
| src/bridge.py、src/p0-read.py、src/p0-store.py | 三个兄弟脚本须保留同目录关系 |
| templates/tracker/agent_team.py、templates/tracker/teams/teams.yaml | 新空根启用模板 |
| lib/client.js | 宿主加载的预构建客户端 |
| package.json、cordis.patch.yml、docs/*.md、README、LICENSE | 清单、配置及操作文档 |

开发构建用 `node scripts/build.mjs`，静态与架构守卫检查用 `npm run lint`。受限 bundle 按 `scripts/client-bundle.mjs` 声明式组合前端模块（含 `client`、`topology-panel`、`member-topology`、`task-tree`、`batch-board-panel`、`p0-workbench-panel`、`model-dispatch-panel`、`draft-editor`、`role-binding`、`org-binding`、`session-picker`、`dispatch-form` 等），不能只复制 `client.js`；运行包不需要开发服务器。测试、构建脚本、node_modules、真实账本、报告、字节码不应入包。

候选在受控源码上构建验证一次，随后 `npm pack --ignore-scripts --pack-destination <绝对目录>`，并用 `node scripts/verify-package.mjs <tgz绝对路径>` 对压缩包内全部文件逐一校验完整性与 SHA256；dry-run 同样加 `--ignore-scripts`。普通 `npm pack` 会执行 `prepack` 重写 bundle，不能用于已冻结候选。正常安装经 DSH Plugin Manager 的 bundle 入口选择同一绝对 tgz，核 application 后再核实际加载，见[升级迁移回退](docs/upgrade-rollback.md)。
