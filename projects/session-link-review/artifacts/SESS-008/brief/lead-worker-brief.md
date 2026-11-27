# SESS-008 Worker 委派指令（Lead → test_engineer）

- 任务：SESS-008「真实DSH普通会话双向闭环验收」
- 项目：`D:\技术研发部\agent-team\projects\session-link-review`
- CLI assignee 名：`dsh-acceptance-session`（role=test_engineer, team=qa）
- 产物目录（**只写这里**）：`projects\session-link-review\artifacts\SESS-008\qa\`
- 简报（必读全文）：`projects\session-link-review\artifacts\SESS-008\brief\qa-lead-brief.md`
- 备注：见 `projects\session-link-review\artifacts\SESS-008\brief\qa-lead-notes.md`
- 基线（待复核输入，非结论）：`projects\session-link-review\artifacts\SESS-008\commander-baseline\`

## 0. 本轮性质

**只验收、不实现。** 不改源码、不装包、不重启、不发消息。发现缺陷只记录不修复。

## 1. 硬红线（违反即本轮作废）

Worker **不得**：

1. 修改 `plugin\dsh-agent-team` 或已装 `node_modules\dsh-agent-team` 的任何文件；
2. 安装/卸载/升级/降级/重新打包（禁 `npm`/`pnpm` install、pack、deploy）；
3. 重启宿主、kill 进程、启停 DSH、切换 profile；
4. 调用 `command_message_send` / `command_message_reply` / `command_message_reconcile`；不得向 A 或任何会话发消息、不得唤醒 A；
5. 修改 `tasks.json` / `events.jsonl` / `management.json` / `workspace.json`；
6. 在 `C:\Users\Administrator\AppData\Roaming\dsh-desktop\**` 下写任何文件（只读允许）；
7. 创建孙 Agent（禁 `subagent` / `subagent_fork` / `workflow`）。

SQLite 只允许 `mode=ro` 打开。需要写操作才能验证的项，判 **未核实** 并写原因。

## 2. 四项验收（逐条独立判定）

判定只允许 **通过 / 未通过 / 未核实**。禁止"部分通过"这类含糊表述。

| # | 验收原文 | 必答内容 |
|---|---|---|
| AC1 | 记录安装包哈希与已加载状态 | 已装包绝对路径 + SHA256 + 字节数 + 逐文件清单；与 tgz 的逐文件比对（identical/different/onlyInstalled/onlyTgz）；"当前宿主生命周期已加载"的证据链；**必须区分"文件级事实"与"运行期实测"** |
| AC2 | A 到 B 再到 A 有真实会话及关联证据 | A/B 为两个真实存在、可分属不同工作区的会话；A→B 与 B→A 两条消息的 thread/replyTo/hop/bindingSnapshot/事件链完整；**必须指出哪些环节只是"投递成功"而无执行/人工验收证据** |
| AC3 | 跨工作区和重启恢复通过 | 跨工作区：双方 workspaceId 不同且磁盘上属不同会话目录；重启恢复：**写入在重启前、读取在重启后**，重启后读到同 ID 同事件链。**只允许引用 2026-11-27 14:10:58 那一次重启** |
| AC4 | 调用范围次数明确 | 调用次数表：工具/操作 × 次数 × 会话/工作区 × 时间 × 来源；`0 次`也要列；不可观测写"未核实"而非估数 |

## 3. Lead 已完成的独立预取证（**你要自己重算，不得直接采信**）

Lead 已在 2026-11-27 16:17–16:30 之间做过只读预取证。以下是**线索**，你必须用**自己的命令**复算并在 `qa\raw\` 留下原始输出；若与简报锚点或 Lead 线索不一致，**以你自己的原始输出为准**并记录差异原因。

### 3.1 关键线索 L1：绑定已在基线之后被改写（与简报锚点冲突，务必核实）

简报 §2 的锚点是 `project-commander → session-c44cb228 (rev 2)`。Lead 实测 `.agent-team-session-roots\roots.sqlite3`：

| slot | scope | session_id | revision | updatedAt |
|---|---|---|---|---|
| project-commander | 24730db3-5382-4239-b570-8ab946ad1bd5 | **session-6737d17c-0e1a-4622-8da3-14f300a615b5** | **5** | 2026-11-27T07:10:42.471Z |
| overall-commander | `*` | session-11f22f91-9eac-4d9b-8f9b-075834db1250 | **3** | 2026-11-27T07:31:04.306Z |

即：**project-commander 绑定已被重新指向 session-6737d17c（当前 Lead 自身会话）**，revision 2→5；overall-commander 同会话但 revision 1→3。
务必重算并明确回答：这两条消息**发出时**的绑定快照（bindingSnapshot 内 revision）分别是什么，与**当前**绑定 revision 是否已经不同，差异对 AC2/AC3 结论有什么影响。

### 3.2 关键线索 L2：消息库未被本轮改动

`.agent-team-command-messages\messages.sqlite3`：messages=2 / message_events=7 / delivery_attempts=2。
messages 表 mtime 2026-11-27 14:16:15，本轮前后**行数不变**——这是"本轮未发消息"的关键反证之一，请自行重算并落原始输出。
对比：`.agent-team-session-roots\roots.sqlite3` operations 行数由基线 5 增至 14（bindings=2, slot_revisions=2）。
**必须判定**：operations 的增长是否属于"发消息"行为，还是属于 session_root_ensure/bind 这类绑定操作。给出你的判定依据。

### 3.3 关键线索 L3：A 侧会话记录里确有入站消息与真实回应

`.agent-team-session-roots` 旁侧宿主目录：
`C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\storages\session_projcache\sessions\session-11f22f91-9eac-4d9b-8f9b-075834db1250.json`
其中 `record.rows.turnOutline.val.turns[4]`（turn=5, seq=366）：
- prompt 开头为 `[指挥通信] 消息 ID：900979d8-92da-4f0f-bf47-02c322e421a1…`（outline 里是**截断**的）
- response 为 A 的**实质性回应**（非空转），提到"这条是指挥通信回执…我不占用通信频次"
该文件里能搜到 `900979d8-92da-4f0f-bf47-02c322e421a1`，但**搜不到** `beac14bd-1c35-429d-a016-ce4f1f1b1360`（即 A→B 那条原始请求不在 A 的 turnOutline 里）。
**必须判定**：A 的 turnOutline 只出现第 2 条消息（reply），没出现第 1 条（request）——这说明什么？是"入站注入只走消息通道不写入 turnOutline"，还是"第 1 条确实没进 A 的会话"？给出你的判定依据，不要臆断。

### 3.4 关键线索 L4：回复正文含真实语义内容（不是空回执）

messages 表 kind='reply' 那一行的 `content` 全文为：
```
已收到，通信链路正常。

