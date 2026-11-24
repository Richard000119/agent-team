# P4-001a · 判据执行器（node 版）与 Captain 复审裁定落地

> **本文件是 `P4-001-identity-migration.md` 的补充卷**（t1 已 terminal，不可改其 output/output 字段）。
> 产出人 eng-architect · attempt `a226c540-77bd-4f73-a606-ccd99249e4bd`
> 触发原因：Captain 复审 t1 指出「判据全部使用 `jq`，而本机无 `jq` ⇒ 不可执行的判据等于没有判据」，
> 并给出 K-3 / K-1 / K-5 三项裁定 + §2.5 交叉说明要求。
>
> **主文档 `P4-001-identity-migration.md` 已同步修订至 r3**（新增 §4.1.1 / §4.4.1 / §5.0 / §5.0.1 / §5.0.2 / §5.0.3，
> 改写 §4.2 / §4.5 / §4.7 / §5.1 / §5.2 / §5.3 / §7.2 / §8）。本文件记录**过程与证据**，
> 供复审者对照；结论以主文档为准。
>
> ⚠ **r3 补充（2026-11-24 20:58）**：Captain 于 20:53 **撤回 K-3**（`schemaVersion` 保持 `1`），
> C-19 已由「`schemaVersion === 2` 字面值检查」改为**读者兼容性**判据，
> 迁移**已生效**。本文件 §2.1 的 C-19 行、§4.3、§4.4 的 M8、§8 的「未生效」表述**均为历史留痕**，
> 已在各处加注 ★ 标记；**当前权威状态见主文档 §4.7.0 / §5.0.3**。

---

## §1 缺陷确认：jq 确实不存在

| 取证 | 命令 | 结果 |
| --- | --- | --- |
| jq | `Get-Command jq -ErrorAction SilentlyContinue` | **未找到** ⇒ Captain 的发现成立 |
| node | `Get-Command node` / `node --version` | `C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\.desktop-bin\node.cmd`，**v24.17.0** |
| node 可用性 | `node -e "JSON.parse(...)"` | 解析 `mappings.json` 成功（`projects=1 missions=12`） |

⇒ 判据执行环境只能是 node。仓库既有 `.mjs` 探针风格（如 `reports/ledger-compare.mjs`：
`node:` 前缀 import、逐文件报告、退出码），本执行器沿用该风格。

---

## §2 判据执行器 `p4-criteria.mjs`

**路径**：`projects/workbench-v11/reports/p4-criteria.mjs`
**指纹（★ 20:58 更新，Captain 改写 C-19 为「读者兼容性」后）**：19923 B，sha256 `8d4d252ae7aade22f5f1c5d04d0a42eb1288118b4c14ab0c5915e37b44b7de85`
（~~旧指纹：16368 B，sha256 `0e69a334d170fe814c9dd1ee749a3a25e25f24f83a0fb1bcc8c3ae96adc6d999`~~ —— 属 K-3 撤回前的判据版本，**已失效**）

```bash
# 一个文件跑完 19 条，避免 19 次调用
node projects/workbench-v11/reports/p4-criteria.mjs [mappingsPath]
#   默认 = projects/workbench-v10/mappings.json
#   可传路径 ⇒ 可在 TEMP 副本上验证（判据对运行位置不敏感）
```

| 属性 | 实现 |
| --- | --- |
| 覆盖 | **C-1…C-16、C-17、C-18、C-19**（19 条，缺一即视为未覆盖） |
| 输出 | 每条 `C-N: PASS/FAIL  actual=…  expected=…`；末尾 `TOTAL/PASS/FAIL`、`FAILED_IDS`、`VERDICT` |
| 退出码 | `0` 全 PASS / `1` 有 FAIL / `2` 执行器自身出错 |
| 只读 | 不写 `mappings.json`、不写 p0、不写旧账本；p0 经 `mode=ro&immutable=1` URI 打开；临时快照用后即删（实测无残留） |
| 基线 | `reports/P4-001-evidence/p0-baseline-values.json`、`reports/P4-001-evidence/old-ledger-baseline.json` |

### §2.1 判据与实现的一一对应（Captain 复核过的逻辑 → 代码位置）

