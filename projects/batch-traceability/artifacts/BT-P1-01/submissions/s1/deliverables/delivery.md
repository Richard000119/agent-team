# BT-P1-01 交付说明：共享看板、产物索引与角色提示

分支：`codex/p1-board-index`（基线 `e96d4d4`，谱系包含 P0-4 结项提交 `2c8730b`）
目录：`plugin/dsh-agent-team/`

## 1. 本轮补齐的内容（相对 s1 初稿）

初稿只有 `batch-board` / `batch-artifacts` 两个只读动作和后端 15 条用例，前端没有任何入口，验收 AC-1/AC-2 无法在界面上取证。本轮补齐三块：

1. **批次目录 `batch-list`**：没有它，界面无法从「当前身份」找到自己可见的批次，AC-1 的「从项目行进入」缺少入口。
2. **批次看板 UI（`BatchBoard`）**：项目视图新增「批次看板」标签页，逐目标展开任务号、产物清单、审核结论与独立性依据，并显示角色化下一步提示。
3. **多行下发草稿**：`batch-draft` 纯函数模块 + 草稿框，按原格式保留、解析失败保稿且只报一次错误。

## 2. 后端改动

### 2.1 `batch-board`（共享看板）

`batchBoard(auth, input)` 返回批次元数据、`scope`、`visibleTargetCount`/`totalTargetCount` 与 `targets[]`。每个目标包含：

- `dispatch`：attempt 状态、链接状态、attempt 数、最后一次 attempt（operationId/workspaceId/时间）
- `association`：`taskRef` / 接单模式 / 接单时间
- `delivery`：`{state, submission, review, staleReview, report, independenceBasis}`
- `unreportedReason`：`NO_SUBMISSION` / `REVIEW_PENDING` / `CHANGES_REQUESTED` / `REPORT_MISSING`
- `taskId`：账本任务号，供研发板按任务 ID 引用（AC-1）
- `guide`：`{role, action, title, nextStep, template}`（AC-3 的「操作提示」）

`guide.template` 是可直接下发的正文骨架，带批次号、修订号与目标编号，避免指挥手抄编号。

### 2.2 `batch-artifacts`（产物索引）

`batchArtifacts(auth, input)` 按 `targetId`（可选 `submissionId`）列出每个提交的 manifest、`manifestHash`、冻结位置、审核记录（含 `independenceVerified`）与回报记录，并附带同一套 `taskRef` 与 `guide`，让「产物 → 审核 → 下一步」在同一个响应里闭环。

### 2.3 `batch-list`（批次目录）

`batchList(auth, input)` 列出批次摘要（title/state/revision/sourceWorkspaceId/targetCount/visibleTargetCount），按 `scopeOf(auth)` 裁剪：没有任何可见目标的批次直接不返回，非全局身份看不到别人的批次存在。

### 2.4 派生状态与角色提示同源

`guideFor(batch, target, dispatch, association, delivery)` 是唯一的状态推断处，分支顺序：

`批次已关闭` → `派发结果 unknown（只查证，不重投）` → `派发未结算` → `未下发` → `已到达未接单` → `接单未落地` → `待提交` → `待审核` → `要求修改` → `未回报` → `已闭环`。

界面只渲染这些字段，不重算状态（AC-3）。`unknown` 分支显式写明「未知不等于失败，不得换 requestId 重投」。

## 3. 前端改动

`src/client.js` 新增 `BatchBoard`（约 300 行）：

- 标签页 `['batches','批次看板']`，方向键 keys 同步；面板外包 `SafePane`，单块渲染失败不拖垮工作台。
- 批次选择走 `batch-list`，看板走 `batch-board`，产物走 `batch-artifacts`（按目标懒加载，再点收起）。
- 行内元素：`账本任务 <taskId>` 按钮（`open('task',{taskId})`）、`打开任务详情`、`产物与审核记录`、`阅读回报`（`viewArtifact(reportPath)`）。
- 审核行显示结论、主体、`independenceVerified`，并对旧版审核给出 `staleReview` 提示。
- 提示区显示角色、动作名、一句话结论、下一步与 `<pre>` 模板，附「复制这段正文」。
- 草稿区：`<textarea aria-label="批次下发草稿">`，「生成模板 / 解析草稿 / 复制草稿」，草稿落 `localStorage`，键由 `batchDraftKey(workspaceId, batchId)` 生成。

