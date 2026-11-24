# P4-004 · 独立复审报告（T4-01 … T4-03）

> **任务**：T4-04（任务表 `t4`）· 交付物键 `P4-004-review`
> **复审人**：qa-reviewer-m3（独立复审方）
> **attempt 1**：`e371ba89-5b0c-4f20-a2d4-7394c5148527`（2026-11-24 20:48–20:57 +08:00）→ verdict **needs_revision**
> **attempt 2**：`cbb73c7e-885f-43ad-a7d0-723e693b30e2`（2026-11-24 21:03–21:08 +08:00）→ verdict **pass**
> **上位契约**：`projects/workbench-v11/artifacts/P4-000-wiring-contract.md`（下称 **P4-000**）
> **复审对象**：T4-01（`P4-001-identity-migration.md`）/ T4-02（`P4-002-host-wiring.md`）/ T4-03（`P4-003-host-handshake.md`）
>
> **本批边界（Captain 裁定，与 P4-000 §P4-000a 一致）**：宿主重启**未授权** ⇒ 宿主 HTTP 新路由 ⛔ 本批不做；
> 真实模型调用闭环 ⛔ 本批整体推迟 ⇒ **本复审零模型调用**。
>
> **attempt 2 说明**：attempt 1 出具 `needs_revision`（硬阻断 B-1：T4-02 交付物缺失；另 D-1…D-4 文档漂移）。
> 随后 eng-dev 于 21:02:39 交付 `P4-002-host-wiring.md`，eng-architect 于 21:00 修订 `P4-001a`，
> qa-tester-m3 于 21:02:47 修订 `P4-003`。attempt 2 对全部四项发现**逐条复验并确认已闭合**。

---

## §0 结论摘要（先读这一段）

| 维度 | 结论 |
| --- | --- |
| **T4-01（身份迁移设计 + 落盘）** | ✅ **通过** —— 方案自洽、判据可执行且**具备判别力**、D-1 四要素齐全、**未就地改写**、零破坏成立；**迁移当前已生效**（19/19 PASS） |
| **T4-02（实装补齐 + 注册只读路由）** | ✅ **通过** —— 交付物已补齐（30 835 B / 581 行）；复审方**独立复跑其 4 个 harness，全部 exit 0**，含变异体 6/6 被断言捕获；§1 sha256 表 5/5 逐条复现 |
| **T4-03（真实宿主握手验证）** | ✅ **通过** —— 独立复测**逐项复现**其 ① 层全部结论；attempt 1 指出的状态码错误已更正 |
| **批次总体** | ✅ **pass** —— attempt 1 的**全部 5 项发现（B-1 + D-1…D-4）已闭合**；仅余 1 处低 severity 残留（L542「400」）与 1 项文档整洁性建议 |

> **复审纪律声明**：本复审**不把「模块层验证通过」表述为「宿主已接线完成」**；
> 不把「宿主既有能力已验证」表述为「新模块已在宿主中生效」。
> 凡标 ⛔ 者，均为 P4-000 §P4-000a 明确排除在本批之外者，**不计为本批失败**。

### §0.1 attempt 1 → attempt 2 发现闭合情况

| # | attempt 1 发现 | severity | 闭合方式 | 复审复验 |
| --- | --- | --- | --- | --- |
| **B-1** | `P4-002-host-wiring.md` 不存在 | blocker | eng-dev 21:02:39 交付（30 835 B / 581 行 / sha `1f7113be…`） | ✅ **已闭合**，见 §5 |
| **D-1** | P4-001a §6 裁定表仍把已撤回 K-3 列为生效裁定 | medium | P4-001a L266 改为 `~~K-3~~ ★ … 已撤回` 并指向 §4.7.5 | ✅ **已闭合** |
| **D-2** | P4-001a §2 执行器指纹过期 | low | L35 更新为 `19923 B / 8d4d252a…`，L36 旧指纹标「已失效」 | ✅ **已闭合** |
| **D-3** | P4-003 §3.2 指纹表过期且缺新模块 | low | P4-003 §3.2 补 `host-readonly-store.js` 行、`index.js` 更新为 `f1d8a098…`/39 388 B，并自标「上表指纹已过期」 | ✅ **已闭合** |
| **D-4** | P4-003 §5.4 反事实状态码 400 → 应为 403 | low | P4-003 L505-511 更正为「实测状态码为 403」，并说明 400/403 同属授权层 | ⚠️ **已闭合**，但 L542 残留一处「400」（见 §7.1 R-1） |

---

## §1 复审方法与独立性

### §1.1 复审手段（三类，全部只读 / 零模型调用）

| 手段 | 脚本 | 性质 |
| --- | --- | --- |
| 宿主真机复测（认证） | `reports/p4-t4-review-probe.mjs` | 经认证真机调用，**核对具体字段值** |
| 读取器兼容性反事实 | `reports/p4-t4-reader-compat.mjs` | 真实读取器 + TEMP 副本，**从不触碰真实映射文档** |
| 只读保证与路由接线静态核验 | `reports/p4-t4-readonly-check.mjs` | 进程内 `import()` + TEMP root |
| 判据执行器复跑 | `reports/p4-criteria.mjs`（既有，非本复审新增） | 19 条判据全跑 |
| 文件/哈希/时间戳核验 | PowerShell `Get-FileHash` / `Get-Item` / `Get-ChildItem` | 只读 |

### §1.2 独立性声明

