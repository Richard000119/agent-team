# BT-P0-4 第三轮独立复核报告（s4）

- 复核对象：`workbench-rc32` @ `5cce0b9`（`82d4b23` 初始实现 → `4ca5051` 修 B-1~B-3 → `3fda88c` 修 B-4/B-5 → `5cce0b9` 答复与账本）
- 复核人会话：`p04-reviewer-3`（与作者、第一轮、第二轮复核人不同会话）
- 契约基线：`plugin/dsh-agent-team/docs/batch-traceability-contract.md`（冻结，§7 宿主主体 / §7.1 owner 登记过渡来源）
- 包版本：`plugin/dsh-agent-team/package.json` = `0.7.0-rc.57`
- 探针目录：`tmp/s4-review/`（本轮只写这里与本报告；未改 `src/`、`test/`、`docs/`、账本）

---

## 1. 结论

**approved（通过）。**

- 第二轮两条阻断 **B-4（未绑定会话身份坍缩）** 与 **B-5（旧库升级即崩）** 均按原复现思路独立重写探针复跑，**已关闭**，且都是打在真实执行路径上：B-4 由原来的「200 approved + `distinct=true`」变为「403 `PRINCIPAL_REQUIRED`」；B-5 由一个真实的 rc.55 形状库（用 `git show 82d4b23:plugin/dsh-agent-team/src/batch-store.js` 建库）验证「修复前 `no such column: session_id` → 修复后 OPEN-OK，且旧库上九个批次动作全链可用」。
- 本轮未发现新的阻断问题。
- 判定点 1~6、8~10 **全部通过**；判定点 7 **部分通过**（模型工具路径成立、未绑定会话不获主体成立；HTTP 控制台恒为 `owner` 入口，字面半句「控制台也能走到登记主体分支」不成立，但这是源码注释声明的设计「这里保留 owner 控制台入口」，且控制台提交仍受 owner 自审保护，不构成安全缺口，列为非阻断 N-20）。
- 定向用例 `22/22`、全量 `1134 / 1131 通过 / 0 失败 / 3 跳过` 两轮复现（其中一轮出现 1 条与本改动无关的 Windows 临时目录清理 flake，隔离跑 25/25 通过），与作者自报数字一致。

---

## 2. 阻断问题

**无。**

### 2.1 B-4 关闭验证（原样重写探针，`tmp/s4-review/probe-b4.mjs`）

原复现思路（第二轮）：执行人 `user:alice` 在绑定会话提交，同一人的未绑定会话审核 → 200 approved、`distinct=true`。本轮实测：

```
B4-1 未绑定会话提交 (auth={kind:'session',sessionId:'sess-attacker-1'})   status=403 code=PRINCIPAL_REQUIRED
B4-2 登记 principalKey='session:unknown'                                  status=400 code=INVALID_FIELD
      msg=principalKey 不得使用 session: 或 owner: 前缀
B4-3 登记 principalKey='owner:root'                                       status=400 code=INVALID_FIELD
B4-4 登记 principalKey='Session:Foo'（大小写变体）                          status=400 code=INVALID_FIELD
B4-5 登记 principalKey='session:'（空前缀）                                status=400 code=INVALID_FIELD
B4-6 未绑定会话审核                                                       status=403 code=PRINCIPAL_REQUIRED
B4-7 {kind:'session'} 无 sessionId 提交                                    status=403 code=PRINCIPAL_REQUIRED
B4-8a api.handle(body,{caller:null})（等价 index.js 传 null）              status=403 code=PRINCIPAL_REQUIRED
       msg=需要 owner、目标项目指挥或已登记受信执行人，且必须能解析到稳定主体
B4-8b service.request('task-submit', undefined, input)                    status=403 code=PRINCIPAL_REQUIRED
B4-9 登记 principalKey='anonymous'（无保留规则）                           status=200
B4-10 登记后 service.request(action, undefined, …)                        status=200
       落库 principalKey='anonymous' identitySource='anonymous'   ← 见 N-18（不可达，非阻断）
B4-11 同主体换会话审核                                                     status=409 code=SELF_REVIEW_FORBIDDEN
B4-12 跨工作区主体审核                                                     status=403 code=PRINCIPAL_ROLE_MISSING
B4-13 落库主体清单
       [[1,"user:alice","owner-registration","sess-alice"],
        [2,"user:alice","owner-registration","sess-alice"],
        [3,"anonymous","anonymous",null]]        ← 全库无 session:unknown
```

代码依据：`src/index.js:160-166` 兜底保留会话号（`const fallback={kind:'session',sessionId:auth.sessionId??null}`）；`src/batch-service.js:133` 无主体键时返回 `{key:null,source:'anonymous',verified:false,sessionId}`；`:149`、`:169` 对 `!principal?.key` 一律 403；`src/batch-service.js:828-830` 拒绝 `session:`/`owner:` 前缀。

