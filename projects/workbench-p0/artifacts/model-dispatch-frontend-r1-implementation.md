# MODEL-003 R1 — 模型分派前端候选实现（窄返修）

- 任务：`MODEL-003`（workbench-p0）
- 轮次：R1（承接独立独审 REJECT/blocked，`reports/model-003-review.md` @2026-11-20T14:40:46）
- 复审人：`7fdf6822-221b-4b67-bf1a-5c89949371f7`（原独立 Reviewer，需出 r1 probe 复审）
- 作者会话：`4349ba0a-416d-4885-a57e-8735958388cf`（assignee 标签 `MODEL-003-frontend-worker-session-a69e4ca1`）
- 路线：localhost / MiniMax-M3，**无 fallback**，未切模型，未使用子代理

> **证据归属声明（重要）**
> 本报告 §9 中标注为「Reviewer 原探针的 r1 副本」的两份探针，其**脚本来源**是独立 Reviewer 的原始脚本，但**执行者是作者本人**——作者复制脚本、仅改写输出路径后自行运行。这属于**作者自检**，**不等于独立复审**。
> 脚本来源独立 ≠ 执行独立。本轮 R1 的**独立复审尚待原 Reviewer（`7fdf6822-221b-4b67-bf1a-5c89949371f7`）出具新的独立 r1 probe**；本报告的一切结论在该复审完成前均为**作者自述**，不构成独立结论。
> v1 的 REJECT 结论与 `reports/model-003-review*` 原始证据**未做任何改动**。

---

## 0. 归因声明（依 Lead 与根的更正）

A（`p0-read` 缺 `workspaceId`）与 B（prepare/confirm 复用同一 `requestId`）**是 brief 的技术指导错误**，不是本实现的忠实复刻错误。

- brief v1.2 顶部更正已写明：§3.1 `p0-read` 必须传 `workspaceId`；§3.4 confirm 必须使用**独立** `requestId`。
- Lead 与根已认领指导责任；根已撤销先前"同 ID"的重复指导。
- 本实现按**真实后端合同**（`src/p0-api.js:57`、`src/model-dispatch-store.js:34,44`）实现，未为迁就 UI 改动任何后端文件。
- 本报告不复述上游免责，仅记录**实现事实与证据**。

---

## 1. 两个阻断缺陷的修复与真实接缝证据（作者自检，尚待独立复审）

### 1.1 A：`p0-read` 携带 `workspaceId`

真实规则在 `src/p0-api.js:57`：`body.workspaceId` 必须是非空字符串（≤200 字符），否则 400 `INVALID_FIELD`（`fields:[{path:'/workspaceId'}]`）。

修复后 UI 实际发送的 p0-read 请求体（**由作者运行复制的 Reviewer contract probe 脚本、在真实代码上捕获——属作者自检，尚待独立复审**）：

```
p0_read_body_keys: action, contractVersion, missionIdentity, workspaceId, workspaceKey
```

真实 `p0-api.js` 对该体的判定（同上，作者运行复制的 Reviewer probe 脚本所得 `ui_read_body_on_real_p0`）：

```json
{"status":200,"ok":true,"code":null}
```

→ **被真实 p0-api 接受**。同时该复制的 Reviewer probe 用"缺 `workspaceId` 的旧体"再次验证真实 API 仍然拒绝（`p0_read_candidate_body_rejected: true`），证明原缺陷真实存在、且已被修掉。

> 归属说明：以上数字来自**作者运行复制的 Reviewer probe 脚本**（脚本来源独立，执行者为作者），**尚待独立复审**。此外，作者自建的实时捕获接缝探针（§9.1 E 段）**不依赖 Reviewer 脚本**、得出同一结论——该探针的捕获体直接取自真实 `src/client.js` 的实时 vm 运行；但它同样是**作者自检**，不构成独立复审证据。

### 1.2 B：prepare 与 confirm 各自独立 `requestId`

真实 store 幂等键为 `(requestId, fingerprint)`（`src/model-dispatch-store.js:34,44`）：**同一 `requestId` 配不同载荷 ⇒ 409 `REQUEST_ID_CONFLICT`**。因此 prepare 与 confirm 必须各持自己的 UUID。

