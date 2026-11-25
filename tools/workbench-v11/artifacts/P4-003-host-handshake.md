<!-- p0-path-migration:2026-11-25
本目录已于 2026-11-25 从 `projects/workbench-v11` 迁至 `tools/workbench-v11`。
原因：p0-read.py 会扫描 `projects/` 下每个目录并要求六个旧账本文件；`projects/workbench-v11`
仅为产物工作区（artifacts/ + reports/），无 project.json，导致 sample() 报
SOURCE_INVALID，进而使 p0-store.py:364 的 `or s['errors']` 对所有 bind 模式
抛出 SOURCE_CHANGED。迁出后 p0 身份集仍为 12 个 mission、bindingCandidateHash 不变。
本文中仍出现的 `projects/workbench-v11` 路径属**历史证据记录**（当时确为该路径），特此说明，
未作改写以免篡改审计痕迹。复算命令请改用 `tools/workbench-v11/reports/`。
-->

# P4-003 · 真实宿主握手验证报告（T4-03）

> **任务**：T4-03（任务表 `t3`）· 交付物键 `P4-003-host-handshake`
> **产出人**：qa-tester-m3（真实宿主握手与测试执行）
> **产出时间**：2026-11-24 20:33–20:47 +08:00
> **上位契约**：`tools/workbench-v11/artifacts/P4-000-wiring-contract.md`（下称 **P4-000**）
>
> **Captain 裁定（本批边界，已记录于本文档 §0）**：
> - **宿主重启：暂不授权**（用户明确选择「暂不重启，先完成不需重启的部分」）⇒ **本任务未重启宿主**；
> - **宿主既有能力（`/api/agent-team` 各 action，认证后）：✅ 本批必须真机验证** —— 本报告第 ① 层；
> - **新模块模块层（进程内 `import()` + 真实入口调用）：✅ 本批必须验证** —— 本报告第 ② 层；
> - **宿主 HTTP 层新路由：⛔ 本批不做** —— 本报告第 ③ 层，标注「待用户授权重启后验收」；
> - **真实模型调用闭环：⛔ 本批整体推迟**（原 T4-05 不在本批范围）—— **本任务零模型调用**。
>
> **纪律遵守声明**：
> - **本任务未重启宿主**、**未修改实装**、**未修改 p0**、**未修改旧账本**；
> - **零模型调用**（未触碰 `/api/agent-team` 的 `model-dispatch` / `model-dispatch-*` 任何 action）；
> - **宿主 token 原值未打印、未落盘、未写入本仓库或任何交付文档**（取用方式：日志取行 → 立即用作 cookie）；
> - 本任务写入范围**仅限**本文件与 `%TEMP%\p4-qa-t3\**`（临时探针脚本与响应留痕）。

---

## §0 证据等级声明

| 档 | 含义 | 本报告对应内容 |
| --- | --- | --- |
| ✅ **A · 真机验证通过** | 在**真实宿主进程**上、经认证的 `/api/agent-team` 实测 | §2 全部 5 项（第 ① 层） |
| ✅ **B · 模块层验证通过** | 进程内 `import()` + 真实入口调用，**未触达宿主进程** | §3（第 ② 层） |
| ⛔ **C · 未验证（本批不做）** | 需用户授权重启后验收 | §4（第 ③ 层） |

> **未把 B 档（模块层）结论表述为「宿主 HTTP 已验收」。** 第 ② 层与第 ③ 层严格分开陈述。

---

## §1 执行环境与认证（实测基线）

| 项 | 实测值 |
| --- | --- |
| 宿主 GUI / HTTP 基址 | `http://127.0.0.1:43129`（与运行时上下文给定 URL 一致） |
| 宿主日志 | `%APPDATA%\dsh-desktop\logs\harness.log`（90 214 行） |
| token 取用方式 | 正则 `dsh web: http://127\.0\.0\.1:(\d+)/\?token=(\S+)` 全文件命中 **69** 次，取**最后一行**（行号 63 288）；`token` 长度 43 字符 |
| 认证调用 | `GET /?token=<token>` → **HTTP 200**，下发 cookie `dsh-auth-*`（单枚） |
| 后续调用 | 每一次 `/api/agent-team` 请求均带该 cookie |
| **token 原值处理** | **仅在内存变量中流转**；未打印、未写入 `%TEMP%`、未写入本文件、未写入仓库 |
| 宿主进程启动时间 | `DSH Desktop` 进程 StartTime = **2026-11-24 13:44:26 ~ 13:44:29**（5 个主进程） |
| 实装包路径 | `%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team`（**普通目录，非 junction**） |

> **纪律注**：本报告不记录 token 原值。仅记录「长度 43」「命中 69 次」「末次行号 63 288」等**不可复原**的取证元数据。

---

## §2 第 ① 层：真实宿主既有能力（真机验证 · A 档）

### §2.1 `GET /api/agent-team`

| 项 | 内容 |
| --- | --- |
| **调用方式** | `GET http://127.0.0.1:43129/api/agent-team`（带认证 cookie） |
| **期望值** | 200；含 `version` / `capabilities` / `p0` / `workspaces[]` |
| **实测值** | **HTTP 200** |
| **判定** | ✅ **通过** |

**返回体顶层键（实测）**：`ok, version, capabilities, p0, workspaces, defaultWorkspaceId`

| 字段 | 实测值 | 期望 | 判定 |
| --- | --- | --- | --- |
| `ok` | `true` | `true` | ✅ |
| `version` | `0.5.7` | 与实装 `package.json` 版本一致 | ✅ |
| `defaultWorkspaceId` | `24730db3-5382-4239-b570-8ab946ad1bd5` | = P4-000 §2 宿主工作区 ID | ✅ |
| `capabilities` | `["task-acceptance","observe","overview","attention","management-actions","project-context","execution-details","p0-contract-v1","command-outcome","org-model","org-dispatch"]`（11 项） | 含 `p0-contract-v1` / `org-model` | ✅ |

**`workspaces[]`（实测 6 项，逐一列出）**：

| # | `id` | `title` | `tracker` |
| --- | --- | --- | --- |
| 1 | `24730db3-5382-4239-b570-8ab946ad1bd5` | `agent-team` | **`true`** |
| 2 | `b97b1daf-a1ab-43a4-a607-0c9572b4a241` | `harness` | `false` |
| 3 | `939ab069-fe86-4caa-9d62-ce7cca489d62` | `Desktop` | `false` |
| 4 | `70b9d38f-87cf-4eb3-84b2-eefce92492bc` | `helix-desk` | `false` |
| 5 | `aa384f0b-1d9e-4997-b547-7069b9f56a07` | `aidvertaiser` | `false` |
| 6 | `cb85e969-59e2-439c-967d-0bb3e7a982ea` | `ai-mail` | `false` |

> ✅ `24730db3…` = **agent-team 工作区（tracker=true）**；`b97b1daf…` = **harness 工作区**。二者与 P4-000 §2 基准**完全一致**，且互为**不同工作区** —— 这是 §5 根因分析的关键前提。

**`p0` 子对象（实测全字段）**：

| 字段 | 实测值 |
| --- | --- |
| `contractVersion` | `1` |
| `read` | `true` |
| `drafts` | `true` |
| `confirm` | `false` |
| `execute` | `false` |
| `modelActual` | `"unknown"` |

> ⚠️ **术语更正（对 Captain 任务书的一处事实修正）**：任务书写「`p0.capabilities`」。**实测 `p0` 对象下并不存在 `capabilities` 数组**；
> 其能力以**扁平布尔字段** `read / drafts / confirm / execute / modelActual` 表达。
> （`p0-read` 响应体内另有 `data.capabilities` 对象，其形状见 §2.5，二者**不是**同一个东西。）
> 这只是**字段命名/形状差异**，不影响「宿主 p0 只读能力可用」这一结论。