| 判据 | 判定逻辑 | 实现要点 |
| --- | --- | --- |
| C-1 | `projects.length == 2` | 数组长度 |
| C-2 | 恰 1 条 `generationRole=="current"` 且 `projectId == NEW` | 先按 role 过滤再取值 |
| C-3 | 恰 1 条 `generationRole=="historical-alias"` 且 `projectId == OLD` | 同上 |
| C-4 | `missions[].projectId != NEW` 的条数 == 0 | 逐条比对 |
| C-5 | 缺 `projectIdPrevious` 的 mission 数 == 0 | 逐条存在性 |
| **C-6** | 旧 ID 出现在**当前身份槽位**（current 记录 + 全部 mission）的次数 == 0 | 槽位集合 = `[...current.map(p=>p.projectId), ...missions.map(m=>m.projectId)]` |
| **C-7** | 旧 ID 作为**别名/留痕**的位置数 `>= 16` | 4 个结构位（别名记录本身 / `supersededBy` / `supersedes` / `migration.from`）+ 12 条 `projectIdPrevious` |
| C-8 | `migration` 五要素齐全且 `from=OLD`、`to=NEW` | 逐字段非空 + 值比对 |
| C-9 | `p0BindingConsistency.consistent === false` | 严格 `=== false` |
| C-10 | `reasonCodes` 含三个码 | 集合包含 |
| C-11 | `primaryWorkspaceId === HOST_WS` | 值比对 |
| C-12 | `primaryWorkspaceIdUnknownReason === null` | 严格 `=== null` |
| C-13 | `workspaceIds` 恰为 `[HOST_WS]`，且**不含** `b97b1daf…` | 长度 + 值 + 排除断言 |
| C-14 | 12 个 `missionId` 与改前基线**逐一相同** | 内置基线常量，排序后逐位比对 |
| C-15 | `JSON.parse` 成功 | 解析本身即判据 |
| C-16 | `stats.projects == 2` 且 `stats.uniqueProjectIds == 2` | 值比对 |
| **C-17** | **p0 8 表实际行值与改前基线逐行相同（`diffs=0`）** | 值级比对，见 §3 |
| **C-18** | **424 个旧账本文件 sha256 全部未变（`changed=0 missing=0`）** | 逐文件 sha256 |
| ~~C-19~~ ★ | ~~`schemaVersion === 2`~~ **← 已被 K-3 撤回取代** | **现行 C-19 = 读者兼容性**：`loadMappingDocument` 不报 `corrupt` **且** `validateMapping` 0 violations **且** `createMappingResolver().missions()` 返回 12 条且全部携带新 projectId（在 TEMP 副本上跑真实入口）。见 §4.5 |

---

## §3 C-17 的方法变更与理由（如实记录，与 Captain 指示有出入）

Captain 指示：「C-17（p0 零破坏）/ C-18（旧账本零破坏）用 sha256 + mtime 比对，基线在 P4-000 §9。」

- **C-18 已按指示实现**：424 个旧账本文件逐个 sha256 比对，基线含 sha256 + bytes + mtime。
- **C-17 未直接采用 §9 的每表 sha256**，理由如下（已写入主文档 §5.0）：

**P4-000 §9 的 p0 每表哈希无法复现其序列化方法。** 本任务实测了 12 种候选序列化：

| 尝试 | 结果 |
| --- | --- |
| `repr(rows)` / `json.dumps(rows)` / `json.dumps(rows, sort_keys)` / `ensure_ascii` 两态 | 不匹配 |
| `json.dumps({'columns':…,'rows':…})`（两态） | 不匹配 |
| dict 形态 `json.dumps([dict(zip(cols,r))…])`（三态） | 不匹配 |
| `json.dumps({idx: dict})` / `json.dumps({locator: dict})` | 不匹配 |
| 换行拼接的多种变体 | 不匹配 |
| 仓库自带 `p0-store.py` 的 `canonical()`（值/列表/dict/嵌套四种） | 不匹配 |

**关键反证**：空表哈希 `4f53cda18c2baa0c0354bb5f9a3ecbe5ed12ab4d8e11ba873c2f11161202b945`
（= sha256 of empty）**可精确复现**，说明方法「接近但细节不同」，
差异位于非空表的序列化细节（列名参与与否、JSON 转义、换行分隔等）。

⇒ **拿无法复现的哈希去比对是「不可证伪」的断言**：失败时无法区分
「p0 数据真的被改了」与「只是哈希方法不同」。这违背阶段三的证据纪律。

**故 C-17 改为值级逐行比对**：把 p0 8 张表的**实际行值**与改前只读捕获的值级基线**逐行**比较，
要求 `diffs == 0`。这**比哈希比对更强** —— 值相同但序列化不同者仍 PASS。
§9 的哈希**保留为参考基线**，但不作判据。

