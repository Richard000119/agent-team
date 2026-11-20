# MODEL-003 返修简报 R1（最小返修，交原 Worker `4349ba0a`）

依据：`reports/model-003-review.md` 正式 **REJECT @2026-11-20T14:40:46+08:00**，账本 MODEL-003=`blocked`、review.approved=false、reviewer=`MODEL-003-reviewer-7fdf6822-…`、review_history=1。本简报由项目指挥/工程负责人编写，**不是实现、不是审核结论**；返修后仍需原 Reviewer `7fdf6822` 复审。

## 0. 根因归属（先读，避免再犯）

两条阻断均源自我方 brief 的错误措辞，Worker 按 brief 实现，非其擅自扩权：

1. **阻断 A**：brief §3.1 的 `p0-read` 示例漏 `workspaceId`。真实 `src/p0-api.js:57` 要求必填；缺则 400 `INVALID_FIELD`（`fields=[{path:'/workspaceId'}]`）。后果：`snapshot=null → taskRef=null → canPrepare=false`，真实宿主整页不可用。
2. **阻断 B**：brief §3.4 写「confirm 复用 prepare 的 requestId」。真实 `model-dispatch-store.js:34,44` 以 `(requestId,fingerprint)` 幂等；prepare 已占该 id，confirm 体 fingerprint 不同 → 恒 409 `REQUEST_ID_CONFLICT`。后果：即使修好 A，也无法创建成员。
   - 已由 Reviewer 真实模块 probe 证明：同 ID 复用=409；**换新 ID=accepted 且 childId 存在、dispatch 调用=1**；同 body 重试=同一 dispatch（幂等）。

brief 已发 v1.2 更正（`reports/model-selection-resumed-brief-model003.md` 顶部与 §3.1/§3.4/§4-4b/§4-6/§7），原错误措辞以删除线保留供追溯。**本返修不得改后端、index、fixture、账本 AC。**

## 1. 写域（不变，越界即失败）

允许：
1. `plugin/dsh-agent-team/src/client.js`
2. `plugin/dsh-agent-team/lib/client.js`（唯一一次 `node scripts/build.mjs` 的产物）
3. `plugin/dsh-agent-team/test/model-client.test.js`
4. 新增 `projects/workbench-p0/artifacts/model-dispatch-frontend-r1-implementation.md`、`-r1-hashes.json`、`-r1-tests-utf8.txt`（**不覆盖** v1 的 `-implementation.md`/`-hashes.json`/`-tests-utf8.txt`）

禁止：`src/index.js`、三 model-dispatch 源/测试、`src/*.py`、既有测试、五 JSON+manifest、package/README/patch、账本；不安装、不部署、不起 server、不发真实付费探针、不读凭证、不 generator。

## 2. 必须修复（按优先级）

### A（P0）`p0-read` 补 `workspaceId`
`src/client.js:651` 附近改为：
`api({ action:'p0-read', contractVersion:1, workspaceId, workspaceKey:null, missionIdentity:null })`
- 断言真实必需字段：测试 stub 需按 `p0-api.js:57` 规则对 `workspaceId` 做非空字符串校验，缺失即返回 400 `INVALID_FIELD`（防止再次被 stub 掩盖）。
- `p0-read` 仍只用于读；不得改 P0 页调用方式。

### B（P0）confirm 使用独立新 `requestId`
- prepare：`requestId = uuid()`（P），冻结时保存，仅展示/溯源。
- confirm：**另生成** `requestId = uuid()`（C），body `{action:'confirm',previewId,previewHash,requestId:C,confirmed:true}`。
- confirm 网络未知：保留 C 与原 body，「同 ID 原载荷重试」= 同 C、逐字节同 body；成功后同一 dispatch 幂等。
- 再次 confirm（新一次意图，如换 preview 后）：必须新的 C；不得复用 P 或上一次成功/失败的 C。
- 同步修正 `test/model-client.test.js:305` 的错误断言：改为「confirm requestId ≠ prepare requestId；confirm 重试 body 逐字节相同」。