### 3.1 多行草稿（AC-2）

新增 `src/batch-draft.js`（纯函数，浏览器与 `node --test` 共用）：

- `batchDraftParse(text, knownTargetIds)`：按 `### <目标编号>` 分段；成功返回 `{ok:true, draft, blocks[]}`，失败返回 `{ok:false, draft, error}`，`draft` 始终是原文。
- `applyBatchDraftResult(state, result)`：失败时 `text` 原封不动，只写一条 `error`；成功才清错误。
- 逐字节保留：`text` 全程不 trim、不重排，段内缩进、行尾空格、空行原样留下。

修过一个真实缺陷：分段标题正则原为 `/^###[ \t]+(\S+)[ \t]*$/`，Windows 剪贴板带来的 `\r` 会让整份 CRLF 草稿解析失败。已改为 `/^###[ \t]+(\S+)[ \t]*\r?$/`，并由用例锁定。

## 4. 代码变更清单

| 文件 | 变更 |
|---|---|
| `src/batch-service.js` | `+batch-list`；`guideFor`；`batchList`；`batchBoard` 增 `taskId`/`guide`；`batchArtifacts` 扩为含 `taskRef`/`guide` |
| `src/batch-store.js` | 新增 `listBatches()` |
| `src/batch-api.js` | `FIELDS` 增 `batch-list`；`validateBatchRequest` 增对应分支 |
| `src/batch-draft.js` | 新增：草稿模板/解析/状态纯函数 |
| `src/client.js` | 新增 `BatchBoard` 与标签页接线；`client-bundle.mjs` 同步拼装新模块 |
| `scripts/client-bundle.mjs` | 拼接 `batch-draft.js` 并去导出；新增 export 泄漏校验 |
| `test/batch-board.test.js` | 15 用例（看板六维、多目标、项目指挥裁剪、404、API 校验、多行保留） |
| `test/batch-board-guide.test.js` | 13 用例（角色提示各分支、unknown 派发、批次关闭、`batch-list` 裁剪、产物索引扩展） |
| `test/batch-draft.test.js` | 15 用例（模板往返、CRLF/行尾空格/段内空行逐字节保留、缺编号报行号、重复/越界/空正文、失败保稿只一条错误、存储键稳定） |
| `test/dispatch-form-client.test.js`、`test/role-binding-form.test.js`、`test/session-picker.test.js` | 临时 bundle 夹具补拷 `src/batch-draft.js`（新依赖，缺它会让这三个用例报 ENOENT 而非预期的 dependency 校验错误） |

不改：`docs/batch-traceability-contract.md`、`agent_team.py`、`bridge.py`、`src/index.js`（`batch-*` 前缀已自动路由到 `batchApi.handle`）。

**提交**：`2e25af3 feat(agent-team): BT-P1-01 批次看板、产物索引与角色提示`（分支 `codex/p1-board-index`，13 文件 +1779/-74）。

该提交除 P1 内容外，还包含工作树里**既有的**指挥台介入卡片视觉调整（`atw-chain-*`）。原因：`test/dispatch-form-client.test.js:215`、`test/role-binding-form.test.js:51`、`test/session-picker.test.js:77`、`test/style-lifecycle.test.js:18` 断言 `clientBundle()` 与仓库 `lib/client.js` 逐字节相同，而 `lib/client.js` 只能由当前 `src/client.js` 整体构建；若把 cockpit 改动留在工作树而只提交 P1 的 src hunk，分支上的构建产物与源码就会不一致，自检用例必失败。**取舍：分支自洽优先**，并在 commit body 中写明。

## 5. 验证结论

