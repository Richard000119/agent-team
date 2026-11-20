# MODEL-003 独立审查报告（模型分派前端）

审查员：新独立 Reviewer，会话 `7fdf6822-221b-4b67-bf1a-5c89949371f7`（provider=`qwen-token-plan-cn`、model=`deepseek-v4.1-flash`、effort=`high` 为**按指令声明的请求值**，未回读 request/header，不作为路由或供应商证据）。
审查对象：`workbench-p0` / `MODEL-003`「接入任务下发模型选择与生效状态前端」，账本 `status=review`、`review=null`、`review_history=[]`、提交时间 `2026-11-20T14:32:18+08:00`（实读 `tasks.json`）。
裁决时间：2026-11-20（Asia/Shanghai；精确写入时刻以本文件 mtime 为准）。**裁决：REJECT（最小返修）**，理由见 §5。
边界：只审本次提交。未执行/未启动该任务，未改源码/库/作者测试/fixture/账本/历史报告，未 build、未 generator、未安装、未部署、未起 server、未发真实付费/业务探针、未读凭证、未创建子 Agent。

## 0. 身份与账本记录（不改账本）

- 账本 `assignee=MODEL-003-frontend-worker-session-a69e4ca1` 是**根前缀标签**（标签内含根会话片段），不是作者 session。真实作者为 `4349ba0a-416d-4885-a57e-8735958388cf`（`reports/model-selection-resumed-project-command.md:132` 实读谱系：parent=根、live、无后代）。**我不把该标签当 session 谱系，也不手改账本。**
- 我是新 Reviewer：不是作者、不是旧 Reviewer `c6eddbf3`、不是 M2-R1 的 `bfabdcc5`；未复用其结论作为本次审核。
- 事件账本实读：`task.started` 14:27:10（assignee=上述标签）、`task.submitted` 14:32:18；源码 mtime 14:29:17–14:30:41，落在领取之后，未见「先改后领」。
- **作者≠审者成立**：本审核按新会话独立完成。

## 1. 前置与输入（实读）

- MODEL-002 M2-R1 复审通过：`reports/model-002-m2r1-resumed-review.md`、账本 `reviewer=…bfabdcc5…`、`approved=true @14:24:10`；`reports/model-selection-resumed-project-command.md:105-108` 记录 conclusion 与「不复用 bfabdcc5 做 MODEL-003」。
- `src/client.js`/`lib/client.js` 显式移交记录：同上报告 §10.4、§10.1；**该移交本身在根会话消息中发生，我只能核对报告记载，不能独立读取根会话原文**。
- 已读：`README.md`、`protocols/agent-rules.md`、`goal.md`、`tasks.json`（MODEL-003）、`reports/model-selection-resumed-brief-model003.md`（含 §6/§7）、`reports/model-selection-resumed-project-command.md`（含 §10）、`reports/model-002-m2r1-resumed-review.md`、`artifacts/model-dispatch-capability.md`（重点 :54,:59,:64,:91-96,:106-112,:147,:173）、`artifacts/model-dispatch-frontend-implementation.md`、`-hashes.json`、`-tests-utf8.txt`、`test/model-client.test.js`、`artifacts/frontend-implementation.md`。
- 真实源码/合同实读：`src/client.js`（1193 行）、`src/model-dispatch-api.js`、`src/model-dispatch-store.js`、`src/model-dispatch-adapter.js`、`src/index.js:123-170`、`src/p0-api.js`、`src/p0-store.js`、`src/p0-read.py`、`src/p0-store.py:412-427`、`scripts/build.mjs`、`test/model-dispatch-api.test.js`（受保护，M2-R1 已审）。
- 模板/交付与本次无关的历史 BACK 矩阵未重跑（brief §4 明确不做）。

## 2. 独立复算（全部由我实算，未调用作者 helper 自比）

### 2.1 受保护对象 37 项 before/after

