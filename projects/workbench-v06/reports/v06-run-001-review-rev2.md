# V06-RUN-001 rev.2 窄幅复审报告

- 复审标签：`V06-RUN-001-reviewer-lane1r`
- 复审对象：`workbench-v06` / `V06-RUN-001` rev.2（作者 `V06-RUN-001-architect-lane1`）
- 复审时点：2026-11-20T18:47–18:51+08:00
- 复审范围：只核 rev.1 的阻断 A/B、四项非阻断、rev.2 新增证据；按指示**未重做抽取与哈希实验**（241 文件只做 manifest 未变 + 5 条抽查）。
- 复审产物：[v06-run-001-review2-probe.mjs](../artifacts/v06-run-001-review2-probe.mjs)、[v06-run-001-review2-utf8.txt](../artifacts/v06-run-001-review2-utf8.txt)（18:50:59，exit 0，41,685 bytes）
- 边界：只读；未改作者产物/抽取物/src/账本，未 git add/commit，未装停/重启宿主，未触碰 `projects/workbench-live-readonly`。

## 0. 结论

**APPROVE。** rev.1 的两项阻断均已按实质修正，四项非阻断均落实；rev.2 新增 `dsh-tool-cordis` 抽取（15 文件）与主 241 文件 manifest 分离，`verify_evidence.py` 38 引用复跑 0 失败；作者给出的 md/json sha256 与字节数实算一致；未发现回退或新的可复现错误。仅余 3 处表述性建议（§3），不阻断。

## 1. 阻断 A：`subagent/end` 定性 —— 已改对

作者把正文第 5 条与 B7 都改为「epoch 级完成边」，并写入了「逐命令归因只能用 `claimed.turn` + `turn/end`」，不是只放附录：

- 正文第 5 条（md:29）：显式 `dispose()`（`lib/index.js:1704`）与自然结算 `watchLocalSettlement`（`:1920-1976`，`:1943` `close`）都会走 `finishDisposal` → `:2042 settle`，随后 `:2034 resident.delete`；continuable 子级「回合结束 + inbox 无待处理 + 无自有后代」会被结算；逐命令归因必须用 `claimed.turn` + `turn/end`；`notifySettlement`（`:2047-2062`）同源。
- B7（md:69）：同一表述，标题改为「用 subagent/end **逐条归因到具体命令**」；结论「无法逐条区分，逐命令归因只能用 `claimed.turn` + `turn/end`」。
- §5（md:104/107/108）：`turn` 唯一可靠来源 = `claimed.turn`；`outcome` 用 `turn/end.reason.kind`；新增 `epochOutcome` = `subagent/end.stopReason`（epoch 级、不可逐条归因）。

独立复核行号与语义（[5][6]）：`:1704` 确为 `dispose → finishDisposal(true)`；`:1943` 确为自然结算 `close(…finishDisposal(false))`；`:2034` `resident.delete`；`:2042` `observer.settle`；`README.zh.md:117-121` 与 `:209` 确为「活动/待处理/后代结束后关闭准入」「只有空闲停放 inbox 保留驻留」。**判定：阻断 A 已落实，行号无偏移，语义与我 rev.1 的更正一致。**

## 2. 阻断 B：`turnId` 范围与 C8 —— 已改对，且停在 unknown

