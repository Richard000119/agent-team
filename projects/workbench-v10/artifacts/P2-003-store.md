# P2-003 · SQLite 关联扩展库与四张核心表（Assignment / Attempt / Submission / Review）

- 任务：P2-003（团队任务 t3，attempt 1，`attempt_id=76e1558b-b24a-4206-bede-aeaa05ab7921`）
- 执行：eng-dev，2026-11-23 18:10 ~ 18:35 (+08:00)
- 结论：**通过**。新增 1 个模块 + 1 个测试文件，19/19 测试通过、连跑两次结果一致；不接线宿主、不写旧账本、不碰既有两个 SQLite 库。
- 证据命令：`cd plugin/dsh-agent-team && node --test test/relation-store.test.js`

---

## 0. 先回答 Captain 的 5 条约束

| # | 约束 | 落实情况 | 证据 |
| --- | --- | --- | --- |
| 1 | 四张表必须带 `missionId`，任务侧逻辑键 `(missionId, taskId)`，单纯 taskId 不得跨 mission 唯一 | **已落实**。所有表都有 `mission_id`；`assignment` 外键指向 `mission_task(mission_id, task_id)` 复合主键（`WITHOUT ROWID`）；`attempt` 同样以复合外键指向它；`validateParents()` 在每次写入时额外校验 `(missionId, taskId)` 与父对象一致，不一致返回 `REFERENCE_SCOPE_MISMATCH`(409) | 测试「约束1：两个不同 mission 下同名 taskId 可各自独立建 Assignment/Attempt，互不冲突」：同一 `T-001` 在两个 mission 下各走完整四段链路，ID 互不相同、各自 `list` 只看得到自己、`counts.attempt=2`；跨 mission 串号被 409 拒绝 |
| 2 | projectId/missionId 复用 P2-002，不得另造第五套键 | **已落实**。`createMappingResolver(mapping)` 只从 P2-002 的 `mappings.json` 建立查表；写入前 `requireMission()`，未登记身份一律 `MISSION_NOT_IN_MAPPING`(409)。本模块**不生成任何** projectId/missionId | 测试「约束2：missionId 必须来自 P2-002 映射，凭空身份被拒绝」：fixture 用 `project-identity.js` 的 `uuidv5/deriveMissionIdForUnregisteredMission` 派生，伪造 id 被 409；`createMappingResolver(null)` → `MAPPING_REQUIRED` |
| 3 | 新库放独立路径，不与 p0.sqlite3 / dispatch.sqlite3 同库、不改它们，不写任何 `projects/**/{project.json,tasks.json,goal.md,events.jsonl}` | **已落实**。默认 `projects/workbench-v10/data/relations.sqlite3`；`guardDbPath()` 三重拒绝：禁止 `p0.sqlite3`/`dispatch.sqlite3`、禁止 4 个账本文件名、禁止 `projects/workbench-v10/data/` 之外的任何路径 | 测试「独立库：默认路径在 data/ 下…旧账本名一律拒绝」（6 类非法路径全部 403 且**不产生文件**）；测试「不写旧账本…sha256 与字节数不变」 |
| 4 | 先实测运行时能不能开 SQLite 建表，不能就停下来报告 | **实测可用，因此继续**。`node v24.17.0`（`C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\.desktop-bin\node.cmd`）内置 `node:sqlite`（SQLite 3.53.0）：`:memory:` 与文件库均成功；`PRAGMA journal_mode=WAL` 返回 `wal` 且落盘出现 `-wal`/`-shm`；`PRAGMA foreign_keys=ON` 生效（违例抛 `ERR_SQLITE_ERROR`）；损坏文件被识别为 `file is not a database` | 见 §6.1「环境事实实测」。**但**该 runtime 的行为与标准 SQLite 有 3 处差异，已在 §6.2 显式记录，代码已做兼容 |
| 5 | 不动历史失败的 3 个测试，不改 client.js / lib/build.mjs，不接入 src/index.js | **已落实**。改动只新增 `src/relation-store.js` 与 `test/relation-store.test.js`；`src/index.js` 零改动（本阶段不接宿主） | `git status` 中我新增的只有这两个未跟踪文件；`index.js/management.js/manager-store.js` 的 M 状态来自**另一位并发执行者**（见 §7.2） |

---

## 1. 产出清单

