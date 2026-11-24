# P4-001 · projectId 身份迁移方案与迁移记录（D-1）

> **任务**：T4-01（对应本批次任务表 `t1`）· 交付物键 `P4-001-identity-migration`
> **产出时间**：2026-11-24 20:30–20:52 +08:00
> **产出人**：eng-architect（契约方）
> **上位契约**：`projects/workbench-v11/artifacts/P4-000-wiring-contract.md`（下称 **P4-000**）
>
> **本文件是什么**：D-1 迁移的**方案 + 迁移记录**（含改前取证、字段级改动规格、验收判据、改后核验方法）。
>
> **本文件不是什么**：**不是**已执行的迁移结果。
> `projects/workbench-v10/mappings.json` 在本任务中**未被修改**（按 Captain 指示，writeSet 仅限本文件），
> 其字节与 sha256 基线保持可取证状态。实际改写由 Captain 在 T4-03 前统一执行，或在取得明确指令后另行执行。

---

## §0 证据等级声明（必读）

本批次由 Captain 于 2026-11-24 下发统一裁定：**宿主重启暂不授权**；宿主 HTTP 层新路由验收与真实模型调用闭环
**整体推迟至后续批次**。据此，本文件按三档如实区分：

| 档 | 含义 | 本文件中的内容 |
| --- | --- | --- |
| ✅ **真机验证通过** | 在真实宿主 / 真实数据源上实测 | §2 的 p0 读取（只读 URI 实测）、§2 的宿主 `workspace.json` / `desktop-storage.json` 实读 |
| ✅ **模块/文件层验证通过** | 在工作区源码或实装文件层验证，未触达宿主进程 | §3 的 `mappings.json` 结构分析、§4 的字段规格（**尚未落盘**） |
| ⛔ **未验证（推迟）** | 本批不做 | §4.6 的 `mappings.json` 改写后全量核验（待执行）、T4-03 宿主握手、T4-05 真实模型闭环 |

**未把模块层结论表述为「宿主已接线完成」。** 本任务全部结论均为**身份对账与迁移设计**层面，
不构成任何「宿主接线完成」的断言。

---

## §1 迁移目标（D-1，已由用户裁定，不再讨论选型）

| 项 | 值 | 权威来源 |
| --- | --- | --- |
| **新 projectId（当前权威）** | `55ead5e5-eccb-4f87-bae9-c2acbba63684` | p0 `bindings.project_id`（✅ 只读实测）；P4-000 §2 |
| **旧 projectId（历史代际别名）** | `9db3a25d-9880-5287-a46b-972ddece09ff` | `mappings.json` `projects[0].projectId`（✅ 文件层实测） |
| **迁移原因** | **宿主权威** —— p0 绑定表记录的 projectId 与宿主 `workspaces[]` 语义对齐后的权威值 | P4-000 §1 D-1 |
| **迁移方式** | **显式 rebind 新代际**，**不得就地改写** | `mappings.json` `projects[0].identityMint.note`（✅ 文件层实测原文约束） |
| **生效范围** | `mappings.json` 内 **1 个 project 记录 + 12 条 mission 记录** 的 `projectId` 引用 | ✅ 文件层实测（见 §3） |

---

## §2 改前取证（Baseline）

### §2.1 改前基线 sha256（✅ 真机/文件层验证）

| 对象 | sha256 | mtime | 字节数 |
| --- | --- | --- | --- |
| `projects/workbench-v10/mappings.json`（源文件） | `43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614` | 2026-11-23T18:58:38.095 | 12496 |
| `%TEMP%\p4-mappings-baseline.json`（字节副本） | `43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614` | 2026-11-23T18:58:38.095 | 12496 |

⇒ **源文件与字节副本 sha256 相同** ⇒ 副本是源文件的真字节副本（不是重新序列化的产物），基线可信。

### §2.2 旧 projectId 的全仓引用面（✅ 文件层验证）

全仓（排除 `.git/`）检索 `9db3a25d` 共命中 **18 个文件**。按「是否需要随迁移改写」分三类：

| 类别 | 文件 | 本次迁移是否改写 | 理由 |
| --- | --- | --- | --- |
| **A. 迁移对象本体** | `projects/workbench-v10/mappings.json` | **是**（T4-03 前由 Captain 统一执行） | 唯一持有 `projects[].projectId` 与 `missions[].projectId` 的结构化文件 |
| **B. 阶段二冻结产物 / 历史报告** | `projects/workbench-v10/artifacts/P2-002-mapping.md`、`projects/workbench-v10/reports/*.md`、`projects/workbench-v10/reports/*.txt`、`projects/workbench-v10/reports/p2-002-p0-crossref.json`、`projects/workbench-v09/reports/V09-AUDIT-001-errata.md` | **否** | 阶段二/三的**历史证据**，记录的是**当时**的 ID。改写它们＝伪造历史，违反 P4-000 §6.6/§7 的证据纪律 |
| **C. 团队运行态 / 通信记录** | `.agent-teams/archive/workbench-v10-phase2/inbox/eng-dev.jsonl`、`.agent-teams/archive/workbench-v10-phase2/team.json`、`.agent-teams/workbench-v12-phase4-wiring/inbox/eng-architect.jsonl`、`projects/workbench-v10/events.jsonl`、`projects/workbench-v10/tasks.json` | **否** | 事件流与团队通信是**历史事件记录**，不是「当前 projectId 引用点」。P4-000 §4 明确禁止改旧账本（`events.jsonl`/`tasks.json`） |

**结论**：P4-000 §1 要求的「**未迁移的引用点必须为零**」，其判定范围应为
**「`mappings.json` 内作为『当前 projectId』出现的引用点」**，而非全仓。
若按全仓判定，则需要改写历史报告与事件流 —— 那将同时违反 P4-000 §4（禁改旧账本）与 §6（证据纪律）。

> **这一区分是本任务的关键设计判断，已在 §5.2 落为可执行的核验判据。**

### §2.3 身份对账（✅ 真机验证：p0 只读 URI）

p0 `bindings` 表（1 行）实测字段：

| 列 | 实测值 |
| --- | --- |
| `workspace_key` | `9fb74ca6-2831-495b-aa4f-3453710a44cd` |
| `project_id` | **`55ead5e5-eccb-4f87-bae9-c2acbba63684`** ← **D-1 权威值** |
| `registry_id` | `b97b1daf-a1ab-43a4-a607-0c9572b4a241` |
| `canonical_path` | `D:\技术研发部\agent-team`（= agent-team 工作区） |
| `aliases_json` | `[]`（空） |
| `revision` | `1` |
| `record_json` | 见下 |

`record_json` 解码后关键字段：

```json
{
  "projectId": "55ead5e5-eccb-4f87-bae9-c2acbba63684",
  "registryWorkspaceId": "b97b1daf-a1ab-43a4-a607-0c9572b4a241",
  "canonicalPath": "D:\\技术研发部\\agent-team",
  "hostInstanceKey": null,
  "hostMissingReason": "unconnected",
  "pathAliases": [],
  "attestation": {
    "authentication": "unverified",
    "label": "commander-on-user-instruction",
    "statement": "…用户明示…Commander 在会话中双向绑定并登记…"
  },
  "verifiedAt": "2026-11-23T04:25:15.020277+00:00",
  "revision": 1
}
```

**⇒ p0 自己已经声明了三件事**（这是回答 Captain 必答项 2 的直接证据）：
1. `hostMissingReason = "unconnected"` —— **p0 明确记录自己尚未与宿主实例连上**；
2. `hostInstanceKey = null` —— 没有宿主实例键；
3. `attestation.authentication = "unverified"` —— 该绑定**未经宿主验证**，其权威性是「用户明示」而非「宿主确认」。

p0 `identities` 表 `kind='mission'` 实测 **8 行**，与 P4-000 §2 登记一致：
`team-smoke` / `todo-api` / `workbench-install-052` / `workbench-live-readonly` / `workbench-p0` / `workbench-upgrade` / `workbench-v06` / `workbench-v07`。

### §2.4 宿主侧工作区登记（✅ 真机验证）

| 事实 | 实测来源 | 值 |
| --- | --- | --- |
| agent-team 工作台 workspaceId | `%APPDATA%\dsh-desktop\harness\profiles\web\desktop-storage.json` → `dsh-agent-team.manager.v1` | `{"mode":"project","workspaceId":"24730db3-5382-4239-b570-8ab946ad1bd5"}` |
| 宿主全局 workspaceId 集合 | `%APPDATA%\dsh-desktop\harness\storages\workspace.json` → `global.workspaceIds` | 同时含 `24730db3-…`（agent-team）与 `b97b1daf-…`（**另一个**宿主工作区） |
| 宿主原生位置 | `desktop-storage.json` → `dsh-desktop-workbenches.native-location.v1` | `{"sessionId":"session-2a2748d6-…","workspaceId":"70b9d38f-87cf-4eb3-84b2-eefce92492bc"}`（**随宿主活动改写**） |
| 宿主任务受理面 | `.agent-team-manager\management.json` → `taskAcceptances[0]` | `workspaceId: "24730db3-…"`, `decision: "accepted"`, `identityVerified: false` |

**⇒ `24730db3…` 与 `b97b1daf…` 是宿主注册表中的两个不同工作区 ID。**
`b97b1daf…` **不是** agent-team 工作台的 workspaceId。

### §2.5 宿主 API 可达性（✅ 真机验证，负向结论）

`GET http://127.0.0.1:43129/api/agent-team` → **HTTP 401 未经授权**。
⇒ 宿主 HTTP 层**需要认证**才能取到 `workspaces[]`；P4-000 §4 禁止处理/落盘宿主 token。
本任务因此**未**重新取 `workspaces[]`，沿用 P4-000 §2 在 2026-11-24 20:15 的实测结论。

**交叉说明（Captain 补充的取证缺口，已闭合）**：
> 该 401 **属传输层统一门禁**，**不是** agent-team 路由的授权失败 ——
> `/` 与 `/api/health` 同样返回 401。
> 宿主接口**实际可达**，已由 Captain 于 20:15 独立复现：
> 以 `harness.log` 中的 `dsh web: …?token=…` → cookie 方式取证，
> `GET /api/agent-team` → **200**，`workspaces[]` 含 **6 项**（含 `agent-team`，`tracker=true`）。
> 本任务**未自行取 token**（超出本任务范围，且 token 不得落盘）。

**诚实记录**：P4-000 §2 的 `workspaces[]` 条目（含 `harness` 项 = `b97b1daf…`）**本任务未独立复现**，
其依据为 P4-000 的实测记录 + Captain 的独立复现 + §2.4 的宿主文件实读
（`b97b1daf…` 确在宿主 `global.workspaceIds` 集合内）。

---

## §3 改前结构分析（✅ 文件层验证）

`projects/workbench-v10/mappings.json` 中 `9db3a25d` 出现 **13 处**，分布：

