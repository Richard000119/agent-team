# BT-P0-4 s3 独立复核报告（第二轮）

- 复核对象：`82d4b23`（初始实现）+ `4ca5051`（复核阻断项修复）+ `72c99cd`（s3 答复与账本）
- 契约：`plugin/dsh-agent-team/docs/batch-traceability-contract.md`（冻结版，§7、§7.1）
- 复核会话：`p04-reviewer-2`（由 lead 委派的独立会话，与作者、第一轮复核人、第一轮作者均非同一会话）
- 复核时间：2026-11-29
- 结论：**changes_requested**

## 1. 结论

第一轮的三个阻断项在**作者主张的路径上确实关闭**：B-1 的三个自审入口（同主体键、同会话切权、owner 提交被控制台/指挥槽位自审）实测均已拒；B-2 的回报跨版本混排已按 `submissionId` 隔离；B-3 的「登记主体只在测试可达」在生产形状的接线下已可达（前提是会话持有 session-root 绑定），工具数断言 13→16 与实现一致。

但本轮发现**两个新的阻断问题**，二者都不是"叙事瑕疵"，而是可复现的行为缺陷：

- **B-4（新）**：未持有 session-root 绑定的会话，其身份在生产接线下坍缩为共享常量 `session:unknown`；该字面键又能被 `principal-register` 原样登记（无保留命名空间校验），于是同一个人的第二个未绑定会话可以被判为"另一个主体"，**实测自审返回 200 approved**。这是自审判定的第三条绕过路径（判定点 1 明确要求排查项）。
- **B-5（新）**：`src/batch-store.js` 把 `CREATE INDEX ... ON principals(session_id)` 放在 SCHEMA 数组内（`:175`），而 `ALTER TABLE principals ADD COLUMN session_id` 在其后执行（`:345` 跑 SCHEMA，`:347-348` 才 ALTER）。**既有批次库（`82d4b23` 及之后创建的 `batches.sqlite3`）升级到本提交后 `open()` 直接抛 `no such column: session_id`，整个批次存储不可用。** 已用真实旧形状库复现。

十个判定点：通过 7 项，不通过 3 项（判定点 1、7、10）。

## 2. 阻断问题清单

### B-4 未绑定会话身份坍缩为 `session:unknown`，可被登记成"另一个审核主体"，实测自审 200 approved

**证据（实现）**

- `src/index.js:158-160`（生产接线，模型工具入口）：

  ```js
  const caller=await batchService.resolveCaller(auth.sessionId)
  const result=await batchApi.handle({...input,action},{...call,caller:caller??{kind:'session'}})
  ```

  `resolveCaller` 为 `null` 时（会话没有 session-root 绑定），回退 caller **丢掉了 `auth.sessionId`**。
- `src/batch-service.js:123-133`（主体解析兜底）：

  ```js
  const bound = auth.sessionId ? store.getPrincipalBySession(auth.sessionId) : null
  if (bound) { ... }
  return { key: `session:${auth.sessionId ?? 'unknown'}`, source: 'session', verified: false, sessionId: auth.sessionId ?? null }
  ```

  由于上一步已把 `sessionId` 丢掉，所有未绑定会话都命中 `session:unknown` —— 一个**跨会话共享的常量键**。
- `src/batch-service.js:823`：`const principalKey = identifier(input.principalKey, 200)` —— 登记时不校验保留命名空间，`session:` / `owner:` 前缀可被外部占用；`store.getPrincipalBySession`（`src/batch-store.js:645-646`）与 `grantOf`（`:137-143`）随后会把这个字面键当成正常主体授权。

**复现步骤（本次实跑，非推断）**