| 文件 | 说明 |
| --- | --- |
| `plugin/dsh-agent-team/src/relation-store.js` | 关系库实现（新增，约 1300 行；仅用 `node:sqlite` + `node:crypto` + `node:fs` + `node:path`，无第三方依赖，无需安装） |
| `plugin/dsh-agent-team/test/relation-store.test.js` | 19 条用例（新增）；全部在 `os.tmpdir()` 的临时根目录内运行 |
| `projects/workbench-v10/artifacts/P2-003-store.md` | 本报告 |
| `projects/workbench-v10/reports/p2-003-ledger-check.txt`、`p2-003-ledger-diff.txt` | 本任务结束时对旧账本的复核快照与差异（见 §7.1） |

**未新增数据库文件到仓库**：测试全部写入临时目录并在结束时清理；`projects/workbench-v10/data/` 目录由使用方首次 `createRelationStore()` 时创建。

## 2. 表结构（`PRAGMA user_version = 1`）

公共列（四张表都有）：`revision INTEGER`、`created_at`、`updated_at`、`source`、`data_version`、`request_id`（唯一索引，NULL 不冲突）、`status`、`payload`（canonical JSON，承载契约字段）。

| 表 | 主键 | 契约字段（payload） | 外键（声明 + 写入时复核） |
| --- | --- | --- | --- |
| `assignment` | `assignment_id` | assignmentId, missionId, taskId, roleId, executorRef{kind,sessionId?,label?,controllable}, assignmentStatus, note? | `(mission_id, task_id) → mission_task(mission_id, task_id)` |
| `attempt` | `attempt_id` | attemptId, missionId, taskId, assignmentId, planVersionId, sessionRef, executionStatus, modelRoute（可为 null 且必须带 unknownReason）, previousAttemptId | `(mission_id, task_id) → mission_task`；`assignment_id → assignment`；`previous_attempt_id → attempt` |
| `submission` | `submission_id` | submissionId, missionId, attemptId, artifactRefs[], verificationEvidence[], summary, submittedBy, submissionStatus, supersedesId | `attempt_id → attempt`；`supersedes_id → submission` |
| `review` | `review_id` | reviewId, missionId, submissionId, reviewerRef, verdict, findings[] | `submission_id → submission` |
| `mission_task` | `(mission_id, task_id)` 复合主键，`WITHOUT ROWID` | — | 任务侧身份表；保证「任务身份含 mission 范围」 |

设计要点：

1. **复合外键**：`attempt` 早期版本只写 `FOREIGN KEY (task_id) REFERENCES mission_task(task_id)`，实测立刻报 `foreign key mismatch - "attempt" referencing "mission_task"`（父表复合主键、子表只覆盖一列）。已修正为复合声明，并新增**打开即校验**：建表后执行 `PRAGMA foreign_key_check`，若外键不一致直接抛 `SCHEMA_INVALID`，避免把错误延迟到首次写入才以裸 `SQLITE_ERROR` 暴露。
2. **外键声明 + 代码复核双保险**：SQLite 只有在连接设了 `PRAGMA foreign_keys=ON` 才真正执行外键，所以每次写入另有 `validateParents()` 独立读父表核对（并用临时事务句柄读己方未提交数据）。
3. **不可变字段**：`planVersionId`/`assignmentId`/`attemptId`/`supersedesId`/`reviewerRef` 等一律拒绝就地修改（`FIELD_IMMUTABLE`），换计划/换人/返工只能新增行。

## 3. 接口

```js
createRelationStore({ root, dbPath?, resolver, now?, corruptStamp?, backupCorrupt? }) → store
store.linkTask(missionId, taskId)      // 显式登记任务键（create('assignment') 会自动登记）
store.create(kind, input)              // → { created, record, idempotent }
store.get(kind, id)                    // → record；不存在 → NOT_FOUND(404)
store.getByRequestId(kind, requestId)  // → record|null
store.list(kind, filter)               // 必须带 missionId（或显式 all:true）→ FILTER_REQUIRED
store.update(kind, id, { expectedRevision, patch })  // → { record, previousRevision }
store.counts() / store.inspect() / store.probe() / store.journalMode()
store.recoverCorrupt()                 // T2-13：先备份再重建
store.close()
```

record 形态：`{ kind, id, revision, status, createdAt, updatedAt, source, dataVersion, requestId, missionId, …关联 id…, payload }`。