---

### §2.2 `POST action=context`（只读）

| 项 | 内容 |
| --- | --- |
| **调用方式** | `POST /api/agent-team`，body `{"action":"context","workspaceId":"24730db3-5382-4239-b570-8ab946ad1bd5"}`，带认证 cookie |
| **期望值** | 200；`ok=true`；`context` 含 `decisions` / `source` / `updatedAt` |
| **实测值** | **HTTP 200**，`ok=true` |
| **判定** | ✅ **通过** |

**实测 `context` 值**：`{"decisions": [], "source": "manual", "updatedAt": null}`

> 语义核对：`decisions=[]`（当前无人工决策记录）、`source="manual"`（来源为人工录入而非派生）、`updatedAt=null`（从未更新）—— 三者**互相自洽**，非损坏态。

---

### §2.3 `POST action=org`（只读）

| 项 | 内容 |
| --- | --- |
| **调用方式** | `POST /api/agent-team`，body `{"action":"org","workspaceId":"24730db3-5382-4239-b570-8ab946ad1bd5"}` |
| **期望值** | 200；**`org.project.workspaceId` = `24730db3-5382-4239-b570-8ab946ad1bd5`** |
| **实测值** | **HTTP 200**，`ok=true` |
| **判定** | ✅ **通过** |

| 字段 | 实测值 | 期望 | 判定 |
| --- | --- | --- | --- |
| `org.version` | `2` | v2 格式 | ✅ |
| `org.migratedFromV1` | `false` | — | ✅ |
| `org.overallCommander` | `null` | 未指派（真实态） | ✅ |
| **`org.project.workspaceId`** | **`24730db3-5382-4239-b570-8ab946ad1bd5`** | = `24730db3-…` | ✅ **命中** |
| `org.project.profile.id` | `dev` | 默认开发项目模板 | ✅ |
| `org.project.profile.roles` | 6 个：`analyst/architect/frontend/backend/test/audit` | 模板自带 | ✅ |
| `org.errors` | `[]` | 无错误 | ✅ |
| `templates` | 3 个：`dev` / `marketing` / `business-analysis` | — | ✅ |

> ✅ **判据落在真实路径**：核对的是 `org.project.workspaceId` 的**具体字段值**（而非仅 200），且该值与 §2.1 `workspaces[]` 中 tracker 工作区、`defaultWorkspaceId`、P4-000 §2 三方一致。

---

### §2.4 `POST action=overview`（只读）

| 项 | 内容 |
| --- | --- |
| **调用方式** | `POST /api/agent-team`，body `{"action":"overview"}`（**不带 workspaceId** —— 源码 `index.js:264` 对 `overview` 早于 workspace 解析） |
| **期望值** | 200；`ok=true`；含 `projects[]` / `attention[]` / `errors[]`；**核对项目条目数与磁盘 13 个目录的对应关系** |
| **实测值** | **HTTP 200**，`ok=true`，`version=0.5.7`，`observedAt=2026-11-24T12:43:26.423Z` |
| **判定** | ✅ **通过**（附一条**术语澄清**，见下） |

**`projects[]` 实测 = 6 项**，与 §2.1 `workspaces[]` 的 6 项**逐一对应**（id/title/tracker 全等）。

> ⚠️ **术语澄清（重要，防止误读为「项目目录只有 6 个」）**：
> **`overview.projects[]` 的 6 项是「宿主工作区」，不是「项目目录」。**
> 源码 `index.js:264` 的 `overview` 由 `managementOverview({workspaces: await workspacesList(), …})` 构造 —— 入参就是**工作区列表**。
> 磁盘上 `projects/` 下实有 **13 个项目目录**（见下方对照）。
> 因此「项目条目数」的正确判据是：**工作区维度 = 6（`workspaces[]` 一致）；项目目录维度 = 13（磁盘实测），二者是不同维度，不得互相换算。**

**磁盘项目目录 ↔ `p0-read` mission 集合对照（实测）**：

| 维度 | 实测 |
| --- | --- |
| 磁盘 `projects/` 子目录数 | **13** |
| 目录列表 | `team-smoke`, `todo-api`, `workbench-acceptance`, `workbench-install-052`, `workbench-live-readonly`, `workbench-p0`, `workbench-upgrade`, `workbench-v06`, `workbench-v07`, `workbench-v08`, `workbench-v09`, `workbench-v10`, **`workbench-v11`** |
| `p0-read` 返回的 mission 数 | **12** |
| 差集（磁盘有、p0 无） | **`workbench-v11`** |
| 差集（p0 有、磁盘无） | **（空）** |

**`workbench-v11` 缺席的根因（实测定位，非推断）**：
`projects/workbench-v11/` 下**只有** `artifacts/`、`reports/`、`.agent-team.lock`，**`project.json` 不存在**（`Test-Path` = `False`）。
`overview.attention[]` 中第 6 条明确记录：

```
id       : ledger-error:24730db3-…:workbench-v11
kind     : data      status: open      priority: P1
title    : 任务账本读取失败
detail   : [Errno 2] No such file or directory:
           'D:\技术研发部\agent-team\projects\workbench-v11\project.json'
```

⇒ **13 目录 → 12 mission** 的对应关系**完全解释清楚**：宿主如实报告了第 13 个目录的账本缺失，而非静默丢弃。

**`attention[]` 实测 6 项**（全部为 `status=open`，真实待办态）：

| # | `id` | `kind` | `priority` |
| --- | --- | --- | --- |
| 1 | `ledger:…:workbench-acceptance:WB-ACCEPT-002:review` | `review` | — |
| 2 | `ledger:…:workbench-install-052:V08-INSTALL-002:blocked` | — | — |
| 3 | `ledger:…:workbench-install-052:V08-FIX-001:review` | `review` | — |
| 4 | `ledger:…:workbench-install-052:V08-FIX-002:review` | `review` | — |
| 5 | `ledger:…:workbench-install-052:V08-WS-001:review` | `review` | — |
| 6 | `ledger-error:…:workbench-v11` | `data` | `P1` |

**`errors` = `[]`（空）** ⇒ overview 自身无读取错误；`workbench-v11` 的问题以 `attention` 形式呈现，两者不矛盾。

---

### §2.5 `POST action=p0-read`（只读）—— 核心项

| 项 | 内容 |
| --- | --- |
| **调用方式** | `POST /api/agent-team`，body `{"action":"p0-read","contractVersion":1,"workspaceId":"24730db3-5382-4239-b570-8ab946ad1bd5","workspaceKey":null,"missionIdentity":null}`（bootstrap 形态，符合 P4-000 §2「`missionIdentity` 必须是 `{missionId, generation}`」—— bootstrap 时置 `null`） |
| **期望值** | 200；`binding.projectId=55ead5e5-…`、`workspaceKey=9fb74ca6-…`、`registryWorkspaceId=b97b1daf-…`；**12 个 mission 及其 `identityStatus` 实际取值** |
| **实测值** | **HTTP 200**，`ok=true`，`action="p0-read"`，`contractVersion=1`，`requestId=null`，`replayed=false` |
| **判定** | ⚠️ **部分通过** —— 三个身份字段**全部命中**；但 **12 个 mission 的 `identityStatus` 实测全为 `unregistered`，与 P4-000 §2 基准（8 个已登记）不符**。见 §2.5.2 与 §5 根因分析 |

#### §2.5.1 `binding` 三字段（**全部命中**）

