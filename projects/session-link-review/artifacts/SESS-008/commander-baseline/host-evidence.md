# SESS-008 · Commander 采集的宿主侧事实（只读取证）

采集时间：2026-11-27 14:16–14:20 +08:00
采集身份：Commander（本会话 `session-c44cb228-abd0-4532-be41-91786174037c`，绑定 `project-commander` rev2，工作区 `24730db3-5382-4239-b570-8ab946ad1bd5`）

> 本文件只记录实际观测值；推断一律标注「推断」。

## 1. 安装与加载

| 项 | 实测值 | 来源 |
|---|---|---|
| 已装路径 | `C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team` | 文件系统 |
| 已装版本 | `0.7.0-rc.8` | 已装 `package.json` |
| 已装文件/字节 | 63 / 1755329 | 递归 SHA256 清单 |
| 候选 tgz | `projects/workbench-next/artifacts/WB-NEXT-016-rc8/dsh-agent-team-0.7.0-rc.8.tgz` | 文件系统 |
| tgz SHA256 | `8b5d6ae3c79ae58d083613c11b0ad59a6847f522c0d76d6792fb32691918dbde` | 对 tgz 文件本体哈希 |
| 已装 vs tgz | identical=63, different=0, onlyInstalled=0, onlyTgz=0 | 逐文件 SHA256 比对 |
| 工作区源码 vs tgz | identical=63, different=0 | 逐文件 SHA256 比对 |

宿主进程事实：

| 项 | 实测值 |
|---|---|
| 当前宿主 PID | 584848 |
| 当前宿主启动 | 2026-11-27 14:10:58.973 +08（进程 CreationDate 14:10:58；harness.log 该行 `[2026-11-27T06:10:58.973Z] + 2988ms`） |
| 端口 | 127.0.0.1:43129 |
| 上一宿主 | 由 harness.log 反推约 13:57:20 启动（05:57:50.696Z − 30189ms），14:10:58 后被当前进程取代 |
| 安装时间 | 2026-11-27 13:54（README 记录；已装文件 mtime 13:53:57–13:53:58，与之一致） |

推断：两次宿主启动都在 13:54 安装之后，因此两个宿主生命周期都加载了 rc.8 的已装文件。**运行期版本字符串无法在无 owner 凭据时读取**（`GET /api/agent-team` 返回 401），此处不以 401 推断路由或版本。

## 2. 插件工具在本会话真实可见且已执行（非仅源码存在）

| 时间 | 工具 | 结果 |
|---|---|---|
| 14:04:51 | `command_message_reply`（本会话调用） | `ok:true`，消息 `900979d8-92da-4f0f-bf47-02c322e421a1` 投递 `accepted`，`deliveredAt 06:04:51.958Z` |
| 14:16（重启后） | `command_message_inspect`（本会话调用） | `ok:true`，返回同线程 2 条消息及事件链，见下 |

这两次调用发生在不同宿主生命周期（前者在 14:10:58 重启前，后者在重启后），说明工具注册与存储读取都真实可用。

## 3. A→B→A 关联证据（真实会话）

线程 `beac14bd-1c35-429d-a016-ce4f1f1b1360`：

| 环节 | 消息 ID | 方向 | 会话 | 工作区 | 状态 | 时间 |
|---|---|---|---|---|---|---|
| A→B | `beac14bd-1c35-429d-a016-ce4f1f1b1360` | overall-commander → project-commander | `session-11f22f91-9eac-4d9b-8f9b-075834db1250` → `session-c44cb228-abd0-4532-be41-91786174037c` | `0020014b-12a0-4848-b921-dd733eefbd98` → `24730db3-5382-4239-b570-8ab946ad1bd5` | `accepted`，hop=1，responseState=`replied` | 创建 06:04:46.943Z；投递 06:04:46.982Z |
| B→A | `900979d8-92da-4f0f-bf47-02c322e421a1` | project-commander → overall-commander | 反向 | 反向 | `accepted`，hop=2，`replyToMessageId=beac14bd-…` | 创建 06:04:51.834Z；投递 06:04:51.958Z |