- 复审**未修改**任何被审交付物（`P4-001` / `P4-003` / `mappings.json` / p0 / 旧账本 / 实装包）。
- 本复审新增文件**仅限** `projects/workbench-v11/reports/p4-t4-*.mjs`（4 个探针）与本文件。
- 复审全程**未触碰** `model-dispatch` / `model-dispatch-*` 任何 action ⇒ **零模型调用**。
- 宿主 token 仅在内存中流转，**未打印、未落盘**；仅记录可取证元数据（长度 43、命中 69 次、末次行号 63 314）。

### §1.3 ⚠ 并发事实（重要，影响本报告的可复现性）

复审期间（20:49–20:56）**另一成员（eng-architect）正在并发改写同一批文件**。实测时间线：

| 时刻 | 事件 |
| --- | --- |
| 20:49:26 | `mappings.json` 第一次改写（sha `6784d602…`，`schemaVersion=2`） |
| 20:49:06 / 20:49:21 | `host-readonly-store.js` / `index.js` 落盘（实装包同步） |
| ~20:50–20:52 | 第一次改写被**回滚**（sha 回到 `43f90b2c…`） |
| 20:52:56 | `p4-criteria.mjs` 被改写（C-19 改为「读取器兼容性」） |
| **20:53:18** | `mappings.json` **第二次改写并生效**（sha `673936c8…`，`schemaVersion=1`） |
| 20:53:21 | 新增 `P4-001a-criteria-and-rulings.md` |
| 20:54–20:56 | `P4-001` 持续修订（59 943 B → 71 500 B） |

⇒ **本报告的结论以 20:56:34 的实测快照为准**；复审方在 20:55 曾观测到文件处于「已回滚」瞬时态，
故所有结论均**重跑复测**，未采信单次观测。

---

## §2 T4-01 复审：身份迁移（`P4-001-identity-migration.md`）

### §2.1 D-1 四要素逐项核验（P4-000 §1）

| D-1 要求 | 复审实测（live `mappings.json`，sha `673936c8…`） | 判定 |
| --- | --- | --- |
| 宿主权威 `55ead5e5-…` 为准 | `projects[1].projectId = 55ead5e5-eccb-4f87-bae9-c2acbba63684`，`generationRole="current"`；12/12 `missions[].projectId` 全部指向它 | ✅ |
| **不得就地改写** | `projects[0]` **原记录保留**，仅加 `generation=1` / `generationRole="historical-alias"` / `supersededBy=NEW` / `status="archived"`；`identityMint` **原文未动** | ✅ |
| 保留旧 ID 为历史代际别名 | `projects[0].projectId` 仍为 `9db3a25d-9880-5287-a46b-972ddece09ff` | ✅ |
| 留痕：旧→新映射 | `migration.from=9db3a25d…` / `to=55ead5e5…` | ✅ |
| 留痕：迁移原因 | `reason=HOST_AUTHORITATIVE_PROJECT_ID` + `reasonDetail` + `authority` | ✅ |
| 留痕：迁移时间 | `migratedAt=2026-11-24T12:53:18.814Z` | ✅ |
| 留痕：生效范围 | `scope` 非空 + `preservedAs` | ✅ |
| 未迁移引用点为零 | C-6 = **0**（当前身份槽位内旧 ID 出现次数）；C-7 = **16**（别名留痕位 4 + `projectIdPrevious` 12） | ✅ |

> **C-6/C-7 双向判据设计正确**：单向「0 命中」会把「抹掉历史」误判为通过；单向「必须出现」会把「残留旧引用」误判为通过。
> 两者同时成立才通过 —— 本复审**认可该设计**，并已用反事实确认（见 §2.3）。

### §2.2 ★ 判别力独立复验（本复审最关键的一项）

判据「能通过」不等于判据「有判别力」。复审方独立构造**反事实对照**：

| 对照组 | 复审实测结果 | 推论 |
| --- | --- | --- |
| 改前态（`43f90b2c…`） | **15 FAIL / 4 PASS**，退出码 1 | 判据不会对「什么都没做」放行 ✅ |
| 改后态（`673936c8…`） | **19 PASS / 0 FAIL**，退出码 0 | 判据能通过正确产物 ✅ |
| `schemaVersion=2` 反事实 | `loadMappingDocument` → `corrupt={"message":"mappings.json schemaVersion=2 不受支持"}`，`mapping === null` | **判据现在能抓住该违规** ✅ |

### §2.3 ★ K-3 撤回的正确性 —— 独立反事实实证（本复审最高价值发现）

P4-001 §4.7.5 记载 Captain 于 20:53 撤回 K-3（`schemaVersion` **不** 1→2）。复审方**独立验证该撤回正确**，未采信任何自述：

1. `plugin/dsh-agent-team/src/project-identity.js:38` → `export const MAPPING_SCHEMA_VERSION = 1`（**读取器契约版本硬编码为 1**）；
2. 同文件 `:740` → `throw identityFault('MAPPING_SCHEMA_UNSUPPORTED', 500, ...)`；
3. 复审方自建**迁移态 TEMP 副本**并分别以 `schemaVersion=1` / `2` 送入**真实读取器**：

| 反事实 | 实测 |
| --- | --- |
| `schemaVersion=1`（当前态） | `loadMappingDocument` → `corrupt=null`；`validateMapping` → `ok=true`, `violations=[]`；`createMappingResolver().missions()` → **12 条，全部携带 NEW projectId** |
| `schemaVersion=2`（K-3 原裁定） | `corrupt={"message":"mappings.json schemaVersion=2 不受支持"}`，`mapping === null` ⇒ **下游全部消费者失效** |