错误码一览（都带 `status`，便于未来路由层 1:1 映射）：

| code | status | 触发 |
| --- | --- | --- |
| `PATH_FORBIDDEN` | 403 | 库路径落在白名单外 / 是既有库 / 是账本名 / 是符号链接 |
| `MAPPING_REQUIRED` / `MISSION_NOT_IN_MAPPING` | 409 | 没给 P2-002 映射 / missionId 未登记 |
| `REQUEST_ID_CONFLICT` | 409 | 同一 requestId 不同载荷（T2-14）——且**零新记录** |
| `REVISION_CONFLICT` | 409 | `expectedRevision` 与当前不一致，附 `currentRevision`（T2-05） |
| `EXPECTED_REVISION_REQUIRED` | 400 | update 未带 expectedRevision |
| `FIELD_IMMUTABLE` / `STATUS_TRANSITION_INVALID` / `STATUS_INVALID` | 400/409 | 身份字段就地改写 / 终态回退 / 非法状态值 |
| `TASK_NOT_LINKED` / `PARENT_NOT_FOUND` / `REFERENCE_SCOPE_MISMATCH` | 409 | 任务键未登记 / 父对象不存在 / 跨 mission 或跨任务串号 |
| `SUPERSEDE_INVALID_STATUS` | 409 | 替代一个终态提交 |
| `REVIEWER_IS_SUBMITTER` | 403 | 审核者 = 提交者（V09-02 §1.9） |
| `FINDINGS_REQUIRED` | 400 | rejected/pending 却不给 findings |
| `STORE_CORRUPT` | 503 | 库损坏：读取降级 + 报错（不静默重建） |
| `STORE_CORRUPT_BACKUP_FAILED` | 409 | 损坏库备份失败 → 拒绝写入 |
| `SCHEMA_INVALID` / `SCHEMA_UNSUPPORTED` / `WAL_UNAVAILABLE` | 503 | 外键不一致 / 版本不识别 / WAL 打不开 |
| `STORE_WRITE_LOST` | 503 | 写入后读不到自己的行（防止静默丢数据） |

## 4. 验收对照（V09-04 用例 → 实现 → 测试）

| 用例 | 实现 | 测试名 |
| --- | --- | --- |
| T2-03 重复请求不产生重复指派 | 同 requestId + 同载荷 → 返回首次记录（`created:false, idempotent:true`） | 「T2-03/T2-04：同一 requestId + 同载荷只产生 1 条记录…」 |
| T2-04 重复请求不产生重复尝试 | 同上，attempt 维度 | 同上（延续段） |
| T2-05 并发修改报冲突 | `UPDATE … WHERE revision = expectedRevision` + 事务内先读校验；冲突返回 `currentRevision` | 「T2-05：update 必须带 expectedRevision…」 |
| T2-08 计划已修改，旧执行仍引用原版本 | `planVersionId` 不可变；重试新建 Attempt 并 `previousAttemptId` 回指 | 「T2-08：改计划后新 Attempt 引用新 planVersionId…版本数=2」 |
| T2-09 换人保留历史归属 | 新 Assignment + 旧 `superseded`，旧 Attempt 的 `assignmentId` 不变 | 「T2-09：换人 → 新 Assignment…」 |
| T3-06 退回后新提交 | 新 Submission + `supersedesId` 回指，旧行 `superseded` 保留 | 「T3-06：退回 → 新 Submission…」 |
| T2-13 损坏文件不被静默覆盖 | 打开即识别损坏 → `STORE_CORRUPT`；写入前 `*.corrupt-<时间戳>` 备份并校验字节数；备份失败 409 | 「T2-13」三条（打开期损坏 / 备份失败 / 连接存续期外部损坏） |
| T2-14 幂等键冲突 | 同 requestId 不同载荷 → 409，`counts()` 前后完全相等 | 「T2-14：同一 requestId 不同载荷 → 409 且不产生任何新记录」 |
| T2-12 重启后可恢复 | 文件库 + WAL checkpoint；句柄重开后按 requestId 读回（本任务不验宿主重启，见 §8） | 由「创建与读取」「可重复运行」间接覆盖 |

## 5. 测试结果（实测，非估计）

```
cd plugin/dsh-agent-team
node --test test/relation-store.test.js     → tests 19 / pass 19 / fail 0   (连跑两次均 19/19)
```

19 条用例清单：