**值级基线**（改前只读捕获，p0 以 `mode=ro&immutable=1` 打开）：
`reports/P4-001-evidence/p0-baseline-values.json`
— 8 表 / 43 行 / 67028 B。

---

## §4 判别力证据（四态，同一份代码同一条命令）

### §4.1 改前态（真实文件）—— 判据**能失败**

```
sha256 : 43f90b2ce72e75113481b160931b83504301f94982cd24a0d2d78432b95d3614
C-1: FAIL  actual=projects.length=1  expected=2
C-2: FAIL  actual=currentCount=0 currentProjectId=[]  expected=currentCount=1 …
C-3: FAIL  actual=aliasCount=0 aliasProjectId=[]  expected=aliasCount=1 …
C-4: FAIL  actual=missionsWithProjectId!=NEW=12 of 12  expected=0
C-5: FAIL  actual=missionsMissingProjectIdPrevious=12 of 12  expected=0
C-6: FAIL  actual=oldIdInCurrentSlots=12 of 12  expected=0
C-7: FAIL  actual=aliasSpots=0 (structural=0/4 + missionPrevious=0/12)  expected=>=16
C-8: FAIL  actual=migration block ABSENT  expected=all of from/to/reason/migratedAt/scope present…
C-9: FAIL  actual=p0BindingConsistency ABSENT  expected=consistent=false
C-10: FAIL actual=missing=["P0_BINDING_REGISTRY_PATH_MISMATCH","P0_HOST_NOT_CONNECTED","P0_ATTESTATION_UNVERIFIED"] present=[]
C-11: FAIL actual=primaryWorkspaceId=null currentCount=0  expected=24730db3-…
C-12: FAIL actual=primaryWorkspaceIdUnknownReason=null currentCount=0  expected=null (and exactly one current record)
C-13: FAIL actual=workspaceIds=null currentCount=0  expected=["24730db3-…"]
C-14: PASS  actual=missionIds=12 setEqualToBaseline=true
C-15: PASS  actual=JSON.parse succeeded
C-16: FAIL actual=stats.projects=1 stats.uniqueProjectIds=1  expected=projects=2 uniqueProjectIds=2
C-17: PASS actual=tables=8 totalRows=43 diffs=0
C-18: PASS actual=baselineFiles=424 changed=0 missing=0
C-19: FAIL actual=schemaVersion=1  expected=2

TOTAL=19 PASS=4 FAIL=15
FAILED_IDS=["C-1","C-2","C-3","C-4","C-5","C-6","C-7","C-8","C-9","C-10","C-11","C-12","C-13","C-16","C-19"]
VERDICT=HAS_FAILURE      退出码 1
```

**解读**：15 条迁移相关判据在改前态**正确失败** ⇒ 判据在测它该测的东西。
4 条 PASS（C-14 / C-15 / C-17 / C-18）是**不变量判据** —— 它们在改前态**本就该通过**；
若它们在改前态 FAIL，恰恰说明判据写错了。

### §4.2 模拟改后态（%TEMP% 副本）—— 判据**能通过**

`TOTAL=19 PASS=19 FAIL=0`，`VERDICT=ALL_PASS`，退出码 **0**。

### §4.3 真实改写产物（Captain 20:49:27 改写，**已回滚**）—— ⚠ **当时是假绿灯**

> ⚠ **这是历史留痕，且是本批最重要的反例。**
> 该次改写拿到 **19/19 全 PASS**，**但产物对真实读取器不可读** ——
> 因为当时的 C-19 只检查 `schemaVersion === 2` 这个**字面值**，**没有触及真实读取路径**。
> Captain 随后**回滚**（回滚正确）并**改正 K-3 裁定本身**。
> ⇒ **「判据全 PASS」不等于「产物可用」**（详见主文档 §4.7.5 与
> `reports/P4-001-K3-schemaVersion-withdrawal.md`）。

```
sha256 : 6784d602485701a957379b596a6ef03651ef89543e69cb4fae0aff47d3af0a49
mtime  : 2026-11-24T12:49:27.014Z
…（C-1…C-18 全部 PASS）…
C-19: PASS  actual=schemaVersion=2  expected=2        ← ★ 旧判据（字面值检查）

TOTAL=19 PASS=19 FAIL=0
FAILED_IDS=[]
VERDICT=ALL_PASS      退出码 0        ← ⚠ 假绿灯
```

