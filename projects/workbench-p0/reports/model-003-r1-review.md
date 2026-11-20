# MODEL-003 R1 独立复审（原 Reviewer 复审）

复审人：原独立 Reviewer 会话 `7fdf6822-221b-4b67-bf1a-5c89949371f7`（reviewer 标签 `MODEL-003-reviewer-7fdf6822-221b-4b67-bf1a-5c89949371f7`）。路由 `qwen-token-plan-cn/deepseek-v4.1-flash`、effort=high 为**按指令声明的请求值**，未回读 request/header，不作路由或供应商证据；未切模型、无 fallback、未建子 Agent。
审查对象：`workbench-p0` / `MODEL-003` **R1 窄返修**（作者会话 `4349ba0a-416d-4885-a57e-8735958388cf`；账本 assignee 仍是根前缀标签，**不改账本**）。
裁决时间：2026-11-20（Asia/Shanghai；精确写入时刻以本文件 mtime 为准）。**裁决：REJECT（单一残余缺陷，最小修订）**，见 §5。R1 六项指定修复（A–F）**全部独立通过**；唯一阻断项是「预览失效后页面要求重新 prepare，但唯一重新准备按钮被禁用」的可达性缺陷。
边界：未执行/未启动该任务；未改源码/库/作者测试/fixture/账本/历史报告；未 build、未 generator、未安装、未部署、未起 server、未发真实付费/业务探针、未读凭证。

## 0. 与 v1 的关系与身份

- v1（`90DED4E0…`/`D56F94FC…`/`8EDF52F2…`）我于 14:40:46 正式 REJECT；账本 `review_history[0]` 原样保留（§8 回读）。本报告是同一 Reviewer 的新一轮复审，不是新成员、不覆盖 v1 报告与探针。
- 作者 v1 证据（`reports/model-003-review*`）**未被改动**：6 个文件字节数与 SHA256 与 14:41 我记录的完全一致（`model-003-review.md` = `3203C06D…`，见 `-r1-review-hashes-utf8.txt`）。
- 作者 R1 交付物改动仅 3 个允许路径；其余 34 个受保护对象零漂移（§2）。

## 1. 实读材料（含版本锚点）

- 账本（只读）：`status=review`、`review=null`、`review_history` 长度 1（v1 REJECT）、`updated_at=15:00:50`、artifacts 六项 R1 文件。
- `reports/model-selection-resumed-brief-model003-r1.md`（81 行，返修简报 A–F）、`reports/model-selection-resumed-brief-model003.md`（v1.2 更正版）、`reports/model-selection-resumed-project-command.md`。
- `artifacts/model-dispatch-frontend-r1-implementation.md`（**作者评审期间仍在编辑**：我先后观测到 21649 B / 24021 B / 24107 B；本报告以代码与产物为准，不以该可变文本为准。写作时锚点 SHA256 = `2E46078E…`）、`-r1-hashes.json`、`-r1-tests-utf8.txt`、作者自建 `-r1-probe-contract-utf8.txt`、作者复制的 `-r1-reviewer-probe-*-utf8.txt`。
- 真实源码：`src/client.js`（1376 行，**整段重读** MODEL-003 组件 600–1042 与 Panel 接线 1357/1361）、`src/p0-api.js`、`src/model-dispatch-{api,store,adapter}.js`、`src/index.js`、`src/p0-store.py:412-427`、`test/model-client.test.js`。
- 已审合同：`artifacts/model-dispatch-capability.md:54,59,64,91-96,106-112,147`。

## 2. 独立复算（我实算/亲跑，未用作者绿结果替代）

证据：`reports/model-003-r1-review-hashes-utf8.txt`、`reports/model-003-r1-review-tests-utf8.txt`。

### 2.1 37 对象 hash 矩阵

- 逐文件实算 37/37 **与作者记录全部匹配**（sha256 + bytes）；与 v1 逐项比较：**仅 3 个允许路径变化**，`protected_unchanged=34`。
- 三路径：`src/client.js` `F9E81B28…`（174329 B）、`lib/client.js` `407F653C…`（174435 B）、`test/model-client.test.js` `B52BDF59…`（38431 B）。
- `test/fixtures/p0-contract/manifest.json` = `F5BCA69C…`、**2123 B**、与 v1 相同；五 JSON 全部不变；七候选 + `src/index.js` 与 M2-R1 已审值相同（`DAE7AF23…`/`E6B53D16…`/`097D3A24…`/`978D2282…`/`7A190348…`/`E6ED19FD…`/`5970ED50…`）。
- 插件树 14:40 之后仅这 3 个文件被写（mtime 扫描），无额外新增/改写。

