# SESS-008 账本复核（ledger review）

- 项目 slug：`session-link-review`
- 任务：`SESS-008` 真实DSH普通会话双向闭环验收（账本状态 `review`，assignee `dsh-acceptance-session`，updated_at `2026-11-28T01:42:53+08:00`，`review=null`，`review_history=[]`）
- 审核人：`sess-008-ledger-reviewer`（独立 reviewer 会话，root=lead）
- 审核时间：2026-11-28 01:45 +08:00（只读核查窗口 01:43–01:47）
- 审核范围与限制：仅读取本任务 4 个 qa/review 证据文件 + `projects/session-link-review/tasks.json` + `review/raw/` 下 JSON 与目录清单；未修改 `src`、未运行全量测试、未开启新验收轮次、未访问 DSH 安装目录、未代 Worker 补任何证据。
- 结论：**打回（reject）**。理由不是「结论口径夸大」，而是**被引用的复核证据链大面积不存在，且 review 侧自身原始输出与其结论互相矛盾**（详见 §3）。实质事实我已独立复核，成立（详见 §2）。

---

## 1. 核对方法

1. 5 个必需文件逐一打开（`read`/`grep` + PowerShell 以 UTF-8 直读），不采信文件名与账本描述。
2. 对 `review/raw/` 存活 JSON 重算关键值（AC1 包清单、AC2 落地与 rpcId、AC3 跨工作区/重启候选、AC4 工具直方图），与报告逐项对照。
3. **不依赖** review 侧脚本输出，自行把 `qa/call-scope.md` 的 35 数据行与 `qa/ac4-call-counts.json` 的 35 行按行号重做一次比对。
4. 用脚本把 `review-report.md` 中**每一个**被引用的 `review\raw\*` 文件名解析为实际路径并做存在性测试（结果见 §3-R1）。
5. 以 `tasks.json` 中 SESS-008 `summary` 原文为被审对象（UTF-8 原文，见 §2 第 10 行）。

---

## 2. 逐条核对表

