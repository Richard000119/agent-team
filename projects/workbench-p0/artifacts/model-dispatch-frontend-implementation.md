# MODEL-003 模型分派前端实现报告（待独立审核）

日期：2026-11-20（Asia/Shanghai）。任务 `MODEL-003`「接入任务下发模型选择与生效状态前端」。assignee=`MODEL-003-frontend-worker-session-a69e4ca1`。状态：**已提交待独审（needs-review），未自审、未 approve**。

本文是**候选实现报告**，不是运行验收、不是上线声明、不是「已生效」证明。真实 owner / 真实 GUI / 真实 child request / 供应商执行 **全部 unknown**。

---

## 0. 唯一写路径与前后 hash

| 路径 | 写前 SHA256 | 写后 SHA256 |
|---|---|---|
| `plugin/dsh-agent-team/src/client.js` | `81D80858BFB345340DE523868301E194266B299161A2CF5CCFADC62DC7581362` | `90DED4E0BC604AF8CE40A63E7F0083C55898A13149340D2CAE56127C6A6C1A6C` |
| `plugin/dsh-agent-team/lib/client.js` | `57EAE57CA51F28DAF6E472EEAB8F28E6091ACD1EFD7DDDA4DBFEC180EAB81752` | `D56F94FC69A9DAE724DFE36C9F6E4291B8A735F04DB13980637ADE3D7C7C8996` |
| `plugin/dsh-agent-team/test/model-client.test.js` | 不存在（新增） | `8EDF52F22D4EB698DCA5B300CBCAE947971B1BC1FEDD16EB60520394016BFC59` |

`node scripts/build.mjs` **只执行一次**，exit 0。`lib/client.js` 与「src 变换 + wrapper」**逐字节相等**（独立复算 `bundle_matches_source_transform=true`）。

**受保护对象零漂移**（`artifacts/model-dispatch-frontend-hashes.json`，`protected_zero_drift=true`、`drift_count=0`）：

- 七候选六项：`src/model-dispatch-adapter.js` `DAE7AF23…`、`src/model-dispatch-store.js` `E6B53D16…`、`src/model-dispatch-api.js` `097D3A24…`、`test/model-dispatch.test.js` `978D2282…`、`test/model-dispatch-store.test.js` `7A190348…`、`test/model-dispatch-api.test.js` `E6ED19FD…` —— 全部不变。
- `src/index.js` `5970ED5085D018A89EDBD795F1F8D21935CFFA5D1476BBC20017D8C4C9AA842A` —— 不变。
- 五 JSON + `test/fixtures/p0-contract/manifest.json` `F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57`（2123 bytes）—— 全部不变。
- 既有测试 `test/p0-client.test.js`、`test/client.test.js`、`test/manager-client.test.js`、`test/console-navigation.test.js`、其余 `src/*.js`、`src/*.py`、`package.json`、`README.md`、`cordis.patch.yml`、`scripts/build.mjs` —— 全部不变。

可恢复副本：`artifacts/model-dispatch-frontend-recoverable-src-client.js`、`artifacts/model-dispatch-frontend-recoverable-lib-client.js`（写前逐字节副本）。

---

## 1. 改了什么 / 为什么

`src/client.js` 新增一个**独立顶层视图** `ModelDispatch`，作为工作台第四个模式「模型分派」，与既有「管理总览 / 当前项目 / P0项目准备」并列；P0 页面与旧 command / agent-message / context-save 控制面**零改动、零调用**。

新增构件：

1. `MODEL_API = '/api/agent-team/model-dispatch'` —— **唯一**模型分派 exact 路由；不复用 `/api/agent-team` 的任何 mutation。
2. `modelApi(body, signal)` —— 只 POST 该路由。失败保留服务端 `code`（白名单外一律归一为 `DISPATCH_UNAVAILABLE`），**不把错误改写成成功、不静默重试、不换模型**。
3. `MODEL_ERROR_CODES` / `MODEL_ERROR_TEXT` —— 错误码与中文安全原因对照表；不含任何绕过入口。
4. `MODEL_CSS` —— 视图样式。
5. `ModelDispatch` 组件 —— 五段式只读/受控流程：① 绑定与父会话 ② 模型选择（仅 explicit）③ 准备与冻结预览 ④ 确认 ⑤ 结果与四门。