### C（P1）未决句柄不得被切主体静默丢弃
现状：`pickRoute()`（client.js:757）、任务下拉 `onChange`（:796）都 `setPending(null)`；控件只按 `busy` 禁用；`key=workspaceId:rootId`（:1178）重挂即丢。要求（最小实现，任选其一但须覆盖全部路径）：
1. `pending`（含 retry body）或 `dispatch`（unknown/accepted 未查清）存在时：禁用模型按钮、任务/任务组选择、并显示原因「存在未决请求，必须先同 ID 重试或查询」；或
2. 将未决句柄持久化到 `localStorage`（key 含 workspaceId、rootSessionId、taskRef.taskId），重挂后恢复并显示「未决」；恢复后 confirm 禁用、仅允许同 ID 重试/status。
- 任何“放弃未决句柄”必须是显式二次确认，不得静默；`PENDING_DISPATCH_EXISTS` 仍按既有展示既有 dispatchId。
- `confirm unknown` 的 `dispatchId` 必须始终可 `status` 查询（即使改选后仍可查，或明确禁止改选）。

### D（P1）preview 绑定 taskRef/root，不得以新绑定确认旧 preview
- preview 保存时记录 `preview.targetBinding.taskRef` 与 `targetBinding.rootSessionId`。
- 每次 `p0-read` 重读 / 页面激活 / taskId 变化后，比较当前解析 `taskRef`（七键）与 `preview.targetBinding.taskRef` 及 root：不一致 → `previewStale=true`、清 `ack`、confirm 禁用、提示「绑定已变化，请重新 prepare」；**不得**让旧 preview 可 confirm。
- 现状 E1/E2：重读只 `setSnapshot`，旧 preview 仍可 confirm，必须修。

### E（P2）多 mission 不得被 `missions[0]` 挡死
- 提供任务组选择（至少展示 slug + identityStatus），选择已登记 mission；`missions[0]` 未登记但其他已登记时，页面不得整页禁用。
- 若本期只支持单 mission，必须显式展示「当前仅使用：<slug>；其余未使用」且不得在首个未登记时禁用全部。

### F（P3）confirm 双提交锁 + 死参数
- 用 ref 锁（如 `confirmFlight`）阻止同一预览的重复 confirm 请求；重复点击不得产生第二个请求。
- `roots` 参数：要么在页内提供根会话选择（展示 ID 供核对），要么删除该死参数并给出「请先在 Agent 页选择根会话」的指引（现状仅显示「未选定根会话。」）。

## 3. 验证与证据（必须实际执行）

```
cd plugin/dsh-agent-team
node scripts/build.mjs                     # 仅一次，记录前后 hash
node --test test/model-client.test.js test/client.test.js test/p0-client.test.js test/manager-client.test.js test/console-navigation.test.js
```
- 新增/修改测试至少覆盖：A（stub 强制 `workspaceId`）、B（confirm 独立 id、重试同 id）、C（pending 时改选被阻止或恢复、dispatch 可查）、D（重读换 task 后旧 preview 过期且 confirm 禁用）、E（`missions[0]` 未登记仍可用其他）、F（双击只发 1 次）。
- 不得删断言/跳测试；失败必须定位真实缺陷。
- 产物：`-r1-implementation.md`（AC 逐条 + 两阻断根因 + P1–P3 处置）、`-r1-hashes.json`（v1 37 项 before/after；除 3 个允许路径外零漂移；manifest `F5BCA69…`/2123B 不变）、`-r1-tests-utf8.txt`（命令、exit code、pass/fail/skip、失败调查）。
- 提交 `complete-task --needs-review`，不自行 approve；报告继续写 `implementationReviewPassed` 待审、`runtimeDispatchAccepted` 未验、`hostRequestModel=null`、供应商 unknown。

## 4. Reviewer 复验要点（原 `7fdf6822`）

1. 重跑 `reports/model-003-review-probe-contract.mjs`：`p0_read_candidate_body_rejected` 应为 false/接受；UI 形状 confirm 应 `accepted` 而非 `REQUEST_ID_CONFLICT`；`dispatch_calls`=1。
2. 重跑 `reports/model-003-review-probe-ui.mjs`：D1/D2/D3/D4（未决句柄）、E1/E2（旧 preview）、D5/D6（多 mission）、I1（双提交）应转绿。
3. 37 项保护 hash 与 manifest 不变；bundle 内存复算一致（不跑 build）；5 测试独立 exit0。
4. 若任一项仍红，继续 reject 最小返修；不得以「stub 通过」替代真实模块 probe。

## 5. 门序

MODEL-003 R1 通过（原 Reviewer 复审）→ 才可给 INTEGRATE 创建文本。项目不启动 INTEGRATE/QA；不改账本依赖；assignee 记录瑕疵（含根 ID 片段）由 Reviewer 在报告注明真实 Worker `4349ba0a`，不手改 tasks.json。