### 2.2 bundle 内存复算（不运行 build）

按 `scripts/build.mjs:6` 重建 wrapper：`lib_equals_expected=true`，`expected_sha == lib_sha == 407F653C…`，`factory_occurrences=1`。build 次数按「单次写入 + 无非预期中间态」推定，**未重放 build**。

### 2.3 5 客户端测试（我亲跑）

`node --test test/model-client.test.js test/client.test.js test/p0-client.test.js test/manager-client.test.js test/console-navigation.test.js` → **exit 0；tests 36 / pass 36 / fail 0 / cancelled 0 / skipped 0 / todo 0**。

测试集差分（对比 v1 的 25 项）：**未删除任何 v1 断言**——唯一「消失」的 v1 名称是 brief §B 明确要求更正的 `6 …then sends the same request id`，现为 `…sends its OWN request id`，且保留了 v1 全部断言（5 键集合、confirmed、previewId/Hash、控制零调用），只把错误相等断言改为 `assert.notEqual` + UUID 形状（`test/model-client.test.js:326-327`）；新增 11 项 R1-A…R1-F2。

## 3. 真实后端接缝（**我自己的实时捕获 + 我自己的真实模块运行**）

证据：`reports/model-003-r1-review-probe-contract.mjs` → `-probe-contract-utf8.txt`（13 项断言全绿，`dispatch_calls=1`）。做法：vm 运行**当前** `src/client.js`，**动态捕获**它真正发出的字节，再把字节喂给真实 `src/p0-api.js` / `src/model-dispatch-store.js` / `src/model-dispatch-api.js`（不联网、不改仓库）。

| 断言 | 结果 |
|---|---|
| L1 `p0-read` 体携带 `workspaceId`（`{action,contractVersion,workspaceId,workspaceKey,missionIdentity}` 5 键） | ✅ |
| L2 `prepare` 恰 7 键 / L3 `confirm` 恰 5 键 / L4 `taskRef` 恰 7 键 | ✅ |
| L5 confirm 的 `requestId` ≠ prepare 的 `requestId` | ✅（实测两枚不同 UUID） |
| R1 真实 `p0-api` 接受**实时捕获**的 p0-read 体（200/ok） | ✅ |
| R2 真实 `p0-api` 仍拒绝 v1 体（无 workspaceId → 400 `INVALID_FIELD`） | ✅（证明 A 真实存在且已修） |
| R3 真实 dispatch API 接受**实时捕获**的 prepare 体 | ✅ |
| R4 用**实时捕获的 confirm requestId** + 真实 preview 句柄 → `accepted`（不再 409） | ✅ |
| R5 同 ID 同字节重试 → 同一 dispatch、**只创建 1 次** | ✅ |
| R6 第二次 confirm 意图（新 ID）→ 仍返回同一 dispatch、零二次创建 | ✅ |
| R7 复用 prepare 的 ID → 真实 Store 仍 **409 `REQUEST_ID_CONFLICT`** | ✅ |
| R8 status：`hostRequestModel=null` / `verificationStatus=unavailable` / `supplierExecution=unknown` | ✅ |

### 3.1 证据归属（按项目指挥 15:09 指示，严格区分）

- 作者 R1 报告 §1.1/§9 早期版本曾把「捕获」归属为「独立 Reviewer 的 contract probe」；当前版本（`2E46078E…`，15:14 后）已在开头加入**证据归属声明**（第 9–12 行）：两份 `-r1-reviewer-probe-*` 是**作者复制我的脚本、改写输出路径、由作者本人执行**，属作者自检，不等于独立复审。该更正**认可**，但结论仍以我本轮 §3 的实跑为准。
- 事实核对：`artifacts/model-dispatch-frontend-r1-reviewer-probe-contract-utf8.txt` 的 `at=2026-11-20T07:04:28Z`（=15:04:28+08:00）为**作者运行时刻**（我 14:37 的运行输出在 `reports/model-003-review-probe-contract-utf8.txt`，未被覆盖）。该副本的 `real_p0_api.candidate_body` 仍是**我 v1 脚本里写死的旧形状**（无 `workspaceId`），因此其 `CANDIDATE_BODY_REJECTED_BY_REAL_API=true`；**不能用它证明 A 已修**。证明 A/B 已修的独立证据只有两类：①我本轮 §3 的实时捕获+真实模块（L1/L5/R1–R8）；②作者自建探针 E 段（作者自检，仅作旁证）。
- 我**未**把作者任何「14/14」「36 pass」当作本报告的结论来源；§2、§3 的每个数字都来自我自己的命令与脚本。