**路由来源**：`src/index.js:127-150` 已注册的 exact POST 路由。**服务端 503 `DISPATCH_DISABLED` 是正常安全态**：页面显示 code 与禁用原因、无「强制开启」入口、无模型列表。

---

## 2. 真实 API 字段（以 `src/model-dispatch-api.js` 白名单为准，独立核对）

**未照抄 brief 的键数表述**；本实现按 `src/model-dispatch-api.js:2` 的 `fields` 白名单逐字段核对：

```js
const fields={
  catalog:['workspaceId','rootSessionId'],
  'task-source':['workspaceId','rootSessionId','taskRef'],
  prepare:['workspaceId','rootSessionId','taskRef','expectedTaskVersionToken','choice','requestId'],
  confirm:['previewId','previewHash','requestId','confirmed'],
  status:['dispatchId']
}
```

| action | 前端实际发送的键集合 | 键数 |
|---|---|---|
| `catalog` | `action, workspaceId, rootSessionId` | 3 |
| `task-source` | `action, workspaceId, rootSessionId, taskRef` | 4 |
| `prepare` | `action, workspaceId, rootSessionId, taskRef, expectedTaskVersionToken, choice, requestId` | **7** |
| `confirm` | `action, previewId, previewHash, requestId, confirmed` | **5** |
| `status` | `action, dispatchId` | 2 |

`prepare` = **7 键**（action + 6 字段），与项目指挥更正的 v1.1 一致。**未**发送 `contractVersion`、`confirmed`、`prompt`、`promptHash`、`selection` 或任何白名单外字段；白名单外字段会被服务端 400 `UNKNOWN_FIELD` 拒绝。

**`taskRef` 精确 7 键**（全部来自服务端 `p0-read`，前端不编造路径/slug/会话）：

```js
{ workspaceId, workspaceKey, missionId, missionGeneration, taskEntityId, taskGeneration, taskId }
```

来源链：`POST /api/agent-team {action:'p0-read', contractVersion:1, workspaceKey:null, missionIdentity:null}` → `data.binding.workspaceKey`、`missions[].missionIdentity{missionId,generation}`、`missions[].taskIdentities[{rawTaskId,entityId,generation,identityStatus}]`。

**缺绑定安全禁用**：`binding` 缺失、`missionIdentity` 缺失、`mission.identityStatus !== 'registered'`、或该任务 `taskIdentities[].identityStatus !== 'registered'` / `entityId` 为空 → `taskRef = null`，「读取任务来源」「准备冻结预览」按钮 disabled，页面显示 `TASK_BINDING_UNAVAILABLE` 与具体原因，**不发任何 prepare 请求**。

---

## 3. 显式继承措辞的裁决落地（总指挥已裁决）

**裁决**：已审 MODEL-001 为 explicit-only 优先，**不发送 `inherit`**；旧 AC 的「显式继承可读预览」措辞，**只以只读展示「继承不可用 + 服务端拒绝原因」满足**，不实现继承、不实现 fallback。

本实现的落地（可核对文案）：

- 视图常驻文案：`继承父/主模型：本期不可用（explicit-only，服务端 400 CHOICE_REQUIRED）。本页不发送 inherit，不回落父会话模型，也不静默换模。`
- `choice.mode` 恒为 `'explicit'`；代码中**不存在** `'inherit'` 字面量、不存在 `mode:'inherit'` 分支。
- 服务端拒绝原因原样展示：`MODEL_ERROR_TEXT.CHOICE_REQUIRED = '必须显式选择一个可用模型；本期不支持继承父/主模型，也不回落默认模型。'`
- 预览区独立一行写明「不继承父/主模型」。

**未改账本**（不手改 `tasks.json`、不改 AC 措辞）；该解释已在本报告第 6 节按 AC 逐条映射。

---

## 4. 三层分离与错误处置

