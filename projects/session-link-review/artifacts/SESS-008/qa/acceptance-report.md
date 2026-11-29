# SESS-008 验收报告 —「真实DSH普通会话双向闭环验收」

| 项 | 值 |
|---|---|
| 任务 | SESS-008（team=qa，role=test_engineer） |
| 执行者 | `dsh-acceptance-session`（test_engineer） |
| 执行轮次 | **round 2 —— 独立重算**（2026-11-27 16:23–16:35 +08:00） |
| 简报 | `artifacts\SESS-008\brief\lead-worker-brief.md`（§1 红线 / §2 AC / §3 L1–L6 / §5 反造假 / §6 产物 / §7 回执模板） |
| 原始输出 | `qa\raw\` 下 12 组带时间戳文件（16:24–16:31） |
| 产物 | `acceptance-report.md`、`ac1-package-hashes.json`、`ac2-ab-ba-messages.json`、`ac3-cross-workspace-restart.json`、`ac4-call-counts.json`、`call-scope.md`、`anti-fabrication.md`、`scripts\`、`raw\`、`work\` |

## 结论速览

| AC | 判定 | 一句话依据 |
|---|---|---|
| **AC1** 记录安装包哈希与已加载状态 | **未核实** | 文件级/配方级证据齐备且自洽（已装 = rc.17 tgz，63/63 逐文件 sha256+字节双等），但"当前宿主生命周期已加载"在只读手段下**不可观测**（API 401 无版本通道） |
| **AC2** A→B→A 真实会话与关联证据 | **通过** | 两个真实、不同工作区的会话；两跳 thread/replyTo/hop/bindingSnapshot/事件链完整，且**两跳都在对端转录里找到 standalone 入站落地记录**；但 A 的插件级正式回复**不成立**（`response_state=pending`） |
| **AC3** 跨工作区 + 重启恢复 | **通过** | workspaceId 与磁盘会话目录均不同；重启前后两次读取返回**相同 2 个 message id 与相同事件链**（sha256 一致，字段级差异 0），写在前读在后成立 |
| **AC4** 调用范围次数明确 | **通过** | 35 行表，工具×次数×会话/工作区×时间×来源五列齐全；0 次行显式列出；2 行不可观测项写"未核实"未估数 |

> AC1 判"未核实"而非"通过"的原因：`GET /api/agent-team` 与 `/api/agent-team/session-link` 均返回 **401 unauthorized**，不存在运行期版本查询通道；按简报红线，**不得**把"文件级一致"写成"运行期已加载"。文件级事实本身是确凿的（见 §AC1）。

---

## 与简报/线索的事实差异（必须先读）

简报 §2 的锚点已**过时**。按简报"以 Worker 自己的原始输出为准并记录差异原因"的要求，本轮以实测为准：

| 项 | 简报/线索 | 本轮实测 | 原始输出 |
|---|---|---|---|
| 已装版本 | `0.7.0-rc.8`，63 文件 / 1755329 字节 | **`0.7.0-rc.17`**，63 文件 / **1790833** 字节 | `raw\20261127-162415-ac1-hashes.log` |
| 已装 vs rc.8 tgz | 假定一致 | **52 相同 / 11 不同**（README.md、lib/client.js、src/client.js、src/index.js、src/model-dispatch-*.js 等） | 同上 G3 段 |
| 已装 vs rc.17 tgz | 未提 | **63 相同 / 0 不同 / 0 仅装 / 0 仅包**；rc17 tgz sha256 `2b095d6e…f57121`，511825 字节 | 同上 |
| profile 依赖 | 未提 | 指向 `…\WB-NEXT-016-rc17\dsh-agent-team-0.7.0-rc.17.tgz`；该目录含 `install-record.md`、`install-backup-20261127-1614` | `raw\20261127-162429-profile-recipe.log` |
| 宿主 PID / 重启 | 584848 @ 14:10:58，且"只允许引用这一次" | **PID 757080 @ 2026-11-27 16:15:16.315+08:00**（43129 唯一监听者）；当日宿主共启动 **16 次**，14:10:58 之后还有 **9 次** | `raw\20261127-162459-host-facts.log`、`raw\20261127-162532-restart-markers-1127.log` |
| tasks.json 状态 | 简报称 blocked | 实际 `in_progress`，`updated_at` 2026-11-27T14:24:09+08:00；`artifacts` 字段仍指向 0.5.8/0.6.0 时代路径（**陈旧历史值，不作证据**） | `projects\session-link-review\tasks.json` |
| L3 的解释 | "A 的 turnOutline 有第 2 条无第 1 条" | 现象成立，但**解释与线索不同**（见 §L3 裁决） | `raw\20261127-162718-ac2-transcript-correlation.log` |

**16:15:16 那次重启与 rc.17 的安装是他人于 16:13–16:14 完成的，不是本轮所为**（本轮第一条命令在 16:23 之后；`qa\work\r2` 内为宿主会话文件的**只读副本**）。

---

## §AC1 记录安装包哈希与已加载状态 —— **未核实**

### 文件级事实（可证）

| 项 | 值 |
|---|---|
| 已装路径 | `C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team` |
| `package.json` version / name | **`0.7.0-rc.17`** / `dsh-agent-team` |
| 文件数 / 总字节 | **63** / **1790833** |
| 文件 mtime 区间 | 2026-11-19 15:24:40.120 → **2026-11-27 16:14:03.203**（package.json） |
| 逐文件清单 | `ac1-package-hashes.json` → `layer1_fileAndRecipeFacts.installedFileManifest`（每项含 relPath / bytes / sha256 / mtimeLocal） |

**逐文件比对（已装 vs 候选 tgz）**

| 候选 | sha256 | 包字节 | 成员数 | 解包字节 | identical | different | 仅装 | 仅包 |
|---|---|---|---|---|---|---|---|---|
| `…WB-NEXT-016-rc8\…-0.7.0-rc.8.tgz` | `8b5d6ae3…18dbde` | 502132 | 63 | 1755329 | **52** | **11** | 0 | 0 |
| `…WB-NEXT-016-rc17\…-0.7.0-rc.17.tgz` | `2b095d6ece4ffedcc84d21a337a0fff82f371e8b3791545957aa9ea182f57121` | 511825 | 63 | 1790833 | **63** | **0** | **0** | **0** |

→ 已装目录**逐字节等于 rc.17**，与 rc.8 相差 11 个文件（其中 `package.json` 仅差 1 字节，即版本号 rc.8→rc.17）。

### 运行期（只读可观测范围）

- `GET http://127.0.0.1:43129/api/agent-team` → **401 unauthorized**
- `GET http://127.0.0.1:43129/api/agent-team/session-link` → **401 unauthorized**
- ⇒ **无任何运行期版本查询通道**，`runtimeVersionObservable = false`。
- 插件活动旁证（**旁证，非版本证据**）：宿主日志存在 `[stderr] [harness-log] warn dsh-agent-team: team request failed: …`（如 2026-11-27T06:11:57.533Z、04:33:51.251Z），证明插件代码**在被执行**；但这些行落在 14:10:58Z 那次代际内，**当前代际（08:15:16.306Z 起）未捕获到同形态活动行**，故不可推出"当前代际加载的正是 rc.17"。
- 当前代际启动时出现 8 条 `ERR_UNSUPPORTED_ESM_URL_SCHEME … Received protocol 'c:'`（08:15:21.611Z–612Z）。**日志栈中未出现任何插件路径，无法归属到 dsh-agent-team**；且该错误在 11-25~27 每次宿主启动时均重复出现，属常驻模式而非本轮特有。