1. `node tmp/s3-review/probe-session-unknown-bypass.mjs`（该探针把 `src/index.js:158-160` 的接线与 `:444-448` 的 `resolveAuth` 原样复刻：真 session-root 绑定、`resolveCaller` 真实实现、`{...call,caller:caller??{kind:'session'}}`）。
2. HTTP/控制台登记一名执行人并绑定其指挥会话：`principal-register{principalKey:'user:alice', workspaceId:'ws-a', roles:['executor'], sessionId:'sess-cmd'} → 200`。
3. 控制台再登记字面键：`principal-register{principalKey:'session:unknown', workspaceId:'ws-a', roles:['reviewer']} → 200`（**无任何字段拒绝**）。
4. `user:alice` 从其绑定会话提交：`task-submit via sess-cmd → 200, principalKey=user:alice, sessionId=sess-cmd`。
5. 同一个人的**第二个会话**（无 session-root 绑定，生产上等价于"另开一个窗口"）调 `batch_task_review`：

   ```
   review as sess-alice-second(未绑定) -> 200
   {"identitySource":"session","verified":false,"distinct":true,
    "executorPrincipalKey":"user:alice","reviewerPrincipalKey":"session:unknown"}
   SELF_REVIEW_BYPASS = true
   ```

**为什么这是阻断**

- 契约 §7（自审）："换会话不改变已登记主体键，同一会话切权同样视为同一主体"。第 5 步恰恰是**换会话即换主体**，`independenceOf`（`src/batch-service.js:176-184`）只比 principalKey，`distinct` 判为 true，于是同一人的两个会话构成"执行人 + 审核人"。
- 触发成本是一次普通的控制台主体登记（界面语义是"给某个受信主体授权"，不读者不会意识到 `session:unknown` 是内部保留别名），而登记后**任何**未绑定会话都共享该身份——这既是越权面也是误判面（两个真实不同的人会被判成同一主体而互相拒绝审核，第三探针已观察到）。
- 根因是接线的纯缺陷（丢 `sessionId`），修复极小：`caller:caller??{kind:'session',sessionId:auth.sessionId,cwd:auth.cwd}`；并在 `principal-register` 拒绝 `session:`/`owner:` 前缀、在无绑定且无 `sessionId` 时直接返回 `PRINCIPAL_REQUIRED` 而不是造共享键。

**修复建议（三处，缺一不可）**

1. `src/index.js:159`：回退 caller 必须携带 `auth.sessionId`（否则"会话锚点"在生产入口天然失效）。
2. `src/batch-service.js:823`：`principalKey` 拒绝 `session:`、`owner:` 等内部前缀（400 `INVALID_FIELD`）。
3. `src/batch-service.js:133`：无绑定且 `sessionId` 缺失时不要生成可用主体键，直接按退化条款报 `PRINCIPAL_REQUIRED`。

### B-5 既有批次库升级即崩：索引先于 `ALTER TABLE` 执行

**证据（实现）**

- `src/batch-store.js:175`：`` `CREATE INDEX IF NOT EXISTS principals_session ON principals(session_id)` `` —— 该语句位于 `SCHEMA` 数组内。
- `src/batch-store.js:345`：`for (const statement of SCHEMA) db.exec(statement)`。
- `src/batch-store.js:347-348`：`PRAGMA table_info(principals)` 检测缺列后才 `ALTER TABLE principals ADD COLUMN session_id TEXT`。

既有库（`82d4b23` 形状：`principals` 无 `session_id`、无该索引）里 `CREATE TABLE IF NOT EXISTS principals` 是空操作，紧接着的 `CREATE INDEX ... principals(session_id)` 就会在缺列的表上执行 → SQLite 报 `no such column: session_id`，`open()` 抛出，**所有批次动作随之不可用**（`batch-api` 把无 code 的异常渲染为 503 `STORAGE_UNAVAILABLE`）。

**复现步骤（本次实跑）**

1. `node tmp/s3-review/probe-legacy-migration.mjs`（先用当前 store 建库，再 `DROP INDEX principals_session` + `ALTER TABLE principals DROP COLUMN session_id` 精确回退成 `82d4b23` 形状，然后用当前 HEAD 的 store 重新打开）。
2. 真实输出：

   ```
   LEGACY_SHAPE principals cols = principal_key,label,workspace_id,roles,identity_source,registered_by,revision,revoked_at,revoke_reason,note,created_at,updated_at | index = []
   OPEN_AFTER_UPGRADE FAILED: Error | no such column: session_id
   ```

