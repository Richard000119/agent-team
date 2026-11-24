# P2-002 · Project / Mission 稳定身份映射表与反填迁移

- 任务：P2-002（团队任务 t2，attempt 1，负责人 eng-architect）
- 契约依据：V09-02 §1.1 / §1.3 / §5.2、V09-05 **D-2**、方案 **§五.2**；验收判据 V09-04 §2.2 的 **T2-01 / T2-02**
- 执行时间：2026-11-23 17:53 ~ 18:05 (+08:00)
- 结论：**通过**。实测 **12 个项目目录**，反填 **12 条 mission 映射 + 1 条 project**；预览行数 = 12，`missionId` 去重后 = 12，`projectId` 去重后 = 1；重复执行后映射文件**逐字节相同**；迁移前后旧账本 **48 文件 diffCount = 0**（`RESULT: ZERO-CHANGE`，events 231 行既有行 0 变更）。
- 硬边界遵循：未安装依赖、未重启宿主、未调用 `agent_team.py`、未启动真实 Agent、未改任何 `project.json/tasks.json/goal.md/events.jsonl`、未改 `p0.sqlite3`（sha256 前后一致）。

---

## 1. 产出清单

| # | 文件 | 作用 |
|---|---|---|
| 1 | `plugin/dsh-agent-team/src/project-identity.js` | 身份模块：确定性派生、只读观测、严格装载、受控写入、不变量校验、预览渲染、提交（JSDoc 逐条标注契约条款出处） |
| 2 | `plugin/dsh-agent-team/test/project-identity.test.js` | 16 条测试（全部通过），覆盖不透明性、唯一约束、幂等、账本零写、损坏文件、停止规则 |
| 3 | `projects/workbench-v10/tools/project-identity-migrate.mjs` | CLI：`preview` / `apply` / `render` / `check`（仅 `node:` 内置模块，无需安装） |
| 4 | `projects/workbench-v10/mappings.json` | **映射本体**（新建文件，不是账本；`sha256=43f90b2c…b95d3614`，12 496 字节） |
| 5 | `projects/workbench-v10/reports/p2-002-preview.txt` | 首次反填预览（逐项映射清单，12 行） |
| 6 | `projects/workbench-v10/reports/p2-002-preview-rerun.txt` | 二次运行预览（证明幂等：新增=0） |
| 7 | `projects/workbench-v10/reports/p2-002-mappings.md` | 由 `mappings.json` 渲染的映射清单（给人工复审用） |
| 8 | `projects/workbench-v10/reports/p2-002-mapping-before.txt` | 迁移前旧账本快照（48 文件 / 231 events 行） |
| 9 | `projects/workbench-v10/reports/p2-002-mapping-after.txt` | 迁移后旧账本快照 |
| 10 | `projects/workbench-v10/reports/p2-002-mapping-diff.txt` | 前后对比：`diffCount = 0` |
| 11 | `projects/workbench-v10/reports/p2-002-p0-crossref.json` | p0 身份的只读导出（missionId 派生来源，见 §5） |
| 12 | 本文件 `artifacts/P2-002-mapping.md` | 报告 |

> 零变化对比复用了 P2-001 的 `tools/ledger-hash.mjs`（未作任何修改），并把结果写入新的报告文件，不覆盖 P2-001 的基线文件。

---

## 2. 契约对齐（V09-02 §1.1 / §1.3 / §5.2）