### 2.2 B-5 关闭验证（真实旧库，`tmp/s4-review/probe-b5-rc55.mjs` + `probe-b5-negative.mjs`）

复现方式（不依赖人工 DROP COLUMN）：`git show 82d4b23:plugin/dsh-agent-team/src/batch-store.js > tmp/s4-review/batch-store-rc55.mjs`（cmd 重定向，PowerShell `>` 会写 UTF-16 导致 `SyntaxError`），用 rc.55 模块建库并录数据。

```
LEGACY-1/2 rc.55 主体行键 = ["createdAt","identitySource","label","note","principalKey","registeredBy",
        "revision","revokeReason","revokedAt","roles","updatedAt","workspaceId"]   ← 确认无 session_id
HEAD-1  当前 store 打开该库                = OPEN-OK                         ← B-5 关闭
HEAD-2  principals 列含新 session_id       = 是
HEAD-3  索引                              = ["principals_session","sqlite_autoindex_principals_1"]
HEAD-4  旧主体可读                          sessionId:null
HEAD-5  旧批次 B-LEGACY 与目标 ws-a 可读
CHAIN-1 batch-create           200      CHAIN-6 batch-report-target  200 (reportRevision=1)
CHAIN-2 principal-register     200      CHAIN-7 batch-summary        200 (unreported=[])
CHAIN-3 reviewer 登记          200      CHAIN-8 batch-get            200 (state=open revision=4)
CHAIN-4 task-submit            200      CHAIN-9 getPrincipalBySession('sess-alice')='user:alice'
CHAIN-5 task-review            200      CHAIN-10 旧主体 sessionId 仍 null
CHAIN-11 PRAGMA index_list('principals') = [["principals_session",0],["sqlite_autoindex_principals_1",1]]
```

正反对照（`probe-b5-negative.mjs`，同一 rc.55 形状库）：

```
修复前 4ca5051 模块打开 → THROW no such column: session_id
当前  5cce0b9 模块打开 → OPEN-OK
```

→ B-5 是**真实回归**（`0.7.0-rc.55` 的 `principals` 建表确实没有 `session_id`，`4ca5051` 把索引写进 `SCHEMA` 数组里、早于 `ALTER TABLE`），已由 `3fda88c` 正确修复（`src/batch-store.js:343-348`：先跑 `SCHEMA` → `PRAGMA table_info(principals)` → 缺列则 `ALTER TABLE principals ADD COLUMN session_id TEXT` → 之后才 `CREATE INDEX IF NOT EXISTS principals_session …`）。

> 说明：第二轮报告曾推测「rc.55 形状在已提交历史上不存在」。本轮按提交史复核：`principals` 表由 `82d4b23`（= `0.7.0-rc.55`）首次引入且无 `session_id`，`session_id`、`principals_session` 索引、`ALTER` 三样都是 `4ca5051`（rc.56）加的。**该推测有误，B-5 是真回归**；本轮据真实旧库复核，结论与修复无关地独立成立。

---

## 3. 非阻断问题

