# BT-P0-4 路线 A 独立复核报告

复核对象：`82d4b23 feat(agent-team): P0-4 交付/独审/回报按 owner 登记受信主体落地`
基线：`671dc53`（P0-3）　分支：`workbench-rc32`（HEAD 含 `6681b6b`、`7feaace`）
复核方式：只读审计 + 临时目录探针（未修改任何源码/测试/账本）
复核时间：2026-11-29

## 0. 结论

**changes_requested（不通过）**：3 个阻断问题。

| # | 阻断问题 | 影响判定点 |
| --- | --- | --- |
| B-1 | 自审禁止只按 `principalKey` 比对，`owner-peer` / `session` 两条身份族没有共同主体锚点：同一 sessionId 切权即可自审通过，owner 与总指挥互相审核同样通过——违反契约 §7.1「同一会话切权同样视为同一主体」 | 1 |
| B-2 | `store.latestReport()` 未按 `submissionId` 过滤，`describeDelivery` / `parentReportId` 都把上一提交版本的回报当成当前版本的回报：已通过审核但从未回报的目标在汇总里算成「已回报」，回报列显示旧版本哈希 | 5、6 |
| B-3 | 生产接线未注入 `principalKey`：HTTP 入口恒为 `{kind:'owner'}`，RPC 入口的 caller 不含主体键⇒`owner-registration` 身份来源在生产不可达，「按登记受信主体判定」只在测试里成立 | 7（并加剧 B-1） |

非阻断问题 8 项（见 §4），其中 3 项建议本批一并修。

事实核对：`git show --stat 82d4b23` 为 **12 files changed, 1699 insertions(+), 15 deletions(-)**（任务书写的 13 文件 / +1256-39 与仓库记录不符，以仓库为准）。

## 1. 九个判定点

### 判定点 1｜自审判定只按主体键 — **不通过（B-1）**

**代码事实**：`plugin/dsh-agent-team/src/batch-service.js:992`

```js
if (principal.key === submission.principalKey) fail('SELF_REVIEW_FORBIDDEN', 409, '执行者不能审核自己的提交')
```

`independenceOf()`（`src/batch-service.js:161-169`）同口径：`distinct: submission.principalKey !== reviewer.key`。

**成立的部分**：同一**已登记主体**换会话仍被拒。`src/batch-service.js:108-116` 在 `auth.principalKey` 非空时直接用登记键，与 sessionId 无关；用例 `task-review 同一主体换会话仍判自审`（`test/batch-delivery.test.js:184-199`）用的是 `ALICE_OTHER_SESSION`，通过。

**不成立的部分（实测）**：`src/batch-service.js:119-122` 在 `auth.principalKey` 为空时退回 `owner:${subject}` 或 `session:${sessionId}`，与登记键不同族、无共同锚点，于是：

- **同一会话切权自审通过**（探针 S1）：以 `{sessionId:'sess-x', principalKey:'user:alice', principalSource:'owner-registration'}` 提交，再用 **同一 sessionId** 的 `{sessionId:'sess-x', slot:'overall-commander'}` 审核（`src/batch-service.js:151-152` 对 overall-commander 免登记）→ `200 approved`，`independence = {identitySource:'session', verified:false, distinct:true, executorPrincipalKey:'user:alice', reviewerPrincipalKey:'session:sess-x'}`。契约 §7.1 明文要求「同一会话切权同样视为同一主体」，实现未做归一。
- **owner 与总指挥互审通过**（探针 S2）：`OWNER`（`owner:owner`）提交 → overall-commander 会话审核 → `200 approved`。两者若是同一操作者，独立性完全不成立。
- 未登记身份绕过自审：**不成立**。`{sessionId:'sess-z'}` 审核 → `403 PRINCIPAL_REQUIRED`（探针 S4）；`OWNER` 审 `OWNER` 的提交 → `409 SELF_REVIEW_FORBIDDEN`（探针 S3）。

**最小修复**：在 `principalOf()` 之外计算 `anchor`（主体级锚点：已登记键取其自身；`owner-peer` 取宿主 owner subject；`session` 取该会话的宿主绑定主体/`bindingId`），`SELF_REVIEW_FORBIDDEN` 与 `independenceOf().distinct` 改比 `anchor`；或更保守——要求 `source ∈ {owner-peer, session}` 的审核一律拒绝，仅接受已登记 reviewer（同时删除 `:151-152` 的 overall-commander 免登记豁免，或把豁免限制为「锚点不等于提交方锚点」）。

### 判定点 2｜先冻结后登记 — **通过（附非阻断 N-1、N-2）**

