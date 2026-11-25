# P4-005 · 真实闭环最小验证 —— **本批未执行真实闭环**

> **任务**：`t5`（实现） · deliverableKey：`P4-005-real-closed-loop`
> **契约**：`tools/workbench-v11/artifacts/P4-000-wiring-contract.md`
> **原任务标题**：「P4-05 真实闭环最小验证（1 次模型调用）」
>
> ## ⚠️ 标题更正
> 上述原标题是**推迟前**的旧描述，已被契约 **P4-000a 范围更正（2026-11-24 20:35，用户裁定）**取代：
>
> | **真实模型调用闭环**（原 T4-05） | ⛔ **本批不做，整体推迟** |
> | **D-3（1 次真实模型调用）的授权仍然有效但本批不使用** —— 推迟到授权重启后的下一批次。**本批零模型调用。** |
>
> ⇒ 本任务的**实际交付**是：**本批收口核验 + 遗留清单交接**，**零模型调用**。
> 本文件**不包含**任何真实模型调用，**不包含**任何真实闭环的执行结果。

---

## 0. 结论速览

| 项 | 状态 |
|---|---|
| 真实模型调用闭环（「指派—执行—提交—审核—验收」） | ⛔ **本批未执行** —— 三条阻断原因各自有据（§1） |
| **本批真实模型调用次数** | **0 次**（D-3 的 1 次额度**完整未动用**） |
| 宿主是否重启 | **否**（用户 20:33 裁定；本任务全程只读，未启停任何进程） |
| 「重启后如何验收」清单 | ✅ 已交付（§2），**只写清单，未执行** |
| D-3 额度交接说明 | ✅ 已交付（§3） |
| 本批已达成项汇总 | ✅ 已交付（§4） |
| 真实仓库零写入 | ✅ 已复核（§4.4） |

> **表述纪律**：本文件**不得**被解读为「宿主已接线完成」。
> 本批达成的是：**模块层**与**宿主既有能力**的验证；**宿主 HTTP 层新路由仍未验证**。

---

## 1. 三条阻断原因（各自有据）

### 阻断 ① —— 宿主以静态 ESM `import` 加载插件，无热重载 ⇒ 新路由必须重启才生效

**契约依据**（`P4-000-wiring-contract.md` §0 / P4-000a）：

> **新发现的硬约束**：宿主以**静态 ESM `import`** 加载插件（`package.json` `main: ./src/index.js`），
> 实装目录是 `node_modules\dsh-agent-team` 的**普通目录**（非 junction/symlink），**无热重载机制**。
> ⇒ **新增模块 / 修改 `index.js` 后，宿主必须重启才能生效。**

**本任务的实测证据链（因果链闭合）**：

磁盘上的实装 `src/index.js`（20:49:21 落盘）**是正确的**：

```
installed src/index.js  sha256 = F1D8A098C7B4B908FB46B44C2619D3B95A2412350B6595DC621F37BCC8E1199A
                          (= 工作区源码 sha256，5/5 逐字节一致，Captain 已验)

  L451-460  // P4-02 host wiring: the new read-only views over the phase-3 stores.
            // ... 既有路由未改动 ...
  L461      if (body.action === 'relation-read' || body.action === 'loop-read') {
  L462        try {
  L463          const workspace = await resolveWorkspace(ctx.workspaceRegistry, registered.id, config.workspaceRoot)
  L464          const result = body.action === 'relation-read'
  L465            ? await relationRead(body, workspace)
  L466            : await loopRead(body, workspace)
  L467          return result
  L468        } catch (error) {
  L469          return storeFaultResponse(error)
  L470        }
  ...
  L543      if (!['snapshot','command','artifact'].includes(body.action)) throw fail('不支持的操作')
```

**新 action 的注册在 L461，早于抛 400 的闸门 L543** ⇒ 磁盘上的代码是对的。

而**改动前**的 `index.js`（`git HEAD`）：

