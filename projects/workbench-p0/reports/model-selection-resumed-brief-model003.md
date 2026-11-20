# MODEL-003 精确委派简报（Worker / Reviewer）

冻结/修订：2026-11-20（Asia/Shanghai；精确写入时刻以文件 mtime 为准，不编造未观测的采样分钟）。**v1.1 计数更正**：`taskRef`＝**7 键**；`prepare` 合法请求键＝`action`+6＝**7 键**，精确集合 `{action,workspaceId,rootSessionId,taskRef,expectedTaskVersionToken,choice,requestId}`（源码 `src/model-dispatch-api.js:2` 与已审合同 `:91-92` 一致）。总指挥曾提示「8 键」，但按源码与合同复核无第 8 个合法键；**任何额外键（含 `contractVersion`/`confirmed`/`prompt`/`promptHash`/`selection`）都会 400 `UNKNOWN_FIELD`**，实现以本节键集合为准。本简报是项目指挥/工程负责人交付**总指挥**用于创建成员的文本，不是任务已启动、实现已通过或运行验收。前置：MODEL-002 M2-R1 独立复审通过（`bfabdcc5`）且总指挥显式移交 `src/client.js`/`lib/client.js` 所有权。未满足前置不得创建。

> **v1.2 阻断更正（2026-11-20，依据 `reports/model-003-review.md` 正式 REJECT；§3/§4 原文保留并标注错误，不抹除追溯）**
> 1. **`p0-read` 必须带 `workspaceId`**：原 §3.1 漏写。候选实现按此发送 4 键，被真实 `src/p0-api.js:57` 判 400 `INVALID_FIELD`（`fields=[{path:'/workspaceId'}]`），`taskRef` 恒 null、整页不可用（Reviewer 阻断 A）。正确请求体＝`{action:'p0-read', contractVersion:1, workspaceId, workspaceKey:null, missionIdentity:null}`，共 5 键。
> 2. **`confirm` 必须使用自己的新 `requestId`**：原 §3.4/§4-6 写「confirm 复用 prepare 的 requestId」是错误。真实 store 以 `(requestId,fingerprint)` 幂等（`model-dispatch-store.js:34,44`），prepare 已占该 id，confirm 体 fingerprint 不同 → 恒 409 `REQUEST_ID_CONFLICT`（Reviewer 阻断 B，真实 store+api 已复现；换新 id 即 accepted 且重试同 body 幂等）。正确语义：**每步各自新 UUID；某一步的重试沿用该步 id 与逐字节同 body**；prepare 的 id 仅供展示/溯源，不得传给 confirm。
> 3. P1（未决句柄被切主体丢弃、旧 preview 可 confirm）、P2（`missions[0]`）、P3（重复提交锁）见返修 brief `reports/model-selection-resumed-brief-model003-r1.md`；本文件保留为原始委派记录与错误追溯。

## 0. 任务与硬边界

- 任务 ID：`MODEL-003`；标题：接入任务下发模型选择与生效状态前端；团队 engineering / 角色 developer；账本依赖 `MODEL-002,FRONT-001`（当前均须 completed）。
- 本期合同：**仅 explicit**（已审 `artifacts/model-dispatch-capability.md:54,64,110`）。`inherit`、父/主模型回落、静默 fallback、自动加价换模一律禁止；服务端对 `inherit`/缺 route 返回 400 `CHOICE_REQUIRED`，前端不得自行实现继承。
- 账本旧 AC 的「显式继承可读预览」**不授权 inherit**：以「界面只读展示继承不可用 + 服务端拒绝原因可见 + 预览明确写不继承父/主模型」满足该措辞。此解释须在实现报告中原样记录；如需正式改 AC 由总指挥另行决策，本任务不手改账本。
- 唯一写路径（越界即失败）：`plugin/dsh-agent-team/src/client.js`、`plugin/dsh-agent-team/lib/client.js`（唯一一次 build 产物）、新增 `plugin/dsh-agent-team/test/model-client.test.js`、`projects/workbench-p0/artifacts/model-dispatch-frontend-*`。
- **禁止改动**：`src/index.js`、`src/model-dispatch-{adapter,store,api}.js`、其它 `src/*.py`、`test/model-dispatch*.test.js`、`test/p0-client.test.js` 及既有测试、五 JSON + `manifest.json`、`package.json`、`README.md`、`cordis.patch.yml`、账本/决策。发现后端字段缺口 → `block-task` 上报，不自行补后端。
- 禁止：真实付费/业务模型探针、真实创建成员、安装依赖、generator、build 以外脚本、部署、改 DSH archive、改全局模型/session policy、读凭证、起替代 server、用 mock 冒充真实 Host 结果。
- 领取方式：`.\team.cmd prompt worker workbench-p0 --task MODEL-003` 后自行 `.\team.cmd start-task workbench-p0 MODEL-003 --assignee MODEL-003-frontend-worker`；完成用 `complete-task --needs-review`（不自行 approve）。