## 4. 独立对抗性 UI probe（正向安全断言）

证据：`reports/model-003-r1-review-probe-ui.mjs` → `-probe-ui-utf8.txt`（26 项）。本轮断言改为**正向安全**（「句柄仍在 / 预览已失效 / 控件禁用 / 只发一次」为真），不沿用 v1 的「缺陷存在型」极性。stub 的 `p0-read` 按真实 `src/p0-api.js:57` 规则**强制** `workspaceId`，缺则 400，因此 stub 不能再掩盖 A。

| 组 | 断言 | 结果 |
|---|---|---|
| A1–A3 | workspaceId 真实被 stub 校验通过；7/5/7 键；confirm 自有 requestId | ✅ |
| B1–B2 | confirm 网络未知 → 句柄保留；**全新 vm 实例+同一 localStorage** 重挂后恢复；同 ID 重试 body 逐字节相同、只发 1 次 | ✅ |
| C1–C2 | 未决期间路由按钮与任务选择器 `disabled`；强制 `pickRoute` 不改选择并给出「不能静默更换模型」 | ✅ |
| D1–D3 | 成功 prepare 不写存储；未决 confirm 写 1 条主体键记录（`…op.fixture-root|root-session-1|MODEL-003`）；**存储中无冻结正文/`promptText`/`promptHash`**；accepted 只存 dispatchId（无 body）且只提供 status | ✅ |
| E1 | 主体键相同但内部 `workspaceId` 不同的伪造记录**被忽略**（ID 不是授权） | ✅ |
| F1 | 只有 ID 无原 body → 明示「原载荷已不可得」、无重试按钮、只发 `status`（同 dispatchId），零创建 | ✅ |
| G1 | 重读换任务后旧 preview **失效**、勾选清空、confirm 禁用、**零 confirm 发出** | ✅ |
| H1 | 首个 mission 未登记时第二个已登记 mission 可选并成功 prepare（taskRef 来自 mission-2/MODEL-009） | ✅ |
| I1 | 同 tick 双击 confirm → **恰好 1 个请求** | ✅ |
| J1 | confirm 响应在视图切换后落地 → 句柄存 1 次且可查询，无重复请求 | ✅ |
| K1 | 另一 workspace **看不到**该句柄；回到原 workspace **恢复**（主体分区，无越权复用） | ✅ |
| L1–L2 | 仅两条 exact 路由、控制零调用、无 `inherit`；完整正文可见、三态分离、无 verified 措辞 | ✅ |
| M1 | 409 后页面标记预览过期 | ✅ |
| **M2** | **缺陷观察**：此时「准备冻结预览」被禁用（`preparedAfter409=false`） | ⚠ |
| M3 | 唯一 in-session 逃生路径是**重新点模型**（未在文案披露） | ⚠ |
| **M4** | **缺陷观察**：confirm 侧 409 同样使重新准备按钮不可用 | ⚠ |
| M5 | 观察：accepted 后「确认创建并下发」仍可用（第二次意图被服务端幂等，零二次创建） | ⚠ |
| N1 | 观察：解析任务被自动替换时横幅消失，但记录保留，切回该任务即恢复 | ⚠ |

说明（自我更正）：在 G 组的序列里我曾观察到「重新点模型后 stale 未清」，经与 M3（409 路径）对照及代码顺序分析，判定为**我 harness 延迟 effect 执行顺序造成的伪影**，不计入产品缺陷；产品在 409 路径下 re-pick 后确可再准备（M3）。另一次 D1 首轮失败也是我假设错误（成功的 prepare 本就不写存储），已修正重跑，均不当作产品问题。

## 5. 发现与裁决

### 5.1 阻断项（唯一）：预览失效后「要求重新 prepare」与「准备按钮被禁用」自相矛盾

