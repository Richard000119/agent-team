# BT-P1-01 独立审核记录

- 任务：BT-P1-01「批次可追踪性 P1：共享看板、产物索引与角色提示」
- 审核者：`p1-independent-reviewer`（独立审核会话 `p1-reviewer`，未参与实现）
- 被审对象：`codex/p1-board-index` 分支 HEAD `2e25af3`（`feat(agent-team): BT-P1-01 批次看板、产物索引与角色提示`，2026-11-29 01:43:50，13 files changed, 1779 insertions(+), 74 deletions(-)）
- 审核时间：2026-11-29
- 审核方式：git 事实实测 + 亲自执行定向与全量测试 + 只读源码反驳 + 构建产物一致性核验（未修改任何被 git 跟踪的文件，未 --amend/新建提交/推送）
- **结论：approved（通过）**，附 3 项不阻断的观察项与顺延项，见 §4、§6。

---

## 1 实际执行的命令与输出摘要

### 1.1 git 事实（验收④）

```
$ git branch --show-current
codex/p1-board-index

$ git rev-parse --short HEAD
2e25af3

$ git merge-base --is-ancestor 2c8730b 2e25af3
is-ancestor exit: 0

$ git merge-base 2c8730b 2e25af3
2c8730b7dd3f69fb980f339356042e60fa542927

$ git rev-list --count 2c8730b..2e25af3
3

$ git log -1 --format='%h %s' 2c8730b
2c8730b docs(agent-team): BT-P0-4 第三轮复核通过并结项

$ git show --stat --oneline 2e25af3
plugin/dsh-agent-team/lib/client.js              | 392 +++++++++++++++++++--
plugin/dsh-agent-team/scripts/client-bundle.mjs  |  14 +-
plugin/dsh-agent-team/src/batch-api.js           |  15 +
plugin/dsh-agent-team/src/batch-draft.js         | 120 +++++++
plugin/dsh-agent-team/src/batch-service.js       | 259 ++++++++++++++
plugin/dsh-agent-team/src/batch-store.js         |   4 +
plugin/dsh-agent-team/src/client.js              | 272 ++++++++++++--
plugin/dsh-agent-team/test/batch-board-guide.test.js | 276 +++++++++++++++
plugin/dsh-agent-team/test/batch-board.test.js   | 353 +++++++++++++++++++++
plugin/dsh-agent-team/test/batch-draft.test.js   | 142 +++++++++
plugin/dsh-agent-team/test/dispatch-form-client.test.js |   2 +-
plugin/dsh-agent-team/test/role-binding-form.test.js    |   2 +-
plugin/dsh-agent-team/test/session-picker.test.js       |   2 +-
```
`2c8730b`（P0-4 结项提交）是 `2e25af3` 的祖先，且工作分支就是 `codex/p1-board-index`。④成立。

### 1.2 定向测试（亲自执行，未用 npm test）

```
$ cd plugin/dsh-agent-team
$ node --test test/batch-board.test.js test/batch-board-guide.test.js test/batch-draft.test.js \
    test/batch-delivery.test.js test/batch-contract-parity.test.js
ℹ tests 61
ℹ suites 0
ℹ pass 61
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 2462.6311
exit=0
```
与 p1-tests.log 中记录的 `tests 61 / pass 61 / fail 0` 一致。

### 1.3 全量测试（`npm test` 的实际映射）

`plugin/dsh-agent-team/package.json` 的 `"test": "node test/run-suite.mjs --all"`，因此用等价命令直接执行（规避 PowerShell 对 `npm.ps1` 的执行策略拦截；五个验收项同样取证）：

```
$ node test/run-suite.mjs --all
ℹ tests 1178
ℹ suites 0
ℹ pass 1175
ℹ fail 0
ℹ cancelled 0
ℹ skipped 3
ℹ todo 0
ℹ duration_ms 54774.3741
exit=0
```
3 个 skip 均为环境门控的既有用例，与本批无关：
```
﹣ released Cordis Gateway passes only the peer principal into the registered probe # set AGENT_TEAM_TYPERT_TEST_ROOT to an isolated installation of the production Typert SDK
﹣ p0-read reaches the real store and reports the registered binding # set WORKBENCH_WORKSPACE_ID to run against this installation
﹣ installed host smoke requires the plugin to be installed in the profile # legacy installed-package smoke: explicitly set TEAM_TEST_INSTALLED_HOST=1; not rc2 H evidence
```
套件自带写入审计（`__r5_guard__`「真实工作区零写入」）通过，全树指纹仅有我自己的临时日志 `tmp\p1-review-full-suite.log` 一项、且不在套件可写范围内 —— 说明本次全量跑动没有污染被跟踪的账本。**`projects/workbench-v10/mappings.json` 在跑前跑后均不在 `git status` 脏列表内，本次无需 revert，也不存在 T2-06 假失败。**