## 1. 输入（必读，按此顺序）

1. 本简报与 `reports/model-selection-resumed-project-command.md`（第 2、3、4、5 节）。
2. 已审合同 `artifacts/model-dispatch-capability.md` 全文（重点 40–64、102–145 行）。
3. `reports/model-002-review.md`、`reports/model-002-r2-preaudit.md`、`artifacts/model-dispatch-m2r1-hashes.json`（复审通过后的最新 hash 与窄修结论）。
4. 真实源码：`src/model-dispatch-api.js`、`src/model-dispatch-adapter.js`、`src/model-dispatch-store.js`、`src/index.js:123-150`、`src/client.js`（现有 863 行结构与 `P0Workbench`）、`src/p0-store.py:412-427`（identity 投影）。
5. 现有前端证据：`test/p0-client.test.js`（vm + React stub harness、bundle 一致性断言）、`test/client.test.js`、`artifacts/frontend-implementation.md`。
6. UI/QA 门：`reports/model-ui-qa-gates.md`；`reports/model-owner-route-contract-check.md`。

## 2. 已核实的真实契约（照此实现，不猜）

**入口**：`POST /api/agent-team/model-dispatch`（唯一正规 exact 路由）。请求 `{action,...}`；成功 `{ok:true,data}`，失败 `{ok:false,error:{code,message}}` 且 HTTP 状态见下。`action` 白名单与字段（多传字段即 400 `UNKNOWN_FIELD`）：

| action | 精确字段 | 成功 data 关键字段 |
|---|---|---|
| `catalog` | `workspaceId,rootSessionId` | `status:'ready'|'unavailable'`、`groups:[{id,name,models:[{id,name,reasoning?}]}]`、`allowedRoutes:[{provider,model,reasoning?}]`、`binding`、`price:'unknown'`、`supplierExecution:'unknown'`、`failures`、`reason`(如 `DISABLED`) |
| `task-source` | `workspaceId,rootSessionId,taskRef` | `taskVersionToken,templateVersion,sourceEvidence` |
| `prepare` | `workspaceId,rootSessionId,taskRef,expectedTaskVersionToken,choice,requestId` | `previewId,revision,previewHash,selectionResolved,selectionSource:'explicit',taskVersionToken,templateVersion,templateHash,promptText,promptHash,sourceEvidence,catalogHash,expiresAt,targetBinding` |
| `confirm` | `previewId,previewHash,requestId,confirmed:true` | dispatch：`dispatchId,childId,status:'unknown'|'accepted',expected,hostRequestModel:null,verificationStatus:'unavailable'` |
| `status` | `dispatchId` | 同 dispatch + `supplierExecution:'unknown'` |