**为什么这是阻断**

- 这是既有安装的**升级路径**：rc.5x 已经会写 `<controlRoot>/.agent-team-manager/batch-traceability/batches.sqlite3`（`src/batch-store.js:19-21`），任何跑过 P0-4 早期版本的工作区都会命中。
- 本仓库没有 `batches.sqlite3`、也没有任何批次库迁移用例（`test/` 内 `ALTER TABLE`/`table_info` 只出现在 `command-message-legacy.test.js:28-30` 等其它模块），所以作者的测试全部从空库开始，缺陷不会暴露——这恰好说明缺少契约 §5.5/§7 要求的"旧库可继续使用"覆盖。
- 修复：把 `CREATE INDEX ... principals(session_id)` 从 `SCHEMA` 数组移到 `:348` 的 `ALTER TABLE` 之后；并补一条"旧形状库 → 新 store 可用、且按会话解析仍工作"的迁移用例（可对照 `command-message-legacy.test.js`）。

## 3. 非阻断问题清单

- **N-9** 登记来源可被自填成 `host-live-share`：`src/batch-service.js:830` 只做取值归一，不校验调用者是否有资格声称宿主三元组；`independenceVerified` 因 `principalVerified` 无写入方恒为 false（全仓仅 `:111/:115/:129` 三处读），所以不会伪造"已核验"，但汇总会渲染成"host-live-share（未核验）"，来源标签与事实不符。建议登记侧强制写 `owner-registration`，或在标签上标"自述"。
- **N-10** 主体与会话是单列一对一：`src/batch-store.js` 的 `upsertPrincipal` 以 `principal.sessionId ?? existing.sessionId ?? null` 更新，既**无法解绑**，也无法让同一主体绑定两个会话；同一人第二次登记（另一会话）会覆盖前一条，旧会话下次解析回 `session:<id>`。契约"跨会话归一到相同标识"在双会话场景退化为"只能有一个会话生效"，建议改为主体的多会话绑定表。
- **N-11** 会话唯一性是"检查后写入"：`src/batch-service.js:843` 的 `findPrincipalBoundToSession` 在事务外执行，`src/batch-store.js:175` 又只是**非唯一**索引，两个并发的 `principal-register` 可把不同主体绑到同一会话。建议改为 `CREATE UNIQUE INDEX ... ON principals(session_id) WHERE session_id IS NOT NULL`。
- **N-12** 自审判定前置于授权判定：`src/batch-service.js` 的 `taskReview` 先比主体键（409）再 `assertReviewer`（403），未登记调用者在知道 `submissionId` 时可通过状态码差异推断该提交的主体键归属。低敏，但建议对无角色者统一返回 403。
- **N-13** `record_batch_review` 同 `reviewId` 无条件 no-op（`agent_team.py:401-403`），不比对 `decision`/`manifestHash`（第一轮 N-5 保留）。当前 `reviewId` 由批次库生成、重放内容一致，风险低。
- **N-14** 交付面的 junction/symbolic-link 越界**实现正确但没有回归测试**：`src/index.js:63-79` 已做词法 + `realpathSync` 双判并返回真实路径，`:397`/`:430` 也都是已存在文件；但 `test/` 内只有 `ai-draft-backend.test.js:78`、`identity-commit-lock.test.js:109` 覆盖同类场景，批次冻结没有对应用例。建议补一条 junction 指向工作区外的 `task-submit` 拒绝用例。
- **N-15** `listReports` 仍按 `ORDER BY report_revision` 排序（`src/batch-store.js:640-641`），与唯一键 `(batch,target,submission,revision)` 的排序不一致；现有两个调用点都先按 `submissionId` 过滤，暂无人受影响，后续复用易踩。
- **N-16** 回报修订号的并发窗口：`src/batch-service.js:1133-1151` 在事务外算 `latestRevision` 与 `sameVersion`，并发两个更正请求可能撞 `reports` 唯一键后抛出裸 SQLite 错误（未归一为 409/503）。与第一轮 N-6 同类残留。
- **N-17** 子会话无法执行交付动作：`src/session-link-tools.js:62-84` 对 `origin==='subagent'` 或带 `parentSession` 的会话直接 403 `ROOT_REQUIRED`。而 `AGENTS.md` 的编排约定是"Lead/Worker 均为 Commander 的直接子会话"，因此生产上真正干活的 worker 会话**不可能**调用 `batch_task_submit`；交付面实际只能由根会话/指挥会话使用。若这是有意设计，需要在契约或操作手册里写明"交付由根会话代表执行人登记"。