⇒ **K-3 撤回是正确的**：原裁定会使映射文档对真实读取器**不可读**，从而让新路由的 `openHostStores()` 抛
`MAPPING_UNREADABLE`/503，整条 `relation-read` / `loop-read` 路径失效。
**这是 Captain 在复审压力下主动纠正的实质缺陷**，应予正面记录。

### §2.4 零破坏独立复核

| 对象 | 复审实测 | 期望 | 判定 |
| --- | --- | --- | --- |
| p0 `p0.sqlite3` sha256 | `94fd183fcd016cacc39f2fde1f11da961b0dcfbe4784968c269e53323b91a180` | 与批次前一致（mtime `2026-11-23 12:25:15`，**早于本批**） | ✅ |
| 旧账本 `tasks.json`/`project.json`/`goal.md`/`events.jsonl` | 20:30 之后被修改者 **0 个** | 0 | ✅ |
| 改前备份 | 2 份（`…12-49-26-960Z.json`、`…12-53-18-814Z.json`），sha **均为** `43f90b2c…`（与基线**字节相同**） | 保留可回溯 | ✅ |
| 迁移执行器幂等守卫 | `p4-migrate-projectid.mjs:53-60`：已迁移则 `exit 2`；`schemaVersion !== 1` 则 `exit 2` | 防重复 / 防错版本 | ✅ |
| C-17 / C-18 | `diffs=0` / `changed=0 missing=0` | 逐行 / 逐文件值级 | ✅ |

### §2.5 结论

T4-01 **通过**。方案自洽、判据可执行且具判别力、K-3 撤回经独立反事实证实正确、迁移已生效且零破坏成立。
**遗留**：§7.1 文档漂移（不影响实现正确性）。

---

## §3 D-2 / D-3 边界遵守核验

| 裁定 | 复审核验 | 判定 |
| --- | --- | --- |
| **D-2**「先只跑 p0 已登记者 8 个中的 1 个」 | 本批**未执行**任何真实任务闭环 —— 宿主 `p0-read` 实测 12 个 mission 的 `identityStatus` **全为 `unregistered`**（§6.2），故无可跑的已登记者；D-2 事实上**未启动**（不构成违反，但**也未兑现**） | ⏸ 未启动（受宿主语义缺陷阻断，见 §6.3） |
| **D-3**「真实模型调用上限 1 次」 | 本批**零**模型调用：复审方未触碰 `model-dispatch*`；`GET /api/agent-team` → `p0.modelActual="unknown"`、`p0.execute=false` | ✅ 未超限（额度未动用） |
| 宿主重启 | **未重启**。原宿主进程 `StartTime=2026-11-24 13:44:26~29`，而实装 `index.js` mtime `20:49:21` ⇒ 进程**早于**文件 ⇒ 新路由必然未加载 | ✅ 与 P4-000 §P4-000a 一致 |

---

## §4 T4-01 复审结论（逐项）

| 项 | 判定 | 依据 |
| --- | --- | --- |
| 迁移方案自洽、无未决选型 | ✅ | §4.1/§4.2/§4.4/§4.5 全表 |
| D-1 四要素齐全 | ✅ | §2.1 |
| 不就地改写 + 留别名 | ✅ | §2.1 |
| missionId 不重派生（K-1） | ✅ | 12 个 missionId 与改前**逐一相同**（C-14 PASS） |
| p0 不自洽**如实留痕**、不伪造一致（K-2/K-5） | ✅ | `p0BindingConsistency.consistent=false` + 三原因码齐全（C-9/C-10 PASS） |
| 判据可执行（本机无 `jq` 问题已修） | ✅ | node 执行器 `p4-criteria.mjs`，退出码语义 0/1/2 |
| 判据具判别力 | ✅ | §2.2 三态齐备 |
| K-3 撤回正确 | ✅ | §2.3 反事实实证 |
| 零破坏 | ✅ | §2.4 |
| **文档自洽性** | 🟡 | **§7.1** |

---

## §5 T4-02 复审：实装补齐 + 只读路由

### §5.1 ✅ 交付物已补齐（attempt 1 硬阻断 B-1 闭合）

| 项 | attempt 1 | attempt 2 实测 |
| --- | --- | --- |
| `projects/workbench-v11/artifacts/P4-002-host-wiring.md` | **不存在**（全仓 0 命中） | **存在**：30 835 B / **581 行** / sha256 `1f7113bef2bf1135d21200ac98e0634c6e5695f9a13181dd404fae2ceaedcc6e` / mtime `21:02:39` |
| 任务 `t2` 状态 | `in_progress` | **completed** |
| 合同 `readSet` 声明 | 明确包含该文件 | ✅ 已满足 |

⇒ **B-1 闭合。** 复审方已按 attempt 1 提出的 4 类解除条件逐条核对（见 §5.2），**全部满足**。

### §5.2 ✅ 解除条件逐条核对 + 独立复验

**attempt 1 提出的 4 类解除条件 → 交付物对照：**

