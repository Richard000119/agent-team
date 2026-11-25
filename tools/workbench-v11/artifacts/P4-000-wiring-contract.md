# P4-000 · 接线批次契约（真实宿主闭环最小验证）

> **状态**：已获用户裁定（2026-11-24 20:28）。**本批次是阶段四的第一个批次**，目标是让「源码与接口替身级」升级为
> **真实宿主级** —— 走通一个真实低风险任务的「指派—执行—提交—审核—验收」。
>
> **与阶段三的区别**：阶段三证明了**源码逻辑**正确；本批次证明**接线后真实宿主真的能跑通**。
> 阶段三全部证据为源码 + 接口替身级，**真实宿主未验收**（T2-07 / T2-12 仍标〔未在真实宿主验收〕）。
>
> ---
>
> ## ⚠️ P4-000a 范围更正（2026-11-24 20:35，用户裁定）
>
> **新发现的硬约束**：宿主以**静态 ESM `import`** 加载插件（`package.json` `main: ./src/index.js`；
> `src/index.js` 顶部 19 条静态导入），实装目录是 `node_modules\dsh-agent-team` 的**普通目录**
> （非 junction/symlink），**无热重载机制**。
> ⇒ **新增模块 / 修改 `index.js` 后，宿主必须重启才能生效。**
>
> **用户裁定（20:33）：暂不授权重启**（会中断用户当前的 DSH 会话）。
> ⇒ **本批次验收边界收窄为下表。**
>
> | 层 | 本批状态 |
> | --- | --- |
> | 宿主**既有**能力（`/api/agent-team` 各 action，认证后） | ✅ **本批真机验证** —— 本批核心价值 |
> | 新模块**模块层**（进程内 `import()` + 真实入口调用） | ✅ **本批验证** |
> | 宿主 HTTP 层**新路由** | ⛔ **本批不做** —— 待用户授权重启后验收 |
> | **真实模型调用闭环**（原 T4-05） | ⛔ **本批不做，整体推迟** |
>
> **D-3（1 次真实模型调用）的授权仍然有效但本批不使用** —— 推迟到授权重启后的下一批次。
> 本批**零模型调用**。
>
> **表述纪律**：不得把「模块层验证通过」表述成「宿主已接线完成」；
> 不得把「宿主既有能力已验证」表述成「新模块已在宿主中生效」。

---

## ⚠️ P4-000b 批次实况记录（Captain 2026-11-24 21:10 更新）

### 一、用户三项裁定的落地结果

| 裁定 | 内容 | 结果 |
| --- | --- | --- |
| **D-1** | projectId 以宿主权威 `55ead5e5…` 为准 | ✅ **已执行并生效**（20:53:18）。`mappings.json` sha256 `43f90b2c…` → `673936c8…`；19/19 判据 PASS exit 0。**K-3（`schemaVersion` 1→2）已撤回** —— 见下 |
| **D-2** | 先只跑 p0 已登记者 8 个中的 1 个 | ⛔ **本批无法执行** —— 宿主侧 `p0-store.py:415` 的 `registry_id` 守卫使 12 个 mission 全部 `identityStatus=unregistered`；**这是宿主侧语义缺陷，非本批引入**。修复方向 ② 待后续批次授权 |
| **D-3** | 真实模型调用上限 1 次 | ✅ **额度未动用**（本批零模型调用） |

### 二、★ 本批最重要的两条结论

**① Captain 的 K-3 裁定被自己的执行证伪并撤回（已生效）。**
`schemaVersion` 是**映射读取器的契约版本**（`project-identity.js:38` 硬编码 `MAPPING_SCHEMA_VERSION=1`，`:740` 抛 `MAPPING_SCHEMA_UNSUPPORTED`）⇒ 升到 2 会让整份文档**对真实读取器不可读**（`loadMappingDocument` 返回 `mapping: null`）。
⇒ 20:49 那次改写虽「19/19 全 PASS」**却是坏产物** —— 因为当时的 C-19 只查**字面值**。
⇒ **C-19 已改为「读者兼容性」判据**（在 TEMP 副本上调用真实入口，断言「能加载 + 校验 0 violations + resolver 解析出 12 条新身份 mission」）。
⇒ **通用教训**：凡有读取器契约的字段，判据必须断言**读取器的行为结果**，不得断言字段字面值。
详见 `P4-001-identity-migration.md` §4.7.5 与 `reports/P4-001-K3-schemaVersion-withdrawal.md`。