## 4. 判定点逐条结果

| # | 判定点 | 结果 | 依据 |
|---|---|---|---|
| 1 | 自审判定（主体键 / 会话号 / owner 提交保护；是否存在新绕过） | **不通过** | 三条原有路径均关闭且实测：`batch-service.js:1000-1010` 主体键比较返回 409 `SELF_REVIEW_FORBIDDEN`（测试"task-review 同一会话换成指挥槽位仍判自审"）；会话号比较（同一会话切权）同样 409；`assertReviewer`（`:165-173`）已删除 overall-commander 免登记，探针与测试均返回 403 `PRINCIPAL_REQUIRED`；owner 提交落库为 `owner-peer` 且被 `owner-peer × owner` 分支（`:1020` 附近）拒绝。**但存在新的第三条绕过 B-4**（未绑定会话 → `session:unknown` → 登记后自审 200 approved） |
| 2 | 独立性依据（`identitySource` / `verified` 如实标注；登记来源恒未核验） | 通过 | `independenceOf`（`:176-184`）透出 reviewer 的 `source`/`verified`；`principalOf` 只有 `host-live-share && principalVerified===true` 才 true，而 `principalVerified` 在 `src/` 无任何写入方 → 生产恒 false；汇总渲染 `owner-registration（未核验）`（`:1237-1239`）。附 N-9（来源可自述） |
| 3 | 版本纪律（旧版本审核被拒并返回当前 `submissionId`；同版本二次通过冲突） | 通过 | `taskReview` 第 5 步 `latestSubmission` 校验失败时带 `currentSubmissionId`（测试"审核旧提交版本被拒并给出当前版本"）；已通过版本再次通过 → 409 `REVIEW_CONFLICT`（测试"对已通过的提交版本再次通过被拒"，另有 `reviews_one_approved` 部分唯一索引 + `insertReview` 的 `/UNIQUE|constraint/` 归一兜底） |
| 4 | 证据冻结（清单哈希对应落盘字节；保留相对结构后不越出工作区，含 junction/symlink） | 通过 | `index.js:397-408`：`resolveInsideRoot` 返回真实路径 → `destination=join(dir, relativePath(root,source))` 保留相对结构（N-1 已修）→ `copyFileSync` 后**从目的地重新读取**并算哈希，清单哈希 ⇔ 实际落盘字节；`:63-79` 词法 + `realpathSync` 双判，重解析点/符号链接越界一律 400，读失败归一 400。附 N-14（缺回归测试） |
| 5 | 回报（按提交版本隔离；未回报在汇总中列为未回报） | 通过 | `latestReport(batchId,targetId,submissionId)`（`batch-store.js:645-646`，全仓仅两处调用，无遗留两参调用）；`describeDelivery` 还要求 `reportRow.reviewId===current.reviewId`（`:1202-1203`）；`unreportedReason` 四值（`:1215-1221`）；汇总把未回报目标单列（`:1245-1247`）。测试"回报与未回报状态按提交版本隔离"断言 `delivery.report===null`、`unreported=[{ws-a,REPORT_MISSING}]`、新版本首版 `reportRevision===1 && parentReportId===null` |
| 6 | 汇总与关批（固定采纳版本；未核验独立性不暗示已核验） | 通过 | `summaryMarkdown` 逐目标走 `describeDelivery`（只认最新提交版本的审核），独立性依据成对渲染 `${identitySource}（已核验/未核验）`；`batchSummary` 只写盘不自行判"可关批"，写盘失败 503 `SUMMARY_WRITE_FAILED`，返回 `{path,sha256,targetCount,unreported}`（`:1251-1276`，N-8 已修） |
| 7 | 生产接线（模型工具 / HTTP 控制台是否走到登记主体分支；工具数断言） | **不通过** | 工具数：`session-link-integration.test.js` 断言 `registered===16`、`definitions.size===16` 并核对 8 个具名工具，与 `session-link-tools.js` 中 `tool` 非空的 16 项一致（13+3），**通过**。登记主体分支：会话持有 session-root 绑定（`project-commander` 或 `role:<key>`）时实测可达（探针：`submit via sess-cmd → 200, principalKey=user:alice, identitySource=owner-registration`）；**但无绑定会话丢 `sessionId` → 共享键 `session:unknown`（B-4）**，且工人子会话被 `ROOT_REQUIRED` 挡在门外（N-17）。HTTP 控制台入口恒为 `{kind:'owner'}`（`index.js:447`，路由只传 `{signal}`），这是 owner 面的有意设计，不是缺陷 |
| 8 | 恢复语义（`needs-recovery`、同 `requestId` 重放只写一次、补写失败如实 503） | 通过 | `syncTracker` 失败时把 operation 标 `stage:'needs-recovery'` 并写审计、`error.status=503`（`batch-service.js:798-816`）；重放命中 `needs-recovery` 走 `retryTracker`，`write()` 未确认即 503 `TRACKER_RETRY_FAILED`（`:888-896`），成功才回写 `committed`；已 `committed` 的重放直接 `replayed:true` 不再写（`:922-937`）；tracker 侧 `record_batch_submission` 同 `submissionId` 同哈希 no-op、异哈希报错（`agent_team.py:377-383`）。附 N-13 |
| 9 | 模板一致性（`agent_team.py` 与 `templates/tracker/agent_team.py` 逐字节相同） | 通过 | `git hash-object` 两侧同为 `1b90ca3ac806184edf3703726d400ff842c7e595`；SHA-256 同为 `902E3F55B5FC4F2E391C308B23C7B3237EC41FEAE1AAAE0C826538C0BBD4BEE9`，均 36429 字节 |
| 10 | 回归风险（新增唯一索引、会话唯一绑定、`PRAGMA` 迁移；错误码稳定性） | **不通过** | **B-5**：既有库 `open()` 抛 `no such column: session_id`，升级即崩。另：`principals_session` 是非唯一索引（N-11）；错误码面本身稳定（400 `INVALID_FIELD`/403 `PRINCIPAL_REQUIRED`·`PRINCIPAL_ROLE_MISSING`/404 `SUBMISSION_NOT_FOUND`·`REVIEW_NOT_FOUND`/409 `SELF_REVIEW_FORBIDDEN`·`SUBMISSION_STALE`·`REVIEW_CONFLICT`·`SESSION_ALREADY_BOUND`·`REVISION_CONFLICT`·`REPORT_CONFLICT`/503 `TRACKER_UNAVAILABLE`·`TRACKER_RETRY_FAILED`·`EVIDENCE_FREEZE_FAILED`·`SUMMARY_WRITE_FAILED`），无新增裸异常路径 |