### 4.1 selected / hostRequestModel / supplier 三层分离

结果区是**三个并列格子**，互不替代、互不推导：

| 层 | 取值来源 | 当前展示 |
|---|---|---|
| **所选模型（explicit）** | `preview.selectionResolved` / `dispatch.expected` / 前端 `selectedRoute` | `localhost / MiniMax-M3`（含 effort） |
| **宿主请求模型** | `dispatch.hostRequestModel` | **恒为 `null`** → 显示 `尚无本次请求模型证据（hostRequestModel=null）` |
| **供应商执行** | `dispatch.supplierExecution` | `unknown` → 显示 `供应商实际执行：未知` |

`verificationStatus` 单独一行显示 `unavailable`。测试断言 UI 文本中**不出现** `verified` / `已生效` / `已证明`。`expectedModel`、父会话 lastUsed、`asOfSeq` 一律不作为本次请求证据。

### 4.2 候选 = allowlist ∩ 运行目录（精确 route）

候选按钮**只从 `catalog.allowedRoutes` 渲染**（服务端 `intersectRoutes(groups, allowedRoutes)` 的结果，即显式 allowlist 与运行动态目录的交集），**不从 `catalog.groups` 原始目录渲染**，因此目录里存在但未列入 allowlist 的模型不可选。allowlist 与目录交集为空 → 显示「允许清单与运行目录的交集为空，没有可选模型；请勿手填模型 ID」，且无任何手填模型 ID 的输入框。

`effort` 只在所选 route 带 `reasoning.efforts` 时出现；该路由无 efforts 时**不携带** `reasoningEffort` 字段。换 model → `effort` 清空并重置预览/勾选/待决请求。

### 4.3 冻结正文预览 + 显式勾选确认

- 预览展示 `promptText` **全文**（含 CRLF / 中文 / `|`）在可展开 `<pre>` 中逐字可读（测试断言 DOM 文本与 `promptText` **完全相等**）。
- 可见冻结标识：`previewId / previewHash / revision / taskVersionToken / templateVersion / templateHash / promptHash / catalogHash / expiresAt / selectionSource / selectionResolved`，以及 `sourceEvidence`（`bindingRevision`、`schema`、逐个来源 hash）与 `targetBinding`。
- 「我已逐字核对冻结正文，确认真实创建一个成员并下发」复选框**必须勾选**，「确认创建并下发」才解除 disabled。
- 确认文案明确「真实创建一个成员并下发此冻结正文」。
- 客户端**不接受也不发送**正文或正文哈希（服务端自行构造并冻结）。

### 4.4 unknown 恢复：同 ID / 原 body 逐字节

- **prepare 传输异常**（无 HTTP status）：`pending` 保存**原始 body 对象**；「同 ID 原载荷重试」重发 `clone(pending)`，`JSON.stringify` 与首次**完全相等**（同一 `requestId`、同一 `taskRef`、同一 `choice`）。不会换模型、不会重新生成 ID。
- **confirm 传输异常**：同样保留原 body；同 ID 重试。
- 错误码原样展示（`SOURCE_OR_TEMPLATE_CHANGED`、`REQUEST_ID_CONFLICT` 等）；传输失败明确显示「请求结果未知」并保留 requestId 与原载荷。
- **旧输入/预览/选择不得悄悄丢弃**：任务切换、模型切换、来源重读均显式重置相关状态并保留其余状态；`prepare` 失败时 `preview` 仅在服务端明确 409 `SOURCE_OR_TEMPLATE_CHANGED` 时被标记过期并清空，其余错误**保留既有预览**。unknown 状态下 confirm 被禁用以免产生第二次创建请求。

### 4.5 409 两码保守处置

| 码 | 处置 |
|---|---|
| `SOURCE_OR_TEMPLATE_CHANGED` | 预览标**过期**、清空 preview 与勾选、confirm 禁用、要求重新 prepare；不自动重建 |
| `PENDING_DISPATCH_EXISTS` | 显示服务端返回的既有 `dispatchId`；**不**自动再发 confirm（`confirmCalls` 保持 1） |