- B4（md:66）已收窄为「**抽取的 144 个宿主 `.js`** 中 `turnId|TurnId|executionId|ExecutionId` 零命中」，并补充「全归档另命中 2 个文件：DevTools 无关字段 + `dsh-tool-cordis` 声明（C8）」；表 B 范围说明（md:73）再次点明「B4 的零命中只覆盖抽取的 144 个 .js」。
- C8（md:90）状态 **unknown / 需宿主确认**，明确「无法确认它对应哪个宿主服务、是否对 `dsh-agent-team` 这类 Cordis 插件开放」「不能据此说宿主已有可用 turnId，也不能再写全仓无 turnId」。
- 独立全归档扫描（[4]）：`ModRegister`、`ModsApi`、`prompt.submit`、`ModEvents`、`TurnStartInput`、`TurnStartResult`、`TurnCompleteInput`、`PromptSubmitInput` **均只命中** `dsh-tool-cordis/lib/types/api-catalog.js`；`turn.complete` 另命中 4 个 OpenAI SDK 文件（`agent.session.turn.completed`，无关）。作者 [9.3] 原始输出同样为 5 文件/12 行，且已注明 4 个 OpenAI 命中。
- 「全包无实现文件」成立：额外补扫作者跳过的 2 个 >8MiB 文件（`lighthouse_worker.js`、`typescript.js`），8 个 token 全部 0 命中（[10]）。catalog 的 `ModEvents` 声明确含 `session.start/session.end/prompt.submit/turn.start/turn.complete/tool.call/command.run/ui.render` 八键（[5]），C8 对“mod 触发器目录”的描述准确。
- **判定：阻断 B 已落实；C8 停在 unknown，没有把未知写成已知。**

## 3. 四项非阻断 —— 均已落实

| 项 | 结果 | 证据 |
|---|---|---|
| A4 seq5 是客户端消息、spawn 无 rpcId | 已改 | md:44 明确「运行样本父会话 seq 5 是**客户端** user 消息（`clientTimeZone=Asia/Shanghai`），不是 subagent 投递」；`source.rpcId=requestId` 标为 follow-up 静态代码路径（`types/index.js:310-315` + `lib/index.js:1561-1566,2218-2233`）；spawn 初始 prompt 无 rpcId 指向 `lib/index.js:1460`。evidence.json A4 同步重标 |
| A3 行号 | 已改 | md:43 = `plugin/dsh-agent-team/src/index.js:93-99`，注明 `ctx.subagents.prompt` 在 **:94**（独立读源码确认 :94 是 `ctx.subagents.prompt(...)`） |
| §5 删掉 rpcId 匹配 | 已改 | md:104 改为「以 `claimed.turn` 为准；无 claimed 只能做时序启发式，不能声称按 rpcId 匹配（`turn/start` 只有 `{turn}`）」，全文无残留错误括注 |
| C9 accepted-but-unclaimed | 已加 | md:91 状态 **unknown（必须停 unknown）**；正文第 3 条异常边界（md:27）与 §5 outcome（md:107）均引用；证据 `agent-loop/lib/index.js:197-207` 的 `agent/inbox/discarded` 成立（`:205`） |

## 4. rev.2 新增证据与 hash

| 项 | 独立结果 |
|---|---|
| md 30d9c09f… / 28,949 B | **一致**：实算 `30d9c09fe229bf9023e3a9d2c163d942223d05f1af4bb680fbae9c6097c48b2a`，28,949 B（[1]） |
| json 64149226… / 37,325 B | **一致**：实算 `641492267670e3483a44f5f6bdee93833c6ffe4204b7975d588ac16bb849e986`，37,325 B（[1]） |
| rev2 目录与主 manifest 分离 | 成立：rev2 独立目录 15 文件、独立 manifest（`count=15`，全部 `dsh-tool-cordis`，`readAt=18:41:27`）；主 manifest 仍 `count=241`、mtime `18:24:36`、不含 `dsh-tool-cordis`（[2]） |
| rev2 15 文件可信 | 15/15 与 app.asar 字节 + sha256 一致，15/15 与磁盘副本一致，problems=0（[3]） |
| 主 241 manifest 未动 | 抽查 5 条（lifecycle.js、manager.js、agent-loop、dsh-session、dsh-scope）archive=disk=manifest 全等；`manager.js=3f7dd419…` 未变（[2]） |
| `verify_evidence.py` | 复跑 exit 0：`# citations=38 (base=35 rev2=3) failures=0`；`manifest cross-check: every base citation file is present in manifest = True`（18:47） |
| app.asar | 369,424,689 B，mtime 仍 `2026-10-20 19:15:50`（[9]） |