| 编号 | 状态 | 位置 | 事实与建议 |
| --- | --- | --- | --- |
| N-9 | 残留 | `src/batch-service.js:837`；`src/batch-api.js:112` | `identitySource` 可由调用方自述 `host-live-share`（实测 S3-1：登记 200，落库来源确为 `host-live-share`）。因为 `verified` 恒 false（源码内 `principalVerified` 只有 `:115`、`:129` 两处**读**、无任何写方），汇总仍标「未核验」（S3-3、P10），不构成「冒认已核验」。建议：登记入口不再接受 `host-live-share`，或落库时加自述标记。 |
| N-10 | 残留 | `src/batch-service.js:840,850-851` | 主体只能绑一个会话，且没有改绑/解绑动作，只能 revoke 后重登记。撤销后会话号可被另一主体复用（S1-3 200），但同会话自审仍被拦住（S1-4 409 `同一会话不能审核自己的提交`），故非绕过。 |
| N-11 | 残留 | `src/batch-store.js:348`、`src/batch-service.js:850-851` | `principals_session` 仍是非唯一索引（CHAIN-11 `unique=0`），「一会话一主体」的唯一性检查在事务外，并发登记同一会话存在双绑窗口。建议加 `CREATE UNIQUE INDEX … WHERE revoked_at IS NULL` 或把检查移进事务并用唯一约束兜底。 |
| N-12 | 残留 | `src/batch-service.js:1020`（先于 `:1025`） | 自审 409 先于授权 403 判定。注释已说明是有意（避免缺角色掩盖自审），代价是无审核角色者可从状态码推断「该提交属于本主体」。 |
| N-13 | 残留 | `agent_team.py:390-408` | `record_batch_review` 同 `reviewId` **无条件 no-op**，不比 `decision`/`feedback`/`manifestHash`：同 `reviewId` 换结论重放会静默成功（对比 `record_batch_submission:360-388` 有哈希冲突检查）。批次侧有 `reviews_one_approved` 唯一索引兜底，但 tracker 侧缺同款一致性判据。 |
| N-14 | **已关闭** | `src/index.js:63-79` | 第一/二轮「junction/symlink 无回归用例」：本轮 `probe-fs.mjs` 用 `mklink /J` 与文件符号链接实测均 REJECT（F6/F8），实现正确。建议把该用例固化进 `test/`（本轮不改 `test/`）。 |
| N-15 | 残留 | `src/batch-store.js:640-643` | `listReports` 仍 `ORDER BY report_revision`（跨 `submissionId` 同修订号时顺序不稳定）。实际回报路径按 `submissionId` 过滤并用 `latestReport(batchId,targetId,submissionId)`（`:645-649`），功能不受影响。 |
| N-16 | 残留 | `src/batch-service.js:1096-1196` | 回报修订号推导（`existingReports → latestRevision+1`）在事务外，并发同版本可能撞 `reports` 的 `UNIQUE(batch_id,target_id,submission_id,report_revision)`（`src/batch-store.js:191`），被归一为 409 `REPORT_CONFLICT`，可接受。 |
| N-17 | 残留 | `src/session-link-tools.js:62-84` | 子会话调模型工具一律 403 `ROOT_REQUIRED`，三轮复核都无法从子会话端到端跑模型工具，只能用「同 auth 形状」探针 + 源码追踪替代（我的接线证据见 §4 判定点 7）。 |
| N-18 | **新（不可达）** | `src/batch-service.js:109` | `if (!auth) return {key:'anonymous',source:'anonymous',…}` 仍用共享常量键，且 `'anonymous'` 不在 `:828` 的保留前缀里。owner 登记字面量 `anonymous` 后，无 auth 直连 `service.request` 即成为已登记主体并拿到角色（B4-10 实测 200，落库 `principalKey='anonymous'`、`identitySource='anonymous'`）。生产两个入口都恒有 auth（模型工具 = 会话 auth、控制台 = `{kind:'owner'}`），因此**当前不可达**；但与 B-4 同根因，建议一并对齐为 `key:null`，并把 `anonymous`、`liveshare:` 加入保留前缀。 |
| N-19 | **新** | `src/batch-service.js:145-149` | `assertExecutor` 的「目标绑定的项目指挥」分支已成死代码：`:149` 在 `authorizeAcceptance`（`:153`）之前就按 `!principal?.key` 拒绝，因此即便 `resolveCaller` 命中 `project-commander` 槽位、也未登记主体，一律 403（W7 实测 `sess-root-a` → 403 `PRINCIPAL_REQUIRED`）。docstring `:145` 与 403 文案 `:149`（「需要 owner、目标项目指挥或已登记受信执行人」）仍宣称该路径存在，与实现不一致；契约 §7「项目指挥可自行执行」在 rc.57 下需以「先登记 executor 主体」为前提。建议改文案，或先解析 `project-commander` 主体键再判。 |
| N-20 | **新（设计声明）** | `src/index.js:446-450`、`:1133-1135` | HTTP 控制台无 caller → `{kind:'owner'}`，恒以 `owner:owner` / `owner-peer` 作业（W6 实测 `principalKey=owner:owner`、`sessionId=null`），不会进入登记主体分支。控制台提交与 owner 自审仍被 `:1027-1029` 拦住，但「控制台以登记主体身份作业」不成立（判定点 7 半句）。 |
| N-21 | **新（模型限制）** | 契约 §7.1 | owner 登记模型下同一人可持两个主体键（`user:alice` / `user:alice2`）互审，独立性由 owner 的登记行为担保，登记方可伪造。契约以 owner 为信任锚并要求如实标注未核验，故非缺陷；建议在汇总与文档里把这条界限写明。 |
| N-22 | **新（用例质量）** | `test/batch-store-migration.test.js:1-72` | 该用例手工造的「legacy 库」里 `batches` 带 `updated_at/created_by/request_id`、`targets` 带 `task_ref`，与任何已发布形状都不同，且只测 `open()` + principals，不跑批次动作。真实 rc.55 形状除 `principals.session_id` 外与 HEAD 同形（`git diff 82d4b23..HEAD -- src/batch-store.js` 仅 6 处差异），因此该用例既没测到真实迁移，也掩盖不了真实回归——建议改为「用 rc.55 模块生成旧库 + 跑通建批次/登记/提交/审核/回报/汇总」（本轮 `probe-b5-rc55.mjs` 已给出可复用写法）。 |