- 现象：`409 SOURCE_OR_TEMPLATE_CHANGED`（prepare 侧 `src/client.js:842`、confirm 侧 `:889`）或绑定变化（:775-777）都会置 `previewStale=true`。页面提示「预览已过期（SOURCE_OR_TEMPLATE_CHANGED）：必须重新准备预览后才能确认。」（`:1002`）与「预览已过期，必须重新准备。」（`:950`），但 `canPrepare` 含 `!previewStale`（`:714`），而「准备冻结预览」按钮 `disabled: busy || !canPrepare`（`:949`）→ **页面要求用户按的按钮恰恰是禁用的**。
- 可达性：只有两个未披露的逃生口——①重新点一次同一模型（`pickRoute` 在 `:925` 清 `previewStale`）；②重挂视图/刷新（组件态复位）。`loadSource` 与 mission/task 切换都**不清** `previewStale`（`:976-979`），因此「读取任务来源→重新准备」这条最自然的路径也走不通。
- 独立证据：`-probe-ui-utf8.txt` 的 M1/M2/M4（`prepareDisabled=true`、`preparedAfter409=false`）；G2 同现象（准备按钮在失效后禁用）。
- 影响：两次确认的核心保护是「来源变化即失效并重来」，而重来动作在 UI 上不可达；在并发改账本（409）这一**最可能出现**的失败路径上，操作员会被卡住或被诱导去点模型按钮（等于在过期状态下重新选路），与 brief §3.5/§D「要求重新 prepare」的语义不符。
- **我的责任**：该缺陷在 v1 即已存在（v1 的 `canPrepare` 同样含 `!previewStale`），我 v1 复审的 F1 只验了「过期+confirm 禁用」，**未验重新准备是否可达**，属我上一轮的漏检，本轮补正并如实记录。

### 5.2 最小修订（一行级）

1. 让「重新准备」可达：从 `canPrepare` 移除 `!previewStale`（保留 confirm 侧的 `!previewStale` 门禁），或新增「重新准备（将替换旧预览）」按钮并在 `pickRoute`/`loadSource` 成功时清除 stale；二者任选其一，但必须使 409 与绑定变化两条路径在**页内**可完成「重新准备→勾选→确认」，不得依赖未披露的模型重选或刷新。
2. 增/改测试：prepare 409 后「准备冻结预览」可用并能成功再 prepare；confirm 409 后同；绑定变化后同；并断言 confirm 在 stale 期间仍禁用（防回归）。
3. 文案与行为一致（随修）：`previewStale` 时 `:950/:1002` 的提示应与实际可达动作一致。

### 5.3 非阻断观察（建议同期处理，不单独阻塞）

- **P3-a**：accepted 后「确认创建并下发」仍可用（`:1021` 未含 `blockedByOperation`，而 `:879` 已置 operation）。服务端对同 preview 的再次 confirm 返回同一 dispatch（我 R6 实测零二次创建），故非安全问题，但与横幅「存在未决请求…必须先重试或查询」自相矛盾，建议置 `disabled`。
- **P3-b**：解析任务被自动替换时（`:698` 回退 `registeredTasks[0]` → `:710` subjectKey 变化），未决横幅消失；记录仍在、切回该任务即恢复（N1），但界面不提示「其他主体仍有未决」。建议加一条聚合提示或锁定自动回退。
- **P3-c**：横幅称「不允许更换模型/任务/根会话/工作区」（`:955`），但页头工作区选择器并未被 operation 禁用（`:1357`，只受 `busy`）。实际行为安全（主体分区 + 可恢复，K1），属**文案强于实现**，建议改成「切换后请回到原主体继续处理」。
- **文档修正（非产品）**：`artifacts/model-dispatch-frontend-r1-hashes.json:10` 与 `-r1-hashes.mjs:44` 的 reviewer 会话 ID 少末尾一位（`…5c89949371f`，应为 `…5c89949371f7`），属笔误，建议随下次提交更正；作者实现报告正文第 5/11/190 行的 ID 是完整的。作者报告现在也已正确声明其 probe 副本为**作者自跑**（第 9–12 行）。

## 6. AC 与 R1 修复项逐条

账本 AC（未变）：`已配置可用模型选择和显式继承可读预览；真实调用受控分派；所选及hostRequestModel分离；错误不静默fallback`