| 位置 | 出现次数 | 当前值 | 迁移后应为何值 |
| --- | --- | --- | --- |
| `projects[0].projectId` | 1 | `9db3a25d-…` | `55ead5e5-…`（**新代际**，见 §4.1） |
| `missions[0..11].projectId` | 12 | `9db3a25d-…` | `55ead5e5-…` |

⇒ **12 条 mission 引用全部指向同一个旧 projectId**（与 `stats.uniqueProjectIds = 1` 一致）。
这 12 条 mission 覆盖 12 个 legacySlug，其中 **8 条**在 p0 `identities` 表有登记（§2.3），
**4 条**为 `mint-unregistered`（`workbench-acceptance` / `workbench-v08` / `workbench-v09` / `workbench-v10`）。

**⚠ 派生链影响**：`derivation.missionIdUnregistered` 定义为
`uuidv5(NAMESPACE, "mission-unregistered:<projectId>/<legacySlug>")`。
⇒ **未登记 mission 的 missionId 是以 projectId 为输入派生的**。
若 projectId 从 `9db3a25d` 改成 `55ead5e5`，这 **4 条 `mint-unregistered` mission 的 missionId 派生输入即发生变化**
⇒ **若按新 projectId 重新派生，其 missionId 将与现值不同**，这是一个**身份代际变更**，不是一次「改引用」。

**本任务的设计裁定**：本批 **不改 missionId**。
理由 —— missionId 已在阶段二被登记为稳定身份并被下游引用（`stats.uniqueMissionIds = 12`、
旧报告与事件流均引用它）；改 missionId 等于**第二次身份代际变更**，超出 D-1 的授权范围
（D-1 只裁定 projectId 的权威方）。迁移后需**显式记录**这一「missionId 与其派生输入脱钩」的状态，
并在 §5.3 列为已知项与后续批次的处理建议。

---

## §4 迁移方案（字段级改动规格）

> **本节是「待执行」的规格，不是「已执行」的记录。**
> 落盘时机：Captain 在 T4-03 前统一执行 `mappings.json` 改写后，本节追加 §4.7「改后执行记录」。

### §4.1 `projects[0]` 的改动（**新代际，不就地改写**）

**核心原则**：`identityMint.note` 原文要求「宿主提供真实 workspaceId 后必须走**显式 project-id rebind 迁移（新代际）**，不得就地改写既有 projectId」。
⇒ **不能**把 `projects[0].projectId` 的值直接替换成 `55ead5e5` 并当作同一身份。
必须**保留旧身份记录**并**新增新代际记录**，二者在文件内并存。

**建议改动结构**：

```jsonc
"projects": [
  {
    // —— 旧代际：降级为历史别名记录，保留全部原有字段 ——
    "projectId": "9db3a25d-9880-5287-a46b-972ddece09ff",
    "generation": 1,                                  // 新增：显式代际序号
    "generationRole": "historical-alias",            // 新增：historical-alias | current
    "supersededBy": "55ead5e5-eccb-4f87-bae9-c2acbba63684",  // 新增：显式旧→新映射
    "status": "archived",                             // 由 "completed" 改：旧代际已非当前身份
    "identityMint": { …原样保留… },                   // 不动：原始铸造输入与约束是留痕
    …其余字段原样保留…
  },
  {
    // —— 新代际：宿主权威身份 ——
    "projectId": "55ead5e5-eccb-4f87-bae9-c2acbba63684",
    "generation": 2,                                  // 新增
    "generationRole": "current",                      // 新增
    "supersedes": "9db3a25d-9880-5287-a46b-972ddece09ff",  // 新增：显式旧→新映射
    "primaryWorkspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5",   // 见 §4.3（Captain 必答项 1）
    "primaryWorkspaceIdSource": "host:GET /api/agent-team → workspaces[]（agent-team, tracker=true）；另经 desktop-storage.json dsh-agent-team.manager.v1 独立佐证",
    "workspaceIds": ["24730db3-5382-4239-b570-8ab946ad1bd5"],
    "workspaceIdsUnknownReason": null,                // 见 §4.3
    "status": "active",                               // 新代际继承 active 语义
    "identityMint": {
      "strategy": "host-authoritative-rebind",
      "inputKind": "host-authoritative-project-id",
      "inputValue": "host:p0 bindings.project_id = 55ead5e5-eccb-4f87-bae9-c2acbba63684",
      "note": "宿主权威 rebind 新代际；旧代际 9db3a25d-… 保留为历史代际别名，未就地改写。",
      "mintedAt": "<执行时刻 ISO8601>"
    },
    "migration": {
      "migrationId": "<唯一 UUID>",
      "from": "9db3a25d-9880-5287-a46b-972ddece09ff",
      "to": "55ead5e5-eccb-4f87-bae9-c2acbba63684",
      "reason": "HOST_AUTHORITATIVE_PROJECT_ID",
      "reasonDetail": "p0 bindings.project_id（只读实测）= 55ead5e5-…；宿主 workspaces[] 语义对齐",
      "authority": "P4-000 §1 D-1（用户裁定 · 甲方案）",
      "migratedAt": "<执行时刻 ISO8601>",
      "scope": "projects[0].projectId + missions[*].projectId（12 处引用）",
      "preservedAs": "projects[0](generation=1, generationRole=historical-alias)"
    },
    "source": { "system": "p0-binding", "locator": "p0.sqlite3:bindings.project_id" }
  }
]
```

**为什么 `projects[]` 数组要变成 2 条而不是原地改字段**：
「保留旧 ID 作为历史代际别名 + 迁移留痕」（D-1 原文要求）需要**旧身份对象本身可寻址**。
把旧 ID 降级为一条 `generationRole="historical-alias"` 的记录，是唯一能同时满足
「①旧 ID 在文件内仍可检索到」「②旧 ID 不再作为当前 projectId 出现」「③显式旧→新映射」的形态。
若只改 `projects[0].projectId` 的值并把旧 ID 塞进某个注释式字段，则 ① 与 ③ 的**可机读性**下降。

**（可选，若 Captain 要求最小改动）** 备选形态：保持 `projects[]` 为 1 条，
把旧 ID 放进新增的 `identityHistory[]` 数组并把 `projectId` 改为新值。
该形态文件更小，但旧身份**不再是可寻址的顶层对象**，下游按 `projectId` 反查会漏。
**本任务推荐前述 2 条形态**，并在 §5.1 记录该选择。

#### §4.1.1 `schemaVersion` 1 → 2（~~**Captain 已裁定，K-3 结案**~~ → **★ 已撤回，见 §4.7.5**）

> **⚠ 本小节已被 §4.7.5 撤回。`schemaVersion` 保持 `1`，不得升到 `2`。**
>
> **撤回理由（一句话）**：`schemaVersion` 是**映射读取器的契约版本**，
> `project-identity.js:38` 把它硬编码为 `1`，`:740` 的 `assertMappingShape()` 对任何其它值直接抛
> `MAPPING_SCHEMA_UNSUPPORTED` ⇒ `schemaVersion=2` 会让整份文档**对真实读取器不可读**。
> 实测：`schemaVersion=1` 时 `loadMappingDocument` 干净、`validateMapping` 0 violations、
> resolver 返回 12 条新身份 mission；`schemaVersion=2` 时 `mapping` 直接为 `null`。
>
> **下面保留原文作为撤回留痕，不得照此执行。**

**（已撤回的）裁定内容**：顶层 `"schemaVersion"` 由 `1` 改为 `2`。

**理由（Captain 原文）**：`projects[]` 语义已变（1 条 → 2 条、引入 `generationRole`），
`schemaVersion=1` 会让下游把新结构当旧结构解析；且阶段二的 `identityMint.note` 本身要求
「显式 rebind 新代际」，**版本号是这条纪律的载体**。

**改动规格**（顶层，与 `projects[]` 同级）：

```jsonc
"schemaVersion": 2,   // 1 → 2（Captain 裁定 K-3）
```

**配套判据**：~~C-19（见 §5.1）—— 改后 `schemaVersion` 必须等于 `2`。~~
**★ 已撤回 —— 见 §4.7.5。`schemaVersion` 保持 `1`；C-19 现为「读者兼容性」判据。**

**附带影响（执行者须知）**：`schemaVersion` 变更**只影响本映射文件自身的结构契约**，
不涉及 p0、不涉及旧账本、不涉及宿主配置。下游若按 `schemaVersion` 分支解析，
需确认已处理 `generationRole` / `generation` / `migration` / `workspaceBinding` /
`missionIdDerivationInputPrevious` 五个新增字段（见 §4.2、§4.3）。

### §4.2 `missions[*].projectId` 的改动（12 处）

12 条 mission 的 `projectId` 全部由 `9db3a25d-…` 改为 `55ead5e5-…`。

**逐条列示**（`legacySlug` → `missionId` → 新 `projectId`）：

**K-1 标注列**：`missionIdDerivedFromProjectId` = 该 missionId 的**原始派生输入是否含 projectId**。
依 `derivation.missionIdUnregistered = uuidv5(NAMESPACE, "mission-unregistered:<projectId>/<legacySlug>")`：
**仅 4 条 `mint-unregistered` 为「是」**；8 条 `p0-identity-derived` 的 missionId 派生自 p0
`identities` 表，**不含 projectId**，其身份不受本次迁移影响。

| # | legacySlug | missionId | missionIdSource | p0 登记 | **K-1：missionIdDerivedFromProjectId** |
| --- | --- | --- | --- | --- | --- |
| 1 | `team-smoke` | `3c1ceafe-bca1-5dda-8990-48cfccdce176` | p0-identity-derived | ✅ | ❌ 否（派生自 p0 identities） |
| 2 | `todo-api` | `da59d7d2-17d9-5a4e-985a-19cc6cd6f557` | p0-identity-derived | ✅ | ❌ 否（派生自 p0 identities） |
| 3 | `workbench-acceptance` | `a6aea467-83e5-57c0-946d-963b7b0fa54b` | mint-unregistered | ❌ | ✅ **是（4 条之一）** |
| 4 | `workbench-install-052` | `d696f4a5-936f-5535-ac61-55ef63d010bc` | p0-identity-derived | ✅ | ❌ 否（派生自 p0 identities） |
| 5 | `workbench-live-readonly` | `99568bf6-0881-5a06-8bfd-a76f70f54ed2` | p0-identity-derived | ✅ | ❌ 否（派生自 p0 identities） |
| 6 | `workbench-p0` | `28fa76e2-e256-55f3-b4f4-09c9904aa8ca` | p0-identity-derived | ✅ | ❌ 否（派生自 p0 identities） |
| 7 | `workbench-upgrade` | `d3ff587e-ea3e-5ee1-af6f-15a619678eb4` | p0-identity-derived | ✅ | ❌ 否（派生自 p0 identities） |
| 8 | `workbench-v06` | `8c7fadbc-fe12-560e-a4bc-9f32fa5f368f` | p0-identity-derived | ✅ | ❌ 否（派生自 p0 identities） |
| 9 | `workbench-v07` | `2125ec7f-a1b7-5bd7-91ca-f5a7250a13e5` | p0-identity-derived | ✅ | ❌ 否（派生自 p0 identities） |
| 10 | `workbench-v08` | `ebdfd022-de7d-58ea-8c9a-14db5549c757` | mint-unregistered | ❌ | ✅ **是（4 条之一）** |
| 11 | `workbench-v09` | `863dd511-bedf-5782-b54f-9d75798694e3` | mint-unregistered | ❌ | ✅ **是（4 条之一）** |
| 12 | `workbench-v10` | `d9c462ee-90f3-5c4f-8770-f25e2c59f771` | mint-unregistered | ❌ | ✅ **是（4 条之一）** |