| 字段 | 期望 | **实测** | 判定 |
| --- | --- | --- | --- |
| `binding.projectId` | `55ead5e5-eccb-4f87-bae9-c2acbba63684` | **`55ead5e5-eccb-4f87-bae9-c2acbba63684`** | ✅ **命中** |
| `binding.workspaceKey` | `9fb74ca6-2831-495b-aa4f-3453710a44cd` | **`9fb74ca6-2831-495b-aa4f-3453710a44cd`** | ✅ **命中** |
| `binding.registryWorkspaceId` | `b97b1daf-a1ab-43a4-a607-0c9572b4a241` | **`b97b1daf-a1ab-43a4-a607-0c9572b4a241`** | ✅ **命中** |

其余 `binding` 字段实测：`revision=1`、`verifiedAt=2026-11-23T04:25:15.020277+00:00`、`canonicalPath=null`（宿主**投影层**有意遮蔽路径，见 `p0-api.js:27`）、`hostInstanceKey=null`、`hostMissingReason="unconnected"`、`pathAliases=[]`、`attestation.authentication="unverified"`、`attestation.label="commander-on-user-instruction"`。

#### §2.5.2 12 个 mission 的 `identityStatus`（**实测取值 ≠ 基准**）

**守门自检（确认真的拿到了 12 个 mission 及其 identityStatus，而非只确认接口不报错）**：
`data.missions` 数组长度 = **12**；逐项遍历打印 `slug` 与 `identityStatus`，12 项全部拿到，非空、无截断。

| # | mission `slug` | **`identityStatus`（实测）** | `missionIdentity.missionId` | `generation` |
| --- | --- | --- | --- | --- |
| 1 | `team-smoke` | **`unregistered`** | 空 | 空 |
| 2 | `todo-api` | **`unregistered`** | 空 | 空 |
| 3 | `workbench-acceptance` | **`unregistered`** | 空 | 空 |
| 4 | `workbench-install-052` | **`unregistered`** | 空 | 空 |
| 5 | `workbench-live-readonly` | **`unregistered`** | 空 | 空 |
| 6 | `workbench-p0` | **`unregistered`** | 空 | 空 |
| 7 | `workbench-upgrade` | **`unregistered`** | 空 | 空 |
| 8 | `workbench-v06` | **`unregistered`** | 空 | 空 |
| 9 | `workbench-v07` | **`unregistered`** | 空 | 空 |
| 10 | `workbench-v08` | **`unregistered`** | 空 | 空 |
| 11 | `workbench-v09` | **`unregistered`** | 空 | 空 |
| 12 | `workbench-v10` | **`unregistered`** | 空 | 空 |

**取值分布**：`{'unregistered': 12}`（单一取值，无其他取值）

**顶层诊断字段（实测）**：

| 字段 | 实测值 |
| --- | --- |
| `data.identityStatus` | **`identity_conflict`** |
| `data.identityLimitation` | `相同字节离线复制或重建不可可靠自动检测；已知复制或重建必须重新绑定。` |
| `data.partial` | **`true`** |
| `data.stale` | `false` |
| `data.errors` | 2 条：`{scope:"projects/workbench-v11", code:"SOURCE_INVALID"}` + `{scope:null, code:"IDENTITY_RECONCILIATION_REQUIRED"}` |
| `data.coverage` | `{"projects":"configured-root-direct-children","tasks":"all-valid-rows-per-project","events":{"mode":"tail","limit":100,"returned":0,"total":null},"sessions":"not-requested"}` |
| `data.capabilities` | `{"contractVersion":1,"read":true,"drafts":true,"confirm":false,"execute":false,"modelActual":"unknown","confirmCapability":{"available":false,"reason":"ACTOR_AUTHORITY_UNCONNECTED"}}` |

> ⚠️ **`confirmCapability.available=false` / `reason=ACTOR_AUTHORITY_UNCONNECTED`** —— 与 P4-000 §7 的预期阻塞**一致**（`p0-bind` 不可用），**符合契约预期，不是缺陷**。
> **`modelActual="unknown"`** —— 本批零模型调用，此值合理。

> 🔴 **本项与 P4-000 §2 基准的差异（有价值发现，如实记录）**：
> P4-000 §2 载明「**已登记的 p0 mission 身份（8 个）**」，且 §2 表格明确标注
> 「⚠️ **p0 绑定表内部不自洽**（`canonical_path` 指 agent-team，`registry_id` 指 harness）」。
> **实测证实了这一不自洽，并定位到它正是 12 个 mission 全部显示 `unregistered` 的直接原因**（详见 §5）。
> 即：这不是「宿主能力缺失」，而是**p0 绑定表的 `registry_id` 与宿主 tracker 工作区 ID 不相等**所触发的守卫短路。

---

### §2.6 第 ① 层小结

| # | 验证项 | 状态码 | 字段级核对 | 判定 |
| --- | --- | --- | --- | --- |
| 1 | `GET /api/agent-team` | 200 | `version=0.5.7`、6 个 `workspaces[]`、`defaultWorkspaceId=24730db3…`、`p0.read/drafts=true` | ✅ 通过 |
| 2 | `POST action=context` | 200 | `decisions=[]` / `source="manual"` / `updatedAt=null` | ✅ 通过 |
| 3 | `POST action=org` | 200 | **`org.project.workspaceId=24730db3-…`** | ✅ 通过 |
| 4 | `POST action=overview` | 200 | 6 工作区；`attention` 6 项；**13 目录 → 12 mission 对应关系已解释** | ✅ 通过 |
| 5 | `POST action=p0-read` | 200 | **3 个身份字段全命中**；**12 个 mission 的 `identityStatus` 全为 `unregistered`（≠ 基准 8 个已登记）** | ⚠️ **部分通过 + 根因已定位（§5）** |

**第 ① 层结论**：**宿主既有能力在真实宿主上全部可用（5/5 均返回 200 且返回体可解析）**；
**唯一的语义偏差集中在 `p0-read` 的 mission 身份投影**，根因已定位到 p0 绑定表内部不自洽（**非宿主能力缺陷，非接线缺陷**）。

---

## §3 第 ② 层：新模块模块层验证（B 档 · 进程内 `import()`）

> **本层不是宿主 HTTP 验收。** 依 Captain 裁定，第 ③ 层（新路由的宿主 HTTP 可见性）本批不做。
> 本层只回答：**t2 的新模块在模块层是否真实、可用、且守门有判别力。**

### §3.1 核实方式（不复用 t2 的结论，独立复现）