```
git HEAD index.js sha256 = DF820CB0BD3C9F3B1804CD21DB5FD86E942FE6705EE4BE40BC19AF6DF68D8349
contains 'relation-read' = false        ← 旧文件里根本没有这两个 action
```

**宿主进程**（本任务实测，端口归属 + 命令行）：

```
LocalPort 43129   OwningProcess 909248
PID 909248 created = 2026/11/24 13:44:29
cmd = "DSH Desktop.exe" --expose-internals ...\harness-node-entry.mjs
      ...\@deepseek-ai\dsh\lib\bin.js web
      --patch ...\desktop-host-sources.patch.yml --patch ...\dsh-desktop-market.patch.yml
      --no-open --host 127.0.0.1 --port 43129
```

⇒ **宿主启动于 13:44:29，早于 20:49:21 的接线改动** ⇒ 它把**改动前的旧 `index.js`** 加载进了内存。

**运行中的宿主实测**（与 t3 相同的 node `fetch` 传输，**零模型调用**）：

```
[auth] HTTP 303 cookies=1
overview(control)            HTTP 200 ok=true
context(control)             HTTP 200 ok=true
relation-read(NEW)           HTTP 400 ok=false err=不支持的操作
loop-read(NEW)               HTTP 400 ok=false err=不支持的操作
relation-read bogus action   HTTP 400 ok=false err=不支持的操作   ← 伪造 action 名，结果完全相同
```

⇒ 控制 action **200**（证明传输正确）⇒ 新 action **400**，且与**伪造 action 名**返回**完全相同**的响应
⇒ 运行中的宿主**根本不认识**这两个 action ⇒ 落到 L543 的白名单闸门。

**结论**：**「未重启」而非「接线错」** —— 这与 t3 的三重证据结论一致。

> **附：一处需要更正的过程记录（本任务自身）**
> 本任务一度据 `Get-Process` 的 StartTime 怀疑「宿主在 21:09:55 / 21:10:20 重启过」。
> 该怀疑**已被证据推翻并撤回**：补上端口归属与命令行后确认，21:09/21:14/21:16/21:17 的进程
> 是**并发会话的测试运行**（命令行含 `p4-run-suite-maxbuffer-probe.mjs`、
> `test\aaa-acceptance-v2-guard-baseline.test.js`）与 Electron 子进程，**不是宿主**；
> 且 `harness.log` 的 uptime 计数器（观测区间 `+27172809ms` ≈ 7h32m，末值 `+27438374ms` ≈ 7h37m，**始终单调递增未归零**）
> ⇒ 同一进程连续运行，从未重启。
> 同一次更正：任务早期用 `curl -b <jar>` 得到的 `INVALID_JSON` 400 是**我方探针的 cookie 解析缺陷**
> （cookie 未真正带上 ⇒ `readBody` 拿不到 body），**与宿主无关**；改用 t3/t4 的 node `fetch` 传输后即正常。

### 阻断 ② —— 用户 20:33 已明确裁定本批不重启

**契约依据**（`P4-000-wiring-contract.md` §0）：

> **用户裁定（20:33）：暂不授权重启**（会中断用户当前的 DSH 会话）。
> ⇒ **本批次验收边界收窄为下表。**
>
> | 宿主**既有**能力（`/api/agent-team` 各 action，认证后） | ✅ **本批真机验证** —— 本批核心价值 |
> | 新模块**模块层**（进程内 `import()` + 真实入口调用） | ✅ **本批验证** |
> | 宿主 HTTP 层**新路由** | ⛔ **本批不做** —— 待用户授权重启后验收 |
> | **真实模型调用闭环**（原 T4-05） | ⛔ **本批不做，整体推迟** |

⇒ **重启是「宿主 HTTP 层新路由」与「真实闭环」的共同前置条件**；既然不重启，
则**真实闭环在本批技术上不可能成立**。本任务因此**没有、也不能**发起任何模型调用。

### 阻断 ③ —— p0 `registry_id` 守卫 ⇒ 12 个 mission 全 `unregistered`（宿主侧语义缺陷）