⇒ 全部 12 条改后 `projectId` 均为 `55ead5e5-eccb-4f87-bae9-c2acbba63684`。

**新增字段建议（每条 mission）**：

```jsonc
"projectId": "55ead5e5-eccb-4f87-bae9-c2acbba63684",
"projectIdPrevious": "9db3a25d-9880-5287-a46b-972ddece09ff",   // 逐条留痕（旧→新）
"projectIdMigration": {
  "migrationId": "<与 projects[1].migration.migrationId 同值>",
  "reason": "HOST_AUTHORITATIVE_PROJECT_ID",
  "migratedAt": "<执行时刻 ISO8601>"
},
// —— 新增（Captain 裁定 K-1）——
// 记录该 missionId 的原始派生输入里含的是哪个 projectId。
// 没有它，下一批要重新派生 missionId 时无法从 mappings.json 单独还原
// 「它当初依赖的是哪个 projectId」。
"missionIdDerivationInputPrevious": {
  "containsProjectId": true,                                  // 4 条 mint-unregistered = true；8 条 p0-derived = false
  "projectId": "9db3a25d-9880-5287-a46b-972ddece09ff",       // 原派生输入中的 projectId（恒为旧代际）
  "formula": "uuidv5(NAMESPACE, \"mission-unregistered:<projectId>/<legacySlug>\")",
  "namespace": "d7f4f0ad-6c1d-4c6f-9d33-2c5f0f8c6a10",
  "legacySlug": "<该 mission 的 legacySlug>",
  "note": "该 missionId 的派生输入含 projectId=9db3a25d-…；本次迁移不改 missionId（Captain 裁定 K-1）。"
}
```

**8 条 `p0-identity-derived` mission 的对应写法**（派生输入**不含** projectId，故记录为 null 形态）：

```jsonc
"missionIdDerivationInputPrevious": {
  "containsProjectId": false,
  "projectId": null,
  "formula": "uuidv5(NAMESPACE, \"mission:<workspaceKey>/<entityId>\")",
  "namespace": "d7f4f0ad-6c1d-4c6f-9d33-2c5f0f8c6a10",
  "legacySlug": "<该 mission 的 legacySlug>",
  "note": "该 missionId 派生自 p0 identities（workspaceKey + entityId），不含 projectId，本次迁移不影响其身份。"
}
```

**为什么必须逐条留痕（Captain 的理由，原文）**：
「否则下一批要重新派生 missionId 时，无法从 `mappings.json` 单独还原『它当初依赖的是哪个 projectId』。」

**执行纪律**：本批**只记录**派生输入，**不重新派生** missionId（Captain 裁定 K-1）。
`missionId` 的 12 个值改后必须与改前**逐一相同**（由 C-14 判据强制）。

### §4.3 Captain 必答项 1：宿主 `workspaces[].id` = `24730db3-…` 是否需要字段承载？

**结论：需要，且应落在 `projects[]`（project 级），不是 `missions[]`（mission 级）。**

**理由**：
1. `24730db3-…` 是**工作区（workspace）**身份，语义粒度是「一个项目挂在哪些宿主工作区上」。
   `mappings.json` 的 `scope.authority`（V09-02 §5.2 C4）定义的关系正是
   `projectId ↔ (workspaceId, legacySlug) ↔ missionId` —— workspaceId 在这条链里**位于 project 一侧**。
2. `missions[].p0` 段已有 `workspaceKey`（p0 的 `9fb74ca6-…`，**不是**宿主 workspaceId），
   但那属于 **p0 命名空间**；宿主 workspaceId 属于**宿主命名空间**，两者不可混用
   （P2-002 §2.1 已明文确立此纪律）。
3. 宿主实测（§2.4）显示：一个 agent-team 工作区下可含**多个 project**（本次 12 个 legacySlug 全部在
   `D:\技术研发部\agent-team` 下），⇒ workspaceId 与 projectId 是 **1:N**，天然属于 project 的 `workspaceIds[]`。

**字段名与语义（建议）**：

| 字段 | 位置 | 语义 | 理由 |
| --- | --- | --- | --- |
| `primaryWorkspaceId` | `projects[1]` | 该 project 的**主**宿主工作区 ID | 字段**已存在**（现为 `null`），语义正是「主工作区」 |
| `primaryWorkspaceIdSource` | `projects[1]` | 该值的**权威来源**字符串 | 字段**已存在**；本次由 `host:not-supplied` 改为**具体来源** |
| `primaryWorkspaceIdUnknownReason` | `projects[1]` | 缺失原因码 | 字段**已存在**；本次由 `WORKSPACE_ID_NOT_HOST_PROVIDED` 改为 `null`（已知，不再 unknown） |
| `workspaceIds` | `projects[1]` | 该 project 关联的**全部**宿主工作区 ID 数组 | 字段**已存在**（现为 `[]`） |
| `workspaceIdsUnknownReason` | `projects[1]` | 数组未知的原因码 | 字段**已存在**（现为 `WORKSPACE_ID_REQUIRES_HOST_ARITY`）；本次改为 `null` |
| `workspaceBinding`（**新增**） | `projects[1]` | 承载**宿主实测事实**与**已知不一致** | 见下方设计 |

**`workspaceBinding` 结构（新增字段，本任务的核心设计之一）**：

```jsonc
"workspaceBinding": {
  "hostWorkspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5",
  "hostWorkspaceName": "agent-team",
  "hostWorkspaceTracker": true,
  "observedAt": "2026-11-24T20:47:00+08:00",
  "sources": [
    "p0-000 §2 实测：GET /api/agent-team → workspaces[]（agent-team, tracker=true）",
    "本任务实测：desktop-storage.json → dsh-agent-team.manager.v1 = {\"mode\":\"project\",\"workspaceId\":\"24730db3-…\"}",
    "本任务实测：.agent-team-manager/management.json → taskAcceptances[0].workspaceId = 24730db3-…"
  ],
  "hostRegistryWorkspaceIdSet": ["24730db3-…", "b97b1daf-…", "939ab069-…", "70b9d38f-…", "aa384f0b-…", "cb85e969-…"],
  "p0RegistryWorkspaceId": "b97b1daf-a1ab-43a4-a607-0c9572b4a241",
  "inconsistencies": [ /* 见 §4.4 */ ]
}
```

**关于 `workspaceIds` 的取值范围 —— 必须诚实标注，不得伪造一致**：
宿主实测发现 **至少两个** 与本项目链路相关的宿主工作区 ID：
- `24730db3-…` = agent-team 工作台（`dsh-agent-team.manager.v1` 明确指向）；
- `b97b1daf-…` = p0 `bindings.registry_id` 指向的工作区（**与前者不同**，见 §4.4）；
- 另有 `70b9d38f-…` = 宿主 `native-location.v1` 的当前工作区（**宿主活动改写，不稳定**）。

⇒ **本任务建议 `workspaceIds = ["24730db3-…"]`（仅 agent-team 工作台）**，
把 `b97b1daf…` 记为 **p0 侧的不一致项**（§4.4），而不是塞进 `workspaceIds` 假装是本项目的第二个工作区。
理由：p0 的 `registry_id` 指向的工作区**归属未确定**（p0 自述 `hostMissingReason="unconnected"`），
把它列进本项目的 `workspaceIds` 就是**替宿主做归属判定** —— 越权且不可核。
`native-location` 的 `70b9d38f…` 是**宿主运行态指针**（会随宿主活动改写），
写进持久映射会制造一个**不稳定值**，故不写入 `workspaceIds`。

### §4.4 Captain 必答项 2：p0 `bindings` 内部不自洽如何表达？

**实测的不一致（三条，均为事实陈述，无推测）**：

| # | 不一致 | 证据 |
| --- | --- | --- |
| **I-1** | `canonical_path` = `D:\技术研发部\agent-team`（**agent-team** 工作区），而 `registry_id` / `record_json.registryWorkspaceId` = `b97b1daf-…`（**另一个**宿主工作区 ID） | ✅ §2.3 + §2.4 实测；`b97b1daf…` ≠ `24730db3…`，两者均见于宿主 `global.workspaceIds` |
| **I-2** | p0 未与宿主实例连上：记录 `hostInstanceKey = null` 且 `hostMissingReason = "unconnected"` | ✅ §2.3 实测（p0 自述） |
| **I-3** | 绑定**未经宿主验证**：`attestation.authentication = "unverified"` | ✅ §2.3 实测（p0 自述） |

**设计裁定：记为「已知不一致 + 原因码」，且原因码直接采用 p0 自述的字段值，不臆造。**

**理由（为何不是其他形态）**：
- ❌ **不改 p0**（P4-000 §4 禁止，且 p0 是只读 URI）。⇒ 不一致只能**在映射侧表达**。
- ❌ **不把 `b97b1daf…` 写进 `workspaceIds`**（= 替宿主判定归属，见 §4.3）。
- ❌ **不静默丢弃**（= 伪造一致，违反 P4-000 §6.5「不用 `unknown` 掩盖」与 §7）。
- ✅ **记为结构化已知不一致 + 原因码**：既是**诚实的**（保留全部三条事实），
  又**可机读**（下游能按原因码分支，例如「读路径用 `canonical_path`，路由用 `workspaceId`」）。

**建议结构**：

```jsonc
"workspaceBinding": {
  …上文 §4.3 的字段…
  "p0BindingConsistency": {
    "consistent": false,
    "reasonCode": "P0_BINDING_REGISTRY_PATH_MISMATCH",
    "reasonCodes": [
      "P0_BINDING_REGISTRY_PATH_MISMATCH",   // I-1：registry_id 与 canonical_path 指向不同工作区
      "P0_HOST_NOT_CONNECTED",                // I-2：p0 自述 hostMissingReason=unconnected
      "P0_ATTESTATION_UNVERIFIED"             // I-3：p0 自述 authentication=unverified
    ],
    "detail": {
      "p0CanonicalPath": "D:\\技术研发部\\agent-team",
      "p0CanonicalPathWorkspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5",
      "p0RegistryWorkspaceId": "b97b1daf-a1ab-43a4-a607-0c9572b4a241",
      "hostInstanceKey": null,
      "hostMissingReason": "unconnected",
      "attestationAuthentication": "unverified"
    },
    "operationalReading": {
      "routingWorkspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5",
      "routingBasis": "宿主权威（P4-000 §2 / desktop-storage.json dsh-agent-team.manager.v1）",
      "canonicalPathBasis": "p0 bindings.canonical_path（实测）",
      "note": "两个来源各自成立但指向不同工作区；本批不判定何者为『正确』，仅记录并按用途分别引用。"
    },
    "observedAt": "2026-11-24T20:47:00+08:00"
  }
}
```