修复后（**作者运行复制的 Reviewer contract probe 脚本所得——属作者自检，尚待独立复审**）：

```
prepare_body_keys: action, choice, expectedTaskVersionToken, requestId, rootSessionId, taskRef, workspaceId
confirm_body_keys: action, confirmed, previewHash, previewId, requestId
taskRef_keys: missionGeneration, missionId, taskEntityId, taskGeneration, taskId, workspaceId, workspaceKey
confirm_requestId_equals_prepare: False
ui_prepare_on_real_api: {"ok":true,"status":null,"code":null}
```

→ prepare 恰为白名单 **7 键**，confirm 恰为 **5 键**，taskRef 恰为 **7 键**；confirm 的 `requestId` **不同于** prepare。

自建真实接缝探针（`model-dispatch-frontend-r1-probe-contract.mjs`，直接 `import` 真实 `src/p0-api.js` / `src/model-dispatch-store.js` / `src/model-dispatch-api.js` / `src/model-dispatch-adapter.js`）**14 项断言全部通过**：

| 断言 | 结果 |
|---|---|
| A1 UI 的 p0-read 体被真实 `p0-api` 接受（200） | ✅ |
| A2 缺 `workspaceId` 的体被真实 `p0-api` 拒绝（400 INVALID_FIELD） | ✅ |
| B1 真实 API 接受 UI 的 7 键 prepare 体 | ✅ |
| B2 prepare 与 confirm 的 `requestId` 不同 | ✅ |
| B3 真实 API 接受 confirm 体（**非** `REQUEST_ID_CONFLICT`） | ✅ |
| B4 真实 API 只创建 **1** 个 dispatch / 1 个 child | ✅ |
| B5 accepted 仍无本次请求模型证据（`hostRequestModel=null`、`verificationStatus=unavailable`） | ✅ |
| C1 同 ID、同字节 confirm 重试 ⇒ 幂等，同一 dispatch，无二次创建 | ✅ |
| C2 **复用 prepare 的 id 做 confirm ⇒ 真实 409 `REQUEST_ID_CONFLICT`**（证明 v1 缺陷真实） | ✅ |
| D1 UI 形状的 prepare+confirm 在真实 API 上成功且仅 1 次 dispatch | ✅ |
| E1 **实时捕获**的 p0-read 体被真实 `p0-api` 接受（`p0_read_candidate_body_rejected=false`） | ✅ |
| E2 **实时捕获**的 prepare 体被真实 dispatch API 接受 | ✅ |
| E3 **实时捕获**的 confirm 体使用自己的 id（≠ prepare 的 id） | ✅ |
| E4 **实时捕获**的 confirm 体被真实 dispatch API 接受（`ui_shaped_confirm_code=null`） | ✅ |

**重试语义**：每一步首次使用独立 UUID；**该步**的重试沿用**该步自己的** id 与**逐字节相同**的载荷。新的 confirm 意图 ⇒ 新的 confirm id。绝不重建载荷。

---

## 2. P1：未决句柄跨任务/模型/根/工作区/视图重挂保留且可恢复

### 2.1 句柄提升到工作台作用域，按可信主体分区

新增模块级（工作台作用域）操作仓库 `MODEL_OPERATION_STORE`（`src/client.js`），键为**可信主体**：

```
subjectKey = workspaceId | rootSessionId | taskId
```

- 句柄存于 React 之外 ⇒ **视图切换、工作区切换、根会话切换、组件重挂都不会丢失**。
- 已移除原来 `key={workspaceId:rootId}` 造成的强制重挂（重挂本身不是问题，问题是句柄在组件内）。
- 恢复入口：进入页面即自动重挂未决句柄，并显示「同 ID 原载荷重试」「查询分派状态」「显式放弃未决请求」三个明确动作。

### 2.2 绝不静默 `setPending(null)`

- 组件内不再有任何"换模型/换任务/换任务组"路径调用 `setPending(null)` 丢弃未决句柄。
- `pickRoute()` 在存在未决操作时**拒绝**更换模型并明示原因：「存在未决请求，必须先同 ID 重试或查询分派状态；不能静默更换模型。」
- 路由按钮、任务选择器、任务组选择器在未决期间 `disabled`。

### 2.3 localStorage 边界（仅必要 ID，绝不持久化业务正文）