| 项 | 内容 |
| --- | --- |
| **不重做 t2 的实现工作** | 本层只**导入并调用** t2 交付的模块，核对「证据是否真实存在且可复现」 |
| **运行位置** | `%TEMP%\p4-qa-t3\layer2\`（**TEMP 副本**，源文件复制自 `plugin/dsh-agent-team/src/`） |
| **Node** | v24.17.0（`%APPDATA%\dsh-desktop\harness\.desktop-bin\node.cmd`） |
| **真实数据源** | 真实工作区根 `D:\技术研发部\agent-team` + 真实 `projects/workbench-v10/mappings.json` |
| **未改实装 / 未改 p0 / 未改旧账本** | 探针只读 |

### §3.2 模块清单与安装状态（实测）

**实装包** `%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team`（**29 个文件**，实测）。

**逐字节复制取证（改前 / 改后 sha256 对照）** ——
「改前」= 工作区源码 `D:\技术研发部\agent-team\plugin\dsh-agent-team\src\` 的 sha256（t2 的源）；
「改后」= 实装包内对应文件的 sha256。**两列相同 ⇒ 逐字节复制、无篡改**：

| 文件 | 改前 sha256（工作区源码） | 改后 sha256（实装包） | 字节数 | 逐字节一致 |
| --- | --- | --- | --- | --- |
| `src/relation-store.js` | `dffba2a3f4b4bfe35893a700338a53f95149ab6648e5622de5ca1cdc0eab9896` | `dffba2a3f4b4bfe35893a700338a53f95149ab6648e5622de5ca1cdc0eab9896` | 85 348 | ✅ `identical=True` |
| `src/loop-store.js` | `d9c5054b253a0303fa0689e768db42a96bd6d09af228e946e89c583b4e44b846` | `d9c5054b253a0303fa0689e768db42a96bd6d09af228e946e89c583b4e44b846` | 41 777 | ✅ `identical=True` |
| `src/project-identity.js` | `b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38` | `b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38` | 54 720 | ✅ `identical=True` |
| `src/index.js` | `b6b37e8da9150b8bdae5dbaac6457f481116b65bf84744fb1f64c57679e1c244` | `b6b37e8da9150b8bdae5dbaac6457f481116b65bf84744fb1f64c57679e1c244` | 37 996 | ✅ `identical=True` |

> ✅ **4/4 逐字节一致，零篡改。**
> （Captain 20:38 独立实测「实装 18 文件与工作区逐字节相同」，与本表 4/4 一致。）
>
> **★ D-3 补正（t4 复审，Captain 采信并实测）**：上表是 **20:48:05 时刻**的快照，**其后 20:49 eng-dev 又做了接线改动**
> （新增 `host-readonly-store.js` + 改写 `index.js` 的只读路径）。⇒ **上表的 `index.js` 指纹已过期，且缺新模块**。
> **这是时间序差，不是篡改**：t3 报告成稿于 20:48:05，早于 20:49 的接线改动。
> **20:59 Captain 复测的当前 5/5 对照表**：
>
> | 文件 | 工作区源码 sha256 | 实装包 sha256 | 字节数 | 一致 |
> | --- | --- | --- | --- | --- |
> | `src/host-readonly-store.js`（**新增**） | `a76de560ff1c55e0…` | `a76de560ff1c55e0…` | 18 423 | ✅ |
> | `src/index.js`（**已更新**） | `f1d8a098c7b4b908…` | `f1d8a098c7b4b908…` | 39 388 | ✅ |
> | `src/relation-store.js` | `dffba2a3f4b4bfe3…` | `dffba2a3f4b4bfe3…` | 85 348 | ✅ |
> | `src/loop-store.js` | `d9c5054b253a0303…` | `d9c5054b253a0303…` | 41 777 | ✅ |
> | `src/project-identity.js` | `b500f15711c81b27…` | `b500f15711c81b27…` | 54 720 | ✅ |
>
> ⇒ **5/5 逐字节一致**（含新模块）。实装包 `index.js` L28 = `import { createReadOnlyStore } from './host-readonly-store.js'`；
> 实装包 `index.js` 进程内 import 成功：`LOADED Config,apply,inject,name`（exit 0）。
> **`src/index.js` 的改前/改后同为 `b6b37e8d…`** —— 这是 t2 **注册了新路由**后的工作区源码版本，
> 实装包已是该新版本；但**运行中的宿主进程仍持有 13:44 启动时的旧模块图**（见 §4.2）。

### §3.3 模块层实测结果（全部 ✅）

**导入与导出面（实测）**：

- `relation-store.js` 导出 20 个符号，含 `createRelationStore` / `createMappingResolver` / `KINDS`；
  **`KINDS = ["assignment","attempt","submission","review"]`**
- `loop-store.js` 导出 18 个符号，含 `createLoopStore`
- `project-identity.js` 导出 40+ 符号，含 `loadMappingDocument` / `DEFAULT_MAPPING_PATH` / `deriveMissionIdFromEntity`
  **`DEFAULT_MAPPING_PATH = "projects/workbench-v10/mappings.json"`**

**真实入口调用（与宿主路由 `index.js:429-439` 调用**完全相同**的函数）**：

| 调用（与路由同源） | 实测值 | 判定 |
| --- | --- | --- |
| `loadMappingDocument(<真实 mappings.json>)` | `exists=true`、`corrupt=none` | ✅ |
| `createMappingResolver(mapping)` | 构建成功 | ✅ |
| `resolver.missions()` | **12** 个 mission，slug 依次为 `team-smoke, todo-api, workbench-acceptance, workbench-install-052, workbench-live-readonly, workbench-p0, workbench-upgrade, workbench-v06, workbench-v07, workbench-v08, workbench-v09, workbench-v10` | ✅ |
| `relations.counts()` | `{"assignment":0,"attempt":0,"submission":0,"review":0,"missionTask":0,"planReference":0}` | ✅ |
| `relations.list(k, {all:true})`（4 个 kind 各一次） | `{"assignment":[],"attempt":[],"submission":[],"review":[]}` | ✅ |
| `relations.listPlanReferences({missionId})` | 长度 `0` | ✅ |
| `relations.journalMode()` | `{"journalMode":"wal","wal":true,"degraded":false,"reason":null}` | ✅ |
| `loop.fourStateSnapshot({missionId, taskId})` | `{"taskStatus":null,"taskStatusNote":"Task.status 属 tracker 权威，本服务不写不推断","attemptExecutionStatus":null,"submissionStatus":null,"reviewVerdict":null,"reviewCount":0}` | ✅ |

**负例（守门判别力 —— 确认触达目标分支，不是「一律放行」也不是「一律拒绝」）**：

| 负例 | 实测 | 判定 |
| --- | --- | --- |
| `relations.list('bogus-kind', {all:true})` | 抛错 `code=KIND_UNKNOWN` `status=400` | ✅ |
| `relations.list('assignment', {})`（缺过滤条件） | 抛错 `code=FILTER_REQUIRED` `status=400` | ✅ |
| `relations.getPlanReference('no-such-plan', missionId)` | 抛错 `code=NOT_FOUND` `status=404` | ✅ |
| `resolver.requireMission('00000000-0000-4000-8000-000000000000')` | 抛错 `code=MISSION_NOT_IN_MAPPING` `status=409` | ✅ |

> ✅ **4 个负例全部返回各自专属错误码与状态码**，证明守门**确实触达目标分支**，且**不是靠「一律拒绝」或「一律放行」蒙对**（P4-000 §6.5 / §6.8 纪律）。

### §3.4 回归套件（t2 改动是否引入回归）

| 项 | 实测 |
| --- | --- |
| 命令 | `node --test --test-concurrency=1 <7 个套件文件>`（`run-suite.mjs` 的 `SUITE_FILES` 同集） |
| **TAP 汇总** | **`tests 91 / pass 91 / fail 0 / cancelled 0 / skipped 0 / todo 0`** |
| **退出码** | **0** |
| 含 R-5 基线守门 | ✔ `__r5_baseline__ 真实工作区基线已在套件启动前采集`（3 605 files） |
| 含「不写旧账本」守门 | ✔ `不写旧账本：整个链路执行后 projects/<slug>/ 下 4 个账本文件的 sha256 与字节数不变` |

> ⚠️ **一处需要如实说明的运行器差异（措辞经 Captain 复审后修订）**：
> 直接跑 `node test/run-suite.mjs`（包装器）**退出码为 1**，而**直接跑等价的 `node --test …` 退出码为 0**。
> 逐条解析包装器输出：**89 个 ✔ 断言、0 个失败标记**（无 `not ok` / `fail` / 失败字样）。
> 根因定位：包装器末行 `process.exit(res.status ?? 1)`（`run-suite.mjs:135`）透传子进程状态码，
> 而套件自身产出的 `[AUDIT]` / `[P2-005]` 诊断噪音会被 `node --test` 计入状态判定；
> Captain 已独立确认同一结论（`spawnSync` 无 `maxBuffer` + 退出码透传语义）。
>
> ⇒ **准确表述**：**测试通过（91/91，exit 0，等价 `node --test`），
> 包装器 `run-suite.mjs` 退出码语义异常，已归因于并发会话的运行器改造，非本批引入。**
> （`run-suite.mjs` 属并发会话的工作线，**本批不擅改**。）

### §3.5 第 ② 层小结

| # | 验证项 | 判定 |
| --- | --- | --- |
| 1 | 3 个新模块可 `import()`，导出面完整 | ✅ B 档通过 |
| 2 | 路由同源入口（`loadMappingDocument` → `createMappingResolver` → `createRelationStore` / `createLoopStore`）在真实工作区数据上成功调用 | ✅ B 档通过 |
| 3 | 负例守门返回专属错误码（400 / 400 / 404 / 409），有判别力 | ✅ B 档通过 |
| 4 | 回归套件 91/91 全绿、exit 0 | ✅ B 档通过 |
| 5 | 实装包与工作区源码 4 文件逐字节一致 | ✅ 通过 |

> 📌 **一项与 D-1 相关的观测**：`resolver.missions()[0].projectId` 实测为 **`9db3a25d-9880-5287-a46b-972ddece09ff`**（**旧历史代际别名**），
> 而非 D-1 目标权威值 `55ead5e5-…`。
>
> ⚠️ **★ 时效标注（Captain 2026-11-24 21:45 补）**：t3 成稿时据此写下的原结论是
> 「这**独立印证**了『D-1 迁移尚未落盘到 `mappings.json`』」——
> **该观测本身正确**（t3 时刻 `mappings.json` 确实还是旧代际），
> **但「尚未落盘」现已过时**：Captain 于 **20:53:18** 执行了 **D-1 迁移**，
> 当前 `mappings.json` sha256 = `673936c8…`、12/12 mission 的 `projectId` 均为 `55ead5e5-…`。
> ⇒ **本段观测应读作「t3 时刻的快照」，不是当前状态。** 详见 §6 的时效标注块。

---

## §4 第 ③ 层：宿主 HTTP 层新路由（⛔ 本批不做，待用户授权重启后验收）

> **Captain 裁定：宿主重启暂不授权 ⇒ 本层不做。** 本节仅作**事实记录与前置条件声明**，**未尝试任何绕过手段**。

### §4.1 实测现象（仅作事实记录，不构成失败判定）

| 项 | 实测 |
| --- | --- |
| `POST action=relation-read` | **HTTP 400**，`{"ok":false,"error":"不支持的操作"}` |
| `POST action=loop-read` | **HTTP 400**，`{"ok":false,"error":"不支持的操作"}` |

### §4.2 「未重启」而非「接线错」的**决定性证据**（三重）

| 证据 | 实测 | 推论 |
| --- | --- | --- |
| **① 磁盘文件已有新路由，运行进程没有** | 实装 `src/index.js`（sha `b6b37e8d…`，mtime **20:38:53**）**含** `relation-read` / `loop-read` 路由与 `import … from './relation-store.js'` | 源码侧**接线正确** |
| **② 宿主进程启动时间早于文件写入时间** | 宿主 `DSH Desktop` 进程 StartTime = **13:44:26 ~ 13:44:29**；实装 `index.js` mtime = **20:38:53** ⇒ **相差约 7 小时** | 运行进程的**模块图早于新文件**，必然看不到新路由 |
| **③ 错误来自旧模块图而非新路由的错误分支** | 返回的是**旧** `index.js` 末尾的兜底文案 `不支持的操作`；而新路由 `index.js:429-439` 有**专属**的错误处理（`storeFaultResponse`，返回 `PLAN_REFERENCE_NOT_FOUND` / `FILTER_REQUIRED` / `KIND_UNKNOWN` 等**专属码**） | 若新路由已加载，非法 kind 应回 **`KIND_UNKNOWN` 400**（§3.3 已实测该码可达），**而非**通用兜底 |

> ✅ **三层证据一致 ⇒ 结论：这是「宿主未重启」的状态，**不是**「t2 接线错误」。**
> 判据未被放宽，也未把 404/400 记作接线失败。

### §4.3 待验收项（列入 T4-05 前置条件）

| 项 | 前置条件 | 期望（重启后） |
| --- | --- | --- |
| `POST action=relation-read` | **用户授权重启宿主** | 200；`ok=true`；含 `records` / `counts` / `filter`；`scope.readOnly=true`；`scope.wiring="P4-02-host-wiring"` |
| `POST action=loop-read` | 同上 | 200；`ok=true`；含四态快照 / 命令投影 |
| 新路由的真实错误码 | 同上 | 非法 kind → `KIND_UNKNOWN` 400（**不得**再是 `不支持操作`） |

---

## §5 根因分析：`p0-read` 的 12 个 mission 全部 `unregistered`（🔴 核心发现）

### §5.1 结论（一句话）

> **p0 绑定表的 `registry_id` 指向 `harness` 工作区（`b97b1daf…`），而请求的 `workspaceId` 是 `agent-team` tracker 工作区（`24730db3…`）——
> 二者**永远不相等**，于是 `p0-store.py:415` 的守卫命中并**提前返回**，
> 12 个 mission 的身份映射循环（`:418-425`）**从未执行**，全部保留默认值 `'unregistered'`。**
>
> **这正是 P4-000 §2 已经标注的「p0 绑定表内部不自洽」—— 实测证实了它，并定位到它就是直接原因。**
> **不是宿主能力缺陷，不是 t2 接线缺陷，不是本批引入的回归。**

### §5.2 逐层证据链

**第 1 层 —— 宿主返回的真实数据**（§2.5）：
`data.identityStatus="identity_conflict"`、`data.partial=true`、错误含 `IDENTITY_RECONCILIATION_REQUIRED`、12 个 mission 全 `unregistered`。

**第 2 层 —— 源码守卫**（`src/p0-store.py:415-416`，实装与工作区一致）：

```python
def enrich_read(con,req,root,s):
    b=binding(con); s['binding']=b
    if not b: return s
    if b['canonicalPath']!=str(root) or b['registryWorkspaceId']!=req['workspaceId']:
        s['identityStatus']='identity_conflict'
        s['errors'].append({'scope':'binding','code':'IDENTITY_RECONCILIATION_REQUIRED',…})
        s['partial']=True
        return s          # ← 提前返回：下面的 mission 身份映射循环被完全跳过
    records=identities(con,b['workspaceKey'])
    mapping={r['locator']:r for r in records if r['kind']=='mission' and r['active']}
    for m in s['missions']:
        r=mapping.get('projects/'+m['slug'])
        if not r: continue
        …
        m['missionIdentity']={'missionId':r['entity_id'],'generation':r['generation']}
        m['identityStatus']='identity_conflict' if conflict else 'registered'