**⚠ 纪律提醒（写给执行者）**：
`operationalReading` 是**用途分流**，**不是**一致性判定。
在任何交付物中**不得**把它表述为「p0 绑定已修复」或「两者其实一致」。
本批次的诚实结论是：**p0 绑定表内部不自洽，且本批无权也无需修复它（p0 只读）；映射侧如实留痕。**

#### §4.4.1 K-5：`b97b1daf…` 的归属 —— 保持「未判定」，但给出**可执行的判定路径**

**Captain 裁定**：`b97b1daf-a1ab-43a4-a607-0c9572b4a241` 的真实归属**保持「未判定」**。
但**必须**给出「将来用什么证据能判定它」的路径 —— 否则「未知」会退化成**永不推进的占位符**。

**判定路径（三条独立证据通道，任一条成立即可判定；每条都可机器取证）**：

| # | 判定通道 | 具体取证动作 | 若成立则判定为 |
| --- | --- | --- | --- |
| **E-1** | **宿主工作区注册面直查** | 认证后 `GET /api/agent-team` → `workspaces[]`，取 `id == b97b1daf…` 的条目，读其 `name` / `sourcePackage` / `tracker` 字段 | 若 `name`/`sourcePackage` 为 `dsh-agent-team` ⇒ **agent-team 工作区**；若为 harness/宿主自身 ⇒ **harness 工作区** |
| **E-2** | **宿主本地存储反查** | 在 `%APPDATA%\dsh-desktop\harness\storages\workspace.json` 的 `global.workspaceIds` 中定位 `b97b1daf…`，再在同目录族的 `desktop-storage.json`（`profiles/web/` 与 `profiles/desktop-safe-mode/`）中检索该 UUID 的**上下文**（哪个 key 引用它） | 引用它的 key 名即语义（如 `dsh-agent-team.manager.v1` ⇒ agent-team；`native-location.v1` ⇒ 宿主原生） |
| **E-3** | **p0 侧重绑定记录** | 读 p0 `bindings.record_json` 的 `attestation` / `hostInstanceKey`；若将来 p0 完成 `p0-bind`（`ACTOR_AUTHORITY_UNCONNECTED` 解除后），新的 `record_json` 会带宿主确认的 `registryWorkspaceId` | p0 重绑定后 `registryWorkspaceId` 若等于 `24730db3…` ⇒ 原 `b97b1daf…` 为**陈旧值**；若仍为 `b97b1daf…` 且宿主确认为 harness ⇒ **harness 工作区** |

**判定门槛（必须三条同时满足才算「已判定」，防止单点误判）**：
1. **宿主侧证据**（E-1 或 E-2 之一）确认该 UUID 在宿主注册表中的**语义名**；
2. **与 `24730db3…` 对照**：两者**不是**同一个工作区（此点已由 §2.4 实测确认，`b97b1daf…` ≠ `24730db3…`）；
3. 结论写入本文件 §4.4 的 `p0BindingConsistency.detail` 并**更新原因码**
   （例如 `P0_BINDING_REGISTRY_PATH_MISMATCH` → 改为已判定的具体码）。

**在本批之前**：`b97b1daf…` **不写入** `workspaceIds`（§4.3），
`p0BindingConsistency.consistent` 保持 `false`（C-9 判据强制），
`b97b1daf…` 仅作为**已记录的不一致证据**存在于 `detail.p0RegistryWorkspaceId`。

**为什么需要这条路径**：若只标「未知」而不给路径，后续批次无从下手，
「未判定」就会变成一个**永久性的、无法被证伪的模糊地带**；
给出可执行路径后，「未判定」是一个**有界、有出口、可复审**的状态。

### §4.5 `scope` / `workspaceEnvironment` 段的联动改动

| 字段 | 现值 | 建议改后值 | 理由 |
| --- | --- | --- | --- |
| `workspaceEnvironment.workspaceId` | `null` | `24730db3-5382-4239-b570-8ab946ad1bd5` | 宿主现已提供真实 workspaceId（P4-000 §2 + §2.4 独立佐证） |
| `workspaceEnvironment.workspaceIdSource` | `host:not-supplied（本工具不推测…）` | `host:GET /api/agent-team → workspaces[]（agent-team）；desktop-storage.json dsh-agent-team.manager.v1 独立佐证` | 来源具体化 |
| `workspaceEnvironment.workspaceIdUnknownReason` | `WORKSPACE_ID_NOT_HOST_PROVIDED` | `null` | 已取得，不再 unknown |
| `workspaceEnvironment.note` | 「宿主未提供 workspaceId 时不猜测…需执行显式 project-id rebind 迁移，不得就地改写既有 projectId」 | 保留原文，**追加**：「本批已执行该 rebind（见 `projects[].migration`），旧代际保留为历史别名」 | 保留历史约束文本，追加已履约事实 |
| `scope.authority` | 引用 V09-02 §5.2 C4 | **原样保留** | 权威关系未变，仅身份取值变 |
| `updatedAt` | `2026-11-23T10:03:46.534Z` | `<改写时刻 ISO8601>` | 迁移必须留时间戳 |
| `schemaVersion` | `1` | **`1`（保持不变）** —— K-3 已撤回 | `schemaVersion` 是**映射读取器的契约版本**：`project-identity.js:38` 硬编码 `MAPPING_SCHEMA_VERSION = 1`、`:740` 对其它值抛 `MAPPING_SCHEMA_UNSUPPORTED` ⇒ 升到 2 会让文档**对真实读取器不可读**。结构扩展由新字段承载。详见 §4.1.1 / §4.7.5 |
| `generator.module` | `plugin/dsh-agent-team/src/project-identity.js` | **建议保留** | 改写由 Captain 手工/脚本执行，但结构仍出自该模块的 schema；改为手写会丢失溯源 |

### §4.6 `stats` 段的联动改动

| 字段 | 现值 | 改后 | 理由 |
| --- | --- | --- | --- |
| `stats.projects` | `1` | `2` | `projects[]` 数组变 2 条（历史别名 + 当前） |
| `stats.uniqueProjectIds` | `1` | `2` | 同上 |
| `stats.uniqueMissionIds` | `12` | `12` | **missionId 不变**（见 §3） |
| `stats.uniqueProjectIdLegacySlug` | `12` | `12` | 不变 |
| `stats.uniqueWorkspaceKeyEntityId` | `8` | `8` | 不变（p0 侧 8 个已登记） |

**新增建议**：`stats.currentProjectId = "55ead5e5-…"`，让下游不必解析 `generationRole` 即可取当前身份。

### §4.7 改后执行记录

> **⚠ 状态说明（2026-11-24 20:55，Captain 最终更新）：迁移当前**已生效**于 `mappings.json`。**
> §4.7.1 记录的 20:49:27 那次改写**已回滚**（该次回滚是**正确**的，原因见 §4.7.5）。
> **当前生效的是 20:53:18 的改写**，其 `schemaVersion` 保持 `1`（**未**升到 2），
> 执行器 `projects/workbench-v11/reports/p4-migrate-projectid.mjs`，
> 判据执行器 `projects/workbench-v11/reports/p4-criteria.mjs`（**19/19 PASS，退出码 0**）。

#### 4.7.0 ★ 当前生效状态（Captain 执行记录 · 2026-11-24 20:53:18）

| 项 | 值 |
| --- | --- |
| 执行时刻 | `2026-11-24T12:53:18.814Z`（＝本地 20:53:18.814 +08:00） |
| 执行人 | **Captain** |
| 执行器 | `projects/workbench-v11/reports/p4-migrate-projectid.mjs` |
| 改后 sha256 | `673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5` |
| 改后 mtime | `2026-11-24T20:53:18.827` |
| 改后字节数 | `26424`（改前 `12496`） |
| 改前 sha256（基线） | `43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614` |
| 改前备份（保留） | `projects/workbench-v11/reports/p4-mappings-pre-migration-2026-11-24T12-53-18-814Z.json`（sha256 = `43f90b2c…`，与基线**字节相同**） |
| `migration.migrationId` | `5d4992a8-050a-4e0d-beb8-b8591f28f202` |
| 判据结果 | **C-1…C-19 全 PASS，退出码 0**（实测输出见 §5.0.2） |
| `schemaVersion` | **`1`（保持不变）** —— 见 §4.7.5 |

**改后结构实测**（与 20:49 那次一致，仅 `schemaVersion` 不同）：

| 项 | 实测值 | 期望 | 判定 |
| --- | --- | --- | --- |
| `schemaVersion` | `1` | `1`（**不得**为 2，见 §4.7.5） | ✅ |
| `projects.length` | `2` | `2` | ✅ |
| `generationRole=historical-alias` | 1 条，`projectId=9db3a25d-…`，`supersededBy=55ead5e5-…` | — | ✅ |
| `generationRole=current` | 1 条，`projectId=55ead5e5-…`，`supersedes=9db3a25d-…` | — | ✅ |
| `missions[].projectId` | 12/12 = `55ead5e5-…` | 12/12 | ✅ |
| `missions[].projectIdPrevious` | 12/12 = `9db3a25d-…` | 12/12 | ✅ |
| `missions[].missionIdDerivationInputPrevious` | 12/12 存在；`containsProjectId=true` **4 条**、`false` **8 条** | 4 / 8 | ✅ 与 §4.2 标注一致 |
| `missions[].missionId` | 12 个值与改前**逐一相同** | 不变 | ✅ |
| `migration` 五要素 | `from=OLD` / `to=NEW` / `reason=HOST_AUTHORITATIVE_PROJECT_ID` / `migratedAt=2026-11-24T12:53:18.814Z` / `scope` 全非空 | 全非空 | ✅ |
| `primaryWorkspaceId` | `24730db3-5382-4239-b570-8ab946ad1bd5` | 同左 | ✅ |
| `primaryWorkspaceIdUnknownReason` / `workspaceIdsUnknownReason` | `null` / `null` | `null` | ✅ |
| `workspaceIds` | `["24730db3-5382-4239-b570-8ab946ad1bd5"]` | 单元素，不含 `b97b1daf…` / `70b9d38f…` | ✅ |
| `workspaceEnvironment.workspaceId` / `…UnknownReason` | `24730db3-…` / `null` | 同左 | ✅ |
| `p0BindingConsistency.consistent` | `false` | `false`（不得为 true） | ✅ |
| `p0BindingConsistency.reasonCodes` | 三个码齐全 | 齐全 | ✅ |
| `stats.projects` / `uniqueProjectIds` | `2` / `2` | `2` / `2` | ✅ |

