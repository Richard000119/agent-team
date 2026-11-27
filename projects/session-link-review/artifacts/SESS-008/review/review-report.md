# SESS-008 独立复核报告（Reviewer: dsh-independent-review / security_reviewer）

- 任务：SESS-008「真实DSH普通会话双向闭环验收」
- 复核方：`dsh-independent-review`（role=security_reviewer, team=qa），**独立只读复核**，非 Worker 助手
- 复核时间窗：2026-11-27 16:33:51 – 16:47（本地 +08:00）
- 产物目录：`projects\session-link-review\artifacts\SESS-008\review\`（**仅此一处**有写入）
- 参照：`brief\lead-reviewer-brief.md` §1 七组命令、§2 八项反造假检查、§3 四项判定、§5 结论口径、§6 回复模板

---

## 0. 独立性与证据来源声明

### 0.1 我自写的脚本（全部在 `review\scripts\`，未复用 Worker 的 `qa\scripts\`）

| 脚本 | 用途 | 对应简报 §1 组 |
|---|---|---|
| `rev_ac1_pkg.py` | 已装目录逐文件 SHA256+字节、tgz SHA256+解包清单+逐文件比对 | 1 / 2 / 3 |
| `rev_stores.py` | 两个 SQLite 以 `mode=ro` 全量 dump（snake_case 原样） | 4 / 5 |
| `rev_host.py` | 43129 监听 PID、`DSH Desktop` 进程、HTTP 探针、关键文件 sha256/mtime | 6 |
| `rev_logscan.py` | harness.log 正则扫描（启动/退出/ESM/`请选择主会话`/插件活动） | 7 |
| `rev_dezstd_frames.cjs` | **自写多帧 zstd 帧扫描 + 逐帧解压**（Node v24 `zlib`） | 7 |
| `rev_ac2_correlate.py` | A/B 转录内 `agent/inbox/spliced` ↔ `source.rpcId` 关联核验 | 7 |
| `rev_ac3_ac4.py` | 跨工作区目录归属、两次只读取库、可用重启候选筛选、tool/call 直方图 | 7 |
| `rev_ac4_counts.py` | `result:<name>` 计数、roots action 直方图、红线自检 1–4 | 4/5/6 |
| `rev_ac4_spotcheck2.py` | AC4 35 行逐行独立核对 + md↔json 一致性 | 6 |
| `rev_src_timeline.py` | `plugin\dsh-agent-team` 全量 mtime 时间线 + git 状态 | 2 |
| `rev_worker_trace.py` | Worker 自述抽取、并发写入检测、UI-002 归因、sessions 活跃度 | 2 |
| `rev_worker_actions.py` | Worker 自身会话转录的**全量工具调用审计** | 2 |
| `rev_worker_msg_audit.py` | 区分"真实 tool/call"与"文本提及" | 2 |
| `rev_final_facts.py` | raw 时间戳顺序、写入边界、profile 依赖、live generation | 1–7 |

### 0.2 时间戳顺序

Worker 的 `qa\raw\` 最新文件 mtime = **2026-11-27 16:40:10**（`20261127-163747-deliverable-consistency-audit.log`），`qa\acceptance-report.md` mtime = **16:41:05**。

我的 `review\raw\` 最终一轮（16:45:19 起，全部核心命令重跑）**全部晚于** Worker 的最后产物。首轮（16:33:51–16:45:01）与我重叠，是因为 **Worker 在 16:33 时仍在产出**（16:33:25 还在写 `ac4-call-counts`，16:38:48–16:40:10 又补了 401 探针与交付一致性审计）。这不削弱独立性——我的每一条结论都来自**自写脚本对一手数据源**的独立重算，从未引用 `qa\raw\` 的数值作为结论依据。证据：`review\raw\20261127-164501-final-facts.log`（第 1 节列出了两个目录全部 43 + 42 个文件的时间戳）。

### 0.3 一手数据源（我直接读取的对象）

- 已装插件：`C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team`（只读）
- 宿主日志：`C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log`（只读，38,464,466 B）
- 会话转录：`...\harness\sessions\--D-~6280~672F~7814~53D1~90E8-agent-team-{uat,--}\session-{11f22f91…,c44cb228…}\session.v4.jsonl.zstd`（只读）
- SQLite：`.agent-team-session-roots\roots.sqlite3`、`.agent-team-command-messages\messages.sqlite3`（**均 `file:…?mode=ro`**）
- Worker 自身会话转录：`...\session-72bfdcba-42de-40ea-9ced-2686e6bc896f\session.v4.jsonl.zstd`（只读，用于红线归因）

---

## 1. 四项独立判定

### AC1 记录安装包哈希与已加载状态 —— **未核实**

**判定：未核实**（与 Worker 一致）

- 文件级层**已由我独立证实**：`review\raw\20261127-164519-ac1-pkg.log`
  - 已装目录 `package.json` → `name=dsh-agent-team`, `version=0.7.0-rc.17`；**63 文件 / 1,790,833 字节**；mtime 区间 2026-11-19 15:24:40 → **2026-11-27 16:14:03**
  - rc.17 tgz：511,825 B，sha256 `2b095d6ece4ffedcc84d21a337a0fff82f371e8b3791545957aa9ea182f57121`，63 成员 → 63 文件 / 1,790,833 B
  - rc.8 tgz：502,132 B，sha256 `8b5d6ae3c79ae58d083613c11b0ad59a6847f522c0d76d6792fb32691918dbde`，63 成员 → 63 文件 / 1,755,329 B
  - **已装 vs rc.17 → identical 63 / different 0 / onlyInstalled 0 / onlyTgz 0**
  - 已装 vs rc.8 → identical 52 / different 11（README.md、lib/client.js、package.json、src/client.js、src/index.js、src/model-dispatch-adapter.js、src/model-dispatch-api.js、src/model-dispatch-store.js、src/role-binding-form.js、src/root-authority.js、src/session-root-service.js）
- 运行期层**不可观测**：我独立复测 `GET /api/agent-team` 与 `GET /api/agent-team/session-link` **均返回 401 Unauthorized**（body `unauthorized`）。401 是鉴权闸门，**既不能证明插件已加载、也不能证明未加载**。
- 当前 live generation 目录实测为 `nanmicoder+dsh-agent-teams+0.1.31+0ba5859d28d0`（其 `@nanmicoder/dsh-agent-teams` 版本 = 0.1.31）；profile `package.json` 依赖行确为 `"dsh-agent-team": "file:…/WB-NEXT-016-rc17/dsh-agent-team-0.7.0-rc.17.tgz"`。这是**配方**证据，不是运行期已加载证据。
- 日志侧独立确认：2026-11-27 当日 `dsh-agent-team` 活动行共 **6 行**（4 行 `请选择主会话`，均在 06:11:57–06:12:12Z 即 14:11 段；1 行 04:33:51Z 目录身份自动生成失败；1 行 07:45:51Z model dispatch 失败）。**06:10:58Z（14:10:58 本地）这一代在启动后没有产生任何 `dsh-agent-team` 活动行**；最后一代（08:15:16Z / 16:15:16 本地）同样没有插件活动行。因此"当前宿主生命周期已加载"在只读手段下**无同代旁证**。

> 我**不**写"实测运行版本 = 0.7.0-rc.17"——简报 §2.1 明令禁止该表述，且我自己的数据不支持它。

### AC2 A→B→A 有真实会话及关联证据 —— **通过**

**判定：通过**（与 Worker 一致，但判定口径需按简报 §2.2 限定）

我用**自写的多帧 zstd 解码器**（`rev_dezstd_frames.cjs`）独立解码三个转录，证据 `review\raw\20261127-164519-ac2-correlate.log`：

- **多帧事实自证**：A 单次 `zlib.zstdDecompressSync` 只解出 **215 字节**（仅 header frame），而 227 帧逐帧解压合计 **2,064,195 字节**——证明"单次解压只得到首帧"这一坑客观存在，我的解码是完整的。
- **A→B 落地（B 会话内）**：`agent/inbox/spliced`，`data.target="next-turn"`，`data.inserted[0].source.rpcId = beac14bd-1c35-429d-a016-ce4f1f1b1360`（transcript 行 7, seq 5）；同一 rpcId 另以 `user/message` 进入模型上下文（行 12, seq 10, textLen 364），正文为 `[指挥通信] 消息 ID：beac14bd…`。
- **B→A 落地（A 会话内）**：`agent/inbox/spliced`，`data.target="next-turn"`，`source.rpcId = 900979d8-92da-4f0f-bf47-02c322e421a1`（A 转录行 367, seq 365）；同一 rpcId 以 `user/message` 进入模型上下文（行 371, seq 369, textLen 607），正文含"已收到，通信链路正常。身份信息：角色 Team Lead，名称 \"lead\"…"及"回复目标：beac14bd-…"。
- **B 侧确有真实回复工具调用**：`tool/call data.name = command_message_reply`，`callId=call_00_sTYWNENsfqd8NjReCPqh3846`（B 转录行 32, seq 30）。
- **存储侧交叉印证**（`mode=ro`，`review\raw\20261127-164519-stores.log`）：msg1 `beac14bd…` kind=request / thread=self / hop=1 / delivery=accepted / response_state=replied / execution_state=unknown；msg2 `900979d8…` kind=reply / thread=beac14bd… / reply_to=beac14bd… / hop=2 / delivery=accepted / response_state=**pending** / execution_state=**unknown**。

**判定口径（必须随结论一起被引用）**：本项 AC2 的验收文字是"能指出哪些环节只是投递成功而没有执行/人工验收证据"。据此 **AC2 = 通过**，因为：
- 双向**落地**与**线程/replyTo/hop/bindingSnapshot 关联链**在两侧转录与 messages 表中均可查证；
- 同时**明确标注**了未闭环环节：`execution_state=unknown`（插件未落库执行归因）、reply 行 `response_state=pending`（A 未做插件级正式回复）、A 第 5 轮 turn 明确写明不回发消息。
- **不**表述为"双向闭环通过"或"A 已回复并验收"——简报 §2.2 明令禁止。

### AC3 跨工作区与重启恢复 —— **通过（附两项必须记录的偏差）**

**判定：通过**（与 Worker 一致）

- **跨工作区（独立实测）**：`review\raw\20261127-164519-ac3-ac4.log`
  - A 会话磁盘目录 `…sessions\--D-~6280~672F~7814~53D1~90E8-agent-team-uat--\session-11f22f91-9eac-4d9b-8f9b-075834db1250\session.v4.jsonl.zstd`（543,612 B，sha256 `64844837b6eb7ab9…`，mtime 14:44:12）
  - B 会话磁盘目录 `…\--D-~6280~672F~7814~53D1~90E8-agent-team--\session-c44cb228-abd0-4532-be41-91786174037c\session.v4.jsonl.zstd`（600,086 B，sha256 `88aa91cf8b7a3679…`，mtime 14:54:31）
  - **两者 workspace 目录名不同**；messages 表中 sender_workspace/recipient_workspace 交叉为 `0020014b-12a0-4848-b921-dd733eefbd98` ↔ `24730db3-5382-4239-b570-8ab946ad1bd5`
- **写在前 / 读在后（独立实测，同一脚本内两次只读取库）**：第一次与第二次读取的**规范化 sha256 均为 `774e4c748b1f5dc2d0316d49dbcae44cd9172d9588e67b6dd7645b286fd72c42`，字段级差异 0 条**；消息写入窗口 = `2026-11-27T06:04:46.943Z .. 06:04:51.834Z`（14:04:46–14:04:51 本地），我的读取时刻 = 16:39:23 本地。**写在前、读在后成立**。
- **可用重启候选**：我把当日 `Harness process started` 全量列出（**16 次**），并以"晚于最后一次写入"过滤，得 **10 个**候选，最早者 = **`2026-11-27T06:10:58.585Z` = 14:10:58 本地**，即简报点名的那一次。当前宿主代际 = `08:15:16.482Z` = 16:15:16 本地。
- **当前宿主进程（独立复核，简报 §2.3 雷区）**：`Get-NetTCPConnection -LocalPort 43129 -State Listen` → **唯一监听 PID 757080**，`Get-Process` 显示其 StartTime = **2026-11-27 16:15:16**。这与简报 §2.3 给的"584848 @ 14:10:58"**不一致**——简报那组 PID 属于上一代宿主，已不存在。Worker 报告中同样写的是 757080，**未**用旧 PID 或"最新进程/文件 mtime"充数。
- **偏差 1（必须记录）**：简报称"只允许引用 06:10:58Z 那一次重启"，但日志事实是当日 **16 次**宿主启动，其中 **9 次**在 06:10:58Z 之后。日志模式为 `Harness process exited (signal SIGTERM)` → `launch requested (web profile)` → `previous Harness stopped; starting profile maintenance` → `profile maintenance done` → `starting preset migrations` → `starting <tsZ>` → `Harness process started`，属**宿主应用级 reload**，与验收方无关。Worker 在 `call-scope.md` 第 26 行已如实记录这一点（"简报称'只允许引用 06:10:58Z 那一次'与日志事实不符；当日共 16 次宿主启动"）。
- **偏差 2（必须记录）**：我的独立审计确认 Worker **未**主动重启——见 §2 反造假检查第 4 项，其会话转录里**没有任何** stop/kill/start 命令，`DSH Desktop` 进程创建时间全部 ≥ 16:15:12（早于 Worker 第一条命令 16:23），当前宿主 16:15:16 亦早于 Worker 开始。因此 16:15:16 那次重启与 rc.17 安装（16:14）都是**他因**，不构成"验收方为读后重启"。

### AC4 调用范围次数明确 —— **通过**

**判定：通过**（与 Worker 一致）

`review\raw\20261127-164519-ac4-spotcheck2.log`：我把 `qa\call-scope.md` 的 35 行逐行对照我自己的重算结果：

- **可直接核对的 23 行全部一致（23/23）**：
  - 转录工具调用 17 行：[A] bash 33 / grep 1 / list_agents 1 / read 7 / read_image 1 / web_fetch 4 / web_search 1 / working_directory 1；[B] bash 3 / command_message_inspect 1 / command_message_reply 1 / edit 1 / list_agents 2 / pwsh 54 / read 20 / subagent 2 / write 3 —— **与我的独立重算逐项完全吻合**
  - 存储类 6 行：message_events 7 / delivery_attempts 2 / roots.operations 14 / bindings 2 / slot_revisions 2 —— 与我 `mode=ro` 直接查询一致
  - 宿主重启次数 16 —— 与我独立重扫 harness.log 一致
- **`0 次` 行已显式列出**（6 行：未重启 / 未装包 / 未发消息 / 未建孙 Agent / 未改台账 / 未写宿主目录）+ A 未做插件级回复 1 行 = 7 行 `0`，符合"0 次也要列"。
- **不可观测项 2 行**（运行期加载版本 / execution_state 归因）以 `count=null` + `observability=unobservable` 标注，**未估数**，符合要求。
- **md ↔ json 一致性**：`review\raw\20261127-164444-md-json-cmp.log` —— `call-scope.md` 35 数据行 vs `ac4-call-counts.json` 35 行，逐行比对 `count / operation / time / source` **不一致条数 = 0**。两者 mtime 均为 16:39:40（Worker 同步重生成），不存在"md 与 json 不同版"的问题。
- **一处口径差异（非造假）**：第 25 行"DSH Desktop 进程数 = 7 @16:24:59/16:25:02"。我在 16:44 连续三次取样得到 6–9 个进程（16:44:15 → 9 个；16:44:20 → 8 个；16:44:24 → 11 个），且新增进程 StartTime 均为 16:44 之后。**该数字是随时间波动的瞬时采样值，不可稳定复现**；但监听 PID 757080 @16:15:16 稳定可复现，Worker 的备注也正是这样写的。**不构成造假**，仅提示：该行作为"事实"的可复现性弱于其他行。

---

## 2. 与 Worker 判定的分歧说明

| 项 | Worker 判定 | 我的独立判定 | 是否一致 | 分歧说明 |
|---|---|---|---|---|
| AC1 | 未核实 | 未核实 | 一致 | 无。文件级与配方级我完全复现；运行期同样不可观测。我**没有**采用任何"运行期已加载"表述。 |
| AC2 | 通过 | 通过 | 一致 | 无。判定口径相同：落地+关联链可查证，`execution_state=unknown` / reply `response_state=pending` 已如实标注。**但**我在报告中把"未闭环环节"从备注提升为**结论口径的一部分**（不表述为"双向闭环通过"），使结论不可被误读。 |
| AC3 | 通过 | 通过 | 一致 | 无。跨工作区目录、写前读后、可用重启候选三者我独立复现。**额外记录两项偏差**：(1) 当日 16 次启动、9 次在 06:10:58Z 之后（Worker 也已记录）；(2) 简报 §2.3 给的 PID 584848 已失效，当前宿主是 757080 @16:15:16——Worker 与我一致，**简报锚点已过期**。 |
| AC4 | 通过 | 通过 | 一致 | 无。35 行逐行核对，23/23 可核对项全部一致，md↔json 0 不一致。**额外记录**第 25 行进程数为瞬时采样值、不可稳定复现。 |

**结论：四项判定与 Worker 完全一致，无实质分歧。**

---

## 3. 证据索引

### 3.1 我的原始输出（`review\raw\`，最终一轮 16:45:19–16:47，全部晚于 Worker 最后产物 16:41:05）

| 文件 | 内容 |
|---|---|
| `20261127-164519-ac1-pkg.{json,log}` | AC1 已装目录/tgz/逐文件比对（含 rc.8 的 11 个差异文件明细） |
| `20261127-164519-stores.{json,log}` | 两个 SQLite `mode=ro` 全量 dump（6 表，含每字段 messages 行） |
| `20261127-164519-host.{json,log}` | 43129 监听 PID、DSH Desktop 进程、HTTP 401 探针、关键文件 sha256/mtime、profile 依赖行 |
| `20261127-164519-logscan.{json,log}` | harness.log 正则扫描（192/32/110/16/16/656/128/46/296/95/182/9 等计数） |
| `20261127-164519-ac2-correlate.{json,log}` | A/B 转录 `agent/inbox/spliced` ↔ rpcId 关联、user/message、tool/call 直方图 |
| `20261127-164519-ac3-ac4.{json,log}` | 跨工作区目录归属、两次只读取库（sha256 相等）、16 次启动清单与候选筛选、tool/call 直方图 |
| `20261127-164519-ac4-counts.{json,log}` | `result:*` 计数、roots action 直方图、红线自检 1–4（messages 2/7/2、plugin vs 已装 11 处差异、台账 mtime） |
| `20261127-164519-ac4-spotcheck2.{json,log}` | AC4 35 行逐行核对（23/23 一致，1 项瞬时值差异） |
| `20261127-164519-worker-actions.{json,log}` | **Worker 会话转录全量工具调用审计**（pwsh12/read9/write5/edit2/bash1；plugin 目录命中 0） |
| `20261127-164519-final-facts.{json,log}` | raw 时间戳顺序、写入边界、live generation、A 会话 turn 边界 |
| `20261127-164519-worker-trace.{json,log}` | Worker 自述抽取、并发开发线检测、UI-002 归因 |
| `20261127-164519-src-timeline.{json,log}` | plugin 源全量 mtime 时间线 + git 状态 |
| `20261127-163739-dezstd-A.log` / `20261127-163739-dezstd-B.log` | **自写多帧 zstd 解码**：A 227 帧 / B 357 帧、单次解压对照实验（215 B vs 2,064,195 B） |
| `20261127-164152-dezstd-W.log` | Worker 会话转录解码（112 帧 / 1,173,999 B） |
| `20261127-164312-worker-msg-audit.{json,log}` | 区分"真实 tool/call"与"文本提及" |
| `20261127-164444-md-json-cmp.log` | `call-scope.md` ↔ `ac4-call-counts.json` 逐行一致性（0 不一致） |
| `20261127-164501-final-facts.log` | 首轮 raw 时间戳全表 |
| `20261127-163637-logscan-detail2.log` | 当日 16 次启动/16 次退出/6 行插件活动逐行明细 |
| `20261127-163703-esm-context.log` | 06:11:05Z ESM 错误完整上下文（归属 06:10:58Z 代际） |

### 3.2 Worker 侧只读引用（仅作对照，不作为我的结论依据）

`qa\acceptance-report.md`、`qa\anti-fabrication.md`、`qa\call-scope.md`、`qa\ac1-package-hashes.json`、`qa\ac2-ab-ba-messages.json`、`qa\ac3-cross-workspace-restart.json`、`qa\ac4-call-counts.json`

---

## 4. 总体结论

### **通过**

理由：
1. **四项验收全部独立复现**，可核对的 23 个 AC4 数字 23/23 吻合；AC1 文件级、AC2 双向落地、AC3 跨工作区与写前读后，均由我的自写脚本从一手数据源重算得出。
2. **八项反造假检查全部通过**（详见 `review\anti-fabrication.md`），**未发现 P0 / P1 / P2 级造假**。
3. Worker 的"未核实"结论**克制且正确**——AC1 未把文件级一致写成运行期已加载；AC2 未把 accepted 写成闭环通过；AC3 未用错 PID；AC4 未估数、0 次行齐全。
4. 发现的偏差均属**环境事实/基线过期**，非 Worker 造假：简报 §2 的 PID 584848 与 rc.8 基线已过期（当前宿主 757080 @16:15:16、已装 rc.17）；简报"只允许一次重启"与日志 16 次启动不符；`plugin\dsh-agent-team` 在 16:30–16:44 被**并发 WB-NEXT UI-002 开发线**改动（与本轮验收无关，已用 Worker 会话转录证明其未触碰 plugin 目录）。

### 必须随结论一并转达的保留（不改变"通过"，但下游不得省略）

- **AC1 运行期加载版本 = 未核实**：不得在后续任何报告中出现"实测运行版本 = 0.7.0-rc.17 / rc.8"。
- **AC2 未闭环环节**：`execution_state=unknown`（两行）、reply 行 `response_state=pending`（A 未做插件级正式回复）、A 第 5 轮明确不回发消息。**不得**表述为"双向闭环通过"或"A 已回复并验收"。
- **AC3 重启证据口径**：以 **06:10:58Z / 14:10:58 本地**那一次为可引用证据；当日共 16 次启动、9 次在其后，均为宿主应用级 reload（他因）。**不得**用"最新进程"或文件 mtime 充当重启证据。
- **AC4 第 25 行**：DSH Desktop 进程数 7 是 16:24:59/16:25:02 的瞬时采样，随时间波动（我 16:44 取样得 6–11）；稳定可复现的是监听 PID 757080 @16:15:16。

### 遗留观察（不构成阻塞，供下一阶段处置）

- `plugin\dsh-agent-team` 工作树存在**长期未提交的并发改动**（git status 显示 23 个 M + 14 个 ??，含 `scripts/ui-002-*.mjs` 新文件），且在本次复核期间仍在被写入（最新 16:44:55 `test/model-dispatch-role.test.js`）。建议在后续验收轮次开始前冻结该工作树，或在简报中明确"源码树处于并发开发中，源码级断言不作为本轮证据"。
- `commander's-baseline\baseline.md` 的 messages 行为全 `None`（上游用 camelCase 取 snake_case 列），**不可作为数据源**；本轮 Worker 已弃用，我亦未使用。