事件链（`command_message_inspect` 返回，与 SQLite `message_events` 一致）：
`created → dispatching → delivery(accepted)`（A→B），随后 A→B 记录追加 `replied{replyMessageId=900979d8…}`；B→A 自身同样 `created → dispatching → delivery(accepted)`。

关联字段完整：`threadId`、`replyToMessageId`、`replyTo`、`idempotencyKey`、`fingerprint`、`bindingSnapshot`（含双方 bindingId/revision/slot/workspaceId/sessionId）、`attempts[].attemptId`。

## 4. 普通会话创建与绑定（owner 操作，来自 roots.sqlite3 `operations`）

| 时间 | 操作 | session | 说明 |
|---|---|---|---|
| 13:59:30.392Z | `ensure(mode:new, modelPolicy:explicit, selection=deepseek-official/deepseek-flash, reasoningEffort=high)` | 新建 `session-c44cb228-abd0-4532-be41-91786174037c` | state=`created`，`modelSideEffect=host-default-selection-save` |
| 13:59:46.355Z | `bind(project-commander, expectedRevision=0)` | 同上 | rev1 |
| 13:59:51.496Z | `bind(project-commander, expectedRevision=1)` | 同上 | rev2（当前） |
| 14:02:57.471Z | `ensure(mode:existing, modelPolicy:preserve)` | `session-11f22f91-…` | state=`created` |
| 14:03:00.750Z | `bind(overall-commander, expectedRevision=0)` | 同上 | rev1（当前） |

即：本次链路里的 B 会话是插件按显式模型真实新建的普通会话；A 是既有会话被登记复用。两条绑定都记录在 `bindings` 与 `slot_revisions`。

## 5. 重启恢复与跨工作区

- 绑定写入时间 13:59:30–14:03:00，消息写入 14:04:46–14:04:51，均在**当前宿主启动 14:10:58 之前**。
- 当前宿主（PID 584848）在 14:16 通过 `command_message_inspect` 读到同两条消息、同 ID、同事件链；`roots.sqlite3`/`messages.sqlite3` 中的记录也完整可读。
- 会话 A 与 B 分属不同工作区（`0020014b…` 与 `24730db3…`），消息记录显式保存双方 `senderWorkspaceId`/`recipientWorkspaceId`。

## 6. 调用范围与次数（本轮直至 14:20）

| 类别 | 次数 | 说明 |
|---|---|---|
| `command_message_reply` | 1 | 14:04:51，重启前 |
| `command_message_inspect` | 1 | 重启后 14:16，按 `conversationId` 查询该线程 1 次 |
| `command_message_send` | 0 | 本轮未新发请求 |
| `command_message_reconcile` | 0 | — |
| `session_root_ensure` / `session_root_bind` / `session_root_inspect` | 0 | 本轮未调用；绑定与创建均发生在 13:59–14:03（owner 操作） |
| 模型分派（model-dispatch） | 0 | 未调用 |
| 新建插件普通会话 | 0（本轮） | 13:59:30 新建 1 个（B），属上一轮操作 |
| 验收用真实 subagent 会话 | 见 QA 记录 | 由 Commander 用 DSH `subagent` 真实创建，session ID 在工作区报告中登记 |

## 7. 待 QA 复核的已知限制

1. owner 门禁：`GET /api/agent-team` 与 `/api/agent-team/session-link` 无 owner 凭据时返回 401，运行期 `capabilities` 未核实（不得以 401 断言路由存在）。
2. 宿主日志中可见 `dsh-agent-team: team request failed: 请选择主会话，而不是成员会话` 周期重试（约每 5s，14:11:57 起）——当前本会话是成员会话，工作台请求被拒；属加载后的真实行为，应如实记录，不影响工具层调用结论。
3. A 会话侧的实际“阅读/回复”由该会话真实执行；本文件只能证明投递与关联状态为 `accepted`/`replied`，不能证明 A 的回复内容经过人工验收。