| 契约条目 | 落地位置 | 实测证据 |
|---|---|---|
| §1.1 `projectId` 与目录路径、`slug`、`workspaceId` 均无关 | `deriveProjectIdForWorkspace()`（uuidv5），`validateMapping()` 反射检查 `IDENTITY_LEAKS_SLUG/PATH/WORKSPACE` | 12 个 `missionId` 均不含任何 `legacySlug`（PowerShell 独立复核 `missionId contains slug = 0`）；全部 ID 均为 UUID v5 形态 |
| §1.1 `*Id` 一律为不透明稳定标识 | 全部 ID 由 RFC 4122 v5 派生，非路径/非目录名 | `all ids UUID-shaped = True` |
| §1.3 `missionId` 新生成且永不变 | 一旦写入即冻结；二次运行只认 `legacySlug` 已有行，**不重算** | 二次运行 `已存在=12 / 新增=0`，文件逐字节相同 |
| §1.3 `legacySlug` 保留原 slug 原文 | `observeProjectDir()` 取**目录名原文**；`project.json.slug` 不一致时只记录问题不改值 | `legacySlug distinct = 12`，与磁盘目录名一一对应 |
| §5.2 C1 三者互不替代 | `mappings.json` 中 `projectId` / `primaryWorkspaceId` / `legacySlug` 分列，独立字段 | `project.primaryWorkspaceId = null` + `primaryWorkspaceIdUnknownReason = WORKSPACE_ID_NOT_HOST_PROVIDED` |
| §5.2 C3 界面默认一对一（一个工作区 = 一个项目） | 首次反填**每次运行只铸一个 projectId**，12 个 mission 共用 | `project rows = 1`，`projectId distinct = 1` |
| §5.2 C4 账本物理位置不变，靠映射表连接 | 只读 `projects/<slug>/…`，映射落到独立 `mappings.json` | 旧账本 diffCount = 0 |
| §1 缺失值必须带 `unknownReason` | `workspaceId` / `createdAt` / `name` / `workspaceIds` 全部带原因码 | `check` 输出 `不变量自检=PASS` |
| §6 状态词表 | `active/completed/archived`，超出词表记违规 | `状态词表检查=PASS` |

### 2.1 workspaceId：为什么写 unknown（不是偷懒）

V09-02 §1.2 明确规定 **只有宿主是 `workspaceId` 的权威**，插件/账本不得自造。

实测发现盘上存在**四个不同的 UUID**，任何一个都不能冒充 `workspaceId`：

| 来源 | 值 | 是什么 |
|---|---|---|
| 宿主注册表 `workspaceRegistry` | **本任务无法获取**（不重启、不连宿主，本轮无此调用） | 唯一合法的 `workspaceId` |
| `p0.sqlite3` → `bindings.workspace_key` | `9fb74ca6-2831-495b-aa4f-3453710a44cd` | p0 自有的"工作区键"，**不是**宿主 `workspaceId` |
| `p0.sqlite3` → `bindings.project_id` | `55ead5e5-eccb-4f87-bae9-c2acbba63684` | p0 自有的 project id，与 V09-02 冻结的 project 不是同一对象 |
| `p0.sqlite3` → `bindings.registry_id` | `b97b1daf-a1ab-43a4-a607-0c9572b4a241` | p0 记录的 registry 标识，**未经宿主确认** |

因此：

```json
"workspaceEnvironment": {
  "workspaceId": null,
  "workspaceIdSource": "host:not-supplied（本工具不推测：目录名/路径/p0 registry 均不作为 workspaceId）",
  "workspaceIdUnknownReason": "WORKSPACE_ID_NOT_HOST_PROVIDED"
}
```

`primaryWorkspaceId` / `workspaceIds[]` 同样带 `unknownReason`（后者为 `WORKSPACE_ID_REQUIRES_HOST_ARITY`：一个项目对应几个工作区必须由宿主/用户给出，不能由本工具猜）。
宿主提供真实 `workspaceId` 后，`--workspace-id <id>` 或后续 rebind 迁移即可接上；`projectId` 的铸造输入（`identityMint.inputValue`）已明文记录，改写必须走**新代际**，不得就地覆盖。

---

## 3. 逐项映射清单（实测，12 行 = 12 个磁盘项目目录）

`projectId` 全部为 `9db3a25d-9880-5287-a46b-972ddece09ff`（单一项目；一个工作区 = 一个项目）。