### 1.4 构建产物与源码同源（支撑 §5 夹带判断）

```
$ node -e "import('./scripts/client-bundle.mjs').then(m=>{const fs=require('fs');const b=m.clientBundle();const t=fs.readFileSync('lib/client.js','utf8');console.log('bundle_len',b.length,'lib_len',t.length,'equal',b===t);})"
bundle_len 493568 lib_len 493568 equal true
```
即 `lib/client.js` 与由 `src/*` 重新拼出的 bundle 逐字节相同 —— 提交里 `lib/client.js` 的 357 行新增全部是 `src/client.js` 237 行新增的构建投影，不含手工夹带。

---

## 2 逐条验收判定

| # | 验收标准 | 判定 | 实测依据 |
|---|---|---|---|
| ① | 从项目行可打开任务、产物与审核，研发板按任务 ID 引用 | **通过（含限制，见 §4-O1）** | `src/batch-service.js:1371` `taskId: association?.result?.taskRef?.taskId ?? null`（引用接单结果本身，不自行拼号）；`src/client.js:1300` 渲染 `账本任务 ${target.taskId}` 按钮、`:1315` 「打开任务详情」；标签页接线 `src/client.js:3467`（`['batches','批次看板']`，含左右方向键切换）与 `:3468` `h(BatchBoard,{... onOpenTask: taskId => open('task',{taskId}), onViewArtifact: path => viewArtifact(path)})`，外层 `SafePane` 兜错。产物/审核在行内展开：`:1314` 「产物与审核记录」→ `batch-artifacts`（清单含 path/sha256/size、reviews、reports），`:1307`/`:1284` 「阅读回报」→ `onViewArtifact(report.reportPath)`。后端侧 `batch-board` / `batch-artifacts` 由 `test/batch-board.test.js`（15 例，含项目指挥裁剪、403/404、INVALID_FIELD）与 `test/batch-board-guide.test.js:261-275`（taskRef+guide 同时返回）覆盖。 |
| ② | 多行草稿按原格式保留，解析失败保稿并显示一次错误 | **通过** | `src/batch-draft.js:13` `const HEADER = /^###[ \t]+(\S+)[ \t]*\r?$/`（认 CRLF 标题而又不吞掉正文的 `\r`）；`:61` `draft.split('\n')` 保留行尾 `\r`；`:88-92` 只裁分段首尾空行，正文 `body.join('\n')` 逐字节保留；`:111-115` `applyBatchDraftResult` 失败分支 `return { text, error: batchDraftText(result?.error), blocks: state?.blocks ?? null }`（原文不动、错误是单条字符串而非数组）。UI 侧 `src/client.js:1346` textarea 值即原文、`:1347` 单点渲染 `draft.error`（`role="alert"`，全组件只有这一处渲染草稿错误）。用例 `test/batch-draft.test.js:48-57`（`\r\n` + 行尾空格 + 段内空行逐字节断言）、`:101-108`（失败保稿）、`:124-133`（成功后失败仍只一条错误）。 |
| ③ | 派生状态汇总来自各权威来源，不在展示层另算一套 | **通过（含 1 项观察，见 §4-O3）** | 后端唯一推断点在 `src/batch-service.js:1242 guideFor()`，输入是 `describeDelivery()`（:1202）、`store.listAttempts`、`store.getAssociation` 的真实记录；`batchBoard`(:1340) 一次性汇总 `dispatch/association/delivery/unreportedReason/guide`，`batchList`(:1318) 的 `targetCount/visibleTargetCount` 也由服务端统计（:1415）。前端 `src/client.js:1188-1191` 只有四张中文标签表，`:1288-1316` 仅读取 `target.delivery.* / target.guide.* / target.unreportedReason / target.taskId`，没有第二套状态机；`client.js` 中交付态字面量只用于决定「通过/要求修改」文案（`:1282`、`:1304`、`:1306`）。guideFor 分支经 `test/batch-board-guide.test.js` 逐状态断言（未派发/已接单未提交/待审核/要求修改/通过未回报/已回报/unknown/批次关闭）。 |
| ④ | 代码落在 `codex/p1-board-index`，基线包含 P0-4 合并提交 `2c8730b` | **通过** | §1.1：当前分支 `codex/p1-board-index`，`git merge-base --is-ancestor 2c8730b 2e25af3` 退出码 0，merge-base 即 `2c8730b7dd3…`，`2c8730b..2e25af3` 之间 3 个提交（`a38aa51`、`e96d4d4` chore(release)、本提交）。 |
| ⑤ | `npm test` 全绿 | **通过** | §1.3：`npm test` ≡ `node test/run-suite.mjs --all`，实测 1178 tests / 1175 pass / 0 fail / 3 skipped（环境门控）/ exit 0 / 54774ms；定向 61/61 见 §1.2。数字与 delivery.md、git-facts.txt、full-suite.log 自述一致，无夸大。 |