- `taskRef` 精确形（**共 7 键**）：`{workspaceId,workspaceKey,missionId,missionGeneration,taskEntityId,taskGeneration,taskId}`，全部来自服务端读取的绑定与身份，**前端不得编造、不得手填路径/slug/会话**。
- ~~前端来源唯一：`POST /api/agent-team` `action:'p0-read'`（`contractVersion:1`，`workspaceKey:null,missionIdentity:null`）。~~ **【v1.2 更正：原句漏 `workspaceId`，按原文实现会被真实 API 400；以下为正确版】** 前端来源唯一：`POST /api/agent-team`，请求体 `{action:'p0-read', contractVersion:1, workspaceId, workspaceKey:null, missionIdentity:null}`（**必须含 `workspaceId`**；`src/p0-api.js:57` 对缺失判 400 `INVALID_FIELD`）。取 `data.binding.workspaceKey`、`missions[].missionIdentity{missionId,generation}`、`missions[].taskIdentities[{rawTaskId,entityId,generation,identityStatus}]`。仅当 `binding` 存在、`missionIdentity` 非空、`identityStatus='registered'`、目标 task `identityStatus='registered'` 时 taskRef 可构造；否则禁用并显示 `TASK_BINDING_UNAVAILABLE` 原因（不自动 `p0-bind`，该写入属 P0 页）。
- `rootSessionId`：取当前工作区 `cwd` 相同且无 `parentId` 的 live 根会话（沿用现有 `roots` 逻辑）；显示其 ID 供核对，不猜、不用成员会话。服务端还会校验配置 allowlist（`allowedRootSessionIds`/`allowedWorkspaceIds`）与工作区 cwd；不满足返回 403 `OWNER_REQUIRED`。
- 选择：`choice={mode:'explicit',selection:{provider,model,reasoningEffort?}}`；候选只能来自 `allowedRoutes`（已与目录交集），初始 selection 为空；`reasoningEffort` 只能取该 route 的 `reasoning.efforts[].id`，换 provider/model 必须清空旧 effort；无 efforts 时隐藏 effort 且不带字段。
- 错误码与展示（原样显示 code + 安全中文原因，不改写为成功）：400 `CHOICE_REQUIRED`/`INVALID_ACTION`/`UNKNOWN_FIELD`/`MISSING_FIELD`/`REQUEST_ID_REQUIRED`/`CONFIRM_REQUIRED`；403 `OWNER_REQUIRED`/`ROUTE_NOT_ALLOWED`；404 `PREVIEW_NOT_FOUND`/`DISPATCH_NOT_FOUND`；409 `SOURCE_OR_TEMPLATE_CHANGED`/`PREVIEW_HASH_MISMATCH`/`REQUEST_ID_CONFLICT`/`PENDING_DISPATCH_EXISTS`（带 `dispatchId`）；503 `DISPATCH_DISABLED`/`BACKEND_UNAVAILABLE`/`DISPATCH_UNAVAILABLE`/`MODEL_SERVICES_UNAVAILABLE`。**不提供浏览器 owner 布尔、手填认证、强制开启入口。**

## 3. 界面与交互（实现要求）

1. 新增顶层视图「模型分派」（与「管理总览 / 当前项目 / P0项目准备」并列），独立组件、独立 API 客户端；不得塞进 P0 三页，不改 P0 保存/预览/确认语义，不暗启执行入口。切换/刷新沿用现有 mode 持久化，onMount 只读加载，不自动 prepare/confirm。
2. 页面分区：① 绑定与父会话（工作区、rootSessionId、taskRef 只读展示，含 identityStatus/不可用原因）；② 模型选择（provider 分组 → 精确 model；初始为空；只读一行「继承父/主模型：本期不可用（explicit-only，服务端 400 CHOICE_REQUIRED）」；无 allowedRoutes 时禁用并说明）；③ 准备与冻结预览（完整 `promptText` 可展开、逐字可见，`templateVersion/templateHash/promptHash/taskVersionToken/previewHash/expiresAt/sourceEvidence` 均展示；`sourceEvidence.sources` 逐项）；④ 确认区（明确文案「确认将真实创建一个成员并下发此冻结正文」+ 确认勾选 + 按钮）；⑤ 结果区（accepted/unknown/failed 三态、dispatchId/childId、所选模型、宿主请求模型、供应商执行、查询按钮）。
3. 状态分离三行固定展示，不得合并：
   - 所选模型（explicit）：`selectionResolved` 的 provider/model/effort。
   - 宿主请求模型：`hostRequestModel` 为 null → 固定文案「尚无本次请求模型证据（hostRequestModel=null）」；禁止用 `expectedModel`、父会话 lastUsed、accepted 状态或目录匹配替代。
   - 供应商执行：`unknown` → 固定文案「供应商实际执行：未知」。绝不显示 verified/已生效/已证明。
4. ~~两步确认：prepare（新 `requestId`=UUID）→ 预览 → 勾选 → confirm（同一 `previewId/previewHash/requestId/confirmed:true`）。~~ **【v1.2 更正：原句让 confirm 复用 prepare requestId，真实 store 恒 409 `REQUEST_ID_CONFLICT`；以下为正确版】** 两步确认：prepare 用**自己的新 UUID**，预览→勾选→confirm 用**另一个新 UUID**（`{action:'confirm',previewId,previewHash,requestId,confirmed:true}`）；prepare 的 requestId 只展示/溯源，**不得**传给 confirm。任何一步网络未知时，重试该步必须沿用**该步**的 id 与逐字节同 body。confirm 成功 `accepted` 只表示「已接收」并提示「已接收，尚无本次请求模型证据」；`unknown` 保留句柄，仅允许 `status` 用同一 `dispatchId` 查询，**不自动重建、不换模型重试**。
5. 未知/失败恢复：网络错误或无响应时保留原 `requestId`、原请求体、原选择，显示「请求结果未知」，提供「同 ID 原载荷重试」；重试 body 必须与首次逐字节一致（不含新时间戳/新 UUID）。`409 SOURCE_OR_TEMPLATE_CHANGED` 标记预览过期并要求重新 prepare；`409 PENDING_DISPATCH_EXISTS` 展示既有 `dispatchId` 且不自动改选。
6. 页脚固定声明：本页不继承父/主模型、不静默换模；价格/可用性未知；候选实现独审 ≠ 真实运行创建 ≠ 请求模型证据 ≠ 供应商证明。四个门分别展示。
7. 无障碍与响应式：沿用现有 `.atw` 变量与 `@container` 断点（950/680），按钮/输入 `aria-label`，错误 `role="alert"`，禁用按钮给出原因文本，键盘可完成全流程。

