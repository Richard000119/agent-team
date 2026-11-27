# AUDIT-001 独立复核（复核轮次 2）

复核日期：2026-11-27（Asia/Shanghai）。执行身份：DSH Team Lead `lead`，任务 assignee `codex-workspace-review`。本轮**未**创建 DSH 会话、未调用模型、未部署、未改源码。

## 0. 账本状态与执行契约的两处受阻

执行契约要求「开工 `start-task` → 完成 `complete-task`」。两条命令**均已实际执行**，均被账本状态机拒绝：

| 命令 | 结果 | 拒绝来源 |
|---|---|---|
| `.\team.cmd start-task session-link-review AUDIT-001 --assignee codex-workspace-review` | `错误: 不能从 completed 状态启动任务` | `agent_team.py:271`（仅允许 `pending`/`blocked`） |
| `.\team.cmd complete-task session-link-review AUDIT-001 --summary "..."` | `错误: 只有 in_progress 任务可以提交完成；请先 start-task` | `agent_team.py:283`（仅允许 `in_progress`） |

**这不是权限故障，也不是模型不匹配**，而是 `AUDIT-001` 在本会话开始前已处于 `completed` 且 `review.approved=true`（reviewer `codex-commander`，2026-11-25T13:54:10+08:00）。账本状态机正确地拒绝了重复执行。因此本轮**不重跑、不改写既有产物**，改为对既有产物做独立复核并留痕。

> 注：`start-task` 的 `--assignee` 为必填参数，直接照抄契约原文（不带 `--assignee`）会先因参数缺失报错；补上后才是上面的状态拒绝。

## 1. 产物存在性与指纹

| 项 | 值 |
|---|---|
| 路径 | `projects/session-link-review/artifacts/AUDIT-001.md` |
| 字节 | 5967 |
| SHA256 | `E120C7E5355124403AF99DDCB76E0C6A17FAD62E435D2D0CF119E1876F12A6EC` |
| mtime | 2026-11-25T13:58:44+08:00 |
| git | 已被跟踪，提交 `b3a9ffc` |

产物为 **已跟踪文件**，非 untracked 临时文件，故 `git diff --stat` 之外另有 `git ls-files --error-unmatch` 佐证。

## 2. 验收标准逐条核对

任务字段原文：`区分源码实现与真实宿主可用；核实普通会话创建与通信缺口；记录测试结果及证据路径`

| # | 验收要求 | 产物对应位置 | 判定 |
|---|---|---|---|
| AC1 | 区分源码实现与真实宿主可用 | §裁定 能力矩阵 5 行，逐行区分「源码事实」与「裁定」，并显式声明「accepted 只能证明宿主收件，不能代表业务完成」「落盘 hash 一致或差异均不证明当前进程加载状态」 | **满足** |
| AC2 | 核实普通会话创建与通信缺口 | §裁定 第 1/4 行给出普通主会话创建入口与「普通会话之间双向通信」的缺口裁定（无 overall-commander 投递分支）；§审查结果 3 条缺陷按严重度分级并附文件位置 | **满足** |
| AC3 | 记录测试结果及证据路径 | §验证与历史证据 记录 JS/Python 全量的实际失败用例名与错误码，并明确「不能引用历史全绿作为本轮通过」；§下一步安排给出 PLAN-001..005 的依赖、角色与验收 | **满足** |

产物内引用的全部证据路径，本轮逐一验证存在：

```
projects/session-link-review/artifacts/commander-verification.md   True
plugin/dsh-agent-team/src/client.js                              True
plugin/dsh-agent-team/src/org-model.js                           True
plugin/dsh-agent-team/src/index.js                               True
plugin/dsh-agent-team/src/model-dispatch-api.js                  True
tools/workbench-v11/artifacts/P4-013-minimax-followup.md          True
```

## 3. 复核发现：产物中的源码行号已过期（结论未受影响）

产物（2026-11-25）给出的 file:line 定位，在当前源码（经 SESS-003~006 及 rc.3/rc.4 提交 `28ed798`/`3e40931`/`f8997b2` 变更后）**已发生位移**。这是「源码漂移」，不是产物写错：

