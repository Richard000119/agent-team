# P2-004 · 旧存储只读适配器

- 任务：P2-004（团队任务 t4，attempt 1，`attempt_id=9ddc2851-1ec4-4fa5-be91-99d405d72792`）
- 执行：eng-dev，2026-11-23 18:35 ~ 18:55 (+08:00)
- 结论：**通过**。新增 1 个模块 + 1 个测试 + 1 个证据脚本；15/15 测试通过；对真实工作区跑一遍后 7 份旧存储文件 sha256 逐字节不变。
- 证据命令：
  ```
  cd plugin/dsh-agent-team && node --test test/legacy-adapters.test.js
  node projects/workbench-v10/tools/p2004-inventory.mjs        # 只读，退出码 0 = 指纹一致
  node projects/workbench-v10/tools/p2004-inventory.mjs --json # 机器可读
  ```

---

## 0. Captain 补充约束的落实

| # | 约束 | 落实 | 证据 |
| --- | --- | --- | --- |
| 1 | 7 份旧存储一律只读，测试证明前后 sha256 逐字节不变 | 已落实 | 测试「只读路径不写盘」对 8 个文件做前后指纹比对；真实工作区 `fingerprint identical before/after: true` |
| 2 | 绝不碰 6 个被修改文件（index.js / management.js / manager-store.js / client.js / lib/client.js / package.json） | 已落实：只**读**它们理解语义，未改一行 | 本次新增文件仅 `src/legacy-adapters.js`、`test/legacy-adapters.test.js`、`projects/workbench-v10/tools/p2004-inventory.mjs`、本报告 |
| 3 | 数据权威表增量写入本报告，不写 .agent-teams / 账本 | 已落实 | 见 §2；脚本只读映射与源码，不写任何存储 |
| 4 | decisions.json 孤儿判定要给可复核证据 | 已落实 | 见 §4（写入方普查 + 12/12 空 + 反向用例） |
| 5 | 任务引用用 (missionId, taskId) 复合语义 | 已落实 | 本模块不建任务引用表；`p0.identities` 只以只读方式计数，不把 `entity_id` 当 taskId 使用（见 §5 L3） |
| 6 | 拿不到的数据写 unknown + 原因码 | 已落实 | workspaceId→projectId 恒返回 `unknown` + `WORKSPACE_NOT_IN_MAPPING`（附 `detail`）；缺位 store 返回 `STORE_ABSENT` |

## 1. 产出

| 文件 | 说明 |
| --- | --- |
| `plugin/dsh-agent-team/src/legacy-adapters.js` | 只读适配器（仅 `node:sqlite` / `node:crypto` / `node:fs` / `node:path`，无第三方依赖） |
| `plugin/dsh-agent-team/test/legacy-adapters.test.js` | 15 条用例，全部在 `os.tmpdir()` 临时根目录内 |
| `projects/workbench-v10/tools/p2004-inventory.mjs` | 对**真实工作区**跑一遍并打印权威表增量；纯只读，退出码表示指纹是否一致 |
| `projects/workbench-v10/artifacts/P2-004-adapters.md` | 本报告 |

公共 API：

```js
createLegacyAdapters({ root, mapping, decisionSources }) → {
  json:   { management, attention, outcomes, org },   // inspect() / read() / count(field)
  sqlite: { p0, dispatch },                           // verifyReadOnly() / counts() / query(SELECT)
  projectIdForWorkspace(wsId), knownWorkspaces(),
  auditDecisions(), inventory(), fingerprint(),
  write(), save()                                     // 一律抛 READ_ONLY
}
```

## 2. 数据权威表增量（V09-03 S5~S11）

实测来源：`node projects/workbench-v10/tools/p2004-inventory.mjs`（2026-11-23 18:52 运行）。