该次改写的实测结构与本设计**逐项吻合**：`schemaVersion=2`（★ 这一点后来被证明是**错的**）；
`projects.length=2`
（alias `9db3a25d…`/`supersededBy=55ead5e5…`，current `55ead5e5…`/`supersedes=9db3a25d…`）；
`missions[].projectId` 12/12 = NEW；`projectIdPrevious` 12/12 = OLD；
`missionIdDerivationInputPrevious` 12/12 存在（`containsProjectId=true` **4 条** / `false` **8 条**，与 §4.2 标注一致）；
12 个 `missionId` 未变；`migration` 五要素齐全（`migrationId=29936417-dd33-4651-8e5c-29f2fe854e9f`）；
`primaryWorkspaceId=24730db3…`；`workspaceIds=["24730db3…"]`；`workspaceEnvironment.workspaceId=24730db3…`；
`consistent=false` + 三原因码齐全；`stats.projects/uniqueProjectIds=2/2`。
且 **C-17 `diffs=0`、C-18 `changed=0`** ⇒ 该次改写**未波及 p0 与旧账本**。

### §4.5 ★ 现行 C-19（读者兼容性）—— 严格强于旧判据（20:58 补）

Captain 20:53 撤回 K-3 后，C-19 改为**在 TEMP 副本上调用真实入口**：

1. `loadMappingDocument()` **不报 `corrupt`**；
2. `validateMapping()` ⇒ `ok` 且 **0 violations**；
3. `createMappingResolver().missions()` ⇒ **12 条**且**全部**携带新 projectId。

**本任务实测复现其判别力（关键反例）**：

| 输入 | 旧 C-19（字面值） | **新 C-19（读者兼容性）** |
| --- | --- | --- |
| `schemaVersion=2` 的坏产物 | **PASS** ❌ 假绿灯 | **FAIL** ✅ `loadMappingDocument corrupt={"message":"mappings.json schemaVersion=2 不受支持"}` |
| 仿改前态（projectId 指回旧代际） | PASS ❌ | **FAIL** ✅ `corrupt={"message":"…mission 3c1ceafe-… 指向不存在的 projectId"}` |
| **真实生效态（20:53，sha `673936c8…`，`schemaVersion=1`）** | — | **PASS** ✅ `load=clean validate=ok(0 violations) resolver.missions=12 allOnNewProjectId=true` |

**生效态权威输出（19/19 PASS，退出码 0）** 完整粘贴于主文档 **§5.0.3**。

### §4.4 变异体 —— 判据能**抓住具体违规**

> 下表的 M8 行是**旧 C-19 时代**的实测结果（★ 标注）；现行 C-19 对同一变异的结论见 §4.5。

| 变异 | 期望被谁抓住 | 实测捕获 | 退出码 |
| --- | --- | --- | --- |
| M1 抹掉历史（别名记录的 projectId 改成 NEW） | C-3 / C-7 | `C-3` | 1 |
| **M1b 抹掉来源留痕**（删 `projectIdPrevious` / `supersedes` / `supersededBy` / `migration.from`） | **C-7 独立触发** | `C-5, C-7, C-8`（`aliasSpots=1`，期望 ≥16） | 1 |
| M2 残留 1 条旧 mission 引用 | C-4 / C-6 | `C-4, C-6` | 1 |
| M3 伪造一致（`consistent=true`） | C-9 | `C-9` | 1 |
| M4 删掉 2 个原因码 | C-10 | `C-10` | 1 |
| M5 删掉 `migration.migratedAt` | C-8 | `C-8` | 1 |
| M6 把 `b97b1daf…` 塞进 `workspaceIds` | C-13 | `C-13` | 1 |
| M7 改掉 1 个 missionId | C-14 | `C-14` | 1 |
| ~~M8 `schemaVersion` 未升~~ ★ | 旧 C-19 会 PASS ❌ | **新 C-19 FAIL** ✅ `corrupt={"message":"mappings.json schemaVersion=2 不受支持"}`（实测复现，见 §4.5） | 1 |

**8/8 全部被捕获。** 其中 M1b 证明 **C-7 能独立触发**（不依赖 C-3），
M2 证明 **C-6 能独立触发**（不依赖 C-4）⇒ C-6/C-7 的双向性是**实证**的，不是声明的。

### §4.5 四态汇总