---

## 4. 十个判定点逐条结果

### 判定点 1：自审四道闸 —— **通过**

| 闸 | 机制 | 证据 |
| --- | --- | --- |
| 主体键 | `src/batch-service.js:1020` `principal.key === submission.principalKey → 409 SELF_REVIEW_FORBIDDEN` | B4-11 409；W3 409；S4-1（owner 审 owner 提交）409 |
| 会话号 | `:1022-1024` `submission.sessionId === auth.sessionId → 409`（换会话/切权不改变主体） | S1-4 409「同一会话不能审核自己的提交」；identity 用例①（同会话切 `overall-commander` 槽位仍 409） |
| owner 提交保护 | `:1027-1029` `submission.identitySource==='owner-peer' && reviewerRole.kind==='owner' → 409` | S4-1 409；S4-2（会话+`overall-commander` 槽位）403 `PRINCIPAL_REQUIRED`（免登记通道已删，`:164-166` 注释） |
| 无主体键拒绝 | `:149`（执行）、`:169`（审核）、`:1112`（回报） | B4-1/B4-6/B4-8a/B4-8b 403；W5/W5b 403；`probe-report-authz.mjs` R-anon/R-null/R-undef 全 403 `PRINCIPAL_REQUIRED` |

第三条绕过面（逐项实测，均被挡）：

| 绕过设想 | 实测 | 结果 |
| --- | --- | --- |
| 撤销后重登记复用同一会话号 | S1-3 `sess-a` 改登记 `user:bob` 200；S1-4 bob 用 `sess-a` 审 alice 旧提交 → 409 | 挡住（会话号比对 `:1022-1024`） |
| 跨批次复用主体 | S2-1 reviewer-only 主体在第二批次提交 → 403 `PRINCIPAL_ROLE_MISSING`；S2-2 用第二批次审第一批次 → 404 `SUBMISSION_NOT_FOUND` | 挡住 |
| 未 verified 的 `host-live-share` 当独立主体 | S3-1 自述来源 200；S3-3 审核返回 `{"identitySource":"host-live-share","verified":false,"distinct":true,…}` | 不成立：`verified` 恒 false（N-9 仅来源可自述） |
| 匿名 auth | B4-8a/B4-8b 403；R-undef 403 | 挡住（N-18 仅「已登记字面 `anonymous` + 直连 service」这一不可达组合） |
| 一会话绑两主体 | identity 用例③ 409 `SESSION_ALREADY_BOUND`（N-11 并发窗口仍存） | 串行挡住 |

### 判定点 2：独立性依据如实 —— **通过**

- `verified` 恒 false：`grep` 全 `src/` 只有 `batch-service.js:115`、`:129` 两处**读** `auth.principalVerified`，没有任何写入方；实测 W4 `independence={"identitySource":"owner-registration","verified":false,"distinct":true,"executorPrincipalKey":"user:alice","reviewerPrincipalKey":"user:bob"}`，S3-3 同上（`host-live-share` 也 false），P6 回报记录 `identitySource='owner-registration'`。
- 汇总标注：P9 实际表头行 `| ws-a | ws-a | pending | T-ws-a | 68a967aa(dee9b254) | approved | owner-registration（未核验） | r1 0c0b0ce7e461 |`；P10「不含『（已核验）』、含『（未核验）』= true」。
- 残留：来源字符串可自述（N-9），但核验状态未被冒认。

### 判定点 3：版本纪律 —— **通过**

- 旧版本审核：P2 → `409 SUBMISSION_STALE`，`error.currentSubmissionId` = 第二版 `68a967aa-35bf-4ef8-bb68-7a18c68f2f0b`（`src/batch-service.js:1030-1033`）。
- 同版本二次通过：P4 → `409 REVIEW_CONFLICT`；数据库层另有 `CREATE UNIQUE INDEX reviews_one_approved ON reviews(batch_id,target_id,submission_id) WHERE decision='approved'`（`src/batch-store.js:171-173`）作为并发兜底，`:1067-1071` 把 UNIQUE 冲突归一为 `REVIEW_CONFLICT`。
- 回报同样绑最新版本：P5 → 409 `SUBMISSION_STALE` + `currentSubmissionId`。

### 判定点 4：证据冻结 —— **通过**

