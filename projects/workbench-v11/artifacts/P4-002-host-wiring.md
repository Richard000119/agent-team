# P4-002 宿主接线 —— 实装包补齐 3 模块 + 注册最小只读路由

- 任务：`t2`（实现） · deliverableKey：`P4-002-host-wiring`
- 契约：`projects/workbench-v11/artifacts/P4-000-wiring-contract.md`
- 批次：阶段四接线批次 P4 ——「源码与接口替身级」→「真实宿主级」
- 本批**不重启宿主**（用户已裁定）

---

## 0. 结论速览

| 项 | 状态 |
|---|---|
| 3 个阶段三模块补齐进实装包 | ✅ 已完成，5/5 与工作区源码逐字节一致 |
| 新增只读路由 `relation-read` / `loop-read` | ✅ 代码已注册（模块层已验证） |
| 真实错误码原样透出 | ✅ 已验证（404/409/400 及契约点名码） |
| **只读路径不在用户仓库内落地任何文件** | ✅ **本批缺陷，已修复，有守门断言**（Captain 独立复核通过） |
| 模块层（进程内 `import()` + 真实入口调用） | ✅ **已验证** |
| 宿主 HTTP 层新路由 | ⛔ **未验证 —— 待用户授权重启后验收** |
| 真实模型调用闭环 | ⛔ **未验证 —— T4-05 已整体推迟** |
| D-1 迁移衔接 | ✅ Captain 20:53:18 迁移已执行；本批已在迁移后的映射上重跑全部验证，结论不变 |

> **措辞纪律**：本批**不重启**宿主，故宿主 HTTP 层新路由的验收**推迟至后续批次**。
> 下文一切「已验证」均指**模块层 / 进程内**证据，**不等于**「宿主已接线完成」。

---

## 1. 改动清单（sha256 前后）

工作区源码目录：`plugin/dsh-agent-team/src/`
实装包目录：`%APPDATA%/dsh-desktop/harness/profiles/web/node_modules/dsh-agent-team/src/`

| 文件 | 字节 | 改前 sha256（工作区） | 改后 sha256（工作区） | 改后 sha256（实装包） | 一致 |
|---|---|---|---|---|---|
| `relation-store.js` | 85348 | `DFFBA2A3F4B4BFE35893A700338A53F95149AB6648E5622DE5CA1CDC0EAB9896` | 同左（未改） | `DFFBA2A3F4B4BFE35893A700338A53F95149AB6648E5622DE5CA1CDC0EAB9896` | ✅ |
| `loop-store.js` | 41777 | `D9C5054B253A0303FA0689E768DB42A96BD6D09AF228E946E89C583B4E44B846` | 同左（未改） | `D9C5054B253A0303FA0689E768DB42A96BD6D09AF228E946E89C583B4E44B846` | ✅ |
| `project-identity.js` | 54720 | `B500F15711C81B2769A59580C74016BC6D37678A5DBD075432777D9AFA768A38` | 同左（未改） | `B500F15711C81B2769A59580C74016BC6D37678A5DBD075432777D9AFA768A38` | ✅ |
| `host-readonly-store.js` | 18423 | *（不存在 —— 本批新增）* | `A76DE560FF1C55E0647116AFCC887944725D517F0EDCBF7C15472544E32A540C` | `A76DE560FF1C55E0647116AFCC887944725D517F0EDCBF7C15472544E32A540C` | ✅ |
| `index.js` | 39388 | `B4E287E91D97B3CA8AC3DE12DCD1B55C3B089295BCC81ED4C4B6EB45FD38FE86` | `F1D8A098C7B4B908FB46B44C2619D3B95A2412350B6595DC621F37BCC8E1199A` | `F1D8A098C7B4B908FB46B44C2619D3B95A2412350B6595DC621F37BCC8E1199A` | ✅ |

**实装包 5/5 与工作区源码逐字节一致**（本批与 Captain 两侧各算一次 sha256 对比，结论相同）。

- `relation-store.js` / `loop-store.js` / `project-identity.js` —— **原实装包缺失**，本批补齐。
- `host-readonly-store.js` —— **本批新增**（见 §3）。
- `index.js` —— 在工作区源码中新增 import 块、只读 store 接线、两个新 action 的 dispatch；
  实装包 `src/index.js` L28 为 `import { createReadOnlyStore } from './host-readonly-store.js'`。
- `package.json` **未改**（`version` 仍为 `0.5.7`）；`legacy-adapters.js` 未被 `index.js` import，故无需复制。

---

## 2. 新路由契约

### 2.1 位置与形态

- 路径：`POST /api/agent-team`（**挂载在既有 `/api/agent-team` 上，不新增路由**）
- 新增 **action**：`relation-read`、`loop-read`
- 既有 action（`overview` / `org*` / `management-dispatch` / `context*` / `attention` / `task-acceptance` / `p0-*` / `model-dispatch`）**逐字节未改动**
- 作用域：`resolveWorkspace(...)`（**非** `resolveAnyWorkspace`）⇒ 非 tracker root ⇒ **403 `WORKSPACE_FORBIDDEN`**
- **零模型调用**、**零写入**、**零 P0 访问**