| 产物引用 | 当前位置 | 说明 |
|---|---|---|
| `client.js:1508-1511` `service.ensureSession({folder})` | `client.js:2645-2646` | 调用仍在，位移 +1137 行 |
| `client.js:1523-1533` `ctx.remote.session.prompt` | 已不在 client.js | 该调用点被重构迁移 |
| `org-model.js:1008-1012,1056-1062` `sessionController.prompt` | `org-model.js:519-543` `mainDelivery()` / `mechanism:'session-controller-prompt'` | 语义保留，函数化重构 |
| `org-model.js:1057,1100` 投递/落盘顺序 | `org-model.js:1104` 附近为角色寻址校验 | 需重新定位 |
| `org-model.js:330-333,375-392` `chain` 串行化 | `org-model.js:368` `let chain = Promise.resolve()`、`:411`、`:426` | **风险仍在**，仅位移 +38 行 |
| `index.js:145-170` 子成员消息 | `index.js:145-171` | 基本未位移 |

**裁定层面的影响：无。** 按符号重新定位后，三项核心事实仍成立：

1. **普通主会话创建入口存在** — `client.js:2645-2646` 仍调用 `service.ensureSession({ folder: workspace.path, sessionId: rootId })`。
2. **主会话投递机制仍为 `sessionController.prompt`** — `org-model.js:510-543` 的注释与 `mainDelivery()` 明确：main 走 `sessionController.prompt`（可唤醒冷会话），child 走 `subagents.prompt`（要求父 Agent 在线）。这是「源码实现存在」的证据。
3. **「普通会话双向通信」缺口判定仍成立** — `org-model.js:519-543` 明确 main 的投递语义是「向主会话投递指令」，方向单一；`org-model.js:1104` 的角色寻址在 `body.target !== 'commander'` 时走 `ORG_ROLE_NOT_BOUND` 拒绝路径，即**不存在 project-commander → overall-commander 的回复投递分支**，与产物裁定一致。
4. **单实例串行化风险仍在** — `chain` 仍是每实例 `Promise.resolve()`，`org-model.js:368/411/426` 可见。

## 4. 本轮裁定

**AUDIT-001 的产物有效，验收标准满足，可以维持 `completed` 与已通过的 review 状态。** 本轮未发现需要推翻原裁定的证据。

需要留痕的两个边界：

1. **产物中的 file:line 已过期**，任何据此定位的下游动作（尤其 SESS-008 的验收脚本）必须按符号重新定位，不能直接按行号取证。本轮已给出对应的新位置。
2. **产物本身未记录这些行号的新位置**，若下游任务需要，可引用本文件 §3 的映射表。

## 5. 与项目当前态的关系

- 项目 `session-link-review`：`active`，10 个任务中 9 个 `completed`、1 个 `in_progress`。
- 唯一未完结任务为 `SESS-008`「真实DSH普通会话双向闭环验收」（assignee `dsh-acceptance-session`），其 `review` 仍为 `null`、`summary` 为空。
- 既有证据显示 SESS-008 的 A→B 真实会话链路**被权限边界阻断而非缺陷**：`session-root-service.js` 的 `management(auth, slot)` 要求调用方为 owner 或已绑定 `overall-commander`，而验收会话是项目子会话（bindings count=0），故 `ensureRoot` 首步即 403 `MANAGEMENT_FORBIDDEN`。交接文档指定的解法是「由 owner 会话显式绑定 A 为 `overall-commander`，再由 A 派发至 B」。
- 另注：`GET /api/agent-team/session-link` 无 owner 凭据时返回 401，与不存在的探针路径同样返回 401——**401 只能证明鉴权层存在，不能证明路由存在**；静态证据为 `src/index.js` 的 `ctx.connection.fetch.register({path:...})` 注册了 3 条路由。

## 6. 本轮未做的事

- 未重新执行 `start-task` / `complete-task`（账本状态机拒绝，理由见 §0）。
- 未改写 `artifacts/AUDIT-001.md`，未触碰 SESS-008 的产物与验收脚本。
- 未创建会话、未调用模型、未读取或输出任何凭据。