- 清单哈希对应落盘字节：`src/index.js:407-410` 先 `copyFileSync(source,destination)`，再 `readFileSync(destination)` 算 `sha256`/`size`，`manifestHash=sha256(JSON.stringify(manifest))`（`:414`）。`probe-fs.mjs` F11 实测「清单哈希取自落盘字节且与源一致」。
- 相对路径保留且不越界：`:405` 用 `relative(root,source)` 重建目的地，F9 目的地 = `<root>\artifacts\T\submissions\S1\deliverables\nested\deep\same.txt`，F10 `relative()` 不以 `..` 开头。
- 越界判据：`:63-79` 词法 + `realpathSync` 双重判定。实测 F3（`..\` 越界）REJECT、F4（绝对路径越界）REJECT、F5（空路径）REJECT、**F6（`mklink /J` 目录 junction 穿越）REJECT**、F7（junction 目录本身）REJECT、**F8（文件符号链接指向外部）REJECT**。
- 回报证据读取同样过 `resolveInsideRoot` + 2MB 上限（`:429-436`）。

### 判定点 5：回报按提交版本隔离 —— **通过**

- P6 当前版本回报 200，`reportRevision=1`、`parentReportId=null`；P9 汇总第二版提交前，`ws-a` 显示 `r1`，`ws-b` 显示「未回报」。
- identity 用例⑤：第一版回报后第二版 approved，`delivery.report===null`、`unreported===[{targetId:'ws-a',reason:'REPORT_MISSING'}]`；新版本首份回报 `reportRevision=1`、`parentReportId=null`。
- 代码依据：`describeDelivery`（`:1199-1220`）里 `report = reportRow && current && reportRow.reviewId===current.reviewId ? reportRow : null`；`batchReportTarget` 里 `parentReportId` 只在同一 `submissionId` 内取 `store.latestReport(batchId,targetId,submissionId)`（`:1096-1196`、`src/batch-store.js:645-649`）。

### 判定点 6：汇总固定采纳版本、不暗示已核验 —— **通过**

- P9 采纳的是「当前提交版本 + 该版本审核」；P10 无「（已核验）」字样。
- 未回报目标单列：P9 末尾 `## 未回报目标` / `- \`ws-b\`：NO_SUBMISSION`；P7 `unreported=[{"targetId":"ws-b","reason":"NO_SUBMISSION"}]`、`targetCount=2`；batch-delivery 用例里 `[{targetId:'ws-b',reason:'REVIEW_PENDING'}]`。
- 结论行不含独立性判断，只透出 `identitySource（未核验）`。

### 判定点 7：生产接线 —— **部分通过（非阻断，见 N-19/N-20）**

以 `sessionAuthFromExecution` 的**真实返回形状**（`{kind:'session',sessionId,cwd,originalCwd}`，无 `principalKey`/`principalSource`）重放 `index.js:160-166` 的 `batchAcceptance` 逻辑（`tmp/s4-review/probe-wiring.mjs`）：

```
W0 batch-create status=200 batchId=98c8a06b-… revision=1
W1 alice=200 bob=200 aliceSrc=owner-registration
W2 task-submit(会话 sess-alice，不带 principalKey) status=200
   submission.principalKey=user:alice source=owner-registration sessionId=sess-alice revision=2   ← 走登记主体分支
W3 同会话审核自己的提交 status=409 code=SELF_REVIEW_FORBIDDEN
W4 bob 会话审核 status=200 independence={"identitySource":"owner-registration","verified":false,"distinct":true,…}
W5 未登记会话提交 status=403 code=PRINCIPAL_REQUIRED
W5b 未登记会话审核 status=403 code=PRINCIPAL_REQUIRED                                   ← 未绑定会话不获主体
W6 控制台形状 api.handle(body,{}) status=200 principalKey=owner:owner source=owner-peer sessionId=null  ← 恒 owner
W7 项目指挥槽位会话（resolveCaller 命中 project-commander）提交 status=403 code=PRINCIPAL_REQUIRED ← N-19
LEDGER submissions=[["user:alice","owner-registration","sess-alice"],["owner:owner","owner-peer",null]]
LEDGER reviews=[["user:bob","owner-registration",false]]
```

- 模型工具路径：`src/session-link-runtime.js:70-102`（`service==='batch'` 必须 `auth.kind==='session'`）→ `index.js:160-166` → `resolveCaller(auth.sessionId)` 命中会话根绑定则带 `sessionId`（`:347-354`），未命中则 `fallback={kind:'session',sessionId}` → `principalOf` 经 `store.getPrincipalBySession` 命中登记主体（`:123-129`）→ 落在登记主体分支。W2/W4 与前两轮 identity 用例覆盖该链。
- 未绑定会话不获主体：W5/W5b/identity 用例①④。
- HTTP 控制台：`index.js:1133-1135` → `batchApi.handle(body,{signal})` → `resolveAuth` 回落 `{kind:'owner'}`（`:446-450`），实测 W6。**控制台无法以登记主体身份作业**，字面半句不成立；属源码注释声明的设计（`:1131-1132`「这里保留 owner 控制台入口」），且 owner 提交不可被 owner 审核（`:1027-1029`）。
- 证据边界：本会话是子会话，`sessionAuthFromExecution` 对 `origin==='subagent' || parentSession!==undefined` 直接 403 `ROOT_REQUIRED`（`src/session-link-tools.js:62-84`，N-17），**无法**从子会话调用真实模型工具端到端验证；上述接线结论 = 源码逐行追踪 + 同形状 auth 探针，不声称模型工具端到端实测。