---

## 3 反驳性抽查（不是只读交付说明）

- **CRLF 与逐字节**：直接读 `batch-draft.js` 全文（120 行）逐行确认无 `trim()` 作用于正文、无换行归一化；`headerOf()` 用 `^###` 前缀判定 + `HEADER` 抓编号，CRLF 草稿不会整份解析失败。`knownTargetIds` 语义（`null` 不校验范围）有专门断言（`test/batch-draft.test.js:89-92`）。
- **模板来源**：`batchDraftTemplate()` 的正文来自 `row.template`（后端 guide 提供的正文）或占位文案，前端不另写话术；`fillTemplate()`(`:1246`) 直接用 `board.targets`。
- **错误只一条**：`draft.error` 为字符串字段；`saveDraft`→`nextBatchDraft` 清空错误，`parseDraft`→`applyBatchDraftResult` 写入唯一错误。存在「成功后失败仍只一条」的用例，非口头承诺。
- **能否真打开任务**：`open()`(`:3040`) → `setDrawer({type,...details})`；任务抽屉 `:3345` `const task = tasks.find(item => item.id === drawer.taskId)`，`tasks = array(project?.tasks)`(`:2853`) 是**当前选中项目**的快照。同项目目标可打开；跨项目/跨工作区目标号会落到 `任务已不可用`（§4-O1）。
- **能否真读回报**：`viewArtifact(path)`(`:3112-3116`) 以 `slug: project.slug` 请求 `artifact`，并且 `if (!writable()) return` 会拦掉只读工作区（既有行为，非本批引入）。
- **契约对齐**：`plugin/dsh-agent-team/docs/batch-traceability-contract.md` §3（各证据维度可查看、界面可给操作提示）、§4（`batch-get`/`batch-reconcile` 只读语义、unknown 只查证不重投）、§6（`artifacts/<task-id>/submissions/<submission-id>/{deliverables,evidence,review}`）逐条对上实现；`guideFor` 的 unknown 分支（`batch-service.js:1260`）明确点名 `operationId` 要求原请求查证，与 §4 一致。
- **API 面**：`src/batch-api.js` 只新增三个只读动作的字段白名单与校验（`batch-board`/`batch-artifacts`/`batch-list`），空串→`INVALID_FIELD`，未放宽既有写动作；`src/batch-store.js` 仅新增 `listBatches()`（`ORDER BY created_at DESC, batch_id DESC`），无 schema 迁移。
- **bundle 卫生**：`scripts/client-bundle.mjs` 拼接 `src/batch-draft.js`、剥 7 个 `export`，并新增 `Unsupported batch draft dependency` 泄漏校验；`lib/client.js` 与重新拼出的产物逐字节相同（§1.4）。

---

## 4 发现的问题（均不阻断本批）

**O1（P2，功能限制）「打开任务/阅读回报」依赖当前项目快照与 slug。**
- 事实：`src/client.js:3468` 只把 `taskId` 交给 `open('task')`，而任务抽屉在 `:3345` 用 `tasks = array(project?.tasks)`(`:2853`) 解析；`viewArtifact`(`:3114-3115`) 固定用 `slug: project.slug` 读取产物。
- 影响：同一项目内（目标工作区＝当前项目）正常；全批视角下看别的工作区的行时，任务号会显示「任务已不可用」，回报路径也会按当前项目 slug 解析。契约 §3 要求「每个证据维度仍可查看」，此路径下会退化。
- 建议：`batch-board`/`batch-artifacts` 已带 `target.workspaceId` 与 `association.taskRef`，后续把目标项目标识一并下发，前端按目标切换项目/工作区后再打开；或在只读场景给出「切换到目标工作区」的显式入口。列入顺延项。

**O2（P3，词汇漂移）`guideFor` 与标签表含永不命中的状态。**
- `batch-service.js:1265` 判断 `dispatch.status === 'reserved' || 'dispatching'`、`:1270` 判断 `['pending','rejected','failed']`，但 attempt 状态实际只会是 `reserved|dispatched|accepted|rejected|unknown`（`batch-store.js:328` `UNSETTLED_ATTEMPT_STATUSES`、`batch-service.js:317`/`:341`/`:491-503`），`dispatching`、`failed` 在 `src/batch-service.js`、`src/batch-store.js` 中从未被写入；`src/client.js:1189` 相应地保留了 `dispatching:'下发中'`、`failed:'失败'` 两条死标签。
- 判定：防御性分支，不影响正确性；建议后续按 §3 词汇收敛，避免歧义。不阻断。

