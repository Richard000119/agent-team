# AUDIT-001 独立复核（复核轮次 3）

复核日期：2026-11-27（Asia/Shanghai）。执行身份：DSH Team Lead `lead`，任务 assignee `codex-workspace-review`。本轮**未**创建 DSH 会话、未调用模型、未部署、未改源码。

## 0. 账本状态机与执行契约

执行契约要求的两条命令本轮**均已实际执行**，均被账本状态机拒绝（非权限故障、非模型不匹配）：

| 命令 | 结果 | 拒绝来源 |
|---|---|---|
| `.\team.cmd start-task session-link-review AUDIT-001` | `usage: start-task [-h] --assignee ASSIGNEE slug task_id` | 参数校验：`--assignee` 为必填 |
| `.\team.cmd start-task session-link-review AUDIT-001 --assignee codex-workspace-review` | `错误: 不能从 completed 状态启动任务` | `agent_team.py:271`（仅允许 `pending`/`blocked`） |
| `.\team.cmd complete-task session-link-review AUDIT-001 --summary "..."` | `错误: 只有 in_progress 任务可以提交完成；请先 start-task` | `agent_team.py:283`（仅允许 `in_progress`） |

`AUDIT-001` 在本会话开始前已处于 `completed` 且 `review.approved=true`（reviewer `codex-commander`，2026-11-25T13:54:10+08:00）。账本状态机正确拒绝了重复执行。本轮**不重跑、不改写既有产物**，改为对既有产物做第三次独立复核并留痕。

## 1. 产物指纹复测（本轮实测值，与轮次 2 一致）

| 项 | 本轮实测值 |
|---|---|
| 路径 | `projects/session-link-review/artifacts/AUDIT-001.md` |
| 字节 | 5967 |
| SHA256 | `E120C7E5355124403AF99DDCB76E0C6A17FAD62E435D2D0CF119E1876F12A6EC` |
| mtime | 2026-11-25T13:58:44.6077227+08:00 |
| git | `git ls-files --error-unmatch` 通过，已被跟踪 |

与轮次 2 记录**逐字节一致**，产物未被篡改。

## 2. 验收标准逐条核对

任务字段原文：`区分源码实现与真实宿主可用；核实普通会话创建与通信缺口；记录测试结果及证据路径`

| # | 验收要求 | 产物对应位置 | 判定 |
|---|---|---|---|
| AC1 | 区分源码实现与真实宿主可用 | §裁定 能力矩阵 5 行，逐行分列「源码事实」与「裁定」；显式声明「accepted 只能证明宿主收件，不能代表业务完成」「落盘 hash 一致或差异均不证明当前进程加载状态」 | **满足** |
| AC2 | 核实普通会话创建与通信缺口 | §裁定 第 1 行（普通主会话创建入口）、第 4 行（双向通信缺口，无 overall-commander 投递分支）；§审查结果 3 条缺陷按严重度分级并附文件位置 | **满足** |
| AC3 | 记录测试结果及证据路径 | §验证与历史证据 记录 JS 全量 exit 1（`evidence-index` 用例 ENOTEMPTY）、Python 全量 37 例 error 1（`test_reports_and_lock_symlink_escape`，WinError145），并明确「不能引用历史全绿作为本轮通过」 | **满足** |

产物内引用的 6 条证据路径，本轮逐一复测**全部存在**：

```
projects/session-link-review/artifacts/commander-verification.md   True
plugin/dsh-agent-team/src/client.js                              True
plugin/dsh-agent-team/src/org-model.js                           True
plugin/dsh-agent-team/src/index.js                               True
plugin/dsh-agent-team/src/model-dispatch-api.js                  True
tools/workbench-v11/artifacts/P4-013-minimax-followup.md          True
```

## 3. 本轮独立复现：源码行号漂移与裁定不变

轮次 2 已指出产物中的 `file:line` 在 rc.3/rc.4 提交后过期。本轮用符号检索**独立复现**，未依赖轮次 2 的结论表。