**② 本批引入并修复了一个真实接线缺陷（读路径会写用户仓库）。**
`relation-store.js` 的 `open()` 会创建库文件并执行 `SCHEMA_SQL` ⇒ 任何**纯读取**都会在真实仓库里写出 `relations.sqlite3` + `-wal` + `-shm`。
⇒ 修法 **B-2**：新增 `host-readonly-store.js`，只读 URI `file:<abs>?mode=ro&immutable=1` + `PRAGMA query_only=ON`；缺失时抛 `RELATION_DB_NOT_FOUND`/`LOOP_DB_NOT_FOUND`(404)，**绝不物化**。
⇒ **归属：本批引入的接线缺陷，不是阶段三遗留 bug，不是用户数据损伤。**
⇒ **守门断言打在真实执行路径上**（实装包真实注册的 fetch handler）：7 个只读调用后 `data/` 始终为空；预置库读出真实记录且**库字节 sha256 读前读后不变**、无 `-wal`/`-shm`；**变异体 6/6 被捕获**（含 M6 回退到写 store）。

### 三、批次收尾完整性核验（Captain 独立执行）

`tools/workbench-v11/reports/p4-end-of-batch-integrity.mjs` ⇒ **`VERDICT=ZERO_DAMAGE`（exit 0，14/14 检查通过）**：
- p0：**8 张表逐行值与改前基线完全相同**（`diffs=0`，43 行），文件 mtime 停在 `2026-11-23 12:25:15`（本批期间**未写**）；
- 旧账本：**424 个文件 sha256 全部未变**（`changed=0 missing=0`）；
- 映射文档：`schemaVersion=1`、2 条 project 记录、旧 ID **仍可寻址**（历史未擦除）、12 个 missionId 未变、`p0BindingConsistency.consistent=false` + 3 个原因码齐全。

### 四、批次产出物清单

| 类别 | 路径 |
| --- | --- |
| 契约 | `artifacts/P4-000-wiring-contract.md`（本文件） |
| 身份迁移 | `artifacts/P4-001-identity-migration.md`、`artifacts/P4-001a-criteria-and-rulings.md` |
| K-3 撤回专页 | `reports/P4-001-K3-schemaVersion-withdrawal.md` |
| 实装接线 | `artifacts/P4-002-host-wiring.md` |
| 宿主握手 | `artifacts/P4-003-host-handshake.md` |
| 独立复审 | `reports/P4-004-review.md`（t4 attempt 2，verdict = **pass**） |
| 收口核验 | `artifacts/P4-005-real-closed-loop.md`（本批**未**执行真实闭环） |
| **宿主重启定案** | `artifacts/P4-008-host-restart-verdict.md` |
| **B-6 / T2-06 定案** | `artifacts/P4-009-b6-and-t206-verdict.md` |
| 判据执行器 | `reports/p4-criteria.mjs`（19 条判据，exit 0/1/2） |
| 迁移执行器 | `reports/p4-migrate-projectid.mjs`（含 `--dry-run`、自动备份、幂等守卫） |
| 完整性核验 | `reports/p4-end-of-batch-integrity.mjs` + `reports/p4-p0-readonly-dump.py` |
| 文档一致性核验 | `reports/p4-consistency-sweep.mjs`（21 项） |
| 判别力变异体验证 | `reports/p4-t206-mutation-matrix.mjs`（5 变体） |
| B-6 定量测量 | `reports/p4-run-suite-maxbuffer-probe.mjs` |
| 证据基线 | `reports/P4-001-evidence/{p0-baseline-values.json, old-ledger-baseline.json}` |
| 取证探针 | `tools/p4/*.cjs`（4 个 harness + 变异体测试） |