| # | 解除条件 | P4-002 对应位置 | 复审独立复验 |
| --- | --- | --- | --- |
| ① | 各模块**改前（工作区）sha256** 与**改后（实装包）sha256** 对照 | §1 表格（5 行，含字节数与「一致」列） | ✅ **逐条复现**：5/5 双侧哈希与字节数**完全吻合**（见下表） |
| ② | `index.js` 路由注册的**精确行号** | §1 注（实装 `src/index.js` L28 = `import { createReadOnlyStore } from './host-readonly-store.js'`） | ✅ 复核 L28 属实；dispatch 分支在 L461-464 |
| ③ | 只读性的**实证证据**（含「未建库」与「写不可达」） | §3.1–§3.4（缺陷取证 + B-2 修法 + 缺失表达）、§4.3（守门断言）、§4.5（Captain 独立复核） | ✅ **独立复跑 4 个 harness 全部 exit 0**（见 §5.2.1） |
| ④ | 显式声明**宿主未重启 ⇒ 新路由未生效** | §0 表「宿主 HTTP 层新路由 ⛔ 未验证 —— 待用户授权重启后验收」；§5② 明写「不得表述为『宿主已接线完成』」 | ✅ 措辞准确，且与本复审 §8 证据分级一致 |

**① 各模块 sha256 对照表 —— 复审实测（工作区 src / 实装包 src 逐文件重算）：**

| 文件 | 字节 | P4-002 声明 | 复审实测（工作区 = 实装包） | 一致 |
| --- | --- | --- | --- | --- |
| `relation-store.js` | 85 348 | `dffba2a3…` | `dffba2a3…` | ✅ |
| `loop-store.js` | 41 777 | `d9c5054b…` | `d9c5054b…` | ✅ |
| `project-identity.js` | 54 720 | `b500f157…` | `b500f157…` | ✅ |
| `host-readonly-store.js` | 18 423 | `a76de560…` | `a76de560…` | ✅ |
| `index.js` | 39 388 | `f1d8a098…` | `f1d8a098…` | ✅ |

⇒ **5/5 逐字节一致**，两侧哈希**完全吻合**（复审方独立重算，非采信 t2）。

### §5.2.1 ★ 四个 harness 独立复跑（复审方实跑，非采信 t2 自述）

复审方以正确环境变量（`P4_INSTALLED` / `P4_SOURCE` / `P4_WORKSPACE`）复跑 `tools/p4/` 下的四个 harness：

| harness | P4-002 声明 | **复审实测** | 判定 |
| --- | --- | --- | --- |
| `p4-verify-modules.cjs` | `EXIT=0` / `ALL_MODULE_LEVEL_CHECKS_PASSED` | `EXIT=0` / `ALL_MODULE_LEVEL_CHECKS_PASSED` | ✅ |
| `p4-verify-route.cjs` | `EXIT=0` / `ALL_ROUTE_LEVEL_CHECKS_PASSED` | `EXIT=0` / `ALL_ROUTE_LEVEL_CHECKS_PASSED` | ✅ |
| `p4-verify-readonly-nowrite.cjs` | `EXIT=0` / `READ_ONLY_POPULATED_GUARD_PASSED` | `EXIT=0` / `READ_ONLY_POPULATED_GUARD_PASSED` | ✅ |
| `p4-mutation-test.cjs` | `EXIT=0` / `ALL_MUTANTS_CAUGHT 6 / 6` | `EXIT=0` / `ALL_MUTANTS_CAUGHT 6 / 6` | ✅ |

**关键实测输出（只读不写守门）：**
```
DATA_FILES_AFTER_READS ["relations.sqlite3"]
SHA_BEFORE 1152f6089c0bfcd44d9300a6b2ccc71a SHA_AFTER 1152f6089c0bfcd44d9300a6b2ccc71a
ASSERT_OK the database bytes are UNCHANGED by the read
ASSERT_OK no -wal / -shm shadow file was created by the read (immutable=1)
```
⇒ **读取前后库字节完全不变，且无 `-wal`/`-shm` 影子文件** —— 只读保证在真实执行路径上成立。

**变异体 6/6 全部由断言捕获**，其中 **M6（把只读访问器换回写 store）由「只读不写守门」捕获**（`nowrite=fail`）
⇒ 该守门**确实会响**，不是摆设（M1–M5 亦均由**断言失败**捕获，而非加载崩溃）。

> **复审方一处自查纠错**：初次复跑四 harness 全部 `EXIT=1`（`paths[0] must be of type string`）。
> 复审方核查 `p4-verify-modules.cjs:9-11,17` 确认系 harness 依赖 `P4_INSTALLED`/`P4_SOURCE`/`P4_WORKSPACE`
> **环境变量**、而复审方首次调用未设置 ⇒ **是复审方的调用方式错误，不是实现缺陷**。
> 补齐环境变量后 4/4 通过。**如实记录该自查过程。**

### §5.3 ✅ 「§7 A 问」独立复核：`index.js` 全文无写 store 调用

P4-002 §7 断言「`index.js` 全文**已无** `createRelationStore` / `createLoopStore` 的调用（仅注释中提及历史原因）」。
复审方用**区分注释与实调用**的解析复核（逐行判定是否以 `//` 开头）：

```
comment-mentions=2   live-call-lines=0
```

⇒ **完全属实**：2 处均在 `index.js:20-21` 的**注释块**内（说明为何**故意不用**写 store），**实调用 0 处**。

### §5.4 ✅ §5⑤ 「`mission_task` 不属可 list 对象」独立复核

P4-002 §5⑤ 主动声明「`mission_task` 被 `KIND_UNKNOWN` 拒绝是**符合契约的预期行为，不是缺陷**」，以免复审误判。复审方**独立验证**：