| # | 存储 | 实测路径 | 当前写入方 | 权威 / 定位 | 实测数据量 | 只读适配器结论 |
| --- | --- | --- | --- | --- | --- | --- |
| S5 | `decisions.json` | `projects/<slug>/decisions.json` | **无写入方**（唯一写入点是建项目时初始化为 `{"decisions":[]}`，`agent_team.py:178`） | **孤儿存储**：不是任何事实来源；技术决策权威在 `management.json.contexts[].decisions` | 12 个项目 / 12 个文件 / 全部 0 条 / 0 损坏 | `status=ok`，`reasonCode=ORPHAN_NEVER_WRITTEN` |
| S6 | `management.json` | `.agent-team-manager/management.json` | 插件 `managerStore`（reserve / finish / saveContext / addDecision） | 项目背景 7 字段 + 技术决策 + 命令投递回执；**不权威**命令运行时结局与任务状态 | **文件不存在**（目录未创建） | `STORE_ABSENT` |
| S7 | `attention.json` | `.agent-team-manager/attention.json` | 插件 `attentionStore` | 人工事项与人工优先级覆盖；账本派生项是投影，不落盘 | 文件不存在 | `STORE_ABSENT` |
| S8 | `outcomes.json` | `.agent-team-manager/outcomes.json` | 插件 `createCommandOutcomes` | 运行时观测（spliced/claimed/turn/end）；不回写任何库 | 文件不存在 | `STORE_ABSENT` |
| S9 | `org.json` | `.agent-team-manager/org.json` | 插件 `orgStore`（**未安装**） | 组织归属/模板/历史；不代表「可控制」 | 文件不存在 | `STORE_ABSENT` |
| S10 | `p0.sqlite3` | `.agent-team-workbench-p0/p0.sqlite3` | `p0-store.py`（p0-bind / draft-save / reference-freeze / plan-confirm / plan-cancel） | 稳定身份（identities）、草稿与计划版本、引用冻结、确认历史、请求幂等 | 155 648 B；8 张表；`user_version=1`；journal=delete | `status=ok`；只读探针写入被拒 |
| S11 | `dispatch.sqlite3` | `.agent-team-model-dispatch/dispatch.sqlite3` | 插件 `createDispatchStore`（prepare / confirm / status） | 一次模型分派的预演/确认/占用与幂等；不代表实际模型或供应商执行 | 32 768 B；3 张表；`user_version=2`；journal=delete | `status=ok`；只读探针写入被拒 |

p0 / dispatch 逐表行数（只读 `counts()`）：

- p0：`bindings=1`、`identities=41`、`drafts=0`、`draft_versions=0`、`confirmations=0`、`confirmation_events=0`、`references_store=0`、`requests=1`
- dispatch：`occupancy=0`、`records=0`、`requests=0`

与 V09-03 的一致性：S6~S9 的「文件不存在」、S10 的 identities=41 / bindings=1 / requests=1、S11 全 0，**与 V09-03 §1 表格逐项吻合**；S5 由「10/10 为 0 条」更新为实测 **12/12 为 0 条**（项目数从 10 增至 12，判定不变）。

## 3. 只读保证（三重）

1. **表层**：每个适配器 `readOnly:true` + `Object.freeze`；`assertReadOnly()` 扫描整条原型链——
   - 出现 `put/set/mutate/append/persist/upsert/insert/drop/truncate/rename/move/chmod/touch/reset/clear/commit/rollback/writeFile/update` 任一名称 → 拒绝该适配器；
   - `write/exec/save/create/delete/remove` 必须存在且**实际调用会抛 `READ_ONLY`**，否则拒绝该适配器；
   - 没有 `__frozen` 标记 → 拒绝（防止事后追加写方法）。
2. **文件层**：JSON 只用 `readFileSync`；SQLite 用 `file:…?mode=ro&immutable=1` + `{readOnly:true}`。
   - 为什么要 `immutable=1`：实测普通 `mode=ro` 打开 WAL 库时会在库旁边**新建 `-shm`/`-wal` 影子文件**（违反「不产生文件」）；加 `immutable=1` 后实测目录内容前后一致。
   - `query()` 只接受 `SELECT` 开头的语句，`DELETE/UPDATE/DROP/CREATE` 一律 `READ_ONLY`。
3. **行为层**：`verifyReadOnly()` 在只读连接上尝试 `SAVEPOINT … CREATE TABLE __p2004_write_probe`，记录 `writeProbeAccepted=false` 与错误码，并比对打开前后自身 sha256。

实测结果（真实工作区）：