### 判定

**未核实** —— 文件级/配方级全部齐备且自洽，但"当前宿主生命周期已加载"这一层在只读手段下不可观测。报告中不出现"实测运行版本 = 0.7.0-rc.17"或任何等价断言。

---

## §AC2 A→B→A 真实会话及关联证据 —— **通过**

### 两个真实会话

| | 会话 A | 会话 B |
|---|---|---|
| sessionId | `session-11f22f91-9eac-4d9b-8f9b-075834db1250` | `session-c44cb228-abd0-4532-be41-91786174037c` |
| 角色 | overall-commander | project-commander |
| workspaceId | `0020014b-12a0-4848-b921-dd733eefbd98` | `24730db3-5382-4239-b570-8ab946ad1bd5` |
| cwd | `D:\技术研发部\agent-team-uat` | `D:\技术研发部\agent-team` |
| 创建于 | 2026-11-26T20:15:27.094+08:00 | 2026-11-27T13:59:30.406+08:00 |
| 转录 | 543612 B / 227 zstd 帧 / **397 条记录** | 600086 B / **601 条记录** |

### 两跳关联

**Hop 1 — A→B** `beac14bd-1c35-429d-a016-ce4f1f1b1360`（kind=request，hop=1，thread=自身，replyTo=null）
- 事件链：`created 06:04:46.944Z` → `dispatching .960Z` → `delivery .982Z (accepted)` → `replied 06:04:51.835Z`
- 投递尝试 `fa13e48f…` status=accepted，target=`session-c44cb228`
- 发出时绑定快照：sender overall-commander **rev 1** / bindingId `157e8f35…`；recipient project-commander **rev 2** / bindingId `7e3c924f…`
- **入站落地（在 B 转录中）**：`agent/inbox/spliced` seq=5（14:04:46.974+08:00）与 `user/message` seq=10（14:04:47.992+08:00），`source.rpcId = beac14bd…` ⇒ **standaloneDeliveryCount = 2**
- **语义读懂并作答**：B 以 `command_message_reply` 产出 msg2，正文是对"你是否能够收到消息，如果收到请返回你的身份"的实质作答（角色/名称/模型/工作区/当前状态），非空转

