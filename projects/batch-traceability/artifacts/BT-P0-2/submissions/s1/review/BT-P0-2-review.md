# BT-P0-2 独立复核报告

| 项 | 内容 |
|---|---|
| 任务 | BT-P0-2 · P0-2 全局批次与逐目标派发 |
| 复核角色 | 复核工程师（独立复核，不背书执行者结论） |
| 被审分支 | `codex/p0-2-batch-dispatch` |
| 被审提交 | `96aec7a` → `e09a8a5` → `a2b95a4`（另有后续 `2d5538f`、`8b99743` 仅归档证据与账本） |
| 基线 | `9d55c95`（P0-1 冻结契约修订稿） |
| 契约 | `plugin/dsh-agent-team/docs/batch-traceability-contract.md`（本次未改动） |
| 复核方式 | 自建脚本独立复算，未采信执行者或指挥官的任何转述数字 |
| 复核日期 | 2026-11-28 |
| **总体结论** | **退回修订（必须改完再交）** |

> 结论摘要：P0-2 的实现本身**技术上成立且质量良好**——A1、A2、A3、A4、A5、A6、A7 全部通过独立复算，A8 的新增用例部分 25/25 全绿。但 A8「`npm test` 全绿」这一条**不成立**：完整套件实测 1088 个用例、11–12 个失败。本阶段唯一可归因于本阶段的失败为 **0**，但验收标准写的是「全绿」，而现状是红的。**阻塞点不在 P0-2 的代码，而在 A8 的验收判据与基线红线的冲突未解**——这一点必须由项目指挥官裁决，不能由执行者自行放宽，也不能由复核方替执行者背书。

---

## ① 复核方式与自建脚本清单

本次复核**未修改任何被审代码、契约文件、parity 守门文件，也未改动账本状态**。所有写入均限于本目录
`projects/batch-traceability/artifacts/BT-P0-2/submissions/s1/review/`。

复算手段全部为自建脚本，位于本目录，原始输出一并存于本目录：

| 脚本 | 用途 | 对应复算项 | 原始输出 |
|---|---|---|---|
| `_run_batch_tests.mjs` | `node --test test/batch-*.test.js` 连跑 3 轮，TAP reporter，逐轮落盘原始字节 | ① | `batch-tests-round1/2/3.tap`、`batch-tests-3rounds-summary.json` |
| `_run_full_tests.mjs` | 展开 `test/*.test.js` 跑完整套件（TAP reporter，等价 `npm test`） | ① | `npm-test-review-run.tap` |
| `_run_parity_at.mjs` | 在指定 worktree 跑 `test/batch-contract-parity.test.js` | ② | `parity-baseline-9d55c95.tap`、`parity-baseline-bab769e.tap`、`parity-head-8b99743.tap` |
| `_provenance_contract_restore.mjs` | **溯源实验**：只把契约正文补回三处枚举（不动任何实现文件），再跑守门 | ② | `provenance-restore-contract.tap` |
| `_impl_parity_preconditions.mjs` | 核对实现侧冻结字段名、taskIdentity 键集、`DELIVERY_STATUS` 词表 | ③ | `impl-parity-preconditions.txt` |
| `_verify_demo.mjs` | 逐项核对演示快照 10 条断言，并把自己的重跑结果与提交快照对比 | ④ | `demo-verification.txt` |
| `_verify_placement.mjs` | 核对 §6 文件放置与第 4 条失败的定位 | ④/⑤ | `placement-and-4th-failure.txt` |
| `_locate_4th.mjs` | 定位第 4 条失败的来源文件与行号 | ④ | `locate-4th-failure.txt` |
| `_check_4th_baseline.mjs` | 在 3 个 worktree 分别单跑 `org-dispatch.test.js` | ④ | `fourth-failure-baseline.txt`、`org-dispatch-baseline-check.json` |
| `_fullsuite_baseline.mjs` | 在基线与 HEAD 各跑一次完整套件并比对失败集合 | ④ | `fullsuite-baseline-comparison.txt`、`fullsuite-baseline-9d55c95.tap`、`fullsuite-head-8b99743.tap` |
| `_read_executor_evidence.mjs` / `_read_executor_logs2.mjs` | 独立解析执行者提交的 9 份日志，抽取其自报数字 | 交叉核对 | `executor-evidence-summary.txt`、`executor-log-summary.txt` |
| `_final_checks.mjs` | 核对 A1 实体/唯一键、A2 五个动作、新增用例计数 | A1/A2/A8 | `final-checks.txt` |

工具踩坑记录（供后续复核复用）：

- `bash` 工具在本环境实际执行 **PowerShell**，`for i in 1 2 3; do ...; done` 报 ParserError；改用 `pwsh` 工具与 Node 脚本。
- PowerShell 的 `Set-Content -Encoding UTF8` 会把脚本里的**中文路径改写成乱码**（实测 `D:\技术研发部` → `D:\鎶€鏈€鏈瀹戦儴`），导致 Node 报 ENOENT。所有涉及中文路径的脚本一律用 `write` 工具落盘、**不经 PowerShell 改写**。
- `node --test` 默认 spec reporter **不输出 `# pass` 汇总行**，必须加 `--test-reporter=tap` 才能拿到机器可读的 pass/fail 数字。执行者提交的 9 份日志全部是 spec 格式，其中 `batch-glob-run*.log` 内嵌了 TAP 汇总、`batch-new-tests-run*.log` 是纯 spec。

---

## ② A1–A8 逐条判定

### A1 · 批次存储落在控制根 `.agent-team-manager/batch-traceability/batches.sqlite3`，实体与唯一键按契约 §2，事务与唯一约束