持久化白名单（`MODEL_PERSISTED_KEYS`）：`action`、`requestId`、`previewId`、`previewHash`、`dispatchId`、`taskId`、`workspaceId`、`rootSessionId`、`createdAt`、`body`。

- `body` 是重试所需的**原载荷**（只含 ID 与显式 choice），**不含**任何冻结正文。
- 冻结正文 `promptText` / `promptHash` **绝不写入** localStorage（R1-C3 断言：存储内容不含 `你是本任务执行Worker`，且无 `promptText`/`promptHash` 键）。
- 存储键带主体前缀：`dsh-agent-team.model-dispatch.op.<workspaceId>|<rootSessionId>|<taskId>`。

### 2.4 存储身份不是授权

恢复时逐项校验主体的 `workspaceId` / `rootSessionId` / `taskId` 与当前主体**完全一致**，不一致即拒绝采用（R1-C4 断言：属于另一任务的句柄不会被当作本主体的未决操作展示）。

### 2.5 原载荷不可得时只允许查状态，禁止重建

若重载后只剩句柄而无原载荷：界面明示「存在未决请求，但原载荷已不可得：**只能查询分派状态，不能重建请求冒充原意图**」。此时不提供重试按钮，**绝不**用新 id 或新载荷重建。

---

## 3. 预览与 `targetBinding.taskRef` / 当前选择绑定

- 客户端在 prepare 时记录**自己发出的** `taskRef`（`preparedTaskRefRef`）。
- 预览冻结后，比较三方：客户端发出的 taskRef ↔ 当前身份的 taskRef ↔ 服务端回显的 `targetBinding.taskRef`。
  - 服务端回显**缺失或为空** ⇒ 回显不含信息，以客户端自身绑定为准（不误判为过期）。
  - 服务端回显**存在且不同** ⇒ 判定过期。
  - 当前身份与发送时**不一致**（重读后任务版本变化）⇒ 判定过期。
  - 根会话变化 ⇒ 判定过期。
- 判定过期 ⇒ `previewStale=true`、清空确认勾选、**确认按钮禁用**、明示「绑定已变化（任务或根会话），请重新 prepare；旧预览已失效。」
- `loadSource()` 现在**先重读 `p0-read`** 再读 `task-source`，使身份刷新来自服务端而非本地缓存。

---

## 4. 异步请求代际与同步 in-flight guard

- `generation` 计数器：每次 prepare/confirm/status 自增；响应回来时若代际已变 ⇒ **丢弃该响应**，不覆盖较新的状态（避免晚响应覆盖）。
- `inflight` ref：`prepare` / `confirm` / `status` 各有同步闩，双击在同一 tick 内只发出**一次**请求（R1-F 断言：`confirmCalls === 1`）。

---

## 5. P2：任务组（mission）选择

- 所有 mission 都可选，渲染下拉（含 `identityStatus`）。
- 默认优先选**已登记**的 mission；首个未登记 mission **不再挡住**其他已登记 mission（R1-E 断言：注册的第二组可用，界面不出现 `TASK_BINDING_UNAVAILABLE`）。
- 身份**严格来自服务端读取**，前端不手填 identity。

## 6. P3：根会话可核对 + 防重复确认

- 页面展示当前 `rootSessionId` 与全部可选根会话 id，并说明更换路径（Agent 页）。
- 确认按钮在 `busy`、未勾选、预览过期、存在未决操作时禁用；提交路径另有同步闩。

---

## 7. 显式继承（explicit-only）读法

界面对"继承父/主模型"给出**只读可读预览**（满足 AC「显式继承可读预览」的措辞）：

- 文案：「继承父/主模型：本期不可用（explicit-only，服务端 400 CHOICE_REQUIRED）。本页不发送 inherit，不回落父会话模型，也不静默换模。」
- **本页不发送 `inherit`**（所有请求体的序列化结果都不含 `inherit`；Reviewer A2 断言仍通过）。
- **无 fallback**：不回落、不自动升级、不静默换模；服务端拒绝原因原样显示。
- 选择结果、宿主请求模型、供应商执行三者**分离展示**：
  - 所选模型（explicit）：来自 `selectionResolved` / `expected`；
  - 宿主请求模型：`hostRequestModel=null` ⇒「尚无本次请求模型证据（hostRequestModel=null）」；
  - 供应商实际执行：`supplierExecution=unknown` ⇒「供应商实际执行：未知」。