用脚本对 `artifacts/model-dispatch-frontend-hashes.json` 的 `after` 逐文件实算 SHA256 与字节数（37/37 全部 `OK`），并比对 `before`：仅 `src/client.js`、`lib/client.js` 变化，其余 34 个受保护对象 + 新增 `test/model-client.test.js` 零漂移。

- `src/client.js` `90DED4E0BC604AF8CE40A63E7F0083C55898A13149340D2CAE56127C6A6C1A6C`（161216 B）
- `lib/client.js` `D56F94FC69A9DAE724DFE36C9F6E4291B8A735F04DB13980637ADE3D7C7C8996`（161322 B）
- `test/model-client.test.js` `8EDF52F22D4EB698DCA5B300CBCAE947971B1BC1FEDD16EB60520394016BFC59`（24832 B）
- `test/fixtures/p0-contract/manifest.json` `F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57`（**2123 B** 复核实一致）
- 七候选（adapter `DAE7AF23…`、store `E6B53D16…`、api `097D3A24…`、三测试 `978D2282…`/`7A190348…`/`E6ED19FD…`、`src/index.js` `5970ED50…`）与 `artifacts/model-dispatch-m2r1-hashes.json` **逐项相等**（脚本比对，全部 OK）。
- 可恢复副本 `-recoverable-src-client.js`(131927 B)/`-recoverable-lib-client.js`(132033 B) 实算分别等于 `before` 的 `81D80858…`/`57EAE57C…`，可作写前基线。
- 全树 mtime 扫描：`plugin/dsh-agent-team` 内在 14:24 之后被写的文件**恰好 3 个**（上述三路径），无额外新增/改写。

### 2.2 bundle 一致性（不运行 build，内存复算）

按 `scripts/build.mjs:6` 规则在内存重建 wrapper + `export function buildClient`→`function buildClient`：

- `factory_occurrences=1`；`lib_equals_expected=true`；`expected_sha == lib_sha == D56F94FC…`；首尾 wrapper 精确匹配。
- 与 brief §4.13 及 `test/p0-client.test.js:144-145` 同规则一致；`src/client.js` 单次变换，无二次改写痕迹。**我未执行 build**（避免改写产物），只做内存复算。

### 2.3 独立重跑 brief §4 的 5 个客户端测试

命令（`plugin/dsh-agent-team`，我亲自执行，非引用作者日志）：
`node --test test/model-client.test.js test/client.test.js test/p0-client.test.js test/manager-client.test.js test/console-navigation.test.js`

结果：**exit code 0；tests 25 / pass 25 / fail 0 / cancelled 0 / skipped 0 / todo 0**。原始输出：`reports/model-003-review-tests-utf8.txt`（UTF-8）。与作者 `-tests-utf8.txt` 的 25/0/0 一致。未跑 generator、未跑 BACK/MODEL 后端套件。

## 3. 真实合同核验（stub 是否掩盖不兼容）

方法：把**候选 UI 实际发出的请求体**（vm 运行捕获，非我手写）喂给**真实模块**（`src/p0-api.js`、`src/model-dispatch-store.js`、`src/model-dispatch-api.js`），不联网、不改仓库。脚本与结果：`reports/model-003-review-probe-contract.mjs`、`reports/model-003-review-probe-contract-utf8.txt`。

捕获到的 UI 载荷（`ui_payloads`）：

| action | UI 实际发送的键 | 键数 |
|---|---|---|
| `p0-read` | `action, contractVersion, workspaceKey, missionIdentity` | 4（**缺 `workspaceId`**） |
| `prepare` | `action, choice, expectedTaskVersionToken, requestId, rootSessionId, taskRef, workspaceId` | 7 ✓ |
| `confirm` | `action, confirmed, previewHash, previewId, requestId` | 5 ✓（但 requestId 与 prepare 相同） |
| `taskRef` | `missionGeneration, missionId, taskEntityId, taskGeneration, taskId, workspaceId, workspaceKey` | 7 ✓ |

### 3.1 阻断缺陷 A：`p0-read` 请求缺 `workspaceId`，真实 API 恒 400

