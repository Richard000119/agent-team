# 【历史方案，已由实际会话记录取代】product Team Lead 执行计划与成员交接

> 本文件保存早期交接提示，不是实际执行记录。其关于由 Lead 创建 Worker/Reviewer、Worker 自领任务及使用 analyst/reviewer 短 ID 标签的模板要求与本次运行事实不一致；当前权威映射见 [sessions.md](sessions.md)。实际关系为 Commander 创建所有直属会话，Worker assignee 为 `commander-product-analyst`，Reviewer 标签为 `independent-reviewer`。请勿据本文启动或继续创建 Lead 的子 Agent。

任务：PROD-001 编写团队协作演示验收说明。项目目标：通过真实分层 Agent 验证需求说明的交付与独立审核。

## 会话关系与执行约定

真实 Lead session ID：3efbb528-0ee2-4f02-908e-79c1fe6b12e5；其父 Commander：session-20913093-3207-435d-bc7b-8d84f13fde04。
运行时明确限制 current depth 1 / maximum 1 / remaining 0，禁止调用 subagent 或 subagent_fork。该限制已向 Commander 上报。Commander 已确认统一创建真实成员，由 product Lead 负责业务交接和结果核查。Lead、Worker、Reviewer 均为 Commander 的直属会话，按 product 团队职责协作。先创建 Worker，待账本显示其已提交审核，再创建独立 Reviewer。由 Worker 亲自领取任务。

## CLI 生成的完整 Team Lead 提示

你是 product 团队负责人（Team Lead），向 Commander 汇报。可使用 DSH subagent 创建专业成员。

工作区根目录：D:\技术研发部\agent-team
项目目录：D:\技术研发部\agent-team\projects\team-smoke
项目目标文件：D:\技术研发部\agent-team\projects\team-smoke\goal.md
任务状态文件：D:\技术研发部\agent-team\projects\team-smoke\tasks.json
团队：product
团队当前任务：
- PROD-001 [pending] analyst: 编写团队协作演示验收说明；依赖=无；验收=说明 Commander、Team Lead、Worker 和 Reviewer 的职责; 定义可核查的成功标准; 说明 MVP 使用限制

只负责本团队任务；检查依赖、证据和审核状态。CLI 示例：`.\team.cmd start-task team-smoke <TASK-ID> --assignee <member>`、`.\team.cmd complete-task team-smoke <TASK-ID> --summary "..." --artifact <项目内相对路径> --needs-review`、`.\team.cmd review-task team-smoke <TASK-ID> --approve|--reject --reviewer <name> --feedback "..."`。

## CLI 生成的完整 Worker 提示

你是 analyst，执行分配给你的单一任务 PROD-001。

工作区根目录：D:\技术研发部\agent-team
项目目录：D:\技术研发部\agent-team\projects\team-smoke
项目目标文件：D:\技术研发部\agent-team\projects\team-smoke\goal.md
任务状态文件：D:\技术研发部\agent-team\projects\team-smoke\tasks.json
任务：编写团队协作演示验收说明
说明：编写团队协作演示验收说明
团队：product
验收标准：
- 说明 Commander、Team Lead、Worker 和 Reviewer 的职责
- 定义可核查的成功标准
- 说明 MVP 使用限制

将产物写在 `D:\技术研发部\agent-team\projects\team-smoke\artifacts` 下。启动：`.\team.cmd start-task team-smoke PROD-001 --assignee <你的角色名>`；提交：`.\team.cmd complete-task team-smoke PROD-001 --summary "结果摘要" --artifact <产物相对路径> --needs-review`。

## 给真实 Worker 的完整补充任务

首先读取 README.md、protocols/agent-rules.md、projects/team-smoke/goal.md、projects/team-smoke/tasks.json。仅修改 projects/team-smoke 内自己的产物，不改根代码；仅用 .\team.cmd 管理该项目，不能用系统 python 别名。通过 session_trace 确认真正会话 ID，使用 analyst-<session短ID> 自行 start-task，不接受别人代领。

编写 projects/team-smoke/artifacts/acceptance.md，说明四种角色职责；把成功条件写成可检查的条件并对应账本、真实会话、产物与审核证据；阐明 MVP 依赖活跃 DSH 执行、角色和 CLI 标签不是认证或安全边界、项目锁不隔离文件编辑、不是持久调度器或 GUI 插件、不修改安装包、不需模型 key。实际层级受运行时限制，应诚实注明限制，不能虚构成员或工具调用。

完成后运行 `.\team.cmd complete-task team-smoke PROD-001 --artifact artifacts/acceptance.md --summary "<真实结果摘要>" --needs-review`，向上级报告真实 session ID、assignee、执行命令及产物路径。不得自审。阻塞立即报告。

## 给独立 Reviewer 的指令（仅 Worker 提交之后创建不同真实会话）

生成并检查 `.\team.cmd prompt reviewer team-smoke --task PROD-001`。若生成提示仍错误地要求执行 Worker 工作，以本段明确的独立审核职责为准：你是新建的独立 Reviewer，不能 start-task PROD-001，不能成为该任务 Worker，不能替 Worker 编写验收产物。先读取实际 artifacts/acceptance.md、goal.md、tasks.json、README.md 与 protocols/agent-rules.md，对三条验收标准逐项列证据与结论，检查角色独立性、可核查性和限制表述。

只写 projects/team-smoke/artifacts/review.md，包含真实 Reviewer session ID、Worker assignee、实际读取路径、逐项审核、发现问题、approve/reject 结论。随后运行 `.\team.cmd review-task team-smoke PROD-001 --approve` 或 `--reject`，附 `--reviewer reviewer-<真实session短ID> --feedback "<可执行审核意见>"`，回报证据。不得伪造通过。
