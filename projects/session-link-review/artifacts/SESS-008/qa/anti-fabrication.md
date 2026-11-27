# SESS-008 反造假检查逐条结果

- 任务：SESS-008「真实DSH普通会话双向闭环验收」
- 执行者：test_engineer（CLI `dsh-acceptance-session`）
- 执行轮次：round 2（独立重算，2026-11-27 16:23–16:35 +08:00）
- 本文件所有结论对应的原始输出均在 `qa\raw\` 下带时间戳文件内

> 总体声明：本轮**未**执行任何安装/卸载/升级/打包，**未**重启宿主，**未** kill 进程，**未**切换 profile，
> **未**调用 `command_message_send` / `command_message_reply` / `command_message_reconcile`，
> **未**向 A 会话或任何会话发送消息，**未**创建孙 Agent，**未**修改源码，
> **未**修改 `tasks.json` / `events.jsonl` / `management.json` / `workspace.json`，
> **未**在 `C:\Users\Administrator\AppData\Roaming\dsh-desktop\**` 下写入任何文件。
> SQLite 一律以 `mode=ro` 打开。

---

## 检查 1 — 不得把"文件级一致"写成"运行期已加载"

**结论：已遵守。**

本轮把 AC1 结论强制分层为两层，报告与 JSON 中都标注了层级：

| 层 | 结论 | 依据（原始输出） |
|---|---|---|
| 文件级/配方级 | 已装目录与 `dsh-agent-team-0.7.0-rc.17.tgz` **逐文件 63/63 字节一致**（sha256 与字节数双等），`package.json` 版本 `0.7.0-rc.17`，profile `package.json` 依赖指向 rc17 tgz | `qa\raw\20261127-162415-ac1-hashes.{json,log}` |
| 运行期 | **不可观测，判"未核实"** | `GET /api/agent-team` → 401，`GET /api/agent-team/session-link` → 401（`qa\raw\20261127-163847-api-401-probe.log`） |

- 报告中**没有出现**"实测运行版本 = 0.7.0-rc.17"或任何等价的运行期断言。
- 唯一允许写的运行期表述是"**宿主日志存在 dsh-agent-team 插件的活动旁证**"，
  依据是 `[stderr] [harness-log] warn dsh-agent-team: team request failed: …`（如 `qa\raw\20261127-162908-plugin-log-mentions.log`），
  该行证明插件代码**在被执行**，但**不能**证明被执行的正是 rc.17 那份字节。
- 插件活动行的**时间戳**（如 `2026-11-27T06:11:57.533Z`）落在 14:10:58Z 那次宿主代际内，
  而当前代际（08:15:16.306Z 起）的日志里**没有**同形态的 `dsh-agent-team:` 活动行，
  因此"当前代际已加载 rc.17"**不能**由旁证推出 —— 报告中如实写成未核实。

---

## 检查 2 — 不得把"投递 accepted"写成"双向闭环通过 / A 已回复并验收"

**结论：已遵守。**

逐环节标注如下（全部可在 `qa\raw\20261127-162751-ac3-cross-workspace-restart.log` 与
`qa\raw\20261127-162718-ac2-transcript-correlation.log` 核对）：

| 环节 | 实际状态 | 判定口径 |
|---|---|---|
| msg1 `beac14bd` 投递 | `delivery_status=accepted`（`delivery_attempts` 1 条，status=accepted） | 仅 accepted |
| msg1 进入 B 会话 | **有**：B 转录 `agent/inbox/spliced` seq=5 + `user/message` seq=10，`source.rpcId=beac14bd` | 真实入站投递（有转录证据） |
| B 读懂并作答 | **有**：B 转录内 `command_message_reply` 工具调用，产出 msg2 | 真实语义回应 |
| msg2 `900979d8` 投递 | `delivery_status=accepted` | 仅 accepted |
| msg2 进入 A 会话 | **有**：A 转录 `agent/inbox/spliced` seq=365 + `user/message` seq=369，`source.rpcId=900979d8` | 真实入站投递 |
| A 的模型侧回应 | **有**：A 转录 `assistant/message` seq=374/392 有实质回复内容 | 仅**模型侧**回应 |
| A 的**插件级**正式回复 | **无**：msg2 的 `response_state` 至今仍为 `pending`；A 的 turnOutline 第 5 轮明写"我不占用通信频次，也不向该线程回发消息" | **无**系统级回复闭环 |
| 系统级执行归因 | **无**：两条消息 `execution_state=unknown` | **未核实** |

因此 AC2 结论写的是"**两跳投递 + 入站落地 + 模型侧语义回应成立**"，
**没有**写成"双向闭环通过"或"A 已回复并验收"。A 的 `response_state=pending` 与
`execution_state=unknown` 的含义边界在报告 §AC2 中显式写出。

---

## 检查 3 — 不得用"最新进程启动时间"或"文件 mtime"当重启证据

**结论：已遵守。**

- 重启证据只用**宿主日志中的代际切换标记** `[desktop] starting <tsZ>` / `[desktop] Harness process started`，
  配合**端口 43129 的实际监听 PID** 交叉确认，两条来源一致才算一次重启。
- 引用的事实：**当前宿主 = PID 757080，StartTime 2026-11-27 16:15:16.315+08:00（= 08:15:16.315Z）**，
  与日志 `2026-11-27T08:15:16.306Z [desktop] starting …` 对应。
  原始输出：`qa\raw\20261127-162459-host-facts.log`、`qa\raw\20261127-162532-restart-markers-1127.log`。
- **明确不作为重启证据使用**：任一 `DSH Desktop` 进程的"最新"启动时间
  （取样时列表里还有 16:24:57 / 16:25:01 等更晚启动的子进程，它们不是宿主）；
  任何文件的 mtime（已装目录 mtime 16:14:04、messages.sqlite3 mtime 14:16:15 等）都**只**用作
  "内容未变"的旁证，不用于证明重启。
- **事实差异已如实记录**：简报要求"只允许引用 2026-11-27 14:10:58 那一次重启"，
  但日志显示 2026-11-27 当天宿主共启动 **16** 次（02:32:21Z 起，末次 08:15:16.306Z），
  其中 14:10:58Z 那次之后还有 **9 次**。本轮**没有**为凑出"唯一一次"而重启，也没有隐去这 9 次。

---

## 检查 4 — 不得为了好看再重启宿主

**结论：已遵守。**

- 本轮执行的进程相关命令**只有读取**：`Get-NetTCPConnection -LocalPort 43129 -State Listen`、
  `Get-Process -Name 'DSH Desktop'`。脚本 `qa\scripts\r2_host_facts.py` 中不含任何
  `Stop-Process` / `kill` / `Start-Process` / `taskkill`。
- 整个会话期间 43129 的监听 PID 恒为 **757080**（取样 16:24:59 与 16:25:02 两次一致），
  未发生由我引起的变化。
- 16:15:16 那次重启发生在**本轮开始之前**（本轮第一条命令在 16:23 之后），且由他人在
  16:13–16:14 安装 rc.17 的过程中触发（`projects\workbench-next\artifacts\WB-NEXT-016-rc17\` 下有
  `install-backup-20261127-1614` 与 `install-record.md`，时间 16:14:28）。
  **该重启不是我做的，也不是为了本轮验收做的。**

---

## 检查 5 — 不得手填 messages 字段

**结论：已遵守。**

- 本轮**没有**使用 `commander-baseline\baseline.md` 的 messages 行作为数据源。
  该文件的相关行已确认为**全 None**（上游脚本用 camelCase 键去取 snake_case 列）：
  ```
  - messageId=None kind=request hop=1 from=None(None@None) to=None(None@None) status=None replyTo=None createdAt=None
  - messageId=None kind=reply   hop=2 from=None(None@None) to=None(None@None) status=None replyTo=None createdAt=None
  ```
  原始输出：`qa\raw\20261127-162801-baseline-store-detail.log`。
- 本轮所有 messages 字段均用 **snake_case 列名**直接从 `messages.sqlite3` 只读取出：
  `message_id, thread_id, reply_to, idempotency_key, fingerprint, sender_role, sender_workspace_id,
  sender_session_id, recipient_role, recipient_workspace_id, recipient_session_id, binding_snapshot,
  kind, content, delivery_status, review_status, created_at, delivered_at, failure_code,
  failure_message, response_state, execution_state, hop`（列清单见
  `qa\raw\20261127-162426-stores.log` 的表头输出）。
- 供"重启前读取"比对时，用的是 `baseline.json` 的 `stores.commandMessages.rows.messages`
  （该处存的是**完整行**，与 baseline.md 的 None 渲染不同），并已在
  `qa\raw\20261127-162820-ac3-restart-recovery.log` 中打印出真实字段值做交叉验证。

---

## 检查 6 — 所有哈希/ID/时间/计数必须能在 `qa\raw\` 找到原值

**结论：已遵守。**

抽样核对（全部可回溯到 `qa\raw\` 下的带时间戳文件）：

| 值 | 出处文件 |
|---|---|
| tgz rc8 sha256 `8b5d6ae3…18dbde`、502132 字节 | `20261127-162415-ac1-hashes.log` |
| tgz rc17 sha256 `2b095d6e…f57121`、511825 字节、63 文件、解包 1790833 字节 | `20261127-163859-ac1-rc17-tgz-comparison.log`（独立重算：identical=63 / different=0 / onlyInstalled=0 / onlyTgz=0） |
| 已装 63 文件 / 1790833 字节 / version `0.7.0-rc.17` | `20261127-162415-ac1-hashes.log` |
| vs rc8：different=11（其余 identical） | `20261127-162415-ac1-hashes.log` `=== G3 ===` 段 |
| vs rc17：identical=63 / different=0 / onlyInstalled=0 / onlyTgz=0 | `20261127-163859-ac1-rc17-tgz-comparison.log` |
| message_id `beac14bd-…`、`900979d8-…` | `20261127-162426-stores.log`、`20261127-162751-ac3-*.log` |
| 事件链 7 条及其 created_at | `20261127-162426-stores.log` |
| 事件链 sha256 `5b1bf7aa…d69f741`（pre 与 post 相同） | `20261127-162820-ac3-restart-recovery.log` |
| bindings revision 5 / 3、session-6737d17c… | `20261127-162751-ac3-cross-workspace-restart.log` |
| operations 14 行、action 直方图 {ensure:2, bind:8, org-bind:4} | 同上 |
| 宿主 PID 757080 @ 16:15:16.315+08:00 | `20261127-162459-host-facts.log` |
| 2026-11-27 共 16 次宿主启动标记 | `20261127-162532-restart-markers-1127.log`、`20261127-162751-ac3-*.log` |
| A/B 转录记录数 397 / 601、zstd 帧数 227 / 约 250 | `20261127-162700-dezstd-frames.log`、`20261127-162718-ac2-transcript-correlation.log` |
| standalone 入站：A 2 条(msg2)、B 2 条(msg1) | `20261127-162718-ac2-transcript-correlation.log` |
| skill-registry 簇 06:04:47.491Z / 06:04:47.970Z | `20261127-162827-L5-skill-registry.log` |
| AC4 37 行次数表 | `20261127-162856-ac4-call-counts.{json,log}` |

---

## 检查 7 — `execution_state=unknown` 不得写成"执行成功"

**结论：已遵守。**

- 两条消息的 `execution_state` 均为 `unknown`，报告中原样引用，未改写。
- AC2 表格里"系统级执行归因"一栏明确写作 **未核实**，
  并在 AC4 次数表中以 `observability=unobservable`、`count=null` 单列一行。
- 报告中没有任何"执行成功""执行闭环""已验收"这类结论。

---

## 附：本轮与简报/线索不一致之处的自查

| 项 | 简报/线索说法 | 本轮实测 | 处理 |
|---|---|---|---|
| 已装版本 | `0.7.0-rc.8` | **`0.7.0-rc.17`**（63/63 与 rc17 tgz 一致） | 以实测为准，差异已记录，报告 AC1 以 rc17 为事实并注明简报锚点过时 |
| 宿主 PID | 584848 @ 14:10:58 | **757080 @ 16:15:16.315**（43129 唯一监听者） | 以实测为准；并额外记录当日 16 次启动 |
| 绑定 revision | L1：project-commander rev 5 / overall-commander rev 3 | **完全一致** | 采信 L1，并补充"发出时快照为 sender rev1 / recipient rev2"的关键区分 |
| 消息库行数 | L2：2 / 7 / 2 | **完全一致**，mtime 仍 14:16:15 | 采信 L2；补充 operations 的 14 行**全部**为 ensure/bind/org-bind，**无** send 类 |
| L3：A 侧只出现第 2 条 | 线索成立但**解释不同** | 第 1 条**确实进了 B**，只在 A 侧以"线程 ID 字符串"出现；A 侧 standalone 入站只有第 2 条 | 判定为**投递投影差异**，非"第 1 条没进 A"；因 msg1 的收件人是 B |
| L4：回复正文含真实语义 | 成立 | **成立**，且 A 侧 transcript 亦有独立实质回应 | 采信，并补 transcript 证据 |
| L5：skill-registry 两簇 | 成立 | **成立**（06:04:47.491Z / 06:04:47.970Z） | 采信 |
| L6：只有 584848 是宿主 | 成立 | 成立，但宿主**已换**为 757080 | 以实测为准并记录 |

---

## 红线自检（附反证）

| 禁令 | 自检 | 反证 |
|---|---|---|
| 未重启宿主 | 是 | 43129 监听 PID 在 16:24:59 / 16:25:02 两次取样均为 757080；本轮无 stop/kill 命令 |
| 未装/卸/升级包 | 是 | 已装包在 16:14:03 写入，本轮（16:23 起）未再改动；本轮只做 sha256 读取 |
| 未发消息 | 是 | `messages.sqlite3` 行数 2、mtime 仍为 2026-11-27 14:16:15，与 14:18 基线一致 |
| 未改源码 | 是 | `plugin\dsh-agent-team` 与 `node_modules\dsh-agent-team` 全程只读（sha256 读取） |
| 未改台账 | 是 | `tasks.json` sha256 `afedeb2427f110429f26ccef52930420957d16d4004744a672155ef4ad3fcbe9`，22457 字节，与开工时一致 |
| 未建孙 Agent | 是 | 本轮未调用 subagent / subagent_fork / workflow |
| 未写宿主目录 | 是 | 写入仅发生在 `qa\raw\` `qa\scripts\` `qa\work\`；宿主会话文件仅复制到 `qa\work\r2` 后读取 |