**Hop 2 — B→A** `900979d8-92da-4f0f-bf47-02c322e421a1`（kind=reply，hop=2，thread=beac14bd…，**replyTo=beac14bd…**，idempotencyKey=beac14bd…）
- 事件链：`created 06:04:51.835Z` → `dispatching .855Z` → `delivery .959Z (accepted)`
- 投递尝试 `fb1cdcc8…` status=accepted，target=`session-11f22f91`
- 发出时绑定快照：sender project-commander **rev 2**；recipient overall-commander **rev 1**
- **入站落地（在 A 转录中）**：`agent/inbox/spliced` seq=365（14:04:51.952+08:00）与 `user/message` seq=369（14:04:53.086+08:00），`source.rpcId = 900979d8…` ⇒ **standaloneDeliveryCount = 2**
- **模型侧回应**：A `assistant/message` seq=374 / seq=392 有实质内容（"收到。这条是指挥通信回执…我不占用通信频次，也不向该线程回发消息。"）

### 逐环节证据等级（按简报要求逐条标注）

| 环节 | 证据等级 |
|---|---|
| msg1 投递 accepted | **仅 accepted** |
| msg1 进入 B 会话 | 已证实（转录 standalone 入站） |
| B 读懂并作答 | 已证实（真实语义 + reply 工具调用） |
| msg2 投递 accepted | **仅 accepted** |
| msg2 进入 A 会话 | 已证实（转录 standalone 入站） |
| A 的模型侧回应 | 已证实 |
| **A 的插件级正式回复 / 已回复并验收** | **不成立**（`response_state=pending`、`review_status=pending`；A 明示不回发） |
| **宿主侧执行归因** | **未核实**（`execution_state=unknown`） |

### 绑定快照 vs 当前绑定（L1）

发出时快照 = sender rev1 / recipient rev2；**当前** `roots.sqlite3` = overall-commander **rev 3**、project-commander **rev 5**（且 project-commander 已改指 `session-6737d17c-0e1a-4622-8da3-14f300a615b5`，updatedAt 2026-11-27T07:10:42.471Z）。L1 属实。
**影响**：该改写发生在投递之后，不影响两跳关联证据（关联由 thread_id / reply_to / 快照承载），但意味着**用当前绑定无法复现同样的投递** —— 故 AC2 证据是**历史快照证据**，非可重放证据。

---

## §AC3 跨工作区 + 重启恢复 —— **通过**

### 跨工作区 ✅