| 运行对象 | 结果 | 退出码 | 证明什么 |
| --- | --- | --- | --- |
| 改前态（真实文件） | 15 FAIL / 4 PASS | 1 | 判据**能失败** —— 不是橡皮章 |
| 模拟改后态（%TEMP% 副本） | 19 PASS | 0 | 判据**能通过** —— 满足条件即通过 |
| 真实改写产物（Captain 改写，事后回滚） | 19 PASS | 0 | 判据在**真实产物**上通过 |
| 8 个变异体 | 全部被捕获 | 1 | 判据能**抓住具体违规** |

---

## §5 过程中自查发现并修复的两个真实缺陷

诚实记录：判据执行器的**首版**存在两个会导致误判的缺陷，均已修复并反映在最终结果中。

### §5.1 缺陷 1：C-17 首版产生 43 条**虚假**行差异（编码损坏）

- **现象**：首版让 Python 直接把 p0 行值 `print` 到 stdout、由 Node 读取管道。
  结果 C-17 报 `diffs=43`（**每一行都「不同」**）。
- **根因**：本机 Windows 控制台码页在管道传输中损坏非 ASCII
  （p0 的 `canonical_path` 与 `record_json` 含中文路径与中文声明），
  Python 侧写入正确、Node 侧读到的是损坏字节 ⇒ 逐行 `JSON.stringify` 比对全不相等。
  （旁证：同一文件用 `readFileSync` 直读是**正确的**中文，只有管道传输被损坏。）
- **修复**：改为「Python 写临时 JSON **文件** → Node 读该文件」的编码安全传输
  （文件为 UTF-8，不经控制台码页），并用 `finally` 删除临时快照。
- **修复后**：`diffs=0`，且实测**证据目录无残留**（只有两个基线 JSON）。

### §5.2 缺陷 2：C-11 / C-12 / C-13 首版存在**空过**（vacuous pass）

- **现象**：首版 C-12 在改前态**意外 PASS**（`primaryWorkspaceIdUnknownReason` 为 `null`）。
- **根因**：改前态**没有** `generationRole=="current"` 的记录，取值表达式短路为 `null`，
  而 `null === null` 成立 ⇒ 该判据在**根本不满足前提**时通过了。
  同类问题存在于 C-11（`null !== HOST_WS` 恰好失败，侥幸未暴露）与 C-13（`workspaceIds=null` 也侥幸失败）。
- **修复**：C-11 / C-12 / C-13 一律加前置条件 `current.length === 1`，
  并在 `actual` 中输出 `currentCount` 使空过**可见**。
- **修复后**：改前态 C-11 / C-12 / C-13 均**正确 FAIL**。

**教训**：判据自身也会骗人。「改前态应该 FAIL 却 PASS」是一个**独立的缺陷信号**，
必须专门检查 —— 这与「HTTP 200 ≠ 语义正确」是同一类陷阱。

---

## §6 Captain 三项裁定的落地位置（主文档）

| 裁定 | 内容 | 主文档位置 | 判据 |
| --- | --- | --- | --- |
| ~~**K-3**~~ ★ | ~~`schemaVersion` 1 → **2**~~ → **★ 已撤回（Captain 20:53），改为「保持 `1`」** | ~~§4.1.1~~ **已标注撤回**（主文档 §4.7.5 为准）+ §4.5 联动表 + 撤回全文 §4.7.5 + 专页 `reports/P4-001-K3-schemaVersion-withdrawal.md` | **C-19（现行 = 读者兼容性）**；~~旧 C-19 = 字面值检查~~ 已废 |
| **K-1** | 本批不改 missionId；**逐条标注**是否属那 4 条；额外留 `missionIdDerivationInputPrevious` | **§4.2**（表格新增 K-1 标注列 + 两种写法示例 + 理由 + 「只记录不重派生」纪律） | C-14（强制 12 个 missionId 不变） |
| **K-5** | `b97b1daf…` 保持「未判定」，但须给**可执行判定路径** | **§4.4.1**（新增专节：E-1 宿主注册面直查 / E-2 宿主本地存储反查 / E-3 p0 重绑定记录 + 「三条同时满足」判定门槛 + 为何需要这条路径） | C-9 / C-13 |

**K-1 逐条标注结果**（4 条 = ✅是，8 条 = ❌否）：