`REQUEST_ID_CONFLICT` / `PREVIEW_HASH_MISMATCH` / `PREVIEW_NOT_FOUND` 等按原样展示，不做自动修复或自动重试。

### 4.6 控制零调用

请求 URL 只可能为 `/api/agent-team`（仅 `p0-read`）与 `/api/agent-team/model-dispatch`。测试用 `sessions` / `remote` / `subagents` 陷阱对象计数：**全部路径（含失败与重试路径）计数 = 0**。请求体中不存在 `command` / `agent-message` / `context-save` / `selectModel`。

---

## 5. AC 逐条映射

账本 AC：`已配置可用模型选择和显式继承可读预览；真实调用受控分派；所选及hostRequestModel分离；错误不静默fallback`

| AC 分句 | 实现 | 证据 |
|---|---|---|
| 已配置可用模型选择 | 候选只来自服务端 `allowedRoutes`（allowlist ∩ 运行目录）；可按 provider 分组选择 | 测试 3、4 |
| 显式继承可读预览 | **只读展示**继承不可用 + 服务端拒绝原因 + 预览写明不继承父/主模型；**不发送 inherit**（总指挥裁决） | 第 3 节；测试 1 |
| 真实调用受控分派 | 只经 exact POST `/api/agent-team/model-dispatch`；两阶段 prepare→显式勾选→confirm；服务端再核验来源/模板/目录/权限 | 测试 4、5、6、12 |
| 所选及 hostRequestModel 分离 | 三层并列：所选 / `hostRequestModel=null` / `supplierExecution=unknown`；`verificationStatus=unavailable` | 测试 7 |
| 错误不静默 fallback | 错误码原样展示、无自动重试/换模/继承；unknown 保留原 ID 与原 body | 测试 8、9、10、11 |

---

## 6. 测试与命令（真实记录）

```
# 在 plugin/dsh-agent-team 下
node scripts/build.mjs
# exit 0，仅执行一次

node --test test/model-client.test.js test/client.test.js test/p0-client.test.js test/manager-client.test.js test/console-navigation.test.js
# exit 0，tests 25 / pass 25 / fail 0 / skipped 0
```

完整输出见 `artifacts/model-dispatch-frontend-tests-utf8.txt`（UTF-8 无 BOM）。新增 `test/model-client.test.js` 共 15 个 test：

1. 初始态：选择为空、confirm disabled、继承不可用文案可见
2. catalog 503 `DISPATCH_DISABLED`：code + 原因、无强制开启、无模型
3. catalog ready：provider 分组、effort 仅在有 efforts 时出现、换 model 清空 effort
4. prepare 请求体键集合**恰好 7 键**、`choice.mode='explicit'`、无 inherit/prompt/promptHash/contractVersion/confirmed/selection；**taskRef 7 键**全部来自 p0-read
5. 冻结正文全文（含 CRLF/中文/`|`）逐字可见 + 全部冻结标识可见
6. 勾选前 confirm disabled；confirm body 5 键；**requestId 与 prepare 相同**
7. accepted：childId、已接收尚无本次请求模型证据、`hostRequestModel=null`、`verificationStatus=unavailable`、供应商 unknown；断言不出现 verified/已生效/已证明
8. prepare 网络异常：保留 payload/requestId，同 ID 重试 body 逐字节相等
9. confirm unknown：保留 dispatchId；status 查询同 dispatchId；confirm 次数不增、无第二次创建
10. 409 `SOURCE_OR_TEMPLATE_CHANGED` 标过期 + confirm 禁用；409 `PENDING_DISPATCH_EXISTS` 显示既有 dispatchId
11. 403 `OWNER_REQUIRED` / 503 `MODEL_SERVICES_UNAVAILABLE` 安全原因、无绕过入口
12. 控制零调用 + URL 仅两个 + 无 command/agent-message/context-save/selectModel
13. `lib/client.js` 与 src 变换 + wrapper 逐字节相等
14. （P0 输入恢复）模型视图只发 `p0-read`，不触碰 P0 draft 状态
15. 任务身份未登记时安全禁用，不构造 taskRef，不发 prepare