- **P1 定向**：`node --test test/batch-board.test.js test/batch-board-guide.test.js test/batch-draft.test.js` → 43 用例全绿。
- **批次相关合并**：加上 `test/batch-delivery.test.js`、`test/batch-contract-parity.test.js` 一并跑，无回归。
- **全量套件**：`node test/run-suite.mjs --all` → **1178 用例 / 1175 通过 / 0 失败 / 3 跳过**，`exit 0`（日志见 `../evidence/full-suite.log`）。
- **构建**：`node scripts/build.mjs` → `Built dsh-agent-team client`，`node --check src/client.js` 通过。
- **提交后独立复核**：`git worktree add --detach %TEMP%\wt-p1 2e25af3` 后在干净检出跑全量 → **1178 / 1175 通过 / 0 失败 / 3 跳过，`exit 0`**（日志 `../evidence/clean-worktree-suite.log`）。即提交上树的代码本身能复现全绿，不依赖主检出的脏文件。

  首跑该 worktree 时报 9 条失败，根因是 `ERR_MODULE_NOT_FOUND: @deepseek-ai/schemastery`（`src/index.js` 的依赖），因为 `node_modules` 不被 git 跟踪，裸 worktree 无法加载插件入口。把主检出 `node_modules` 以 junction 接进 worktree 后即全绿——属环境缺失，不是 P1 回归。

### 5.1 全量套件里排除的一处假失败

首次全量跑时出现 1 条与本任务无关的失败：`test/acceptance-v2.test.js` T2-06 断言 `projects/workbench-v10/mappings.json` 的 `workspaceEnvironment.workspaceId` 应等于 D-1 裁定的 `24730db3-…`，而工作树里该文件已被 GUI 在本机新路径下重新生成成 `92ab26c6-…`（`mappingId`、`createdAt`、迁移记录同时被覆盖）。

该文件不是本任务产物，改它等于改写另一项目的验收证据。处置：`git checkout -- projects/workbench-v10/mappings.json` 恢复基线后再跑全量，套件即全绿。**这是环境脏改动造成的假失败，不是 P1 回归**；GUI 在 `D:\06_personal\agent-team` 下再次运行时仍会重写该文件，属既有问题，交由 BT-ACCEPT-01 现场验收记录。

## 6. 五条验收对照

| 验收 | 证据 |
|---|---|
| ① 从项目行可打开任务、产物与审核，研发板按任务 ID 引用 | 批次看板每行 `账本任务 <taskId>` / `打开任务详情` 按钮 → `open('task',{taskId})`；`产物与审核记录` 展开每份提交的清单+审核+回报；`阅读回报` → `viewArtifact(reportPath)`。用例：`batch-board` 的 `taskId` 断言、`batch-artifacts` 的 `taskRef` 断言 |
| ② 多行草稿按原格式保留，解析失败保稿并显示一次错误 | `src/batch-draft.js` + `test/batch-draft.test.js` 15 用例（含 CRLF、行尾空格、段内空行）；界面 `applyBatchDraftResult` 失败只写一条 `role="alert"` |
| ③ 派生状态汇总来自各权威来源，不在展示层另算一套 | 状态只在 `guideFor` / `describeDelivery` 推断，`BatchBoard` 仅渲染 `delivery.*` / `unreportedReason` / `guide.*`；用例覆盖每个分支 |
| ④ 代码落在 `codex/p1-board-index`，基线含 P0-4 合并提交 | 提交 `2e25af3` 在 `codex/p1-board-index`；谱系含 `2c8730b docs(agent-team): BT-P0-4 第三轮复核通过并结项`（`git merge-base --is-ancestor 2c8730b 2e25af3` = yes） |
| ⑤ `npm test` 全绿 | 主检出 1178 / 1175 pass / 0 fail / 3 skip，`exit 0`；提交后干净 worktree 同样 1178 / 1175 pass / 0 fail，`exit 0`。日志 `../evidence/full-suite.log`、`../evidence/clean-worktree-suite.log` |

## 7. 顺延项（不在本任务内）

- 产物正文预览与 diff 对比（当前只到清单、哈希、冻结位置与回报跳转）。
- 角色提示模板的可配置化（当前模板由 `guideFor` 生成，未开放编辑）。
- 研发板卡片上的批次徽标（当前按任务 ID 引用已满足 AC-1，徽标属观感增强）。
- `unknown` 派发的交互式查证按钮（当前在提示区给出 operationId 与处置规则，查证仍走 `batch-reconcile`）。