顺序证据（`src/batch-service.js`）：

1. `:878` 端口缺失 → `TRACKER_UNAVAILABLE` 503；
2. `:891-894` `requireBatchOpen` / `getAssociation`（未关联任务在此拒绝，**尚未冻结**，用例 `task-submit 目标未关联任务时拒绝，且不冻结证据`）；
3. `:895-896` `assertExecutor`（资格在冻结前）；
4. `:918-920` 修订号快查 → `:922-934` `freezeArtifacts` → `:937-961` 单事务写 submission + operation + audit + `bumpRevision` → `:962-968` `syncTracker`。

`freezeArtifacts` 失败归一为 `EVIDENCE_FREEZE_FAILED` 503（`:928-934`），submission 不落库：探针 S6 中强制 `REVISION_CONFLICT` 后 `store.listSubmissions(batchId,'ws-a').length === 0`。

**manifestHash 的可核对性**：清单哈希对**冻结副本**计算（`src/index.js:393-396` 先 `copyFileSync` 再 `readFileSync(destination)`），源文件事后改动不影响已登记哈希——这一点正确。但副本无只读位、无落库后复核、`copyFileSync` 前不做 `realpath`（N-1/N-3），篡改只能靠第三方重算发现；且 `src/index.js:392` 用 `basename(source)` 落盘，`a/report.md` 与 `b/report.md` 会互相覆盖，清单里出现两行**不同 sha256 但同一 path** 的记录（`:395` 的 `path` 取落盘相对路径），清单与磁盘单文件不一致。

**半成品**：`:918` 的修订检查与 `:937` 的事务之间有一个 `await freezeArtifacts` 窗口。探针 S6 在该窗口 bump 修订号 → 外层 `409 REVISION_CONFLICT`，但磁盘已留下 `artifacts/T-ws-a/submissions/<submissionId>/`（`frozenDirs` 有目录、账本 0 条）。属 N-2。

### 判定点 3｜旧版本审核 — **通过（附 N-6）**

- `SUBMISSION_STALE` 按 `latestSubmission` 判定，错误体带 `currentSubmissionId`：`src/batch-service.js:993-996`；事务内二次校验同码 `:1017-1020`。用例 `审核旧提交版本被拒，并给出当前版本` 断言 `currentSubmissionId` 等于新版本。
- 同一提交版本不可能两条 `approved`：应用层 `:1021-1023` 先查已 approved → `REVIEW_CONFLICT`；DB 层部分唯一索引 `src/batch-store.js:170-172`。**实测生效**（探针 probe2 直插）：第二条 `approved` 报 `UNIQUE constraint failed: reviews.batch_id, reviews.target_id, reviews.submission_id`，`changes_requested` 仍可插入，最终行集为 `r1:approved, r3:changes_requested`。因 `store.tx` 为同步事务，同进程内不会绕过应用层检查。
- N-6：索引兜底命中时抛裸 `ERR_SQLITE_ERROR`，未映射业务码（当前不可达，仅为纵深防御缺口）。

### 判定点 4｜tracker 重放 — **通过（附 N-4）**

- 失败标记：`src/batch-service.js:783-802`（`needs-recovery` + `errorCode` + audit，`error.status ||= 503`）。
- 同 `requestId` 重放只写一条：`:901-917` 命中 operation → `stage === 'needs-recovery'` 时走 `retryTracker`（`:868-875`）重放 `recordSubmission`；用例断言 `h.store.listSubmissions(batchId,'ws-a').length === 1`（`test/batch-delivery.test.js:410`）。tracker 侧亦有幂等：`agent_team.py` 的 `record_batch_submission` 同 `submissionId` 且 hash 相同 → no-op，hash 不同 → 抛「同一提交版本的清单哈希不一致」。
- `syncTracker` 不会把 `resultRef` 覆盖成 null：`src/batch-store.js` 的 `updateOperation` 只 `UPDATE stage,result_ref,error_code,error_message,updated_at`，不触碰 `batch_id/target_id/fingerprint/subject`；`syncTracker` 传 `{...operation}` 保留原 `resultRef`，`retryTracker` 显式传 `resultRef=submissionId`。
- N-4：`retryTracker` 的 `if(!(await write())) return false`——`recordSubmission` 返回空时操作静默留在 `needs-recovery`，上层仍返回 `200 replayed`，且旧 `error_code` 被清成 null（假成功）。

### 判定点 5｜回报 — **部分通过（B-2，父链跨版本不通过）**