## 4. 测试与构建（必须实际执行并留证）

新增 `test/model-client.test.js`：复用 `p0-client.test.js` 的 vm + React stub 思路，但 fetch 按 URL 分流（`/api/agent-team` 与 `/api/agent-team/model-dispatch`），并断言：

1. 初始：selection 为空、确认按钮 disabled、可见「继承不可用/explicit-only」文案。
2. `catalog` 503 `DISPATCH_DISABLED`：显示 code 与禁用原因、无「强制开启」、无 groups。
3. `catalog` ready（两条 allowedRoutes）：选 provider/model 成功；effort 只在有 efforts 时出现；换 model 清空 effort。
4. prepare 请求体键集合**恰好**为 `{action,workspaceId,rootSessionId,taskRef,expectedTaskVersionToken,choice,requestId}` 共 **7 键**（`taskRef` 内含 7 键属嵌套，不额外展开）；`choice.mode='explicit'`；无 `inherit`/`prompt`/`promptHash`/`contractVersion`/`confirmed`/`selection`/extra；`taskRef` **七键**全部来自 p0-read 数据。
   4b. **（v1.2 增补）** `p0-read` 请求体必须含 `workspaceId`（5 键），并在 stub 中按真实 `p0-api.js:57` 规则校验：缺 `workspaceId` 即返回 400 `INVALID_FIELD`，以证明测试不会再次掩盖该缺字段。
5. 预览：`promptText` 全文（含 CRLF/中文/`|`）在 DOM 文本中可检；`previewHash/taskVersionToken/templateHash/expiresAt/catalogHash` 可见。
6. 勾选前 confirm disabled；confirm body 含 `previewId/previewHash/requestId/confirmed:true`，且**其 `requestId` 是本次 confirm 新生成、不等于 prepare 的 requestId**；该次 confirm 重试时 body 逐字节不变、requestId 不变（v1.2 更正；原「与 prepare 相同」是阻断 B 的错误来源）。
7. accepted：显示 childId、「已接收，尚无本次请求模型证据」、`hostRequestModel=null`、`verificationStatus=unavailable`、供应商 unknown；断言不出现 verified/已生效。
8. prepare 网络异常：保留 payload/requestId；「同 ID 原载荷重试」的 body 与首次逐字节相同（`JSON.stringify` 相等）。
9. confirm unknown：保留 dispatchId；status 查询使用同一 dispatchId；confirm 调用次数不增加、无第二次创建请求。
10. 409 `SOURCE_OR_TEMPLATE_CHANGED`：预览标过期、confirm 禁用、要求重新 prepare；409 `PENDING_DISPATCH_EXISTS`：显示既有 dispatchId。
11. 403 `OWNER_REQUIRED` / 503 `MODEL_SERVICES_UNAVAILABLE`：安全原因展示，无绕过入口。
12. 控制零调用：`sessions/subagents/remote/session` 等陷阱计数=0（含失败与重试路径）；请求 URL 仅为上述两个、无 `command`/`agent-message`/`context-save`/`selectModel`。
13. `lib/client.js` 与「src 变换 + wrapper」逐字节相等（同 `p0-client.test.js:144-145` 规则）。

命令（在 `plugin/dsh-agent-team` 下，记录 exit code）：
```
node scripts/build.mjs          # 仅一次；记录前/后 src、lib SHA256
node --test test/model-client.test.js test/client.test.js test/p0-client.test.js test/manager-client.test.js test/console-navigation.test.js
```
不跑 generator、不跑 BACK/MODEL 后端套件（无影响；如跑须说明未改后端）。测试产物写 `artifacts/model-dispatch-frontend-tests-utf8.txt`（UTF-8，含每组 pass/fail/skip/exit code），不得覆盖历史文件。