| # | legacySlug | K-1 标注 |
| --- | --- | --- |
| 1 | `team-smoke` | ❌ 否（派生自 p0 identities） |
| 2 | `todo-api` | ❌ 否 |
| 3 | `workbench-acceptance` | ✅ **是（4 条之一）** |
| 4 | `workbench-install-052` | ❌ 否 |
| 5 | `workbench-live-readonly` | ❌ 否 |
| 6 | `workbench-p0` | ❌ 否 |
| 7 | `workbench-upgrade` | ❌ 否 |
| 8 | `workbench-v06` | ❌ 否 |
| 9 | `workbench-v07` | ❌ 否 |
| 10 | `workbench-v08` | ✅ **是（4 条之一）** |
| 11 | `workbench-v09` | ✅ **是（4 条之一）** |
| 12 | `workbench-v10` | ✅ **是（4 条之一）** |

---

## §7 §2.5 交叉说明（已写入主文档）

Captain 补充的取证缺口已闭合，主文档 §2.5 现载：

> 该 401 **属传输层统一门禁**，**不是** agent-team 路由的授权失败 ——
> `/` 与 `/api/health` 同样返回 401。
> 宿主接口**实际可达**，已由 Captain 于 20:15 独立复现：
> 以 `harness.log` 中的 `dsh web: …?token=…` → cookie 方式取证，
> `GET /api/agent-team` → **200**，`workspaces[]` 含 **6 项**（含 `agent-team`，`tracker=true`）。
> 本任务**未自行取 token**（超出本任务范围，且 token 不得落盘）。

同时保留诚实记录：P4-000 §2 的 `workspaces[]` 本任务**未独立复现**。

---

## §8 ✅ 状态提示：迁移**已生效**（Captain 20:53:18 改写）

> **本节已于 20:58 更新**，取代此前「未生效」的表述。
> 20:49 那次改写被回滚 → Captain 改正 K-3 裁定 → **20:53:18 重新执行并生效**。

| 对象 | 实测 | 说明 |
| --- | --- | --- |
| `projects/workbench-v10/mappings.json` sha256 | `673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5` | **当前生效态** |
| 字节数 / mtime | `26424` / `2026-11-24T20:53:18.827` | 改前 `12496` |
| `schemaVersion` | **`1`** | ★ **保持 1**（K-3 已撤回）⇒ 对真实读取器可读 |
| `projects.length` / current 记录数 | `2` / `1` | alias `9db3a25d…` + current `55ead5e5…` |
| `migration.migrationId` | `5d4992a8-050a-4e0d-beb8-b8591f28f202` | `migratedAt=2026-11-24T12:53:18.814Z` |
| 改前备份（保留，审计留痕） | `reports/p4-mappings-pre-migration-2026-11-24T12-53-18-814Z.json`（sha `43f90b2c…`，与 §9 基线字节相同） | ✅ |
| p0 | sha256 `94fd183fcd016cacc39f2fde1f11da961b0dcfbe4784968c269e53323b91a180`、mtime `2026-11-23T12:25:15.028` | **未变**（C-17 `diffs=0`） |
| 旧账本 | 424 文件，mtime ≥ 20:30 者 **0** 个 | **未变**（C-18 `changed=0 missing=0`） |
| 判据 | **19/19 PASS，退出码 0，`VERDICT=ALL_PASS`** | 见主文档 §5.0.3 |

---

## §9 边界与零破坏

| 项 | 状态 |
| --- | --- |
| 未改 `mappings.json`（本任务全程只读；20:49 与 20:53 的改写**均为 Captain 所为**） | ✅ |
| 未写 p0（全程 `mode=ro&immutable=1`；sha256/mtime 未变） | ✅ |
| 未改旧账本（424 文件 mtime ≥ 20:30 者 **0** 个） | ✅ |
| 未重启宿主 | ✅ |
| 未发任何真实模型调用 | ✅ |
| 未处理 / 未落盘宿主 token | ✅ |
| 本任务产出文件 | `P4-001-identity-migration.md`（r2/r3 修订）、`P4-001a-criteria-and-rulings.md`（本文件）、`reports/P4-001-K3-schemaVersion-withdrawal.md`（K-3 一页说明）、`reports/P4-001-evidence/{p0-baseline-values.json, old-ledger-baseline.json}` |
| 判据执行器 `reports/p4-criteria.mjs` | 由本任务创建；**后由 Captain 更新以实现新的 C-19**（本任务**未**改动它，仅核对其行为） |
| 临时文件 | 临时检查脚本已删除；TEMP 的 `p4-*` 临时件已清理 |

---

**文档结束** · eng-architect · attempt `a226c540-77bd-4f73-a606-ccd99249e4bd` · r2（2026-11-24 20:58）