| 检查项 | 结论 | 证据 |
| --- | --- | --- |
| 必须引用当前通过审核的提交 | 通过 | `:1073-1076` `SUBMISSION_STALE`；`:1077-1080` review 归属；`:1081` `REVIEW_REQUIRED`；`:1083` `REVIEW_STALE`（比 `review.manifestHash !== submission.manifestHash`） |
| 同 `reportRevision` 同 hash 幂等 | 通过 | `:1115-1119` 返回原记录 `replayed:true`；DB 唯一键 `reports(batch_id,target_id,submission_id,report_revision)`（`src/batch-store.js:174-190`） |
| 同版本异 hash → `REPORT_CONFLICT` | 通过 | `:1120`；用例断言 409 |
| 更正版本 `parentReportId` 指向上一版 | **不通过** | `:1130` `const previous = store.latestReport(batchId, targetId)` 未按 `submissionId` 过滤，而 `src/batch-store.js:625-629` 是 `ORDER BY report_revision DESC LIMIT 1`（跨 submission 混排） |

实测（探针 S5）：sub1 通过审核并登记 r1 → 改动正文后 sub2 通过审核 → 为 sub2 登记首版回报，得到 `reportRevision: 1`（重新从 1 开始）且 `parentReportId` = sub1 的 r1（`1766792f-…`）。父链跨提交版本、修订号跨版本重号，与契约 §2「Report 唯一键含 reviewId、更正引用上一版」的语义冲突。

### 判定点 6｜汇总 — **不通过（B-2）**

- 逐目标列未回报原因：`src/batch-service.js:1176-1182` 生成原因（`NO_SUBMISSION`/`REVIEW_PENDING`/`CHANGES_REQUESTED`/`REPORT_MISSING`），`:1202-1208` 逐条输出；用例 `batch-summary 固定采纳版本并逐目标列出未回报原因` 断言 ws-b 的 `REVIEW_PENDING`。
- 「独立性依据」标注始终存在：`:1198-1199` 渲染 `${identitySource}（已核验／未核验）`（无审核结论时为 `—`），实测 markdown 行含 `owner-registration（未核验）`。
- **但会把未回报目标算成已交付**：`:1170` `report: store.latestReport(batchId, targetId) ?? null` 同样未按 `submissionId` 过滤。探针 S5：当前提交 `be473e37` 已 approved、从未登记回报，`delivery.report` 却是 sub1 的 r1（`reportId 1766792f`、`submissionId 0aec61ce`），`unreportedReason` 因此返回 `null`，`batch-summary.unreported = []`，表格行：

```
| ws-a | ws-a | pending | T-ws-a | be473e37(e44f924a) | approved | owner-registration（未核验） | r1 0c0b0ce7e461 |
```

即：`当前提交 be473e37` 与 `回报 r1（sub1 的哈希）` 被并排展示且不计入未回报清单。这是「把未回报算成已交付」，且汇总里的回报哈希对不上当前提交。

**最小修复（B-2）**：`src/batch-store.js` 增加 `latestReportForSubmission(batchId, targetId, submissionId)`；`describeDelivery`（`:1170`）与 `batchReportTarget` 的 `previous`（`:1130`）都改用它。修完后 `unreportedReason` 自然回到 `REPORT_MISSING`，`parentReportId` 也不再跨版本。附带把 `reportRevision` 的编号口径（按 submission 还是按 target）在契约里写死。

### 判定点 7｜路径与权限 — **通过（附 N-3）+ 生产接线存疑（B-3）**