| # | 待核事项 | 账本/报告断言 | 我的实测 | 判定 | 证据路径 |
|---|---|---|---|---|---|
| 1 | 独立复核报告存在且给出「通过」+ 四条强制保留 | 存在，总体「通过」 | 179 行；AC1 **未核实** / AC2 通过 / AC3 通过 / AC4 通过；`## 4. 总体结论` 判「通过」，四条保留在 169–175 行齐全，最后一条为第 25 行进程数瞬时采样 | 一致 | `projects/session-link-review/artifacts/SESS-008/review/review-report.md:48-112,159-175` |
| 2 | Worker 验收报告 | 存在，四项判定同上 | 258 行；AC1 未核实（63 文件 / 1,790,833 B / `0.7.0-rc.17`；已装 vs rc17 identical 63/different 0；vs rc8 52 同 / 11 异；`/api/agent-team` 与 `/api/agent-team/session-link` 均 401）；AC2 通过但注明 `response_state=pending`、`execution_state=unknown`、A 明示不回发；AC3 通过；AC4 通过 | 一致 | `projects/session-link-review/artifacts/SESS-008/qa/acceptance-report.md` |
| 3 | 反造假自查 | 存在 | 183 行，**七条**检查（非八条）；逐条声明未把文件级写成运行期加载、未把 accepted 写成闭环、未用 mtime 当重启证据、未重启宿主、未手填 messages、哈希可追溯、`execution_state` 原样保留 | 一致（但见 R2：review 侧无对应文件） | `projects/session-link-review/artifacts/SESS-008/qa/anti-fabrication.md` |
| 4 | 调用范围表 | 35 行 | 55 行；**35 数据行**；第 25 行 DSH Desktop 进程数 = 7 @16:24:59/16:25:02（备注监听 PID 757080 @16:15:16.315）；第 26 行当日宿主重启 16 次；第 33/35 行次数 = **未核实** | 一致 | `projects/session-link-review/artifacts/SESS-008/qa/call-scope.md` |
| 5 | 次数表 JSON | 35 行 | `rowCount=35`，`rows` 实际 35；行键 `operation,count,sessionOrWorkspace,workspace,time,source,observability,note`；第 33/35 行 `count=null` + `observability=unobservable` | 一致 | `projects/session-link-review/artifacts/SESS-008/qa/ac4-call-counts.json` |
| 6 | **(a) 运行期加载版本** | summary 写「运行期加载版本未核实（不得表述为实测运行 rc.17/rc.8）」 | 报告 AC1 判 **未核实**，`review-report.md:171` 保留条款原文为「不得在后续任何报告中出现『实测运行版本 = 0.7.0-rc.17 / rc.8』」；全文无「实测运行版本」表述。文件级事实仅作文件级陈述：63 文件 / 1,790,833 B / `0.7.0-rc.17`；rc.17 tgz 511,825 B、sha256 `2b095d6e…f57121`、63 成员/63 文件/1,790,833 B | **未夸大，保留到位** | `review/raw/20261127-164600-ac1-pkg.json`；`review-report.md:50-64` |
| 7 | **(b) AC2 是否被写成「双向闭环通过」** | summary 未写闭环，写「双向落地与 rpcId 关联链可复现」+ 保留条款列 `pending`/`unknown`/第 5 轮不回发 | A 转录 397 行：`msg1Landed=False`、`msg2Landed=True`；B 转录 601 行：`msg1Landed=True`、`msg2Landed=False`；cross 四项全 `true`；B 侧 `command_message_reply`（line 32 / seq 30 / callId `call_00_sTYWNENsfqd8NjReCPqh3846`）`requestId=replyToMessageId=beac14bd-1c35-429d-a016-ce4f1f1b1360`；**A 侧 `commandMessageToolCalls` 为空**（A 从未调用 `command_message_*`，佐证无插件级回复） | **未夸大，闭环未被虚报** | `review/raw/20261127-164519-ac2-correlate.json` |
| 8 | **(c) AC3 是否只引用 06:10:58Z/14:10:58 那次** | summary 写「AC3 仅 06:10:58Z/14:10:58 本地那次重启为可引用证据」 | 重启候选 16 次（02:32:21.938Z … 08:15:16.482Z），写后候选 10 个，`earliestCandidate=06:10:58.585Z`，`currentHostGenerationStart=08:15:16.482Z`；另 9 个候选（06:37–08:15）**未被当作证据**；读前/读后 canonical sha256 均 `774e4c74…d72c42`，`fieldLevelDiffCount=0`，写窗 06:04:46.943Z–06:04:51.834Z，读时 2026-11-27T16:45:37+0800 | **限定正确，无越界引用** | `review/raw/20261127-164519-ac3-ac4.json` |
| 9 | **(d) AC4 第 25 行进程数** | summary 写「瞬时采样，稳定可复现的是监听 PID 757080 @16:15:16」 | host 快照（16:34:31）`listenPids=[757080]`、`netTcpConnection` 显示 43129 Listen 属 757080、`dshProcessCount=6`、757080 StartTime `2026/11/27 16:15:16`；报告称其 16:44 三次取样为 9/8/11 | **未当成稳定事实**（但见 R4：summary「23/23 一致」漏记 1 处差异 + 11 项不可观测） | `review/raw/20261127-163428-host.json`；`review-report.md:93,110,174` |
| 10 | 账本 summary 原文 | — | 完整引用：「独立复核通过（artifacts/SESS-008/review/review-report.md）：AC1 文件级与配方级一致（已装 0.7.0-rc.17，63 文件 1,790,833 字节，SHA 逐文件比对含 rc.8 的 11 处差异）；AC2 双向落地与 rpcId 关联链可复现；AC3 跨工作区目录归属与写前读后可复现；AC4 35 行逐行核对 23/23 一致、md 与 json 不一致 0 处。强制保留：运行期加载版本未核实…；AC2 未闭环（execution_state=unknown 两行、reply response_state=pending、A 第 5 轮不回发）；AC3 仅 06:10:58Z/14:10:58 本地那次重启为可引用证据；AC4 第 25 行 DSH 进程数为瞬时采样，稳定可复现的是监听 PID 757080 @16:15:16。」 | 四条风险点均**未夸大**；「AC4 …23/23 一致、md 与 json 不一致 0 处」为**不完整且当前无证据支撑**的表述（R3/R4） | `projects/session-link-review/tasks.json:396` |
| 11 | review 侧证据可回溯性 | §3.1 索引的 raw 产物是复核结论的依据 | 引用 26 个 `review\raw\*` 文件名 → **仅 7 个存在，19 个不存在**（13 个 `.log` 全缺 + 6 个 `.json` 缺）；`review\raw\` 实际只有 23 个 `.json`、**0 个 `.log`** | **不一致，打回** | `review-report.md:129-152`；`review/raw/` 清单 |
| 12 | md ↔ json 一致性断言 | 报告 `:109` 与 summary 均称「不一致条数 = 0」，依据 `20261127-164444-md-json-cmp.log` | 该 `.log` **不存在**；同轮 `20261127-164519-ac4-spotcheck2.json` 的 `consistency` 块记录 `mismatches` = **35 条 "missing in json"**（脚本按不存在的 `id`/`n` 键匹配所致），与其 `summary`（totalRows 35 / consistent 23 / mismatch 1 / unverifiable 11）不一致。我按行号自比对得到 35/35 行实质一致、仅 6 处表层差异（md 的 `└ ` 前缀 vs json 前导空格 ×4；第 33/35 行 md `**未核实**` vs json `null` ×2） | **结论方向可成立，但现有 raw 记录反证它** | `review/raw/20261127-164519-ac4-spotcheck2.json`；`qa/call-scope.md`；`qa/ac4-call-counts.json` |
| 13 | 独立反造假记录 | `:165`「八项反造假检查全部通过（详见 `review\anti-fabrication.md`）」 | `review/anti-fabrication.md` **不存在**；报告正文亦无「反造假检查」章节（只有 §0/1/2/3/4）；`:95` 交叉引用「§2 反造假检查第 4 项」，而 §2 实为「与 Worker 判定的分歧说明」——**死链** | **不一致，打回** | `review-report.md:95,114,165` |
| 14 | 表行数标注 | summary 与 §AC4 为 35 行 | `qa/acceptance-report.md` 结论速览第 19 行写「37 行表」；`qa/anti-fabrication.md:143` 写「AC4 37 行次数表」；`qa/call-scope.md` 与 `ac4-call-counts.json` 实为 35 | **标注不一致（需统一）** | `qa/acceptance-report.md:19`；`qa/anti-fabrication.md:143` |

---

## 3. 缺口（打回依据）

**R1（P1，可回溯性失效）** — `review-report.md:129-152` 的 §3.1 证据索引列出 26 个 `review\raw\*` 产物，磁盘上只有 7 个存在：
- 存在：`20261127-164312-worker-msg-audit.json`、`164519-ac2-correlate.json`、`164519-ac3-ac4.json`、`164519-ac4-counts.json`、`164519-ac4-spotcheck2.json`、`164519-final-facts.json`、`164519-worker-actions.json`。
- 缺失 13 个 `.log`（全部）：`163637-logscan-detail2`、`163703-esm-context`、`163739-dezstd-A`、`163739-dezstd-B`、`163747-deliverable-consistency-audit`、`164152-dezstd-W`、`164444-md-json-cmp`、`164501-final-facts`、`164519-ac1-pkg`、`164519-ac2-correlate`、`164519-ac3-ac4`、`164519-ac4-spotcheck2`、`164519-stores`。
- 缺失 6 个 `.json`：`164519-ac1-pkg`（实际名 `164600-ac1-pkg.json`）、`164519-host`（仅有首轮 `163428-host.json`）、`164519-logscan`、`164519-src-timeline`、`164519-stores`、`164519-worker-trace`。
后果：报告的核心论证（多帧 zstd 解码 A 227 帧 / B 357 帧、`final-facts.log` 的 43+42 文件时间戳排序、ESM 上下文归属、Worker 未重启的进程时间线）**按索引无法再现**。

**R2（P1，声明了不存在的自查）** — `:165` 断言「八项反造假检查全部通过，详见 `review\anti-fabrication.md`」，该文件不存在，报告正文也无该章节；`:95` 的「§2 反造假检查第 4 项」指向的是「与 Worker 判定的分歧说明」。复核的独立性与其反造假自证目前**只有声明、没有产物**。

**R3（P1，raw 与结论互相矛盾）** — 「md ↔ json 不一致 0 处」的两处依据同时失效：`164444-md-json-cmp.log` 不存在；同轮 `164519-ac4-spotcheck2.json` 的 `consistency.mismatches` 明确记录 35 条 "missing in json"。即以现有 raw 为证，该断言得到的是**反例**而非支持。（我自行按行号比对的结果是 35/35 实质一致，但那是我的复核，不能替 Worker/复核方的产物。）

**R4（P2，summary 压缩失真）** — summary「AC4 35 行逐行核对 23/23 一致」未带上同一份 raw 的 `mismatch=1`、`unverifiable=11`（35 = 23 + 1 + 11）。报告正文 `:121,140` 写了「1 项瞬时值差异」，summary 省略后会使下游读成「35 行全部一致」。

**R5（P2，口径标注不一致）** — 35 行 / 37 行混用：`qa/acceptance-report.md:19`「37 行表」、`qa/anti-fabrication.md:143`「AC4 37 行次数表」，而 `qa/call-scope.md`、`qa/ac4-call-counts.json`、`review-report.md` §AC4 均为 35 行。

**明确不构成打回理由（避免误伤）**：四条强制保留在 summary 与报告中**都在**，且我逐条验证其表述未越界——运行期加载版本未被写成实测 rc.17/rc.8；AC2 未被写成「双向闭环通过」；AC3 只引 06:10:58Z 那次（其余 9 个写后候选未被当证据）；第 25 行进程数被标注为瞬时采样。实质事实（AC1 文件级、AC2 双向落地与 rpcId、AC3 跨工作区/写前读后、AC4 35 行与 17 项工具计数、监听 PID 757080 @16:15:16）经我独立重算全部成立。

---

## 4. 可执行整改项（补完即可重提）

| 编号 | 整改内容 | 责任 | 验收方式 |
|---|---|---|---|
| F1 | 二选一并写明：(a) 补齐 §3.1 列出的 19 个缺失产物（13 `.log` + 6 `.json`，含 `164519-stores/host/logscan/src-timeline/worker-trace`，`ac1-pkg` 命名为 `164600-ac1-pkg.json`）；或 (b) 把 §3.1 索引改写为**仅列实际存在的 23 个 `.json`**，并逐行删除/改写依赖这些 `.log` 的论断（`20261127-164444-md-json-cmp.log`、`164519-stores.log`、`dezstd-A/B` 帧数、`164501-final-facts.log` 时间戳排序、`163703-esm-context.log` 归属） | QA Lead / 复核人 | 报告每个 raw 引用都能 `Test-Path` 为真；以脚本对报告全文文件名做存在性测试，0 缺失 |
| F2 | 产出 `review/anti-fabrication.md`（复核方自己的反造假记录，逐条标注证据路径），或删除 `:165` 的「八项…详见 `review\anti-fabrication.md`」并在正文补出实际执行的自检项；同时修正 `:95` 指向「§2 反造假检查第 4 项」的死链 | 复核人 | 报告中不再出现不存在的文件路径与不存在的章节号 |
| F3 | 重跑 md↔json 逐行比对，改用**行号/操作名**匹配（勿用 `id`/`n` 键），把结果落盘为 `review/raw/<新时间戳>-md-json-cmp.json`；若保留 `164519-ac4-spotcheck2.json`，须在其 `consistency` 块加注「该块为脚本键名缺陷残留，勿采信」或整体重生成 | 复核人 | 新产物中 `mismatches` 与我的自比对一致（预期 0 实质差异 / 6 处表层格式差异需列明） |
| F4 | 修正 AC4 表述口径：统一为「35 行 = 23 项一致 + 1 项瞬时值差异（第 25 行进程数）+ 11 项不可观测（含第 33/35 行 count 未核实）」；summary 与报告同步 | Worker + 复核人 | summary 与新报告文本一致，且与 `ac4-spotcheck2.json` 的 `summary` 四元数吻合 |
| F5 | 统一表行数标注：`qa/acceptance-report.md:19` 与 `qa/anti-fabrication.md:143` 的「37 行」改为「35 行」 | Worker | `grep -n "37 行"` 在 qa/ 下 0 命中 |
| F6 | summary 首句「独立复核通过」旁补一句四项分档（AC1 未核实 / AC2 保留未闭环 / AC3 通过 / AC4 通过），避免「通过」被读成四项全过 | Worker / Commander | summary 文本含四项分档 |

---

## 5. 强制保留（沿用，重提时不得删改）

1. **AC1 运行期加载版本 = 未核实**：不得出现「实测运行版本 = 0.7.0-rc.17 / rc.8」。
2. **AC2 未闭环**：`execution_state=unknown` 两行、reply `response_state=pending`、A 第 5 轮不回发。
3. **AC3 仅 06:10:58Z / 14:10:58 本地那次重启可引用**；当日另有 9 个写后候选不得当证据。
4. **AC4 第 25 行进程数为瞬时采样**；稳定可复现的是监听 PID **757080 @2026-11-27 16:15:16**。

---

## 6. 审核动作（已执行，含实测记录）

- 判定：**打回**。
- 执行命令（slug 与 task_id 置于末尾）：`.\team.cmd review-task session-link-review SESS-008 --reject --reviewer sess-008-ledger-reviewer --feedback "<中文>"` → 输出「审核结果: 退回修订」。
- 账本实测结果（`projects/session-link-review/tasks.json`）：
  - `SESS-008.status` = `blocked`，`updated_at` = `2026-11-28T01:45:59+08:00`；
  - `review.approved` = `false`，`review.reviewer` = `sess-008-ledger-reviewer`，`review.at` = `2026-11-28T01:45:59+08:00`；
  - `review_history` 长度 1（approved=false）；
  - `.\team.cmd status session-link-review` → `active 90% (9/10)`，`blocked: 1 | completed: 9`，`- SESS-008 [blocked]`。
- **CLI 实测缺陷（需上游知悉）**：`--feedback` 含换行时只保存第一行（`review.feedback` 与 `review_history[0].feedback` 均仅剩首句）。因此完整打回依据与 F1–F6 整改项已用 `.\team.cmd block-task session-link-review SESS-008 --reason "<单行全文>"` 写入 `block_reason`（1,788 字符，含 R1–R5 + F1–F6 + 四条强制保留），并同时落在 `projects/session-link-review/events.jsonl` 的 `task.blocked` 记录（2026-11-28T01:46:22+08:00）。任务已处于 blocked，无法二次 `review-task`（实测返回「错误: 任务当前不在 review 状态」），故未重复提交。
- 打回后按 AGENTS.md 约定由 Leader 重新派发整改；整改完成后重新提交 review，届时复核范围只需覆盖 F1–F6 与 §5 保留条款。

审核时间：2026-11-28 01:43–01:47 +08:00（账本动作 01:45:59 / 01:46:22）
