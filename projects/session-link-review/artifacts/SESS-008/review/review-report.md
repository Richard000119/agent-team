# SESS-008 独立复核报告（Reviewer: dsh-independent-review / security_reviewer）

- 任务：SESS-008「真实DSH普通会话双向闭环验收」
- 复核方：`dsh-independent-review`（role=security_reviewer, team=qa），**独立只读复核**，非 Worker 助手
- 复核时间窗：2026-11-27 16:33:51 – 16:47（本地 +08:00）
- 产物目录：`projects\session-link-review\artifacts\SESS-008\review\`（**仅此一处**有写入）
- 参照：`brief\lead-reviewer-brief.md` §1 七组命令、§2 八项反造假检查、§3 四项判定、§5 结论口径、§6 回复模板
- **整改记录（F1–F6，2026-11-28 01:45–02:05，执行者 `sess-008-artifact-repair`）**：按 `review\ledger-review.md` §3（R1–R5）/§4（F1–F6）返修证据链。四项判定与总体结论**一字未改实质内容**；改动只有三类：(1) 每条论断的证据锚点从已不可得的 `.log` 改为现存 `review\raw\*.json`；(2) 确实无现存产物支撑的论断明确降级为「不可核」；(3) 新增 `review\anti-fabrication.md`（八项自检）与 `review\raw\20261128-014845-md-json-cmp.json`（行号匹配重做 md↔json 比对）。AC4 口径统一见 §1-AC4 与 §4。

---

## 0. 独立性与证据来源声明

### 0.1 我自写的脚本（全部在 `review\scripts\`，未复用 Worker 的 `qa\scripts\`）

| 脚本 | 用途 | 对应简报 §1 组 |
|---|---|---|
| `rev_ac1_pkg.py` | 已装目录逐文件 SHA256+字节、tgz SHA256+解包清单+逐文件比对 | 1 / 2 / 3 |
| `rev_stores.py` | 两个 SQLite 以 `mode=ro` 全量 dump（snake_case 原样） | 4 / 5 |
| `rev_host.py` | 43129 监听 PID、`DSH Desktop` 进程、HTTP 探针、关键文件 sha256/mtime | 6 |
| `rev_logscan.py` | harness.log 正则扫描（启动/退出/ESM/`请选择主会话`/插件活动） | 7 |
| `rev_dezstd_frames.cjs` | 自写多帧 zstd 帧扫描 + 逐帧解压（Node v24 `zlib`） | 7 |
| `rev_ac2_correlate.py` | A/B 转录内 `agent/inbox/spliced` ↔ `source.rpcId` 关联核验 | 7 |
| `rev_ac3_ac4.py` | 跨工作区目录归属、两次只读取库、可用重启候选筛选、tool/call 直方图 | 7 |
| `rev_ac4_counts.py` | `result:<name>` 计数、roots action 直方图、红线自检 1–4 | 4/5/6 |
| `rev_ac4_spotcheck2.py` | AC4 35 行逐行独立核对 + md↔json 一致性 | 6 |
| `rev_src_timeline.py` | `plugin\dsh-agent-team` 全量 mtime 时间线 + git 状态 | 2 |
| `rev_worker_trace.py` | Worker 自述抽取、并发写入检测、UI-002 归因、sessions 活跃度 | 2 |
| `rev_worker_actions.py` | Worker 自身会话转录的全量工具调用审计 | 2 |
| `rev_worker_msg_audit.py` | 区分“真实 tool/call”与“文本提及” | 2 |
| `rev_final_facts.py` | raw 时间戳顺序、写入边界、profile 依赖、live generation | 1–7 |
| `20261128-014845-md-json-cmp.py` | **F3 整改脚本**：按行号 + 操作名重做 `call-scope.md` ↔ `ac4-call-counts.json` 比对（落盘在 `review\raw\`，与结果同目录） | 6 |

> 脚本本体是工具，不是证据；本报告引用的证据一律是脚本的输出 JSON（见 §3.1）。

### 0.2 raw 归档现状与时间戳顺序

**归档现状（2026-11-28 01:49 实测 `review\raw\`）**：现存 **24 个文件**——23 个 `2026-11-27` 的 `.json` + 1 个 `2026-11-28` 的比对产物；**`.log` 0 个**。末轮复核曾把同一批数据同时写成 `.json` 与 `.log`，`.log` 部分在归档后已不可得；其曾存在的唯一可核记录是 `review\raw\20261127-164519-final-facts.json` 的 `rawOrdering.reviewRawFiles`（58 项，含 35 个 `.log`，其中 JSON 侧 23 项与现存文件一一对应）。**因此本报告所有论断只引用现存 `.json`**；原依赖 `.log` 的论断已在 §3.3 逐条列出改写或降级结果。

**时间戳顺序（自写脚本实测，JSON 化后仍可核）**：
- Worker 的 `qa\raw\` 最新文件 mtime = **2026-11-27 16:40:10**，`qa\acceptance-report.md` mtime = 16:41:05 —— 读数见 `review\raw\20261127-164501-final-facts.json` 的 `rawOrdering`：`qaRawCount=43`、`qaRawLatest=2026-11-27 16:40:10`、`reviewRawEarliest=2026-11-27 16:33:51`、`allReviewRawLaterThanQaRaw=false`。
- 我的 `review\raw\` 最终一轮（16:45:19 起，核心命令重跑）全部晚于 Worker 的最后产物；同一文件的末轮版本 `review\raw\20261127-164519-final-facts.json` 记录 `reviewRawCount=58`，且 16:45:19 起的产出在该清单内逐项带 mtime。
- **首轮（16:33:51–16:45:01）与 Worker 重叠**是事实（`allReviewRawLaterThanQaRaw=false` 即为该事实的机器记录），成因是 Worker 在 16:33 时仍在产出。这不削弱独立性——每一条结论都来自自写脚本对一手数据源的独立重算，从未引用 `qa\raw\` 的数值作为结论依据（自检见 `review\anti-fabrication.md` §2 第 8 项）。

### 0.3 一手数据源（我直接读取的对象）

- 已装插件：`C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team`（只读）
- 宿主日志：`C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log`（只读，38,464,466 B）
- 会话转录：`...\harness\sessions\--D-~6280~672F~7814~53D1~90E8-agent-team-{uat,--}\session-{11f22f91…,c44cb228…}\session.v4.jsonl.zstd`（只读）
- SQLite：`.agent-team-session-roots\roots.sqlite3`、`.agent-team-command-messages\messages.sqlite3`（均 `file:…?mode=ro`）
- Worker 自身会话转录：`...\session-72bfdcba-42de-40ea-9ced-2686e6bc896f\session.v4.jsonl.zstd`（只读，用于红线归因）

---

## 1. 四项独立判定

### AC1 记录安装包哈希与已加载状态 —— **未核实**

**判定：未核实**（与 Worker 一致）

- 文件级层**已由我独立证实**（证据：`review\raw\20261127-164600-ac1-pkg.json`，字段 `installedDir / installedPackageJson / installedFileCount / installedTotalBytes / installedMtimeMin / installedMtimeMax / tgz`）：
  - 已装目录 `package.json` → `name=dsh-agent-team`, `version=0.7.0-rc.17`；**63 文件 / 1,790,833 字节**；mtime 区间 2026-11-19 15:24:40 → **2026-11-27 16:14:03**
  - rc.17 tgz：511,825 B，sha256 `2b095d6ece4ffedcc84d21a337a0fff82f371e8b3791545957aa9ea182f57121`，memberCount 63 → 解包 63 文件 / 1,790,833 B
  - rc.8 tgz：502,132 B，sha256 `8b5d6ae3c79ae58d083613c11b0ad59a6847f522c0d76d6792fb32691918dbde`，memberCount 63 → 解包 63 文件 / 1,755,329 B
  - **已装 vs rc.17 → identical 63 / different 0 / onlyInstalled 0 / onlyTgz 0**
  - 已装 vs rc.8 → identical 52 / different 11（README.md、lib/client.js、package.json、src/client.js、src/index.js、src/model-dispatch-adapter.js、src/model-dispatch-api.js、src/model-dispatch-store.js、src/role-binding-form.js、src/root-authority.js、src/session-root-service.js）
- 运行期层**不可观测**：我独立复测 `GET /api/agent-team` 与 `GET /api/agent-team/session-link` **均返回 401 Unauthorized**（body `unauthorized`；证据 `review\raw\20261127-163428-host.json` 的 `http` 探针两条记录）。401 是鉴权闸门，**既不能证明插件已加载、也不能证明未加载**。
- 当前 live generation 目录实测为 `nanmicoder+dsh-agent-teams+0.1.31+0ba5859d28d0`（其 `@nanmicoder/dsh-agent-teams` 版本 = 0.1.31；证据同 `review\raw\20261127-163428-host.json` 的 profile `package.json` 段落，`generationId` 行）；profile `package.json` 依赖行确为 `"dsh-agent-team": "file:…/WB-NEXT-016-rc17/dsh-agent-team-0.7.0-rc.17.tgz"`（证据 `review\raw\20261127-164519-final-facts.json` 的 `profileDep`）。这是**配方**证据，不是运行期已加载证据。
- 日志侧（证据：`review\raw\20261127-163610-logscan.json`）：
  - `counts`：`starts_total=192`、`processStarted_2026_11_27=16`、`exits_2026_11_27=16`、`esm_2026_11_27=128`、`qingshuzeMain_total=46`、`pluginLine_total=296`、`processStarted_after_0620Z=9`。
  - `mainlines` 中 `warn dsh-agent-team` 共 46 行，属 2026-11-27 的仅 **4 行**，时间 06:11:57.533Z / 06:12:02.539Z / 06:12:07.536Z / 06:12:12.532Z，文本均为「team request failed: 请选择主会话，而不是成员会话」。
  - `esm_2026_11_27` 中 06:11:05.110Z / .111Z 有 **8 行** `ERR_UNSUPPORTED_ESM_URL_SCHEME`（行 199894–199971，`+9125ms`），紧接 06:10:58.585Z 那次启动；这属**报错痕迹**，不是版本加载证据。
  - 结论口径（已按 F1 收紧）：现存 `.log` 类明细已不可得，只读日志里**没有任何一条同代「已加载版本」记录**；2026-11-27 当日可核的插件行只有上述 4 条 warn，最后一代（08:15:16Z / 16:15:16 本地）在 `mainlines` 中不含插件 warn 行。因此「当前宿主生命周期已加载」在只读手段下**无同代旁证**。
  - ~~原论断「06:10:58Z 这一代在启动后没有产生任何 dsh-agent-team 活动行」~~ **已删除**：该表述与现存 `20261127-163610-logscan.json` 相矛盾（06:11:57–06:12:12Z 的 4 行 warn 即属该代际之后）。

> 我**不**写“实测运行版本 = 0.7.0-rc.17”——简报 §2.1 明令禁止该表述，且我自己的数据不支持它。

### AC2 A→B→A 有真实会话及关联证据 —— **通过**

**判定：通过**（与 Worker 一致，但判定口径需按简报 §2.2 限定）

证据：`review\raw\20261127-164519-ac2-correlate.json`（我用自写的多帧 zstd 解码器 `rev_dezstd_frames.cjs` 独立解码三个转录后做的关联核验）：

- **A→B 落地（B 会话内）**：`agent/inbox/spliced`，`line 7 / seq 5 / target=next-turn / insertedCount=1 / rpcIds=[beac14bd-1c35-429d-a016-ce4f1f1b1360]`；同一 rpcId 另以 `user/message` 进入模型上下文（`B.userMessages`：`line 12 / seq 10 / textLen 364`），正文为 `[指挥通信] 消息 ID：beac14bd…`。B 侧 `msg1LandedInThisSession=true`。
- **B→A 落地（A 会话内）**：`agent/inbox/spliced`，`line 367 / seq 365 / target=next-turn / insertedCount=1 / rpcIds=[900979d8-92da-4f0f-bf47-02c322e421a1]`；同一 rpcId 以 `user/message` 进入模型上下文（`A.userMessages`：`line 371 / seq 369 / textLen 607`），正文含“已收到，通信链路正常。身份信息：角色 Team Lead，名称 \"lead\"…”及“回复目标：beac14bd-…”。A 侧 `msg2LandedInThisSession=true`。
- **B 侧确有真实回复工具调用**：`B.commandMessageToolCalls[0]` → `line 32 / seq 30 / name=command_message_reply`，`callId=call_00_sTYWNENsfqd8NjReCPqh3846`，`arguments.requestId=replyToMessageId=beac14bd-1c35-429d-a016-ce4f1f1b1360`。
- **多帧解码事实**：A 转录 `recordCount=397`、B 转录 `recordCount=601`（同文件）。~~原论断「单次解压只得到 215 字节 / A 227 帧 2,064,195 字节 / B 357 帧」~~：**该论断的原始产物（多帧解码明细 `.log`）已不可得，改为不可核**，本报告不再引用帧数与解压字节数，改以现存 `ac2-correlate.json` 的记录数与落地判定为准。
- **存储侧交叉印证**（`mode=ro`；证据 `review\raw\20261127-163409-stores.json` 的 `messages.tables.messages`、`delivery_attempts`，末轮同名 `.log` 已不可得）：
  - msg1 `beac14bd-…`：`kind=request`、`thread_id=self`、`reply_to=null`、`hop=1`、`delivery_status=accepted`、`response_state=replied`、`execution_state=unknown`、`created_at=2026-11-27T06:04:46.943Z`
  - msg2 `900979d8-…`：`kind=reply`、`thread_id=beac14bd-…`、`reply_to=beac14bd-…`、`hop=2`、`delivery_status=accepted`、`response_state=**pending**`、`execution_state=**unknown**`、`created_at=2026-11-27T06:04:51.834Z`
  - `delivery_attempts` 两行 `status=accepted`（06:04:46.960Z / 06:04:51.855Z）

**判定口径（必须随结论一起被引用）**：本项 AC2 的验收文字是“能指出哪些环节只是投递成功而没有执行/人工验收证据”。据此 **AC2 = 通过**，因为：
- 双向**落地**与**线程/replyTo/hop/bindingSnapshot 关联链**在两侧转录与 messages 表中均可查证；
- 同时**明确标注**了未闭环环节：`execution_state=unknown`（两行）、reply 行 `response_state=pending`（A 未做插件级正式回复）、A 第 5 轮 turn 明确写明不回发消息；
- **不**表述为“双向闭环通过”或“A 已回复并验收”——简报 §2.2 明令禁止。

### AC3 跨工作区与重启恢复 —— **通过（附两项必须记录的偏差）**

**判定：通过**（与 Worker 一致）

- **跨工作区（独立实测）**（证据：`review\raw\20261127-164519-ac3-ac4.json` 的 `crossWorkspace`）：
  - A 会话磁盘目录 `…sessions\--D-~6280~672F~7814~53D1~90E8-agent-team-uat--\session-11f22f91-9eac-4d9b-8f9b-075834db1250\session.v4.jsonl.zstd`（543,612 B，sha256 `64844837b6eb7ab9f21ffa92da4ff734dc66ac23db56cd478d1671649fbc812b`，mtime 14:44:12）
  - B 会话磁盘目录 `…\--D-~6280~672F~7814~53D1~90E8-agent-team--\session-c44cb228-abd0-4532-be41-91786174037c\session.v4.jsonl.zstd`（600,086 B，sha256 `88aa91cf8b7a36796c4171d7e54aa6d7b8efc86a5dcb8b3ccb1178d1061be318`，mtime 14:54:31）
  - `workspaceDirsDiffer=true`（两者 workspace 目录名不同）；messages 表中 sender/recipient workspace 交叉为 `0020014b-12a0-4848-b921-dd733eefbd98` ↔ `24730db3-5382-4239-b570-8ab946ad1bd5`
- **写在前 / 读在后（同一脚本内两次只读取库）**：`restartRecovery` 显示两次读取 `read1RowCount=2`、`read2RowCount=2`，`read1/read2CanonicalSha256` 均为 `774e4c748b1f5dc2d0316d49dbcae44cd9172d9588e67b6dd7645b286fd72c42`、`sha256Equal=true`、`fieldLevelDiffCount=0`；消息写入窗口 `writeWindowUtc=[2026-11-27T06:04:46.943Z, 06:04:51.834Z]`（14:04:46–14:04:51 本地），末轮读取时刻 `readAtLocal=2026-11-27T16:45:37+0800`，库文件 `dbFileMtimeLocal=2026-11-27 14:16:15`、`dbFileBytes=36864`、`dbFileSha256=138848ce7a1f85382ceda56ab70b606643fe39bbc507569b709207536429ab64`。**写在前、读在后成立**。（原报告此处写“读取时刻 16:39:23”来自首轮，末轮 JSON 的实测读时刻为 **16:45:37**，本次按现存产物更正。）
- **可用重启候选**：`restartCandidates.count=16`（当日 `Harness process started` 全量 16 次，`allStartsUtc` 首 02:32:21.938Z、尾 08:15:16.482Z），以「晚于最后一次写入」过滤得 `candidatesAfterLastWrite=10` 个，`earliestCandidate=2026-11-27T06:10:58.585Z` = 14:10:58 本地，即简报点名的那一次；`currentHostGenerationStart=2026-11-27T08:15:16.482Z` = 16:15:16 本地。
- **当前宿主进程（简报 §2.3 雷区）**：证据 `review\raw\20261127-163428-host.json`：`Get-NetTCPConnection -LocalPort 43129 -State Listen` → `listenPids=[757080]`（`netTcpConnection.stdout` 亦显示 43129 属 `OwningProcess 757080`、`State Listen`），该 PID `StartTime` = **2026-11-27 16:15:16**。这与简报 §2.3 给的“584848 @ 14:10:58”**不一致**——那组 PID 属于上一代宿主，已不存在。Worker 报告同样写 757080，**未**用旧 PID 或“最新进程/文件 mtime”充数。
- **偏差 1（必须记录）**：简报称“只允许引用 06:10:58Z 那一次重启”，但日志事实是当日 **16 次**宿主启动，其中 **9 次**在 06:10:58Z 之后（`processStarted_after_0620Z=9`，证据 `review\raw\20261127-163610-logscan.json`）。日志模式为 `Harness process exited (signal SIGTERM)` → `launch requested (web profile)` → `previous Harness stopped; starting profile maintenance` → `profile maintenance done` → `starting preset migrations` → `starting <tsZ>` → `Harness process started`，属**宿主应用级 reload**，与验收方无关。Worker 在 `call-scope.md` 第 26 行已如实记录这一点。
- **偏差 2（必须记录）**：我的独立审计确认 Worker **未**主动重启——见 `review\anti-fabrication.md` §2 第 4 项，其会话转录里**没有任何** stop/kill/start 命令（`review\raw\20261127-164519-worker-actions.json`：`toolCallHistogram` 仅 `pwsh=12 / bash=1 / read=9 / write=5 / edit=2`，无进程控制调用；`review\raw\20261127-164312-worker-msg-audit.json` 给出逐条 tool/call 行号），`DSH Desktop` 进程创建时间全部 ≥ 16:15:12（证据 `20261127-163428-host.json` 的 `dshProcessParsed`，早于 Worker 第一条命令 16:23），当前宿主 16:15:16 亦早于 Worker 开始。因此 16:15:16 那次重启与 rc.17 安装（16:14）都是**他因**，不构成“验收方为读后重启”。

### AC4 调用范围次数明确 —— **通过**

**判定：通过**（与 Worker 一致）

证据：`review\raw\20261127-164519-ac4-spotcheck2.json`（我把 `qa\call-scope.md` 的 35 个数据行逐行对照自己的重算结果；该文件 `checks` 数组 35 条，每条含 `line / id / label / count / myValue / supported`）。

**统一口径（F4，本报告与 summary 一律使用，未再出现“23/23 一致、0 不一致”这类压缩失真表述）**：

> **AC4：35 行 = 23 项一致 + 1 项瞬时值差异（第 25 行进程数）+ 11 项不可观测（含第 33/35 行 count 未核实）**

- **23 项一致**（`supported=true`，行号 2/3/5/6/7/8/9/10/11/12/13/14/15/16/17/18/19/20/21/22/23/24/26）：
  - 转录工具调用 **17 行**（md 第 8–24 行）：[A] bash 33 / grep 1 / list_agents 1 / read 7 / read_image 1 / web_fetch 4 / web_search 1 / working_directory 1；[B] bash 3 / command_message_inspect 1 / command_message_reply 1 / edit 1 / list_agents 2 / pwsh 54 / read 20 / subagent 2 / write 3 —— 与我的独立重算（`review\raw\20261127-164519-ac2-correlate.json` 的 `A/B.toolCallHistogram`）逐项完全吻合
  - 存储类 **5 行**（第 2/3/5/6/7 行）：message_events 7 / delivery_attempts 2 / roots.operations 14 / bindings 2 / slot_revisions 2 —— 与我 `mode=ro` 直接查询（`review\raw\20261127-163409-stores.json`）一致
  - 宿主重启 **1 行**（第 26 行）：16 次 —— 与我独立重扫 harness.log（`review\raw\20261127-163610-logscan.json`）一致
- **1 项瞬时值差异**：第 25 行“DSH Desktop 进程数 = 7 @16:24:59/16:25:02”，我在 `spotcheck2` 中重算得 `myProcessCount="8"`（详见下条）。
- **11 项不可观测**（`supported=null`，行号 1/4/27/28/29/30/31/32/33/34/35）：其中第 33/35 行 `count` 为 `**未核实**`（运行期加载版本 / execution_state 归因，`observability=unobservable`）；第 27–32 行与第 34 行属 Worker 自述类“0 次”项（未执行安装/重启/发消息/建孙 Agent/改台账/写宿主目录、A 未做插件级回复），复核方能确认的只是“md 已显式列出 0 次”这一**形式要求**，数值本身无法从一手数据源独立确证，故一并计入不可观测，**不估数**。
- **`0 次` 行已显式列出**（6 行：未重启 / 未装包 / 未发消息 / 未建孙 Agent / 未改台账 / 未写宿主目录）+ A 未做插件级回复 1 行 = **7 行 `0`**，符合“0 次也要列”。
- **md ↔ json 一致性（F3 重做，行号 + 操作名匹配）**：证据 `review\raw\20261128-014845-md-json-cmp.json`（脚本同目录 `20261128-014845-md-json-cmp.py`）：`totalRows=35`、`consistent=33`、`mismatch=0`、`unverifiable=2`、`differences` 2 条（均在第 33/35 行的 `count`：md `**未核实**` vs json `null`，语义等价），按行号一一对齐且 `operation` 逐字相等，**无任何实质不一致**；35 行与 35 行的对应关系由 md 首列行号 ↔ json 行序号建立，未使用 `id`/`n` 键（旧产物 `20261127-164519-ac4-spotcheck2.json` 的 `consistency.mismatches=35` 即该键名缺陷残留，已在该块加注“勿采信、以新比对为准”，原始数字未改）。
- **一处口径差异（非造假）**：第 25 行的进程数是**瞬时采样**——同轮两次独立取样即不同：`20261127-164358-ac4-spotcheck2.json` 的 `myProcessCount="9"`、`20261127-164519-ac4-spotcheck2.json` 的 `myProcessCount="8"`（Worker 记 7 @16:24:59/16:25:02）。~~原报告“16:44:15 → 9；16:44:20 → 8；16:44:24 → 11”~~：**第三次数值 11 的原始产物已不可得，本次不再引用**。该数字随时间波动、不可稳定复现；稳定可复现的是监听 PID **757080 @2026-11-27 16:15:16**（`review\raw\20261127-163428-host.json`），Worker 的备注也正是这样写的。**不构成造假**。

---

## 2. 与 Worker 判定的分歧说明

| 项 | Worker 判定 | 我的独立判定 | 是否一致 | 分歧说明 |
|---|---|---|---|---|
| AC1 | 未核实 | 未核实 | 一致 | 无。文件级与配方级我完全复现；运行期同样不可观测。我**没有**采用任何“运行期已加载”表述。 |
| AC2 | 通过 | 通过 | 一致 | 无。判定口径相同：落地+关联链可查证，`execution_state=unknown` / reply `response_state=pending` 已如实标注。**但**我在报告中把“未闭环环节”从备注提升为**结论口径的一部分**（不表述为“双向闭环通过”），使结论不可被误读。 |
| AC3 | 通过 | 通过 | 一致 | 无。跨工作区目录、写前读后、可用重启候选三者我独立复现。**额外记录两项偏差**：(1) 当日 16 次启动、9 次在 06:20Z 之后（Worker 也已记录）；(2) 简报 §2.3 给的 PID 584848 已失效，当前宿主是 757080 @16:15:16——Worker 与我一致，**简报锚点已过期**。 |
| AC4 | 通过 | 通过 | 一致 | 无。35 行逐行核对按 **23 + 1 + 11** 口径记录（23 项一致 / 1 项瞬时值差异即第 25 行进程数 / 11 项不可观测，含第 33/35 行 count 未核实）；md↔json 经行号匹配重做后 **mismatch 0**。**额外记录**第 25 行进程数为瞬时采样值、不可稳定复现。 |

**结论：四项判定与 Worker 完全一致，无实质分歧。**

---

## 3. 证据索引

### 3.1 我的原始输出（`review\raw\`，全部现存可 `Test-Path`）

2026-11-28 01:49 实测：`review\raw\` 共 **24 个文件、全部为 `.json` / `.py`（0 个 `.log`）**。下表即全量清单。

| 文件 | 内容 |
|---|---|
| `20261127-163347-ac1-pkg.json` | 首轮 AC1：已装目录/tgz 逐文件 SHA256 比对 |
| `20261127-163409-stores.json` | 两个 SQLite `mode=ro` 全量 dump（`roots`/`messages` 6 表，含 messages 每字段行、delivery_attempts） |
| `20261127-163428-host.json` | 43129 监听 PID（757080）、`DSH Desktop` 进程 6 条、HTTP 401 探针、profile 依赖与 live generation、关键文件 sha256/mtime |
| `20261127-163458-logscan.json` | 首轮 harness.log 扫描（含 2026-09-11 插件 recovery 段落） |
| `20261127-163610-logscan.json` | 末轮前 harness.log 扫描：`counts`（192/32/110/16/16/656/128/46/296/95/182/9）、16 条当日启动、8 行 06:11:05Z ESM 报错、46 条插件 warn 行 |
| `20261127-163759-ac2-transcript.json` | A/B 转录类型直方图与首轮落地判定 |
| `20261127-163832-ac2-correlate.json` | 首轮 rpcId ↔ inbox/spliced 关联 |
| `20261127-163920-ac3-ac4.json` | 首轮跨工作区、两次只读取库、重启候选、tool/call 直方图 |
| `20261127-163945-ac4-counts.json` | 首轮 `result:*` 计数、roots action 直方图、红线自检 1–4 |
| `20261127-164010-src-timeline.json` | plugin 源全量 mtime 时间线（`pluginTimeline`：4721 文件 / A 4708 / B 5 / D 8）+ `gitStatus`（23 M / 14 ??） |
| `20261127-164043-worker-trace.json` | Worker 自述抽取、并发开发线检测、UI-002 归因、sessions 活跃度 |
| `20261127-164211-worker-actions.json` | Worker 会话转录全量工具调用审计（首轮） |
| `20261127-164312-worker-msg-audit.json` | 区分“真实 tool/call”与“文本提及”（逐条行号清单） |
| `20261127-164330-ac4-spotcheck.json` | AC4 逐行核对（首轮版本） |
| `20261127-164358-ac4-spotcheck2.json` | AC4 逐行核对（首轮第二版，`myProcessCount="9"`） |
| `20261127-164501-final-facts.json` | 首轮 raw 时间戳顺序（43 qa / 42 review）、写入边界、`profileDep`、A 会话 turn 边界 |
| `20261127-164519-ac2-correlate.json` | **AC2 主证据**：A/B `agent/inbox/spliced` ↔ rpcId、`userMessages`（含 textLen）、tool/call 直方图、`commandMessageToolCalls` |
| `20261127-164519-ac3-ac4.json` | **AC3 主证据**：`crossWorkspace`、`restartRecovery`（两次读库 sha256/字段差异/写窗/读时刻）、`restartCandidates`（16 次/10 候选）、tool/call 直方图 |
| `20261127-164519-ac4-counts.json` | `result:*` 计数、roots action 直方图、plugin vs 已装差异、rc17 安装记录、红线自检 |
| `20261127-164519-ac4-spotcheck2.json` | **AC4 主证据**：35 行逐行核对（`summary` = totalRows 35 / consistent 23 / mismatch 1 / unverifiable 11；`checks` 35 条含 `supported`）；`consistency` 块已加注“键名缺陷残留，勿采信” |
| `20261127-164519-worker-actions.json` | **Worker 未重启的归因证据**：`recordCount=191`、`toolCallHistogram`（pwsh 12/read 9/write 5/edit 2/bash 1）、`pluginDirHits=[]`、`realCommandMessageCalls={}` |
| `20261127-164519-final-facts.json` | 末轮 raw 时间戳顺序（`reviewRawCount=58` 与 58 项 `reviewRawFiles` 清单）、`profileDep`、`aTurns`、`boundaryNewest` |
| `20261127-164600-ac1-pkg.json` | **AC1 主证据**：已装 63 文件 / 1,790,833 B、rc.17 与 rc.8 的 tgz 元数据与 `comparisonVsInstalled`（63/0 与 52/11） |
| `20261128-014845-md-json-cmp.json` | **F3 新产物**：`call-scope.md` ↔ `ac4-call-counts.json` 按行号 + 操作名重做比对（35/33/0/2，逐行 `differences`） |
| `20261128-014845-md-json-cmp.py` | 上述比对的自写脚本（只读两个 qa 输入；文件内注明与旧 `id`/`n` 键匹配的差异） |

### 3.2 Worker 侧只读引用（仅作对照，不作为我的结论依据）

`qa\acceptance-report.md`、`qa\anti-fabrication.md`、`qa\call-scope.md`、`qa\ac1-package-hashes.json`、`qa\ac2-ab-ba-messages.json`、`qa\ac3-cross-workspace-restart.json`、`qa\ac4-call-counts.json`（7 个文件 2026-11-28 01:49 实测全部存在）

### 3.3 首轮/末轮 `.log` 不可得导致的论断改写台账（F1）

| # | 原论断 | 唯一原始产物 | 现状 | 本次处理 |
|---|---|---|---|---|
| 1 | 「md↔json 不一致条数 = 0」 | 已缺失的 `164444` 比对 `.log` | 不可得 + 旧 `consistency` 块给出反例 | **重做**为 `20261128-014845-md-json-cmp.json`（33/0/2，0 实质差异），见 §1-AC4 |
| 2 | 「A 227 帧 2,064,195 B / B 357 帧 / 单次解压 215 B」 | 已缺失的 dezstd-A/B `.log` | 不可得 | **降级为不可核**；改以 `164519-ac2-correlate.json` 的 `recordCount`（397/601）与落地判定为准 |
| 3 | 「Worker 转录 112 帧 / 1,173,999 B」 | 已缺失的 dezstd-W `.log` | 不可得 | **降级为不可核**；改以 `164519-worker-actions.json` 的 `recordCount=191` 与 `toolCallHistogram` 为准 |
| 4 | 「43 + 42 个文件时间戳全表」 | 已缺失的 `164501` `.log` | 不可得 | 改以 `20261127-164501-final-facts.json` 的 `rawOrdering`（43/42/16:40:10/16:33:51/false）与 `164519` 版（58 项清单）为准 |
| 5 | 「06:11:05Z ESM 错误完整上下文（归属 06:10:58Z 代际）」 | 已缺失的 `163703` `.log` | 不可得 | 改以 `20261127-163610-logscan.json` 的 `esm_2026_11_27`（8 行 @06:11:05.110/.111Z、行 199894–199971、+9125ms）为准 |
| 6 | 「当日插件活动行共 6 行（含 04:33:51 目录身份失败、07:45:51 model dispatch 失败）」 | 已缺失的 `163637` 明细 `.log` | 不可得 | **改写**为可核的 4 行 warn（06:11:57–06:12:12Z，`mainlines`）；另 2 行的明细**不可核**，不再作为论断 |
| 7 | 「16 次启动/16 次退出逐行明细」 | 同上 `.log` | 不可得 | 改以 `163610-logscan.json` 的 `counts`（16/16/9）与 `processStarted_2026_11_27` 16 条清单为准 |
| 8 | 「第 25 行进程数三次取样 9/8/11」 | 已缺失的 spotcheck2 `.log` | 部分不可得 | 改写为两次现存取样：`164358` 版 9、`164519` 版 8；11 **不再引用** |
| 9 | 「16:40 之后 plugin 源仍在写入（最新 16:44:55）」 | 已缺失的交付一致性审计 `.log` | 不可得 | 改写为 `20261127-164010-src-timeline.json` 可核的最新写入（16:39:55 `src/model-dispatch-api.js`） |

---

## 4. 总体结论

### **通过**

理由：
1. **四项验收可按现存证据独立复现**：AC4 的 35 行按 **23 + 1 + 11** 口径全部落到 `164519-ac4-spotcheck2.json` 的逐行 `checks`；AC1 文件级、AC2 双向落地、AC3 跨工作区与写前读后，均由自写脚本从一手数据源重算并留下现存 JSON。
2. **八项反造假自检全部通过**（见 `review\anti-fabrication.md` §2「八项自检」，逐项带现存证据路径），**未发现 P0 / P1 / P2 级造假**。
3. Worker 的“未核实”结论**克制且正确**——AC1 未把文件级一致写成运行期已加载；AC2 未把 accepted 写成闭环通过；AC3 未用错 PID；AC4 未估数、0 次行齐全。
4. 发现的偏差均属**环境事实/基线过期**，非 Worker 造假：简报 §2 的 PID 584848 与 rc.8 基线已过期（当前宿主 757080 @16:15:16、已装 rc.17）；简报“只允许一次重启”与日志 16 次启动不符；`plugin\dsh-agent-team` 在 16:30–16:39 被**并发 WB-NEXT UI-002 开发线**改动（`20261127-164010-src-timeline.json`：`duringWorker` 5 项 16:30:03–16:31:00、`duringOrAfterReview` 8 项 16:36:02–16:39:55；与本轮验收无关，已用 Worker 会话转录证明其未触碰 plugin 目录）。

### 必须随结论一并转达的保留（不改变“通过”，但下游不得省略）

- **AC1 运行期加载版本 = 未核实**：不得在后续任何报告中出现“实测运行版本 = 0.7.0-rc.17 / rc.8”。
- **AC2 未闭环环节**：`execution_state=unknown`（两行）、reply 行 `response_state=pending`（A 未做插件级正式回复）、A 第 5 轮明确不回发消息。**不得**表述为“双向闭环通过”或“A 已回复并验收”。
- **AC3 重启证据口径**：以 **06:10:58Z / 14:10:58 本地**那一次为可引用证据；当日共 16 次启动、9 次在其后，均为宿主应用级 reload（他因）。**不得**用“最新进程”或文件 mtime 充当重启证据。
- **AC4 口径与第 25 行**：35 行 = **23 项一致 + 1 项瞬时值差异（第 25 行进程数）+ 11 项不可观测（含第 33/35 行 count 未核实）**；第 25 行的 7 是 16:24:59/16:25:02 的瞬时采样，我两次独立取样得 9（16:43:58）与 8（16:45:44），随时间波动；稳定可复现的是监听 PID **757080 @2026-11-27 16:15:16**。

### 遗留观察（不构成阻塞，供下一阶段处置）

- `plugin\dsh-agent-team` 工作树存在**长期未提交的并发改动**（`20261127-164010-src-timeline.json` 的 `gitStatus.stdout` 显示 **23 个 M + 14 个 ??**，含 `scripts/ui-002-*.mjs` 新文件），且复核期间仍在写入（该 JSON 的 `pluginTimeline.duringOrAfterReview` 8 项，最新 16:39:55 `src/model-dispatch-api.js`；16:40 之后的写入明细原始产物已不可得，本次不再引用具体文件）。建议后续验收轮次开始前冻结该工作树，或明确“源码树处于并发开发中，源码级断言不作为本轮证据”。
- `commander's-baseline\baseline.md` 的 messages 行为全 `None`（上游用 camelCase 取 snake_case 列），**不可作为数据源**；本轮 Worker 已弃用，我亦未使用。