### 判定点 8：恢复语义 —— **通过**

`tmp/s4-review/probe-recovery.mjs`：

```
R1 首次 tracker 写失败  status=503 code=TRACKER_WRITE_FAILED  ledger=0 rows=1 stage=needs-recovery revision=2
R2 补写仍失败            status=503 code=TRACKER_WRITE_FAILED  ledger=0 rows=1 stage=needs-recovery revision=2
R3 故障清除后补写成功    status=200 replayed=true revision=2  ledger=1 rows=1 stage=committed
R4 再次重放              status=200 replayed=true ledger=1 rows=1
   tracker 条目 id=["c916b3cf-4733-45b5-bd66-46f9cde6f81f"]        ← 只写一次
```

`tmp/s4-review/probe-recovery2.mjs`（补写返回 falsy 的分支）：

```
T1 抛错        status=503 code=TRACKER_WRITE_FAILED stage=needs-recovery
T2 返回 false  status=503 code=TRACKER_RETRY_FAILED stage=needs-recovery
T3 返回 true   ok  replayed=true stage=committed
```

代码依据：`src/batch-service.js:801-820`（写失败 → 事务内标 `stage:'needs-recovery'` + `errorCode`，无 status 则补 503）、`:895-903`（补写未确认 → `503 TRACKER_RETRY_FAILED`）、`:1330-1340`（非 code 异常归一 `STORAGE_UNAVAILABLE`）。用例层另有 `test/batch-delivery.test.js` 的「tracker 注入失败 → 503，重放 → 200 replayed=true 且 `listSubmissions` 长度仍 1」。

### 判定点 9：模板一致性 —— **通过**

```
git hash-object agent_team.py                                = 1b90ca3ac806184edf3703726d400ff842c7e595
git hash-object plugin/dsh-agent-team/templates/tracker/agent_team.py = 1b90ca3ac806184edf3703726d400ff842c7e595
SHA-256 两者 = 902E3F55B5FC4F2E391C308B23C7B3237EC41FEAE1AAAE0C826538C0BBD4BEE9
字节数 两者 = 36429
```

与第二轮报告记录值一致 → 本轮未改 tracker。

### 判定点 10：回归风险 —— **通过**

- 唯一索引清单（`src/batch-store.js`）：`batches` PK、`targets` PK`(batch_id,target_id)`、`operations` PK`(action,request_id)`、`attempts` PK + `UNIQUE(workspace_id,operation_id)` + 部分唯一索引 `attempts_one_unsettled`、`reviews` PK + `UNIQUE(batch_id,target_id,seq)` + 部分唯一索引 `reviews_one_approved`（`:171-173`）、`reports` PK + `UNIQUE(batch_id,target_id,submission_id,report_revision)`（`:191`）、`principals` PK `principal_key`。
- 会话唯一绑定：服务层串行成立（identity 用例③ 409；S1-3 撤销后可复用属预期），DB 层**无**唯一索引（N-11）。
- 迁移顺序：`src/batch-store.js:343`（跑 `SCHEMA`）→ `:346`（`PRAGMA table_info(principals)`）→ `:347`（缺列才 `ALTER TABLE … ADD COLUMN session_id`）→ `:348`（`CREATE INDEX IF NOT EXISTS principals_session`）；新建库走同一路径（列已存在→只建索引），幂等。
- 既有库（rc.55 形状）打开后**所有批次动作可用**：`probe-b5-rc55.mjs` CHAIN-1~CHAIN-8 全 200，CHAIN-9 会话解析正常，CHAIN-10 旧主体 `sessionId:null` 不丢数据。
- 残留：N-11（非唯一索引）、N-15（`listReports` 排序）、N-22（迁移用例形状不真实）。

---

## 5. 实测命令与真实输出

环境：Windows / PowerShell，`D:\06_personal\agent-team\plugin\dsh-agent-team`，Node 内置 `node:sqlite`（`sqlite_version=3.53.4`，支持 `ALTER TABLE DROP COLUMN`，用于交叉构造旧库）。

### 5.1 定向用例

```
cd D:\06_personal\agent-team\plugin\dsh-agent-team
node --test test/batch-delivery.test.js test/batch-delivery-identity.test.js test/batch-delivery-bridge.test.js test/batch-store-migration.test.js
```

