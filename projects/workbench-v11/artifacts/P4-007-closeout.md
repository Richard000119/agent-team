# P4-007 · 阶段四接线批次（P4）收口定案

> **批次**：阶段四接线批次（P4）—— 把阶段三的「源码与接口替身级」升级为「真实宿主级」
> **收口时间**：2026-11-24 21:50 +08:00
> **收口依据**：独立复审报告 `projects/workbench-v11/reports/P4-006-review.md`
> （复审人 qa-reviewer-m3，attempt `aa05c3c6-0c6a-4eeb-9987-ac9a2f7fef02`，**verdict = pass**）
> **上位契约**：`projects/workbench-v11/artifacts/P4-000-wiring-contract.md`（含 §P4-000a 范围更正 / §P4-000b 实况 / §11 收尾核验）

---

## §0 收口定案（一句话）

> **P4 批次收口。** 本批达成的是**接线正确性**与**判据可信度**的验证 ——
> 宿主既有能力经认证真机验证、新模块在模块层与真实注册的 fetch handler 上验证、D-1 身份迁移已落盘生效、
> 本批引入的读路径写入缺陷与两处测试可信度缺陷（B-6 / T2-06）均已修复并经变异体验证具备判别力。
> **本批未达成「真实宿主级闭环」**：宿主 HTTP 层新路由与真实模型调用闭环两层 ⛔ 未验证。
> **本批零模型调用、宿主未重启、真实仓库零写入。**

### §0.1 ★ 措辞红线（收口后一律不得越界）

| # | 不得表述为 | 正确表述 |
| --- | --- | --- |
| 1 | 「宿主已接线完成」 | 「模块层 / 路由层已验证；宿主 HTTP 层新路由 ⛔ 待授权重启后验收」 |
| 2 | 「新模块已在宿主中生效」 | 「宿主**既有**能力已真机验证；新模块的**宿主端生效**待重启后验收」 |
| 3 | 「真实宿主级闭环已走通」 | 「真实闭环 ⛔ **本批未执行**，三条阻断各自独立成立」 |
| 4 | 「D-1 已落盘」⇒「p0 身份冲突已修复」 | 「D-1 已落盘生效；**p0 身份冲突未修复**（宿主侧 `registry_id` 语义，待授权）」 |
| 5 | 「T2-07 / T2-12 已验收」 | 「T2-07 / T2-12 **仍未在真实宿主验收**」 |
| 6 | 「D-3 额度已使用」 | 「D-3 的 1 次额度**完整未动用（0 次）**」 |

> 以上六条与 `P4-000` §11.3 的红线一致，收口文档与对外汇报**均须**照此口径。

---

## §1 批次范围与边界（依据用户裁定）

| 项 | 裁定 / 边界 | 本批执行情况 |
| --- | --- | --- |
| **D-1** | projectId 以宿主权威 `55ead5e5-eccb-4f87-bae9-c2acbba63684` 为准 | ✅ **已执行并生效**（20:53:18） |
| **D-2** | 先只跑 p0 已登记者 8 个中的 1 个 | ⛔ **本批无法执行** —— 宿主侧 `p0-store.py` 的 `registry_id` 守卫使 12 个 mission 全 `unregistered`（**宿主侧语义缺陷，非本批引入**） |
| **D-3** | 真实模型调用上限 1 次（localhost/MiniMax-M3） | ✅ **额度完整未动用（0 次）** |
| **P4-000a** | 宿主重启**未授权**（用户 20:33 裁定）⇒ 宿主 HTTP 层新路由 ⛔ 本批不做；真实模型闭环 ⛔ 本批整体推迟 | ✅ **全程遵守** |

---

## §2 分层达成与证据等级（最终口径）

| 层 | 内容 | 等级 | 证据 |
| --- | --- | --- | --- |
| ① **宿主既有能力** | `/api/agent-team` 各 action（认证后） | ✅ **A · 真实宿主级** | 真机调用并核对**具体字段值**（非仅状态码） |
| ② **模块层 / 路由层** | 进程内 `import()` + **实装包真实注册的 fetch handler** + 4 个 harness 全 exit 0 + 变异体 6/6 被捕获 | ✅ **B · 模块层** | `p4-verify-{modules,route,readonly-nowrite}.cjs`、`p4-mutation-test.cjs` 全 exit 0 |
| ③ **D-1 身份迁移** | `mappings.json` rebind 至宿主权威 projectId | ✅ **已落盘并生效** | sha `673936c8…`；19/19 判据 PASS；真实读取器可加载、解析出 12 条新身份 mission |
| ④ **宿主 HTTP 层新路由** | `relation-read` / `loop-read` | ⛔ **未验证** | 真机 400「不支持的操作」，与**伪造 action 名逐字节相同**；宿主未重启 |
| ⑤ **真实模型调用闭环** | 指派—执行—提交—审核—验收 | ⛔ **未执行** | 零模型调用；三条阻断独立成立 |
| ⑥ **p0 身份冲突** | 12 个 mission 全 `unregistered` | ⛔ **未修复** | 宿主侧 `registry_id` 语义缺陷，修复方向 ② **待授权** |