身份信息：
- 角色：Team Lead，名称 "lead"
- 运行模型：deepseek-flash
- 工作区：D:\技术研发部\agent-team（Agent Team MVP，主会话为 Commander，我是其下的 Lead）
- 当前状态：running，会话内仅我 1 个成员（list_agents 返回 ["lead"]），无待处理任务
…
```
这是**真实 agent 在被投递后读懂请求并作答**的产物。请核实并把它作为 AC2 的核心证据，同时**如实指出** `response_state=pending`、`execution_state=unknown` 的含义边界：内容真实 ≠ 系统级执行归因已闭环。

### 3.5 关键线索 L5：宿主日志有两组与两次投递对应的 skill-registry 重建

`C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log`（约 38MB，203221 行，覆盖到 2026-11-27T08:21Z）中，`skill-registry` 警告行成簇出现在：
- `2026-11-27T06:04:47.491Z`（msg1 delivery 06:04:46.982Z 之后 16ms）
- `2026-11-27T06:04:52.716Z`（msg2 delivery 06:04:51.959Z 之后 ~760ms）
这是宿主自身日志对"两次投递确实落进了活会话并触发了 turn"的旁证。请自己复核时间戳与因果对应关系。

### 3.6 关键线索 L6：宿主进程

端口 43129 监听者 = PID **584848**，`DSH Desktop.exe`，startTime **2026-11-27 14:10:58.422**（与 AC3 唯一允许引用的那次重启一致）。
机器上同时有多个 `DSH Desktop` 进程（pid 572000 / 571824 / 582212 / 584848 / 585560 等），**只有 584848 是宿主**。不要用"最新进程"当宿主。
注意日志里 14:11:05 有一组 ESM 加载错误（`ctx.subagents.registerContinuableSetup is not a function`），那是**旧 generation 0.1.15** 的记录；当前 live generation 是 `nanmicoder+dsh-agent-teams+0.1.31+0ba5859d28d0`。必须核实"当前宿主是否加载了 dsh-agent-team 0.7.0-rc.8"，且**不得**写成"实测运行版本 = 0.7.0-rc.8"。

## 4. 你必须重算的 7 组命令（简报 §4.2）

自己重写脚本并落 `qa\raw\<YYYYMMDD-HHMMSS>-<name>.{log,json}`：

1. 已装目录逐文件清单 + SHA256 + 总字节数
2. tgz SHA256 + 压缩字节数 + 解包后文件数/字节数
3. 已装 vs tgz 逐文件比对（identical/different/onlyInstalled/onlyTgz）
4. `.agent-team-session-roots\roots.sqlite3`（mode=ro）：bindings / slot_revisions / operations 全量
5. `.agent-team-command-messages\messages.sqlite3`（mode=ro）：messages / message_events / delivery_attempts 全量
6. 宿主进程与端口（43129）事实
7. harness.log 时间窗扫描（两次投递前后 ±5 分钟）+ A/B 会话记录检索

## 5. 反造假检查（必须逐条执行并写进报告）

1. **不得**把"文件级一致"写成"运行期已加载"。AC1 结论必须分层。
2. **不得**把"投递 accepted"写成"双向闭环通过 / A 已回复并验收"。逐环节标注哪些只有 accepted。
3. **不得**用"最新进程启动时间"或"文件 mtime"充当重启证据；只用 PID 584848 @ 14:10:58。
4. **不得**为了好看再重启宿主；只用已发生的那一次。
5. **不得**手填 messages 字段。注意：`commander-baseline\baseline.md` 的 messages 行全是 `None`（脚本用 camelCase 取 snake_case 列），**照抄即造假**——必须自己用 snake_case 列名重查。
6. 所有哈希/ID/时间/计数必须能在 `qa\raw\` 找到原值。
7. `execution_state=unknown` 不得写成"执行成功"。

## 6. 产物清单（必须全部落地）

```
qa\acceptance-report.md        四项判定 + 证据索引 + 调用次数表 + 缺口 + 建议裁定
qa\ac1-package-hashes.json      包/加载证据
qa\ac2-ab-ba-messages.json      A→B→A 消息与关联证据
qa\ac3-cross-workspace-restart.json
qa\ac4-call-counts.json         调用次数表
qa\call-scope.md                AC4 可读表
qa\anti-fabrication.md          反造假检查逐条结果
qa\scripts\*.py|*.ps1           你自己的脚本
qa\raw\*.log|*.json             全部原始输出（带时间戳文件名）
qa\work\                        中间产物（解包目录等），可保留
```

已有 `qa\raw\`、`qa\scripts\`、`qa\work\` 中 14:24 的前一轮产物（同一个 task 的早期 Worker）。你可以复用脚本，但**必须重跑并产生新的带时间戳原始输出**；不得直接引用旧文件作为本轮结论。

## 7. 回复模板（≤20 行，不贴长日志）

```
SESS-008 Worker 报告
- AC1 <通过/未通过/未核实>：<一句理由>
- AC2 <通过/未通过/未核实>：<一句理由>
- AC3 <通过/未通过/未核实>：<一句理由>
- AC4 <通过/未通过/未核实>：<一句理由>
- 与简报锚点/L1–L6 线索的差异：<逐条，一句话>
- 红线自检：未重启/未装包/未发消息/未改源码/未建孙 Agent = 是/否（附反证）
- 建议裁定：<通过验收 / 退回补证 / 判定未通过>
- 产物路径：<qa\** 关键文件>
```