### 2.2 请求 / 响应示例

> **证据等级：模块层（进程内 `import()` 实装包 + 真实注册的 fetch handler）。**
> 宿主 HTTP 层因本批**不重启**而不可达 ⇒ **这些不是宿主端到端实测**。

**请求**（`relation-read`，读某 mission 下的 assignment）：

```json
{
  "action": "relation-read",
  "workspaceId": "<tracker 工作区 id>",
  "kind": "assignment",
  "missionId": "3c1ceafe-bca1-5dda-8990-48cfccdce176"
}
```

**响应 200**（实测）：

```json
{
  "ok": true,
  "workspaceId": "<tracker 工作区 id>",
  "readOnly": true,
  "wiring": "P4-02-host-wiring",
  "evidenceLevel": "module-level",
  "kind": "assignment",
  "filter": { "all": false, "missionId": "3c1ceafe-bca1-5dda-8990-48cfccdce176" },
  "records": [
    {
      "kind": "assignment",
      "id": "01313ad2-1ebc-449e-8b81-57b8a92d7520",
      "revision": 1,
      "status": "assigned",
      "createdAt": "2026-11-24T12:53:53.031Z",
      "updatedAt": "2026-11-24T12:53:53.031Z",
      "source": "relation-store",
      "dataVersion": "relation-v1",
      "requestId": "p4-route-seed-1",
      "missionId": "3c1ceafe-bca1-5dda-8990-48cfccdce176",
      "taskId": "TASK-P4-ROUTE",
      "roleId": "reviewer",
      "payload": {
        "assignmentId": "01313ad2-1ebc-449e-8b81-57b8a92d7520",
        "assignmentStatus": "assigned",
        "executorRef": { "controllable": false, "kind": "manual", "label": "p4-route-probe" },
        "missionId": "3c1ceafe-bca1-5dda-8990-48cfccdce176",
        "roleId": "reviewer",
        "taskId": "TASK-P4-ROUTE"
      }
    }
  ]
}
```

**请求**（`loop-read`，读四态快照）：

```json
{ "action": "loop-read", "workspaceId": "<tracker 工作区 id>", "view": "four-state",
  "missionId": "3c1ceafe-bca1-5dda-8990-48cfccdce176", "taskId": "TASK-P4-ROUTE" }
```

**响应 200**（实测）：

```json
{
  "ok": true, "readOnly": true, "wiring": "P4-02-host-wiring", "evidenceLevel": "module-level",
  "view": "four-state",
  "snapshot": {
    "taskStatus": null,
    "taskStatusNote": "Task.status 属 tracker 权威，本服务不写不推断",
    "attemptExecutionStatus": null,
    "submissionStatus": null,
    "reviewVerdict": null,
    "reviewCount": 0
  }
}
```

**请求**（`loop-read`，读库状态 —— `view=inspect`）：

```json
{ "action": "loop-read", "workspaceId": "<tracker 工作区 id>", "view": "inspect" }
```

**响应 200**（实测）：

```json
{
  "ok": true, "readOnly": true, "wiring": "P4-02-host-wiring", "evidenceLevel": "module-level",
  "view": "inspect",
  "loop":     { "path": "<root>\\projects\\workbench-v10\\data\\loop.sqlite3",      "exists": true, "bytes": 40960,  "readOnly": true },
  "relation": { "path": "<root>\\projects\\workbench-v10\\data\\relations.sqlite3", "exists": true, "bytes": 118784, "readOnly": true },
  "counts": { "attemptCommand": 1, "commandObservation": 0, "assignment": 1, "attempt": 1,
              "submission": 0, "review": 0, "missionTask": 1, "planReference": 1 },
  "mappingPath": "<root>\\projects\\workbench-v10\\mappings.json"
}
```

**响应 200 —— 库不存在时**（不静默返回空集，见 §3.4）：

```json
{
  "ok": true, "readOnly": true, "wiring": "P4-02-host-wiring", "evidenceLevel": "module-level",
  "databasePresent": false,
  "database": { "kind": "relation",
                "path": "<root>\\projects\\workbench-v10\\data\\relations.sqlite3",
                "exists": false, "bytes": 0 },
  "note": "关联数据库尚不存在；只读路径不会创建它，也就不会在版本库内落地任何文件。"
}
```

**错误响应**（真实错误码原样透出，**不**统一包成 200）：

```json
{ "ok": false, "readOnly": true,
  "error": { "code": "NOT_FOUND", "message": "plan_reference no-such-plan 在 mission ... 下不存在",
             "missionId": "...", "planVersionId": "no-such-plan" } }
```

### 2.3 视图矩阵

| action | `view` / `kind` | 返回 |
|---|---|---|
| `relation-read` | 默认（无 `kind`） | 四种对象各自 `list` + `counts` |
| `relation-read` | `kind` ∈ {assignment, attempt, submission, review} | 该 kind 的 `records` |
| `relation-read` | `view=mission` | 映射表登记的 mission 列表（身份权威） |
| `relation-read` | `view=plan-reference` | plan 引用（带 `planVersionId` 时取单条） |
| `loop-read` | 默认 | `counts` + 两个库的文件元数据 |
| `loop-read` | `view=four-state` | 四态快照（task / attempt / submission / review 各自可读） |
| `loop-read` | `view=command-projection` | Command 投影（按 `requestId`） |
| `loop-read` | `view=command-links` | 某 attempt 的投递链接 |
| `loop-read` | `view=inspect` | 两个库的路径 / 是否存在 / 字节数 / `readOnly:true` |