## 8. 四个能力门（分别展示，不互相推导）

1. **候选实现独审**：本页为候选前端实现，尚未获得独立审核结论。
2. **真实运行创建接收**：尚未验收；真实 owner、真实目录、真实 child 请求均未验证。
3. **本次请求模型证据**：尚无（`hostRequestModel=null`，`verificationStatus=unavailable`）。
4. **供应商实际执行证明**：未知（`supplierExecution=unknown`）。

---

## 9. 真实 API 接缝测试（作者自检，尚待独立复审）

| 探针 | 作用 | 执行者 | 结果 |
|---|---|---|---|
| `model-dispatch-frontend-r1-probe-contract.mjs`（**作者自建**） | 直接 import 真实 p0-api / store / dispatch-api / adapter；并**从真实 `src/client.js` 的实时 vm 运行中捕获它实际发出的字节**，再把这些字节喂回真实后端 | **作者** | **14/14 通过** |
| `model-dispatch-frontend-r1-reviewer-probe-contract.mjs`（**Reviewer 原脚本的 r1 副本**） | 在真实后端上验证 UI 载荷 | **作者**（复制脚本自行运行，属**作者自检**，非独立复审） | 通过；捕获 UI 体为 5/7/5 键，`confirm_requestId_equals_prepare=false`，`ui_read_body_on_real_p0 = {status:200, ok:true}` |
| `model-dispatch-frontend-r1-reviewer-probe-ui.mjs`（**Reviewer 原脚本的 r1 副本**） | 23 项对抗式 UI 断言 | **作者**（同上，属**作者自检**，非独立复审） | 16 项仍通过；**7 项缺陷存在型断言按预期翻红**（见 §10） |

副本仅改写输出路径到本作者前缀，**Reviewer 原脚本与其输出文件（`reports/model-003-review-*`）未被改写或覆盖**。

> **再次强调归属**：上表后两行的脚本**来源**独立（Reviewer 所写），但**运行者是作者**。因此这两行是**作者自检（self-check）**，**不能**作为独立复审证据；本轮 R1 的独立复审**尚待**原 Reviewer `7fdf6822-221b-4b67-bf1a-5c89949371f7` 出具新的独立 r1 probe。第一行（作者自建探针）不依赖 Reviewer 脚本，其证据力仅取决于探针本身可复算。

### 9.1 Reviewer 复验口径的直接回答

Reviewer 在 REJECT 反馈中写明返修后的复验期望为：

> 「contract 应 `p0_read_candidate_body_rejected=false` 且 `ui_shaped_confirm_code` 非 409；ui probe D1/D3/D4/E1/E2/D5/D6 转绿」

自建接缝探针的 **E 段（实时捕获）** 直接给出这两个键的当前值：

```json
"p0_read_candidate_body_rejected": false,
"live_ui_shaped_confirm_code": null
```

（v1 分别为 `true` 与 `"REQUEST_ID_CONFLICT"`。）

E 段的完整捕获（**来自真实 `src/client.js` 的实时 vm 运行，非手写形状**）：

| 项 | 捕获值 |
|---|---|
| `p0_read_body` | `{action:'p0-read', contractVersion:1, workspaceId:'fixture-root', workspaceKey:null, missionIdentity:null}` |
| `p0_read_body_keys` | `action, contractVersion, missionIdentity, workspaceId, workspaceKey` |
| `p0_read_on_real_p0` | **`{"status":200,"ok":true,"code":null}`**（真实 `src/p0-api.js` 接受） |
| `task_source_body_keys` | `action, rootSessionId, taskRef, workspaceId`（4 键） |
| `prepare_body_keys` | `action, choice, expectedTaskVersionToken, requestId, rootSessionId, taskRef, workspaceId`（**7 键**） |
| `confirm_body_keys` | `action, confirmed, previewHash, previewId, requestId`（**5 键**） |
| `prepare_requestId_equals_confirm_requestId` | **false** |
| `ui_shaped_prepare_on_real_api` | **`{"ok":true}`** |
| `ui_shaped_confirm_code` | **null**（被真实 API 接受，不再 409） |
| `dispatch_calls` | **1**（恰好一次真实创建） |