| # | legacySlug | missionId | 账本 status | missionId 来源 | p0 entity_id |
|---|---|---|---|---|---|
| 1 | team-smoke | `3c1ceafe-bca1-5dda-8990-48cfccdce176` | completed | p0 身份派生 | `dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57` |
| 2 | todo-api | `da59d7d2-17d9-5a4e-985a-19cc6cd6f557` | active | p0 身份派生 | `0f664b06-f636-428c-90db-24baa47136fe` |
| 3 | workbench-acceptance | `a6aea467-83e5-57c0-946d-963b7b0fa54b` | active | 首次反填生成 | —（p0 未登记） |
| 4 | workbench-install-052 | `d696f4a5-936f-5535-ac61-55ef63d010bc` | active | p0 身份派生 | `4a18fc38-ec7a-4cee-a6cd-4765831ee7e5` |
| 5 | workbench-live-readonly | `99568bf6-0881-5a06-8bfd-a76f70f54ed2` | completed | p0 身份派生 | `099022b6-33db-436b-a4af-066e6b9ea960` |
| 6 | workbench-p0 | `28fa76e2-e256-55f3-b4f4-09c9904aa8ca` | completed | p0 身份派生 | `76dd1b61-a147-4ea9-9316-edca09260619` |
| 7 | workbench-upgrade | `d3ff587e-ea3e-5ee1-af6f-15a619678eb4` | completed | p0 身份派生 | `6580c885-da26-4727-8da0-67b99cdf053d` |
| 8 | workbench-v06 | `8c7fadbc-fe12-560e-a4bc-9f32fa5f368f` | completed | p0 身份派生 | `52e0d9f4-cb49-409f-a0d5-72defc46ebb0` |
| 9 | workbench-v07 | `2125ec7f-a1b7-5bd7-91ca-f5a7250a13e5` | completed | p0 身份派生 | `dac67719-827f-465e-b8ab-4fa359bfbe46` |
| 10 | workbench-v08 | `ebdfd022-de7d-58ea-8c9a-14db5549c757` | completed | 首次反填生成 | —（p0 未登记） |
| 11 | workbench-v09 | `863dd511-bedf-5782-b54f-9d75798694e3` | completed | 首次反填生成 | —（p0 未登记） |
| 12 | workbench-v10 | `d9c462ee-90f3-5c4f-8770-f25e2c59f771` | active | 首次反填生成 | —（p0 未登记） |

**项目数对照（P2-001 §2.1 的提醒已照办）**：`tasks.json` 里 P2-002 验收文字的举例名单只有 9 个，而磁盘实际 12 个。本工具**不硬编码任何名单**，`listProjectDirs()` 直接 `readdirSync(projects/)`，所以 `workbench-acceptance`、`workbench-install-052`、`workbench-live-readonly` 三个"名单外"项目也被完整映射。

### 3.1 计数（幂等与唯一性一次性给出）

| 指标 | 实测 |
|---|---|
| 磁盘项目目录数 | **12** |
| 预览行数 | **12** |
| mission 行数 / 去重 missionId | **12 / 12** |
| 去重 `(projectId, legacySlug)` | **12** |
| project 行数 / 去重 projectId | **1 / 1** |
| 映射内 p0 身份行 / 唯一 `(workspaceKey, entityId)` | **8 / 8** |
| `missionId` 中含 `legacySlug` 的行数 | **0** |

> 计数来源说明：预览里的汇总取自**合并后的映射文档**（`computeStats`），不是计划数组；随后的 PowerShell 独立复核（不复用工具输出）结果一致：
> `mission rows=12 / missionId distinct=12 / projectId distinct=1 / legacySlug distinct=12 / project rows=1 / disk project dirs=12`。

---

## 4. 旧账本零变化（T2-01）

### 4.1 命令（capatin 指定流程，已按序执行）