### 2.4 错误码（原样透出，状态码真实）

| 码 | 状态 | 触发 |
|---|---|---|
| `NOT_FOUND` | 404 | plan 引用不存在 / 对象不存在 |
| `MISSION_NOT_IN_MAPPING` | 409 | missionId 不在 P2-002 映射表内 |
| `KIND_UNKNOWN` | 400 | 未知对象类型 |
| `FILTER_REQUIRED` | 400 | `list` 未带过滤条件且未 `all:true` |
| `MISSION_REQUIRED` | 400 | 缺 missionId |
| `INVALID_FIELD` | 400 | 字段缺失 / 超长（`text()` 校验） |
| `WORKSPACE_FORBIDDEN` | 403 | 非 tracker 工作区 |
| `MAPPING_NOT_FOUND` / `MAPPING_UNREADABLE` | 503 | 映射文档缺失 / 不可读 |
| `RELATION_DB_NOT_FOUND` / `LOOP_DB_NOT_FOUND` | 404 | 数据库不存在（只读路径**不会创建**它） |

契约点名码 `PLAN_REFERENCE_NOT_FOUND` / `PLAN_HOST_VERIFICATION_UNSUPPORTED` / `PLAN_CONFIRMATION_EVIDENCE_REQUIRED` / `REFERENCE_SCOPE_MISMATCH` 由阶段三模块在**真实入口**抛出，本批实测确认原样产出（见 §4.2）。

---

## 3. 【本批缺陷】只读路径会在用户仓库内落地数据库 —— 已修复

### 3.1 缺陷事实（Captain 的 A 问：答案 = **否**）

Captain 的 A 问是：「只读调用是否会写？」—— **答案是「否」是错的，事实是「会」**。

**机制**（源码定位）：

- `relation-store.js:889 createRelationStore()` 内 `mkdirSync(dirname(dbPath), { recursive: true })` —— **建目录**；
- `relation-store.js:930 open()` 内 `new DatabaseSync(dbPath)` —— **打开即创建文件**；
- `relation-store.js:941 open()` 内 `tx.exec(SCHEMA_SQL)` —— **无条件执行 `CREATE TABLE IF NOT EXISTS`**；
- 而 `open()` 是**所有读方法**（`list` / `counts` / `get` / `getPlanReference` / `listPlanReferences` / `probe`）的共同入口。

⇒ 一次**纯读**请求就会在
`projects/workbench-v10/data/` 下生成 `relations.sqlite3` + `relations.sqlite3-wal` + `relations.sqlite3-shm`
**三个未跟踪文件**。实测复现（Captain 探针 + 本批独立复现）：

```
BEFORE any call, data/ contents = []
after createRelationStore     = []
counts() -> {"assignment":0,...}
after READ call counts()      = ["relations.sqlite3","relations.sqlite3-shm","relations.sqlite3-wal"]
=> ANSWER A: a pure READ call CREATED the db file
```

本批独立复现（本批自己的探针，`tools/p4/p4-forensic-create.cjs`）：

```
BEFORE data/ exists = false
AFTER  data/ exists = true      ← 建 store 本身即建目录
after create: exists=false size=-1
after counts: exists=true  size=4096     ← 首次读即物化文件
after close : exists=true  size=118784   ← 关闭后 checkpoint，字节数与真实仓库文件完全一致
```

### 3.2 归属

**本批引入的接线缺陷** —— 不是阶段三的 bug，也不是用户数据被破坏。

- 阶段三**从未接线宿主**（`P2-003-store.md:31` 明确：「未新增数据库文件到仓库：测试全部写入临时目录并在结束时清理」），因此阶段三**没有机会**考虑「以真实仓库为 root 会落库」；
- 阶段三的写 store 语义**本身正确**（它就是写 store），问题在于**把它接到一个只读路由上**；
- 本批**已修复**，并配**守门断言**（§4.3）。

### 3.3 修法：**B-2（只读路径不实例化写 store）**

**采用 Captain 裁定的 B-2。** 新增 `plugin/dsh-agent-team/src/host-readonly-store.js`：

1. **绝不调用** `createRelationStore()` / `createLoopStore()`；
2. 直接用**只读 URI** 打开既有库：
   ```
   file:<abs path>?mode=ro&immutable=1
   ```
   - `mode=ro` ⇒ 句柄**拒绝一切写入**（实测：`attempt to write a readonly database`）；
   - `immutable=1` ⇒ SQLite 认为文件不可变，**不创建 `-wal`/`-shm` 影子文件**，不做 checkpoint / 恢复。
     （`mode=ro` 单独使用在 WAL 库上**仍会**创建影子文件 —— 这是本批实测确认的，因此采用 `mode=ro&immutable=1`。）