```
ℹ tests 22
ℹ pass 22
ℹ fail 0
ℹ skipped 0
ℹ duration_ms 2061.0078           （墙钟 ELAPSED_MS=2229，退出码 0）
```

作者 s4 自报（`submissions/s4/evidence/delivery-tests.txt`）：`tests 22 / pass 22 / fail 0 / skipped 0 / duration_ms 2013.616` → 一致。

### 5.2 全量（`npm test` 被 PowerShell ExecutionPolicy 挡，按任务要求用 run-suite）

跑前按任务要求一次性 stash 四项无关改动（跑后已 `git stash pop`）：

```
git stash push -u -m "s4-review-temp-hold-4" -- projects/workbench-v10/mappings.json \
  plugin/dsh-agent-team/src/client.js plugin/dsh-agent-team/lib/client.js plugin/dsh-agent-team/scripts/cockpit-preview.mjs
```

第一轮：

```
node test/run-suite.mjs --all
ℹ tests 1134   ℹ pass 1130   ℹ fail 1   ℹ skipped 3   ℹ duration_ms 53813.8   退出码 1
✖ MIG-01 test/workspace-lifecycle.test.js:417
  ENOTEMPTY: directory not empty, rmdir 'C:\Users\Administrator\AppData\Local\Temp\mig1-a-p59b8m\.agent-team-manager'
```

隔离复跑该文件：

```
node --test test/workspace-lifecycle.test.js
ℹ tests 25   ℹ pass 25   ℹ fail 0   ℹ duration_ms 8691.976
```

→ 判为 Windows 临时目录清理竞态（与本改动无关）。

第二轮（同命令）：

```
node test/run-suite.mjs --all
ℹ tests 1134   ℹ pass 1131   ℹ fail 0   ℹ skipped 3   ℹ duration_ms 52616.0365   退出码 0
✔ __r5_guard__ 真实工作区零写入：写入审计 + 全树指纹双口径复核
  全树指纹 内容变化的文件数 = 0 / 新增 = 0 / 消失 = 0
```

作者 s4 自报（`submissions/s4/evidence/full-suite.txt`）：`1134 / 1131 / 0 / 3 / 52921.5074` → 一致。

### 5.3 探针（`tmp/s4-review/`，均为本轮新写）

| 探针 | 用途 | 结论摘要 |
| --- | --- | --- |
| `probe-b4.mjs` | B-4 原复现 + 保留前缀 + 匿名 auth | 403 `PRINCIPAL_REQUIRED`；`session:`/`owner:` 登记 400；无 `session:unknown` 落库 |
| `probe-bypass.mjs` | 第三条绕过面（撤销复用、跨批次、自述来源、owner 自审） | S1~S4 全部挡住；`verified` 恒 false |
| `probe-report.mjs` | 版本纪律 / 回报隔离 / 汇总措辞 | 409 + `currentSubmissionId`；`REVIEW_CONFLICT`；`owner-registration（未核验）` |
| `probe-b5-rc55.mjs` | B-5 真实旧库 | OPEN-OK + CHAIN-1~11 全通过 |
| `probe-b5-negative.mjs` | B-5 正反对照 | 4ca5051 `no such column: session_id` vs HEAD OPEN-OK |
| `probe-fs.mjs` | 越界 / junction / symlink / 清单哈希 | F1~F11 如 §4 判定点 4 |
| `probe-wiring.mjs` | 生产接线（真实 auth 形状） | W0~W7 如 §4 判定点 7 |
| `probe-report-authz.mjs` | 回报动作的无主体键拒绝 | R-anon / R-null / R-undef 全 403 |
| `probe-recovery.mjs` | 恢复语义（抛错分支） | R1~R4 只写一次 |
| `probe-recovery2.mjs` | 恢复语义（falsy 分支） | `TRACKER_RETRY_FAILED` 503 |
| `batch-store-rc55.mjs` / `batch-store-rc56.mjs` | 由 `git show 82d4b23:` / `4ca5051:` 取出的旧模块 | 用于构造/对照真实旧库 |

### 5.4 工作区复原

全量跑完后套件重写了四项（`src/client.js` 361356 B、`lib/client.js` 512213 B、`mappings.json` 26424 B、`cockpit-preview.mjs` 7424 B），已复原为复核前状态并与基线哈希逐项核对：

```
src/client.js     367412 B  EB2E32022F98F95B3F7A255295D33F9C086E1354F465E0D9EA8AA6CF9C5444A4
lib/client.js     MISSING   （该文件由构建生成，复核前即不在工作区）
mappings.json      16369 B  43931EF7C2292E098B401A09E01977485084977994BDDA041B39CBFFE09A14DD
cockpit-preview.mjs 7411 B  0932D060C33C07D565732B050A0FF649C4331FF8DEE44A24751880551575A0FC
git stash list → 空
```