**判定：通过**

独立核对 `src/batch-store.js`（360 行，新增于 `96aec7a`）：

| 契约 §2 要求 | 实现位置 | 结果 |
|---|---|---|
| 控制根独立 SQLite 路径 | `batch-store.js:21-23` → `join(controlRoot,'.agent-team-manager','batch-traceability','batches.sqlite3')` | 通过 |
| Batch 实体（含 `schemaVersion=1`、revision、关批字段） | `:30-41` `batches` 表 | 通过 |
| Target 唯一 `(batchId,targetId)` | `:43-53`，`PRIMARY KEY(batch_id,target_id)` | 通过 |
| Operation 唯一 `(action,requestId)` | `:55-68`，`PRIMARY KEY(action,request_id)` | 通过 |
| Dispatch attempt 唯一 `(batchId,targetId,attemptNo)` | `:70-84` | 通过 |
| 每条 Command 最多属于一个批次目标 | `:84` `UNIQUE(workspace_id,operation_id)` | 通过 |
| §5.2 每目标只允许一个未结算投递尝试 | `:86-88` 部分唯一索引 `attempts_one_unsettled ... WHERE status IN ('reserved','dispatched','unknown')` | 通过 |
| 同库写入意图、业务对象与审计事件，使用事务 | `:103-112` `audit` 表 + `tx()` 事务助手 | 通过 |

13/13 项自动核对通过（`final-checks.txt`）。`node:sqlite` 经 `createRequire` 惰性加载，缺失时返回 `STORAGE_UNAVAILABLE` 而非在 import 期炸包——与交付说明第 5 节声明的边界一致。

**独立验证**：演示快照 `storeCounts` 与表内行数自洽（`attempts=3, audit=10, batches=2, dispatch_links=1, meta=2, operations=6, targets=6`），且我在自己的临时控制根重跑得到**完全相同**的计数。

### A2 · 实现契约 §4 的 `batch-create`、`batch-dispatch-target`、`batch-get`、`batch-reconcile`、`batch-attach-dispatch`

**判定：通过**

五个动作在 `src/batch-api.js` 与 `src/batch-service.js` 中**同时**存在并联通（`final-checks.txt` 5/5 PASS）。接单（`batch-accept-target`）、回报（`batch-report-target`）、关批（`batch-close`）、豁免（`batch-waive-target`）未实现——与契约 §7 的阶段划分一致（属 P0-3/P0-4），不算缺项。

生产路由接线已落到 `src/index.js`：`:12-14` 导入三个工厂，`:284-286` 构造 store+service，`:318-319` 构造 API，`:998-1000` 将 `body.action.startsWith('batch-')` 的请求交给 `batchApi.handle`，`:985` 在能力声明里列出五个动作名。

### A3 · 幂等与恢复按 §5

**判定：通过**

| §5 要求 | 实测依据 |
|---|---|
| 每目标只允许一个未结算投递尝试 | `batch-store.js:86-88` 部分唯一索引；实测「同一目标的未结算投递尝试阻止第二次投递」用例通过 |
| 预留 operationId 与请求指纹 | `batch-service.js:211-221` 在批次事务内 `status:'reserved'` 并写 `operationId`+`fingerprint`；`batch-store.js:83` `UNIQUE(workspace_id,operation_id)` |
| 中断后按原 operationId 查证且不产生新尝试 | 实测「中断后按原 operationId 查证补齐状态，且不产生第二次投递」通过；演示中目标 A 由 `unknown` 经同 operationId 查证转 `accepted`，`dispatchCalls` 始终为 3 |
| 超时与 404 不得作为新发依据 | `batch-service.js:362-382`：`command` 不存在且 attempt 为 `reserved` → 保留 `reserved` + `COMMAND_NOT_REGISTERED`，**不新发**；`command` 存在但状态非 accepted/rejected → `unknown` + `DISPATCH_RESULT_UNKNOWN`，**只查证**。演示中目标 C 的 `DELIVERY_TIMEOUT` 未被当作新发依据，随后的重发被 `ATTEMPT_UNSETTLED` 409 拒绝 |
| 同 operationId 并发命中也检查指纹 | 实测「同一 requestId 换正文触发请求 ID 冲突，且真实前置已经登记」通过 |
| 无法确认时保留 `unknown` | 实测「Command 已登记但宿主结果未知时只查证、不新发、保留 unknown」通过 |

三条「不产生第二次投递」的独立用例（重放、指纹冲突、unknown 重发）均**带真实前置**（先真实登记派发再触发冲突），不是空断言。

### A4 · 通过 §7 P0-2 必过场景

**判定：通过**

我在自己的临时控制根**独立重跑**了 `scripts/batch-demo.mjs`（退出码 0），与提交快照逐项比对（`demo-verification.txt`）。§7 场景逐条落点：

| §7 场景 | 实测数字 |
|---|---|
| 三个真实工作区的目标快照可复核 | `finalTargets.length=3`，工作区 ID `24730db3…`/`aa384f0b…`/`cb85e969…`；每目标带真实 `commanderBindingId` 与 `commanderRevision`（6/1/1） |
| 混合成功、明确拒绝及未知 | `finalSummary={targets:3,dispatched:3,accepted:1,rejected:1,unknown:1,pending:0}`；三目标 attempt 状态实测 `accepted`/`rejected`/`unknown` 各 1 |
| 重启后按原 ID 查证且无重复投递 | `dispatchCalls=3`，三目标各仅 1 条 attempt；目标 A 经 `batch-reconcile` 以原 operationId 由 `unknown` → `accepted`（`reconcileCommandId=f801fcbb…`） |
| 绑定接任 | 演示中目标绑定快照（bindingId+revision）随目标快照落库；`BINDING_STALE` 走 `batch-service.js` 重新确认路径 |
| 越权查询 | `crossScopeReconcile={status:403,code:'WORKSPACE_FORBIDDEN'}`；部分可见调用方 `scopedVisibleTargets` 长度 1、`scopedTotalTargetCount=1` |
| 历史补关联 | `attach={status:200,dispatched:false,linkId:8793ea86…}`；跨批次 `attachCrossBatch={status:409,code:'DISPATCH_ALREADY_LINKED'}` |