## 5. 实测命令与真实输出摘要

所有命令在本机执行，工作目录 `D:\06_personal\agent-team\plugin\dsh-agent-team`。

1. 定向回归

   ```
   node --test test/batch-delivery.test.js test/batch-delivery-identity.test.js test/batch-delivery-bridge.test.js
   ℹ tests 20  ℹ pass 20  ℹ fail 0  ℹ skipped 0  ℹ duration_ms 2011.0188   （墙钟 2179 ms）
   ```

   覆盖：冻结+登记+账本、重放幂等、目标未关联拒绝且不冻结、同主体换会话自审、同会话切指挥槽位自审、owner 提交被控制台/指挥槽位自审拒绝、一会话一主体、旧版本审核被拒并给当前版本、退回后重提可复审、同版本二次通过冲突、撤销后不能提交、跨工作区拒绝、未过审不能回报、回报幂等/冲突/更正修订、汇总固定采纳版本+未回报、tracker 写失败标待恢复、缺端口不外露动作。

2. 全量（按复核要求，先 stash 两处无关未提交改动：`projects/workbench-v10/mappings.json`、`plugin/dsh-agent-team/src/client.js`）

   ```
   node test/run-suite.mjs --all
   ℹ tests 1132  ℹ pass 1129  ℹ fail 0  ℹ skipped 3  ℹ duration_ms 52031.9701   （墙钟 56480 ms）
   ```

   与作者自报的 1132 / 1129 / 0 / 3 完全一致。