| 项 | 判定 | 依据 |
|---|---|---|
| 已配置可用模型选择 | 通过 | 候选仅 `allowedRoutes`；H1/L2 |
| 显式继承可读预览 | 通过（只读展示，不发 inherit） | `:982` 文案；L1 体无 inherit |
| 真实调用受控分派 | **通过（候选实现层）**：真实后端接受实时捕获的 prepare/confirm，1 次创建 | §3 R3–R7 |
| 所选 / hostRequestModel 分离 | 通过 | L2 / R8 |
| 错误不静默 fallback | 通过 | A3、F1、G1；错误码原样；无自动换模 |
| R1-A p0-read 带 workspaceId | **通过** | L1/R1/R2 |
| R1-B confirm 独立 requestId | **通过** | L5/R3–R7、A3 |
| R1-C 未决句柄不丢且可恢复 | **通过** | B1/B2、C1/C2、D1–D3、E1、F1、J1、K1 |
| R1-D preview 绑定 taskRef/root | **通过（安全侧）** | G1；但恢复动作不可达（§5.1） |
| R1-E 多 mission 不挡死 | 通过 | H1 |
| R1-F 双击一次请求 + 根会话可核对 | 通过 | I1；`:978` 展示可选根会话与更换指引 |

## 7. 证据文件（本次新增，均 `model-003-r1-review` 前缀；不覆盖 v1）

- `projects/workbench-p0/reports/model-003-r1-review.md`（本文）
- `-r1-review-hashes.mjs` / `-r1-review-hashes-utf8.txt`（37 对象 + v1 差分 + bundle + v1 证据未被改动）
- `-r1-review-probe-contract.mjs` / `-probe-contract-utf8.txt`（13 项，实时捕获 → 真实后端）
- `-r1-review-probe-ui.mjs` / `-probe-ui-utf8.txt`（26 项正向安全断言，含 4 项观察）
- `-r1-review-tests-utf8.txt`（5 文件独立重跑，exit0，36/36/0/0）

未改任何源码、库、作者测试、fixture、账本、v1 报告或 v1 探针。

## 8. 门与边界

- ① 候选实现独审：本轮结论 **REJECT（单一残余）**；返修后只需窄复验 §5.2。
- ② 真实运行创建接收：**未验**（无真实 Host/成员/HTTP）。
- ③ 本次请求模型证据：**无**（`hostRequestModel=null`、`verificationStatus=unavailable`）。
- ④ 供应商实际执行：**unknown**。
- 未做：build、generator、安装、部署、server、真实付费/业务探针、凭证读取；VM/React stub 不等于真实 GUI/Host/Schema；`src/index.js` 未 advertise `model-dispatch`（仍为作者已披露的依赖面，服务端 503/403 为真实门）。

## 9. 正式记录与回读（`review-task` 之后）

执行（唯一一次）：`.\team.cmd review-task workbench-p0 MODEL-003 --reject --reviewer MODEL-003-reviewer-7fdf6822-221b-4b67-bf1a-5c89949371f7 --feedback "<§5 摘要>"` → 输出「审核结果: 退回修订」、exit 0。

回读（`tasks.json` + `events.jsonl`，只读，15:16:05）：

- `status=blocked`；`assignee` 未变（根前缀标签，未手改）；`updated_at=2026-11-20T15:16:05+08:00`。
- `review={"approved": false, "reviewer": "MODEL-003-reviewer-7fdf6822-…"}`；`review_history` **长度 2**：`[0]` = v1 REJECT（14:40:46，1512 字符，原样保留）、`[1]` = 本轮 R1 REJECT（15:16:05，1720 字符）。**v1 结论未被覆盖**。
- `events.jsonl` 末条：`task.reviewed MODEL-003 approved=false reviewer=…7fdf6822… at=15:16:05`。
- 复审关闭时再次实算：37/37 匹配、34 保护不变、manifest 2123B/`F5BCA69…` 不变；代码 mtime 仍为 `test 14:55:00 / src 14:56:24 / lib 14:56:29`（作者 15:14 之后的编辑只涉及 `.md` 报告文本，未动被审代码）。
- `artifacts` 仍为作者提交的 6 个 R1 路径，未改。

未做：未 approve、未 `start-task`/`complete-task`/`finish-project`、未启动 INTEGRATE-001/QA-001、未改 brief/账本 AC/决策、未改作者产物。返修须由总指挥安排（原作者 `4349ba0a` 或新会话）先 `start-task`，修 §5.2 后再 `complete-task --needs-review`；届时只需窄复验 §5.2 与 §7 的不变量。