即使重启，D-2「先只跑 p0 已登记者 8 个中的 1 个」**当前也走不通**。

**根因**（t3 精确定位，本任务不重复取证，直接引用）：

`src/p0-store.py:449-464`：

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
        …
        m['missionIdentity']={'missionId':r['entity_id'],'generation':r['generation']}
        m['identityStatus']='identity_conflict' if conflict else 'registered'
```

**守卫逐项求值**（t3 §5.2 第 4 层）：

| 守卫分支 | 左值 | 右值 | 结果 |
|---|---|---|---|
| `b['canonicalPath'] != str(root)` | `D:\技术研发部\agent-team` | `D:\技术研发部\agent-team` | `False` ← **相等，不触发** |
| `b['registryWorkspaceId'] != req['workspaceId']` | `b97b1daf-…`（**harness** 工作区） | `24730db3-…`（**agent-team tracker**） | `True` ← **命中** |
| **守卫总体** | — | — | **`True` ⇒ 提前返回 ⇒ 12 个 mission 全部保留默认 `unregistered`** |

⇒ 实测 p0-read 的 **12 个 mission 的 `identityStatus` 全为 `'unregistered'`**，
顶层 `identityStatus='identity_conflict'` + `IDENTITY_RECONCILIATION_REQUIRED`。

**归属**：**宿主侧语义缺陷，既非本批引入，亦非本批回归**。
 Captain 裁定的修复方向为 **②宿主守卫语义修正**（`registry_id` 记录的是「快照来源工作区」，
`canonical_path` 才是「物理位置」，二者本可不同）—— **属宿主侧，本批不实施，待后续批次授权**。

⇒ **D-2「派发 1 个已登记 mission」在守卫修正前无法执行** ⇒ 即使重启且有模型额度，
真实闭环也缺少一个可用的「已登记 mission」。

### 三条阻断的依赖关系

```
阻断①（静态 ESM / 无热重载 / 宿主未重启）
        └── 阻断②（用户 20:33 裁定本批不重启）⇒ 宿主 HTTP 层新路由不可达
                    └── 真实模型闭环无法在本批成立

阻断③（p0 registry_id 守卫 ⇒ 无「已登记 mission」）
        └── 即便解除①解除②，D-2 仍无法执行 ⇒ 真实闭环仍缺一个可指派的 mission