3. 文件不存在 ⇒ 抛 `RELATION_DB_NOT_FOUND` / `LOOP_DB_NOT_FOUND`（**不创建**）；
4. 另加 `PRAGMA query_only=ON` —— 让「只读」成为**句柄的属性**，而不是一句承诺；
5. 行映射（`rowToRecord` / `planReferenceToRecord` / `linkRowToRecord` / `observationRowToRecord`）与阶段三写 store **逐字段一致** ⇒ **读语义不变**，只有「打开方式」变了。

**为什么不用 B-1**（把 `dbPath` 指到仓库外）：`config.workspaceRoot` 就是仓库根，插件内**无法**在不改宿主配置的前提下拿到「工作区之外的路径」；改配置需要用户授权，而本批**明确禁止**改宿主配置。故 B-2 是本批唯一自洽的选择。

### 3.4 「库不存在」如何表达（不静默返回空集）

Captain 要求：**不要**用「空集」掩盖「库不存在」，同时调用**应当成功**。

两者的调和：返回 **200 + 显式标记**，而不是裸空数组、也不是裸 404：

```json
{
  "ok": true, "readOnly": true, "wiring": "P4-02-host-wiring",
  "view": "summary",
  "databasePresent": false,
  "database": { "kind": "relation", "path": "<abs path>", "exists": false, "bytes": 0 },
  "note": "关联数据库尚不存在；只读路径不会创建它，也就不会在版本库内落地任何文件。"
}
```

⇒ 调用方能**明确区分**「还没写过任何东西」与「有库但零条记录」，且**永远看不到**一个会被误读为「查过了、就是空的」的裸 `[]`。

---

## 4. 验证证据

### 4.1 模块层（进程内 `import()` + 真实入口调用）—— ✅ 已验证

命令（Captain 点名的原文）：

```
node --input-type=module -e "import('file:///C:/Users/Administrator/AppData/Roaming/dsh-desktop/harness/profiles/web/node_modules/dsh-agent-team/src/index.js').then(m=>console.log('LOADED', Object.keys(m).join(','))).catch(e=>{console.error('LOAD_FAIL', e.code||e.name, e.message); process.exit(1)})"
```

实测：`LOADED Config,apply,inject,name` —— **exit 0**。

完整模块层 harness（`tools/p4/p4-verify-modules.cjs`，**exit 0**）关键行
（**D-1 迁移后**的实测，映射 sha256 = `673936c8…`）：

```
MODULES relation-store exports: 21 / loop-store exports: 19 / project-identity exports: 39
IDENTITY loadMappingDocument exists= true corrupt= null sha256= 673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5
IDENTITY missions= 12 projects= 2
IDENTITY mission[0] missionId= 3c1ceafe-bca1-5dda-8990-48cfccdce176 legacySlug= team-smoke
RESOLVER missions= 12 hasMission= true
RESOLVER requireMission(unknown) -> code= MISSION_NOT_IN_MAPPING status= 409
RELATION journalMode= {"journalMode":"wal","wal":true,"degraded":false,"reason":null}
RELATION counts= {"assignment":0,"attempt":0,"submission":0,"review":0,"missionTask":0,"planReference":0}
PLAN_GUARD hostVerified -> PLAN_HOST_VERIFICATION_UNSUPPORTED 400
PLAN_GUARD confirmed-without-evidence -> PLAN_CONFIRMATION_EVIDENCE_REQUIRED 400
PLAN_GUARD missing-contentHash -> PLAN_CONTENT_HASH_REQUIRED 400
PLAN_GUARD bad-revision -> PLAN_REVISION_INVALID 400
ALL_MODULE_LEVEL_CHECKS_PASSED
```

### 4.2 路由层（真实注册的 fetch handler，非替身）—— ✅ 已验证

`tools/p4/p4-verify-route.cjs`（**exit 0**）：

```
ROUTES_REGISTERED /api/agent-team/model-dispatch:POST , /api/agent-team:GET|POST
ASSERT_OK route /api/agent-team registered
ASSERT_OK route /api/agent-team/model-dispatch still registered (existing route untouched)
ASSERT_OK GET /api/agent-team still 200
ASSERT_OK relation-read returns the 4 relation kinds
ASSERT_OK relation-read unknown planVersionId -> 404 (got 404) / code NOT_FOUND
ASSERT_OK relation-read unknown mission -> 409 (got 409) / MISSION_NOT_IN_MAPPING
ASSERT_OK relation-read bad kind -> 400 (got 400) / KIND_UNKNOWN
ASSERT_OK relation-read with no missionId and all!=true -> 400 FILTER_REQUIRED
ASSERT_OK loop-read returns counts
ASSERT_OK relation-read on a non-tracker workspace -> 403 (got 403) / WORKSPACE_FORBIDDEN
ASSERT_OK module raises PLAN_HOST_VERIFICATION_UNSUPPORTED
ASSERT_OK module raises PLAN_CONFIRMATION_EVIDENCE_REQUIRED
NAMED_CODES_FROM_MODULE PLAN_REFERENCE_NOT_FOUND,PLAN_HOST_VERIFICATION_UNSUPPORTED,PLAN_CONFIRMATION_EVIDENCE_REQUIRED,REFERENCE_SCOPE_MISMATCH
TEMP_DATA_DIR_FILES ["loop.sqlite3","relations.sqlite3"]     ← 无 -wal / -shm
EFFECTS_RUN 2
ALL_ROUTE_LEVEL_CHECKS_PASSED
```