1. 独立库：默认路径在 data/ 下，绝不使用 p0.sqlite3 / dispatch.sqlite3，旧账本名一律拒绝
2. WAL 实际生效（实测 journal_mode，不是声明）
3. 四张表 + mission_task + requestId 唯一索引 + revision/createdAt/updatedAt/source/dataVersion 列齐备
4. 约束1：两个不同 mission 下同名 taskId 可各自独立建 Assignment/Attempt，互不冲突
5. 约束2：missionId 必须来自 P2-002 映射，凭空身份被拒绝
6. 创建与读取：四类对象往返一致，字段齐全
7. 引用方向：父对象不存在或状态非法时拒绝，且不产生半条记录
8. T2-03/T2-04：同一 requestId + 同载荷只产生 1 条记录，第二次返回首次结果
9. T2-14：同一 requestId 不同载荷 → 409 且不产生任何新记录
10. T2-05：update 必须带 expectedRevision；落后一方得到 409 + currentRevision
11. T2-08：改计划后新 Attempt 引用新 planVersionId，旧 Attempt 仍指向旧版本
12. T2-09：换人 → 新 Assignment，旧 Assignment 置 superseded 且仍在表
13. T3-06：退回 → 新 Submission（supersedesId 指向旧的），旧行保留并置 superseded
14. T2-13：新库文件损坏 → 读取降级报错，写入前备份后恢复
15. T2-13：备份失败 → 拒绝写入（409），损坏文件原样保留
16. T2-13：连接已打开期间文件被外部损坏，下一次读写降级为 STORE_CORRUPT
17. 可重复运行：同一临时根目录反复建库/写库结果确定，测试结束可清理
18. 不写旧账本：链路执行后 4 个账本文件 sha256 与字节数不变
19. schema/契约常量自洽：状态词表与 V09-02 §1.6~§1.9 一致

全量回归：`node --test test/*.test.js` → **231 tests / 226 pass / 4 fail**。4 个失败与 P2-003 无关（详见 §7.2），我的 19 条全部在其中通过。

## 6. 环境事实与 runtime 差异（必须记录）

### 6.1 实测结论

- Node：`v24.17.0`，`node:sqlite` 内置，SQLite `3.53.0`。
- `PRAGMA journal_mode=WAL` 生效并落盘 `-wal` / `-shm`；`close()` 后执行 `wal_checkpoint(TRUNCATE)` 会回收副作用文件。
- `PRAGMA foreign_keys=ON` 生效（插入悬空外键抛 `ERR_SQLITE_ERROR`）。
- 垃圾字节文件 → 打开/查询抛 `file is not a database`。

> 与 P2-002 报告中「本 runtime 无可用 SQLite 解析能力」的差异：那是 Python 侧（`p0-store.py` 路径）的结论。**JS 侧 `node:sqlite` 可用**，两结论并不矛盾，但请以此处实测为准。

### 6.2 与标准 SQLite 的 3 处行为差异（已做兼容，避免踩坑）

| # | 现象 | 影响 | 处理 |
| --- | --- | --- | --- |
| R1 | **`TEXT` 列读出时已是解析后的对象**，不是字符串（`typeof row.payload === 'object'`） | `JSON.parse(row.payload)` 会得到 `[object Object]` 并抛 `SyntaxError` | `parsePayload()` 兼容两种形态；`rowToRecord`/`idempotency` 均经该函数 |
| R2 | 同一事务内“插入后立刻读”时，**批次中第一条 `INSERT` 的列绑定可能未完整生效**（曾观察到 `assignment_id` 落成 NULL、随后的事务回滚把整批数据吞掉，且不报错） | 静默丢数据 | 已改为：主键列显式进入列清单 + 写入后**在事务内回读本行**，读不到即 `STORE_WRITE_LOST` 抛错，绝不静默提交空结果 |
| R3 | `BEGIN IMMEDIATE` 在已存在读连接时**立即**返回 SQLITE_BUSY（不遵守 `busy_timeout`）；`BEGIN EXCLUSIVE` 则遵守 | 多句柄写入被无关读锁卡死 | 写路径使用**独立临时连接** + `BEGIN EXCLUSIVE`（SQLite 会按 `busy_timeout` 重试），读路径复用共享连接；写后关闭该连接 |

R2/R3 是排查过程中真实踩到并修复的问题，不属于设计选择；保留在此以便复审复核。