```

⇒ **三条阻断相互独立，任一单独存在都足以阻止本批的真实闭环。**

---

## 2. 「重启后如何验收」清单（**只写清单，本批不执行**）

> 适用前提：**用户已授权重启宿主**。执行者须在重启后逐条跑，每条给出**具体字段值**断言（非仅状态码）。
> 认证方式与 t3/t4 一致：从 `harness.log` 取 token 行 → `GET /?token=…`（`redirect:'manual'`）换 `dsh-auth-*` cookie → 后续每次请求带该 cookie。
> **token 只在内存中流转，不得打印、不得落盘、不得写入任何交付文档。**

### 2.1 A 组 —— 宿主 HTTP 层新路由（`P4-002` §5② 的 4 条 + 真实仓库路径行为）

| # | 检查项 | 预期 | 断言要点 |
|---|---|---|---|
| A1 | 宿主进程加载了**含新代码**的 `src/index.js` | 新 PID 的 StartTime **晚于** 20:49:21 | 比对「宿主 PID 的 StartTime」与「实装 `index.js` 的 mtime」；**不得**只看 `Get-Process` 全表，须以 **端口 43129 的 OwningProcess** 为准 |
| A2 | `POST /api/agent-team` `{"action":"relation-read","workspaceId":"24730db3-…","view":"mission"}` | **200**，`ok=true` | 返回体含 `readOnly:true`、`wiring:"P4-02-host-wiring"`、`evidenceLevel:"T"`（**L-12 修复后的值**；原写的 `"module-level"` 不是合法枚举，见 `P4-000` 的 T\|C\|D\|U 定义）；`missions` 条数 **= 12**；每条 mission 的 `projectId` = **`55ead5e5-eccb-4f87-bae9-c2acbba63684`**（D-1 权威值） |
| A3 | `POST /api/agent-team` `{"action":"loop-read","workspaceId":"24730db3-…","view":"inspect"}` | **200**，`ok=true` | `relation.exists` / `loop.exists` 与磁盘实际一致；两者 `readOnly:true`；`counts` 各键存在 |
| A4 | 宿主进程内 `openHostStores()` 打开**真实仓库路径**下的库 | 库当前**不存在** ⇒ 返回**显式标记** | 响应含 `databasePresent:false` + `database.exists=false` + `note`；**不得**返回裸空集冒充「查过且为空」 |
| A5 | **A2–A4 执行后，真实仓库零产物**（本条是 A4 的配套校验） | `projects/workbench-v10/data/` **文件列表与调用前完全相同** | 调用前后 `readdirSync` 快照逐项相等；**不得**出现 `relations.sqlite3` / `-wal` / `-shm` / `loop.sqlite3`；比对 `data/` 目录 mtime |
| A6 | 真实错误码原样透出（不统一包成 200） | 404 / 409 / 400 | 未知 `planVersionId` ⇒ **404** `NOT_FOUND`；未知 mission ⇒ **409** `MISSION_NOT_IN_MAPPING`；坏 `kind` ⇒ **400** `KIND_UNKNOWN`；缺过滤条件 ⇒ **400** `FILTER_REQUIRED`；非 tracker 工作区 ⇒ **403** `WORKSPACE_FORBIDDEN` |
| A7 | 契约点名码 | 状态码 + 码**一一对应** | `PLAN_REFERENCE_NOT_FOUND` / `PLAN_HOST_VERIFICATION_UNSUPPORTED` / `PLAN_CONFIRMATION_EVIDENCE_REQUIRED` / `REFERENCE_SCOPE_MISMATCH` |

### 2.2 B 组 —— 既有 action 回归（确认本批未改动既有行为）

| # | action | 预期 | 断言要点 |
|---|---|---|---|
| B1 | `GET /api/agent-team` | **200** | `version` 仍为 **`0.5.7`**；`capabilities` 仍为**原 11 项**（不得因新增 action 而增项）；`workspaces` 仍 **6** 个；`defaultWorkspaceId` = `24730db3-…` |
| B2 | `POST` `{"action":"overview"}` | **200** | `projects` 6 项、`attention` 6 项、`errors` 为空；**不得**出现新的错误 |
| B3 | `POST` `{"action":"context","workspaceId":"24730db3-…"}` | **200** | `decisions` / `source` / `updatedAt` 与 t3 基线一致 |
| B4 | `POST` `{"action":"org","workspaceId":"24730db3-…"}` | **200** | `org.project.workspaceId` = `24730db3-5382-4239-b570-8ab946ad1bd5` |
| B5 | `POST` `{"action":"p0-read",…}` | **200** | binding 三身份字段全部命中：`projectId=55ead5e5…`、`workspaceKey=9fb74ca6…`、`registryWorkspaceId=b97b1daf…`；`identityStatus` 仍受阻断③影响（**期望值待宿主守卫修正后才可变化**，本批不应据此判失败） |
| B6 | `POST` `{"action":"model-dispatch",…}` | 与改动前**逐字节**同语义 | 本批**未改** `model-dispatch` 路由；`DISPATCH_DISABLED` / `MODEL_SERVICES_UNAVAILABLE` 等既有码行为不变。**注意：此处不得为验收而发起真实模型调用** |
| B7 | `POST` 一个**伪造**的 action 名 | **400**「不支持的操作」 | 与 t3 / 本任务实测基线一致（这是「未知 action」的既有行为，不是缺陷） |

### 2.3 C 组 —— 执行前置与收尾（防止验收本身引入损伤）

| # | 检查项 | 要求 |
|---|---|---|
| C1 | 记录重启前后 `projects/workbench-v10/data/` 的**完整文件列表 + 各自 sha256 + mtime** | 重启前取基线；重启后逐项比对，**必须完全相同** |
| C2 | 记录重启前后 `projects/workbench-v10/mappings.json` 的 sha256 | 必须仍为 `673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5`（D-1 成果不得漂移） |
| C3 | p0 数据库只读 | 只用只读 URI 打开；**不得**写入；比对 `p0` 8 表逐行值与基线（`diffs=0`） |
| C4 | 旧账本只读 | 比对 424 个文件 sha256（`changed=0 missing=0`） |
| C5 | 真实模型调用 | **A–C 组全部为只读，不产生任何模型调用**。D-3 的 1 次额度**只能**用于 §3 定义的唯一目标，**不得**在验收清单里消耗 |

---

## 3. D-3 额度交接说明

### 3.1 额度状态

> **2026-11-25 更新：D-3 已执行完毕，额度已用尽。** 完整执行记录与裁定见
> [`P4-011-d3-real-dispatch.md`](P4-011-d3-real-dispatch.md)。
> 本节原为「额度交接说明」（尚未动用），现改为「已动用结果」。

| 项 | 状态 |
|---|---|
| D-3 授权额度 | **1 次**真实模型调用 |
| **本批实际使用** | **1 次 —— 已用尽**（`confirm` 返回 200，宿主接受并签发 `dispatchId`） |
| 模型 | `localhost/MiniMax-M3` —— **实际使用**，且是宿主回执 `expected` 中记录的选择 |
| 禁用路由 | `qwen-token-plan-cn/deepseek-v4.1-flash` **未使用** |
| 重试 | **0 次**（首次 `confirm` 的 `REQUEST_ID_CONFLICT` 发生在 `adapter.dispatch()` **之前**，由源码与库表双重证明不耗额度） |
| 投递链路 | ✅ **已验证**：catalog → task-source → prepare → confirm → status 全部 200 |
| 子会话落地 | ❌ **未发生**：`childId 4119ae10…` 在宿主任何位置均不存在 |
| 五态闭环 | ❌ **未发生**：legacy 账本 6 个文件 sha256 分派前后**逐字节相同**（`changed=0`） |
| 证据 | `tools/workbench-v11/reports/P4-011-d3-confirm.mjs`（唯一调用）、`P4-011-d3-postmortem.mjs`（四路取证） |

**结论：额度已用尽且不可再取。** 若要继续闭合闭环，只能走 §6 的替代路径
（宿主侧无模型请求的派生探针 / 宿主重启后复现），**不得**再以同一额度为由发起第二次真实调用。

### 3.2 下一批次使用该额度时的**唯一**目标（**不要扩大**）

> **对 1 个已登记 mission，走通「指派—执行—提交—审核—验收」的最小闭环。**
> 模型：`localhost/MiniMax-M3`。**仅此一次**。

**约束（须同时满足，缺一则不得动用额度）**：

1. **必须是「已登记」的 mission** —— 即 `p0-read` 返回的 `identityStatus='registered'` 且 `missionIdentity` 非空的 mission。
   ⇒ **前置依赖：宿主守卫语义修正（阻断③）先行落地**，否则 12 个 mission 全为 `unregistered`，**无可指派对象**。
2. **只选 1 个** —— 不批量、不并行、不做第二个。
3. **只走一遍完整五态** —— 指派（assignment）→ 执行（attempt）→ 提交（submission）→ 审核（review）→ 验收；
   **不**做重试、**不**做多轮迭代。
4. **失败不重试** —— 该额度**失败即止**，如实记录失败形态（请求内容 / 返回体 / 错误码），
   **不得**用第二次调用去「试试看」，**不得**把失败表述为成功。
5. **不得扩大语义** —— 不借这次额度去做多 mission 批处理、不做压力测试、不做模型对比、不做 prompt 调优。

### 3.3 交接时须一并交付的上下文

| 项 | 值 / 来源 |
|---|---|
| 权威 projectId | `55ead5e5-eccb-4f87-bae9-c2acbba63684`（D-1 已生效，`mappings.json` sha `673936c8…`） |
| tracker 工作区 id | `24730db3-5382-4239-b570-8ab946ad1bd5`（`tracker=true`） |
| harness 工作区 id | `b97b1daf-a1ab-43a4-a607-0c9572b4a241`（`tracker=false`；p0 binding 的 `registry_id`） |
| `p0` binding `workspaceKey` | `9fb74ca6-2831-495b-aa4f-3453710a44cd` |
| 映射文档 | `projects/workbench-v10/mappings.json`，12 个 mission（`mission[0]=3c1ceafe-bca1-5dda-8990-48cfccdce176` / `legacySlug=team-smoke`） |
| 只读接线 | `host-readonly-store.js`（B-2：`mode=ro&immutable=1`），已随 `index.js` 入实装包，5/5 逐字节一致 |
| 新路由 | `relation-read` / `loop-read`（已注册于实装 `index.js` L461；**待重启后**才在宿主生效） |
| 待解阻断 | ①重启（待用户授权）②宿主守卫语义修正（待后续批次授权） |

---

## 4. 本批已达成项的如实汇总（供 t6 复审与最终收口）

### 4.1 D-1 已生效

| 项 | 值 |
|---|---|
| `projects/workbench-v10/mappings.json` sha256 | **`673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5`** |
| 字节 / mtime | 26424 B / 2026-11-24 20:53:18 |
| 判据 | **19/19 PASS, exit 0**（`reports/p4-criteria.mjs`） |
| `schemaVersion` | **`1`**（读取器契约版本；K-3 的 1→2 提议**已撤回** —— 升到 2 会让整份文档对真实读取器不可读） |
| 解析结果 | `createMappingResolver().missions()` = **12 条**，**全部携带** `projectId = 55ead5e5-eccb-4f87-bae9-c2acbba63684` |
| 旧 ID | 未就地改写，旧 ID **仍可寻址**（历史未擦除） |

### 4.2 只读接线已修（本批引入的接线缺陷）

- **缺陷**：读路径经 `relation-store.js` 的 `open()`（`mkdirSync` + `new DatabaseSync` + 无条件 `CREATE TABLE IF NOT EXISTS`）
  ⇒ 一次**纯读**就会在真实仓库写出 `relations.sqlite3` + `-wal` + `-shm`。
- **修法**：**B-2** —— 新增 `host-readonly-store.js`，只读 URI `file:<abs>?mode=ro&immutable=1` + `PRAGMA query_only=ON`；
  缺失时抛 `RELATION_DB_NOT_FOUND` / `LOOP_DB_NOT_FOUND`(404)，**绝不物化**。
- **归属**：**本批引入的接线缺陷**，不是阶段三遗留 bug，不是用户数据损伤。
- **守门断言**（打在真实执行路径上：实装包真实注册的 fetch handler）：
  7 个只读调用后 `data/` 始终 `[]`；预置非空库读出真实记录且**库字节 sha256 读前读后不变**、**无 `-wal`/`-shm`**。
- **变异体**：**6/6 全部由 ASSERTION 捕获**（含 M6「换回写 store」→ 由只读不写守门捕获 `nowrite=fail`）。
- **Captain 独立复跑**：4 个 harness **全部 exit 0**；实装包 **5/5** 与工作区源码逐字节一致。

### 4.3 三层证据现状（与事实一致）

| 层 | 状态 |
|---|---|
| ① **模块层**（进程内 `import()` + 真实入口调用） | ✅ **已验证** —— `LOADED Config,apply,inject,name`（exit 0）；4 个 harness 全 exit 0；变异体 6/6 |
| ② **宿主 HTTP 层新路由** | ⛔ **未验证** —— 宿主未重启（§1 阻断①）；实测 `relation-read`/`loop-read` 返回 **400「不支持的操作」**，与伪造 action 名**完全相同** |
| ③ **真实模型调用闭环** | ⛔ **未验证** —— 本批未执行（§1 三条阻断） |

> **不得**把①表述为「宿主已接线完成」；**不得**把②③的未验证表述为「已通过」。

### 4.4 零破坏复核

| 对象 | 结果 |
|---|---|
| **真实模型调用** | **0 次**（D-3 额度完整未动用） |
| **宿主重启** | **否**（用户 20:33 裁定；本任务全程只读，未启停任何进程） |
| `projects/workbench-v10/data/relations.sqlite3` | **118784 B，mtime 停在 `2026-11-24 20:45:05`，sha256 `B71A892619A461E705E7A4759DF157D45571B796F4040479135979D810E3419C`** —— 与本批修复前**完全一致**，本批全程**未对其产生任何写入** |
| `projects/workbench-v10/data/` 目录 | 仅 1 个文件，**无** `-wal` / `-shm` 残留 |
| p0 数据库 | 8 表 43 行逐行值与基线**完全相同**（`diffs=0`），文件 mtime 停在 `2026-11-23 12:25:15`（本批期间**未写**） |
| 旧账本 | **424 个文件 sha256 全部未变**（`changed=0 missing=0`） |
| 宿主 token | **未打印、未落盘、未提交**；仅「日志取行 → 立即在内存中换 cookie → 用完即弃」 |
| Captain 侧独立核验 | `reports/p4-end-of-batch-integrity.mjs` ⇒ **`VERDICT=ZERO_DAMAGE`**（exit 0，**14/14** 通过） |
| 复审 | **t4 attempt 2 verdict = `pass`**（5 项发现全部闭合） |

---

## 5. 本任务的自查与过程记录（如实保留）

### 5.1 本任务做了什么 / 没做什么

| 做（全部只读） | 没做 |
|---|---|
| 读 `harness.log` 取 token 行（token 不落盘） | **未发起任何模型调用** |
| `GET /?token=…` 换 `dsh-auth-*` cookie（内存） | **未重启宿主**（未启停任何进程） |
| `GET /api/agent-team`（200，只读） | **未修改** `mappings.json` / p0 / 旧账本 |
| `POST` 只读 action 探测（`overview`/`context`/`relation-read`/`loop-read`/伪造名） | **未修改** 任何交付文档以外的文件 |
| 进程 / 端口归属 / 命令行 / uptime 计数器只读查询 | **未打印、未落盘 token** |
| 源码只读检索（定位 `不支持的操作` 的行号） | **未写** 真实仓库任何文件 |

### 5.2 两处需要更正的过程记录（保留以备复审追溯）

| # | 我一度得出的结论 | 证据 | 更正后 |
|---|---|---|---|
| C-1 | 「宿主在 21:09:55 / 21:10:20 重启过 ⇒ 新路由可能已上线」 | 仅凭 `Get-Process` 的 StartTime | **撤回**。端口 43129 的 OwningProcess = **909248 @13:44:29**（宿主）；21:09/21:14/21:16/21:17 的进程是并发会话的**测试运行**与 Electron 子进程；`harness.log` uptime 计数器自 13:44 单调递增未归零 ⇒ 宿主**从未重启** |
| C-2 | 「`relation-read` 返回 `INVALID_JSON` ⇒ 宿主用的是新代码但 body 解析有问题」 | `curl -b <jar>` 的响应 | **撤回**。该 400 是**我方探针的 cookie 解析缺陷**（cookie 未真正带上 ⇒ `readBody` 拿不到 body）；改用 t3/t4 的 node `fetch` 传输后，控制 action 200、新 action 返回**「不支持的操作」** |

> 教训（与 Captain 写入长期记忆的口径一致）：**进程级判断必须以「端口的 OwningProcess」为准**，
> 不能以 `Get-Process` 全表的 StartTime 推断；**认证失败先怀疑自己的传输层**，再怀疑宿主。

### 5.3 证据文件

| 文件 | 作用 |
|---|---|
| `tools/p4/p4-t5-probe.mjs` | 只读探针 v1（node fetch 传输；控制 action + 新 action + 伪造 action 名对照）—— **零模型调用** |
| `tools/p4/p4-t5-probe2.mjs` | 只读探针 v2（紧凑版，输出用于本文件 §1 阻断①的实测表）—— **零模型调用** |

---

## 6. 遗留清单（交接给下一批次）

| # | 遗留项 | 归属 | 状态 |
|---|---|---|---|
| L-1 | **宿主 HTTP 层新路由验收**（§2 的 A/B/C 三组） | 本批之外 | 待**用户授权重启** |
| L-2 | **宿主守卫语义修正**（`p0-store.py:415` 的 `registry_id` 语义，修复方向 ②） | **宿主侧**，非本批引入 | 待**后续批次授权**；修正前 12 个 mission 全 `unregistered` |
| L-3 | **D-3 的 1 次真实模型调用额度** | 授权有效 | **完整未动用**；使用条件见 §3.2（依赖 L-1 与 L-2） |
| L-4 | `projects/workbench-v10/data/relations.sqlite3`（118784 B / 0 行） | 本地产物，gitignore 覆盖 | **不删除**（Captain 停手指令期间不碰；删除与否应由用户决定）。B-2 修复后宿主新路由**不会**再触碰它 |
| L-5 | 若希望关联库彻底落在版本库之外 | 需新增宿主配置项 | 未做；`createReadOnlyStore` 的 `relationDbPath`/`loopDbPath` 已预留为可注入参数，改动面很小 |

### L-4 的精确口径（Captain 21:40 补充 · qa-tester-m3 观察后核定）

qa-tester-m3 观察到 `CreationTime=20:37:21` 而 `LastWriteTime=20:45:05` ⇒ **创建后 mtime 仍被更新过**。
Captain 于 21:40 独立只读复核（`file:…?mode=ro&immutable=1`）：

```
CreationTime   = 2026-11-24 20:37:21.346
LastWriteTime = 2026-11-24 20:45:05.239
Length        = 118784
sha256        = b71a892619a461e705e7a4759df157d45571b796f4040479135979d810e3419c
--- 行数逐表（只读）---
  assignment      rows=0
  attempt         rows=0
  mission_task    rows=0
  plan_reference  rows=0
  review          rows=0
  submission      rows=0
  user_version = 1