本轮未 `git commit`、未 `git add`；未修改 `src/`、`test/`、`docs/`、账本。

---

## 6. 三轮差异

| 项目 | 第一轮 | 第二轮 | 第三轮（本轮） |
| --- | --- | --- | --- |
| B-1 | 阻断 | 关闭 | 保持关闭（`batch-delivery.test.js` 相关用例 22/22 全绿） |
| B-2 | 阻断 | 关闭 | 保持关闭 |
| B-3 | 阻断 | 关闭 | 保持关闭 |
| B-4 未绑定会话身份坍缩 | 未发现 | **新阻断** | **关闭**：未绑定会话提交/审核/回报一律 403 `PRINCIPAL_REQUIRED`；`session:`/`owner:` 前缀登记 400；无 `session:unknown` 落库 |
| B-5 旧库升级即崩 | 未发现 | **新阻断** | **关闭**：真实 rc.55 库 OPEN-OK（4ca5051 对照仍复现 `no such column`），旧库九动作全链 200 |
| N-9 来源可自述 | — | 提出 | 残留（`verified` 恒 false，汇总标未核验，不冒认） |
| N-10 主体单会话/无解绑 | — | 提出 | 残留（撤销后会话号可复用，但同会话自审仍 409） |
| N-11 索引非唯一 + 检查在事务外 | — | 提出 | 残留（CHAIN-11 实测 `unique=0`） |
| N-12 409 先于 403 | — | 提出 | 残留（注释声明为有意） |
| N-13 tracker 同 reviewId 无条件 no-op | — | 提出 | 残留（`agent_team.py:390-408`） |
| N-14 junction/symlink 无回归用例 | — | 提出 | **实现已验证**（F6/F8 REJECT），建议补 `test/` 用例 |
| N-15 listReports 排序 | — | 提出 | 残留（不影响功能路径） |
| N-16 回报修订号并发窗口 | — | 提出 | 残留（撞唯一键后归一 409） |
| N-17 子会话 ROOT_REQUIRED | — | 提出 | 残留（本轮接线证据改用同形状 auth 探针） |
| N-18 `!auth` → 常量键 `anonymous` | — | — | **新（不可达）**，与 B-4 同根因，建议一并对齐 `key:null` |
| N-19 项目指挥执行分支变死代码 + 文案不一致 | — | — | **新** |
| N-20 控制台恒 owner，不能以登记主体作业 | — | — | **新**（设计声明；判定点 7 半句不成立） |
| N-21 登记方可伪造独立性（同一人两键） | — | — | **新（模型边界）** |
| N-22 迁移用例形状不真实、不跑批次动作 | — | — | **新（用例质量）** |

---

## 7. 独立性声明

- **会话主体**：本会话 `p04-reviewer-3`，由根会话 `lead` 派发的独立子会话；与实现作者、第一轮复核人、第二轮复核人均为不同会话，未参与 `82d4b23`/`4ca5051`/`3fda88c`/`5cce0b9` 中任何一次实现或答复。
- **身份来源**：`session`（仅会话身份）。本会话没有可用的宿主稳定主体三元组，`identitySource` 在批次链路上无法登记为已核验主体。
- **核验状态**：**未核验**。按契约 §7.1，本报告不声称任何「已核验」结论；本复核自身的独立性由「跨会话 + 独立重写探针 + 独立复算数字」支撑，而非宿主主体证明。
- **证据来源**：源码逐行阅读（`batch-store.js` 652 行、`batch-service.js` 1346 行、`batch-api.js` 198 行、`index.js` 关键段、`session-link-tools.js`、`session-link-runtime.js`、`batch-principal-probe.js`、`bridge.py`、`agent_team.py`）、`tmp/s4-review/` 下 11 个本轮新写探针的真实运行输出、两次全量 + 一次定向 + 一次隔离复跑的 `node --test` 真实输出。
- **能力边界（如实披露）**：本会话为子会话，`sessionAuthFromExecution` 对子会话一律 403 `ROOT_REQUIRED`（`src/session-link-tools.js:62-84`），因此**无法**从本会话直接调用 `batch_task_submit`/`batch_task_review`/`batch_report_target` 模型工具做端到端验证；判定点 7 的接线结论来自「源码追踪 + 与生产 auth 形状等价的探针」，已在上文标注，不作为端到端实测声明。
- **写入范围**：仅新增 `tmp/s4-review/`（探针与旧模块副本）与本报告；未改 `src/`、`test/`、`docs/`、账本，未提交、未推送。