#### 4.7.1 第一次改写尝试（20:49:27，**已回滚**）

| 项 | 值 |
| --- | --- |
| 执行时刻 | `2026-11-24T12:49:26.960Z`（＝本地 20:49:26.960 +08:00） |
| 执行人 | **Captain**（本任务未执行迁移） |
| 改后 sha256 | `6784d602485701a957379b596a6ef03651ef89543e69cb4fae0aff47d3af0a49` |
| 改后 mtime | `2026-11-24T20:49:27.013` |
| 改后字节数 | `26424`（改前 `12496`） |
| 改前 sha256（基线） | `43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614` |
| Captain 改前备份 | `projects/workbench-v11/reports/p4-mappings-pre-migration-2026-11-24T12-49-26-960Z.json`（sha256 = `43f90b2c…`，与基线**字节相同**） |
| 该次改写的判据结果 | **C-1…C-19 全 PASS，退出码 0**（实测输出见 §5.0.2） |
| `migration.migrationId` | `29936417-dd33-4651-8e5c-29f2fe854e9f` |
| 核验人 | eng-architect（attempt `a226c540-77bd-4f73-a606-ccd99249e4bd`） |
| **该次改写的实际状态** | **❌ 文档对真实读取器不可读** —— `schemaVersion=2` 被 `project-identity.js` 拒绝。**已回滚，正确。** |

#### 4.7.2 回滚后现状（**已被 20:53 的改写取代**）

> 本小节记录 20:50 时的**瞬时**状态（回滚干净、与基线字节相同）。
> **该状态已于 20:53:18 被 §4.7.0 的生效改写取代。**

| 项 | 实测值 | 与基线关系 |
| --- | --- | --- |
| `projects/workbench-v10/mappings.json` sha256 | `43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614` | **与基线字节相同** |
| 字节数 | `12496` | 与基线相同 |
| mtime | `2026-11-23T18:58:38.095` | **与基线相同**（回滚干净，非「改后又改回」的二次写入痕迹） |
| `schemaVersion` | `1` | 改前值 |
| `projects.length` / `generationRole=current` 记录数 | `1` / `0` | 改前值 |
| p0 | sha256 `94fd183f…`、mtime `2026-11-23T12:25:15.028` | **未变** |
| 旧账本 | 424 文件，mtime ≥ 20:30 者 **0** 个 | **未变** |

⇒ 回滚**无损且可核验**：当前文件与 P4-000 §9 基线、与 Captain 自留备份**三方 sha256 相同**。

#### 4.7.3 迁移落地时须重跑的项（Captain 执行者清单）

1. 照 §4.1/§4.1.1/§4.2/§4.3/§4.4/§4.5/§4.6 改写；
2. 跑 `node projects/workbench-v11/reports/p4-criteria.mjs` ⇒ 期望 **19/19 PASS、退出码 0**；
3. 在本节记录改后 sha256 / mtime / 字节数 / `migrationId`，并把状态改为「已生效」；
4. **保留**改前备份（Captain 已有先例：`p4-mappings-pre-migration-*.json`），以便回溯。

#### 4.7.4 该次（已回滚的）改写实测结构摘要

> 以下为 20:49:27 那次改写的实测值，**用于复核改写逻辑正确**；
> **不表示当前生效状态**。

| 项 | 该次改写实测值 | 期望 | 判定 |
| --- | --- | --- | --- |
| `schemaVersion` | `2` | `2` | ✅ |
| `projects.length` | `2` | `2` | ✅ |
| `generationRole=historical-alias` | 1 条，`projectId=9db3a25d-…`，`supersededBy=55ead5e5-…` | — | ✅ |
| `generationRole=current` | 1 条，`projectId=55ead5e5-…`，`supersedes=9db3a25d-…` | — | ✅ |
| `missions[].projectId` | 12/12 = `55ead5e5-…` | 12/12 | ✅ |
| `missions[].projectIdPrevious` | 12/12 = `9db3a25d-…` | 12/12 | ✅ |
| `missions[].missionIdDerivationInputPrevious` | 12/12 存在；`containsProjectId=true` **4 条**、`false` **8 条** | 4 / 8 | ✅ 与 §4.2 标注一致 |
| `missions[].missionId` | 12 个值与改前**逐一相同** | 不变 | ✅ |
| `migration` 五要素 | `from=OLD` / `to=NEW` / `reason=HOST_AUTHORITATIVE_PROJECT_ID` / `migratedAt=2026-11-24T12:49:26.960Z` / `scope` 全非空 | 全非空 | ✅ |
| `primaryWorkspaceId` | `24730db3-5382-4239-b570-8ab946ad1bd5` | 同左 | ✅ |
| `primaryWorkspaceIdUnknownReason` / `workspaceIdsUnknownReason` | `null` / `null` | `null` | ✅ |
| `workspaceIds` | `["24730db3-5382-4239-b570-8ab946ad1bd5"]` | 单元素，不含 `b97b1daf…` / `70b9d38f…` | ✅ |
| `workspaceEnvironment.workspaceId` / `…UnknownReason` | `24730db3-…` / `null` | 同左 | ✅ |
| `p0BindingConsistency.consistent` | `false` | `false`（不得为 true） | ✅ |
| `p0BindingConsistency.reasonCodes` | 三个码齐全 | 齐全 | ✅ |
| `stats.projects` / `uniqueProjectIds` | `2` / `2` | `2` / `2` | ✅ |

**该次改写的零破坏核验（同一执行器）**：C-17 `diffs=0`（p0 8 表 43 行**实际行值**与改前基线逐行相同）；
C-18 `changed=0 missing=0`（424 个旧账本文件 sha256 全部未变）。
⇒ **改写本身未波及 p0 与旧账本**，符合 P4-000 §4。
| 核验结果 | _（待填，见 §5）_ |

#### 4.7.5 ★★ K-3 撤回：`schemaVersion` 保持 `1`（Captain 最终裁定 · 2026-11-24 20:53）

**Captain 撤回 K-3（`schemaVersion` 1 → 2）。** 本节取代 §4.1.1 与 §5.1 的 C-19 原定义。

**原因 —— `schemaVersion` 是「映射读取器的契约版本」，不是自由的描述字段。**

源码事实：
- `plugin/dsh-agent-team/src/project-identity.js:38` ⇒ `export const MAPPING_SCHEMA_VERSION = 1`（**硬编码**）
- `project-identity.js:740` ⇒ `assertMappingShape()` 内
  `if (mapping.schemaVersion !== MAPPING_SCHEMA_VERSION) throw identityFault('MAPPING_SCHEMA_UNSUPPORTED', 500, …)`

**实测后果（20:53 Captain 亲自跑）**：`schemaVersion=2` 时
`loadMappingDocument()` 返回 `{exists:true, corrupt:{message:"mappings.json schemaVersion=2 不受支持"}}`，
`mapping` 为 **`null`** ⇒ **整份文档对真实读取器不可读**，所有下游消费者随即失败。
⇒ 20:49 那次改写虽然「C-1…C-19 全 PASS」，但那是**因为当时的 C-19 只检查 `schemaVersion===2` 这个字面值**，
**并未验证文档是否真能被读取器接受** —— 判据通过了，产物却是坏的。
（这正是阶段三守门纪律「**单次绿灯 ≠ 验收**」与「**判据必须触及真实路径**」的又一次实例。）

**实测确认（`schemaVersion=1` 时）**：
- `loadMappingDocument()` ⇒ `corrupt: null`
- `validateMapping()` ⇒ `ok: true`，**0 violations**
- `createMappingResolver().missions()` ⇒ **12 条**，全部携带**新** projectId
- `findProjectByWorkspaceId(mapping, "24730db3-…")` ⇒ `55ead5e5-…`
⇒ **新的 2 条 `projects[]` 结构与 5 个新字段在 `schemaVersion=1` 下完全兼容。**

**裁定**：**`schemaVersion` 保持 `1`。**
- 结构变更由**新字段本身**承载（`generation` / `generationRole` / `supersededBy` / `supersedes` /
  `migration` / `workspaceBinding` / `projectIdPrevious` / `projectIdMigration` /
  `missionIdDerivationInputPrevious`）＋ `stats.currentProjectId`；
- 读取器的契约**没有变**，所以版本号不该变。

**C-19 的新定义（已落到 `p4-criteria.mjs`）**：**读者兼容性**，而非版本号字面值。
必须在 **TEMP 副本**上调用**真实入口**并全部满足：
1. `loadMappingDocument()` 不报 `corrupt`；
2. `validateMapping()` ⇒ `ok` 且 **0 violations**；
3. `createMappingResolver().missions()` ⇒ **12 条**且**全部**携带新 projectId。

**给后续批次的硬规则**：若将来确实需要新的读取器契约，**版本号提升与读取器 `MAPPING_SCHEMA_VERSION` 的放宽
必须落在同一处改动**，并在过渡期让读取器**同时接受两个版本**；**不得**只改数据文件里的版本号。

> **📄 独立一页说明（便于后来者）**：`projects/workbench-v11/reports/P4-001-K3-schemaVersion-withdrawal.md`
> —— 含①为什么 `schemaVersion` 是读取器契约版本（两个源码行号）、②20:49「19/19 全 PASS 但产物不可读」的
> 具体机制、③**规则 K-3R**（版本提升与读取器放宽必须同批落地；过渡期同时接受两个版本；
> 结构扩展与版本提升必须拆成两批；「判据里出现字面值」必问「产物不可用时它会 FAIL 吗」）、
> ④新 C-19 严格更强的复现证据。
> **理由**：§4.1.1 的原文仍留在本文件里，**这是本批最容易被后来者重犯的坑**。

---

## §5 验收判据（写给执行者与复审者）

### §5.0 判据执行器（**取代原 jq 版；jq 在本机不存在**）

> **Captain 复审发现的机制缺陷（已修）**：本节原 §5.1 的「核验手段」列全部写作 `jq '…'`，
> 而**本机 `jq` 不存在**（`Get-Command jq` → 未找到）。
> **不可执行的判据等于没有判据** —— 阶段三的教训正是判据必须可真实执行。
> 判据**逻辑**本身经 Captain 用 node 等价式复核无误；本节改为**只用 node 实现**。

**执行器**：`projects/workbench-v11/reports/p4-criteria.mjs`（node v24.17.0，仓库既有 `.mjs` 探针风格）

```bash
# 用法（一个文件跑完 19 条，避免 19 次调用）
node projects/workbench-v11/reports/p4-criteria.mjs [mappingsPath]
#   默认 mappingsPath = projects/workbench-v10/mappings.json
#   可传路径以在 TEMP 副本上验证（判据对运行位置不敏感）
```