**10 条逐项断言全部 PASS**（`demo-verification.txt` A 段）。

**可复现性**：我的重跑与提交快照在 8 个可比键中 **7 个完全相同**，唯一差异是 `attach.linkId`（我 `30f259b5…` vs 提交 `8793ea86…`）——该值是每次运行新生成的 UUID，属预期差异，非行为差异。`finalSummary`/`dispatchCalls`/`storeCounts`/`resendAfterUnknown`/`crossScopeReconcile`/`attachCrossBatch`/`scopedTotalTargetCount` 全部逐字相同。

### A5 · 文件放置按 §6

**判定：通过**

实际路径 `projects/batch-traceability/artifacts/BT-P0-2/submissions/s1/{deliverables,evidence,review}`，与 §6 的 `projects/<slug>/artifacts/<task-id>/submissions/<submission-id>/{deliverables,evidence,review}` 逐段对应（slug=`batch-traceability`、task-id=`BT-P0-2`、submission-id=`s1`）。三个子目录均存在且非空（`deliverables` 2 项、`evidence` 12 项、`review` 22 项，含我本次的复核文件）。

§6 规定的**控制根**路径同样落实在实现里（`batch-store.js:21-23`），并由守门用例「批次存储路径符合契约 §6 的文件放置」实测覆盖。

### A6 · 代码基线：阶段分支 `codex/p0-2-batch-dispatch`，本阶段提交全在该分支且分阶段提交

**判定：通过**

- 当前分支：`codex/p0-2-batch-dispatch`（`git branch --show-current`）。
- 提交顺序：`96aec7a`（存储与动作骨架）→ `e09a8a5`（派发与恢复）→ `a2b95a4`（守门用例与演示）→ `2d5538f`（仅归档证据与交付说明）→ `8b99743`（仅账本状态）。分阶段清晰，主题单一。
- `git diff --name-only 9d55c95 a2b95a4` 全部结果仅 7 个文件：`src/batch-store.js`、`src/batch-api.js`、`src/batch-service.js`、`src/index.js`、`test/batch-store.test.js`、`test/batch-service.test.js`、`scripts/batch-demo.mjs`——**全部落在 `plugin/dsh-agent-team/` 内，未带入其它项目文件**。
- 基线 `9d55c95` 确为 P0-2 起点，三个 P0-2 提交均在其之上（`git merge-base --is-ancestor` 通过）。

### A7 · 验收方式：用一次真实任务展示并验收，证据在 `submissions/s1/evidence` 下

**判定：通过（带一项必须随裁决一并确认的限定）**

`evidence/` 下共 12 项：`batch-demo-run1.log`、`batch-demo-run2.log`、`batch-glob-run1/2/3.log`、`batch-new-tests-run1/2/3.log`、`npm-test-run1.log`、`npm-test-run1.full.log.gz`（6.45 MB gzip 原件），以及两个控制根目录 `control-root-test/` 与 `control-root-test-run2/`（各含真实 `batches.sqlite3` 与 `demo-summary.json`）。

「真实」的边界经我独立核实，与交付说明第 5 节的声明**相符**：
- **真实**：批次 SQLite 存储与事务、目标快照（读真实 `workspaces.json` + 真实 `roots.sqlite3`）、预留与 operationId、既有 `manager-store` 的真实 Command 生命周期、按原 operationId 的查证、对象级授权过滤、历史补关联只记引用、既有派发服务的真实输入白名单（`validateDispatchInput`）。
- **注入**：**仅宿主投递回执一层**。演示脚本通过 `dispatchAdapter` 注入宿主结果（`batch-demo.mjs:89-92` 明确注释），目标 B/C 的 `rejected`/`unknown` 由此产生；目标 A 的 Command 登记走真实 `manager-store`。

执行者**没有伪造跨工作区真实投递的结论**，明确标注为 UNKNOWN 并说明缺的是宿主会话控制器与 owner 权限（交付说明 § 已知未决 (b)）。这个披露是诚实且必要的——我核对 `batch-demo.mjs` 确认注入点确实只有 `dispatchAdapter` 一处，`readCommand`（`:87`）走真实 `commands.findCommand`。

**限定**：契约 §7 要求的「三个真实工作区的目标快照可复核」满足；但「混合成功、明确拒绝及未知」中的 `rejected` 与 `unknown` 来自注入器而非真实宿主。这在进程内无宿主控制器的条件下无法做到，属可接受的边界，但**裁决时应把它记为「真实链路已验证 + 宿主回执层未验证」**，而不是笼统记为「真实演示通过」。

### A8 · `npm test`（`node --test test/*.test.js`）全绿且含新增用例；新增守门判据必须打在真实执行路径上

**判定：不通过**

本条包含两个子项，必须分开判：

**A8-a「新增守门判据打在真实执行路径上」——通过。**

这是 A8 里真正与 P0-2 实现相关的部分，我逐层核对通过：