### §2.1 本批修复的三处缺陷（均为本批发现，非遗留 bug）

| 缺陷 | 归属 | 修法 | 守门 |
| --- | --- | --- | --- |
| **读路径会写用户仓库** —— `relation-store.js` 的 `open()` 会创建库文件并执行 `SCHEMA_SQL` ⇒ 纯读即在真实仓库写出 `relations.sqlite3` + `-wal` + `-shm` | **本批引入的接线缺陷** | **B-2** 新增 `host-readonly-store.js`：只读 URI `file:<abs>?mode=ro&immutable=1` + `PRAGMA query_only=ON`；缺失时抛 `RELATION_DB_NOT_FOUND`/`LOOP_DB_NOT_FOUND`(404)，**绝不物化** | 断言打在**真实注册的 fetch handler** 上：7 个只读调用后 `data/` 始终为空；预置库**字节 sha256 读前读后不变**、无 `-wal`/`-shm`；**变异体 6/6 被捕获** |
| **B-6 输出截断** —— `run-suite.mjs` 的 `spawnSync` 未设 `maxBuffer` ⇒ 输出 **2.44 MiB**（实测）超 1 MiB 默认上限 ⇒ 末尾 TAP 摘要被切 ⇒ 计数器读 0 ⇒ **误报失败** | 本批工具缺陷 | **一行** `maxBuffer: 64 * 1024 * 1024`（**未改判据 / `SUITE_FILES` / 用例**） | 修复后 TAP 摘要出现：`tests 91 / pass 91 / fail 0`，exit 0；**实测余量 26×** |
| **T2-06 过时判据** —— 断言的是 D-1 迁移**前**的客观状态（「真实映射 0 个已知工作区」）⇒ 迁移后必然失败 | **判据过时，非实现回归** | **保留原意并加强**：原 5 条断言全部有对应，另加 8 条正向断言；**负向探针改用合成 id** `'ws-not-in-mapping'`（与宿主身份解耦） | **8/8 保护性属性保留、0 丢失**；**5 变体矩阵判别力** `unexpected=0` |

---

## §3 三条阻断与它们的解除条件

```
阻断①（静态 ESM / 无热重载 / 宿主未重启）
        └── 阻断②（用户 20:33 裁定本批不重启）⇒ 宿主 HTTP 层新路由不可达
                    └── 真实模型闭环无法在本批成立

阻断③（p0 registry_id 守卫 ⇒ 无「已登记 mission」）
        └── 即便解除①②，D-2 仍无法执行 ⇒ 真实闭环仍缺一个可指派的 mission
```

⇒ **三条阻断相互独立，任一单独存在都足以阻止本批的真实闭环。**

| 阻断 | 解除条件 | 归属 |
| --- | --- | --- |
| ① 宿主未重启 | **用户授权重启** | 本批之外 |
| ② 不重启裁定 | 同上 | 用户裁定 |
| ③ p0 `registry_id` 守卫 | 宿主侧**语义修正**（方向 ②：`registry_id` 是「快照来源工作区」，`canonical_path` 才是「物理位置」，二者本可不同） | **宿主侧**，待后续批次授权 |

---

## §4 硬边界最终核验（复审方独立复跑，2026-11-24 21:39–21:50）

### §4.1 九个核验器 / 套件 —— 全绿

```
p4-verify-modules.cjs              EXIT=0
p4-verify-route.cjs                 EXIT=0
p4-verify-readonly-nowrite.cjs      EXIT=0
p4-mutation-test.cjs                EXIT=0
p4-criteria.mjs                     EXIT=0   (19 条判据 TOTAL=19 PASS=19 FAIL=0)
p4-end-of-batch-integrity.mjs       EXIT=0   (VERDICT=ZERO_DAMAGE)
p4-consistency-sweep.mjs            EXIT=0   (checks=21 failures=0 VERDICT=CONSISTENT)
p4-t206-mutation-matrix.mjs         EXIT=0   (variants=5 unexpected=0 VERDICT=CRITERION_DISCRIMINATES)
node test/run-suite.mjs             EXIT=0   (tests 91 / pass 91 / fail 0)
```

### §4.2 硬边界