> 说明：Reviewer 原 contract probe 脚本第 39 行把"候选请求体"**硬编码**为 v1 形状（无 `workspaceId`），第 213 行把 confirm 的 `requestId` **硬编码**为 prepare 的 id。因此**作者运行该副本**时，它的 `p0_read_candidate_body_rejected` 与 `ui_shaped_confirm_code` 两键在 R1 下仍会显示 v1 的结果——它们测的是**探针脚本自己写死的旧形状**，不是当前实现所发出的请求。该副本中真正捕获**实时** UI 载荷的部分（第 186–199 行）显示 R1 已修复。
>
> 上表 E 段的数字**不依赖** Reviewer 脚本：它由作者自建探针**实时运行真实 `src/client.js`** 捕获后喂回真实后端得出，属**作者自检**，**尚待独立复审**。

### 9.2 关于 ui probe "D1/D3/D4/E1/E2/D5/D6 转绿"

Reviewer 在其原 probe 脚本中把上述 7 项写作**缺陷存在型断言**（布尔值在缺陷存在时为真）。Reviewer 的报告表格（第 96–110 行）把它们逐项标注为「**缺陷**」并注明 v1 下「**成立**」；Reviewer 的复验口径「转绿」指的是**这些缺陷不再成立**，而其探针的布尔极性在缺陷被修好时恰好输出 false/红。

因此在 Reviewer 出具的**独立新 r1 probe** 中，这 7 项应以**正向安全断言**复核（即"句柄仍在 / 预览已失效 / 确认被禁用 / 选择器存在 / 已登记任务组可用"为真）。本文档 §10 给出逐项映射，R1 自建套件以**正向断言**覆盖同一批场景（下表"结果"列均为**作者自检**，尚待独立复审）：

| Reviewer 项 | 缺陷（v1 成立） | R1 安全行为 | R1 正向断言 |
|---|---|---|---|
| D1 | 换模型时未决句柄**消失** | 句柄**保留**，换模型被拒绝并明示原因 | R1-C、R1-C2 |
| D3 | 换任务时未决句柄**消失** | 句柄**保留**，换任务被拒绝 | R1-C2 |
| D4 | 重挂后**无任何未决提示** | 重挂后**提示与入口仍在** | R1-C |
| E1 | 重读后旧 preview **仍可 confirm** | 旧 preview **失效** | R1-D |
| E2 | confirm **派发旧 preview** | confirm **被禁用**，不发请求 | R1-D |
| D5 | 只用 `missions[0]`，**无选择器** | **全部任务组可选** | R1-E、R1-E2 |
| D6 | 首个未登记任务组**禁用整页** | 已登记任务组**照常可用** | R1-E |

**未删除任何 Reviewer 或 v1 断言**；R1 是在 v1 之上**新增**用例（v1 的第 6 项断言因 brief 指导错误被更正为独立 id 语义，已在测试文件中注明原因）。

---

## 10. Reviewer 缺陷存在型断言的翻红映射（预期）

Reviewer 原 probe 的 D1、D3、D4、E1、E2、D5、D6 是**断言缺陷存在**的写法；修复后必然翻红。映射如下（左＝Reviewer 原断言，右＝R1 的**正向安全断言**）：

| Reviewer 原断言 | v1 断言的缺陷 | R1 实际行为 | R1 正向断言 |
|---|---|---|---|
| D1 | 换模型时**丢弃**未知结果句柄 | 句柄**保留**，且换模型被拒绝并明示原因 | R1-C、R1-C2 |
| D2 | 丢弃后可**再发一次**创建 | **拒绝**（未决未解决前不允许新 prepare） | R1-C2 |
| D3 | 换任务时**丢弃**未知结果句柄 | 句柄**保留**，换任务被拒绝 | R1-C2 |
| D4 | 重挂后**无未决提示** | 重挂后**提示与恢复入口仍在** | R1-C |
| E1 | 重读后旧预览**仍可确认** | 预览**失效**（`previewStale`） | R1-D |
| E2 | 确认**派发旧预览** | 确认**被禁用**，不发请求 | R1-D |
| I1 | 双击发出**两个**请求 | **只发一个**请求 | R1-F |
| D5 | 只用 `missions[0]`，无任务组选择器 | **全部任务组可选** | R1-E、R1-E2 |
| D6 | 首个未登记任务组**禁用整个视图** | 已登记任务组**照常可用** | R1-E |