- `resolveInsideRoot`（`src/index.js:63-69`）实测（探针 S7）：`../etc/passwd`、`a/../../x`、`D:/Windows/win.ini`、`..\..\x`、空串、`"${root}-evil/x"`、`..` 全部 `INVALID_FIELD`；root 自身与 root 内的绝对路径放行（符合预期）。`..` 与绝对路径越界**能挡住**。
- N-3：判定是纯词法（`resolvePath` + `startsWith`），无 `realpath`。实测（probe2）在 root 内建 junction 指向外部目录后，`resolveInsideRoot(root,'link/secret.txt')` 通过且能读到工作区外文件 ⇒ `task-submit.artifacts[].path` 与 `batch-report-target.reportPath` 可把工作区外文件复制进证据目录/计入回报哈希。
- 交付动作**不复用**批次目录可见性：`src/batch-service.js:772-780` 明确注释「交付面取目标不做批次可见性判断……资格由 assertExecutor/assertReviewer 按登记授权判定」，`loadTarget`（`:776-780`）不调 `visible()`；对照 `batch-get` 的 `:448` 仍走 `visible`。资格判定：`assertExecutor`（`:135-147`）、`assertReviewer`（`:150-158`）。
- 未注入端口不外露：`actionAvailable`（`:1252-1259`）+ `actions` 过滤（`:1278`）+ `request` 前置 503（`:1286`），用例 `未注入交付端口时不外露交付动作` 覆盖。
- **B-3（接线）**：`src/index.js:1116` HTTP 路由 `batchApi.handle(body,{signal:request.signal})` 不传 caller → `resolveAuth`（`:435`）回落 `{kind:'owner'}`；RPC 入口 `:151-152` 传的 `resolveCaller`（`:335-342`）只含 `{kind,sessionId,workspaceId,slot,scope,revision,bindingId}`，**不含 `principalKey/principalSource`**；全 `src` 内除 `batch-principal-probe.js`（配置开关的只读探针，`liveshare:` 前缀 + grants 白名单）外无任何构造 `principalKey` 的路径。⇒ 生产上 `principalOf` 只会落到 `owner-peer` 或 `session`，`grantOf()` 的登记授权分支（`:139-146`、`:153-157`）实际不可达；HTTP 面上"提交→审核"必然同键 `owner:owner` → 恒 `SELF_REVIEW_FORBIDDEN`，RPC 面上换 slot 即可自审（B-1）。`route-a-delivery-wiring.md:42-44` 的「独立性判据是主体键」在真实链路上没有输入。

### 判定点 8｜退化条款 — **通过（附 N-7 存疑）**

- `src/batch-service.js:109-116`：仅当 `principalSource === 'host-live-share'` 且 `auth.principalVerified === true` 才 `verified:true`；`:815` 落库时 `identitySource` 只接受 `host-live-share`/`owner-registration`，其余一律记 `owner-registration`。审核记录（`:1026`）、返回体（`:966`、`:1047`）、汇总（`:1199`）、`independenceOf`（`:164`）同口径 ⇒ `owner-registration` **不可能被标成已核验**（探针 S1/S2 的 `verified` 均为 false；用例 `退回后重提可复审，通过时标注独立性依据为登记未核验` 亦断言 `{identitySource:'owner-registration', verified:false}`）。
- 请求体无法伪造：`src/batch-api.js:4-27` 白名单 + `exact()` 拒未知字段，`principalSource/principalVerified` 不在白名单。
- N-7（存疑）：`verified` 完全信任注入的 auth 对象，不做任何本地三元组复核；一旦 B-3 接线把 `host-live-share` 标上来而未接真实核验，就会出现"声称已核验"。当前无生产注入路径，无实害，但接线时必须同时接核验。

### 判定点 9｜模板同步 — **通过**

```
git hash-object agent_team.py                              → 1b90ca3ac806184edf3703726d400ff842c7e595
git hash-object plugin/dsh-agent-team/templates/tracker/agent_team.py → 1b90ca3ac806184edf3703726d400ff842c7e595
SHA-256 两文件均 902E3F55B5FC4F2E391C308B23C7B3237EC41FEAE1AAAE0C826538C0BBD4BEE9
```

逐字节相同。

## 2. 实测命令与结果

在 `plugin/dsh-agent-team` 下：

| 命令 | 结果 |
| --- | --- |
| `node --test test/batch-delivery.test.js test/batch-delivery-bridge.test.js` | **tests 16 / pass 16 / fail 0 / skipped 0**，`duration_ms 2130.4684` |
| `node test/run-suite.mjs --all` | **tests 1128 / pass 1124 / fail 1 / skipped 3**，`duration_ms 56145.604`（期望 1125/0/3） |

唯一失败用例 `T2-06 项目≠工作区：真实映射绑定宿主工作区（P4 D-1 rebind 后）…`（`test/acceptance-v2.test.js:1069`），断在 `:1121` 的硬编码常量 `HOST_WORKSPACE_ID = '24730db3-5382-4239-b570-8ab946ad1bd5'`（`:1110`）与真实 `projects/workbench-v10/mappings.json` 的 `workspaceEnvironment.workspaceId = 92ab26c6-…` 不符。该文件不在 `82d4b23` 文件集内，`git status` 显示 `M projects/workbench-v10/mappings.json`（后续会话的数据变更），用例注释本身也写明「判据应当在事实变化时失败」。**判定为工作区数据漂移，不是本次提交的回归**；但因此本次全量套件没有达到「0 失败」的验收口径，需在关批前把该用例基线或映射数据对齐。