```bat
:: 迁移前
node projects\workbench-v10\tools\ledger-hash.mjs snapshot --out projects\workbench-v10\reports\p2-002-mapping-before.txt --label p2-002-mapping-before
:: 迁移后
node projects\workbench-v10\tools\ledger-hash.mjs snapshot --out projects\workbench-v10\reports\p2-002-mapping-after.txt  --label p2-002-mapping-after
:: 对比
node projects\workbench-v10\tools\ledger-hash.mjs compare --before projects\workbench-v10\reports\p2-002-mapping-before.txt --after projects\workbench-v10\reports\p2-002-mapping-after.txt --out projects\workbench-v10\reports\p2-002-mapping-diff.txt
```

### 4.2 原始输出

```text
[ledger-hash] snapshot label=p2-002-mapping-before
[ledger-hash] projects=12 files=48 (ok=48 missing=0) bytes=485956 eventLines=231
[ledger-hash] wrote projects/workbench-v10/reports/p2-002-mapping-before.txt

[ledger-hash] snapshot label=p2-002-mapping-after
[ledger-hash] projects=12 files=48 (ok=48 missing=0) bytes=485956 eventLines=231
[ledger-hash] wrote projects/workbench-v10/reports/p2-002-mapping-after.txt

[ledger-hash] wrote projects/workbench-v10/reports/p2-002-mapping-diff.txt
[ledger-hash] diffCount = 0 ({})
```

`p2-002-mapping-diff.txt` 全文：

```text
# workbench-v10 · 旧账本快照对比报告 (P2-001)
# before: p2-002-mapping-before @ 2026-11-23T09:53:31.332Z
# after : p2-002-mapping-after @ 2026-11-23T10:04:27.185Z
# 差异数 diffCount = 0
# 分类: {}
# 项目新增: (无)
# 项目消失: (无)
# events 行: before=231 after=231 新增=0 变更=0
# RESULT: ZERO-CHANGE

(无文件级差异)
```

`compare` 退出码 **0**（0=零差异）。**迁移窗口就是上面两个时间戳之间**，期间发生了：`apply`（首次反填）、两次空转 `apply`、`render`；全部 48 个账本文件的 sha256、字节数、mtime 均未变化。

### 4.3 第二道证据：同进程复核

`apply` 每次都会在提交前后各自算一遍 48 个账本文件的 sha256：

```text
[migrate] 同进程账本复核: 文件 48 个 / 变化 0 个
```

两次空转 `apply` 的结果同样是 `变化 0 个`。

---

## 5. missionId 为什么是"派生"而不是"随机生成"

V09-02 §4.6 指出：p0 的 `identities`（`entity_id` + `generation`，`src/p0-store.py:177`）是**唯一已存在的"稳定 ID + 代际"机制**，并要求把 mission/task 的稳定身份与它连接，**不互相改写**（V09-03 R9/R10）。

如果 P2-002 为 mission 随机生成一个 `missionId`：

- 8 个已在 p0 登记的 mission 就会出现**两套并存的身份**（p0 `entity_id` 与本次 `missionId`），这正是 V09-03 R1 要消灭的"第五套键"；
- P2-003 的 SQLite 关联库若要引用 p0 已登记的任务，将无法判断两者是否同一 mission；
- 同一工作区在第二台机器/第二次安装上重跑，会得到**不同**的 `missionId`，历史被劈成两半。

所以本实现：

| 情形 | missionId 生成方式 | 条数 |
|---|---|---|
| p0 `identities` 已登记该 mission（`active=1`，且 `originCreatedAt` 与账本 `created_at` 一致） | `uuidv5(NAMESPACE, "mission:<workspaceKey>/<entityId>")` | 8 |
| p0 未登记，且属**首轮反填**（映射为空） | `uuidv5(NAMESPACE, "mission-unregistered:<projectId>/<legacySlug>")`，仅在首轮铸造一次 | 4 |

