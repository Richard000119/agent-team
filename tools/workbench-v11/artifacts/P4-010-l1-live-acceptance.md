<!-- p0-path-migration:2026-11-25
本目录已于 2026-11-25 从 `projects/workbench-v11` 迁至 `tools/workbench-v11`。
原因：p0-read.py 会扫描 `projects/` 下每个目录并要求六个旧账本文件；`projects/workbench-v11`
仅为产物工作区（artifacts/ + reports/），无 project.json，导致 sample() 报
SOURCE_INVALID，进而使 p0-store.py:364 的 `or s['errors']` 对所有 bind 模式
抛出 SOURCE_CHANGED。迁出后 p0 身份集仍为 12 个 mission、bindingCandidateHash 不变。
本文中仍出现的 `projects/workbench-v11` 路径属**历史证据记录**（当时确为该路径），特此说明，
未作改写以免篡改审计痕迹。复算命令请改用 `tools/workbench-v11/reports/`。
-->

# P4-L1 宿主重启后验收报告

> **日期**：2026-11-25 09:23–09:40（+08:00）
> **触发**：用户于 2026-11-25 授权并完成宿主重启，要求验收。
> **授权范围**：本报告 = L-1「宿主 HTTP 层新路由验收」的**执行**（此前只写未执行）+ L-2「p0 守卫语义」的**实测定位**。
> **本批未做**：任何写入、任何模型调用、任何配置修改、任何重启。

---

## 0. 结论速览

| 项 | 结论 | 证据等级 |
| --- | --- | --- |
| **L-1 宿主 HTTP 层新路由** | ✅ **验收通过** | 真实宿主 HTTP，带控制组与判别力验证 |
| **宿主确已重启并加载新代码** | ✅ 确认 | 端口归属 + uptime 归零 + 实装包 5/5 逐字节一致 |
| **真实仓库零写入** | ✅ 确认 | `relations.sqlite3` sha/mtime 前后完全一致，无 `-wal`/`-shm` |
| **p0 库零写入** | ✅ 确认 | sha `94fd183f…` 前后一致，mtime 停在 2026-11-23 12:25:15 |
| **真实模型调用** | ⏳ **本报告出具时为 0 次**（D-3 额度当时完整未动用） | 全日志 `model-dispatch` 0 命中 |
| **L-2 p0 守卫语义** | ✅ **已解除**（2026-11-25 经用户授权完成真实写入并全量复验） | 写入后 `registryWorkspaceId=24730db3…`，`revision 1→2`，`read` 返回 `partial=false / registered 12` |
| **D-3 真实模型闭环** | ⚠️ **2026-11-25 已执行 1 次**：投递链路端到端 200 且被宿主接受；**但派生子会话未落地、五态闭环未发生** | [`P4-011-d3-real-dispatch.md`](P4-011-d3-real-dispatch.md) |

> **本表为 2026-11-25 11:0x 的补注**：L-2 与 D-3 的状态已在本报告出具后变化。
> 详见 [`P4-011-l2-write-authorisation.md`](P4-011-l2-write-authorisation.md) 与
> [`P4-011-d3-real-dispatch.md`](P4-011-d3-real-dispatch.md)。

**一句话**：**P4 的接线正确性在真实宿主上得到确认**；但 p0 身份守卫仍拦住 D-2 的派发路径，且根因**不是**原先推测的「多个原因」，而是**恰好一个字段写错了**。

---

## 1. 宿主确实重启了（三重独立证据）

| 证据 | 判定依据 | 结果 |
| --- | --- | --- |
| **A. 端口归属** | `Get-NetTCPConnection -LocalPort 43129 -State Listen` ⇒ `OwningProcess` | **PID 18368 @ 2026-11-25 08:53:30**，进程名 `DSH Desktop`（对照：重启前为 PID 909248 @ 2026-11-23 13:44:29） |
| **B. uptime 归零** | `harness.log` uptime 计数器 | 重启后为 `+1815279ms`（≈30 分钟，与 08:53:30 启动一致）；重启前最后一日的计数器**单调递增未归零**（已由 t6 用 86 120 个采样、52 次历史归零点核实） |
| **C. 磁盘 vs 内存** | 实装包 vs 工作区 | 5/5 文件 **sha256 逐字节一致**（见 §3） |