### 四之二、t6 之前 Captain 独立发现并修复的两处（详见 `P4-009`）

| 缺陷 | 性质 | 处理 |
| --- | --- | --- |
| **B-6** `run-suite.mjs` 未设 `maxBuffer` ⇒ 输出被 1 MiB 上限截断，TAP 摘要丢失 ⇒ **exit 1 其实是「没读到结果」的误报** | 工具缺陷，**非**实现缺陷 | 加**一行** `maxBuffer: 64 MiB`。修复后摘要出现：`ℹ tests 91 / ℹ pass 91 / ℹ fail 0`、**exit 0** |
| **T2-06** A 部分断言「真实映射 0 个已知工作区」⇒ **D-1 迁移后必然失败** | **过时判据**（与阶段二冻结基线**逐字节相同**，证明未被削弱） | 改为断言**迁移后正确状态**并**新增正向断言**，同时**保留**原护栏（「未知工作区仍拒绝猜测」）⇒ **净增强** |

> ★ **本批最值得记的一条教训**：
> **一个工具报失败时，先确认它「测到了」失败。**
> B-6 修复前 `run-suite.mjs` 报 exit 1，看起来像有测试坏了；实际上它**根本没读到测试结果**
> （摘要被截断 ⇒ 计数器全 0）。修复它之后，才暴露出 T2-06 这条**真实**失败 ——
> **一个被误报掩盖的真实缺陷，正好被同一个「误报机制」挡住。**
> ⇒ **判据/工具自身失效时，它的红灯不携带信息**；先修工具，再读结论。


### 五、本批**未**完成、留给后续批次的事项

1. **宿主 HTTP 层新路由验收** —— 待用户授权重启后，按 `P4-002` §5② 清单逐项验收；
2. **D-2 的 1 个已登记 mission 真实投递** —— 受阻于宿主侧 `registry_id` 语义缺陷；
3. **真实模型调用闭环（1 次额度）** —— 与重启同批进行；
4. **T2-07 / T2-12 仍标〔未在真实宿主验收〕** —— **不得**因本批通过而改标；
5. **p0 守卫语义修复（方向 ②）** —— 待授权。

> **后续进展（2026-11-25 追记，本节原文不改）**
>
> - 第 1 条（宿主 HTTP 层新路由验收）→ **已完成并通过**，见
>   [`P4-010-l1-live-acceptance.md`](<P4-010-l1-live-acceptance.md>)（`VERDICT = L1_ACCEPTED`）。
> - 第 5 条（p0 守卫语义修复）→ **根因已定位为单字段**，且**合法路径已在本仓镜像上全量实测**，
>   另发现并清除了第二个独立阻断（BLK-2）；**真实写入待用户授权**，见
>   [`P4-011-l2-write-authorisation.md`](<P4-011-l2-write-authorisation.md>)。
> - 第 2 条（D-2 投递）与第 3 条（真实模型调用）→ **仍受阻**于第 5 条，D-3 额度**仍为 0 次**。
> - 宿主重启定案见 [`P4-008-host-restart-verdict.md`](<P4-008-host-restart-verdict.md>)。

---

## §0 生效范围与证据等级

| 项 | 阶段三（P3） | 本批次（P4-000） |
| --- | --- | --- |
| 宿主接线 | ❌ 明令禁止（P3-000 §7.1） | ✅ **本批次核心** |
| 安装 | ❌ | ✅ 授权（仅补 3 个模块，见 §4） |
| 真实模型调用 | ❌ | ✅ **上限 1 次**（用户裁定） |
| 真实任务投递 | ❌ | ✅ |
| 证据等级 | 源码 + 接口替身 | **真实宿主级**（对通过的部分） |