| 属性 | 值 |
| --- | --- |
| 覆盖判据 | C-1 … C-16、C-17、C-18、C-19（**19 条，缺一即视为未覆盖**） |
| 输出格式 | 每条一行 `C-N: PASS/FAIL  actual=…  expected=…`，末尾 `TOTAL/PASS/FAIL` + `FAILED_IDS` + `VERDICT` |
| 退出码 | `0` = 全 PASS；`1` = 有 FAIL；`2` = 执行器自身出错（解析失败等） |
| 只读性 | 不写 `mappings.json`、不写 p0、不写旧账本；p0 经 `mode=ro&immutable=1` URI 打开；临时快照用后即删（实测无残留） |
| 依赖基线 | `projects/workbench-v11/reports/P4-001-evidence/p0-baseline-values.json`（p0 值级基线）、`…/old-ledger-baseline.json`（旧账本基线） |

**C-17 的方法说明（重要，避免不可证伪的主张）**：
P4-000 §9 给出的 p0 每表 sha256 **无法复现其序列化方法**（本人尝试了 12 种候选序列化，
含仓库自带的 `p0-store.py` 的 `canonical()`，**均不匹配**）。
⇒ 若拿 §9 的哈希去比对，就是一个**不可证伪**的断言（既可能「数据变了」，也可能「只是方法不同」）。
故 C-17 改为**值级比对**：把 p0 8 张表的**实际行值**与改前只读捕获的值级基线逐行比对，
`diffs` 必须是 `0`。**这比哈希比对更强**（值相同但序列化不同 ⇒ 仍 PASS）。
§9 的哈希仍然保留为**参考基线**，但不作判据。

**§5.0.1 判据具备判别力的证据（Captain 要求：必须先在改前态跑一遍）**

> ⚠ **本小节是留痕**：下列输出是 **2026-11-24 20:40 前后、C-19 仍为「`schemaVersion == 2`」字面值检查**时跑的。
> C-19 现已改为**读者兼容性**判据（§4.7.5），本小节中的 C-19 行**不代表当前判据**。
> **当前生效态的权威输出见 §5.0.3。**

**改前态（真实 `mappings.json`，sha256 `43f90b2c…`）—— 实测输出（★ C-19 行为旧版）**：

```
C-1: FAIL  actual=projects.length=1  expected=2
C-2: FAIL  actual=currentCount=0 currentProjectId=[]  expected=currentCount=1 currentProjectId="55ead5e5-…"
C-3: FAIL  actual=aliasCount=0 aliasProjectId=[]  expected=aliasCount=1 aliasProjectId="9db3a25d-…"
C-4: FAIL  actual=missionsWithProjectId!=NEW=12 of 12  expected=0
C-5: FAIL  actual=missionsMissingProjectIdPrevious=12 of 12  expected=0
C-6: FAIL  actual=oldIdInCurrentSlots=12 of 12  expected=0
C-7: FAIL  actual=aliasSpots=0 (structural=0/4 + missionPrevious=0/12)  expected=>=16
C-8: FAIL  actual=migration block ABSENT  expected=all of from/to/reason/migratedAt/scope present, from=OLD, to=NEW
C-9: FAIL  actual=p0BindingConsistency ABSENT  expected=consistent=false
C-10: FAIL  actual=missing=["P0_BINDING_REGISTRY_PATH_MISMATCH","P0_HOST_NOT_CONNECTED","P0_ATTESTATION_UNVERIFIED"] present=[]  expected=[…]
C-11: FAIL  actual=primaryWorkspaceId=null currentCount=0  expected=24730db3-5382-4239-b570-8ab946ad1bd5
C-12: FAIL  actual=primaryWorkspaceIdUnknownReason=null currentCount=0  expected=null (and exactly one current record)
C-13: FAIL  actual=workspaceIds=null currentCount=0  expected=["24730db3-5382-4239-b570-8ab946ad1bd5"]
C-14: PASS  actual=missionIds=12 setEqualToBaseline=true  expected=12 ids identical to pre-migration baseline
C-15: PASS  actual=JSON.parse succeeded  expected=parse succeeds
C-16: FAIL  actual=stats.projects=1 stats.uniqueProjectIds=1  expected=projects=2 uniqueProjectIds=2
C-17: PASS  actual=tables=8 totalRows=43 diffs=0  expected=p0 row values identical to pre-migration baseline
C-18: PASS  actual=baselineFiles=424 changed=0 missing=0  expected=changed=0 missing=0
C-19: FAIL  actual=schemaVersion=1  expected=2        ← ★ 旧判据（字面值检查），已被 §4.7.5 取代

TOTAL=19 PASS=4 FAIL=15
FAILED_IDS=["C-1","C-2","C-3","C-4","C-5","C-6","C-7","C-8","C-9","C-10","C-11","C-12","C-13","C-16","C-19"]
VERDICT=HAS_FAILURE        （退出码 1）
```

**判别力解读**：
- **15 条 FAIL** —— 全部迁移相关判据在改前态**正确地失败** ⇒ 判据确实在测它该测的东西。
- **4 条 PASS** —— C-14（missionId 未变）、C-15（可解析）、C-17（p0 未变）、C-18（旧账本未变）
  是**不变量判据**：它们在改前态**本就该通过**，若它们在改前态 FAIL，说明判据写错了。
- 若改前态 19 条全 PASS ⇒ 判据没有判别力（这正是 Captain 要求验证的情形；实测未发生）。

**改后态（模拟已迁移文件，%TEMP% 副本）—— 实测输出摘要**：
`TOTAL=19 PASS=19 FAIL=0`，`VERDICT=ALL_PASS`，退出码 `0`。
⇒ 判据**双向可证伪**：改前 FAIL、改后 PASS。

**变异体测试（8 个变异，确认判据能抓住具体违规）**：

| 变异 | 期望被谁抓住 | 实测捕获 |
| --- | --- | --- |
| M1 抹掉历史（别名记录的 projectId 改成 NEW） | C-3 / C-7 | `C-3` ✅ |
| M1b 抹掉来源留痕（删 `projectIdPrevious` / `supersedes` / `supersededBy` / `migration.from`） | C-7 独立触发 | `C-5, C-7, C-8` ✅（**C-7 独立命中**） |
| M2 残留 1 条旧 mission 引用 | C-4 / C-6 | `C-4, C-6` ✅ |
| M3 伪造一致（`consistent=true`） | C-9 | `C-9` ✅ |
| M4 删掉 2 个原因码 | C-10 | `C-10` ✅ |
| M5 删掉 `migration.migratedAt` | C-8 | `C-8` ✅ |
| M6 把 `b97b1daf…` 塞进 `workspaceIds` | C-13 | `C-13` ✅ |
| M7 改掉 1 个 missionId | C-14 | `C-14` ✅ |
| M8 `schemaVersion` 升到 2（旧判据假设这是**必需**的） | 旧 C-19 会 PASS ❌ | **新 C-19 FAIL** ✅ `loadMappingDocument corrupt={"message":"mappings.json schemaVersion=2 不受支持"}`（实测复现，见 §5.0.3） |

全部 8 个变异**均被捕获且退出码为 1** ⇒ 判据具备真实判别力，不是橡皮章。

#### §5.0.2 历史留痕：20:49:27 那次改写（**已回滚，且判据当时是错版的**）

> ⚠ **本小节是留痕，不表示当前生效态。** 两处关键限定：
> ① 该次改写**已回滚**（回滚后文件与基线字节相同，见 §4.7.2）；
> ② **该次「19/19 PASS」是假绿灯** —— 当时的 C-19 只检查 `schemaVersion === 2` 这个**字面值**，
>    而 `schemaVersion=2` 的产物**对真实读取器不可读**（见 §4.7.5）。
>    ⇒ **「判据全 PASS」不等于「产物可用」** —— 这是本批最重要的一条教训。

```
P4-001 criteria runner
mappings : projects/workbench-v10/mappings.json
sha256   : 6784d602485701a957379b596a6ef03651ef89543e69cb4fae0aff47d3af0a49
mtime    : 2026-11-24T12:49:27.014Z
node     : v24.17.0
…（C-1…C-18 全部 PASS）…
C-19: PASS  actual=schemaVersion=2  expected=2        ← ★ 旧判据（字面值检查）

TOTAL=19 PASS=19 FAIL=0
FAILED_IDS=[]
VERDICT=ALL_PASS        （退出码 0）
```

**该产物的真实命运（实测）**：`schemaVersion=2` ⇒
`loadMappingDocument()` 返回 `{corrupt:{message:"mappings.json schemaVersion=2 不受支持"}}`，
`mapping === null` ⇒ **整份文档对真实读取器不可读**。
Captain 于 20:49 回滚该次改写（回滚正确），并于 20:53 **改正 K-3 裁定本身**、改写 C-19 后重新执行。

#### §5.0.3 ✅ 当前生效态实测（2026-11-24 20:53:18 改写，**权威输出**）

```
P4-001 criteria runner
mappings : projects/workbench-v10/mappings.json
sha256   : 673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5
mtime    : 2026-11-24T12:53:18.827Z
node     : v24.17.0

C-1: PASS  actual=projects.length=2  expected=2
C-2: PASS  actual=currentCount=1 currentProjectId=["55ead5e5-eccb-4f87-bae9-c2acbba63684"]  expected=currentCount=1 currentProjectId="55ead5e5-…"
C-3: PASS  actual=aliasCount=1 aliasProjectId=["9db3a25d-9880-5287-a46b-972ddece09ff"]  expected=aliasCount=1 aliasProjectId="9db3a25d-…"
C-4: PASS  actual=missionsWithProjectId!=NEW=0 of 12  expected=0
C-5: PASS  actual=missionsMissingProjectIdPrevious=0 of 12  expected=0
C-6: PASS  actual=oldIdInCurrentSlots=0 of 13  expected=0
C-7: PASS  actual=aliasSpots=16 (structural=4/4 + missionPrevious=12/12)  expected=>=16
C-8: PASS  actual=missing=[] from=9db3a25d-9880-5287-a46b-972ddece09ff to=55ead5e5-eccb-4f87-bae9-c2acbba63684 reason=HOST_AUTHORITATIVE_PROJECT_ID migratedAt=2026-11-24T12:53:18.814Z  expected=all of from/to/reason/migratedAt/scope present, from=OLD, to=NEW
C-9: PASS  actual=consistent=false  expected=consistent=false
C-10: PASS  actual=missing=[] present=["P0_BINDING_REGISTRY_PATH_MISMATCH","P0_HOST_NOT_CONNECTED","P0_ATTESTATION_UNVERIFIED"]  expected=[…]
C-11: PASS  actual=primaryWorkspaceId=24730db3-5382-4239-b570-8ab946ad1bd5 currentCount=1  expected=24730db3-…
C-12: PASS  actual=primaryWorkspaceIdUnknownReason=null currentCount=1  expected=null (and exactly one current record)
C-13: PASS  actual=workspaceIds=["24730db3-5382-4239-b570-8ab946ad1bd5"] currentCount=1  expected=["24730db3-…"]
C-14: PASS  actual=missionIds=12 setEqualToBaseline=true  expected=12 ids identical to pre-migration baseline
C-15: PASS  actual=JSON.parse succeeded  expected=parse succeeds
C-16: PASS  actual=stats.projects=2 stats.uniqueProjectIds=2  expected=projects=2 uniqueProjectIds=2
C-17: PASS  actual=tables=8 totalRows=43 diffs=0  expected=p0 row values identical to pre-migration baseline
C-18: PASS  actual=baselineFiles=424 changed=0 missing=0  expected=changed=0 missing=0
C-19: PASS  actual=schemaVersion=1 load=clean validate=ok(0 violations) resolver.missions=12 allOnNewProjectId=true  expected=reader accepts the document and resolves the NEW project identity

TOTAL=19 PASS=19 FAIL=0
FAILED_IDS=[]
VERDICT=ALL_PASS        （退出码 0）
```