| 检验 | 复审实测 | 判定 |
| --- | --- | --- |
| 写 store `KINDS`（`relation-store.js:56`） | `["assignment","attempt","submission","review"]` | — |
| 只读 store `KINDS` | `["assignment","attempt","submission","review"]` | ✅ **与写 store 逐元素相同** |
| `'mission_task' in 写 store KINDS` | `false` | ✅ **写 store 同样不把它列为可 list 对象** |
| 阶段三冻结契约（`P3-001-loop-contract.md:28,118`） | `relation.mission_task(mission_id,task_id)` —「**仅关联键，不复制 Task 状态**」；表定义 `{store:"relation.sqlite", table:"mission_task", fields:[mission_id,task_id,created_at], owner:"RS"}` | ✅ **确为关系链接表，非可 list 对象** |

⇒ **只读 store 的 `KINDS` 与写 store 完全一致，未引入任何读语义偏移**；`mission_task` 的数量经 `counts().missionTask` 暴露（写库与只读库一致）。
**认可 P4-002 §5⑤ 的判断 —— 非缺陷。**

### §5.5 ✅ §8 硬边界声明独立复核

| 边界声明 | 复审实测 | 判定 |
| --- | --- | --- |
| 「本批未对真实仓库 `relations.sqlite3` 产生任何写入」 | 118 784 B / mtime **2026-11-24 20:45:05**（= 本批测试**之前**） / sha256 `b71a892619a461e705e7a4759df157d45571b796f4040479135979d810e3419c` —— 与 P4-002 §8 声明值**完全一致** | ✅ |
| `data/` 无 `-wal`/`-shm` 残留 | 目录内仅 `relations.sqlite3` 一个文件 | ✅ |
| 该文件为 gitignore 覆盖的未跟踪产物 | `git status --short projects/workbench-v10/data/` **空**；`git ls-files` **0 行** | ✅ 与 Captain 公开更正一致 |
| 「不改旧账本」 | `projects/**/{tasks.json,project.json,goal.md,events.jsonl}` 在 20:30 后改动 **0 个** | ✅ |
| 「不写 p0」 | p0 sha256 `94fd183f…`、mtime **2026-11-23 12:25:15**（**早于本批**） | ✅ |
| 「不发真实模型调用」 | 复审方自身零调用；宿主 `p0.modelActual="unknown"`、`execute=false` | ✅ |

### §5.6 ⚠ 次要项：`legacy-adapters.js` 未入实装包（观察项，维持 attempt 1 判断）

| 项 | 实测 |
| --- | --- |
| 工作区有、实装包无 | `legacy-adapters.js`（27 372 B，mtime `2026-11-23 18:37:26`） |
| 是否在宿主加载图上 | **否** —— `index.js`（工作区与实装包）**均未** import 它 |
| 是否本批引入 | **否** —— mtime 早于本批（11-23） |
| 影响 | **无功能影响**；P4-002 §1 注亦已说明「未被 `index.js` import，故无需复制」 |

⇒ 记为**观察项**，不构成失败。

### §5.7 ✅ T4-02 结论

**通过。** 交付物已补齐且**满足 attempt 1 提出的全部 4 类解除条件**；
其声明的 sha256 对照表（5/5）、4 个 harness 的退出码、只读性实证、硬边界声明，
**复审方全部独立复现**；`index.js` 无写 store 实调用的断言与 `mission_task` 的契约符合性判断**经独立验证属实**。

**仍为 ⛔ 未验证（与 P4-000 §P4-000a 一致，不计为本批失败）**：宿主 HTTP 层新路由（待授权重启后验收）。

---

## §6 T4-03 复审：真实宿主握手验证（`P4-003-host-handshake.md`）

### §6.1 交付物完整性

| 项 | 复审实测 | 与 t3 声明 | 判定 |
| --- | --- | --- | --- |
| 文件 sha256 | `5cb0e1f0d9ef7988426a3878e8b2f5b16f2441b2e6181b485b8f9020de8452f1` | 相同 | ✅ 未被改动 |
| 字节数 / 行数 | 47 765 B / 673 行 | 47 765 B / 674 行 | ✅（行数差 1，末行空行计法差异，非内容差异） |

### §6.2 ★ ① 层独立复测（认证真机，逐项核对**字段值**而非状态码）

复审方经认证调用真实宿主，逐项比对：