3. 归因对照（说明全量绿灯与既有未提交产物无关，且不是我把 WIP 藏起来"制造"的绿灯）

   - 仅 stash 上述两个文件、保留仓库原有未提交构建产物 `plugin/dsh-agent-team/lib/client.js`（SHA-256 `B42EF9D4…B24EEE2B`，518269 字节）时：`1132 tests / 1122 pass / 7 fail / 3 skip / 53392.6488 ms`，7 个失败全部是 client bundle 一致性类用例（`test/command-outcome-client.test.js:491`、`test/model-client.test.js:457`、`test/p0-client.test.js:144`、`test/role-binding-form.test.js:50`、`test/session-picker.test.js:76`、`test/style-lifecycle.test.js:7`、dispatch-form 的同名用例），与 P0-4 改动无关。
   - 再把 `lib/client.js`、`scripts/cockpit-preview.mjs`、`scripts/ui-003-preview.mjs` 一并 stash 后重跑这 7 个文件：`tests 79 / pass 79 / fail 0 / duration_ms 624.67`。
   - 结论：这 7 个失败由仓库既有 WIP 构建产物造成，不计入本次回归。复核结束时两处 stash 已 `git stash pop` 复原（`lib/client.js` 哈希仍为 `B42EF9D4…B24EEE2B`），`git stash list` 为空。

4. 探针（本次新增，全部在 `tmp/s3-review/`，未触碰 `src/`、`test/`、`docs/`、账本）

   - `node tmp/s3-review/probe-production-wiring.mjs`：复刻 `index.js:156-163` 接线。输出要点：`submit via sess-cmd(registered alice) -> 200 {"principalKey":"user:alice","identitySource":"owner-registration"}`；`submit via sess-worker(registered worker, no binding) -> 403 PRINCIPAL_REQUIRED`；登记 `session:unknown` 后 `submit via sess-worker -> 200 {"principalKey":"session:unknown","identitySource":"session"}`，`submit via sess-other-unbound -> 200` 同一键，`{"alias":"session:unknown","otherAlias":"session:unknown","sameIdentity":true}`。
   - `node tmp/s3-review/probe-session-unknown-bypass.mjs`：B-4 的自审 200 approved（输出见 §2.B-4）。
   - `node tmp/s3-review/probe-legacy-migration.mjs`：B-5 的 `OPEN_AFTER_UPGRADE FAILED: Error | no such column: session_id`（输出见 §2.B-5）。

5. 一致性核对

   ```
   git hash-object agent_team.py                                  → 1b90ca3ac806184edf3703726d400ff842c7e595
   git hash-object plugin/dsh-agent-team/templates/tracker/agent_team.py → 1b90ca3ac806184edf3703726d400ff842c7e595
   ```

## 6. 与第一轮报告的差异

**已关闭（第一轮阻断）**