- 派生仍是确定性的：同样的权威输入永远得到同一个 32 位 UUID，且 UUID 本身**不含**路径/slug/workspaceId 信息（§3.1 实测 `missionId contains slug = 0`），因此仍满足 §1.1 的"不透明"要求。
- p0 侧的**冲突语义被继承**：若 p0 `source_origin_json.originCreatedAt` 与账本 `project.json.created_at` 不一致，说明 p0 自己也认为这是"需要人工 reconcile"的状态（`p0-store.py:401` 会抛 `GENERATION_CONFLICT`），此时本工具**不派生、不新建**，该目录记为"停止(需人工)"。实测 8/8 全部一致，故 8 条全部采用 p0 身份。
- 本工具**从不调用** p0 的 `p0-bind` / `new-generation`：那会产生新代际，是身份变更，不是反填。

---

## 6. 幂等（重复执行不重复生成身份）

### 6.1 机制

1. **身份层**：`analyseProjects()` 先看 `legacySlug` 是否已有映射行；有则直接复用（`action=existing`），**不重算** `missionId`。
2. **合并层**：`mergePlanIntoMapping()` 对 `existing` 行不写任何字段。
3. **文件层**：若本轮无新增，`createdAt` / `updatedAt` / `workspaceEnvironment.observedAt` 全部保持不变 → **整个文件逐字节相同**。

### 6.2 实测

```
首次 apply : 写入 mappings.json bytes=12496 sha256=6162e0d272f873153db1ba6e6cbc3055c17742a80ed404b74344df948a8e4aa2
             project 行=1（唯一 1） mission 行=12（唯一 12）  本轮新增=4 采用p0身份=8 已存在=0 停止=0
二次 preview: 本轮 新增=0 采用p0身份=0 已存在=12 停止=0
             "本轮未生成任何新身份：重复执行不新增行（幂等）。"
二次 apply  : 本轮新增=0 采用p0身份=0 已存在=12 停止=0
三次 apply  : 写入 sha256=43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614
四次 apply  : 写入 sha256=43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614
              PowerShell 复核 Get-FileHash：byte-identical=True
```

> 诚实说明：**第一次**空转（记录为"二次 apply"）确实把文件改写了——因为当时的实现还会刷新 `updatedAt`。这是本人在本轮发现的缺陷，已修复（`mergePlanIntoMapping` 仅在 `changed=true` 时推进 `updatedAt`，`observedAt` 仅在环境事实变化时推进），并补了回归断言"空转运行必须不改变映射文件任何字节"。因此当前报告的 sha256 是修复后（第三次起）的值 `43f90b2c…`，而**身份本身从首次写入后就没变过**——四次运行的 12 个 `missionId`、1 个 `projectId` 完全一致。

---

## 7. 测试（`node --test test/project-identity.test.js`）

```
ℹ tests 16
ℹ pass 16
ℹ fail 0
```