**证据等级纪律**：
- 每个结论必须标注它是在**真实宿主**上实测的，还是仍为替身级；
- **未在真实宿主验收的项，不得因本批次通过而被视为已验收** —— 尤其 T2-07 / T2-12；
- 「接口返回 200」**不等于**「业务语义正确」：须核对返回体的**具体字段值**，而非只看状态码。

---

## §1 用户已裁定的三项决策（本批次不可推翻）

| 编号 | 决策 | 内容 |
| --- | --- | --- |
| **D-1** | projectId 权威方 | **甲方案**：以宿主权威 `55ead5e5-eccb-4f87-bae9-c2acbba63684` 为准；`mappings.json` 的 12 条 mission 引用改指过去，并在文件内**保留** `9db3a25d-9880-5287-a46b-972ddece09ff` 作为**历史代际别名** + 迁移留痕 |
| **D-2** | mission 覆盖范围 | **先只跑 p0 已登记者 8 个中的 1 个**做最小真实闭环验证；走通后再扩 |
| **D-3** | 真实模型调用探针 | **上限 1 次**，模型用 `localhost/MiniMax-M3`（避开 `qwen-token-plan-cn` 的 503） |

**D-1 的迁移规则（不可简化）**：
- 既有 `projectId` **不得就地改写**（`mappings.json` 的 `identityMint.note` 明确要求显式 rebind 新代际）；
- 迁移须留下：旧 ID → 新 ID 的显式映射、迁移原因（宿主权威）、迁移时间、生效范围；
- **未迁移的引用点必须为零** —— 改完后需全文件检索确认无残留 `9db3a25d` 作为**当前** projectId 出现。

---

## §2 身份对账（接线批次的基准事实，2026-11-24 20:15 实测）

| ID | 出处 | 角色 |
| --- | --- | --- |
| `24730db3-5382-4239-b570-8ab946ad1bd5` | 宿主 `GET /api/agent-team` → `workspaces[]`（agent-team，tracker=true） | **宿主工作区 ID** —— 路由参数 `workspaceId` 用它 |
| `55ead5e5-eccb-4f87-bae9-c2acbba63684` | 宿主 `p0-read` → `binding.projectId` **且** p0 `bindings.project_id` | **权威 projectId**（D-1 采纳） |
| `b97b1daf-a1ab-43a4-a607-0c9572b4a241` | p0 `bindings.registry_id` = 宿主 `workspaces[]` 的 **harness** 项 id | ⚠️ p0 绑定表内部不自洽（`canonical_path` 指 agent-team，`registry_id` 指 harness） |
| `9fb74ca6-2831-495b-aa4f-3453710a44cd` | p0 `bindings.workspace_key` | **p0 workspaceKey** —— 路由参数 `workspaceKey` 用它 |
| `9db3a25d-9880-5287-a46b-972ddece09ff` | `mappings.json` `projects[].projectId`（未验证 slug 派生） | **历史代际别名**（D-1 后） |

**宿主 p0 契约字段（源码 `p0-api.js:60` 实证）**：
`missionIdentity` 必须是 `{missionId, generation}`，两者皆 UUID；顶层必填 `action / contractVersion / workspaceId / workspaceKey / missionIdentity`。

**已登记的 p0 mission 身份（8 个，`identities` 表 kind=mission）**：
`team-smoke` / `todo-api` / `workbench-install-052` / `workbench-live-readonly` / `workbench-p0` / `workbench-upgrade` / `workbench-v06` / `workbench-v07`

**未登记的 5 个目录**：`workbench-acceptance` / `workbench-v08` / `workbench-v09` / `workbench-v10` / `workbench-v11`

---

## §3 本批次任务分解（DAG）

> **调度纪律（阶段三实证教训）**：`objective` 必须显式写「实现/测试/复审」动词；标题加 `[实现]`/`[测试]`/`[复审]` 前缀；
> **同一交付物只能有一个任务**；成员开工前先只读核实目标文件是否已在被改动。