**⚠ 注意 C-19 的 `actual` 里 `schemaVersion=1`** —— 这**不是**矛盾，而是**正确**的：
C-19 现在检查的是「**真实读取器能否接受并正确解析**」，而 `schemaVersion` 依 K-3 撤回**保持 `1`**（§4.7.5）。
`load=clean` + `validate=ok(0 violations)` + `resolver.missions=12 allOnNewProjectId=true`
三项合起来才说明**这份文档真的可用** —— 这比「版本号字面值等于 2」强得多。

**判据执行器当前指纹**：`projects/workbench-v11/reports/p4-criteria.mjs`
sha256 `8d4d252ae7aade22f5f1c5d04d0a42eb1288118b4c14ab0c5915e37b44b7de85`（19923 B）。
（★ 该文件已被 Captain 更新以实现新的 C-19；本任务**未**改动它，仅按 Captain 的要求核对其行为。）

**新 C-19 的判别力实测（本任务独立验证，Captain 20:54 通知后复现）**：

| 输入 | 旧 C-19（字面值） | **新 C-19（读者兼容性）** |
| --- | --- | --- |
| `schemaVersion=2` 的坏产物（20:49 那次改写） | **PASS** ❌ 假绿灯 | **FAIL** ✅ `loadMappingDocument corrupt={"message":"mappings.json schemaVersion=2 不受支持"}` |
| 仿改前态（projectId 指回旧代际） | PASS ❌ | **FAIL** ✅ `corrupt={"message":"…mission 3c1ceafe-… 指向不存在的 projectId"}` |
| 真实生效态（20:53） | — | **PASS** ✅ `load=clean validate=ok(0 violations) resolver.missions=12 allOnNewProjectId=true` |

⇒ 新 C-19 **能抓住旧 C-19 漏掉的坏产物**，是**严格更强**的判据。

**判据全生命周期的多态证据**（各自标注对应的执行对象与判据版本，避免混淆）：

| 运行对象 | 判据版本 | 结果 | 退出码 | 证明什么 |
| --- | --- | --- | --- | --- |
| 改前态（真实文件，sha `43f90b2c…`） | 旧 C-19 | 15 FAIL / 4 PASS | 1 | 判据**能失败** —— 不是橡皮章 |
| 模拟改后态（%TEMP% 副本） | 旧 C-19 | 19 PASS | 0 | 判据**能通过** —— 满足条件即通过 |
| 8 个变异体 | 旧 C-19 | 全部被捕获 | 1 | 判据能**抓住具体违规** |
| 20:49 真实改写（**已回滚**） | 旧 C-19 | 19 PASS ⚠ | 0 | ❌ **假绿灯** —— 产物对真实读取器不可读 |
| `schemaVersion=2` 坏产物（复现） | **新 C-19** | **FAIL** | 1 | ✅ 新判据**能抓住旧判据漏掉的坏产物** |
| 仿改前态（复现） | **新 C-19** | **FAIL** | 1 | ✅ 读者解析路径真实生效 |
| **20:53 真实生效态（当前）** | **新 C-19** | **19 PASS** | **0** | ✅ 判据在**真实可用产物**上通过 |

**结论（修正后）**：
① 判据集**有效且可证伪**（改前失败 / 改后通过 / 变异被捕获，三态齐备）；
② 但 **2026-11-24 20:49 那次「19/19 全 PASS」是假绿灯** ——
   当时的 C-19 是**字面值检查**（`schemaVersion === 2`），未触及真实读取路径，
   导致一个**不可读的产品**拿到绿灯。**单次绿灯 ≠ 验收**；
③ 现行 C-19（读者兼容性，见 §4.7.5）**触及真实入口**，
   并经「`schemaVersion=2` 坏产物」「仿改前态」两个反例实证**严格更强**；
④ **当前 `mappings.json` 为 20:53 生效态**（sha `673936c8…`，`schemaVersion=1`），
   判据 **19/19 PASS、退出码 0**（§5.0.3）。

### §5.1 判据矩阵（输入组合矩阵，P4-000 §6.8）—— 核验手段已全部改为 node

| # | 输入 / 条件 | 期望结果 | 核验手段（**可执行**） |
| --- | --- | --- | --- |
| C-1 | 改后 `projects[]` 长度 | `2` | `node projects/workbench-v11/reports/p4-criteria.mjs` |
| C-2 | `generationRole == "current"` 的记录数及其 `projectId` | `1` 且 `= 55ead5e5-…` | 同上 |
| C-3 | `generationRole == "historical-alias"` 的记录数及其 `projectId` | `1` 且 `= 9db3a25d-…` | 同上 |
| C-4 | `missions[].projectId != 55ead5e5-…` 的记录数 | `0` | 同上 |
| C-5 | 缺 `projectIdPrevious` 的 mission 数 | `0` | 同上 |
| C-6 | 旧 ID 出现在**当前 projectId 位置**（current 记录 + 全部 mission）的次数 | `0` | 同上（判据逻辑见 §5.2） |
| C-7 | 旧 ID 作为**别名/留痕**出现的位置数 | `≥ 16`（结构位 4：别名记录 / `supersededBy` / `supersedes` / `migration.from` ＋ 12 条 `projectIdPrevious`） | 同上（判据逻辑见 §5.2） |
| C-8 | `migration` 五要素齐全且 `from`/`to` 正确 | `from` / `to` / `reason` / `migratedAt` / `scope` 全非空，`from=OLD`、`to=NEW` | 同上 |
| C-9 | `workspaceBinding.p0BindingConsistency.consistent` | `false`（**不得**被改成 `true`） | 同上 |
| C-10 | `reasonCodes` | 含 `P0_BINDING_REGISTRY_PATH_MISMATCH` / `P0_HOST_NOT_CONNECTED` / `P0_ATTESTATION_UNVERIFIED` 三个码 | 同上 |
| C-11 | `primaryWorkspaceId` | `24730db3-5382-4239-b570-8ab946ad1bd5` | 同上 |
| C-12 | `primaryWorkspaceIdUnknownReason` | `null`（且须恰好存在 1 条 current 记录，防止**空过**） | 同上 |
| C-13 | `workspaceIds` | `["24730db3-…"]`（**不含** `b97b1daf…`、**不含** `70b9d38f…`） | 同上 |
| C-14 | `missions[].missionId` 集合 | 与改前**完全相同**（12 个，逐一比对） | 同上（内置改前基线常量） |
| C-15 | 文件可被 `JSON.parse` | 成功 | 同上 |
| C-16 | `stats.projects` / `uniqueProjectIds` | `2` / `2` | 同上 |
| C-17 | **p0 零破坏** | 8 张表**实际行值**与改前值级基线逐行相同（`diffs=0`） | 同上（见 §5.0 方法说明） |
| C-18 | **旧账本零破坏** | `projects/*/tasks.json\|project.json\|goal.md\|events.jsonl` 全部 sha256 未变（424 文件） | 同上 |
| **C-19** | **真实读取器兼容性**（★ 已取代原「`schemaVersion`==2」判据，见 §4.7.5） | `loadMappingDocument` 不报 `corrupt` **且** `validateMapping` 0 violations **且** `createMappingResolver().missions()` 返回 12 条且全部携带新 projectId | 同上（`p4-criteria.mjs` 内 `checkReaderCompatibility()`，在 TEMP 副本上跑真实入口） |

### §5.2 C-6 / C-7 的判据逻辑（关键：区分「当前 projectId」与「别名留痕」）

**⚠ 直接对全文件检索 `9db3a25d` 会命中别名留痕，因此不能用「全文件 0 命中」作判据** ——
这正是 P4-000 §1「未迁移的引用点必须为零」最容易被误执行的一点。
**Captain 已采纳此口径并写入契约。**

**C-6（当前身份位置不得出现旧 ID）** —— 判定槽位 =
`projects[]` 中 `generationRole == "current"` 的 `projectId` ＋ **全部** `missions[].projectId`。
期望命中数 `0`。

**C-7（别名留痕必须仍在）** —— 判定槽位 =
① 存在 1 条 `generationRole == "historical-alias"` 记录；
② 该记录的 `projectId == OLD`；
③ 该记录的 `supersededBy == NEW`；
④ current 记录的 `supersedes == OLD`；
⑤ current 记录的 `migration.from == OLD`；
⑥ 全部 12 条 `missions[].projectIdPrevious == OLD`。
期望命中数 `≥ 16`（⑤ 为 4 个结构位 + ⑥ 的 12 条）。

**C-6/C-7 的双向性**是本判据的核心：单向「0 命中」会把「抹掉历史」误判为通过；
单向「必须出现」会把「残留旧引用」误判为通过。**两者同时成立才通过。**
（已由变异体 M1 / M1b / M2 实证：抹历史触发 C-3+C-7，残留引用触发 C-4+C-6。）

### §5.3 已知项与后续批次建议（不在本批处理）

| # | 事项 | 本批处理 | 状态 / 建议 |
| --- | --- | --- | --- |
| K-1 | 4 条 `mint-unregistered` mission 的 missionId **派生输入**含 projectId | **不改 missionId**（Captain 裁定）；逐条留 `missionIdDerivationInputPrevious`（含 `containsProjectId` / `projectId` / `formula` / `namespace` / `legacySlug`） | ✅ **已裁定结案**（见 §4.2）。后续若要重新派生，属新的身份代际变更，需单独裁定 |
| K-2 | p0 `bindings` 内部不自洽（I-1/I-2/I-3） | 映射侧留痕，**不修 p0** | p0 侧修复需 `p0-bind`；P4-000 §7 记录了 `confirmCapability=ACTOR_AUTHORITY_UNCONNECTED` 的阻塞风险 |
| K-3 | `schemaVersion` 是否 1→2 | **保持 `1`，不升** | ❌ **K-3 已撤回**（Captain 2026-11-24 20:53，见 §4.7.5）。`schemaVersion` 是**读取器契约版本**，`project-identity.js:38` 硬编码为 `1`、`:740` 对其它值抛 `MAPPING_SCHEMA_UNSUPPORTED` ⇒ 升到 2 会让文档**对真实读取器不可读**。结构变更由新字段承载。C-19 改为**读者兼容性**判据 |
| K-4 | 宿主 HTTP 层新路由验收 / 真实模型调用闭环 | ⛔ **本批不做**（用户裁定不重启） | 推迟至后续批次 |
| K-5 | `b97b1daf…`（p0 registry 工作区）的真实归属 | **保持未判定**；已给出**可执行判定路径** E-1/E-2/E-3 + 三条同时满足的判定门槛 | ✅ **已裁定结案**（见 §4.4.1） |