```
p0      : opened=true journal=delete probeAccepted=false sha256=94fd183fcd016cacc39f2fde1f11da961b0dcfbe4784968c269e53323b91a180
dispatch: opened=true journal=delete probeAccepted=false sha256=7ea54bbaf54a2998a733fa03160238a4daf912dfabe6a0dcd6efd34507da32fc
fingerprint identical before/after: true
```

## 4. decisions.json 孤儿判定（可复核证据）

**判定**：孤儿存储。名义上是「技术决策日志」，实际**没有任何写入方**，因此不能作为任何事实来源。

复核证据 1 —— 源码写入点普查（`auditDecisions()` 的 `writerHits`，逐行扫描指定源码）：
```
writer-ref agent_team.py:178  atomic_json(dest / "decisions.json", {"decisions": []})
```
即：全仓库对 `decisions.json` 的唯一写入发生在**新建项目**时初始化为空数组；此后无任何代码写该文件。
（`manager-store.js` 的 `addDecision` 写的是 `management.json.contexts[].decisions`，不是这个文件；本次扫描确认该文件内 0 处出现字符串 `decisions.json`。）

复核证据 2 —— 磁盘现状：12 个项目目录、12 个文件、**全部 `{"decisions": []}`（空）**、0 损坏、`nonEmpty=0`。

复核证据 3 —— 反向用例（防止「永远报 0」的假阳性）：测试「decisions.json 反向用例」往一个项目写入 1 条决策，`auditDecisions()` 立即报 `nonEmpty=1 / emptyFiles=1`——说明统计真实反映磁盘内容，不是硬编码。

复核方式（第三方可复现）：
```
node -e "const a=require('fs').readdirSync('projects').filter(d=>require('fs').existsSync('projects/'+d+'/decisions.json'));console.log(a.length)"
Select-String -Path agent_team.py -Pattern "decisions\.json"      # 只有第 178 行
```

## 5. workspaceId → projectId

规则：**只查 P2-002 的 `mappings.json`**，输入只有 workspaceId，不与 slug / 目录名 / 环境变量建立任何关联。

实测（真实映射 `mappingId=f079dc92-…`）：

```
knownWorkspaces: 0
projectIdForWorkspace('2d1c6e40-0000-4000-8000-000000000000')
  → { status: 'unknown', projectId: null,
      reasonCode: 'WORKSPACE_NOT_IN_MAPPING',
      detail: '映射表 workspaceEnvironment.workspaceIdUnknownReason=WORKSPACE_ID_NOT_HOST_PROVIDED' }
projectIdForWorkspace('workbench-v10') → unknown（不把 slug 当 workspaceId）
projectIdForWorkspace('')             → unknown, reasonCode=WORKSPACE_ID_MISSING
未提供映射                            → unknown, reasonCode=MAPPING_NOT_LOADED
```

原因说明：P2-002 的映射表 `projects[].primaryWorkspaceId = null`（宿主未提供 workspaceId，全部记 `WORKSPACE_ID_NOT_HOST_PROVIDED`），因此**当前没有任何 workspaceId 可映射**。这是如实结论，不是缺陷。宿主提供真实 workspaceId 并完成显式 rebind 后，`createWorkspaceResolver` 会自动生效（测试已用带 `primaryWorkspaceId` 的 fixture 验证 known 分支）。

映射表若自相矛盾（同一 workspaceId 指向两个 projectId），`createWorkspaceResolver` 直接抛 `ADAPTER_INVALID`(409)，不静默取其一。

## 6. 测试结果（实测）

```
cd plugin/dsh-agent-team && node --test test/legacy-adapters.test.js
→ tests 15 / pass 15 / fail 0
```