**O3（P3，展示层聚合）「待决定」是前端现算的计数。**
- `src/client.js:1324` `rows.filter(row => row.unreportedReason === 'REPORT_MISSING' || row.delivery?.state === 'changes_requested').length`。
- 判定：只对服务端已给的 `unreportedReason`/`delivery.state` 做计数，不产生新的状态判定，可接受；但它是唯一一处前端聚合口径，若后端新增「待决定」类别会漂移。建议后续由 `batch-board` 直接返回该计数（或干脆去掉）。不阻断。

**O4（P3，覆盖缺口）`guideFor` 3 个分支无用例。**
- 有 8 个状态分支被 `test/batch-board-guide.test.js` 断言，`reserved`（已预留未下发）、`accepted` 但未接单（已到达未接单 → `batch-accept-target`）、接单意图未落定（→ `batch-accept-reconcile`）三个分支无用例覆盖（可经 `store.insertAttempt` 构造，未知分支已有先例 `:159-164`）。建议补齐，避免提示文案改坏无人发现。

**O5（P3，放置约定）本审核记录位置与契约 §6 的差异。**
- 按任务书要求写入 `submissions/s1/evidence/review-record.md`；契约 §6 的规范位置是 `submissions/<id>/review/`（本批 s1 下尚无 `review/` 目录）。建议后续审核记录统一落 `review/`，或在契约中明确 evidence/review 的分工。不阻断。

---

## 5 关于「提交夹带无关改动」的判断：可接受，不构成打回

事实（实测，非交付说明转述）：
- 提交 body 已主动披露同源落盘的「指挥台介入卡片视觉调整（atw-chain-*）」。
- 量化：`src/client.js` 本次 +237/−35，按 hunk 拆分为 P1 相关 +185（`@@ -5` import 1 行、`@@ -1160` BatchBoard 181 行、`@@ -3261` 标签页接线 3 行）与视觉调整 +52/−32（`MANAGER_CSS` +6/−2、`MODEL_CSS` +15/−9、`COCKPIT_CSS` +2/−2 与 +1/−1、介入卡片结构 `@@ -961` +28/−18）；`lib/client.js` +357/−35 全部是 bundle 投影。
- 视觉改动自身自洽：CSS 与标记同批（`src/client.js:268` 定义 `.atw-chain-hero/.atw-chain-title/...`，`:975-1000` 使用同名类），不是半成品死代码。
- 强制同源的客观原因：`clientBundle()` 输出与 `lib/client.js` 逐字节相同（§1.4），且套件内存在断言构建产物与仓库产物一致的用例；只要提交 `src/client.js`，工作树里已存在的介入卡片改动就必然一并进 `lib/client.js`。另选方案是回退这段既有工作树成果，代价更大且与 P1 无关。

理由与结论：改动**已披露、可解释、有构建约束支撑、全量 1178 用例无回归**，且属视觉层（无账本/状态语义），不污染 P1 的可审性。判定为**可接受，不构成必须打回的问题**。但要求：① 后续同类「顺带落盘」必须在交付说明里列出改动清单与理由（本批 body 做到了，delivery.md 未单列，建议补一段）；② 视觉调整应由其归属任务补一次独立验收，避免长期游离在任务账本之外。

---

## 6 顺延项（继承实现者自述 + 本审核新增）

实现者已列：产物正文预览/行级 diff、模板可配置化、研发板批次徽标、unknown 交互式查证按钮。
本审核补充：
1. O1 跨项目/跨工作区打开任务与阅读回报（下发目标项目标识或提供切换入口）。
2. O2 attempt 状态词汇收敛（去掉 `dispatching`/`failed` 死分支与死标签）。
3. O3 「待决定」计数改由服务端返回或移除。
4. O4 补 `reserved`、已到达未接单、接单意图未落定三个 guide 分支用例。
5. O5 审核记录放置约定（`review/`）在契约中明确。
6. 介入卡片视觉调整补独立验收记录（见 §5）。

---

## 7 结论

五条验收标准逐条实测通过：④ 由 git 谱系证实，⑤ 由本人亲自执行定向 61/61 与全量 1178/1175/0/3 证实，①②③ 由源码逐行反驳 + 用例断言证实，证据与自述数字一致。提交夹带的指挥台视觉调整已披露、有构建同源约束、无回归，判定可接受。**结论：approved。** 上述 O1–O5 与顺延项不阻断本批，转入后续任务跟踪。