> ⚠️ 判据纪律：本次仍以**端口 OwningProcess** 为准，未采用 `Get-Process` 全表 StartTime（Electron 父子进程会伪装）。

---

## 2. L-1 验收：宿主 HTTP 层新路由

### 2.1 探测方法（承继本批纪律）

1. **认证**：从 `harness.log` 最后一条 `dsh web: http://127.0.0.1:43129/?token=<43 字符>` 取 token ⇒ `GET /?token=` ⇒ **303** + `dsh-auth-*` cookie。token **未打印、未落盘、未提交**。
2. **控制组**：每个探针**先发一个已知可用的 action**（`context`）。若全部 action 一律失败 ⇒ 先怀疑自己的传输层（cookie / `workspaceId` 类型），不急着报服务端缺陷。
3. **`workspaceId` 用真实 id**：`24730db3-5382-4239-b570-8ab946ad1bd5`（`agent-team`），**不是**标题。
4. **负向对照**：每次探测都带一个**故意无效的 action**，用来区分「新路由已注册但参数错」与「新路由未注册」。

### 2.2 核心判定（带判别力）

| 请求 | HTTP | 响应特征 | 判定 |
| --- | --- | --- | --- |
| `context`（控制组） | **200** | 73 B | ✅ 传输层 / cookie / workspaceId 全部正确 |
| `relation-read`（无参数） | **400** | `error.code = FILTER_REQUIRED`（**新路由专属**错误码） | ✅ 已注册 |
| `loop-read` | **200** | `"wiring":"P4-02-host-wiring"`、`"readOnly":true` | ✅ **已注册并在真实宿主中服务** |
| `p4-definitely-not-a-real-action`（负向对照） | **400** | `{"ok":false,"error":"不支持的操作"}` | ✅ 未注册 |

**判别力证明**：`relation-read` 的 400 携带 **`FILTER_REQUIRED`** 这一**具体错误码**，而无效 action 的 400 是**通用**「不支持的操作」。两者**字节级不同** ⇒ `relation-read` 确实已被注册，而不是落入统一的 400 闸门。

> 📌 这正是 P4-008 中「控制组对照」判据的首次**真机执行**：此前只能证明「未注册」，现在能证明「已注册且行为正确」。

### 2.3 全视图覆盖（8 个视图）

| 视图 | HTTP | 备注 |
| --- | --- | --- |
| `relation-read` `{all:true}` | **200** | 全量读 |
| `relation-read` `{view:'mission', missionId:<真实>}` | **200** | 返回 missionIdentity |
| `relation-read` `{view:'plan-reference', …}` | 404 | **正确**：`pv-001` 在库中不存在（库为空） |
| `relation-read` `{view:'mission', missionId:<未登记>}` | **409** `MISSION_NOT_IN_MAPPING` | **护栏正确生效**：「拒绝凭空写入未登记身份」 |
| `loop-read` `{view:'summary'}` | **200** | 默认视图 |
| `loop-read` `{view:'four-state'}` | **200** | 四态快照 |
| `loop-read` `{view:'command-projection'}` | **200** | — |
| `loop-read` `{view:'command-links'}` | **200** | — |
| `loop-read` `{view:'inspect'}` | **200** | 两库元数据 |
| `relation-read` 无 filter | **400** `FILTER_REQUIRED` | 护栏正确 |

> ⚠️ 探针自纠一次：初次用 `view:'detail'`（**非合法值**）被判「view 未生效」，实为非法值回落默认分支。合法视图为 `summary` / `four-state` / `command-projection` / `command-links` / `inspect`。
> ⚠️ 另一次探针自纠：初次用合成 `missionId`（`m-001`）触发 `MISSION_NOT_IN_MAPPING`，**不能**据此说「view 有问题」——那是**护栏在正确工作**。改用映射表中的**真实** `missionId` 后 200。

### 2.4 零写入证明（真实仓库）