- 候选实现：`src/client.js:651` → `api({ action: 'p0-read', contractVersion: 1, workspaceKey: null, missionIdentity: null })`（无 `workspaceId`）。
- 真实合同：`src/p0-api.js:57` → `typeof body.workspaceId!=='string' || !body.workspaceId.trim()` 抛 `INVALID_FIELD`；`src/index.js:165-167` 对 `p0-*` 一律走 `p0.handle(body)`，无补字段。现有 P0 页用 `call('p0-read', {}, true)`（`src/client.js:480-482`）会带 `workspaceId`，所以只有本视图缺。
- 实测：候选 body → **HTTP 400、`error.code=INVALID_FIELD`、`fields=[{path:'/workspaceId'}]`**；同一 body 补 `workspaceId` → **200 ok**。
- 后果（真实宿主）：`p0-read` 恒失败 → `readFailed` → `snapshot=null` → `taskRef=null`（`src/client.js:630-636`）→ `canPrepare=false`（:644）→ 「准备冻结预览」永久禁用。**该页在真实宿主里无法完成任何分派**，与 AC「真实调用受控分派」不符。
- 作者的 stub 掩盖点：`test/model-client.test.js:115-116` 只断言 `action`/`contractVersion`，不校验 `workspaceId`，因此 25 pass 无法发现。

### 3.2 阻断缺陷 B：confirm 复用 prepare 的 `requestId`，真实 Store 恒 409

- 候选实现：`src/client.js:722` → `requestId: preview.requestId || prepareRequestId.current || uuid()`；`preview.requestId` 来自 prepare（:696,:701），故 confirm 与 prepare 同 ID（作者测试 `test/model-client.test.js:305` 还显式断言了这一点）。
- 真实 Store：`src/model-dispatch-store.js:34` `requestRecord(id,fp)` 对同 id 不同 fingerprint 直接 `fail('REQUEST_ID_CONFLICT',409)`；`prepare` 已把 `(requestId, fingerprint(prepare 体))` 写入 `requests`（:44），`confirm` 在创建前先 `store.recover(p.previewId, input.requestId, fingerprint(confirm 体))`（`src/model-dispatch-api.js:39`），confirm 体与 prepare 体不同 → fingerprint 不同 → **409**。
- 已审合同依据：`artifacts/model-dispatch-capability.md:147`「同一 requestId+fingerprint 返回相同 dispatch；同 requestId 不同 fingerprint 409」；受保护的 M2-R1 测试 `test/model-dispatch-api.test.js` 全部使用 `requestId:'prepare'` 与 `requestId:'confirm'` **两个不同 id**（例如 “const confirm={…requestId:'confirm',confirmed:true}”）。
- 实测（真实 store+api，真 sqlite）：prepare 200 → 用 prepare 同 ID confirm → **ok=false / 409 / REQUEST_ID_CONFLICT**；换**新** requestId → **ok / status=accepted / childId 存在 / dispatch 调用=1**；同 body 再重试 → 返回同一 dispatch（幂等）。
- 直接把 **UI 的 prepare 体 + UI 形状的 confirm 体** 喂真实后端：prepare 通过，confirm → **409 REQUEST_ID_CONFLICT**。
- 后果：即使修好 A，confirm 也**永远无法创建成员**；AC「两步确认/真实调用受控分派」不成立。
- 溯源（对事不对人）：brief `model-selection-resumed-brief-model003.md:50` 写「confirm（同一 `previewId/previewHash/requestId`）」，作者按其实现并在报告 §6② 记录「按合同改为复用」。**该 brief 措辞与已审后端语义冲突**，需要项目指挥/总指挥更正 brief（不改后端、不改账本 AC），前端改为「每次 confirm 新 UUID，重试沿用同一 confirm ID」。

## 4. 独立对抗性 probe（自写序列，不调用作者 helper）