**失败调查**：开发过程中曾出现 4 项失败，均已定位并修复真实缺陷（非删除测试）：① `sourceEvidence.sources` 是对象而非数组，前端错误用数组迭代 → 改为 `Object.entries`；② confirm 原用新 UUID，与合同「requestId 与 prepare 相同」不符 → 改为复用 prepare 的 requestId（服务端 `store.prepare(requestId,...)`/`store.reserve(previewId,requestId,...)` 以 requestId 关联幂等）；③ 传输异常因 `err.status` 为 undefined 被误判为「确定性拒绝」而丢弃原 body → 改为「有 status 且 <500 才丢弃，否则保留原 body」；④ lib 未重建 → 执行一次 build 后通过。**未删除任何失败测试，未跳过任何断言。**

---

## 7. 未验证 / unknown 边界（必须保留，不得升级）

- **implementationReviewPassed：待审**。本实现尚未获得独立 Reviewer 结论；本任务已 `complete-task --needs-review`，**未自批**。
- **runtimeDispatchAccepted：未验**。真实 owner 授权、真实动态目录、真实 allowlist、真实 child 创建与投递**均未运行验证**。
- **本次请求模型证据：无**。`hostRequestModel=null`、`verificationStatus=unavailable` 是**当前能力上限**，不是本次已证明。
- **供应商内部执行：unknown**。`supplierExecution=unknown`；accepted 只表示创建/投递被接收，**不表示已推理，更不表示供应商按该模型执行**。
- **真实 GUI 未验证**。本次仅用 vm + React stub harness（与既有 `test/p0-client.test.js` 同法）验证组件逻辑与请求体，**不是真实 GUI / 真实 Host 验收**。
- **真实 HTTP 未验证**。测试用 fetch stub 按 URL 分派，模拟服务端响应码；**未对运行中的宿主发真实请求**，未发付费/业务探针。
- **`src/index.js` 未改，故 `capabilities` 未新增 `model-dispatch` 标识**。因此本视图的可用性判据**不是** capability 字符串，而是「已选工作区 + 已选根会话」，真正的启用/权限门在服务端（`DISPATCH_DISABLED` / `OWNER_REQUIRED` / `MODEL_SERVICES_UNAVAILABLE`），前端原样展示。**这是一个已披露的依赖面**：若后续要求前端凭 capability 开关，需由总指挥授权改 `src/index.js`（本任务禁止改）。
- **未运行 generator、未安装依赖、未部署、未起 server、未读凭证、未改全局模型/session policy、未创建真实成员**。

---

## 8. 四个能力门（页面内分栏展示，不互相推导）

| 门 | 当前状态 |
|---|---|
| ① 候选实现独审 | **待审**（本报告即待审材料） |
| ② 真实运行创建接收 | **未验**（not-run） |
| ③ 本次请求模型证据 | **无**（`hostRequestModel=null`、`verificationStatus=unavailable`） |
| ④ 供应商实际执行证明 | **unknown**（`supplierExecution=unknown`） |

页面内固定展示该四门，措辞与本节一致。

---

## 9. 产物清单

- `artifacts/model-dispatch-frontend-implementation.md`（本文）
- `artifacts/model-dispatch-frontend-hashes.json`（受保护对象 before/after + 零漂移 + bundle 一致性）
- `artifacts/model-dispatch-frontend-tests-utf8.txt`（真实命令 / exit code / pass-fail-skip）
- `artifacts/model-dispatch-frontend-baseline-hashes.json`（写前基线）
- `artifacts/model-dispatch-frontend-recoverable-src-client.js`、`-recoverable-lib-client.js`（写前可恢复副本）
- `artifacts/model-dispatch-frontend-hash-tool.mjs`、`-verify.mjs`（可复算工具）

代码改动仅 3 个路径：`plugin/dsh-agent-team/src/client.js`、`plugin/dsh-agent-team/lib/client.js`、`plugin/dsh-agent-team/test/model-client.test.js`。

**提交状态：needs-review，等待独立 Reviewer。**