| ID | 类型 | 交付物 | 依赖 |
| --- | --- | --- | --- |
| **T4-01** | 实现 | `mappings.json` 的 D-1 迁移（projectId 改指 + 历史别名 + 留痕） | — |
| **T4-02** | 实现 | 实装包补齐 3 个模块 + `src/index.js` 注册新路由（**最小只读路由**） | — |
| **T4-03** | 测试 | 真实宿主握手验证（只读 action，不发模型调用） | T4-01, T4-02 |
| **T4-04** | 复审 | 独立复审 T4-01…T4-03 | T4-03 |
| **T4-05** | 实现 | ~~真实闭环最小验证（**1 次**模型调用 + 投递 + 回执 + 提交 + 审核 + 验收）~~ → **本批推迟**（P4-000a） | T4-04 |
| **T4-06** | 复审 | 独立复审 T4-05，并出具真实宿主级证据等级结论 | T4-05 |

**T4-05 是唯一允许发真实模型调用的任务**，且**总次数上限 1**（D-3）。

> **P4-000a 更正**：T4-05（真实闭环）与 T4-06 的真机 HTTP 部分**本批均不执行**。
> T4-05 由 eng-dev 在开工前**停下上报 Captain**，由 Captain 决定推迟或按新范围执行。
> ⇒ 本批实际交付链为 **T4-01 → T4-02 → T4-03 → T4-04**。

---

## §4 安装与改实装的授权边界

**已授权**：
- 向实装包 `%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team` **补齐 3 个模块**：
  `relation-store.js` / `loop-store.js` / `project-identity.js`
- 在实装 `src/index.js` **注册新路由**

**已核实的前提**（省去重复取证）：
- 实装 18 个同名文件与工作区源码**逐字节 sha256 全部相同** ⇒ 补齐 3 个模块即可对齐；
- 实装 `package.json` 已是 `0.5.7`（mtime 11-24 13:37:07）；
- 实装 `cordis.patch.yml` 仅 `workspaceRoot` + `python`，**模型白名单在宿主侧**，与本批次无关。

**未授权（禁止）**：
- ❌ 改 `src/index.js` 中**既有**路由的行为；
- ❌ 改宿主配置、模型白名单、`package.json` 版本号；
- ❌ 重启宿主 / 重打包（**除非 T4-03 证明必须重启才能加载新模块** —— 届时须停下上报用户，不得自行重启）；
- ❌ 改 p0 数据库（只读 URI）；
- ❌ 改旧账本（`projects/*/tasks.json|project.json|goal.md|events.jsonl`）；
- ❌ 打印 / 落盘 / 提交宿主 token。

---

## §5 真实模型调用的范围（D-3 细化）

| 项 | 值 |
| --- | --- |
| 次数上限 | **1**（整个批次） |
| 模型 | `localhost/MiniMax-M3` |
| 禁用 | `qwen-token-plan-cn/deepseek-v4.1-flash`（503 上游配额故障） |
| 失败处理 | 1 次失败**即停止**，**不得重试**（重试会突破上限）；转为报告「投递路径已验证、模型侧未完成」 |
| 目的 | 证明**投递 → 回执 → 结果**真实可通；**不**用于验证模型能力 |

**成本纪律**：真实闭环必然要调一次真实模型，否则不成立；但**不得**为「验证能力」「多跑几次取平均」「对比模型」而多发。

---

## §6 守门与判据纪律（阶段三教训，全部继承）