相关提交：`28ed798`（rc.3 portable）、`3e40931`（session routing 修复）、`f8997b2`（session recovery / rc.4）。

| 产物引用 | 本轮实测当前位置 | 复现结果 |
|---|---|---|
| `client.js:1508-1511` `service.ensureSession({folder})` | `client.js:2653` `service.ensureSession({ folder: workspace.path, sessionId: rootId })` | 调用仍在，位移 |
| `org-model.js:1008-1012,1056-1062` `sessionController.prompt` | `org-model.js:521-545` `mainDelivery()`，`mechanism:'session-controller-prompt'`（`:542`） | 语义保留，函数化重构 |
| `org-model.js:1057,1100` 投递/落盘顺序 | `org-model.js:1104` 角色寻址校验 | 需重新定位 |
| `org-model.js:330-333,375-392` `chain` 串行化 | `org-model.js:368` `let chain = Promise.resolve()` | **风险仍在**，仅位移 |
| `org-model.js:1104` 角色寻址 | `org-model.js:1104` `body.target!=='commander'` → `ORG_ROLE_NOT_BOUND`（409） | 位置未变 |

**裁定层面影响：无。** 三项核心事实仍成立：

1. **普通主会话创建入口存在** — `client.js:2653` 仍调用 `service.ensureSession(...)`。
2. **主会话投递机制仍为 `sessionController.prompt`** — `org-model.js:512-545` 注释与 `mainDelivery()` 明确：main 走 `sessionController.prompt`（可唤醒冷会话），child 走 `subagents.prompt`（要求父 Agent 在线）。
3. **「普通会话双向通信」缺口判定仍成立** — `org-model.js:1104` 在 `body.target !== 'commander'` 时走 `ORG_ROLE_NOT_BOUND` 拒绝路径，即**不存在 project-commander → overall-commander 的回复投递分支**，与产物裁定一致。
4. **单实例串行化风险仍在** — `chain` 仍为每实例 `Promise.resolve()`（`org-model.js:368`）。

## 4. 本轮裁定

**AUDIT-001 产物有效，三项验收标准全部满足，应维持 `completed` 与已通过的 review 状态。** 本轮未发现需要推翻原裁定的证据，且轮次 2 的漂移结论已被独立复现。

需留痕的两个边界（与轮次 2 一致）：

1. **产物中的 `file:line` 已过期**，下游动作（尤其 SESS-008 验收脚本）必须按符号重新定位，不得直接按行号取证。本文件 §3 给出经本轮复测的新位置。
2. **产物本身未记录这些行号的新位置**，下游需引用本文件 §3 的映射表。

## 5. 与项目当前态的关系

- 项目 `session-link-review`：`active`，10 个任务中 9 个 `completed`、1 个 `in_progress`（`.\team.cmd status` 实测：`90% (9/10 tasks)`）。
- 唯一未完结任务：`SESS-008`「真实DSH普通会话双向闭环验收」（assignee `dsh-acceptance-session`），`review` 为 `null`、`summary` 为空。
- SESS-008 的 A→B 真实会话链路此前被**权限边界**（`session-root-service.js` 的 `management(auth, slot)` 要求调用方为 owner 或已绑定 `overall-commander`，而验收会话为项目子会话、bindings count=0）阻断，而非功能缺陷；解法为「由 owner 会话显式绑定 A 为 `overall-commander`，再由 A 派发至 B」。
- 另注：`GET /api/agent-team/session-link` 无 owner 凭据时返回 401，与不存在的探针路径同样返回 401 —— **401 只能证明鉴权层存在，不能证明路由存在**。

## 6. 本轮未做的事

- 未重复执行完整测试套件（证据已存在，且 §3 的符号检索已覆盖裁定相关的关键路径）。
- 未改写 `artifacts/AUDIT-001.md`，未触碰 SESS-008 的产物与验收脚本。
- 未创建会话、未调用模型、未读取或输出任何凭据。