- B-1「自审可绕过」：三条原有路径均关闭——主体键比较、新增的会话号比较（`submissions.session_id`）、以及删掉 overall-commander 免登记。第一轮的两个具体反例（先 `principalKey` 提交再切指挥槽位审核；owner 提交被总指挥会话审核）现在分别返回 409 `SELF_REVIEW_FORBIDDEN` 与 403 `PRINCIPAL_REQUIRED`，我按第一轮的复现步骤重跑过。
- B-2「汇总把未回报算成已交付」：`latestReport` 加 `submissionId` 谓词 + `describeDelivery` 要求回报的 `reviewId` 与当前审核一致 + `parentReportId` 只在同版本内取，实测第二版通过但未回报时 `report===null`、`unreported=[REPORT_MISSING]`。
- B-3「生产未接线 `principalKey`」：**核心已关闭**——`session-link` 注册了 `batch_task_submit`/`batch_task_review`/`batch_report_target` 三个模型工具（13→16，断言与实现一致），会话主体经 `resolveCaller` 走到 `getPrincipalBySession` 解析回登记主体（探针实测 `200 user:alice owner-registration`）。**但有残留**，即 B-4：只有在会话持有 session-root 绑定时才成立，无绑定时身份坍缩成共享键。

**残留（第一轮非阻断仍在）**

- N-5（tracker `record_batch_review` 同 id 无条件 no-op）→ 本轮 N-13，保留。
- N-7（`verified` 只信任注入 auth，生产无写入方）→ 保留且**确认**：`principalVerified` 在 `src/` 无写入方，`host-live-share` 免登记分支实际不可达；本轮把它并入 N-9 的来源标注问题。
- N-2（冻结孤儿目录）→ 仍在（`:394-409` 先 `mkdir` 目的地再复制，失败会留下空目录），影响仅磁盘残留，维持非阻断。

**已修（第一轮非阻断）**

- N-1 覆盘 → 目的地保留源相对路径；N-3 junction 逃逸 → `realpathSync` 双判（实现正确，但缺回归测试，见 N-14）；N-4 重放补写仍 200 → 现在 503 `TRACKER_RETRY_FAILED`；N-6 裸 SQLITE → `insertReview` 归一 409 `REVIEW_CONFLICT`（回报侧的同类窗口仍在，见 N-16）；N-8 `writeSummary` → 返回 `{path,sha256}`。

**新发现（本轮）**

- **B-4** 未绑定会话身份坍缩 `session:unknown` + 保留命名空间可登记 → 自审 200 approved。
- **B-5** 既有批次库升级即崩（索引先于 `ALTER TABLE`）。
- N-9 ~ N-17（来源自述、单体单会话、会话唯一性竞态、状态码顺序泄露、回报并发窗口、bundle 之外的 junction 覆盖缺口、子会话不可交付）。

## 7. 独立性声明

- **复核主体**：本次复核由 lead 委派的独立会话 `p04-reviewer-2` 执行。我既不是本次改动的作者，也不是第一轮复核人；本轮所有判定基于当前工作区 `72c99cd` 的代码逐行阅读、本机真实测试运行与三个自建探针，未参考作者对结论的表述来替代验证。
- **身份来源**：本会话是子会话（带 `parentSession`），按 `plugin/dsh-agent-team/src/session-link-tools.js:62-84` 会被判定为 `ROOT_REQUIRED`，因此我**没有**（也不能）通过模型工具入口提交或审核任何批次记录；我未执行 `principal-register`，未出现在被审对象的 `submissions`/`reviews`/`reports` 任何一行中，与作者、执行人、审核人不存在共用主体键。
- **核验状态**：`verified = false`（未核验）。按契约 §7.1，本次复核属于"仅会话身份"层面的独立复核，其独立性依据是会话隔离与作者自审禁令，而非宿主的 LiveShare 三元组核验。若要以"已核验"级独立性关批，需要由宿主侧提供可核验的三元组并在 `independenceBasis` 中标注 `host-live-share（已核验）`——当前实现无此写入方。
- **改动边界**：本轮只新增了 `tmp/s3-review/` 下三个探针脚本与本报告；`plugin/dsh-agent-team/src`、`test`、`docs`、`agent_team.py`、模板与账本均未修改（`git status` 中这些路径无本轮改动；仓库原有的 `plugin/dsh-agent-team/src/client.js` 等 WIP 未被触碰，复核期间临时 stash 的两处无关改动已 `git stash pop` 恢复，`lib/client.js` 哈希与复核前一致）。