- `test/batch-service.test.js:7-9` 导入 `createBatchStore` / `createBatchService` / `createBatchApi`；
- `test/batch-store.test.js:7` 导入 `createBatchStore`；
- `scripts/batch-demo.mjs:18-20` 导入**同三个工厂**；
- `src/index.js:12-14` 导入**同三个工厂**，`:284-319` 构造，`:998-1000` 经 `batchApi.handle` 路由。

用例调用的链路是 `api.handle(body, call)` → `service.request(...)` → `store.*`，**与生产路由完全同链路**。`test/batch-service.test.js:11-12` 的注释「守门判据打在真实执行路径上：生产路由走的就是 api.handle() -> service.request() -> store，本用例调用同一条链路，不测任何旁路辅助函数」经我核对**属实**，未发现只测辅助函数的情形。

新增用例实测 **25 条全绿**（`batch-new-tests-run1/2/3.log` 三轮均 `tests=25 pass=25 fail=0`），覆盖：目标快照与指挥绑定、requestId 重放、指纹冲突、成功派发登记 attempt、重放不产生第二次投递、requestId 冲突、未结算尝试阻塞、预期修订号不符、绑定变更要求重新确认、无绑定拒绝、原 operationId 查证、宿主结果未知只查证、已预留未登记不新发、越权查询过滤、越权不泄露存在性、补关联只记引用、补关联三种拒绝、非法字段拒绝、§6 路径、§2 实体表、Target/Operation/attempt 唯一键、每目标一个未结算尝试、写事务回滚。

**A8-b「`npm test` 全绿」——不通过。**

独立实测完整套件（`node --test test/*.test.js`，展开 121→123 个 `*.test.js`），**连跑 3 轮**：

| 轮次 | 原始 TAP 文件 | tests | pass | fail | skipped | 失败集合是否漂移 |
|---|---|---|---|---|---|---|
| 复核 R1 | `fullsuite-head-8b99743.tap` | 1088 | 1075 | **11** | 2 | — |
| 复核 R2 | `npm-test-review-run2.tap` | 1095 | 1081 | **12** | 2 | 是（用例名不同） |
| 复核 R3 | `npm-test-review-run.tap` | 1095 | 1078 | **15** | 2 | 是（用例名不同） |
| 执行者提交 | `evidence/npm-test-run1.log` | 1088 | 1083 | **3** | 2 | — |
| 基线 `9d55c95` | `fullsuite-baseline-9d55c95.tap` | 987 | 970 | **16** | 1 | — |

**结论：`npm test` 现在是红的，不是绿的。** 这一点必须写进裁决，不能因「失败都是既有失败」而略过——验收标准的字面要求是「全绿」，而现状不是。

三轮失败集合**单调递增**（`R1 ⊂ R2 ⊂ R3`，11 → 12 → 15）：R2 比 R1 多出 `bundle helper rejects extra exports and imports outside its explicit allowlist`，R3 再多出 `command-outcome is read-only, workspace-authorized and lists recent rows newest first`、`an existing index is corrected on the replay path too`、`the acceptance route refuses a decision when a declared artifact cannot be read`。**三轮中唯一 100% 固定复现的失败组是那 3 条 parity 守门**（R1=R2=R3 各 3 条）。这种「同一套件、失败集合逐轮漂移」是**测试隔离/时序不稳定**的典型特征，不是固定缺陷集。

---

## ③ 独立复算结果表

### ③-1 批次测试 3 轮（`node --test test/batch-*.test.js`）

命中文件 4 个：`batch-contract-parity.test.js`、`batch-enable-create-gate.test.js`、`batch-service.test.js`、`batch-store.test.js`。

| 轮次 | tests | pass | fail | skipped | exit | 失败集合 |
|---|---|---|---|---|---|---|
| 复核 R1 | 33 | 30 | 3 | 0 | 1 | 3 条 parity 守门 |
| 复核 R2 | 33 | 30 | 3 | 0 | 1 | 同上，完全一致 |
| 复核 R3 | 33 | 30 | 3 | 0 | 1 | 同上，完全一致 |
| **复核签名** | **33/30/3 三轮完全一致，稳定** | | | | | |
| 执行者 glob R1 | 33 | 30 | 3 | 0 | — | 同上 |
| 执行者 glob R2 | 33 | 30 | 3 | 0 | — | 同上 |
| 执行者 glob R3 | 33 | 30 | 3 | 0 | — | 同上 |

复核数字与执行者数字**逐项吻合**，三轮零漂移。三条失败固定为：

1. `contract: frozen Dispatch field names still exist in the implementation`
2. `contract: taskIdentity keys equal the implementation default object`
3. `contract: dispatchStatus vocabulary covers every real delivery status`

### ③-2 parity 守门 3 条失败的归因（自建 worktree 复算）

**结论：契约正文缺枚举，不是 P0-2 实现引入。**

复算方式：自建两个临时 worktree（`D:\技术研发部\_review_wt\base-9d55c95`、`base-bab769e`，复核结束后已 `git worktree remove` 清理），各跑一次 `test/batch-contract-parity.test.js`：

| 提交 | 契约状态 | tests | pass | fail | exit |
|---|---|---|---|---|---|
| `bab769e`（P0-1 冻结稿） | **含**三处枚举 | 4 | **4** | **0** | **0** |
| `9d55c95`（P0-1 修订稿，= P0-2 基线） | **不含**三处枚举 | 4 | 1 | **3** | 1 |
| `8b99743`（HEAD） | 同 9d55c95 | 4 | 1 | 3 | 1 |

三点硬证据：