### 4.3 【守门断言】只读路径不写 —— ✅ 已验证

`tools/p4/p4-verify-readonly-nowrite.cjs`（**exit 0**）。守门打在**真实执行路径**上：它调用**实装包注册的 `/api/agent-team` fetch handler**，不是辅助函数。

**断言 1 —— 库不存在时：调用成功（200）且 `data/` 保持为空**

```
ASSERT_OK data/ absent-or-empty BEFORE any route call
CALL {"action":"relation-read",…,"missionId":"3c1ceafe-…"} => status 200 | data/ = []
ASSERT_OK data/ STILL EMPTY after: … (found [])
   … 共 7 个只读调用（relation-read ×4 / loop-read ×3）全部 200 且 data/ 始终为 []
ASSERT_OK data/ empty after ALL read-only route calls
WORKSPACE_TREE_AFTER_READS ["projects\\workbench-v10\\mappings.json"]
ASSERT_OK the ONLY file in the workspace root is the mapping document we copied in
ASSERT_OK no data/ artefact anywhere under the workspace root
READ_ONLY_NO_WRITE_GUARD_PASSED
```

**断言 2 —— 库非空时：读出真实内容（证明不是简单返回空集）**

```
SEEDED assignment = d95cd3d9-23e3-49ed-94b7-1106abc558fa
DATA_FILES_BEFORE_READS ["relations.sqlite3"]
READ_STATUS 200
READ_BODY {"ok":true,…,"records":[{"kind":"assignment","id":"d95cd3d9-…","missionId":"3c1ceafe-…",…}]}
ASSERT_OK read of a populated database returns 200
ASSERT_OK the populated record is actually returned (not an empty set)
ASSERT_OK the returned record is the seeded one
DATA_FILES_AFTER_READS ["relations.sqlite3"]
SHA_BEFORE 4a745e81aa450bf5f79af993809580fb SHA_AFTER 4a745e81aa450bf5f79af993809580fb
ASSERT_OK the database bytes are UNCHANGED by the read
ASSERT_OK no -wal / -shm shadow file was created by the read (immutable=1)
READ_ONLY_POPULATED_GUARD_PASSED
```

### 4.4 变异体测试 —— ✅ 6/6 全部由断言捕获

`tools/p4/p4-mutation-test.cjs`（**exit 0**）。变异体是**实装包 `src/` 的 TEMP 副本**，与真实路径调**同一函数**。

```
BASELINE_PASS unmutated installed package passes the route harness
BASELINE_PASS unmutated installed package passes the no-write guard
MUTANT_CAUGHT M1-flatten-error-code-to-200        by ASSERTION (route=fail, nowrite=pass)
MUTANT_CAUGHT M2-drop-the-new-actions              by ASSERTION (route=fail, nowrite=fail)
MUTANT_CAUGHT M3-drop-the-readonly-marker          by ASSERTION (route=fail, nowrite=pass)
MUTANT_CAUGHT M4-ignore-the-mission-filter         by ASSERTION (route=fail, nowrite=pass)
MUTANT_CAUGHT M5-break-the-wiring-marker           by ASSERTION (route=fail, nowrite=pass)
MUTANT_CAUGHT M6-regress-to-the-write-store        by ASSERTION (route=fail, nowrite=fail)
ALL_MUTANTS_CAUGHT 6 / 6
```

- **M6** 专为本批缺陷设置：把 `createReadOnlyStore({root})` 换回 `createRelationStore({root, resolver})`
  ⇒ 由**只读不写守门断言**捕获（`nowrite=fail`）。这证明该守门**真的会响**，不是摆设。
- M1–M5 的捕获方式均为**断言失败**（不是 SyntaxError / 加载崩溃）—— 变异体目录建在实装包的 `node_modules` 之内，故依赖可正常解析，变异体因**语义**失败而非加载失败。

### 4.5 Captain 独立复核（交叉引用，非本批自述）

Captain 20:49 起**亲自**跑过同一组探针，结论与本批一致（Captain 实测输出，非本报告转述）：

```
1) createReadOnlyStore({root}) 在空 data/ 目录上：
   BEFORE: []   AFTER createReadOnlyStore: []
   counts() -> threw code=RELATION_DB_NOT_FOUND status=404
   AFTER reads: []        VERDICT no-file-created: PASS

2) 预置非空库：写库 linkTask() 造 1 条 mission_task
   write store counts: {"assignment":0,…,"missionTask":1,"planReference":0}
   ro.counts()       : {"assignment":0,…,"missionTask":1,"planReference":0}
   files after read  : ["relations.sqlite3"]        ← -shm/-wal 未被重建
   seeded db sha unchanged by read: PASS

3) 实装包一致性 5/5 逐字节相同（Captain 两侧各算一次 sha256）
   实装包 src/index.js 进程内 import 成功：LOADED Config,apply,inject,name  exit 0
```

