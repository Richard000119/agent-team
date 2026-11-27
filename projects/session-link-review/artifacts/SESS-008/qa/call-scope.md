# SESS-008 AC4 调用范围次数表（可读版）

- 生成时间：2026-11-27T16:39:40.688392+08:00
- 方法：所有计数均由 qa\raw 下带时间戳的原始输出机器读出；不可观测项 count=null 且标 observability=unobservable，不做估数。

## 来源代号

- **S1** — `raw/20261127-162426-stores.json (messages.sqlite3 + roots.sqlite3, mode=ro)`
- **S2** — `raw/20261127-162751-ac3-cross-workspace-restart.json (roots.sqlite3 mode=ro)`
- **S3** — `work/r2/{A,B}-session.v4.jsonl (由只读副本多帧 zstd 解码)`
- **S4** — `raw/20261127-162459-host-facts.log`
- **S5** — `raw/20261127-162532-restart-markers-1127.log`
- **S6** — `本验收 Worker 本次自述（逐条命令记录）`

## 次数表

| # | 操作 / 工具 | 次数 | 会话 / 工作区 | 时间 | 来源 | 备注 |
|---|---|---|---|---|---|---|
| 1 | command_message_send (发起通信, 落入 messages 表) | 2 | A(session-11f22f91) + B(session-c44cb228) | 2026-11-27T06:04:46.943Z / 06:04:51.834Z | S1 messages.sqlite3(mode=ro) | 两条均为 accepted；本轮(16:24 复读)行数与 14:16:15 的 mtime 均未变，证明本轮验收未发消息 |
| 2 |   └ message_events 事件 | 7 | 同上 | 2026-11-27T06:04:46.944Z ~ 06:04:51.959Z | S1 message_events | created/dispatching/delivery ×2 + replied ×1 + created/dispatching/delivery(reply) ×1 |
| 3 |   └ delivery_attempts 投递尝试 | 2 | 同上 | 2026-11-27T06:04:46.960Z / 06:04:51.855Z | S1 delivery_attempts | 两条 status=accepted |
| 4 | command_message_reply (回复) | 1 | B(session-c44cb228) | 2026-11-27T06:04:51.834Z | S1 messages.kind='reply' | reply_to=beac14bd..., hop=2；A 侧未产生回复(response_state=pending) |
| 5 | session_root_ensure / session_root_bind / org bind (绑定类操作) | 14 | workspace 24730db3 + 0020014b | 2026-11-27T(roots.sqlite3 mtime 15:31:04) | S2 roots.operations | action 直方图 = {ensure:2, bind:8, org-bind:4}；无任何 send 类 operation |
| 6 |   └ bindings 当前行 | 2 | project-commander / overall-commander | 读取时刻 16:27 | S2 roots.bindings | revision 5 / 3 |
| 7 |   └ slot_revisions 当前行 | 2 | 同上 | 读取时刻 16:27 | S2 roots.slot_revisions | revision 5 / 3 |
| 8 | 转录工具调用 [A]: bash | 33 | A | 2026-11-27T06:04Z 窗口 | S3 A-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 33 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 9 | 转录工具调用 [A]: grep | 1 | A | 2026-11-27T06:04Z 窗口 | S3 A-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 1 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 10 | 转录工具调用 [A]: list_agents | 1 | A | 2026-11-27T06:04Z 窗口 | S3 A-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 1 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 11 | 转录工具调用 [A]: read | 7 | A | 2026-11-27T06:04Z 窗口 | S3 A-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 7 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 12 | 转录工具调用 [A]: read_image | 1 | A | 2026-11-27T06:04Z 窗口 | S3 A-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 1 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 13 | 转录工具调用 [A]: web_fetch | 4 | A | 2026-11-27T06:04Z 窗口 | S3 A-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 4 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 14 | 转录工具调用 [A]: web_search | 1 | A | 2026-11-27T06:04Z 窗口 | S3 A-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 1 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 15 | 转录工具调用 [A]: working_directory | 1 | A | 2026-11-27T06:04Z 窗口 | S3 A-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 1 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 16 | 转录工具调用 [B]: bash | 3 | B | 2026-11-27T06:04Z 窗口 | S3 B-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 3 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 17 | 转录工具调用 [B]: command_message_inspect | 1 | B | 2026-11-27T06:04Z 窗口 | S3 B-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 1 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 18 | 转录工具调用 [B]: command_message_reply | 1 | B | 2026-11-27T06:04Z 窗口 | S3 B-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 1 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 19 | 转录工具调用 [B]: edit | 1 | B | 2026-11-27T06:04Z 窗口 | S3 B-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 1 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 20 | 转录工具调用 [B]: list_agents | 2 | B | 2026-11-27T06:04Z 窗口 | S3 B-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 2 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 21 | 转录工具调用 [B]: pwsh | 54 | B | 2026-11-27T06:04Z 窗口 | S3 B-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 54 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 22 | 转录工具调用 [B]: read | 20 | B | 2026-11-27T06:04Z 窗口 | S3 B-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 20 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 23 | 转录工具调用 [B]: subagent | 2 | B | 2026-11-27T06:04Z 窗口 | S3 B-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 2 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 24 | 转录工具调用 [B]: write | 3 | B | 2026-11-27T06:04Z 窗口 | S3 B-session.v4.jsonl (tool/call.data.name) | 对应 tool/result 记录 3 条（按 callId 关联）；未关联到 callId 的 result 共 0 条 |
| 25 | DSH Desktop 进程数 (取样时刻) | 7 | host | 2026-11-27T16:24:59 / 16:25:02 | S4 Get-Process | 端口 43129 监听者仅 1 个：PID 757080 @ 16:15:16.315+08:00；其余为 renderer/子进程 |
| 26 | 宿主重启 (2026-11-27 当天) | 16 | host | 02:32:21Z ~ 08:15:16Z | S5 harness.log '[desktop] starting' | 简报称'只允许引用 06:10:58Z 那一次'与日志事实不符；当日共 16 次宿主启动 |
| 27 | 本轮 Worker 主动重启宿主 | 0 | worker session | 16:23~16:35 | S6 本次自述 + S5 日志比对 | 本轮未执行任何 stop/kill/start；16:15:16 的重启发生在本轮开始前，且非本人所为 |
| 28 | 本轮 Worker 安装/卸载/升级包 | 0 | worker session | 16:23~16:35 | S6 本次自述 | 未执行 npm/pnpm install\|pack\|deploy；rc.17 的安装由他人在 16:14 完成 |
| 29 | 本轮 Worker 调用 command_message_send/reply/reconcile | 0 | worker session | 16:23~16:35 | S6 本次自述 + S1 行数未变 | messages 表行数与 mtime 与 14:16:15 基线完全一致 |
| 30 | 本轮 Worker 创建孙 Agent (subagent/subagent_fork/workflow) | 0 | worker session | 16:23~16:35 | S6 本次自述 | 未调用 |
| 31 | 本轮 Worker 修改 tasks.json/events.jsonl/management.json/workspace.json | 0 | worker session | 16:23~16:35 | S6 本次自述 | 未修改 |
| 32 | 本轮 Worker 写入 C:\Users\Administrator\AppData\Roaming\dsh-desktop\** | 0 | worker session | 16:23~16:35 | S6 本次自述 | 仅读取；唯一写入发生在 qa\work\r2（宿主会话文件的副本）与 qa\raw |
| 33 | 宿主运行期实测加载的 dsh-agent-team 版本 | **未核实** | host | - | 不可观测 | GET /api/agent-team 与 /api/agent-team/session-link 均返回 401 unauthorized，无版本查询通道 |
| 34 | A 对第 2 条消息的正式回复 (response_state 落为 replied 的那一次) | 0 | A(session-11f22f91) | - | S1 messages.response_state | reply 行 response_state 仍为 pending；A 的 turnOutline 第 5 轮明确写明'不向该线程回发消息' |
| 35 | 消息投递后的宿主侧执行归因 (execution_state) | **未核实** | host | - | 不可观测 | 两条消息 execution_state 均为 unknown，插件未落库执行归因；仅 transcript 有模型侧回应 |

> `**未核实**` = 该项在只读手段下不可观测（`observability=unobservable`），按要求不估数。