脚本/结果：`reports/model-003-review-probe-ui.mjs`、`reports/model-003-review-probe-ui-utf8.txt`（23 项，均由我自己构造的 stub 与序列驱动；vm/React-hook 机制复用现有 P0 harness 思路，断言与场景均为本审查自写）。下表中「观察=成立」表示我的断言与实现行为一致，**不代表产品正确**。

| 编号 | 场景 | 观察 | 判定 |
|---|---|---|---|
| A1 | 初始：selection 空、confirm/prepare 禁用、「继承不可用」文案 | 成立 | 符合 brief §3.1/§3.3 |
| A2 | 所有已发 body 无 `inherit`、`mode` 恒 `explicit`、无 fallback | 成立 | 符合 explicit-only |
| A3 | prepare 返回 400 `CHOICE_REQUIRED` 后不自动换模重试 | 成立（prepare 恰 1 次） | 符合 |
| A4 | 503 `DISPATCH_DISABLED`：code+原因、无强制开启、无模型列表 | 成立 | 符合 |
| B1 | prepare 网络未知 → 「同 ID 原载荷重试」body 逐字节相同、requestId 不变 | 成立 | 符合 brief §3.5 |
| C1 | confirm 网络未知 → 重试 body 逐字节相同 | 成立 | 符合 |
| C2 | accepted：`已接收`、`hostRequestModel=null` 文案、供应商 unknown、无 verified/已生效 | 成立 | 符合 §3.3 |
| C3 | unknown：保留 dispatchId，仅 status 同 ID 查询，confirm 次数不增 | 成立 | 符合 |
| D1 | **confirm 未决时切换模型** → 「同 ID 原载荷重试」**消失** | 成立 | **缺陷**：丢未决句柄（`src/client.js:752-759` `setPending(null)`；路由按钮只按 `busy` 禁用 :809） |
| D2 | 句柄丢后可再次 prepare+confirm 创建（无「已有未决」提示） | 成立 | **缺陷**：仅靠服务端 409 `PENDING_DISPATCH_EXISTS` 兜底 |
| D3 | **confirm 未决时切换任务**（多已登记任务 select） → 句柄消失 | 成立 | **缺陷**（`src/client.js:796` onChange 清 pending） |
| D4 | workspace/root 变更 → `key=${workspaceId}:${rootId}` 重挂（:1178）后无任何未决提示 | 成立 | **缺陷**：句柄仅存组件态，重挂即丢（服务端可 409 兜回，但界面无提示） |
| E1 | 切视图/激活触发 `p0-read` 重读，解析到的任务从 A 变 B 后，**旧 preview 仍可 confirm** | 成立 | **缺陷**：`preview` 未随 `taskRef` 失效（:647-656 重读只 setSnapshot） |
| E2 | 随后 confirm 发出的是**旧 preview**（旧任务），而页面①显示的是新任务绑定 | 成立（confirm previewId=preview-1，prepare taskRef.taskId=MODEL-003） | **缺陷**：旧 preview 被当新选择，存在「给 A 派单而界面显示 B」风险 |
| F1 | prepare 409 `SOURCE_OR_TEMPLATE_CHANGED` → 标过期、confirm 禁用 | 成立 | 符合 |
| F2 | confirm 409 `PENDING_DISPATCH_EXISTS` → 显示既有 dispatchId、不自动再 confirm | 成立 | 符合 |
| G1 | 403 `OWNER_REQUIRED` / 503 `MODEL_SERVICES_UNAVAILABLE` 原样展示、无绕过入口 | 成立 | 符合（首轮我曾误判，定位为**我的 probe 用错变量**，已修正后重跑，不作为产品问题） |
| H1 | 仅两条 exact 路由、host 控制调用=0、body 无 command/agent-message/context-save/selectModel | 成立 | 符合 |
| H2 | 完整冻结正文（含 CRLF/中文/`|`）与 previewHash/promptHash/sourceEvidence 逐项可见 | 成立 | 符合 |
| H3 | 未登记身份：prepare 禁用、不构造 taskRef、显示 `TASK_BINDING_UNAVAILABLE` | 成立 | 符合 |
| I1 | 连续两次点 confirm → 发出 2 个**同 body** 请求 | 成立 | 轻微：服务端同 requestId+fingerprint 幂等（已审测试「两并发 confirm 恰好一次」），客户端仍宜加锁 |
| D5 | 多 mission 源：只用 `missions[0]`，无任务组选择器、不显示 slug | 成立 | **缺陷/披露不足**（`src/client.js:627-628`） |
| D6 | `missions[0]` 未登记而后续 mission 已登记 → 整页禁用 | 成立 | **缺陷**：多 mission 合同下不可用，且无解释 |