| # | 用例 | 覆盖的契约/判据 |
|---|---|---|
| 1 | `uuidv5 确定性与不透明性` | §1.1 不透明标识；RFC 4122 version/variant 位 |
| 2 | `身份派生与路径、slug、workspaceId 脱钩` | §1.1、方案 §五.2 |
| 3 | `workspaceId 缺失时写 unknown + 原因码` | §1.2、§1（空白串也不算 workspaceId） |
| 4 | `逐目录枚举：项目清单来自磁盘而不是硬编码名单` | P2-001 §2.1 提醒 |
| 5 | `反填：预览行数=实测项目数，ID 集合去重后数量不变` | **T2-02** |
| 6 | `幂等：二次执行不新增行，既有身份逐字不变` | **P2-002 验收 (4)**；含"空转逐字节相同" |
| 7 | `迁移不写任何旧账本文件` | **T2-01**（模块级：48 文件目录哈希前后一致） |
| 8 | `拒绝写旧账本与工作区外路径` | 防误用：4 个账本名 + `tasks.json.bak` + `projects/other/` 全部拒绝 |
| 9 | `损坏的映射文件不被静默覆盖` | T2-13 语义（报 `MAPPING_CORRUPT` 409，先备份再写） |
| 10 | `不变量校验能发现重复/悬空/越界状态与缺失原因码` | §7 不变量锚点 |
| 11 | `停止规则：身份丢失/不可读来源/失活身份一律不自动生成` | §7-10「不补造」 |
| 12 | `p0 不可读/失活/时间戳冲突时停止` | §7-10 + p0 `GENERATION_CONFLICT` 语义 |
| 13 | `采纳 p0 身份：大小写不敏感匹配 locator，legacySlug 保留目录名原文` | §1.3 |
| 14 | `预览行数等于项目目录数` | **T2-02** |
| 15 | `computeStats 与 findProjectBySlug` | 给 P2-004 适配器的查询面 |
| 16 | `observeProjectDir 只读，slug 漂移与非法 status 被记录` | §1.3 / §6 |

---

## 8. 偏离项与未覆盖边界（必须看）

### 8.1 与 V09-02 的偏离（显式列出）

| # | 偏离 | 理由 |
|---|---|---|
| D1 | **missionId 不是"随机新生成"，而是从 p0 `entity_id` 确定性派生** | 见 §5：随机生成会造出第五套键，违反 V09-03 R1/R9 的冻结方向。派生结果仍是 opaque UUID，`missionId` 对其余对象仍是不透明、稳定、永不变。**建议**：若契约方坚持"全新生成"，需同时把 p0 的 `identities` 改为引用新 ID，属阶段二/三的大改，不应在反填里做。 |
| D2 | **Project 粒度 = 一个工作区一个项目**，12 个 mission 共享 1 个 projectId | 直接落实 §5.2 C3「阶段一/二界面默认一对一」与 V09-05 D-2 第 1 步。代价：`workbench-v09` 与 `workbench-v10` 在业务上是两个项目，但当前仍挂在同一 project 下；跨工作区/多项目归并被 §5.2 C5 明确排除在本轮之外。 |
| D3 | `Project.name` / `primaryWorkspaceId` / `workspaceIds[]` 为 unknown | 账本 `project.json` 没有名字字段；宿主 `workspaceId` 本轮拿不到（§2.1）。全部带 `unknownReason`，未用空串冒充。 |
| D4 | `mappings.json` 放在 `projects/workbench-v10/`（与一个 tracker 项目目录同居） | 复用现有物理位置，避免本阶段新增存储布局（§5.2 C4「不做全量存储重构」）。工具内部用 `assertMappingPath()` 把该目录与“账本目录”显式区分，写入白名单仅 `projects/workbench-v10/`。**副作用**：该目录本身也出现在 `projects/` 枚举里，预览同样给它一行（它确实是带账本的 12 个项目之一）。 |
| D5 | p0 身份通过**只读导出文件**交叉核验，而不是进程内直读 SQLite | 见 §9-1。判定规则（一致性校验、冲突即停）未放松。 |

### 8.2 未覆盖边界