1. **守门须打在真实执行路径**，不能只测辅助函数 —— 变异体测试必须与真实路径调同一函数。
2. **`git diff --stat` 空输出对 untracked 新文件不构成证据** —— 用 sha256 逐字比对 + mtime。
3. **单次通过不等于合格** —— 连跑多轮，首轮失败而复跑全绿本身即不稳定。
4. **每个输入参数都假设调用方会撒谎** —— 「随便填一个值是否仍被拦住」。
5. **变异体导致的假红必须排除** —— 失败原因是「断言不符」而非「SyntaxError」才算真判别力。
6. **先取证（sha256 + mtime）再定性** —— 异常状态先问「mtime 是否早于观测时刻」。
7. **破坏性实验只在 TEMP 副本上跑**，写路径必须用副本绝对路径。
8. **写判据用输入组合矩阵** —— 每行「输入 ⇒ 期望错误码」；探针须确认**触达了目标分支**；判据与实现冲突时**先问「是实现错还是我写错」**。
9. **「复现/未复现」必须绑定运行位置** —— 同一代码在真实仓库与 TEMP 副本结论可能相反。
10. **`git add -N` 不能证明基线未改弱**（untracked 文件会整文件显示为插入）；用**字节前缀比对**或字节副本。

---

## §7 本批次的失败处理原则

- **任何需要重启宿主 / 改宿主配置才能继续的步骤 ⇒ 停下上报用户**，不得自行执行。
- **真实模型调用失败（1 次即止）⇒ 不重试**，转为「投递路径已验证、模型侧未完成」的诚实结论。
- **`p0-bind` 若因 `confirmCapability=ACTOR_AUTHORITY_UNCONNECTED` 不可用** ⇒ 记录为阻塞，不伪造成功；
  此时可退而验证「已登记者」的既有身份在真实宿主上的读取与投递（不改 p0）。
- 复审判定为 `needs_revision` / `reject` ⇒ 按阶段三纪律处理，**不得**通过弱化判据来「通过」。

---

## §8 交付物清单

| 文件 | 内容 |
| --- | --- |
| `tools/workbench-v11/artifacts/P4-000-wiring-contract.md` | 本文件 |
| `tools/workbench-v11/artifacts/P4-001-identity-migration.md` | T4-01 交付：projectId 迁移记录 |
| `tools/workbench-v11/artifacts/P4-002-host-wiring.md` | T4-02 交付：实装接线记录 |
| `tools/workbench-v11/artifacts/P4-003-host-handshake.md` | T4-03 交付：真实宿主握手证据 |
| `tools/workbench-v11/reports/P4-004-review.md` | T4-04 复审报告 |
| `tools/workbench-v11/artifacts/P4-005-real-closed-loop.md` | T4-05 交付：真实闭环证据 |
| `tools/workbench-v11/reports/P4-006-review.md` | T4-06 复审 + 真实宿主级证据等级结论 |
| `tools/workbench-v11/artifacts/P4-007-closeout.md` | 批次收尾 + 与阶段三的差距说明 |

---

## §9 基线（改前取证，2026-11-24 20:26）

| 对象 | sha256 / 摘要 |
| --- | --- |
| `projects/workbench-v10/mappings.json` | `43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614`（字节副本 `%TEMP%\p4-mappings-baseline.json`，sha 相同） |
| p0 `bindings`（1 行） | `95c60de5952d3152b15c854340d23cd5daf07f5fe2890222820b9d18a0e30d36` |
| p0 `identities`（41 行） | `f73743c3887b45597870617d9dd5e7640f161623ca363e14ea6000f0e5a20087` |
| p0 `confirmations` / `drafts` / `references_store` / `confirmation_events` / `draft_versions` | 均 0 行，`4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945`（空集哈希） |
| p0 `requests`（1 行） | `95bbd6830f1dff4f4b4299843a881431746aac1dcac7a1a49ee819bc39b5b9d6` |

⇒ 批次结束时须重取并比对，证明 **p0 与旧账本零破坏**。

---

## §10 不做什么（阶段四整体仍不做）

- ❌ 不做大规模页面/导航改造（那是阶段六）；
- ❌ 不向真实用户的系统投递指令（除本批次明确授权的 1 次最小闭环）；
- ❌ 不做 JSON + SQLite 双写；
- ❌ 不把「accepted」表述为「completed」；
- ❌ 不伪造成功，不用 `unknown` 掩盖。