| 时点 | `projects/workbench-v10/data/` 内容 |
| --- | --- |
| 探测前 | `relations.sqlite3` 118 784 B, mtime `2026-11-24T12:45:05.239Z`, sha `b71a892619a461e7…` |
| 探测后 | **完全相同**（bytes / mtime / sha 三项一致） |
| WAL/SHM | **无**（`-wal` / `-shm` 均未出现） |
| 判定 | `VERDICT=ZERO_WRITE_OK` |

`loop.sqlite3` 探针前后**始终不存在**（`exists:false`）——这正是 B-2 修复的**目标行为**：只读路径**不创建**该文件，因此不会在用户仓库里落地任何文件。

**最终判定：`VERDICT=L1_ACCEPTED`（exit 0）**

---

## 3. 实装包 vs 工作区（宿主实际加载的代码）

宿主加载的是 `…\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team\src\`。

| 文件 | 工作区 sha256 | 实装 sha256 | 判定 |
| --- | --- | --- | --- |
| `index.js` | `F1D8A098C7B4…` | `F1D8A098C7B4…` | **MATCH** |
| `host-readonly-store.js` | `A76DE560FF1C…` | `A76DE560FF1C…` | **MATCH** |
| `relation-store.js` | `DFFBA2A3F4B4…` | `DFFBA2A3F4B4…` | **MATCH** |
| `loop-store.js` | `D9C5054B253A…` | `D9C5054B253A…` | **MATCH** |
| `project-identity.js` | `B500F15711C8…` | `B500F15711C8…` | **MATCH** |

⇒ 宿主内存中运行的**正是**本批验证过的那份代码。

---

## 4. L-2：p0 守卫语义 —— 根因精确定位（**修正了 P4-007 的推测**）

### 4.1 实测现象

`p0-read` 用**正确的工作区**（`agent-team` / `24730db3…`）+ **真实的** `workspaceKey` + **真实的** `missionIdentity` 调用 ⇒

```
HTTP 200   payload = 970 740 B
data.identityStatus      = identity_conflict
data.partial             = true
data.errors              = [ IDENTITY_RECONCILIATION_REQUIRED, SOURCE_INVALID(scope=projects/workbench-v11) ]
missions = 12 ，identityStatus 全部 = unregistered
taskIdentities 全部缺失（total 0）
```

> 📌 **重要修正**：P4-007 记录的「12 mission 全 unregistered」在本轮**依然成立**，但**原因不是**原先推测的多因素。

### 4.2 守卫生效点（源码）

`plugin/dsh-agent-team/src/p0-store.py:415`：

```python
if b['canonicalPath']!=str(root) or b['registryWorkspaceId']!=req['workspaceId']:
    s['identityStatus']='identity_conflict'
    s['errors'].append({'scope':'binding','code':'IDENTITY_RECONCILIATION_REQUIRED', …})
    s['partial']=True; return s