Reviewer 原 probe 中**未**断言缺陷的 A1–A4、B1、C1–C3、F、G、H 共 16 项，在**作者运行该 probe 脚本的 r1 副本**后仍全部通过（**属作者自检，尚待独立复审**）——说明返修没有引入回归。

---

## 11. 证据诚实性声明

| 项 | 状态 |
|---|---|
| `implementationReviewPassed` | **pending**（本次为候选实现复审，非独审通过） |
| `runtimeDispatchAccepted` | **未运行**（无真实 Host、无真实成员创建、无真实目录） |
| 真实 owner 证据 | **未知** |
| 真实 GUI 证据 | **未知** |
| 真实 child 请求证据 | **未知** |
| `hostRequestModel` | **null**（无本次请求模型证据） |
| `verificationStatus` | **unavailable** |
| `supplierExecution` | **unknown** |
| 付费探针 | **未使用** |
| VM/React-stub 测试 | **不是**真实 Host 验收；只是契约与行为的可重复证据 |
| 本报告全部探针/测试结论 | **作者自检（self-check）**——含作者运行的 Reviewer probe 副本；**尚待独立复审** |
| 本轮独立复审 | **待办**：由 `7fdf6822-221b-4b67-bf1a-5c89949371f7` 出具新的独立 r1 probe |

**没有**声称：已生效、verified、已证明、已接收即代表供应商按该模型执行。

---

## 12. 受保护文件零漂移

锚点的来源是 **Reviewer 在 v1 独审中独立重算过的 v1 交付态**（其报告第 29–33 行记录，37/37 OK）——这一锚点属**独立复审的既成事实**：

```
files_tracked: 37
protected_zero_drift: true
changed_authorized: src/client.js, lib/client.js, test/model-client.test.js
bundle_matches_source_transform: true
```

R1 后的哈希（**由作者侧工具 `model-dispatch-frontend-r1-drift-check.mjs` / `-hashes.mjs` 复算，属作者自检，尚待独立复审**）：

| 文件 | v1（**Reviewer 独立复算，既成事实**） | R1（**作者复算**） |
|---|---|---|
| `src/client.js` | `90DED4E0BC604AF8CE40A63E7F0083C55898A13149340D2CAE56127C6A6C1A6C` | `F9E81B284989842CDBEA73A77976BA9F6EEC5503F6B2490DA86AF7219D09A98D` |
| `lib/client.js` | `D56F94FC69A9DAE724DFE36C9F6E4291B8A735F04DB13980637ADE3D7C7C8996` | `407F653CEB2B57EF0F2D393E145FFB165F7FDA4166FC88D84AFF474650D1EBBA` |
| `test/model-client.test.js` | `8EDF52F22D4EB698DCA5B300CBCAE947971B1BC1FEDD16EB60520394016BFC59` | `B52BDF59161B6967E3B059E28448CDF3934F188AEBC9FA53036D195D3C7BD0FA` |

其余 **34 个受保护文件哈希逐字节未变**（含 `src/index.js`、`src/model-dispatch-{adapter,store,api}.js`、全部既有测试、`src/*.py`、5 个 JSON + `manifest.json`、`package.json`、`README.md`、`cordis.patch.yml`、`scripts/build.mjs`、`tasks.json`、Reviewer 的报告与探针、v1 产物）。

**后端未做任何迁就 UI 的改动。**

---

## 13. 测试矩阵（作者自检，尚待独立复审）

```
command: node --test test/model-client.test.js test/client.test.js test/p0-client.test.js test/manager-client.test.js test/console-navigation.test.js
tests 36 | pass 36 | fail 0 | skipped 0
exit_code=0
```

`test/model-client.test.js` 由 v1 的 17 项扩展到 **26 项**（新增 R1-A、R1-B、R1-C、R1-C2、R1-C3、R1-C4、R1-D、R1-E、R1-E2、R1-F、R1-F2）。**未删除任何 v1 断言**；v1 中被证实错误的第 6 项断言（"confirm reuses the prepare request id"）改为独立 id 语义并注明原因。