```

⇒ **口径应分作两句**（不要合成一句，避免被误读为「数据被改动过」）：

1. **「自创建起 6 张表始终 0 行」** —— **数据层面从未写入任何行**；
2. **「mtime 会因 schema 创建 / WAL checkpoint 活动而前移」** —— **文件字节层面**，
   但该 mtime（20:45:05）**早于 B-2 修复完成时间**，且 sha `b71a8926…` **与修复前完全一致**
   ⇒ **B-2 修复后至今，对该文件的写入为零**。

⇒ 定性不变：**本批新建的、gitignore 覆盖的、可重建的本地产物；不是阶段二数据；无「损伤」可言。**

---

## 7. 结论

**本批未执行真实闭环。** 三条阻断原因各自有据且相互独立（§1）：
宿主静态 ESM 无热重载 ⇒ 新路由需重启才生效；用户 20:33 裁定本批不重启；
p0 `registry_id` 守卫 ⇒ 12 个 mission 全 `unregistered`（宿主侧语义缺陷，非本批引入）。

**本批真实模型调用次数 = 0，D-3 的 1 次额度完整未动用，宿主未重启，真实仓库零写入。**

本批实际达成：① 宿主既有能力的真机验证（t3）；② 只读接线的模块层验证与本批缺陷修复（t2）；
③ 身份迁移 D-1 生效（t1）；④ 独立复审放行（t4，verdict = `pass`）；
⑤ **本文件**交付的「重启后验收清单」与「D-3 额度交接说明」，供下一批次直接执行。

**宿主 HTTP 层新路由仍处未验证状态** —— 不得表述为「宿主已接线完成」。

---

*交付：`tools/workbench-v11/artifacts/P4-005-real-closed-loop.md`（t5 / attempt 1 / eng-dev）*