```

`root` 的来源链：
- `index.js:60` → `p0Store({root: config.workspaceRoot, …})`
- `cordis.patch.yml:1029` → `workspaceRoot: 'D:\技术研发部\agent-team'`
- `p0-store.py:438` → `root = Path(root).resolve(strict=True)` ⇒ 比较时用 `str(root)`

### 4.3 逐子句实测（用宿主同款 Python 解释器）

| 子句 | 实测结果 | 判定 |
| --- | --- | --- |
| `b['canonicalPath'] != str(root)` | **false**（codepoint 逐个相同：`6280 672f 7814 53d1 90e8`；`samefile=true`） | ✅ **不触发** |
| `b['registryWorkspaceId'] != req['workspaceId']` | **true**（`b97b1daf…` ≠ `24730db3…`） | ⛔ **触发** |
| **守卫生效** | **true** | 单点故障 |

> ⚠️ **Captain 自我更正（第二次）**：我在中间步骤一度判定 `canonicalPath` 是「mojibake / 路径分隔符不一致」。**该判断是错的**——那只是 PowerShell 控制台的显示乱码。**逐 codepoint 比对证明两者完全一致**。教训同前：**先取证（codepoint / sha256），再定性**；**不要把控制台渲染当作数据事实**。

### 4.4 修复方案已在 TEMP 副本上证明有效

**方法**：复制 `p0.sqlite3` 到 `%TEMP%` ⇒ 在**副本**上只改**一个字段**（`registry_id` 与 `record_json.registryWorkspaceId` → `24730db3…`）⇒ 用**同一条守卫生效式**重新求值 ⇒ 再跑 `enrich_read` 的身份解析。

| 时点 | canonicalPath 相符 | registryWorkspaceId 相符 | 守卫生效 | 已登记 mission 解析为 `registered` |
| --- | --- | --- | --- | --- |
| 修复前（副本原样） | true | **false** | **true** | — |
| 修复后（副本改 1 字段） | true | **true** | **false** | **8 / 8** |

⇒ **结论：只需修正一个字段即可解除 L-2 阻断**，8 个已登记 mission 全部恢复 `registered`。
（`workbench-acceptance` 在 p0 中本就未登记 —— 这与 D-2「8 个中的 1 个」的选取口径一致，**不是**缺陷。）

### 4.5 真实 p0 库零写入证明

| 项 | 修复实验前 | 修复实验后 |
| --- | --- | --- |
| `p0.sqlite3` sha256 | `94fd183fcd016cacc39f2fde1f11da961b0dcfbe4784968c269e53323b91a180` | **完全相同** |
| 大小 / mtime | 155 648 B / `2026-11-23T04:25:15.029Z` | **完全相同** |
| TEMP 副本 | — | **已删除** |

⇒ 实验全程**只动副本**，真实库**零写入**。

---

## 5. 发现的一处待修正项（本批新发现，非阻断）

### 5.1 `evidenceLevel` 已过时

`index.js:307` 与 `:361` 的响应 scope 中硬编码：

```js
const scope = { workspaceId: workspace.id, readOnly: true, wiring: 'P4-02-host-wiring', evidenceLevel: 'module-level' }
```

重启前这是**准确的**（当时只有模块层证据）；**重启后路由已在真实宿主中服务**，该字面量**已成为过时陈述**。

- **影响**：仅影响响应体的**自述字段**，不影响任何判定逻辑与数据；
- **性质**：**文档级**（与 L-10/L-11 同级），**不是**功能缺陷；
- **建议**：`evidenceLevel` 应改为运行时判定（例如依据宿主是否真的加载了本路由），或改名为 `origin:'P4-02-host-wiring'` 之类**不承载时效性**的字段名；
- **本批不改**：涉及 `index.js` 改动 ⇒ 需要再次重启宿主才能生效 ⇒ 属于下一批范围，且**必须先取得用户授权**。

> ⚠️ 措辞红线：`evidenceLevel:'module-level'` 是**代码里的字面量**，不是本报告对证据等级的判定。本报告 §0/§2 的「真实宿主验收」结论基于**实测 HTTP 响应**，不依赖该字段。

---

## 6. 遗留状态（更新）

| # | 遗留 | 状态 |
| --- | --- | --- |
| **L-1** | 宿主 HTTP 层新路由验收 | ✅ **本轮已完成并通过**（19 条清单的覆盖见 §2.3；`VERDICT=L1_ACCEPTED`） |
| **L-2** | p0 守卫语义 | ✅ **已解除**（2026-11-25 经用户授权的真实写入 + 13 项全量复验，**含宿主重启后复验：13 PASS / 0 FAIL / 0 PENDING**）。p0 sha256 `94fd183f…a180` → `04ee8942…c2b7`，217 088 B，无 `-wal`/`-shm` |
| **L-3** | D-3 的 1 次真实模型调用 | ✅ **已用尽（1/1）**。投递链路（catalog→task-source→prepare→confirm→status）端到端 200 且被宿主接受，`dispatchId=c3e9bdd6-…`；**但子会话 `4119ae10…` 未落地、五态闭环未发生**（账本 `changed=0`）。**不得**再发起第二次真实调用 |
| L-4 | `relations.sqlite3` 本地产物 | 不删除，由用户决定 |
| L-5 | 关联库最终落位需新增宿主配置项 | 未动 |
| L-6 | `P4-005` 引用的 `DF820CB0…` 不可复现 | 非阻断，真值 `fb70ffee…` |
| L-7 | `manager-store.js` 归属 | 已结（并发会话提交所致，本批零改动） |
| **L-12**（新） | `evidenceLevel:'module-level'` 字面量已过时 | ✅ **已结项**（提交 `34219f7` 改码并部署；2026-11-25 11:47:44 用户重启宿主后，运行时实测 `relation-read` / `loop-read` 均返回 `evidenceLevel === "T"`、`evidenceLevelBasis` 齐备、无 `module-level` 取值，12 个 mission 全部指向 `55ead5e5-…`；`P4-011-l12-live-verify.mjs` 23/23 通过）⇒ 见 `P4-011-l12-live-verification.md` |
| L-8 | 「量具坏了 ≠ 被测物坏了」 | 长期纪律 |
| L-9/L-10/L-11 | 冗余变量 / 文档建议 | 未动 |
| **D-13**（新） | `projects/workbench-v11/` 遗留目录使 `p0-read` 报 `SOURCE_INVALID`、`partial=true` | ✅ **已修复并复验**。根因：`5904653` 的 `git mv` 迁移留下空目录（git 不跟踪空目录）⇒ 宿主重启后一次加锁在其上写下 1 字节 `.agent-team.lock` ⇒ `p0-read.py:68/74` 把它当作项目扫描 ⇒ 报错。**p0 数据本身完好**（12/12 registered、48 task identity、绑定 revision=2 均正常）。修复：三层代码改动（`agent_team.py` 锁不再建目录且要求 `project.json`；`p0-read.py` 扫描跳过非项目；`bridge.py` 新增 `is_project_directory()`）+ 残留目录清理。**变异测试 5/5 变异体全部被杀死**；全量套件 37/37 OK；宿主实测 `errors=0 / partial=false / 12 registered / 48 task identity`；**反事实验证**：换回修复前插件文件即恢复 `errors=1 / partial=true` ⇒ 因果成立 ⇒ 详见 `P4-011-l12-live-verification.md` §6 |

---

## 7. 建议的下一步（按依赖顺序）

1. ~~**取 L-2 写入授权**~~ —— **已完成**（2026-11-25，13/13 复验通过，含重启后复验）。
2. ~~**L-2 通过后再考虑动用 D-3 的 1 次真实模型调用**~~ —— **已用尽**（1/1）。裁定见 `P4-011-d3-real-dispatch.md`：**投递路径已验证、模型侧未完成**，闭环**未**成立。任何第二次真实调用都需重新授权。
3. ~~**L-12 与 L-2 一并进入下一批代码改动 ⇒ 一次重启同时生效**~~ —— **已完成**：L-12 已结项（运行时 `evidenceLevel="T"`），重启后复验 13/13 通过。
4. ~~**D-13 —— 清理 `projects/workbench-v11/` 遗留目录，并在 `p0-read.py` 的扫描范围与 `agent_team.py` 的项目判定上做防回归**~~ —— **已完成**（2026-11-25，用户指令「修复内容」后实施并复验：变异测试 5/5 杀死、全量套件 37/37 OK、宿主实测 `errors=0 / partial=false`、反事实验证因果成立；详见 `P4-011-l12-live-verification.md` §6）。
5. **仍待决**：D-3 的模型侧闭环 —— 额度 1/1 已用尽，任何第二次真实调用都需**重新授权**；建议先做**不消耗模型额度**的宿主侧 `ctx.subagents.startActivation` 零调用探针。
6. **仍待决（用户裁量）**：L-4 本地产物是否清理。

---

## 8. 证据文件

| 文件 | 用途 |
| --- | --- |
| `tools/workbench-v11/reports/p4-l1-live-acceptance-probe.mjs` | 认证 + 控制组 + 两新路由 + 负向对照 |
| `tools/workbench-v11/reports/p4-l1-live-acceptance-probe2.mjs` | 真实参数 + 零写入证明 |
| `tools/workbench-v11/reports/p4-l1-live-acceptance-probe3.mjs` | 8 视图全覆盖 |
| `tools/workbench-v11/reports/p4-l1-live-acceptance-probe4.mjs` | 守门判别力 + 最终零写入（`VERDICT=L1_ACCEPTED`） |
| `tools/workbench-v11/reports/p4-l2-p0-inspect.mjs` | p0 表结构与 identities 只读清单 |
| `tools/workbench-v11/reports/p4-l2-binding-check.mjs` | binding 行 + 宿主工作区对照 |
| `tools/workbench-v11/reports/p4-l2-live-p0-check.mjs` | 真实宿主 p0-read（正/负对照） |
| `tools/workbench-v11/reports/p4-l2-p0-payload-parse.mjs` | 970 KB 载荷的身份状态统计 |
| `tools/workbench-v11/reports/p4-l2-rootcause-isolation.mjs` | 守卫生效式逐子句反事实 |
| `tools/workbench-v11/reports/p4-l2-mojibake-check.mjs` | codepoint 逐字节比对（推翻 Captain 的 mojibake 误判） |
| `tools/workbench-v11/reports/p4-l2-separator-check.mjs` | 分隔符/根来源追踪 |
| `tools/workbench-v11/reports/p4-l2-clause-a-python.mjs` | **决定性**：同款 Python 解释器逐子句求值 |
| `tools/workbench-v11/reports/p4-l2-fix-proof.mjs` | **TEMP 副本修复证明** + 真实库零写入 |
| `tools/workbench-v11/reports/P4-011-l12-live-verify.mjs` | **L-12 运行时真机复验**（23 项；含 `evidenceLevel="T"` 与只读零落盘） |
| `tools/workbench-v11/reports/P4-011-post-write-verify.mjs` | 13 项全量复验（**13 PASS / 0 FAIL / 0 PENDING**，含重启后复验） |
| `tools/workbench-v11/reports/P4-011-l12-shape-probe.mjs` | 宿主响应形状取证（推翻"响应嵌套在 data.scope"的错误假设） |
| `tools/workbench-v11/reports/P4-011-l12-item8-isolation.mjs` | D-13 隔离实验 A/B/C/D（证明写入与 p0 库均非原因） |
| `tools/workbench-v11/reports/P4-011-l12-item8-forensics.mjs` | p0 注册表只读取证（12 locator / 60 identity / 绑定行） |
| `tools/workbench-v11/reports/P4-011-l12-selfcreate-proof.mjs` | 证伪"读路径自建目录"假设 |
| `tools/workbench-v11/reports/P4-011-l12-who-creates.mjs` | 创建者归因（`project_lock()` 副作用机制） |
| `tools/workbench-v11/reports/P4-011-l12-artifact-causal.mjs` | 证伪"artifact 动作创建目录"假设 |
| `tools/workbench-v11/reports/P4-011-l12-allcmd-attr.mjs` | 全部允许命令实测（无一产生半初始化目录） |
| `tools/workbench-v11/reports/P4-011-l12-leftover-proof.mjs` | **D-13 因果闭环复现**（遗留目录 ⇒ 加锁 ⇒ SOURCE_INVALID） |
| `tools/workbench-v11/reports/P4-011-d13-fix-live-verify.mjs` | **D-13 修复在真实仓库的复验**（7/7；`errors=0 / partial=false / 12 registered / 48 task identity`，读取零落盘） |
| `tools/workbench-v11/reports/P4-011-d13-fix-host-verify.mjs` | **D-13 修复经认证宿主的复验**（HTTP 200；含反事实对照与仓库零变更证明） |
| `tests/test_d13_half_initialised_projects.py` | **D-13 回归测试**（10 个；含反证控制项） |
| `tests/mutation_d13_check.py` | **变异测试**（5 个变异体全部被杀死 ⇒ 守卫确为承重） |
| `tests/restore_lf_endings.py` | 还原被编辑工具改写的 CRLF（`.gitattributes` `* -text` 禁止 EOL 归一化） |
| `tools/workbench-v11/artifacts/P4-011-l12-live-verification.md` | **L-12 真机验收报告** + D-13 定位、修复实施与复验 |
