# DSH Agent Team MVP

一个适合在 DeepSeek Harness (DSH) 中使用的层级式多 Agent 协作 MVP。

## 能做什么

- Commander 负责项目目标、任务拆解和最终汇总
- Team Lead 负责团队内部拆解、分派和审核
- Worker Agent 负责具体执行
- Reviewer 负责验证结果
- `agent_team.py` 负责持久化项目、团队、任务和报告
- 所有状态保存在当前目录，便于 DSH 子 Agent 共享

## 快速开始

要求：Windows + Python 3.10+（DSH 桌面版自带 Python，无须另装依赖）。

```bat
team.cmd init
team.cmd create-project "实现一个 Todo API，包含设计、实现、测试和审查" --slug todo-api
team.cmd seed-demo todo-api
team.cmd status todo-api
```

查看 DSH 可直接使用的角色提示词：

```bat
team.cmd prompt commander todo-api
team.cmd prompt team-lead todo-api --team engineering
team.cmd prompt worker todo-api --task ENG-001
team.cmd prompt reviewer todo-api --task QA-001
```

命令行任务操作：

```bat
team.cmd ready todo-api
team.cmd ready todo-api --team engineering
team.cmd start-task todo-api PROD-001 --assignee product-analyst
team.cmd complete-task todo-api PROD-001 --summary "需求已明确" --artifact artifacts/requirements.md
team.cmd review-task todo-api PROD-001 --approve --reviewer product-lead --feedback "验收标准完整"
team.cmd report todo-api product --summary "产品需求已审核"
team.cmd finish-project todo-api --summary "需求、实现、测试与独立审核均已核实"
```

Worker 的完成提交必须包含项目内已有产物，并进入审核状态；`complete-task` 不会直接标记完成。被拒绝的任务可重新启动，修订原因会保存在审核历史中。`start-task` 和所有任务读改写命令使用项目级跨进程锁，减少多个 DSH Agent 并行更新时的冲突。

## 在 DSH 中使用

1. 在当前工作区打开本项目。
2. 在 DSH 当前主会话执行 `team.cmd prompt commander todo-api`，将完整输出作为 Commander 的工作指令。
3. Commander 读取项目目标与任务账本，然后通过 DSH `subagent` 工具创建 Team Lead；将 `team.cmd prompt team-lead todo-api --team <团队>` 的输出交给对应 Team Lead。
4. 当前 DSH 运行时只允许一层子会话。Team Lead 输出成员任务简报，由 Commander 创建实际 Worker 和 Reviewer 直属会话；团队负责人负责业务分组、协调和结果复核。Worker 使用 `team.cmd prompt worker todo-api --task <任务ID>`，独立 Reviewer 使用 `team.cmd prompt reviewer ...`。
5. 成员执行 `team.cmd start-task`，把产物写入 `projects/<slug>/artifacts/`，再用 `team.cmd complete-task` 提交审核。
6. Reviewer 必须用不同于任务 assignee 的身份审核。Team Lead 或 Commander 核实审核结果，并运行 `team.cmd status` / `team.cmd ready`。
7. 全部任务及 QA 证据通过后运行 `team.cmd finish-project`，由 Commander 汇总最终交付。

DSH 子 Agent 共享同一工作区时，可并行执行不同任务；依赖未完成的任务不会被启动。多个 Agent 同时操作时，CLI 会串行化项目状态更新。

## 目录

```text
protocols/                 角色和结果协议
projects/<slug>/           项目状态、任务、报告和产物
teams/                     团队定义
agent_team.py              本地状态 CLI
```

## 设计边界

这是一个 DSH 编排 MVP，不会伪造模型调用，也不会修改 DSH 安装包。它将任务协议、状态和提示词标准化，Agent 的实际推理和工具调用仍由 DSH 完成。

生产化时可继续增加：数据库、Web 看板、自动调度、权限网关、队列、超时和审计。
