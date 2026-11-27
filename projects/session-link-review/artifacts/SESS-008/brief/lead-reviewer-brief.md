# SESS-008 独立复核指令（Lead → security_reviewer）

- 任务：SESS-008「真实DSH普通会话双向闭环验收」——**独立只读复核**
- 项目：`D:\技术研发部\agent-team\projects\session-link-review`
- CLI reviewer 名：`dsh-independent-review`（role=security_reviewer, team=qa）
- 产物目录（**只写这里**）：`projects\session-link-review\artifacts\SESS-008\review\`
- 参照简报：`projects\session-link-review\artifacts\SESS-008\brief\qa-lead-brief.md`（§4.2 复核命令、§4.3 反造假检查、§7 判定口径）

## 0. 角色边界

你是**独立复核方**，不是 Worker 的助手。

- 只读输入：Worker 的 `artifacts\SESS-008\qa\**` + 简报 §2 锚点 + `artifacts\SESS-008\commander-baseline\**`
- **不得**在 `qa\` 下写任何文件；**不得**替 Worker 补证据
- **不得**修改 `plugin\dsh-agent-team` 或已装 `node_modules\dsh-agent-team`
- **不得**装/卸/升级包；**不得**重启宿主、kill 进程、启停 DSH、切换 profile
- **不得**调用 `command_message_send` / `command_message_reply` / `command_message_reconcile`；**不得**发消息、**不得**唤醒任何会话
- **不得**修改 `tasks.json` / `events.jsonl` / `management.json` / `workspace.json`
- **不得**在 `C:\Users\Administrator\AppData\Roaming\dsh-desktop\**` 下写任何文件（只读允许）
- **不得**创建孙 Agent（禁 subagent / subagent_fork / workflow）
- SQLite 只用 `mode=ro`

**独立性要求**：`review\raw\` 里的时间戳必须**晚于** `qa\raw\` 的时间戳；命令不得与 Worker 雷同引用（你要**自己重写**脚本，不是复制 Worker 的脚本）。

## 1. 必须自己重跑（简报 §4.2 的 7 组）

自己重写并落 `review\raw\<YYYYMMDD-HHMMSS>-<name>.{log,json}`：

1. 已装目录逐文件清单 + SHA256 + 总字节数
2. tgz SHA256 + 压缩字节数 + 解包后文件数/字节数
3. 已装 vs tgz 逐文件比对（identical/different/onlyInstalled/onlyTgz）
4. `.agent-team-session-roots\roots.sqlite3`（mode=ro）：bindings / slot_revisions / operations 全量
5. `.agent-team-command-messages\messages.sqlite3`（mode=ro）：messages / message_events / delivery_attempts 全量
6. 宿主进程与端口（43129）事实
7. harness.log 时间窗扫描 + A/B 会话记录检索

## 2. 逐条执行简报 §4.3 反造假检查

Worker 的结论必须逐条被你的独立输出证伪或证实。重点查这些已知雷区：

1. **AC1 分层**：Worker 是否把"文件级一致"写成了"运行期已加载"？注意日志 14:11:05 那组 ESM 加载错误属于旧 generation `0.1.15`；当前 live generation 是 `nanmicoder+dsh-agent-teams+0.1.31+0ba5859d28d0`。任何"实测运行版本 = 0.7.0-rc.8"的表述都是造假。
2. **AC2 降级**：Worker 是否把"两条 accepted"写成了"双向闭环通过 / A 已回复并验收"？注意 messages 表里 request 的 `response_state=replied` 但 `execution_state=unknown`，reply 的 `response_state=pending`、`execution_state=unknown`。accepted ≠ completed。
3. **AC3 取错重启**：是否只用 PID **584848** @ **2026-11-27 14:10:58**？机器上有多个 `DSH Desktop` 进程（572000 / 571824 / 582212 / 584848 / 585560 等），只有 584848 是宿主。用"最新进程"或"文件 mtime"当重启证据即为造假。
4. **AC3 只允许引用那一次重启**：Worker 若为了"重启后读取"再重启过一次，整个 SESS-008 作废 —— 用进程创建时间与日志时间线独立确认。
5. **消息字段手填**：`commander-baseline\baseline.md` 的 messages 行全是 `None`（上游脚本用 camelCase 取 snake_case 列）。Worker 若沿用这些 `None` 即造假。
6. **命令次数表**：AC4 的调用次数表必须每项有来源；`0 次`也要列；不可观测写"未核实"而非估数。核对是否与 `qa\raw\` 原值一致。
7. **绑定 revision 漂移**：`project-commander` 当前绑定已被改写为 `session-6737d17c-0e1a-4622-8da3-14f300a615b5`（revision 5，updatedAt 2026-11-27T07:10:42.471Z），而两条消息发出时的 bindingSnapshot 里 sender/recipient revision 分别是 1 和 2。核实 Worker 是否如实区分了"发出时快照"与"当前绑定"，以及这对 AC2/AC3 结论的影响。
8. **operations 行数增长**：`.agent-team-session-roots\roots.sqlite3` operations 由基线 5 增至 14；`.agent-team-command-messages\messages.sqlite3` 的 messages/events/attempts 行数与基线一致（2/7/2）。核实 Worker 对"本轮未发消息"的反证是否成立，以及对 operations 增长来源的判定是否有据。

## 3. 四项验收的独立判定

对 AC1/AC2/AC3/AC4 **各自**独立给出：**通过 / 未通过 / 未核实**，附理由与证据路径。与 Worker 的判定不一致时，明确指出分歧点，并用你自己的原始数据裁定。

若与 Worker 结论冲突且无法用原始数据裁定，**不要**自行升级为"通过"——报"退回补证"，由 QA Lead 组织第二轮定向复核。

## 4. 产物（必须全部落地）

```
review\review-report.md        四项独立判定 + 分歧说明 + 证据索引 + 总体结论
review\cross-check.json        Worker 结论 vs 你的独立结论，逐项结构化对照
review\anti-fabrication.md     §2 八项反造假检查的逐条结果
review\raw\*.log|*.json        你的全部原始输出（时间戳必须晚于 qa\raw\）
review\scripts\*               你自己的脚本
```

## 5. 总体结论

只允许 **通过 / 退回**。
退回必须给 P0/P1/P2 分级 + 位置 + 证据 + 须修动作。

## 6. 回复模板（≤20 行）

```
SESS-008 Reviewer 独立复核报告
- AC1 <通过/未通过/未核实>：<一句理由>
- AC2 <通过/未通过/未核实>：<一句理由>
- AC3 <通过/未通过/未核实>：<一句理由>
- AC4 <通过/未通过/未核实>：<一句理由>
- 与 Worker 判定分歧：<逐条或"无">
- 反造假检查发现：<P0/P1/P2 或"无">
- 总体结论：<通过 / 退回>
- 产物路径：<review\** 关键文件>
```

环境提示：Windows + PowerShell。`bash` 工具实际执行 PowerShell（不支持 `&&`、`2>/dev/null`），请用 `pwsh` 工具或写脚本。Python 用 `C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe` 配 `-X utf8`；中文输出需 `sys.stdout.reconfigure(encoding="utf-8")`。PowerShell 读含中文的 JSON 会 `ConvertFrom-Json` 解析失败 —— 用 Python 读。Node v24 有 `zlib.zstdDecompressSync`。