补充实读（非 probe）：`src/client.js:604` 形参含 `roots` 但正文从未使用（死参数）；`rootSessionId` 只能先在「Agent 页」选定（`:1126`），模型页只显示「未选定根会话。」而未指引去何处选——低危可用性缺陷。

## 5. 裁决：REJECT（最小返修）

判据（brief §7 冻结清单 + §6 必核）：**「唯一写路径零漂移、bundle 一致、5 测试 exit0、仅 explicit、控制零调用、三态分离、错误码原样、报告保留 unknown」均通过**；但两条**与真实后端合同不兼容**的缺陷使核心功能在真实宿主中不可用，另有三处与 brief §3.5「未决必须保留」及「不得把旧 preview 当新选择」冲突。按「真缺陷应 reject 最小返修」，判 **REJECT**，且不因「无付费运行证据」拒——上述均为可由真实模块静态+本地执行证明的功能缺陷。

### 最小返修清单（全部落在本任务唯一写路径内，无需改后端/index/fixture）

1. **P0 阻断**：`p0-read` 请求体补 `workspaceId`（`src/client.js:651`）；补一条断言真实必需字段的测试（stub 需按 `p0-api.js:57` 规则校验 `workspaceId` 必填），防止再次被 stub 掩盖。
2. **P0 阻断**：confirm 使用**自己的** `requestId`（每次进入 confirm 生成新 UUID，且该次 confirm 的重试沿用同一 ID/同一 body）；保留 `preview.requestId` 仅供展示/溯源。同步修正 `test/model-client.test.js:305` 的错误断言（改为「confirm 有独立 requestId，且其重试 body 逐字节相同」）。
3. **P1**：`pickRoute`/任务切换/重挂不得静默丢弃未决请求：未决（`pending`）存在时应禁用改选/切换并说明原因，或把未决句柄（requestId/body/dispatchId）存为独立「未决」记录并在改选后仍可查询/重试；`confirm unknown` 的 `dispatchId` 必须可继续 `status` 查询。
4. **P1**：预览必须绑定其 `taskRef`（及 `rootSessionId`）：`p0-read` 重读/激活后若解析到的 `taskRef` 与服务端冻结的 `targetBinding.taskRef` 不一致，则标过期、禁用 confirm、要求重新 prepare（不得让旧 preview 以新绑定名义被确认）。
5. **P2**：多 mission：新增任务组选择器，或显式展示「本次使用哪个 mission（slug）」并说明其余未使用；`missions[0]` 未登记但其它已登记时不得整页禁用（应可切到已登记 mission）。
6. **P3**：client 侧对 confirm 双提交加锁；`roots` 死参数清理或在页内提供根会话选择/指引。
7. 报告需更新：`implementationReviewPassed` 仍待审、`runtimeDispatchAccepted` 仍未验、真实 owner/GUI/child request/供应商执行 unknown；并记录本次 reject 与两条真实合同不兼容的根因（brief §3.4 措辞需由项目指挥更正，**不要**因此改后端或手改账本 AC）。

返修后复验范围（我或新 Reviewer）：重跑 §2.1/§2.2/§2.3；重跑 `reports/model-003-review-probe-contract.mjs`（应变为 `p0_read_candidate_body_rejected=false`、`ui_shaped_confirm_code=null/accepted`）；重跑 `-probe-ui.mjs`（D1/D3/D4/E1/E2/D5/D6 应转绿）；核新增用例不是「删断言」。