审计副作用（已还原）：全量套件会重写 `plugin/dsh-agent-team/lib/client.js` 与 `plugin/dsh-agent-team/scripts/cockpit-preview.mjs`（第一次运行为此导致 `style-lifecycle` 断言失败，第二次因刚重建而通过）。我已 `git checkout --` 还原这两个文件，复核结束时除本报告外工作区与审计前一致。

探针（未落仓库，位于 `%TEMP%\p04-probe\`）：`probe.mjs`（S1 同会话切权、S2 owner→总指挥、S3 owner 自审、S4 未登记会话、S5 旧回报串版本、S6 冻结孤儿、S7 路径词法）、`probe2.mjs`（junction 逃逸、`reviews_one_approved` 直插验证）。探针只 import `src/batch-store.js`/`batch-service.js`/`batch-api.js` 并在临时目录建夹具。

## 3. 阻断问题与最小修复

**B-1 自审可绕过（判定点 1）**
修复：`principalOf()` 增主体锚点 `anchor`，`SELF_REVIEW_FORBIDDEN`（`:992`）与 `independenceOf().distinct`（`:167`）改比 `anchor`；并把 overall-commander 免登记（`:151-152`）限制为「锚点与提交方锚点不同」。最小验证：新增用例「同一会话切权仍判自审」（用同一 `sessionId`、一侧带 `principalKey`、一侧带 `slot:'overall-commander'`）。

**B-2 汇总把未回报算成已交付（判定点 5、6）**
修复：新增 `latestReportForSubmission()` 并在 `:1170`、`:1130` 使用；`reportRevision` 编号口径写进契约。最小验证：同一目标两次提交，第二次 approved 未回报 → `unreported` 必须含 `{targetId, reason:'REPORT_MISSING'}`，表格不得出现上一提交版本的哈希。

**B-3 生产未接线 `principalKey`（判定点 7，加剧 B-1）**
修复：`src/index.js:1116` 与 `:151-152` 统一走同一条 `resolveCaller`，并从宿主主体（或 `principal-register` 的授权绑定）解析出 `principalKey/principalSource/principalVerified` 注入 caller；在此之前，`assertExecutor/assertReviewer` 不应把 `owner-peer`/`session` 当作可完成审核的身份（否则 HTTP 面恒失败、RPC 面可自审）。最小验证：插件 HTTP 面完成一次「登记执行人提交 → 登记审核人通过」，`independence.identitySource === 'owner-registration'`、`verified === false`。

## 4. 非阻断问题清单

| ID | 问题 | 证据 |
| --- | --- | --- |
| N-1 | 冻结清单用 `basename` 落盘，同名文件互相覆盖，清单出现两行同 `path` 不同 `sha256`，清单与磁盘不一致 | `src/index.js:390-396` |
| N-2 | 冻结成功后事务内修订冲突（或 `signal` 中止，`src/index.js:398`）会留下无账本记录的孤儿证据目录 | 探针 S6：`frozenDirs` 有 `<submissionId>`、`listSubmissions === 0` |
| N-3 | `resolveInsideRoot` 纯词法，无 `realpath`；工作区内 junction/symlink 可读工作区外文件（`artifacts[].path`、`reportPath`） | 探针 probe2：`acceptedByLexicalCheck:true`、`readableOutside:true` |
| N-4 | `retryTracker` 返回 false 时上层仍 `200 replayed`，操作静默留在 `needs-recovery` 且错误码被清空 | `src/batch-service.js:868-875` |
| N-5 | tracker 侧 `record_batch_review` 同 `reviewId` 无条件 no-op（不比对 decision/submissionId），异内容被静默吞掉；`record_batch_submission` 则会对同 ID 异 hash 报错，两侧策略不一致 | `agent_team.py` `record_batch_review` / `record_batch_submission` |
| N-6 | `reviews_one_approved` 兜底命中时抛裸 `ERR_SQLITE_ERROR`，未映射业务码 | `src/batch-store.js:170-172`；probe2 |
| N-7 | `independenceVerified` 只信任注入 auth，无本地三元组复核 | `src/batch-service.js:109-116` |
| N-8 | `writeSummary` 只返回 `{path}`，`batch-summary` 响应中的 `sha256` 恒为 null（与 `writeSummary` 端口契约不一致） | `src/index.js:424-430` |

## 5. 独立性与未核验声明

本复核为独立会话（session 主体），身份来源 owner-registration，核验状态未核验。

补充说明（如实标注）：本报告的作者会话与 `82d4b23` 的作者会话不是同一主体；但如上文 B-1/B-3 所述，宿主侧并没有把「会话」映射成可核验主体键，因此本复核的独立性同样是**未核验**的——这与契约 §7.1 对过渡来源的要求一致，而不是已通过三元组核验。