## 5. 产物与提交

- `artifacts/model-dispatch-frontend-implementation.md`：改了什么/为什么、AC 逐条映射（含 inherit 措辞裁决）、字段与错误码表、未验证边界、build 前后 hash。
- `artifacts/model-dispatch-frontend-hashes.json`：受保护对象 before/after（七候选中除 client 外六项 + `src/index.js`、五 JSON + manifest、`src/client.js`、`lib/client.js`）；必须显示 7 候选与 index、fixture 零漂移。
- `artifacts/model-dispatch-frontend-tests-utf8.txt`：真实命令、exit code、pass/fail/skip、失败调查。
- 提交摘要须写明：仅 3 个代码/测试路径 + 前端产物；`implementationReviewPassed` 待审；`runtimeDispatchAccepted` 未验；真实 owner/GUI/child request/供应商执行 unknown；未发付费探针。

## 6. Reviewer brief（另建独立成员；不得由 Worker 自审）

角色 reviewer，任务 `MODEL-003`，报告唯一路径 `projects/workbench-p0/reports/model-003-review.md`（不覆盖历史）。身份使用真实新 session；先 `.\team.cmd prompt reviewer workbench-p0 --task MODEL-003` 再正式 `review-task`。

必核：
1. 前置：MODEL-002 结论与交接记录真实存在；本审核只覆盖 MODEL-003。
2. 唯一写路径：`git` 不存在，用逐文件 before/after SHA256 证明 `src/index.js`、三 model-dispatch 源/测试、其它 Python、`test/p0-client.test.js`、五 JSON + manifest、package/README 未变；`F5BCA69…`（2123 bytes）与七候选 hash 与交审记录一致。
3. 独立复算 `lib/client.js` 是否等于 build 变换（**在内存复算，不运行 build**，避免改写产物），并核该 lib 与 src 同源。
4. 独立运行第 4 节命令（含自己 `model-client.test.js` 视角的断言复核）；记录 pass/fail/skip/exit；不重跑无关套件、不跑 generator。
5. 独立 probe（自写，不调用 Worker 测试或实现 helper 自比）：覆盖 explicit-only、inherit 缺失不回落、`taskRef` 来源、`hostRequestModel=null`、unknown 同 ID 重试逐字节、confirm 未决不重建、409 两码、403/503、控制零调用、完整 prompt 可见。
6. 逐条映射 AC，指出「显式继承」措辞如何被只读展示满足；若认为解释越界，明确拒审理由与最小修法。
7. 边界：不改源/测试/fixture，不安装、不 build、不部署、不发真实探针、不读凭证；真实 owner/GUI/Schema/child request/供应商执行仍 unknown，不得在报告中升级为通过。

## 7. 冻结清单（Reviewer 可据此判 pass/fail）

- [ ] 仅 explicit；无 inherit 请求路径；无 fallback。
- [ ] 唯一写路径外的文件 hash 零漂移（含 fixture/manifest）。
- [ ] taskRef **七键**全部服务端来源，未注册身份时安全禁用；prepare 请求键集合恰为 7 键（无第 8 键）。
- [ ] 三态模型信息分离且 `hostRequestModel=null`、供应商 unknown 文案固定。
- [ ] `p0-read` 请求体含 `workspaceId`（5 键），真实 `p0-api` 不返回 400（v1.2 阻断 A）。
- [ ] confirm 使用**独立新** `requestId`（≠ prepare），真实 store 不返回 409 `REQUEST_ID_CONFLICT`；该次重试同 id 同 body 幂等（v1.2 阻断 B）。
- [ ] unknown 恢复同 ID 逐字节重试；confirm 未决不重建；两 409 正确处置。
- [ ] 未决句柄在改选模型/任务/根/工作区或重挂后不被静默丢弃；旧 preview 不随新解析绑定被 confirm（P1）。
- [ ] 多 mission 有选择或明确说明，`missions[0]` 未登记不得整页禁用（P2）。
- [ ] confirm 双提交有客户端锁（P3），重复点击不产生两个请求。
- [ ] 控制零调用、无绕过入口、错误码原样展示。
- [ ] bundle 与 src 变换逐字节一致，且只 build 一次。
- [ ] 测试命令真实、exit0、无 skip；证据 UTF-8 落盘。
- [ ] 报告记录 not-run/unknown 边界，无「已验收/已生效」宣称。