| # | 边界 | 影响 / 说明 |
|---|---|---|
| B1 | 宿主真实 `workspaceId` 未取得 | 已在 §2.1 说明；补上后需 `--workspace-id` 重跑或执行 rebind 迁移 |
| B2 | “映射为空 + p0 未登记”被判为**首轮反填**并允许生成 | 这是唯一的自动生成窗口；之后若再出现未登记目录，工具会**拒绝**（无法区分“新建项目”与“身份丢失”）。真实盘 12 个目录在首轮一次性全部完成，因此当前不存在残留窗口 |
| B3 | p0 `locator` 与目录名**大小写不敏感**匹配 | Windows 目录名大小写不敏感；`legacySlug` 仍保存原文。若未来出现仅大小写不同的两个目录，需人工处理（当前无） |
| B4 | `p0.sqlite3` 的 33 条 task 身份未纳入映射 | 任务身份属 P2-003（`(missionId, taskId)` 范围），本任务只做 Project/Mission（§5.2 C4）。p0 mission 与 task 的关系已由 `parent_mission_id` 保留 |
| B5 | `decisions.json`、`attention.json`、`org.json` 未触碰 | 属 P2-004 适配器范围；本工具只读 4 个账本文件 + 只读 p0 导出 |
| B6 | 并发 | 本工具不做账本锁（不取 `.agent-team.lock`，避免干扰 CLI）；`apply` 用 `--preview`/checkpoint 的**观测指纹**做一致性校验：预览后磁盘变了就拒绝（退出码 3）。并发 `agent_team.py` 写入仍可能穿插，届时以 `ledger-hash compare` 为准 |
| B7 | mtime 精度 | 同 P2-001 B6；零变化结论以 sha256 为准 |

---

## 9. 已知问题与处置（不掩盖）

1. **本 runtime 无法在进程内解析 SQLite**。`node:sqlite` 不可用，安装驱动被硬边界禁止，本人手写的只读 B-tree 解析器在本机 `p0.sqlite3` 上读不出正确页（`bindings` 显示 1 条但 `identities` 解析失败）。为避免"猜"，我**删除**了该解析器，改为在交付物中提供**只读导出** `reports/p2-002-p0-crossref.json`（见下），并保留完整的失败即停行为：交叉引用缺失/不可读时，工具会拒绝生成任何身份（实测：`IMPORT_INCOMPLETE`，退出码 2，0 条写入）。
2. **交叉引用的独立核对**：导出用 `sqlite3.connect('file:...p0.sqlite3?mode=ro', uri=True)`，执行 `PRAGMA query_only` 后只发 `SELECT`；读取前后 `p0.sqlite3` sha256 均为 `94fd183fcd016cacc39f2fde1f11da961b0dcfbe4784968c269e53323b91a180`（155 648 字节，mtime 仍为 `2026-11-23T04:25:15Z`）→ **未写入 p0 库**。8 条 mission 身份的 `originCreatedAt` 与对应 `project.json.created_at` 逐条一致。
3. **首轮空转曾改写文件**（§6.2 已说明）：已修复并加回归断言；修复前的 sha256 `6162e0d2…` 仅出现在首次写入，身份值从未变化。

---

## 10. 给下游（P2-003 / P2-004）的接口

```js
import {
  loadMappingDocument, findProjectBySlug, findProjectByWorkspaceId,
  computeStats, validateMapping, isOpaqueId, LEDGER_FILES,
} from '../../plugin/dsh-agent-team/src/project-identity.js'

const { mapping } = loadMappingDocument('projects/workbench-v10/mappings.json')
findProjectBySlug(mapping, 'workbench-v10')      // → { mission, project }
findProjectByWorkspaceId(mapping, <hostWsId>)    // 宿主提供后可用
```

约定：

- `missions[].missionId` 是**跨存储**的稳定键，P2-003 的关联表请直接引用它，不要另生成；
- `mappings.json` 是**唯一逻辑身份权威**；账本仍是 `task.status` 的权威（V09-02 §4.1）。两者不得双写同一业务字段；
- 未映射的目录/工作区一律返回 `unknown` + 原因码，**禁止**回退到"用目录名当 ID"（P2-004 验收原文）。

---

## 11. 复现命令（在仓库根 `D:\技术研发部\agent-team` 下逐条执行）