| 项 | 状态 | 复审方独立取证 |
| --- | --- | --- |
| **真实模型调用** | **0 次** | 全日志 `model-dispatch` / `MiniMax-M3` / `dispatch_model` **0 命中** |
| **宿主重启** | **否** | 端口 43129 OwningProcess **909248 @13:44:29**；uptime 计数器今日 **13:44:37 之后零归零**（全量 86 120 采样 / 52 次历史归零） |
| **真实仓库写入** | **零** | `data/relations.sqlite3` sha `b71a8926…` / mtime **20:45:05** / 118 784 B；`data/` **仅此 1 个文件**，无 `-wal`/`-shm`；**6 张表 0 数据行** |
| **p0 数据库** | **未写** | mtime 停在 `2026-11-23 12:25:15`；8 表 43 行 `diffs=0` |
| **旧账本** | **未改** | **424** 个文件 `changed=0 missing=0` |
| **`mappings.json`** | 仅按 D-1 变更 | sha `673936c8b9c59fe4…` / 26 424 B / mtime 20:53:18；`schemaVersion` **保持 1** |
| **token** | 未打印、未落盘、未提交 | 复审方自身严格遵守 |
| **实装包** | 5/5 与工作区逐字节一致 | 含新增 `host-readonly-store.js` |

### §4.3 关于 `relations.sqlite3` 的精确口径（避免被误读为「数据被改动过」）

复审方独立复核（只读，`mode=ro&immutable=1`）：

```
CreationTime   = 2026-11-24 20:37:21.346
LastWriteTime = 2026-11-24 20:45:05.239
Length        = 118784
sha256        = b71a892619a461e705e7a4759df157d45571b796f4040479135979d810e3419c
  mission_task / assignment / attempt / submission / review / plan_reference  rows=0  （共 0 数据行）
```

⇒ 口径**分作两句**：
1. **「自创建起 6 张表始终 0 行」** —— 数据层面**从未写入任何行**；
2. **「mtime 会因 schema 创建 / WAL checkpoint 活动而前移」** —— 属**文件字节层面**，且该 mtime（20:45:05）**早于 B-2 修复完成时间**，sha 与修复前**完全一致** ⇒ **B-2 修复后至今对该文件的写入为零**。

⇒ 定性不变：**本批新建的、gitignore 覆盖的、可重建的本地产物；不是阶段二数据；无「损伤」可言。**

---

## §5 批次产出物清单（含复审新增）

| 类别 | 路径 | 说明 |
| --- | --- | --- |
| 契约 | `artifacts/P4-000-wiring-contract.md` | 含 §P4-000a 范围更正 / §P4-000b 实况 / **§11 收尾核验 + 措辞红线** |
| 身份迁移 | `artifacts/P4-001-identity-migration.md`、`artifacts/P4-001a-criteria-and-rulings.md` | D-1 落地；K-3 撤回记录 |
| K-3 撤回专页 | `reports/P4-001-K3-schemaVersion-withdrawal.md` | 「读取器行为结果」优于「字面值」的判据纪律 |
| 实装接线 | `artifacts/P4-002-host-wiring.md` | 新路由注册点、只读接线 |
| 宿主握手 | `artifacts/P4-003-host-handshake.md` | 含 §3.5 时效标注（Captain 21:45 补） |
| 真实闭环分析 | `artifacts/P4-005-real-closed-loop.md` | 三条阻断 + **19 条重启后验收清单** + D-3 交接 |
| 宿主重启定案 | `artifacts/P4-008-host-restart-verdict.md` | 端口归属 / 控制 action 对照 / 磁盘码 vs 内存码 |
| B-6 / T2-06 定案 | `artifacts/P4-009-b6-and-t206-verdict.md` | 输出截断根因 + 判据过时定性 + 判据净增强 |
| 既有复审 | `reports/P4-004-review.md` | t4，verdict = **pass** |
| **本批独立复审** | **`reports/P4-006-review.md`** | t6，verdict = **pass** |
| **本收口文档** | **`artifacts/P4-007-closeout.md`**（本文件） | 收口定案 + 遗留清单 |
| 判据执行器 | `reports/p4-criteria.mjs` | 19 条（C-19 = 读者兼容性） |
| 完整性核验 | `reports/p4-end-of-batch-integrity.mjs` | 14 项 / `ZERO_DAMAGE` |
| 一致性核验 | `reports/p4-consistency-sweep.mjs` | 21 条 / `CONSISTENT` |
| 判别力核验 | `reports/p4-t206-mutation-matrix.mjs` | 5 变体 / `CRITERION_DISCRIMINATES` |
| 只读接线实现 | `plugin/dsh-agent-team/src/host-readonly-store.js` | B-2 修法（`mode=ro&immutable=1`） |
| **复审方新增证据脚本** | `reports/p4-t6-*.mjs`（10 个） | T2-06 强度 / 18→16 审计 / 搬移块差分 / 护栏来源 / 硬编码审计 / 护栏保留 / 负向探针 / 库行数 等 |

---

## §6 遗留清单（交接下一批次）