## 6. AC 逐条映射（账本原句）

| AC 分句 | 判定 | 依据 |
|---|---|---|
| 已配置可用模型选择 | **实现合规、真实链路不可达** | 候选只取 `catalog.allowedRoutes`（`src/client.js:638,802-811`），无手填模型；但 A 缺陷使 `p0-read` 恒 400 → `taskRef` 恒 null → 无法 prepare |
| 显式继承可读预览 | 合规（只读展示） | `src/client.js:799` 常驻「继承父/主模型：本期不可用（explicit-only…）」；`CHOICE_REQUIRED` 中文原因 :8；预览区另注不继承 :840；代码无 `inherit` 分支 |
| 真实调用受控分派 | **不成立** | 只走 exact 路由（H1 通过），但 confirm 同 ID → 真实 Store 409 REQUEST_ID_CONFLICT（§3.2）；真实 agent 创建无法发生 |
| 所选及 hostRequestModel 分离 | 合规 | 三列并列 :842-845；`hostRequestModel=null` 固定文案 :763；supplier unknown :764；无 verified/已生效 |
| 错误不静默 fallback | 合规 | 错误码白名单原样 :82；`CHOICE_REQUIRED` 不重试（A3）；409 两码按 §4 F1/F2 处置；unknown 保留原 body（B1/C1） |

## 7. brief §7 冻结清单逐项

- [x] 仅 explicit、无 inherit 路径、无 fallback（A2/A3；`MODEL_API` 唯一路由）
- [x] 唯一写路径外 hash 零漂移（37/37 实算；fixture/manifest `F5BCA69…`/2123 B 不变）
- [ ] taskRef 七键全部服务端来源、未注册安全禁用、prepare 恰 7 键 —— **实现层 7 键正确（H3/表 3），但来源读被 A 缺陷打断，真实宿主不可达**
- [x] 三态分离、`hostRequestModel=null`、供应商 unknown 文案固定（C2）
- [ ] unknown 同 ID 逐字节重试、confirm 未决不重建、两 409 正确 —— **重试/409 通过（B1/C1/F1/F2），但未决句柄在同组件改选/切任务/重挂时被丢弃（D1/D3/D4）**
- [x] 控制零调用、无绕过入口、错误码原样（H1/G1）
- [x] bundle 与 src 变换逐字节一致、只 build 一次（2.2 内存复算 + mtime 序列 14:30:14→14:30:41；build 计数由「单次写入 + 无非预期中间态」推定，**未重放 build**）
- [x] 测试命令真实、exit0、无 skip、UTF-8 落盘（2.3 我亲自重跑）
- [x] 报告记录 not-run/unknown、无「已验收/已生效」宣称（`-implementation.md` §7/§8 通读，措辞合规）

## 8. 未验证 / 不升级（四门）

| 门 | 状态 |
|---|---|
| ① 候选实现独审 | **本次给出 REJECT 结论**（仅覆盖 MODEL-003 候选实现，返修后需复审） |
| ② 真实运行创建接收 | **未验（not-run）**：未起宿主、未建真实成员、未发真实 HTTP |
| ③ 本次请求模型证据 | **无**：`hostRequestModel=null`、`verificationStatus=unavailable` 未变 |
| ④ 供应商实际执行 | **unknown**：无任何供应商侧/回读证据 |

其它已知限制（不因本次 review 改变）：`src/index.js` 未 advertise `model-dispatch`（作者已披露，属允许范围；真实宿主以服务端 `DISPATCH_DISABLED`/`OWNER_REQUIRED`/`MODEL_SERVICES_UNAVAILABLE` 拒绝，不据此单独判需加 capability）；GUI/真实 Host Schema/child request/部署均未验；`reports/model-selection-resumed-project-command.md` 中「模型请求路由回读」仍 unknown。

## 9. 证据文件（本次新增，均为 `model-003-review` 前缀）

