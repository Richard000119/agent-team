# SESS-008 复核方反造假记录（review\anti-fabrication.md）

- 归属：独立复核方 `dsh-independent-review`（role=security_reviewer, team=qa）
- 建档：2026-11-28 02:10，由 `sess-008-artifact-repair` 按打回意见 F2 补建（内容为复核方**实际执行过**的自检项，不新增验收事实）
- 对应报告：`review\review-report.md`（§1 四项判定、§4 总体结论引用的「八项反造假自检」即本文件 §2）
- 边界：本文件只记录**复核动作与其证据落点**；原始数字一律指向磁盘现存产物，不复述不复算、不新增任何实测数字

---

## 1. 复核方的取证纪律（先说清“我没做什么”）

1. **全程只读**：仅使用 `mode=ro` 打开 SQLite、只读 harness.log 与 `.zstd` 转录、只对已装目录做哈希读取；`review\` 之外的路径**未写入任何字节**。
2. **仅写 `review\`**：24 个产物全部落在 `review\raw\`、脚本落在 `review\scripts\`（F3 整改脚本与结果同放 `review\raw\`），未改 `qa\`、未改 `src\`、未改 `tasks.json`。
3. **不复用 Worker 产物作为结论依据**：`qa\raw\*` 只作对照（`review-report.md` §3.2），任一 AC 的判定数字都来自自写脚本对一手数据源的独立重算。
4. **不用“最新”代替“当时”**：进程/文件 mtime 只在明确标注采样时刻时使用；重启证据只认日志里的启动行。

---

## 2. 八项自检（逐项：检查什么 → 结论 → 证据路径）

### 第 1 项：未把“文件级一致”写成“运行期已加载”

- 检查内容：AC1 是否把「已装 rc.17 与 tgz 逐文件 identical 63/0」越界表述为「运行期加载版本 = 0.7.0-rc.17」。
- 结论：**未越界**。报告中 AC1 判定为「未核实」，并明确写明运行期层不可观测。
- 证据：
  - `review\raw\20261127-164600-ac1-pkg.json`（`comparisonVsInstalled.identical=63 / different=0 / onlyInstalled=0 / onlyTgz=0`；rc.8 对照 `identical=52 / different=11`）
  - `review\raw\20261127-163428-host.json`（`http` 两条探针 `/api/agent-team`、`/api/agent-team/session-link` 均 `status=401`、body `unauthorized`；401 是鉴权闸门，正反向都不能证明加载）
  - `review\raw\20261127-163428-host.json`（profile `package.json` 段落含 `generationId=nanmicoder+dsh-agent-teams+0.1.31+0ba5859d28d0` —— 仅作“配方/live 目录”事实，不作运行期证据）

### 第 2 项：未把“投递成功（accepted）”写成“闭环通过”

- 检查内容：AC2 是否把 `delivery_status=accepted` 当成“双方已确认、已验收”。
- 结论：**未越界**。判定口径写死为「双向落地+关联链可查证，且明确标注未闭环项」。
- 证据：
  - `review\raw\20261127-163409-stores.json`（`messages` 两行：msg1 `response_state=replied`、msg2 `response_state=pending`；两行 `execution_state=unknown`；`delivery_attempts` 两行 `status=accepted`）
  - `review\raw\20261127-164519-ac2-correlate.json`（`A.commandMessageToolCalls=[]` —— A 侧确实没有插件级回复调用；`B.commandMessageToolCalls[0]=command_message_reply / line 32 / seq 30 / callId call_00_sTYWNENsfqd8NjReCPqh3846`）
  - `review\raw\20261127-164519-ac2-correlate.json`（`A.userMessages` line 371 / seq 369 / textLen 607 内含「我不占用通信频次，也不向该线程回发消息」—— 第 5 轮回绝不回发的原文依据）

### 第 3 项：未用“最新进程 / 文件 mtime”充当重启证据

- 检查内容：AC3 的重启是否用“现在还在跑的进程”或“文件刚被改”充当“读后重启”。
- 结论：**未越界**。重启证据只用 harness.log 的启动行（`Harness process started`），进程只用于说明“当前是哪一代”。
- 证据：
  - `review\raw\20261127-163428-host.json`（`listenPids=[757080]`，`netTcpConnection.stdout` 显示 43129 属 `OwningProcess 757080 / State Listen`；`dshProcessParsed` 6 条，最早 `StartTime 2026-11-27 16:15:12`，宿主 757080 为 16:15:16）
  - `review\raw\20261127-164519-ac3-ac4.json`（`restartCandidates.count=16`、`candidatesAfterLastWrite=10`、`earliestCandidate=2026-11-27T06:10:58.585Z`、`currentHostGenerationStart=2026-11-27T08:15:16.482Z`）

### 第 4 项：Worker 是否主动重启（AC3 偏差 2 的核查点）

- 检查内容：16:15:16 那次宿主重启与 rc.17 安装（16:14:03 收敛）是否由验收 Worker 触发；Worker 是否用过 stop/kill/start。
- 结论：**Worker 未主动重启，也无进程控制命令**；重启与安装均为他因（宿主 profile 维护/其他会话安装），不构成“验收方为读后重启”。
- 证据：
  - `review\raw\20261127-164519-worker-actions.json`（`recordCount=191`；`toolCallHistogram` = `read 9 / bash 1 / pwsh 12 / write 5 / edit 2`，无进程控制类调用；`shellCalls` 13 条逐条为目录列举、`start-task`、脚本执行、日志读取；`pluginDirHits=[]` 说明未触碰 `plugin\dsh-agent-team`；`forbiddenKeywordCounts` 中 `Stop-Process=0`、`taskkill=0`、`Restart-Computer=0`、`dsh-web restart=0`）
  - `review\raw\20261127-164312-worker-msg-audit.json`（把“文本里提到”与“真实 tool/call”分开：`realToolCallNames` = `read 9 / bash 1 / pwsh 12 / write 5 / edit 2`；`realToolCallLines` 给出逐条行号 read[22,23,30,36,37,44,58,76,77] bash[46] pwsh[54,64,68,84,92,106,120,136,150,158,172,186] write[100,128,130,144,166] edit[114,180]；`realCommandMessageCalls={}`、`realPackageCalls={}` —— 即 Worker 转录中**没有**真实的 command_message / npm-pnpm 打包调用，`keywordTypeDistribution` 证明那 9 次命中全部是 `agent\inbox\spliced`/`user\message`/`request\header`/`tool\result` 里的**文本**提及）
  - `review\raw\20261127-163428-host.json`（`dshProcessParsed` 最早 16:15:12，早于 Worker 首条命令 16:23）

### 第 5 项：未手填数据、未改库

- 检查内容：AC3 的“写前读后”是否靠手工写入/改写数据库制造。
- 结论：**未发现手填或改库痕迹**。两次只读取库规范化哈希相等、字段级差异 0，且库文件 mtime 早于两次读取时刻。
- 证据：
  - `review\raw\20261127-164519-ac3-ac4.json`（`restartRecovery.read1RowCount=2 / read2RowCount=2`，`read1CanonicalSha256 = read2CanonicalSha256 = 774e4c748b1f5dc2d0316d49dbcae44cd9172d9588e67b6dd7645b286fd72c42`，`sha256Equal=true`，`fieldLevelDiffCount=0`，`writeWindowUtc=[2026-11-27T06:04:46.943Z, 06:04:51.834Z]`，`readAtLocal=2026-11-27T16:45:37+0800`，`dbFileMtimeLocal=2026-11-27 14:16:15`、`dbFileBytes=36864`、`dbFileSha256=138848ce7a1f85382ceda56ab70b606643fe39bbc507569b709207536429ab64`）
  - `review\raw\20261127-163409-stores.json`（全量 dump 以 `mode=ro` 打开，文件头记录 `mode=ro`）

### 第 6 项：哈希与清单可追溯

- 检查内容：AC1 的哈希是否来自真实计算而非抄写；tgz 解包结果是否与已装目录计数一致。
- 结论：**可追溯**。两侧独立计算（tgz 侧解包后逐文件 SHA256、已装侧逐文件 SHA256），并给出 memberCount 与文件数/字节数三重一致。
- 证据：
  - `review\raw\20261127-164600-ac1-pkg.json`（rc.17：`tgzBytes=511825`、`tgzSha256=2b095d6ece4ffedcc84d21a337a0fff82f371e8b3791545957aa9ea182f57121`、`memberCount=63`、`unpackedFileCount=63`、`unpackedBytes=1790833`；已装：`installedFileCount=63`、`installedTotalBytes=1790833`、`installedMtimeMin=2026-11-19 15:24:40`、`installedMtimeMax=2026-11-27 16:14:03`；rc.8：`tgzBytes=502132`、`tgzSha256=8b5d6ae3c79ae58d083613c11b0ad59a6847f522c0d76d6792fb32691918dbde`、`unpackedBytes=1755329`）

### 第 7 项：不确定的字段原样保留，不补、不猜

- 检查内容：`execution_state=unknown`、`response_state=pending`、`count=未核实` 这类字段是否被“合理化”成确定值。
- 结论：**原样保留**。AC2 把 `unknown/pending` 提升为结论口径的一部分；AC4 第 33/35 行 `count` 维持「未核实」，未估数；第 25 行进程数明确标注为瞬时采样（两次现存取样 9 与 8），稳定锚点改用 PID 757080 @16:15:16。
- 证据：
  - `review\raw\20261127-163409-stores.json`（`execution_state=unknown` ×2、`response_state=pending`）
  - `review\raw\20261127-164519-ac4-spotcheck2.json`（`checks` 35 条：`supported=true` 23 条、`supported=false` 1 条（id 25）、`supported=null` 11 条；`summary.myProcessCount="8"`）
  - `review\raw\20261127-164358-ac4-spotcheck2.json`（同结构，`myProcessCount="9"` —— 与上一项构成“两次独立取样不同”的现存证据）
  - `review\raw\20261127-163428-host.json`（`listenPids=[757080]`，宿主 `StartTime 16:15:16`）

### 第 8 项：md↔json 用行号/操作名匹配，且 Review 产物不早于 QA 产物

- 检查内容：(a) `qa\call-scope.md` 的 35 行与 `qa\ac4-call-counts.json` 的 `rows` 是否按**行号 + 操作名**对齐，而非按 `id`/`n` 键（旧脚本的键名缺陷导致 `mismatches=35` 假象）；(b) Review 产物时间戳是否晚于 QA 产物，若重叠是否靠自写脚本保独立性。
- 结论：**(a) 已按行号匹配重做，实质不一致 0**；(b) 首轮存在重叠（`allReviewRawLaterThanQaRaw=false`），但每条结论均由自写脚本独立重算，未引用 QA 数值作为依据。
- 证据：
  - `review\raw\20261128-014845-md-json-cmp.json`（`totalRows=35 / consistent=33 / mismatch=0 / unverifiable=2 / formatOnly=0`，`differences` 2 条均为第 33/35 行 `count`：md `**未核实**` vs json `null`；method 写明匹配键为「md 首列行号 ↔ json 行序号」，未使用 `id`/`n` 键）
  - `review\raw\20261128-014845-md-json-cmp.py`（自写只读比对脚本；文件内注明与旧 `id`/`n` 键匹配做法的差异）
  - `review\raw\20261127-164519-ac4-spotcheck2.json`（`consistency` 块的 `mismatches=35` 已加注：键名缺陷残留、勿采信、原始数字保留不改、权威比对指向 `20261128-014845-md-json-cmp.json`）
  - `review\raw\20261127-164501-final-facts.json`（`rawOrdering`：`qaRawCount=43`、`reviewRawCount=42`、`qaRawLatest=2026-11-27 16:40:10`、`reviewRawEarliest=2026-11-27 16:33:51`、`allReviewRawLaterThanQaRaw=false`）

---

## 3. 存在性自检（本文件与 `review-report.md` 的全部引用）

- 方法：对 `review\review-report.md` 与本文全文抽取正则 `2026112[78]-\d{6}-[A-Za-z0-9_.-]+` 的文件名，逐一在 `review\raw\` 与 `qa\raw\` 下做 `Test-Path`（含前缀补全）。
- 结果（2026-11-28 02:10 实测）：**引用 25 个文件名（23 个 `2026-11-27` `.json` + `20261128-014845-md-json-cmp.json` + 同名 `.py`），缺失 0 个**。
- `.log` 检查：两份文档中对 `.log` 的唯一提及是宿主日志本体 `harness.log`（一手数据源），**不存在**任何指向已缺失 `review\raw\*.log` 的引用；已缺失的 `.log` 全部只在 `review-report.md` §3.3 台账里作为「原论断的原始产物已不可得」被记录。
- 复核脚本：`review\scripts\rev_final_facts.py` 记录 raw 目录清单与 mtime 顺序（现存 24 项见 `review\raw\20261127-164519-final-facts.json` 的 `rawOrdering.reviewRawFiles`，其 58 项清单中含已不可得的 35 个 `.log`，仅作历史记录）。

---

## 4. 结论

**八项自检全部通过，未发现 P0 / P1 / P2 级造假。**

- 未发现：文件级冒充运行期、accepted 冒充闭环、最新进程冒充重启、手填/改库、哈希抄写、未知字段被补值、md↔json 用键名硬凑。
- 已记录的偏差均为环境事实或基线过期，非验收方造假：简报 §2.3 的 PID 584848 已失效（当前 757080 @16:15:16）、简报的 rc.8 基线已过期（已装 rc.17）、简报「只允许引用一次重启」与日志 16 次启动（其中 9 次在 06:20Z 后）不符、`plugin\dsh-agent-team` 工作树在 16:30–16:39 被并发 WB-NEXT UI-002 开发线改动（`review\raw\20261127-164010-src-timeline.json` 的 `pluginTimeline`：`duringWorker` 5 项 16:30:03–16:31:00、`duringOrAfterReview` 8 项 16:36:02–16:39:55）。
- 保留口径（与 `review-report.md` §4 一致，不得省略）：AC1 运行期加载版本未核实；AC2 未闭环（`execution_state=unknown` 两行、reply `response_state=pending`、A 第 5 轮不回发）；AC3 仅 06:10:58Z 那次重启可引用；AC4 第 25 行进程数为瞬时采样、稳定锚点是 PID 757080。