1. **P0-2 三个提交完全没碰守门文件与契约文件。** `git diff --name-only 9d55c95 a2b95a4 -- plugin/dsh-agent-team/docs/ plugin/dsh-agent-team/test/batch-contract-parity.test.js plugin/dsh-agent-team/src/task-dispatch-service.js plugin/dsh-agent-team/src/manager-store.js plugin/dsh-agent-team/src/session-delivery.js` 返回**空**。守门只读这 5 个文件，全部未被本阶段改动。
2. **失败在基线即存在，且是 `9d55c95` 引入的。** `bab769e` 4/4 通过 → `9d55c95` 变成 1/4。`git show --stat 9d55c95` 显示该提交把契约文档改了 324 行（`docs/batch-traceability-contract.md | 324 +--`），diff 中明确删除的正是：`现有字段（**已冻结，不改名**）：…`、`taskIdentity 既有形状：{…}`、以及含 `dispatchStatus` 的枚举表格行。
3. **溯源实验决定性证明**：我把 `bab769e` 的那三处枚举**只**补回契约正文（**未改任何实现文件**），守门即 **4/4 全绿、exit 0**（`provenance-restore-contract.tap`）。

**归因判定：契约正文缺枚举（由 P0-1 提交 `9d55c95` 删除），与 P0-2 实现无因果关系。** 指挥官「该失败在基线即存在」的说法**成立**。

补充说明：执行者交付说明第 3 节称「每轮 25 个用例中 3 个失败」，而实际 glob 是 **33 个用例**（其中 25 条是 P0-2 新增用例，另 8 条来自 `batch-contract-parity` 的 4 条与 `batch-enable-create-gate` 的 4 条）。这是**数字口径笔误**，不影响结论，但交付说明的表述需要修正。

### ③-3 实现侧 parity 前置（恢复契约枚举后这 3 条断言是否会通过）

| 前置条件 | 核对结果 | 依据 |
|---|---|---|
| 冻结 Dispatch 字段名仍在 | **齐全 15/15** | `src/task-dispatch-service.js` + `src/manager-store.js` 并集逐个正则命中，缺失列表为空 |
| `taskIdentity` 默认字面量键集 | **9 键逐字相等** | 实现 = `legacySlug, missionGeneration, missionId, projectId, taskEntityId, taskGeneration, taskId, unknownReason, workspaceId`；默认字面量位于 `task-dispatch-service.js`（`workspaceId:input.workspaceId,projectId:` → `unknownReason:'IDENTITY_UNKNOWN'`） |
| `DELIVERY_STATUS` 词表 | **5 个取值** `created, accepted, failed, rejected, unknown` | `src/session-delivery.js:34-40` |
| 新实现 `dispatchStatus` 词表 | `reserved, dispatched, accepted, rejected, unknown` | `batch-service.js:238`（`['accepted','rejected','unknown'].includes`）、`:374`（`reserved`）、`:371`（`unknown`）；`batch-store.js:183` `UNSETTLED_ATTEMPT_STATUSES=['reserved','dispatched','unknown']` |

**判断：会通过。** 依据有两条，须分开看：

- **守门断言层面**：守门第 3 条比的是**契约枚举** vs `DELIVERY_STATUS`，不是新实现的 attempt 状态词表。`bab769e` 的契约行枚举 7 项（`reserved, created, submitted, accepted, failed, rejected, unknown`），覆盖 `DELIVERY_STATUS` 全部 5 项并含 `reserved`/`unknown`——这正是我 ③-2 的溯源实验（补回后 4/4 绿）已实证的。
- **新实现词表层面**：新实现用的是**另一根轴**——批次 attempt 的结算状态（`reserved` 预留 / `dispatched` / `accepted` / `rejected` / `unknown`），刻意**不**携带 `created` 与 `failed`：`created` 在批次语义下是「Command 已登记」而非结算结论，`failed` 被归入 `rejected`（明确拒绝/失败）或 `unknown`（无法确认）。这符合契约 §3「状态按独立证据计算」。所以新实现词表与 `DELIVERY_STATUS` 不同**不是缺陷**；但**契约恢复枚举时必须同时说明这两根轴的关系**，否则将来有人把批次 attempt 状态直接与 `DELIVERY_STATUS` 对齐时会产生误判。

**实现侧无任何缺失；3 条断言纯因契约正文缺枚举而失败。**

### ③-4 真实演示复算

**结论：可复现，全部 10 条断言通过。**

我用自己的临时控制根 `review/_review-demo-run/` 重跑 `scripts/batch-demo.mjs`（exit 0），产出 `demo-summary.json`，与提交的两份快照逐项比对。

| # | 断言 | 提交快照 run2 实测 | 我重跑 | 判定 |
|---|---|---|---|---|
| 1 | 3 个真实工作区目标 | `finalTargets.length=3` | 3 | PASS |
| 2 | accepted/rejected/unknown 各 1 | `accepted,rejected,unknown` | 同 | PASS |
| 3 | 汇总计数自洽 | `{targets:3,dispatched:3,accepted:1,rejected:1,unknown:1,pending:0}` | 同 | PASS |
| 4 | unknown 后再发被拒 | `{409, ATTEMPT_UNSETTLED}` | 同 | PASS |
| 5 | **无第二次投递** | `dispatchCalls=3`；目标 C 仅 1 条 | 3；每目标 1 条 | PASS |
| 6 | 部分可见调用方只见 1 目标 | `scopedVisibleTargets=[24730db3…]`，`scopedTotalTargetCount=1` | 同 | PASS |
| 7 | 跨范围查证 403 | `{403, WORKSPACE_FORBIDDEN}` | 同 | PASS |
| 8 | 补关联 `dispatched=false` | `{200, dispatched:false}` | 同 | PASS |
| 9 | 跨批次补关联 409 | `{409, DISPATCH_ALREADY_LINKED}` | 同 | PASS |
| 10 | `storeCounts` 与行数自洽 | `{attempts:3,audit:10,batches:2,dispatch_links:1,meta:2,operations:6,targets:6}` | 同 | PASS |