⇒ **B-2 修复成立**：缺失数据库不再被**物化**，而是给出**显式 404 `RELATION_DB_NOT_FOUND`**；
读取前后 `relations.sqlite3` 的 sha256 完全不变；`-shm`/`-wal` 影子文件**未被重建**。

### 4.5.1 ★ Captain 独立复跑 eng-dev 的 harness（21:04，t4 复审前）

Captain **不采信本报告的自述**，亲自带 `P4_INSTALLED` / `P4_WORKSPACE` 环境变量重跑了本批的 4 个 harness：

| # | harness | Captain 实测输出 | exit |
| --- | --- | --- | --- |
| 1/4 | `p4-verify-modules.cjs` | `ALL_MODULE_LEVEL_CHECKS_PASSED` | **0** |
| 2/4 | `p4-verify-route.cjs` | `ALL_ROUTE_LEVEL_CHECKS_PASSED`（`TEMP_DATA_DIR_FILES ["loop.sqlite3","relations.sqlite3"]` —— 确认写盘在 **TEMP 根**） | **0** |
| 3/4 | `p4-verify-readonly-nowrite.cjs` | `READ_ONLY_NO_WRITE_GUARD_PASSED` + `READ_ONLY_POPULATED_GUARD_PASSED` | **0** |
| 4/4 | `p4-mutation-test.cjs` | `ALL_MUTANTS_CAUGHT 6 / 6` | **0** |

**Captain 亲自复跑 3/4 的关键断言**（守门打在**实装包真实注册的 fetch handler** 上，非辅助函数）：
```
ASSERT_OK route registered
CALL {"action":"relation-read",…} => status 200 | data/ = []      ×4 次
CALL {"action":"loop-read",…}      => status 200 | data/ = []      ×3 次
ASSERT_OK data/ empty after ALL read-only route calls
WORKSPACE_TREE_AFTER_READS ["projects\\workbench-v10\\mappings.json"]
ASSERT_OK no data/ artefact anywhere under the workspace root
READ_ONLY_NO_WRITE_GUARD_PASSED
--- part 2: pre-populated non-empty database ---
READ_BODY {"ok":true,…,"records":[{"kind":"assignment","id":"044e2332-…"}]}
ASSERT_OK the populated record is actually returned (not an empty set)
SHA_BEFORE 92fb9a67a372f9ff… SHA_AFTER 92fb9a67a372f9ff…
ASSERT_OK the database bytes are UNCHANGED by the read
ASSERT_OK no -wal / -shm shadow file was created by the read (immutable=1)
READ_ONLY_POPULATED_GUARD_PASSED
```

**Captain 亲自复跑 4/4 的变异体捕获**：
```
MUTANT_CAUGHT M1-flatten-error-code-to-200          by ASSERTION (route=fail, nowrite=pass)
MUTANT_CAUGHT M2-drop-the-new-actions                by ASSERTION (route=fail, nowrite=fail)
MUTANT_CAUGHT M3-drop-the-readonly-marker            by ASSERTION (route=fail, nowrite=pass)
MUTANT_CAUGHT M4-ignore-the-mission-filter           by ASSERTION (route=fail, nowrite=pass)
MUTANT_CAUGHT M5-break-the-wiring-marker             by ASSERTION (route=fail, nowrite=pass)
MUTANT_CAUGHT M6-regress-to-the-write-store          by ASSERTION (route=fail, nowrite=fail)   ← 直击本批缺陷
ALL_MUTANTS_CAUGHT 6 / 6
```
⇒ **M6 证明守门真的会响**（若把只读库换回写 store，`nowrite` 守门立即失败），不是摆设。

**Captain 独立复核「真实仓库零写入」**（21:04 实测）：
```
projects/workbench-v10/data/relations.sqlite3  118784 B  mtime 11-24 20:45:05  sha b71a892619a461e705e7a475…
  ⇒ 与本批修复前完全一致（mtime 停在 20:45:05，即修复前那一刻）
projects/workbench-v10/data/ 目录内容 = ["relations.sqlite3"]     ← 无 -wal / -shm 影子文件
.agent-team-workbench-p0/p0.sqlite3  mtime 2026-11-23 12:25:15   ← 未变
%TEMP%\.p4-mutant-*  残留目录数 = 0                                ← 变异体临时目录已清理
```
⇒ **本批全程未对真实仓库产生任何写入。**

### 4.6 迁移后的映射上重跑（Captain 20:53:18 D-1 执行后）

四个 harness 在 `mappings.json` sha256 = `673936c8…` 的状态下**全部重跑，退出码不变**：

```
1/4 module-level    EXIT=0   ALL_MODULE_LEVEL_CHECKS_PASSED   (IDENTITY sha256= 673936c8…, missions= 12 projects= 2)
2/4 route-level     EXIT=0   ALL_ROUTE_LEVEL_CHECKS_PASSED
3/4 no-write guard  EXIT=0   READ_ONLY_POPULATED_GUARD_PASSED
4/4 mutation        EXIT=0   ALL_MUTANTS_CAUGHT 6 / 6
```