- `projects/workbench-p0/reports/model-003-review.md`（本文）
- `projects/workbench-p0/reports/model-003-review-probe-contract.mjs` / `-probe-contract-utf8.txt`（真实 p0-api + 真实 dispatch store/api）
- `projects/workbench-p0/reports/model-003-review-probe-ui.mjs` / `-probe-ui-utf8.txt`（23 项自写对抗序列）
- `projects/workbench-p0/reports/model-003-review-tests-utf8.txt`（5 文件独立重跑，exit0，25/25/0/0）

未新增/未修改任何源码、库、作者测试、fixture、账本或历史报告。

## 10. 正式记录与回读（`review-task` 之后）

执行（唯一一次）：`.\team.cmd review-task workbench-p0 MODEL-003 --reject --reviewer MODEL-003-reviewer-7fdf6822-221b-4b67-bf1a-5c89949371f7 --feedback "<§5 摘要>"` → 输出「审核结果: 退回修订」、exit 0。

回读（`tasks.json` + `events.jsonl`，只读）：

- `updated_at=2026-11-20T14:40:46+08:00`；`status=blocked`（reject 后由 review 退回 blocked）；`assignee` 未变（仍是根前缀标签，未手改）。
- `review={"approved": false, "reviewer": "MODEL-003-reviewer-7fdf6822-221b-4b67-bf1a-5c89949371f7", "feedback": "<完整中文反馈，含两条阻断与 P1/P2/P3>", "at": "2026-11-20T14:40:46+08:00"}`。
- `review_history` 长度 1（新增本次 REJECT；本任务此前无历史审核，未覆盖任何历史记录）。
- `events.jsonl` 末条：`task.reviewed`、`approved=false`、`at=14:40:46`。
- `artifacts` 仍为作者提交的 3 个路径，未改。

未做：未批准、未 `start-task`、未 `complete-task`、未 `finish-project`、未启动 INTEGRATE-001/QA-001、未改 brief/账本 AC/决策、未改作者产物。返修须由总指挥重新创建或复用作者会话后 `start-task`，并在**先更正 brief §3.4 的 confirm requestId 措辞**之后进行，否则有再次按错措辞实现的真实风险。

## 11. 对项目指挥 14:35 更新（同前缀 project-command §11）的回应

我在提交后回读发现 `reports/model-selection-resumed-project-command.md` 于 14:35:28 新增 §11（只读映射，并明确「不替代 `7fdf6822` 的正式审核」）。其对接口风险的**未定性**项，本次 probe 已给出结论：

| project-command §11.4 | 我的结论 | 证据 |
|---|---|---|
| 1. pending 中切换主体（`pickRoute:757`/任务 `onChange:796` 清 pending；控件只按 `busy` 禁用；`key` 重挂 `:1178`） | **确认为缺陷（P1）**：未决 confirm 句柄被静默丢弃，违 brief §3.5「unknown 保留句柄仅 `status` 查询」 | probe D1/D2/D3/D4 |
| 2. 仅取 `missions[0]`（`:627`）无任务组选择器 | **确认为限制+缺陷（P2）**：多 mission 场景不可用且 `missions[0]` 未登记即整页禁用 | probe D5/D6 |
| 3. 异步仅 `alive` 守卫、无请求代际号 | **确认无代际号**；可复现后果即 D1–D4（句柄丢失）与 E1/E2（旧 preview 覆盖新解析任务）；`busy` 只压低了同组件并发窗口，未解决「跨主体/重挂」 | probe D1/D3/D4、E1/E2 |

另需更正其 §11.3 的一处**静态描述**：`confirm` 复用 prepare 的 `requestId` 不是中性事实，而是**阻断缺陷 B**（真实 Store 409 `REQUEST_ID_CONFLICT`，见 §3.2）；§11.3 现文把该点当作已核对项，易被误读为已验证。同样，§11.2 的 hash 复算与我的结论一致，但它未跑真实后端模块，故不能替代 §3 的真实合同核验。