---

## §11 批次收尾的最终核验状态（Captain 2026-11-24 21:47）

### 11.1 三个核验器全绿

| 核验器 | 结果 | exit |
| --- | --- | --- |
| `reports/p4-criteria.mjs`（19 条判据） | `TOTAL=19 PASS=19 FAIL=0` / `VERDICT=ALL_PASS` | **0** |
| `reports/p4-end-of-batch-integrity.mjs`（14 项完整性） | `VERDICT=ZERO_DAMAGE` | **0** |
| `reports/p4-consistency-sweep.mjs`（21 项文档一致性） | `VERDICT=CONSISTENT` | **0** |
| `reports/p4-t206-mutation-matrix.mjs`（5 个变异体，判别力） | `VERDICT=CRITERION_DISCRIMINATES` | **0** |
| `node test/run-suite.mjs`（回归套件） | `ℹ tests 91 / ℹ pass 91 / ℹ fail 0` | **0** |

### 11.2 硬边界最终复核

| 项 | 状态 |
| --- | --- |
| 真实模型调用 | **0 次** —— D-3 的 1 次额度**完整未动用** |
| 宿主重启 | **否** —— 43129 的 OwningProcess 始终为 PID 909248 @13:44:29 |
| 真实仓库写入 | **零** —— `data/relations.sqlite3` 118 784 B / mtime 20:45:05 / sha `b71a8926…`；无 `-wal`/`-shm` |
| p0 数据库 | **未写** —— 8 表逐行一致，mtime 仍 `2026-11-23T04:25:15.029Z` |
| 旧账本（424 文件） | **未改** —— `changed=0 missing=0` |
| `mappings.json` | 仅按 D-1 裁定变更：sha `673936c8…`、26 424 B、mtime 20:53:18.827、`schemaVersion` **保持 1** |
| token | 未打印、未落盘、未提交 |
| 实装包 | 5/5 与工作区**逐字节一致**（含新增 `host-readonly-store.js`） |

### 11.3 证据等级（最终口径，不得混用）

| 层 | 内容 | 等级 |
| --- | --- | --- |
| ① 模块层 | 进程内 `import` + **实装包真实注册的 fetch handler** + 4 个 harness 全 exit 0 + 变异体 6/6 被捕获 | ✅ **已验证** |
| ② 宿主 HTTP 层新路由 | `relation-read` / `loop-read` | ⛔ **未上线**（宿主未重启，静态 ESM 无热重载）⇒ **待授权重启后验收** |
| ③ 真实模型闭环 | 指派—执行—提交—审核—验收 | ⛔ **本批未执行**（D-3 额度完整未动用） |
| ④ D-1 身份迁移 | `mappings.json` rebind | ✅ **已落盘并生效**（19/19 判据 PASS） |
| ⑤ p0 身份冲突 | 12 个 mission 全 `unregistered` | ⛔ **未修复** —— 宿主侧语义缺陷（`registry_id`），修复方向 ② **待授权** |

> **★ 措辞红线**：不得把「① 模块层已验证」表述为「宿主已接线完成」；
> 不得因本批通过而把 **T2-07 / T2-12** 视为已在真实宿主验收；
> 不得把「④ D-1 已落盘」表述为「⑤ p0 身份冲突已修复」。

### 11.4 本批为后续批次留下的三样东西

1. **可执行的「重启后验收清单」** —— `P4-005` §2 的 A/B/C 三组共 19 条（**只写，未执行**）；
2. **D-3 的 1 次额度与唯一目标** —— 对**1 个已登记 mission** 走通「指派—执行—提交—审核—验收」，仅此一次，**失败不重试**；
3. **两处宿主侧缺陷的修复方向** —— ① p0 守卫语义（方向 ②）；② 关联库最终落位需新增宿主配置项（改动面很小，`createReadOnlyStore` 已预留可注入参数）。