- `workspaceId` 不同：0020014b… ≠ 24730db3…（消息行 sender/recipient 双向印证）
- **磁盘会话目录不同**：`…\sessions\--D-~6280~672F~7814~53D1~90E8-agent-team-uat--\session-11f22f91-…\` vs `…\sessions\--D-~6280~672F~7814~53D1~90E8-agent-team--\session-c44cb228-…\`
- 转录 session 头 `cwd` 亦不同

### 重启恢复 ✅（重启前后两次读取，同 ID + 同事件链）

| | 写入 | 重启前读取 | 重启后读取 |
|---|---|---|---|
| 时刻 | **2026-11-27T06:04:46.943Z**（14:04:46.943+08:00） | 2026-11-27T14:18:16+08:00（`commander-baseline\baseline.json`） | **2026-11-27T16:28:20.848+08:00**（本轮，`mode=ro`） |
| messages 行数 | 2 | 2 | 2 |
| message_events 行数 | 7 | 7 | 7 |
| delivery_attempts 行数 | 2 | 2 | 2 |
| message id 集合 | {beac14bd…, 900979d8…} | 同左 | **同左** |
| 事件链 sha256 | — | `5b1bf7aac68b48a565ee985706d49f307c9c7dffc6cf7678b657c0480d69f741` | **完全相同** |
| 字段级差异 | — | — | **0** |

**顺序链成立**：写入 06:04:46.943Z → 重启前读取 14:18:16+08:00 → 宿主重启 08:15:16.306Z → 重启后读取 16:28:20+08:00。

**重启证据来源**（按反造假第 3 条）：宿主日志代际切换标记 `[desktop] starting <tsZ>` / `[desktop] Harness process started`，与端口 43129 实际监听 PID **757080 @ 16:15:16.315+08:00** 交叉一致。**未**使用"最新进程启动时间"或任何文件 mtime 作为重启证据。

**简报前提差异（如实记录）**：简报要求"只允许引用 14:10:58 那一次重启"。日志证明 2026-11-27 当天宿主共启动 **16 次**（02:32:21Z … 08:15:16.306Z），14:10:58Z 之后还有 **9 次**。14:10:58Z 那次**仍是**合法的"写在前、读在后"边界（写于 06:04:46.943Z，早于它），但它不是最后一次重启，当前宿主也不属于该代际。本轮**未重启、未隐藏**任何一次。

---

## §AC4 调用范围次数明确 —— **通过**

完整表见 `ac4-call-counts.json` 与 `call-scope.md`（**35 行**，五列：工具/操作 × 次数 × 会话/工作区 × 时间 × 来源）。摘录：

| 操作 / 工具 | 次数 | 会话 / 工作区 | 时间 | 来源 |
|---|---|---|---|---|
| `command_message_send`（落入 messages 表） | 2 | A + B / 0020014b · 24730db3 | 06:04:46.943Z · 06:04:51.834Z | messages.sqlite3 (mode=ro) |
| └ `message_events` | 7 | 同上 | 06:04:46.944Z–06:04:51.959Z | message_events |
| └ `delivery_attempts` | 2 | 同上 | 06:04:46.960Z · 06:04:51.855Z | delivery_attempts |
| `command_message_reply` | 1 | B / 24730db3 | 06:04:51.834Z | messages.kind='reply'；**B 转录 tool/call 亦为 1 次** |
| `command_message_inspect` | 1 | B | 06:04Z 窗口 | B 转录 tool/call |
| 绑定类操作（ensure/bind/org-bind） | 14 | 两个工作区 | roots.sqlite3 mtime 15:31:04 | roots.operations（直方图 {ensure:2, bind:8, org-bind:4}，**无 send 类**） |
| └ `bindings` 当前行 | 2 | project-commander / overall-commander | 读取 16:27 | roots.bindings（rev 5 / 3） |
| └ `slot_revisions` 当前行 | 2 | 同上 | 读取 16:27 | roots.slot_revisions |
| A 转录工具调用 | 49 次（call/result **1:1 全配对，0 未关联**） | A | 06:04Z 窗口 | A-session.v4.jsonl（tool/call.data.name + tool/result.message.toolCallId 关联） |
| └ A: `bash` / `read` / `web_fetch` / `grep` / `list_agents` / `read_image` / `web_search` / `working_directory` | 33 / 7 / 4 / 1 / 1 / 1 / 1 / 1 | A | 同上 | 同上 |
| B 转录工具调用 | 87 次（call/result **1:1 全配对，0 未关联**） | B | 06:04Z 窗口 | B-session.v4.jsonl |
| └ B: `pwsh` / `read` / `bash` / `write` / `list_agents` / `subagent` / `command_message_reply` / `command_message_inspect` / `edit` | 54 / 20 / 3 / 3 / 2 / 2 / 1 / 1 / 1 | B | 同上 | 同上 |
| `DSH Desktop` 进程数 | 7 | host | 16:24:59 / 16:25:02 | Get-Process |
| 宿主重启（2026-11-27） | 16 | host | 02:32:21Z–08:15:16Z | harness.log |
| **本轮主动重启宿主** | **0** | worker session | 16:23–16:35 | 自述 + 日志比对 |
| **本轮装/卸/升级包** | **0** | worker session | 16:23–16:35 | 自述 |
| **本轮调 send/reply/reconcile** | **0** | worker session | 16:23–16:35 | 自述 + messages 行数未变 |
| **本轮建孙 Agent** | **0** | worker session | 16:23–16:35 | 自述 |
| **本轮改台账** | **0** | worker session | 16:23–16:35 | 自述 |
| **本轮写宿主目录** | **0** | worker session | 16:23–16:35 | 自述 |
| **A 的插件级正式回复** | **0** | A | — | messages.response_state 仍 pending |
| 宿主运行期实测加载版本 | **未核实** | host | — | 不可观测（API 401） |
| 消息投递后的执行归因 | **未核实** | host | — | 不可观测（execution_state=unknown） |

**0 次行全部显式列出**；**2 行不可观测项 count=null + `observability=unobservable`，不估数**。

> 注：A/B 转录中的工具调用属于**被验收会话自身**的行为，不是本验收 Worker 的调用；本轮 Worker 的调用范围单列于"本轮 …"各行（均为 0 或 1 次只读命令，详见 `anti-fabrication.md` §红线自检）。

---

## §L1–L6 线索逐条独立裁决

| 线索 | 裁决 | 依据与原始输出 |
|---|---|---|
| **L1** 绑定 revision 已变 | **属实** | 当前 overall-commander rev 3 / project-commander rev 5（`slot_revisions` 同步），project-commander 已改指 `session-6737d17c-…`。**关键补充**：发出时快照为 sender rev1 / recipient rev2 —— 快照与当前是两个不同语义的对象，二者不同不构成伪造。`raw\20261127-162751-ac3-cross-workspace-restart.log` |
| **L2** roots 行数增长源于消息发送 | **不属实** | 14 行 operations 的 action 直方图为 **{ensure:2, bind:8, org-bind:4}**，**零** send 类 operation。增长全部来自绑定操作。`raw\20261127-162751-…log` |
| **L3** A 的 turnOutline 有第 2 条无第 1 条 | **现象属实，但解释不成立** | 第三种解释成立：**msg1 的收件人是 B，本就不会进 A 的会话**。msg1 在 B 转录里有 **2 条 standalone 入站**（rpcId=beac14bd）；在 A 转录里 standaloneDeliveryCount=0，2 处出现都只是 msg2 注入文本中的"线程 ID / 回复目标"字段。A 的 turnOutline 是**会话摘要投影**，msg2 之所以进 turn[4]（seq=366）是因为它触发了真实 turn 并产生 assistant 回复；msg1 未触发 A 的 turn，因此没有 outline 条目 —— **不是"注入不写 turnOutline"**。`raw\20261127-162718-ac2-transcript-correlation.log`、`raw\20261127-162556-A-projcache-turnoutline.log`、`raw\20261127-162602-A-turns-full.log` |
| **L4** 回复正文含真实语义 | **属实** | msg2 正文是真实身份/状态描述；且 A 侧转录另有独立实质回应。**但** `response_state=pending` + `execution_state=unknown` ⇒ 内容真实 ≠ 系统级执行归因闭环。`raw\20261127-162718-…log` |
| **L5** 投递前后有 skill-registry 簇 | **属实** | 两簇：`06:04:47.491Z`（msg1 投递后 **16ms**，8 条）与 `06:04:47.970Z`（另 8 条）；msg2 侧 `06:04:52.716Z` 附近同类。`raw\20261127-162827-L5-skill-registry.log` |
| **L6** 只有 PID 584848 是宿主 | **属实，但宿主已更换** | 43129 唯一监听者为 **PID 757080 @ 16:15:16.315+08:00**（日志 `08:15:16.306Z` 对应）。当日宿主共启动 16 次。`raw\20261127-162459-host-facts.log`、`raw\20261127-162532-restart-markers-1127.log` |

---

## §反造假七条

逐条执行结果见 `anti-fabrication.md`（含每条的依据、原始输出路径与红线自检反证）。摘要：

1. **未**把"文件级一致"写成"运行期已加载"——AC1 强制分层，运行期判"未核实" ✅
2. **未**把"投递 accepted"写成"双向闭环通过 / A 已回复并验收"——AC2 逐环节标注，插件级回复判"不成立" ✅
3. **未**用"最新进程启动时间"或文件 mtime 当重启证据——只用日志代际标记 + 43129 监听 PID 交叉确认 ✅
4. **未**为好看重启宿主——全程只读进程查询；43129 监听 PID 两次取样均为 757080 ✅
5. **未**手填 messages 字段——`baseline.md` 的 messages 行**全为 None**（camelCase 取 snake_case 列），本轮弃用该文件作数据源，全部字段用 snake_case 列名从 SQLite 只读取出 ✅
6. 所有哈希/ID/时间/计数均可追到 `qa\raw\` 原值（抽查表见 `anti-fabrication.md` §检查 6） ✅
7. `execution_state=unknown` 原样保留，未写成"执行成功"；AC4 中单列为不可观测行 ✅

---

## §局限与建议（给 Commander）

1. **环境已漂移，简报锚点整体失效**（rc.8 → rc.17、PID 584848 → 757080、多出 15 次重启）。
   若 SESS-008 的验收基线本应是 rc.8，则**当前环境无法复现该基线**；本报告的 AC1/AC3 结论是**对当前环境**的结论。
2. **AC1 的"已加载"仍缺一环**：需要一个运行期版本读取通道（宿主 API 鉴权、或插件写一行启动期版本日志），否则该 AC 永远只能停在"未核实"。
3. **插件级"A 已回复并验收"缺失**：`response_state` 停在 `pending`、`execution_state` 停在 `unknown` —— 疑似回复后未回写状态、或执行归因未落库。建议单独排查。
4. **L2 的线索需更正**：roots 行数增长源于绑定操作而非消息发送，线索表述会误导后续复核。
5. **绑定改写导致不可重放**：project-commander 绑定已改指新会话（rev 2→5），若需重放 A→B→A，须先重建绑定并重发请求。

---

## §产物索引

| 产物 | 路径 |
|---|---|
| 本报告 | `qa\acceptance-report.md` |
| AC1 | `qa\ac1-package-hashes.json` |
| AC2 | `qa\ac2-ab-ba-messages.json` |
| AC3 | `qa\ac3-cross-workspace-restart.json` |
| AC4 | `qa\ac4-call-counts.json` + `qa\call-scope.md` |
| 反造假 | `qa\anti-fabrication.md` |
| 脚本 | `qa\scripts\r2_*.py`、`qa\scripts\r2_*.cjs` |
| 原始输出 | `qa\raw\20261127-1624*~1638*`（**36 个带时间戳文件**，本轮全部产出） |
| 一致性审计 | `qa\raw\20261127-163747-deliverable-consistency-audit.log`（**40 项全部 PASS**，含"22 处 raw 引用全部存在、0 处引用 round-1 旧产物"） |
| 401 探针 | `qa\raw\20261127-163847-api-401-probe.log` |
| rc.17 逐文件比对 | `qa\raw\20261127-163859-ac1-rc17-tgz-comparison.log` |
| 工作副本 | `qa\work\r2\`（宿主会话文件的只读副本 + 多帧 zstd 解码结果）、`qa\work\r2-tgz-extract\` |

## §红线自检（最终态）

| 禁令 | 自检 | 反证 |
|---|---|---|
| 未重启宿主 | 是 | 43129 监听 PID 终检仍为 **757080**（16:40 复检）；本轮无 stop/kill 命令 |
| 未装/卸/升级包 | 是 | 已装 `package.json` mtime 仍为 **16:14:03**（他人的 rc.17 安装）；16:20 后 `node_modules\dsh-agent-team` 变更数 **0** |
| 未发消息 | 是 | `messages.sqlite3` mtime 仍为 **2026-11-27 14:16:15**，行数 2，与 14:18 基线一致 |
| 未改台账 | 是 | `tasks.json` sha256 `afedeb2427f110429f26ccef52930420957d16d4004744a672155ef4ad3fcbe9`（22457 B），终检一致 |
| 未改源码 | 是 | `plugin\dsh-agent-team` 与已装 `node_modules\dsh-agent-team` 全程只读（sha256 读取） |
| 未写宿主目录 | 是 | 本轮全部写入位于 `qa\raw\` `qa\scripts\` `qa\work\` 与 `qa\` 顶层 7 个产物文件 |
| 未建孙 Agent | 是 | 本轮未调用 subagent / subagent_fork / workflow |

> 注：`artifacts\SESS-008\review\` 与 `artifacts\AUDIT-001\` 下 16:33 后出现的文件属于**并行工作的 reviewer / auditor 会话**，非本验收 Worker 的写入；本轮写入严格限于 `qa\` 目录内。