| # | 遗留项 | 归属 | 状态 | 解除条件 |
| --- | --- | --- | --- | --- |
| **L-1** | 宿主 HTTP 层新路由验收（`P4-005` §2 的 A/B/C **19 条**） | 本批之外 | 待**用户授权重启** | 逐条执行，**每条给出具体字段值断言**；**控制组必须同时 200**，否则判为传输层问题；`workspaceId` 须用 `workspaces[].id`（**不得**用标题，否则 403 未知工作区会掩盖 action 注册状态） |
| **L-2** | 宿主守卫语义修正（`p0-store.py:415` 的 `registry_id`，方向 ②） | **宿主侧**，非本批引入 | 待后续批次授权 | 修正后 12 个 mission 才有 `identityStatus='registered'`，D-2 才有可指派对象 |
| **L-3** | D-3 的 1 次真实模型调用额度 | 授权**有效** | **完整未动用（0 次）** | 依赖 **L-1 与 L-2** 皆解除；须满足 `P4-005` §3.2 的 5 条约束：唯一目标 / 只选 1 个 / 只走一遍五态 / **失败不重试** / 不得扩大语义 |
| **L-4** | `data/relations.sqlite3`（118 784 B / 0 数据行，本批**早期版本**产生） | 本地产物，gitignore 覆盖 | **不删除**（Captain 停手指令；删除与否由用户决定） | B-2 修复后宿主新路由**不会**再触碰它 |
| **L-5** | 关联库最终落位需新增宿主配置项 | 需新增宿主配置 | 未做 | `createReadOnlyStore` 的 `relationDbPath`/`loopDbPath` 已预留可注入参数，改动面小 |
| **L-6** | `P4-005` §1 阻断① 的 `git HEAD index.js sha256` 应为 `fb70ffee…`（`DF820CB0…` **不可复现**：工作区 0 命中、6 个历史 commit 0 命中） | 取证元数据 | **不阻断** | 实质结论（HEAD 确不含 `relation-read`）已独立证实；下一批次顺手订正 |
| **L-7** | `manager-store.js`（21:24:54）改动**不在** `P4-009` 声明范围内 | 并发工作线 | 本批**未纳入** | 由 Captain 判定归属，勿计入本批成果 |
| **L-8** | 「**量具坏了 ≠ 被测物坏了**」沉淀为长期纪律 | 方法论 | 建议 | 本批第 3 次印证（t4 行号漂移 / 本复审宽正则 / Captain 变异体比较逻辑）⇒ 建议写入 `protocols/agent-rules.md` 或长期记忆 |
| **L-9** | `T2-06` 中 `realQuery` 变量已无断言引用（仅 1 条 `record()` 证据行） | 代码整洁 | **非缺陷** | 建议删除或复用；**不影响判定** |
| **L-10** | `HOST_WORKSPACE_ID` / `HOST_PROJECT_ID` 补「裁定变更时须同步更新判据」的注释 | 文档 | 建议 | 现有注释已标注取值来源，**尚缺**变更指引 |
| **L-11** | 「时效标注」从块级升级为文档级（避免同文件异节漏网） | 文档 | 建议 | 本批 P4-003 §3.5 即为该类漏网的实例 |

---

## §7 下一批次的起手式（可直接执行）

1. **取得宿主重启授权**（解除 L-1）；重启后**先确认新 PID 的 StartTime 晚于实装 `index.js` 的 mtime**。
2. **执行 `P4-005` §2 的 19 条清单**；每条给出**具体字段值断言**，**控制组（`overview`）必须同时 200**。
3. **取得宿主守卫语义修正授权**（解除 L-2）⇒ 确认 12 个 mission 的 `identityStatus` 变为 `registered`。
4. **仅在 L-1 与 L-2 均解除后**，动用 D-3 的 1 次额度：选 **1 个**已登记 mission，走通**一遍**完整五态，**失败即止**。
5. 全程保持本批的硬边界纪律：**零写入、token 不落盘、每条结论标注证据等级（A / B / C）**。

---

## §8 收口声明

**P4 批次收口，verdict = pass。**

- 本批**未**达成「真实宿主级闭环」；该目标 ⛔ 移交下一批次，且**必须**在解除 L-1 与 L-2 后方可执行。
- 本批**零模型调用**（D-3 额度完整未动用）、**宿主未重启**、**真实仓库零写入**。
- 阶段三遗留的 **T2-07 / T2-12 仍标〔未在真实宿主验收〕**，本批**未**改变该状态。
- 本批所有对外表述**一律**遵守 §0.1 的六条措辞红线。

---

*收口依据：`reports/P4-006-review.md`（verdict = pass，attempt `aa05c3c6-0c6a-4eeb-9987-ac9a2f7fef02`）*
*2026-11-24 21:50 +08:00*