| 断言 | t3 声明 | 复审实测 | 判定 |
| --- | --- | --- | --- |
| `GET /api/agent-team` | 200，`version=0.5.7` | 200，`version=0.5.7` | ✅ |
| `workspaces[]` 6 项 | `24730db3…`=agent-team/tracker=true；`b97b1daf…`=harness | **完全一致**（另 4 项 Desktop/helix-desk/aidvertaiser/ai-mail 亦一致） | ✅ |
| `defaultWorkspaceId` | `24730db3-…` | `24730db3-5382-4239-b570-8ab946ad1bd5` | ✅ |
| `p0.read/drafts` | `true/true`；`confirm/execute=false` | `read:true, drafts:true, confirm:false, execute:false, modelActual:"unknown"` | ✅ |
| `context` | `decisions=[]`、`source="manual"`、`updatedAt=null` | **完全一致** | ✅ |
| `org.project.workspaceId` | `24730db3-…` 命中 | `24730db3-5382-4239-b570-8ab946ad1bd5` | ✅ |
| `overview` | projects 6、attention 6、errors `[]` | projects=6、attention=6、errors=`[]` | ✅ |
| `overview` v11 告警 | SOURCE_INVALID / P1 | `kind=data status=open priority=P1`，detail = `No such file or directory: …\projects\workbench-v11\project.json` | ✅ |
| `p0-read` binding 三身份 | `projectId=55ead5e5…`、`workspaceKey=9fb74ca6…`、`registryWorkspaceId=b97b1daf…` | **三项全部命中** | ✅ |
| `p0-read` 顶层 | `identityStatus='identity_conflict'` + `IDENTITY_RECONCILIATION_REQUIRED`，`partial=true` | 完全一致 | ✅ |
| **12 个 mission 的 identityStatus** | **全为 `unregistered`** | `{"unregistered":12}` | ✅ |
| `confirmCapability` | `ACTOR_AUTHORITY_UNCONNECTED` | `{"available":false,"reason":"ACTOR_AUTHORITY_UNCONNECTED"}` | ✅ |
| 反事实（harness ID 调用） | **400** `WORKSPACE_FORBIDDEN` | 错误码 `WORKSPACE_FORBIDDEN` 一致，但**实际 HTTP 状态码为 403**（t3 记为 400） | ⚠ **见 §6.4** |

### §6.3 根因定位核验（本复审逐行核对源码）

t3 断言根因在 `p0-store.py:415` 守卫提前 return，跳过 `:418-425` 身份映射循环。复审方**逐行读取**该文件：

- `:415` → `if b['canonicalPath']!=str(root) or b['registryWorkspaceId']!=req['workspaceId']:` ⇒ 提前 return ✅ **行号精确**
- `:416` → 置 `identityStatus='identity_conflict'`、追加 `IDENTITY_RECONCILIATION_REQUIRED`、`partial=True` ✅
- `:418-425` → `for m in s['missions']:` 身份映射循环（`:419` 取 mapping、`:422` 写 `missionIdentity` / `identityStatus`、`:423-424` 写 `taskIdentities`）✅ **行号精确**

⇒ **根因定位精确、可复现、与实测现象（12/12 unregistered）自洽**。
`b['registryWorkspaceId']`（`b97b1daf…`，harness）≠ `req['workspaceId']`（`24730db3…`，agent-team tracker）⇒ 守卫必然触发。

**归属判定核验**：t3 将其判为「宿主侧语义缺陷，**非本批引入、非本批回归**，本批不实施」，修复方向 ②。
复审方**认可该归属** —— `p0-store.py` mtime 为 `2026-11-20 12:06:19`，**早于本批（11-24）**，本批未改动该文件，
故**确非本批引入**；且回滚后行为不变，**确非回归**。

### §6.4 ✅ 状态码更正已采纳（attempt 1 的 D-4）

| 项 | t3 初版记载 | **attempt 2 现状** | 复审复验 |
| --- | --- | --- | --- |
| 反事实探针（harness ID 调 `p0-read`）的 HTTP 状态码 | **400** `WORKSPACE_FORBIDDEN` | **403** `WORKSPACE_FORBIDDEN`（P4-003 L505-511 已更正，并加注「400 与 403 指向同一层（宿主授权层），**不影响**『唯一阻断点是 registry_id 不等』这一根因判断」） | ✅ **已闭合**；复审方本轮 live 探针再次实测 **HTTP 403**，与更正后一致 |

> ⚠ **残留 1 处**（低 severity，不影响结论）：P4-003 **L542** 仍写「已实测『用 `workspaceId=b97b1daf…` 调用 → 400 `WORKSPACE_FORBIDDEN`』」，
> 与同文件 L505-511 的更正**不一致**。⇒ 见 §7.1 **R-1**。

### §6.5 ③ 层「未重启」判定核验

| 证据 | 复审实测 | 判定 |
| --- | --- | --- |
| 实装包 `index.js` 已含新路由 | 磁盘实装 `index.js`（39 388 B，`20:49:21`）**含** `relation-read` / `loop-read` 分支（`index.js:461-464`） | ✅ |
| 宿主进程早于文件 | 原进程 `StartTime = 13:44:26~29` ≪ `index.js` mtime `20:49:21` | ✅ |
| 真机复测 | `relation-read` → **400** `{"ok":false,"error":"不支持的操作"}`；`loop-read` → 同 | ✅ 与 t3 一致 |

⇒ **「未重启」而非「接线错」的判定成立**，三重证据自洽。

### §6.6 ② 层模块层核验

| 项 | 复审实测 | 判定 |
| --- | --- | --- |
| 工作区 ↔ 实装包 | 5 个关键文件 sha256 **逐字节一致**（`index.js` `f1d8a098…`、`relation-store.js` `dffba2a3…`、`loop-store.js` `d9c5054b…`、`project-identity.js` `b500f157…`、`host-readonly-store.js` `a76de560…`） | ✅ |
| 只读保证 | §5.2 第 4–5 行 | ✅ |
| 零破坏 | §2.4 | ✅ |

> ⚠ **注意**：`index.js` 现为 **39 388 B / sha `f1d8a098…`**，与 P4-003 §3.2 记载的
> 「37 996 B / sha `b6b37e8d…`」**不同** —— 该差异源于 **20:49:21 的 `host-readonly-store.js` 接线改动**
> （t3 报告写于 20:48:05，**早于**该改动）。属**时间序差**，非篡改；但 P4-003 §3.2 的指纹表已过期，
> 计入 §7.1 漂移项。