---

## §6 与上位契约的对应关系

| P4-000 条目 | 本文件对应 | 状态 |
| --- | --- | --- |
| §1 D-1（甲方案：宿主权威 + 历史别名 + 留痕） | §1、§4.1、§4.2 | ✅ 方案已给出 |
| §1「不得就地改写」 | §4.1（新代际记录并存，旧记录降级保留） | ✅ |
| §1「迁移须留：旧→新映射 / 原因 / 时间 / 生效范围」 | §4.1 `migration` 块（`from`/`to`/`reason`/`migratedAt`/`scope`） | ✅ 四要素齐全 |
| §1「未迁移的引用点必须为零」 | §5.2（C-6/C-7 双向判据） | ✅ 判据已定；⛔ 改后核验待执行 |
| §2 身份对账 | §2.3、§2.4（真机实测 + 独立佐证） | ✅ |
| §4「禁改旧账本」 | §2.2 分类 B/C 明确不改写历史报告与事件流 | ✅ |
| §6 判据纪律（输入组合矩阵 / 不伪造 / 不用 unknown 掩盖） | §5.1 判据矩阵、§4.4 不一致留痕 | ✅ |
| §7「不伪造成功」 | §0 三档证据分级、§2.5 负向结论如实记录 | ✅ |
| §9 改前基线 | §2.1（源文件与字节副本 sha256 相同） | ✅ 已复核 |
| Captain 追加裁定（不重启 / 推迟真实闭环） | §0、§5.3 K-4 | ✅ 已记录 |

---

## §7 证据与命令索引

### §7.1 实际执行的命令（全部只读；无一处修改 `mappings.json` 或 p0）

| # | 命令 / 动作 | 结果 | 等级 |
| --- | --- | --- | --- |
| E-1 | `Get-FileHash -Algorithm SHA256 projects\workbench-v10\mappings.json` | `43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614` | ✅ |
| E-2 | `Get-FileHash -Algorithm SHA256 $env:TEMP\p4-mappings-baseline.json` | 同 E-1（字节副本有效） | ✅ |
| E-3 | `Get-Item …mappings.json` mtime / Length | `2026-11-23T18:58:38.095` / `12496` | ✅ |
| E-4 | 全仓 `Select-String '9db3a25d' -List`（排除 `.git`） | 18 个文件（§2.2 三类划分） | ✅ |
| E-5 | `py -3` + `sqlite3.connect('file:…p0.sqlite3?mode=ro&immutable=1', uri=True)` → `select * from bindings` | 见 §2.3 | ✅ 真机（p0 只读） |
| E-6 | 同上 → `select * from identities where kind='mission'` | 8 行（§2.3） | ✅ 真机（p0 只读） |
| E-7 | 读 `%APPDATA%\dsh-desktop\harness\storages\workspace.json` → `global.workspaceIds` | 含 `24730db3…` 与 `b97b1daf…`（§2.4） | ✅ 真机（宿主） |
| E-8 | 读 `%APPDATA%\dsh-desktop\harness\profiles\web\desktop-storage.json` → `dsh-agent-team.manager.v1` | `{"mode":"project","workspaceId":"24730db3-…"}`（§2.4） | ✅ 真机（宿主） |
| E-9 | 同上 → `dsh-desktop-workbenches.native-location.v1` | `workspaceId: 70b9d38f-…`（§2.4；**宿主活动改写**） | ✅ 真机（宿主） |
| E-10 | 读 `.agent-team-manager\management.json` → `taskAcceptances[0]` | `workspaceId: 24730db3-…`，`decision: accepted`，`identityVerified: false`（§2.4） | ✅ 真机（宿主） |
| E-11 | `Invoke-WebRequest http://127.0.0.1:43129/api/agent-team` | **HTTP 401**（§2.5） | ✅ 真机（负向结论） |

### §7.2 未执行 / 不可执行的事项（如实声明）

| # | 事项 | 原因 |
| --- | --- | --- |
| N-1 | 独立复现宿主 `GET /api/agent-team` → `workspaces[]` | 需宿主认证；P4-000 §4 禁处理/落盘 token ⇒ 沿用 P4-000 §2 与 Captain 20:15 的实测（见 §2.5 交叉说明） |
| N-2 | 修改 `mappings.json` | 本任务 writeSet 仅限本文件（Captain 指示） |
| N-3 | 写入 p0 | P4-000 §4 禁止；p0 以只读 URI 打开 |
| N-4 | 重启宿主 / 发真实模型调用 | 用户裁定本批不重启；真实闭环推迟 |
| N-5 | ~~校验 §5.1 判据 C-1…C-19~~ | ✅ **已执行**（Captain 20:53:18 的**生效**改写产物 ⇒ **19/19 PASS，退出码 0**，见 §5.0.2 与 §4.7.0）。迁移**当前已生效**；零破坏核验：C-17 `diffs=0`、C-18 `changed=0 missing=0` |

---

## §8 结论

1. **D-1 迁移方案已给出并自洽**：以宿主权威 `55ead5e5-…` 为当前 projectId，
   旧 `9db3a25d-…` **降级保留为历史代际别名记录**（不就地改写），
   旧→新映射、迁移原因（宿主权威）、迁移时间、生效范围四要素齐全（§4.1）。
2. **12 条 mission 引用**（§4.2 全表）全部改指新 projectId，逐条留 `projectIdPrevious`；
   并按 Captain 裁定 **逐条标注 K-1**（4 条 `mint-unregistered` 的 missionId 派生输入含 projectId），
   额外留 `missionIdDerivationInputPrevious`（`containsProjectId` / `projectId` / `formula` / `namespace` / `legacySlug`）。
3. **Captain 必答项 1 已答**：宿主 `24730db3-…` **需要字段承载**，落在 **project 级**
   `primaryWorkspaceId` / `workspaceIds`（复用已存在字段），并新增 `workspaceBinding` 承载宿主实测事实；
   `b97b1daf…` 与 `70b9d38f…` **不写入** `workspaceIds`（前者归属未判定，后者为宿主运行态不稳定指针）。
4. **Captain 必答项 2 已答**：p0 绑定内部不自洽 **记为「已知不一致 + 原因码」**，
   原因码直接取 p0 自述值（`unconnected` / `unverified` / registry-path mismatch），
   **不伪造一致、不代宿主判定归属、不修 p0**；
   并按 Captain 裁定为 K-5 给出**可执行判定路径** E-1/E-2/E-3 与「三条同时满足」的判定门槛（§4.4.1）。
5. **本任务未执行迁移；迁移已由 Captain 执行并生效**：
   ① **20:49:27** 首次改写（sha `6784d602…`）经本任务核验为 19/19 PASS，
      但 **C-19 当时是字面值检查 ⇒ 假绿灯**（产物对真实读取器不可读）；
      Captain 随后**回滚**（回滚正确）并**改正 K-3 裁定本身**；
   ② **20:53:18** 生效改写（sha `673936c8…`、26424 B、mtime `2026-11-24T20:53:18.827`，
      `migrationId=5d4992a8-050a-4e0d-beb8-b8591f28f202`，
      改前备份 `reports/p4-mappings-pre-migration-2026-11-24T12-53-18-814Z.json` 保留作审计留痕）；
      本任务用**新版 C-19** 独立复核 ⇒ **19/19 PASS、退出码 0**（§5.0.3），
      且 C-17（p0 逐行值级比对 `diffs=0`）/ C-18（424 旧账本文件 `changed=0 missing=0`）确认**零破坏**。
   ⇒ **迁移当前已生效**。
6. **判据已可执行且已证明具备判别力**（Captain 复审指出的缺陷已修）：
   原 §5.1 的核验手段全部写作 `jq`，而**本机无 `jq`** —— 不可执行的判据等于没有判据。
   现为**单文件 node 执行器** `projects/workbench-v11/reports/p4-criteria.mjs`，
   一次跑完 **C-1…C-19**，有 FAIL 即退出码非 0。
   实测：改前态 15 FAIL / 4 PASS（判别力成立）、模拟改后态 19/19 PASS、8 个变异体全部被捕获、
   **真实生效态 19/19 PASS**。
   C-17 弃用无法复现序列化方法的 §9 哈希，改用**值级比对**（更严且可证伪）。
   C-19 已由「`schemaVersion==2` 字面值检查」改为**读者兼容性**判据
   （`loadMappingDocument` + `validateMapping` + `createMappingResolver` 跑真实入口），**严格更强**（§5.0.3）。
7. **Captain 裁定状态**：K-1 ✅结案（本批不改 missionId + 逐条留派生输入）；
   **K-3 ❌已撤回**（`schemaVersion` 保持 `1`，见 §4.7.5）⇒ C-19 改为读者兼容性判据；
   K-5 ✅结案（保持未判定 + 给出可执行判定路径 E-1/E-2/E-3）。
8. **已知项 5 条**（§5.3）如实列出；K-1/K-5 已结案，**K-3 已撤回并改为「保持 `schemaVersion=1`」（见 §4.7.5）**，K-2/K-4 仍为后续批次事项。
9. **本批最重要的一条教训（§4.7.5）**：**单次绿灯 ≠ 验收**。
   20:49 那次改写「19/19 全 PASS」却是**不可读产物** —— 因为判据只查了字面值、没触及真实读取路径。
   ⇒ 判据必须触及**真实入口**；版本号提升与读取器放宽**必须同批落地**，过渡期**同时接受两个版本**。

---

**文档结束** · 产出人 eng-architect · attempt `a226c540-77bd-4f73-a606-ccd99249e4bd`
**修订 r2**（2026-11-24 20:50）· 依 Captain 复审意见：jq 判据 → node 执行器、K-3 裁定、K-1 逐条留痕、K-5 判定路径、§2.5 交叉说明
**修订 r3**（2026-11-24 20:58）· 依 Captain 20:54 通知：核对并补齐 **K-3 撤回**后的过时表述 ——
新增 **§5.0.3**（20:53 生效态权威输出）、把 §5.0.2 明确标注为「已回滚且判据当时是错版的」假绿灯留痕、
修正 §5.0.1 的旧 C-19 行、补齐多态证据表、修正 §4.5 `schemaVersion` 行与 M8 变异行、订正 §8 结论 5/6/7。