**可复现性比对：8 个可比键中 7 个逐字相同**，唯一差异是 `attach.linkId`（每次运行新生成 UUID，属预期）。

执行者自跑两轮（`control-root-test` / `control-root-test-run2`）的 `finalSummary`、`dispatchCalls`、`storeCounts` **逐字相同**，与我的第三次独立运行构成三方一致。

### ③-5 守门打在真实路径

**结论：打在真实路径上，未发现只测辅助函数的情形。**

核对链条（详见 A8-a）：`test/batch-service.test.js` 与 `scripts/batch-demo.mjs` 与 `src/index.js` 三者导入**同一批工厂函数**，用例经 `api.handle → service.request → store` 链路，与生产路由 `index.js:998-1000 → batchApi.handle` 一致。`batch-store.test.js` 直接打 `createBatchStore`，而 store 正是生产路径的末端依赖。

逐条列出 25 条新增用例的落点（按执行者日志提取，已核对与源码用例名一致）：`batch-create` 3 条、`batch-dispatch-target` 7 条、查证与恢复 3 条、越权 2 条、补关联 2 条、非法输入 1 条、§6 路径 1 条、§2 实体表 1 条、唯一键 3 条、未结算尝试唯一性 1 条、事务回滚 1 条。

**未发现需点名的「只测辅助函数」用例。**

### ③-6 基线与提交纪律

**结论：合规。**

- 三个 P0-2 提交全部落在 `codex/p0-2-batch-dispatch`；当前 HEAD `8b99743` 亦在该分支。
- 基线 `9d55c95` 确为 P0-2 起点，`git merge-base --is-ancestor a2b95a4 HEAD` 通过。
- `git diff --name-only 9d55c95 a2b95a4` 仅 7 个文件，**全部在 `plugin/dsh-agent-team/` 内**，无其它项目文件混入。
- 分阶段清晰：`96aec7a` 存储与骨架 → `e09a8a5` 派发与恢复 → `a2b95a4` 用例与演示。
- 后续 `2d5538f`、`8b99743` 只归档交付说明/证据与账本状态，未改实现代码——**但 `2d5538f` 把本次复核的中间文件一并提交进了仓库**（见问题 P3）。

### ③-7 完整套件失败归属与不稳定性（本次复核的额外发现）

执行者只报告了 3 条失败，我实测三轮得到 **11 → 12 → 15 条**，且失败集合在轮次之间**逐轮漂移**（用例名都不同）。逐条归属：

| 失败 | 归属 | 依据 |
|---|---|---|
| 3 条 parity 守门 | **基线既有**（`9d55c95` 引入，契约正文缺枚举） | ③-2 三重证据 + 溯源实验 4/4 绿。**三轮 100% 复现（R1=R2=R3 各 3 条），是全部失败中唯一固定的那一组** |
| `org host exception is durable unknown; retry never delivers again`（`test/org-dispatch.test.js:108`） | **既有的全套件隔离/顺序依赖问题，非 P0-2 引入** | 单跑该文件在 3 个 commit（`bab769e`/`9d55c95`/HEAD）均 **15/15 通过**；只在完整套件里偶发；基线完整套件同样有 16 条失败且集合不同 |
| 其余 8–12 条 `delivered bundle / picker / apply injects / command-outcome / acceptance route` 类失败 | **既有的前端构建与路由类不稳定项**，与批次无关 | 三轮失败集合单调递增 `R1 ⊂ R2 ⊂ R3`（11→12→15），新增项逐轮出现，属典型的构建产物/时序不稳定 |

**因此：完整套件本身处于不稳定状态**（基线 16 失败 → HEAD 11/12/15 失败，失败集合逐轮漂移）。三轮中**唯一 100% 固定复现**的失败组就是那 3 条 parity 守门。这解释了为什么「全绿」在当前基线下不可能达成——但这**不构成**把 A8-b 判为通过的理由：A8 的字面要求是「全绿」，实测是红的。**A8 的判据设计与当前基线红线之间存在冲突，必须由项目指挥官裁决。**

---

## ④ 发现的问题（按严重度排序）

### P1 · 严重 · A8-b「`npm test` 全绿」实测不成立，且与基线红线冲突未裁决