## 5. 无回退抽查（3 条 rev.1 已通过结论）

1. **runId 易失**：`lifecycle.js:48` 仍为 `runId: SubagentRunId(randomUUID())`；`:1834/:1865/:3307-3308` 的 per-materialize observer 未变；`descriptor.js` 仍无 runId（[7]）。
2. **七类 reason**：`TurnEndReasonMap` 七键（completed/aborted/blocked/error/max-tokens/interrupted/forked）仍在（[7]）。
3. **claimed live-only**：当前 62 会话、43,776 条持久事件中 `claimedEvents=0`、`eventsWithRunId=0`；`commandEvents=2`（仍只有 a69e4ca1 一对）（[7]）。rev.1 的 41,054 是 18:38 采样值，rev.2 增长后仍为 0，结论未变。

## 6. 只读边界

- 作者会话 `b3d5bd32` 全部 59 次 `write/edit` 均落在 `projects/workbench-v06/artifacts/V06-RUN-001-*`；**0 次**落在 `plugin/`、`workbench-live-readonly`、宿主配置或账本（[8]）。
- 100 次 shell 中 14 次含写动词，目标均为 `V06-RUN-001-*`（`$out` 变量）；唯一 git 命令是 `git status --porcelain`（只读），无 add/commit/clean/checkout（[9][11]）。
- 期间 `plugin/dsh-agent-team/src/management.js`（18:45:46）、`overview.js`（18:43:31）、`test/health-evidence.test.js`（18:45:53）确有变更，但全量会话扫描显示写入者是另一会话 `895440f1`（health-evidence 车道），**不是** RUN-001 作者 `b3d5bd32`（[12]）；`evidence-index.js/index.js` 仍是 EVID-001 的 18:19 变更。
- `workbench-live-readonly` 最新文件为 LIVE-003 的 18:48–18:49 产物，由 37f37dba/594369d5 等其它车道写入；RUN-001 作者无任何写入（[11][12]）。
- app.asar mtime 未变 → 未写宿主。

## 7. 非阻断建议（不影响通过）

1. **C8 的扫描句自相矛盾**：md:90「全归档同 token 扫描 `ModRegister|ModsApi|prompt.submit|turn.complete` **仅命中该 catalog**（其余 4 文件为 OpenAI SDK 无关命中）」——前半句与括号冲突。建议改为「宿主包中仅该 catalog；另有 4 个 OpenAI SDK 文件命中 `agent.session.turn.completed`，与宿主无关」。
2. **§5 结论把 unknown 写成“不可用”**：md:112「`turnId` 的宿主声明存在但不可用（C8）」；C8 本身是 unknown/可用性未确认。建议改为「存在但可用性未确认（C8）」，与表 C 保持一致。
3. **`outcome` 七类缺 `forked`**：md:107 只列 completed/aborted/blocked/error/max-tokens/interrupted；建议补 `forked`（或「其余/未知 → unknown」），避免实现时把 `forked` 漏判。另 C9 的证据引 `README.zh.md:121` 只说明失败/未认领不驻留，主证据宜用 `agent-loop:197-207` 的 `discarded`，可加注。
4. （可选）A8 在 md 表内的“证实方式”仍是「静态代码路径（未点火）」，epoch 语义只在 evidence.json 的 `note` 里；不影响结论，若追求表格自洽可把 note 同步到 md。

## 8. 未核实项（保持不变）

- 插件进程内实际收到 `session/event`/`agent/status`/`subagent/end`/`agent/inbox/claimed`：仍未点火（与 C1 同边界）。
- `agent/inbox/claimed` 对根级无 tag 插件的运行时投递。
- `dsh-tool-cordis` 的 `ModEvents/TurnStartInput/TurnCompleteInput` 对应哪个宿主服务、是否对 agent-team 插件开放：仍 unknown（C8 已如实保留）。
- HMR/重载丢失窗口。