| # | 用例 | 覆盖点 |
| --- | --- | --- |
| 1 | 适配器表层只读 | readOnly / 冻结 / 伪造写方法被拒 / 未冻结被拒 / 写方法不拒绝写入被拒 |
| 2 | 任何写入入口抛 READ_ONLY(405) 且不产生文件 | 6 个适配器 + facade 的 write/exec/save；目录内容前后一致 |
| 3 | SQLite 只接受 SELECT | SELECT 正常；DELETE/DROP/UPDATE/CREATE 全拒 |
| 4 | **只读路径不写盘** | 8 个存储文件 sha256+字节数前后逐字节相等；p0/dispatch 目录不新增 `-wal`/`-shm` |
| 5 | 缺位不创建空库/空文件 | 4 个 JSON + 2 个 SQLite 全返回 STORE_ABSENT；`.agent-team-manager` / p0 / dispatch 目录**未被创建** |
| 6 | p0 / dispatch 只读 URI + 写拒绝 + sha256 不变 | `mode=ro` URI、写探针被拒、表名与行数、文件指纹不变 |
| 7 | 损坏 SQLite 识别且不覆盖 | 垃圾字节文件 → 打开期即 `STORE_CORRUPT`；文件字节原样 |
| 8 | 路径越界被拒 | `../outside.json` → `PATH_ESCAPE`(403) |
| 9 | workspaceId→projectId 走映射；无映射 unknown+原因码 | known 分支 / 未命中 / 空值 / 传入 slug 不命中 / 无映射 |
| 10 | 真实 mappings.json 形状：workspaceId=null 不冒充 | `knownWorkspaces=[]`，任意 UUID 与 slug 都返回 unknown |
| 11 | decisions 孤儿判定 + 证据 | 12 风格 fixture：全空、writerHits 只有初始化那一行 |
| 12 | decisions 反向用例 | 故意写 1 条 → `nonEmpty=1`，证明不是硬编码 0 |
| 13 | inventory 覆盖 7 份 + 缺位带原因码 | 行数/编号/必填字段/数据量/原因码 |
| 14 | 契约常量与 V09-03 编号一致 | S5~S11 |
| 15 | 可重复运行 | 连续三轮 inventory 完全一致；指纹不变；临时目录清理 |

## 7. 边界与已知限制

| # | 限制 | 说明 |
| --- | --- | --- |
| L1 | 不接线宿主 | 本阶段只建适配层；`src/index.js` 零改动，无 HTTP 路由 |
| L2 | `immutable=1` 的语义代价 | 该标志告诉 SQLite「文件不会变」。若**宿主同时在写** p0/dispatch，只读连接可能读到旧页。实测这两个库当前无人写（journal=delete、行数稳定），且阶段二规定旧库只读；若将来出现并发写，应改回 `mode=ro` 并接受 `-shm/-wal` 影子文件（此时需在报告里说明）。 |
| L3 | 不解析 p0 的 `identities` 业务含义 | 只做行数统计与按表只读查询；`entity_id` 不当作 taskId 使用（任务身份仍走 `(missionId, taskId)`） |
| L4 | `management.json` / `attention.json` / `outcomes.json` / `org.json` 当前不存在 | 适配器返回 `STORE_ABSENT` 而不是「空库」；一旦出现即可读，无需改代码 |
| L5 | `decisions.json` 的写入方普查依赖调用方传入源码 | `decisionSources` 由调用方显式给定（脚本里是 `agent_team.py` + `manager-store.js` + `attention.js`）。新增写入方需要重新扫描，`p2004-inventory.mjs` 已固定扫描这三份 |
| L6 | 不做 `PRAGMA integrity_check` 全库校验 | 只做打开期可读性探测；深检开销大且对只读审计非必要 |
| L7 | 未验 T2-07 的 HTTP 403 | T2-07 需要路由层，属 P2-005 范围；本任务只交付其**边界前提**（适配层可证只读）。按团队口径需标注「未在真实宿主验收」 |

## 8. 给下游（P2-005）的使用约定

1. 读旧存储请走 `createLegacyAdapters()` 返回的适配器，不要另开连接，否则绕过 `STORE_CORRUPT` / `STORE_ABSENT` 的降级语义与影子文件保护。
2. 「没有数据」与「没有文件」必须区分：`status=absent` 不等于「空数组」。
3. workspaceId 一律经 `projectIdForWorkspace()`；拿到 `unknown` 时按 `reasonCode` 展示原因，**不要**回退到 slug 匹配。
4. 新对象（Assignment/Attempt/Submission/Review）写 P2-003 的关系库；旧存储只读，禁止双写同一业务字段（V09-03 R2/R3）。