### §6.7 T4-03 结论

✅ **通过**（含 1 项低 severity 状态码更正）。① 层全部核心断言经独立复测复现；根因定位精确；
③ 层「未重启」判定证据自洽；② 层只读与零破坏独立验证通过。

---

## §7 遗留发现（不阻断 T4-04 收口，但需清理）

### §7.1 文档漂移（2 项，均为**残留引用**，非实现缺陷）

> **复审方于 20:57–20:58 复查时，P4-001 与 P4-001a 均已被 eng-architect 再次修订**（P4-001 → 73 385 B / 745 行，
> sha `224235c6…`；P4-001a → 18 120 B / 239 行，sha `cabe62a7…`）。
> P4-001 中原先与 §4.7.0 矛盾的「当前 `mappings.json` 仍为改前态」「当前迁移尚未生效」**已被删除**
> （现为「迁移当前**已生效**」）。P4-001a 已加 **r3 补充（20:58）**，明确标注
> 「本文件 §2.1 的 C-19 行、§4.3、§4.4 的 M8、§8 的『未生效』表述**均为历史留痕**」。
> ⇒ 下列残留项是**该 r3 补充未覆盖到的边角**，属清理不彻底，**不影响实现正确性**。

| # | 位置 | 残留问题 | 影响 |
| --- | --- | --- | --- |
| *(attempt 1 的 D-1 / D-2 / D-3 / D-4 见 §0.1 —— 全部已闭合)* | — | — | — |