---

## 5. 三段证据切分（与事实一致）

### ① 已验证 —— 模块层（进程内 `import()` + TEMP 根只读实测）

- 进程内 `import()` 实装包 `src/index.js` 成功，导出 `Config,apply,inject,name`。
- 真实入口调用：`loadMappingDocument` / `createMappingResolver` / `createRelationStore` / `createLoopStore` / `normalisePlanReference` 全部命中。
- 新路由的**真实 dispatch 分支**（`if (body.action === 'relation-read' || body.action === 'loop-read')`）被调用，返回体含 `readOnly:true` / `wiring:'P4-02-host-wiring'` / `evidenceLevel:'module-level'`。
- 真实错误码原样透出（404/409/400 + 契约点名码）。
- 只读路径不写：库不存在 ⇒ 200 + 显式标记 + `data/` 仍为空；库存在 ⇒ 读出真实内容 + 字节不变 + 无影子文件。
- 变异体 6/6 全部由断言捕获。
- **Captain 独立复核通过**（Captain 20:49 起亲自跑了同一组探针，输出见 §4.5）。

### ② 未验证 —— 宿主 HTTP 层新路由（**待重启后验收**）

**用户 20:33 已决定本批不重启**，故宿主 HTTP 层新路由的验收**推迟至后续批次**。

> **明确标注**：本节及 §2 的请求/响应示例 **均为模块层（进程内）取证**，
> **不是**宿主 HTTP 端到端实测。宿主进程未加载本批的新 `src/index.js`。
> 下文一律**不得**表述为「宿主已接线完成」。

未验证项（重启后需验收）：

- 宿主进程加载**含新代码**的 `src/index.js`（ESM 静态 import 图在宿主启动时固化 ⇒ **必须重启**才生效）；
- 真实 HTTP `POST /api/agent-team` 带 `action=relation-read` / `loop-read` 的端到端响应；
- 宿主进程内 `openHostStores()` 打开**真实仓库路径**下的库时的行为（库当前不存在 ⇒ 应返回 §3.4 的显式标记，且**不得**在仓库内生成任何文件）；
- 既有 action 在真实宿主进程中的回归（`overview` / `org*` / `context*` / `p0-*` / `model-dispatch` 等）。

### ③ 未验证 —— 真实模型调用闭环

- **T4-05 已整体推迟**，本批**未发起任何真实模型调用**（上限 1 次的额度**未动用**）。
- `model-dispatch` 路由**未改动**；模型白名单、宿主配置、`package.json` 版本号**均未改**。

### ④ D-1 衔接（迁移后的映射已被本批只读路径读到）

Captain 20:53:18 执行了 D-1 迁移。**本批的全部验证在迁移后的映射上重跑过一次，结论不变**：

| 项 | 值 |
|---|---|
| `projects/workbench-v10/mappings.json` sha256 | `673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5` |
| 字节 / mtime | 26424 B / 2026-11-24 20:53:18 |
| `loadMappingDocument` | `exists=true, corrupt=null` |
| `createMappingResolver().missions()` | **12 条** |
| 12 条 mission 携带的 projectId | **全部为 `55ead5e5-eccb-4f87-bae9-c2acbba63684`**（宿主权威，1 个 distinct 值） |
| `missions[0]` | `missionId=3c1ceafe-bca1-5dda-8990-48cfccdce176` / `legacySlug=team-smoke` |

⇒ 本批只读路径**读到的就是迁移后的映射**，身份解析（`view=mission` 返回 12 条、`requireMission` 命中）
与权威 projectId **一致**。迁移未引入回归。

### ⑤ 一个**非缺陷**的显式说明（免得 t4 复审误判为 bug）

`host-readonly-store.js` 的 `KINDS = ['assignment','attempt','submission','review']` —— 这正是**冻结 10-对象契约里的
4 个关系对象**。`mission_task` 是**复合身份链接表**，**不属可 `list` 的对象**：

```
ro.list('mission_task', { missionId }) -> KIND_UNKNOWN 400
```

这是**符合契约的预期行为**，**不是**缺陷。`mission_task` 的数量改为经 `counts().missionTask` 暴露
（写库与只读库一致）。Captain 已核对源码确认，本报告显式记录以免后续复审误判。

---

## 7. Captain 的 A / B 两问 —— 明确回答

### A 问：「只读路径会不会实例化写 store / 在真实仓库写文件？」

### **答：否。**

- `index.js` 的 `openHostStores()` 现在调用 **`createReadOnlyStore({ root })`**，
  **不再调用** `createRelationStore(...)` / `createLoopStore(...)`。
- `index.js` 全文**已无** `createRelationStore` / `createLoopStore` 的调用（仅注释中提及历史原因）。
- 只读访问器用只读 URI `file:<abs>?mode=ro&immutable=1` 打开既有库，
  **不存在**的文件**不会被创建**；只读句柄拒绝一切写入（`PRAGMA query_only=ON`）。
- 实测（§4.3 / §4.5）：7 个只读路由调用后 `data/` 始终为 `[]`；
  库非空时读取**前后 sha256 完全不变**，且**未生成** `-wal`/`-shm`。