```bat
:: 1) 单元测试（16 条）
pushd plugin\dsh-agent-team && node --test test\project-identity.test.js & popd

:: 2) 预览 → 提交 → 自检（重复执行第 3 步可验证幂等）
node projects\workbench-v10\tools\project-identity-migrate.mjs preview
node projects\workbench-v10\tools\project-identity-migrate.mjs apply --preview projects\workbench-v10\reports\p2-002-preview.txt
node projects\workbench-v10\tools\project-identity-migrate.mjs check
node projects\workbench-v10\tools\project-identity-migrate.mjs render --out projects\workbench-v10\reports\p2-002-mappings.md

:: 3) 旧账本零变化（迁移前后各一次 snapshot，再 compare）
node projects\workbench-v10\tools\ledger-hash.mjs compare --before projects\workbench-v10\reports\p2-002-mapping-before.txt --after projects\workbench-v10\reports\p2-002-mapping-after.txt
```

退出码：`migrate` 0=成功 / 1=校验失败 / 2=用法或拒绝写入 / 3=预览与磁盘不一致；`ledger-hash compare` 0=零差异 / 1=有差异 / 2=用法错误。

---

## 12. 回归影响核查（全量测试）

`node --test test/*.test.js`（插件全量）：

| 运行条件 | tests | pass | fail | skip |
|---|---|---|---|---|
| 原样（环境缺 `TEAM_TEST_PYTHON`） | 203 | 198 | 4 | 1 |
| **补 `TEAM_TEST_PYTHON` = 打包 Python** | 203 | **199** | **3** | 1 |

剩下的 3 个失败全部是 **`the delivered bundle is exactly generated from the workspace source`**：

- 位置：`test/command-outcome-client.test.js:457`、`test/model-client.test.js:455`、`test/p0-client.test.js:143`
- 原因（实测，不是推测）：把 `src/client.js` 按 `scripts/build.mjs` 的规则重新生成，与已交付的 `lib/client.js` **不一致**，首个分歧在 `lib/client.js` 第 1575 行，`src/client.js` 比交付产物多 3 805 字节（多出 `userDecisionTasks` 等前端逻辑）。
- 判定：**与本任务无关**。P2-002 未修改 `src/client.js`、`lib/client.js`、`scripts/build.mjs`，也无任何前端/大页面改动（硬边界）；且 `src/index.js / core.js / management.js` 中 `project-identity` 的引用次数 = **0**，新模块**没有接入宿主路径**（阶段二"不改大页面"，接线留给后续阶段）。
- 建议：这属于**阶段一之前就存在的源码/交付包漂移**（需 `node scripts/build.mjs` 重新构建才能消除），**不在 P2-002 范围内**，也不应在本轮被悄悄"顺手修掉"。请 P2-006 独立复审确认该结论。

`host.test.js` 单独复核（把 `DSH_PROFILE_DIR` 指向工作区源码副本 + 链接真实 `@deepseek-ai` 依赖 + 配置 `TEAM_TEST_PYTHON`）：**5 / 5 通过**。说明原样本下的 500 是**测试环境前置条件缺失**（`TEAM_TEST_PYTHON` 未设置 → python 桥不可用），不是回归。

本项目自身的测试：`test/project-identity.test.js` **16 / 16 通过**。

---

## 13. 最终判定快照（收尾复跑，全部为原始输出）

```text
node projects\workbench-v10\tools\ledger-hash.mjs compare --before ...before.txt --after ...after.txt
[ledger-hash] diffCount = 0 ({})
compare-exit=0 (0=ZERO-CHANGE)

node projects\workbench-v10\tools\project-identity-migrate.mjs check
[migrate] 磁盘项目目录=12；其中带 project.json 的=12
[migrate] 映射 mission 行=12；未映射（有 project.json）=0
[migrate] 不变量自检=PASS
[migrate] 不透明标识检查=PASS
[migrate] 状态词表检查=PASS（active/completed/archived）
[migrate] missionId 来源：p0 身份派生=8，首次反填生成=4
check-exit=0

mappings.json  sha256 = 43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614
p0.sqlite3     sha256 = 94fd183fcd016cacc39f2fde1f11da961b0dcfbe4784968c269e53323b91a180（= 迁移前，未写入）
```