构建：`node scripts/build.mjs` 一次，`lib/client.js` 与源变换**逐字节相等**（`lib_equals_expected=true`）。

---

## 14. 产物清单（均为本作者 r1 前缀）

| 产物 | 内容 |
|---|---|
| `artifacts/model-dispatch-frontend-r1-implementation.md` | 本报告 |
| `artifacts/model-dispatch-frontend-r1-hashes.json` | 37 文件哈希 + 零漂移 + bundle 一致性 |
| `artifacts/model-dispatch-frontend-r1-tests-utf8.txt` | 测试矩阵原始输出 |
| `artifacts/model-dispatch-frontend-r1-probe-contract.mjs` / `-utf8.txt` | **作者自建**真实 API 接缝探针（14/14，含实时捕获 E 段）——作者自检 |
| `artifacts/model-dispatch-frontend-r1-reviewer-probe-contract.mjs` / `-utf8.txt` | Reviewer contract probe **脚本**的 r1 副本（仅改输出路径）——**作者运行，属作者自检，非独立复审** |
| `artifacts/model-dispatch-frontend-r1-reviewer-probe-ui.mjs` / `-utf8.txt` | Reviewer UI probe **脚本**的 r1 副本（仅改输出路径 + 场景容错）——**作者运行，属作者自检，非独立复审** |
| `artifacts/model-dispatch-frontend-r1-reviewer-probe-ui-diagnostic.mjs` | 定位用诊断副本（过程材料，已在定稿后删除） |
| `artifacts/model-dispatch-frontend-r1-drift-check.mjs` | 漂移校验（只读基线） |
| `artifacts/model-dispatch-frontend-r1-hashes.mjs` | 哈希产物生成器 |
| `artifacts/model-dispatch-frontend-r1-hash-tool.mjs` | 基线捕获工具 |
| `artifacts/model-dispatch-frontend-r1-diag.mjs` | 定位用诊断脚本（过程材料，已在定稿后删除） |
| `artifacts/model-dispatch-frontend-r1-recoverable-*.js` / `-baseline-hashes.json` | 返修前的可回滚副本（过程材料） |

---

## 15. 复审建议（给 `7fdf6822-221b-4b67-bf1a-5c89949371f7`）

本报告所有结论均为**作者自检**，请以**独立新 r1 probe** 复核，重点核验：

1. `p0-read` 体含 `workspaceId` 且被**真实** `p0-api.js` 接受（勿只 stub）。
2. prepare/confirm 的 `requestId` **独立**；同一步重试保持 id + 逐字节载荷；复用 prepare id 在**真实 store** 上确为 409。
3. 未决句柄在**视图切换 / 工作区切换 / 根会话切换 / 任务切换 / 组件重挂**后仍保留并可恢复；且不因存储身份而被误采信。
4. 预览绑定到 `targetBinding.taskRef` 与根会话，重读后身份变化 ⇒ 明确失效且不可确认。
5. 双击确认只产生一次请求；晚到响应不覆盖新状态。
6. 首个未登记任务组不挡已登记任务组；身份严格服务端来源，不可手填。
7. localStorage 只含必要 ID，**不含**冻结正文。

R1 §10 的 7 项（D1、D3、D4、E1、E2、D5、D6）在 Reviewer 原 probe 中为**缺陷存在型断言**，修复后**预期翻红**；请在新的独立 r1 probe 中以**正向安全断言**复核（即"句柄仍在 / 预览已失效 / 确认被禁用 / 选择器存在 / 已登记任务组可用"为真），并以 §9.2 与 §10 的映射表为准。

另请注意：Reviewer 原 contract probe **脚本**第 39 行把"候选请求体"硬编码为 v1 形状（无 `workspaceId`）、第 213 行把 confirm 的 `requestId` 硬编码为 prepare 的 id。若新的 r1 probe 沿用该写法，其 `p0_read_candidate_body_rejected` 与 `ui_shaped_confirm_code` 两键会继续反映**脚本写死的旧形状**而非当前实现所发出的请求；建议改为**捕获实现实时发出的请求体**（作者探针的 E 段即此法，见 §9.1）。