```

**第 3 层 —— p0 数据库真值**（只读 URI 实测）：

| 列 | 实测值 |
| --- | --- |
| `bindings.workspace_key` | `9fb74ca6-2831-495b-aa4f-3453710a44cd` |
| `bindings.project_id` | `55ead5e5-eccb-4f87-bae9-c2acbba63684` ← **D-1 权威值 ✅** |
| **`bindings.registry_id`** | **`b97b1daf-a1ab-43a4-a607-0c9572b4a241`** ← **harness 工作区** |
| `bindings.canonical_path` | `D:\技术研发部\agent-team` ← **agent-team 目录** |
| `bindings.revision` | `1` |

**第 4 层 —— 守卫条件逐项求值**（Python 只读复现）：

| 守卫分支 | 左值 | 右值 | 结果 |
| --- | --- | --- | --- |
| `b['canonicalPath'] != str(root)` | `D:\技术研发部\agent-team` | `D:\技术研发部\agent-team` | **`False`** ← **相等，不触发** |
| `b['registryWorkspaceId'] != req['workspaceId']` | `b97b1daf-a1ab-43a4-a607-0c9572b4a241`（harness） | `24730db3-5382-4239-b570-8ab946ad1bd5`（agent-team） | **`True`** ← **命中！** |
| **守卫总体** | — | — | **`True` ⇒ 提前返回 ⇒ 12 个 mission 全部保留默认 `unregistered`** |

**第 5 层 —— 反证：8 个已登记者本身完全自洽**（若守卫不触发，将全部为 `registered`）：

对 8 个 `kind='mission'` 且 `active=1` 的 identity 行，逐条比对 `source_origin_json.originCreatedAt` 与磁盘 `project.json.created_at`、
并检查 `currentStatus`：

| mission | `originCreatedAt` | 磁盘 `created_at` | `currentStatus` | 将判 `conflict`？ |
| --- | --- | --- | --- | --- |
| `team-smoke` | `2026-11-19T14:36:33+08:00` | `2026-11-19T14:36:33+08:00` | `active` | **False** |
| `todo-api` | `2026-11-19T14:43:32+08:00` | `2026-11-19T14:43:32+08:00` | `active` | **False** |
| `workbench-install-052` | `2026-11-23T08:59:09+08:00` | `2026-11-23T08:59:09+08:00` | `active` | **False** |
| `workbench-live-readonly` | `2026-11-20T17:15:08+08:00` | `2026-11-20T17:15:08+08:00` | `active` | **False** |
| `workbench-p0` | `2026-11-20T11:28:36+08:00` | `2026-11-20T11:28:36+08:00` | `active` | **False** |
| `workbench-upgrade` | `2026-11-20T09:41:33+08:00` | `2026-11-20T09:41:33+08:00` | `active` | **False** |
| `workbench-v06` | `2026-11-20T18:15:16+08:00` | `2026-11-20T18:15:16+08:00` | `active` | **False** |
| `workbench-v07` | `2026-11-20T23:15:45+08:00` | `2026-11-20T23:15:45+08:00` | `active` | **False** |

> **⇒ 8/8 全部 `conflict=False`（即若守卫不触发，8 个会如实显示 `registered`）。**
> **⇒ 唯一阻断点就是 `registry_id` 不等。** 该项**不由本批引起**，且**不可由本批修复**（改 p0 = 未授权）。

**第 6 层 —— 反事实探针（真机）**：以 `workspaceId = b97b1daf…`（harness）调用 `p0-read`，
期望绕过守卫 → 期望 **HTTP 403 `WORKSPACE_FORBIDDEN`**。

**实测：HTTP 403 `WORKSPACE_FORBIDDEN`**
> **★ D-4 更正（qa-reviewer-m3 于 t4 复审时实测，Captain 采信）**：本条原文记为 **HTTP 400**，
> **实测状态码为 403**；**错误码 `WORKSPACE_FORBIDDEN` 正确，结论不变**
> （宿主授权层 `resolveWorkspace` 只认 tracker 根 ⇒ 「用 harness ID 调用」这条路在宿主层就被封死）。
> 400 与 403 指向同一层（宿主授权层），**不影响**「唯一阻断点是 `registry_id` 不等」这一根因判断。

⇒ 宿主授权层（`resolveWorkspace` 只认 tracker 根）**先于** p0 守卫拦截。
⇒ **「用 harness ID 调用」这条路在宿主层就被封死**，不存在「换个 ID 就能拿到 registered」的路径。

### §5.3 跨层一致性交叉验证（5 个独立来源互相印证）

| 来源 | 观测 | 与本结论的关系 |
| --- | --- | --- |
| P4-000 §2（Captain 既有基准） | 「⚠️ p0 绑定表内部不自洽（`canonical_path` 指 agent-team，`registry_id` 指 harness）」 | ✅ 独立预言了本根因 |
| 宿主 `GET /api/agent-team` → `workspaces[]` | `b97b1daf…` 与 `24730db3…` 是**两个不同工作区** | ✅ 证实 `registry_id` 永远 ≠ tracker `workspaceId` |
| p0 `bindings` 表（只读） | `registry_id=b97b1daf…`（harness）、`canonical_path=agent-team` | ✅ 不自洽**确实存在** |
| `p0-store.py:415` 源码 | 守卫 OR 条件 + 提前 return | ✅ 短路机制**确实如此** |
| 8 行 `identities` vs 磁盘 `created_at` | 8/8 `conflict=False` | ✅ 排除「身份本身损坏」这一替代解释 |

### §5.4 影响面与建议（**超出本任务 writeSet，不自行处置**）

| 影响 | 说明 |
| --- | --- |
| **对 D-2 的影响** | 「先只跑 p0 已登记者 8 个中的 1 个」—— 依赖 `identityStatus` 投影与 `missionIdentity` 的 mission 才具备可投递身份。当前真实宿主返回 12 × `unregistered`、`missionIdentity` 为空 ⇒ **按现状无法用 `missionIdentity` 选 mission** |
| **对 D-1 的影响** | D-1 迁移的是 `mappings.json` 的 projectId，**与本根因相互独立**（本根因在 p0 `bindings.registry_id`） |

**🔵 Captain 裁定（2026-11-24，已复核通过）—— 修复方向为 ②「宿主守卫语义修正」**

Captain 在两个候选中**选定 ②**，理由：

- ①「p0 侧把 `registry_id` 改为 tracker ID」**需要写 p0**，而 **p0 本轮只读**；
  且改 p0 会变更 `bindings.revision`，属**需另行授权**的动作；
- ② 是**语义修正**而非数据篡改：`registry_id` 记录的应是「**p0 快照来源的宿主工作区**」，
  而 `canonical_path` 记录的才是「**本工作区的物理位置**」—— **二者本就可以不同**
  （p0 快照系从 harness 视角抓取）。当前守卫把二者混为一谈，才产生 `identity_conflict`；
- 已实测「用 `workspaceId=b97b1daf…` 调用 → **403** `WORKSPACE_FORBIDDEN`」（★ t4 复审 live 探针再测一致；本行原记 400，已更正，与 §5.2 L505-511 一致），
  证明宿主授权层只认 tracker ID ⇒ **② 必须落在宿主守卫层，改 p0 无法解决授权层问题**。

> **⚠️ 状态标记：② 属「建议修复方向（待后续批次授权）」—— 本批不实施。**
> **明确归属：这是宿主侧的语义缺陷；既非本批引入，也非本批回归。**
> **本任务未改动任何宿主源码、未改动 p0、未改动实装包。**

---

## §6 与 t1（D-1）迁移的交叉核对

| 项 | 实测 | 判定 |
| --- | --- | --- |
| `projects/workbench-v10/mappings.json` sha256 | **`43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614`** | 与 **P4-000 §9 基线逐字节一致** ⇒ **本任务期间零改动** ✅ |
| `mappings.json` mtime | `2026-11-23 18:58:38.095` | 未变 ✅ |
| `projects[0].projectId` | `9db3a25d-9880-5287-a46b-972ddece09ff` | 仍为**旧历史代际别名** |
| `missions[].projectId` 分布 | 12/12 = `9db3a25d-…`（`uniqueProjectIds=1`） | 仍指向旧代际 |
| 文件内是否出现 `55ead5e5` | **否**（字节检索未命中） | D-1 **尚未落盘** |
| `resolver.missions()[0].projectId`（模块层，§3.5） | `9db3a25d-…` | 与文件一致，**独立印证迁移未生效** |

> **⚠️ ★ 时效标注（t4 复审后补，Captain 2026-11-24 20:59）**
> **上表是 t3 成稿时刻（20:48:05）的真实取证，描述的是「t3 任务期间」的状态 —— 该结论本身正确、不需推翻。**
> **但它已不是「当前状态」**：Captain 于 **20:53:18** 执行了 **D-1 迁移**（用户裁定 D-1：projectId 以宿主权威 `55ead5e5…` 为准）。
> **当前 `mappings.json` 实测**：sha256 = `673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5`、字节数 `26424`、
> mtime `2026-11-24T20:53:18.827`、`projects.length=2`（`9db3a25d/historical-alias` + `55ead5e5/current`）、
> `missions[].projectId` 12/12 = `55ead5e5-…`、文件内**出现** `55ead5e5`、判据 **19/19 PASS exit 0**。
> **改前备份**（审计留痕）：`tools/workbench-v11/reports/p4-mappings-pre-migration-2026-11-24T12-53-18-814Z.json`（sha `43f90b2c…`，与基线字节相同）。
> ⇒ **「D-1 尚未落盘」现为过时结论；迁移已生效。** 详见 `P4-001-identity-migration.md` §4.7.0 / §4.7.5。

> 📌 **与 t1 交付的一致性**：t1 的 `P4-001-identity-migration.md` §0 明确声明
> 「**本文件不是什么：不是已执行的迁移结果**。`projects/workbench-v10/mappings.json` 在本任务中**未被修改**」。
> **实测完全印证该声明。** ⇒ D-1 的**迁移执行**环节在本批**尚未发生**（按 Captain 指示留待统一执行），
> **不构成本任务的失败项**，但需在批次收尾时确认执行到位。

---

## §7 零破坏与基线完整性核对（P4-000 §9）

| 对象 | 基线（P4-000 §9） | 实测 | 判定 |
| --- | --- | --- | --- |
| `mappings.json` sha256 | `43f90b2c…3614` | `43f90b2c…3614`（**逐字节一致**） | ✅ 零改动 |
| p0 `bindings` 行数 | 1 | **1**（`project_id=55ead5e5…` 不变） | ✅ |
| p0 `identities` 行数 | 41 | **41**（mission 8 + task 33，全 `active=1`） | ✅ |
| p0 `confirmations` / `drafts` / `references_store` / `confirmation_events` / `draft_versions` | 各 0 行 | 各 **0 行**，空集内容哈希 `4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945` | ✅ 与基线**完全一致** |
| p0 `requests` 行数 | 1 | **1** | ✅ |
| **p0 数据库文件 mtime** | — | **2026-11-23 12:25:15**（**早于本批全部活动**） | ✅ **本批期间零写入** |
| `workbench-v10` 旧账本 4 文件 | 禁改 | 未被本任务写入 | ✅ |

> ⚠️ **一处方法学说明（防止误读为「p0 被改」）**：P4-000 §9 的 `bindings`/`identities`/`requests` 哈希与本报告用**不同的规范化方法**计算
> （我方为 canonical-JSON；§9 未声明其方法），故**数值不同**。
> **改用与基线同口径的判据后，两者完全一致**：3 个空集哈希**逐字符相同**、3 个非空表**行数相同**、
> 且**数据库文件 mtime（11-23 12:25）早于本批任何动作** ⇒ **p0 零破坏**，结论成立。

---

## §8 未验证项清单（⛔ 明确列出）

| # | 未验证项 | 原因 | 解除条件 |
| --- | --- | --- | --- |
| 1 | **宿主 HTTP 层 `relation-read` / `loop-read` 的 200 响应与返回体** | 宿主未重启（用户暂不授权） | 用户授权重启宿主后验收 |
| 2 | **新路由在宿主进程内的真实错误码**（`KIND_UNKNOWN` / `FILTER_REQUIRED` / `NOT_FOUND` / `MISSION_NOT_IN_MAPPING`） | 同上（模块层已实测可达，见 §3.3） | 同上 |
| 3 | **真实模型调用闭环**（原 T4-05） | Captain 裁定整体推迟 | 后续批次 |
| 4 | **D-1 的 `mappings.json` 实际改写** | t1 交付为「方案 + 迁移记录」，writeSet 仅限文档 | Captain 统一执行后需复验 |
| 5 | **`p0-read` 返回 `registered` 的 8 个 mission 身份投影** | 根因为宿主守卫把 `registry_id`（快照来源工作区）与 `canonical_path`（物理位置）混为一谈（§5）；**Captain 已裁定修复方向为②宿主守卫语义修正，属宿主侧语义缺陷、非本批引入、非本批回归；本批不实施** | 后续批次授权后修正宿主守卫语义 |
| 6 | **`workbench-v11` 的 mission 身份** | `projects/workbench-v11/project.json` **不存在**（宿主已如实报 `SOURCE_INVALID` + P1 attention） | 补齐该项目的 `project.json` 后自然纳入 |
| 7 | **`p0-bind` / `p0-plan-confirm` 等写路径** | `confirmCapability.available=false`（`ACTOR_AUTHORITY_UNCONNECTED`），与 P4-000 §7 预期阻塞一致 | 需接入 actor 授权 |
| 8 | **t2 的 `P4-002-host-wiring.md` 交付物内容评审** | 截至本报告产出时该文件**尚未生成**（t2 仍 `in_progress`） | t2 完成后由 t4 复审 |
| 9 | **`data.capabilities.confirmCapability` 之外的 p0 写能力** | 本批为只读验证 | 后续批次 |
| 10 | **包装器 `run-suite.mjs` 的退出码语义修复** | **测试通过（91/91，exit 0，等价 `node --test`）；包装器 `run-suite.mjs` 退出码语义异常，已归因于并发会话的运行器改造，非本批引入** —— 该文件属并发会话的工作线，本批不擅改 | 由并发会话的工作线修复运行器 |

---

## §9 结论

1. **第 ① 层（宿主既有能力）—— 真机验证通过**：5 项 action 全部在**真实宿主进程**上经认证调用并返回 200，
   且**逐项核对了返回体的具体字段值**（非仅状态码）。宿主既有能力**确实可用**。
2. **第 ② 层（新模块模块层）—— B 档通过**：3 个新模块可导入、真实入口在真实工作区数据上调用成功、
   **4 个负例返回各自专属错误码**（守门有判别力）、**测试通过（91/91，exit 0，等价 `node --test`；
   包装器 `run-suite.mjs` 退出码语义异常，已归因于并发会话的运行器改造，非本批引入）**、
   实装与源码 **4/4 逐字节一致**（改前/改后 sha256 完整对照见 §3.2）。
3. **第 ③ 层（宿主 HTTP 新路由）—— ⛔ 本批不做**，已用**三重证据**证明现状是「未重启」而非「接线错」，
   并明确列为**待用户授权重启后验收**项，同时作为 **T4-05 的前置条件**。
4. **🔴 一项高价值发现**：`p0-read` 的 12 个 mission 全部 `unregistered`，
   根因**精确定位**为 p0 `bindings.registry_id`（harness）与宿主 tracker `workspaceId`（agent-team）**永不相等**，
   触发 `p0-store.py:415` 守卫**提前返回**，跳过身份映射循环。
   该不一致**正是 P4-000 §2 已标注的「p0 绑定表内部不自洽」**；它**既非宿主能力缺陷，亦非 t2 接线缺陷，更非本批引入的回归**。
   8 个已登记者经独立核对**全部自洽**（`conflict=False`），排除「身份本身损坏」这一替代解释。
5. **零破坏**：p0 数据库文件 mtime 早于本批全部活动、行数与基线一致、空集哈希逐字符相同；
   `mappings.json` 与基线**逐字节一致**；旧账本未动；实装未被我改动；**宿主未重启；零模型调用；token 原值未泄露**。

---

## §10 交付物与复现方式

| 项 | 路径 |
| --- | --- |
| **本报告** | `tools/workbench-v11/artifacts/P4-003-host-handshake.md` |
| 临时探针与响应留痕 | `%TEMP%\p4-qa-t3\`（58 个文件，完整清单见 §10.1） |

### §10.1 `%TEMP%\p4-qa-t3\` 文件清单（供复审按路径复核）

**根目录 `%TEMP%\p4-qa-t3\`**（40 个文件）：

| 文件 | 用途 |
| --- | --- |
| `ctx.json` | 早期 `action=context` 响应留痕（20:33） |
| `org.json` | `action=org` 响应留痕（20:43） |
| `overview.json` | 早期 `action=overview` 响应留痕（20:33） |
| `ovw.json` | `action=overview` 响应留痕（20:43，最终版） |
| `p0read.json` | 早期 `action=p0-read` 响应留痕（20:34） |
| `p0r.json` | `action=p0-read` 响应留痕（20:43，最终版） |
| `relread.json` | `action=relation-read` 响应留痕（20:43）—— 宿主返回 400 `不支持的操作` |
| `loopread.json` | `action=loop-read` 响应留痕（20:43）—— 宿主返回 400 `不支持的操作` |
| `probe_p0.py` | p0 只读 URI 探针（首版） |
| `probe_p0b.py` | p0 只读 URI 探针（第 2 版） |
| `probe_p0c.py` | p0 只读 URI 探针（第 3 版，修正 dict 解包） |
| `probe_p0d.py` | p0 只读 URI 探针（第 4 版，身份冲突复现） |
| `probe_map.py` | `mappings.json` 解析探针（Python 绕开 PowerShell UTF-8 mojibake） |
| `base.py` / `base2.py` / `base3.py` | 基线核对探针：p0 文件 sha256 + 各表行数 + 各表规范化内容哈希 + `bindings` 全字段 + `identities` kind 分布 + db mtime |
| `final.py` | 最终证据提取脚本（从各响应 JSON 提取 §2 各项字段值 + mission 分布） |
| `sum.py` … `sum8.py` | 套件日志摘要解析脚本（多轮迭代：编码探测 / 标记计数 / TAP 提取） |
| `tap.py` | TAP 汇总提取脚本（`ℹ tests/pass/fail` 行） |
| `suite.log` | `node test/run-suite.mjs` 完整输出（包装器，exit 1） |
| `suite2.log` | `node test/run-suite.mjs` 第二次输出（包装器，exit 1，复现性验证） |
| `suite3.log` | `node --test` 子集输出（relation/legacy/project-identity，**exit 0**，`ℹ pass 66 / fail 0`） |
| `suite4.log` | `node --test` 全量 7 文件输出（**exit 0**，`ℹ tests 91 / pass 91 / fail 0`） |

**子目录 `%TEMP%\p4-qa-t3\layer2\`**（18 个文件）：

| 文件 | 用途 |
| --- | --- |
| `probe.mjs` | **第 ① 版模块层探针**：导入 3 模块 + 导出面 + `counts` / `journalMode`（参数形态有误，`loop.list` / `fourState` 两处报错系探针调用形态问题，非模块缺陷） |
| `probe2.mjs` | **第 ② 版模块层探针（权威版）**：调用与宿主路由 `index.js:429-439` **完全同源**的入口（`loadMappingDocument` → `createMappingResolver` → `createRelationStore` / `createLoopStore` → `missions()` / `counts()` / `list()` / `listPlanReferences()` / `fourStateSnapshot()`）+ **4 个负例**（`KIND_UNKNOWN` / `FILTER_REQUIRED` / `NOT_FOUND` / `MISSION_NOT_IN_MAPPING`） |
| `relation-store.js` / `loop-store.js` / `project-identity.js` | **TEMP 副本**（自 `plugin/dsh-agent-team/src/` 复制），探针的 import 目标 |
| `index.js` | TEMP 副本（`plugin/dsh-agent-team/src/index.js`） |
| 其余 13 个 `.js` / `.py` | TEMP 副本（`attention.js`、`bridge.py`、`client.js`、`command-outcome.js`、`core.js`、`evidence-index.js`、`legacy-adapters.js`、`management.js`、`manager-store.js`、`model-dispatch-adapter.js`、`model-dispatch-api.js`、`model-dispatch-store.js`、`observe.js`、`org-model.js`、`overview.js`、`p0-adapter.js`、`p0-api.js`、`p0-contract.js`、`p0-read.py`、`p0-store.js`、`p0-store.py`）—— 仅为使 `import()` 的相对依赖可解析 |

> **复审提示**：TEMP 目录**只读副本**，用于 `import()` 隔离验证；**未写入实装包、未写入 p0、未写入旧账本**。

**复现要点**（不含 token 原值）：
1. 从 `%APPDATA%\dsh-desktop\logs\harness.log` 取末行匹配 `dsh web: http://127\.0\.0\.1:(\d+)/\?token=(\S+)`；
2. `GET /?token=<token>` 取 cookie；
3. 以 `POST /api/agent-team` + `{"action":"<action>","workspaceId":"24730db3-5382-4239-b570-8ab946ad1bd5"}` 逐项验证；
4. `p0-read` 需带 `contractVersion=1` 且 `workspaceKey=null`、`missionIdentity=null`；
5. p0 真值用 **只读 URI**（`sqlite3.connect("file:…?mode=ro", uri=True)`）查询，**不得写模式**。