- 变异体 **M6**（把只读访问器换回写 store）**被守门断言捕获** ⇒ 该性质有回归防护。

### B 问：「采用哪种修法？」

### **答：采 B-2 —— 只读 URI 直读 + 缺失时显式错误码。**

| B-2 的具体形态 | 实现 |
|---|---|
| 打开方式 | `new DatabaseSync('file:' + absPath + '?mode=ro&immutable=1')` |
| 句柄加固 | 追加 `PRAGMA query_only=ON` |
| 库不存在 | 抛 `RELATION_DB_NOT_FOUND` / `LOOP_DB_NOT_FOUND`（**404**），**绝不创建** |
| 路由层表达 | 库不存在时返回 **200 + 显式 `databasePresent:false` 标记**（§3.4），不伪装成空集 |
| 绝不调用 | `createRelationStore` / `createLoopStore` |

**未采 B-1**（把 `dbPath` 指到仓库外）的理由：`config.workspaceRoot` 即仓库根，插件内无法在
**不改宿主配置**的前提下取得工作区之外的路径；而本批明确禁止改宿主配置。

---

## 8. 硬边界遵守声明

| 边界 | 状态 |
|---|---|
| 不重启宿主 / 不重打包 | ✅ 未做 |
| 不发真实模型调用 | ✅ 未做（T4-05 整体推迟） |
| 不改既有路由行为 | ✅ `/api/agent-team` GET/POST 与 `/api/agent-team/model-dispatch` POST 未改动；既有 action 分支逐字节未动 |
| 不改宿主配置 / 模型白名单 / `package.json` 版本 | ✅ 未改（`version` 仍 `0.5.7`） |
| 不写 p0 数据库 | ✅ 未触碰（只读 URI，不存在即报 `RELATION_DB_NOT_FOUND`） |
| 不改旧账本（`tasks.json` / `project.json` / `goal.md` / `events.jsonl`） | ✅ 未改 |
| 不打印 / 落盘 / 提交宿主 token | ✅ 未做 |
| 写入边界 | ✅ 所有 harness 只写 `os.tmpdir()` 下的 `mkdtemp` 根；变异体副本建在实装包 `node_modules` 内并在测试后删除 |

**实测复核**：本批全部测试跑完后，真实仓库 `projects/workbench-v10/data/` 的
`relations.sqlite3` 的 `LastWriteTime` 仍为 **2026-11-24 20:45:05**、sha256 仍为
`B71A892619A461E705E7A4759DF157D45571B796F4040479135979D810E3419C` —— **本批未对其产生任何写入**。

---

## 9. 遗留与后续

1. **宿主 HTTP 层验收**：待用户授权重启后，按 §5② 的清单逐项验收。
   **本批已明确不重启**，故此项**待后续批次**。
2. **库位置的最终形态**：当前方案（B-2）假定关联库存在于 `<workspaceRoot>/projects/workbench-v10/data/`。
   若后续希望库彻底落在版本库之外，需要**新增宿主配置项**（用户授权后），届时 `createReadOnlyStore` 的
   `relationDbPath` / `loopDbPath` 已预留为可注入参数，改动面很小。
3. **`projects/workbench-v10/data/relations.sqlite3`（当前 0 行、由本批早期版本产生）**：
   按 Captain 的更正，它**不是**阶段二权威数据被破坏（阶段二基线不含 `data/`），而是 gitignore 覆盖的、
   可重建的本地产物。本批**不删除**它（Captain 停手指令期间不碰；且删除与否应由用户决定）。
   在 §3.3 的修复生效后，宿主新路由**不会**再触碰它。
4. **D-1 已闭环**（Captain 20:53:18）：映射迁移已执行，19/19 判据 PASS；
   本批只读路径已在迁移后的映射上重跑全部验证（§4.6），**结论不变**。

---

## 10. 证据文件清单

| 文件 | 作用 |
|---|---|
| `plugin/dsh-agent-team/src/host-readonly-store.js` | **本批新增**：只读访问器（B-2 修法） |
| `plugin/dsh-agent-team/src/index.js` | 新增 import 块 + 只读接线 + 两个新 action 的 dispatch |
| `tools/p4/p4-verify-modules.cjs` | 模块层 harness |
| `tools/p4/p4-verify-route.cjs` | 路由层 harness（真实 fetch handler） |
| `tools/p4/p4-verify-readonly-nowrite.cjs` | **守门**：只读路径不写（含「库非空时读出真实内容」） |
| `tools/p4/p4-mutation-test.cjs` | 变异体 harness（M1–M6） |
| `tools/p4/p4-forensic-create.cjs` | 只读路径落库的**取证**探针（§3.1 复现） |
| `tools/p4/p4-sqlite-ro-probe.cjs` | `node:sqlite` 只读能力探针（`mode=ro` / `immutable=1` 行为） |
| `tools/p4/p4-insert.cjs` | 按锚点插入 index.js 代码块（只写工作区 `plugin/dsh-agent-team/src/index.js`） |
| `tools/p4/p4-db-inspect.cjs` | 只读 DB 检视 |