> **attempt 2 复验结论（21:03–21:08）**：**上表 D-1 / D-2 / D-3 / D-4 全部已闭合**。
> P4-001a L35/L36 指纹已更新并标旧值「已失效」；L75 的 C-19 行已划除并给出现行判据；
> L215 的 M8 已标注；**L266 的 K-3 裁定行已改为 `~~K-3~~ ★ … 已撤回（Captain 20:53），改为「保持 1`」`**。
> P4-003 §3.2 已补 `host-readonly-store.js` 行、`index.js` 更新为 `f1d8a098…` / 39 388 B，并自标「上表指纹已过期」；
> §5.4 已更正为 **403**。
> ⇒ **attempt 1 的全部文档漂移发现均已闭合。**

### §7.1.1 attempt 2 残留项（**均不阻断**，供后续批次清理）

| # | 位置 | 残留问题 | 严重度 | 影响 |
| --- | --- | --- | --- | --- |
| **R-1** | `P4-003-host-handshake.md` **L542** | 仍写「已实测『用 `workspaceId=b97b1daf…` 调用 → **400** `WORKSPACE_FORBIDDEN`』」，与同文件 **L505-511 已更正的「实测状态码为 403」** 不一致 | **低** | 同一文档内自相矛盾；**错误码正确、根因判断不变**。建议改为 403 |
| **R-2** | `P4-001a` §6 裁定表 `L266` | K-3 行虽已划除并标注撤回，但**同一表格的「主文档位置」列仍写 `§4.1.1`**（§4.1.1 本身已标注撤回） | **低** | 读者可能误以为 §4.1.1 仍有效；已由「已标注撤回」括注与 §4.7.5 兜底 |

> **复审方判断**：R-1 / R-2 均为**文档整洁性**问题，**不改变任何结论、不影响实现、不阻断本批收口**。
> 本项**不作为 findings 提交**（见 §9），仅作为后续批次的清理建议记录。

### §7.2 观察项（非缺陷）

| # | 项 | 说明 |
| --- | --- | --- |
| **O-1** | `legacy-adapters.js` 未入实装包 | 不在宿主 import graph 上，mtime 早于本批 ⇒ 无功能影响；若后续启用须补装 + 重启 |
| **O-2** | `projects/workbench-v10/data/relations.sqlite3`（118 784 B，`20:45:05`） | **Captain 的公开更正成立**：`.gitignore:12` 为 `*.sqlite3`；该文件**未被 git 跟踪**；阶段二权威基线 `p2-013-final.txt` 不含 `data/`；`P2-003-store.md:31` 载明「未新增数据库文件到仓库…结束时清理」。⇒ **非破坏**，是 gitignore 覆盖的新产物 |
| **O-3** | `run-suite.mjs` 退出码语义异常 | t3 已归因于并发会话的运行器改造、非本批引入；本复审**未复现**该异常（未执行该包装器），维持 t3 归因，不另作判定 |
| **O-4** | `p0-store.py` 编码乱码（`:416`/`:425` 中文串 mojibake） | 属**阶段二既有**文件（mtime `11-20 12:06`），非本批引入；不影响本批结论 |

---

## §8 证据等级总表（P4-000 §0 纪律）

| 结论 | 等级 | 依据 |
| --- | --- | --- |
| 宿主**既有**能力（`/api/agent-team` 各 action）已真机验证 | ✅ **A · 真实宿主级** | 复审方本人认证真机调用，核对字段值 |
| D-1 身份迁移已落盘且通过 19 条判据 | ✅ **文件层 + 真实读取器** | 真实 `project-identity.js` / `relation-store.js` 反事实 |
| 新模块**模块层**接线（import / 入口调用 / 只读） | ✅ **B · 模块层** | 进程内 `import()` + TEMP root 实测；**复审方复跑 4 个 harness 全 exit 0** |
| 新路由在**真实注册的 fetch handler** 上的行为（含错误码 404/409/400/403 与契约点名码） | ✅ **B · 路由层（进程内，非宿主 HTTP 端到端）** | `p4-verify-route.cjs` exit 0；`p4-mutation-test.cjs` 6/6 变异体被捕获 |
| **宿主 HTTP 新路由**（`relation-read`/`loop-read`） | ⛔ **C · 未验证** | 真机 400「不支持的操作」；宿主未重启（**P4-000 §P4-000a 明令本批不做**） |
| **真实模型调用闭环** | ⛔ **未验证（本批不做）** | 零模型调用；D-3 额度未动用 |
| **T2-07 / T2-12** | ⛔ **仍未在真实宿主验收** | P4-000 §0 纪律：本批通过**不构成**对其的验收 |

> **明确不做的表述**：
> ① 不得把「模块层验证通过」表述为「宿主已接线完成」；
> ② 不得把「宿主既有能力已验证」表述为「新模块已在宿主中生效」；
> ③ 不得把「D-1 迁移已落盘」表述为「p0 身份冲突已修复」——后者仍待宿主侧语义修正（方向 ②）。

---

## §9 阻断项与解除条件

| # | 阻断项（attempt 1 提出） | 解除条件 | 归属 | **attempt 2 状态** |
| --- | --- | --- | --- | --- |
| **B-1** | `P4-002-host-wiring.md` **不存在** ⇒ T4-02 无交付物可复审 | 产出该文件，含 4 类证据（模块双侧 sha256 对照 / `index.js` 路由行号 / 只读性实证含「未建库」与「写不可达」/ 显式声明宿主未重启 ⇒ 新路由未生效） | eng-dev（t2） | ✅ **已解除** —— 30 835 B / 581 行；4 类证据**逐条满足**（§5.2） |
| **B-2** | P4-001a 残留已撤回裁定引用（D-1 / D-2）+ P4-003 §3.2 指纹表过期（D-3） | 同步 §4.1.1 / §4.7.5 的撤回结论到 P4-001a §6；更新两处指纹 | eng-architect / qa-tester-m3 | ✅ **已解除**（§0.1、§7.1） |

> **attempt 2 结论：无剩余阻断项。** 余 R-1 / R-2 两处**低 severity 文档整洁性**残留（§7.1.1），
> **不改变任何结论、不阻断收口**，未作为 findings 提交。

---

## §10 复审结论

**verdict = `pass`**

- **T4-01** ✅ 通过 —— 独立反事实实证 K-3 撤回正确（`schemaVersion=2` ⇒ 文档对真实读取器**不可读**）、
  19/19 判据 PASS 且具判别力、D-1 四要素齐全、旧 ID 未就地改写、零破坏成立、迁移已生效；
- **T4-02** ✅ 通过 —— 交付物已补齐；其 §1 sha256 对照表 **5/5 逐条复现**，
  **4 个 harness 由复审方独立复跑、全部 exit 0**（含变异体 **6/6 被断言捕获**，M6 由只读不写守门捕获）；
  「`index.js` 无写 store 实调用」与「`mission_task` 符合契约」两项断言**经独立验证属实**；
  §8 硬边界声明**逐条复核成立**（真实仓库 `relations.sqlite3` 字节与 mtime 均未变）；
- **T4-03** ✅ 通过 —— ① 层核心断言全部独立复现；根因定位（`p0-store.py:415` / `:418-425`）**行号精确**；
  ③ 层「未重启」判定证据自洽；attempt 1 指出的状态码错误已更正（400 → 403）。

**放行结论**：本批可收口，**t5 解锁**。
**仍须遵守的表述纪律**：**不得**因本批通过而将 T2-07 / T2-12 视为已在真实宿主验收（P4-000 §0 纪律）；
**不得**把「模块层验证通过」表述为「宿主已接线完成」。

---

## §11 复审方新增证据清单

| 文件 | 用途 | 性质 |
| --- | --- | --- |
| `projects/workbench-v11/reports/p4-t4-review-probe.mjs` | 宿主认证真机复测（①/③ 层） | 只读、零模型调用 |
| `projects/workbench-v11/reports/p4-t4-reader-compat.mjs` | 读取器兼容性 + `schemaVersion` 反事实 | 只读、TEMP 副本 |
| `projects/workbench-v11/reports/p4-t4-readonly-check.mjs` | 只读保证 / 路由接线 / 错误分类静态核验 | 只读、TEMP root |
| `projects/workbench-v11/reports/p4-t4-tokdebug.mjs` | 认证 303+Set-Cookie 行为定位（诊断） | 只读 |
| `projects/workbench-v11/reports/p4-t4-kinds-faithfulness.mjs` | 只读 store `KINDS` 与写 store 契约一致性（attempt 2 新增） | 只读、进程内 import |
| `projects/workbench-v11/reports/P4-004-review.md` | 本报告 | 复审方新增 |

> **复审方完整性声明**：全程**未修改**任何被审交付物（`P4-001` / `P4-001a` / `P4-002` / `P4-003` /
> `mappings.json` / p0 / 旧账本 / 实装包）；新增文件**仅限**上表所列（均在 `projects/workbench-v11/reports/`）。
> 复审方**零模型调用**（D-3 额度未动用）；宿主 token 仅在内存流转，**未打印、未落盘**。

---

*（复审完成 · qa-reviewer-m3 · attempt `e371ba89-5b0c-4f20-a2d4-7394c5148527` · 2026-11-24 20:57 +08:00）*