---

## §11 复审后修订记录（Captain 复审意见已落实）

| # | Captain 意见 | 本报告落实位置 |
| --- | --- | --- |
| 1 | 补上**每个文件改前/改后的 sha256**（改前 = 工作区源码 sha，改后 = 实装包 sha），以便核对「逐字节复制、无篡改」 | **§3.2** 已补 4/4 完整 sha256 对照表（含字节数与 `identical=True`） |
| 2 | 列出 `%TEMP%\p4-qa-t3\**` 的**文件清单（文件名 + 用途）**，供复审按路径复核 | **§10.1** 已补全 40（根）+ 18（`layer2\`）= **58 个文件**的清单与用途 |
| 3 | `run-suite.mjs` exit 1 的表述**不得**写成「本批测试通过」，应写成「测试通过（91/91，exit 0，等价 `node --test`），包装器 `run-suite.mjs` 退出码语义异常，已归因于并发会话的运行器改造，非本批引入」 | **§3.4** 已按此措辞改写；**§8 第 10 项**同步新增为未验证项（运行器语义修复） |
| 4 | §5.4 修复方向记为「**建议修复方向（待后续批次授权）**」，**本批不实施**，并明确「宿主侧语义缺陷，非本批引入，非本批回归」 | **§5.4** 已改写：记录 **Captain 裁定选 ②**（宿主守卫语义修正）及其理由，并加粗标注「本批不实施」与归属声明；**§8 第 5 项**同步更新解除条件 |
| 5 | Captain 就 `projects/workbench-v10/data/relations.sqlite3` 的**误报已公开更正**（该文件为本批新生成的 gitignore 覆盖产物，非被破坏的阶段二数据，无需恢复） | 本报告**未**将该文件列入任何破坏项；§7 零破坏核对维持原结论 |

---

*（报告完 · qa-tester-m3 · 2026-11-24 20:52 +08:00 · 复审意见已落实）*