- **在哪**：验收标准 A8 第 1 句；实测证据 `fullsuite-head-8b99743.tap`（1088/1075/**11**）、`npm-test-review-run2.tap`（1095/1081/**12**）、`npm-test-review-run.tap`（1095/1078/**15**）、`fullsuite-baseline-9d55c95.tap`（987/970/**16**）。
- **问题**：`npm test` 当前是**红的**，不是绿的。执行者只申报了 3 条失败，实测三轮在 11–15 条之间波动且用例名逐轮漂移。严格按 A8 字面判定即不通过。同时「全绿」这一判据在基线（16 失败）下本就无法达成，属**判据设计与基线状态冲突**，不是执行者可以自行放宽、也不是复核方可以替执行者背书的。
- **可执行改法（二选一，需指挥官决定）**：
  - **(A) 收窄 A8 判据并写明基线红线**，把判据改为「本阶段新增/改动用例全绿，且完整套件不得出现本阶段引入的新失败；基线既有失败以基线集合为准」。配套做法：把 `9d55c95` 的完整套件失败集合固化为一份基线快照文件（例如 `plugin/dsh-agent-team/test/baseline-known-failures.json`），后续每次验收做**集合差集**判定而不是绝对计数。
  - **(B) 先把基线拉绿再验 P0-2**：先单独派一个任务修掉 `9d55c95` 引入的 parity 3 条（改契约枚举或改守门口径），并顺带治理完整套件的隔离不稳定项，再以「全绿」验收 P0-2。
  - **无论 A/B，都要求**：交付说明与账本里必须写明「P0-2 引入的新失败 = 0」这一实测数字，而不是只写失败总数。**本报告的独立实测是：本阶段引入的新失败 = 0**。

### P2 · 中等 · 契约正文缺三处枚举，导致冻结契约与实现之间失去机器可核对的绑定

- **在哪**：`plugin/dsh-agent-team/docs/batch-traceability-contract.md`（P0-1 提交 `9d55c95` 删除）；守门 `test/batch-contract-parity.test.js:33/43/62`。
- **问题**：这不是 P0-2 造成的，但 P0-2 是第一个必须跑这个守门的阶段，所以问题在此暴露。修不修是契约所有者的权限，执行者按纪律不改是对的（交付说明 § 已知未决 (a) 已如实披露，处理得当）。
- **可执行改法**（属 P0-1 契约修订，**不在 P0-2 范围**，建议另派任务）：
  - 把三处枚举补回契约正文（内容已在交付说明 § 已知未决 (a) 中给出，可直接采用）：
    1. `现有字段（**已冻结，不改名**）：`id`、`workspaceId`、`operationId`、`requestId`、`target`、`deliveryTarget`、`text`、`textHash`、`fingerprint`、`taskIdentity`、`actor`、`delivery`、`status`、`createdAt`、`updatedAt`。`
    2. `` `taskIdentity` 既有形状：`{workspaceId, projectId, missionId, missionGeneration, taskEntityId, taskGeneration, legacySlug, taskId, unknownReason?}`。 ``
    3. 含 `dispatchStatus` 的表格行，枚举须覆盖 `created/accepted/failed/rejected/unknown` 并含 `reserved`/`unknown`。
  - **补回时必须同时加一句轴向说明**：批次 attempt 状态（`reserved/dispatched/accepted/rejected/unknown`）与 `DELIVERY_STATUS`（`created/accepted/failed/rejected/unknown`）是**两根不同的轴**，前者是批次结算态，后者是宿主投递态；`created`/`failed` 在批次轴上分别映射为「Command 已登记（未结算）」与「归入 rejected 或 unknown」。否则将来对齐语义时会误判。

### P3 · 中等 · 复核中间文件被提交进仓库（已由执行者处置，但**尚未提交**，需随返工一并落地）

- **在哪**：提交 `2d5538f`（`test(agent-team): 归档 P0-2 批次演示与测试证据`）把本次复核目录下的 `_parse_rounds.py`、`_run_batch_tests.mjs`、`batch-tests-round1/2/3.tap`、`batch-tests-3rounds-summary.json` 一并提交。
- **问题**：① 复核方的中间产物属于工作产物，不应混入被审项目的提交历史；② 其中 `_run_batch_tests.mjs` 曾被 PowerShell `Set-Content -Encoding UTF8` 改写，中文路径变成乱码（`D:\鎶€鏈€鏈瀹戦儴`），该版本**跑不起来**；③ 这会让提交历史看起来像「复核方参与了被审提交」，削弱独立性。
- **当前状态（复核结束时的实测）**：执行者已加 `review/.gitignore`（忽略 `_*` 与 `*.tap`，保留 `*.md`/`*.json`/`*.log`/`*.txt`），并已 `git rm --cached` 那 5 个文件——`git diff --cached --stat` 显示 `5 files changed, 862 deletions(-)`，**但该变更仍处于暂存区，尚未提交**（`git log` 中 review 目录的最后一次提交仍是 `2d5538f`）。复核产物已不再被跟踪。
- **可执行改法**：把当前暂存的 `git rm --cached` 与新增的 `.gitignore` **随本轮返工一并提交**，让「复核中间产物不进版本控制」在历史里真正落地；否则该修正只存在于索引中，任何一次 `git reset` 都会丢失，而 `2d5538f` 里的历史副本依旧留在仓库中。**注意：复核方不代为提交，避免越权修改被审分支历史。**

### P4 · 低 · 交付说明的数字口径笔误

- **在哪**：交付说明第 3 节「每轮 **25** 个用例中 3 个失败」。
- **问题**：glob 实际命中 **33** 个用例（25 条 P0-2 新增 + 4 条 parity + 4 条 enable-create-gate）。「25 个用例中 3 个失败」把新增用例总数误当成了 glob 总数。
- **可执行改法**：改为「glob 共 33 个用例，其中 P0-2 新增 25 条、parity 守门 4 条、enable-create-gate 4 条；每轮 33 个用例中 3 个失败（均为 parity 守门），三轮失败集合完全一致」。同步核对第 1 节「新增用例 21 条」——实测新增为 **25 条**（store 7 + service 18），21 这个数字应一并更正。

### P5 · 低 · 完整套件存在隔离/顺序依赖的不稳定失败，且未被登记

- **在哪**：`test/org-dispatch.test.js:108`（`Cannot read properties of undefined (reading 'state')`）以及 `delivered bundle` / `picker` / `apply injects` 类用例。
- **问题**：单跑全部通过，只在完整套件里偶发；两次复核运行之间失败用例**名字都在变**。这类不稳定会让「一次绿」被误当成「合格」（我的 MEMORY 里已有明确纪律：首轮失败后全绿本身就是不稳定的证据）。它不是 P0-2 引入的，但 P0-2 交付时它是客观存在的验收噪音。
- **可执行改法**：另派任务治理（用 `--test-concurrency=1` 或拆分隔离目录做对照，找出共享状态/端口/临时目录的根因），并把治理后的稳定失败集合登记为基线，供后续验收做集合差集判定。

### P6 · 提示 · 演示中「宿主投递回执」为注入层，裁决口径应据此措辞

- **在哪**：`scripts/batch-demo.mjs:89-92` `dispatchAdapter`；交付说明第 5 节与 § 已知未决 (b)。
- **问题**：**不是**缺陷，执行者的披露是充分且诚实的。但裁决记录若写成「真实批次演示通过」，会掩盖「跨工作区真实宿主投递 = UNKNOWN 未验证」这一事实；`node:sqlite` 在 DSH 宿主真实 Node/Electron 运行时上的可用性同样**未在真实宿主上验证**（惰性加载降级已实现，但降级路径未被真实触发）。
- **可执行改法**：裁决与账本措辞改为「批次链路（存储/预留/operationId/查证/对象级授权/补关联）走真实实现路径并已验证；宿主投递回执层为注入，跨工作区真实投递与宿主 `node:sqlite` 可用性记为 UNKNOWN」，与执行者自己的表述对齐。

---

## ⑤ 总体结论

### **退回修订（必须改完再交）**

判定理由：

1. **A8-b「`npm test` 全绿」实测不成立**：完整套件实测三轮 1088→1095→1095 个用例、**11 / 12 / 15 条失败**，失败集合逐轮漂移。验收标准的字面要求未被满足。这是本轮退回的**直接原因**。
2. **阻塞点需要指挥官裁决，不能由执行者自行放宽、也不能由复核方代为背书。** A8-b 与「基线本身 16 条失败、完整套件不稳定」这两个客观事实叠加后，构成**判据设计与基线红线之间的冲突**。可执行的收尾路径是 P1 给出的 (A)/(B) 两策之一；在裁决落地前，A8 无法判定为通过。
3. **本阶段实现本身没有发现功能性缺陷。** 归因于 P0-2 的新增失败实测为 **0**；新增 25 条守门用例三轮全绿且打在真实生产路径；A1–A7 逐条通过独立复算；演示三方一致可复现；契约与守门的 3 条失败经 worktree 双点复算 + 溯源实验三重证明**与 P0-2 无因果关系**。因此退回的定性是**验收条件未闭环**，**不是**「实现质量不合格」。
4. 附带必须一并修完的次要项：**P3**（复核中间产物混入被审提交历史）、**P4**（交付说明数字口径：`21`→`25`、`25`→`33`）。P2/P5/P6 属**本阶段范围外**，建议分别另派任务并在账本登记为未决，不作为 P0-2 的返工条件。

### 复核方未做的事（声明）

- 未修改任何被审代码、契约文件、parity 守门文件。
- 未改动账本状态、未登记结论、未调用 `review-task`/`finish-project`——结论登记由项目指挥官执行。
- 未替执行者背书，未采信执行者或指挥官转述的任何数字；报告中所有数字均为本复核自建脚本实测。
- 自建的临时 git worktree 已在复核结束后 `git worktree remove` 清理。
- 未读取或输出任何凭证，未改宿主，未切换模型。

---

### 附：复核产物清单（均在本目录）

| 文件 | 内容 |
|---|---|
| `batch-tests-round1/2/3.tap` | 批次测试 3 轮原始 TAP 字节 |
| `batch-tests-3rounds-summary.json` | 3 轮汇总（33/30/3 ×3） |
| `fullsuite-head-8b99743.tap` | 完整套件复核 R1（1088/1075/11/2） |
| `npm-test-review-run2.tap` | 完整套件复核 R2（1095/1081/12/2） |
| `npm-test-review-run.tap` | 完整套件复核 R3（1095/1078/15/2） |
| `npm-test-review-run2-summary.txt` / `npm-test-review-run3-summary.txt` | R2 / R3 的控制台摘要 |
| `parity-baseline-9d55c95.tap` / `parity-baseline-bab769e.tap` / `parity-head-8b99743.tap` | worktree 三点 parity 复算 |
| `provenance-restore-contract.tap` | 溯源实验：只补契约枚举 → 4/4 全绿 |
| `fullsuite-baseline-9d55c95.tap` / `fullsuite-head-8b99743.tap` | 基线与 HEAD 完整套件对比 |
| `impl-parity-preconditions.txt` | 实现侧三项前置核对 |
| `demo-verification.txt` | 演示 10 条断言 + 我的重跑比对 |
| `batch-demo-review-run.log` | 我的演示重跑原始日志 |
| `_review-demo-run/demo-summary.json` | 我的演示重跑快照 |
| `placement-and-4th-failure.txt` / `locate-4th-failure.txt` | A5 放置核对与第 4 条失败定位 |
| `fourth-failure-baseline.txt` / `org-dispatch-baseline-check.json` | 第 4 条失败的基线归属 |
| `fullsuite-baseline-comparison.txt` | 完整套件基线对比 |
| `executor-evidence-summary.txt` / `executor-log-summary.txt` | 执行者 9 份日志的独立解析 |
| `final-checks.txt` | A1/A2/用例计数核对 |
| `_*.mjs` / `_parse_rounds.py` | 自建复算脚本（可重跑复现全部数字） |

**存储说明**：三份完整套件原始 TAP（`fullsuite-baseline-9d55c95.tap` 143 MB、`fullsuite-head-8b99743.tap` 150 MB、`npm-test-review-run.tap` 150 MB、`npm-test-review-run2.tap` 150 MB）合计约 593 MB，已由 `review/.gitignore` 排除、不进版本控制；它们是完整套件原始字节证据（含 R-5 全树指纹守卫的长行），查阅时直接读工作区副本即可。