## 7. 边界与已知限制

### 7.1 旧账本零变化复核（我自己执行的，不是沿用别人结论）

```
node projects/workbench-v10/tools/ledger-hash.mjs snapshot --out projects/workbench-v10/reports/p2-003-ledger-check.txt --label p2-003-after
node projects/workbench-v10/tools/ledger-hash.mjs compare --before …/baseline-hashes.txt --after …/p2-003-ledger-check.txt
→ diffCount = 2（content-changed:2），events 行 231→232（新增 1，既有行 0 变更）
```

差异文件是 **`projects/workbench-acceptance/tasks.json` 与 `events.jsonl`**，**不是** `workbench-v10`（grep 差异清单中 `workbench-v10/` 命中数 = 0）。成因：另一个项目 `workbench-acceptance` 在 18:27:50 提交了 `WB-ACCEPT-001`（`task.submitted` 事件，由另一执行者/另一团队触发）。**P2-003 自身对账本零写入**——测试只在临时目录造账本并比对 sha256。

### 7.2 全量回归中 4 个失败与本任务的关系

`installed host registers route…`（host.test.js 500≠200）与 `task-acceptance-route` 3 条（500≠404/409）——均由**另一位并发执行者**正在改动的 `src/index.js`、`src/management.js`、`src/manager-store.js`（`git status` 中 M 状态，改动不是我做的）与新增 `task-acceptance*.test.js` 引起；`relation-store.js` 未被 `index.js` 引用（本阶段刻意不接线），因此不可能影响这些路由。**我没有修改、也不会修改这些文件。**

### 7.3 未能覆盖 / 明确不做

| # | 限制 | 说明 |
| --- | --- | --- |
| L1 | 不接线宿主 | 本阶段要求「只建结构与接口」。`src/index.js` 零改动，无 HTTP 路由、无 UI、无投递 |
| L2 | 未在真实宿主验收 | T2-12「重启后可恢复」只验到「句柄关闭重开可按 requestId 读回」；真实宿主重启未验（按团队口径标注） |
| L3 | 未做并发进程级压测 | 两写者冲突用「同一 revision 连续两次 update」模拟；未跑多进程真实竞争。`BEGIN EXCLUSIVE` + `busy_timeout` 只是机制保证 |
| L4 | `missions` 外键只到 `mission_task`，不到映射文件 | SQLite 不能引用 JSON 文件；missionId 合法性由 `createMappingResolver.requireMission()` 在写入前校验 |
| L5 | `planVersionId` 只是字符串，不校验版本存在性 | PlanVersion 尚无落库权威（p0 侧 0 行），本任务不越权建表 |
| L6 | `artifactRefs` 不做存在性/越界核验 | 按 V09-02 §1.8，应由 `evidence-index` 逐项计算；那是 P2-005 的接线范围 |
| L7 | 损坏检测依赖文件头 + SQLite 自身报错 | 文件头完好但内部页损坏的情况，需 `PRAGMA integrity_check`（未在每次打开时执行，避免大库开销）；`recoverCorrupt()` 可手动触发 |
| L8 | `-wal` / `-shm` 副作用文件 | WAL 模式必然产生；`close()` 会 `wal_checkpoint(TRUNCATE)` 回收。异常退出可能残留，不影响数据一致性 |
| L9 | 未做迁移/版本升级 | `user_version=1`；未来改结构需写迁移，当前对未知版本直接 `SCHEMA_UNSUPPORTED`（不静默升级） |

## 8. 给下游（P2-004 / P2-005）的接口约定

1. 只读适配器（P2-004）请用 `createRelationStore()` 拿 `get/list/counts`，**不要**另开连接直接读，以免绕过 corrupt 降级逻辑。
2. `list()` 必须带 `missionId`；跨 mission 汇总请显式写 `all:true`，让调用点可见。
3. 幂等边界：`requestId` 相同即视为同一请求，**载荷里不要放随机值**（例如每次新生成的时间戳），否则会被判成 T2-14 冲突。载荷指纹只比较业务字段，服务器生成的 id 不参与比较。
4. 状态机：`created→ended/failed/cancelled/unknown` 与 `delivering/accepted→…`；终态不可回退，回退会拿到 `STATUS_TRANSITION_INVALID`(409)。退回必须走「新 Submission + supersedesId」，不要试图把旧行改回 `submitted`。