# BT-P0-4 复核答复：s2 changes_requested 的修复交付（s3）

- 提交版本：`s3`（承接 s2 的 `route-a-delivery-wiring.md`）
- 复核来源：`artifacts/BT-P0-4/submissions/s2/review/review-report.md`（结论 changes_requested，3 项阻断 + 8 项非阻断）
- 代码提交：`4ca5051 fix(agent-team): P0-4 复核阻断项修复（自审锚点、回报版本、生产接线）`
- 包：`output/p0-4-review2/dsh-agent-team-0.7.0-rc.56.tgz`，632189 字节，SHA-256 `da6aa80c08eb5b454c5d9dd8b176dc559a36266ac771102113620d534468a475`
- 测试：定向 20/20 通过；全量 1132 项 / 1129 通过 / 0 失败 / 3 跳过（证据见 `evidence/`）

## 阻断项处置

### B-1 自审可绕过（三类主体键没有统一锚点）

复核实测的两条路径都已封死：

| 复核给出的绕过 | 现在的行为 | 落点 |
| --- | --- | --- |
| 同一 session 先以 `principalKey:'user:alice'` 提交，再带 `slot:'overall-commander'` 不带键审核 | 409 `SELF_REVIEW_FORBIDDEN` | `src/batch-service.js:123`、`:1015` |
| owner 提交、总指挥会话审核 | 409 `SELF_REVIEW_FORBIDDEN`（owner 提交须由另一登记审核主体复核） | `src/batch-service.js:1015` 后置判定 |
| 未登记会话审核 | 403 `PRINCIPAL_REQUIRED` | `src/batch-service.js:165` `assertReviewer` |

做法：
1. 会话成为主体的锚点。`principals` 表新增 `session_id`（`src/batch-store.js:348` 旧库 `PRAGMA table_info` 检测后 `ALTER TABLE` 迁移；`:175` 建索引），登记时可声明 `sessionId`，同一会话二次绑定另一个主体被拒 409 `SESSION_ALREADY_BOUND`（`src/batch-service.js:844`）。
2. `principalOf` 在 owner 分支之后、`session:<id>` 兜底之前先查会话绑定（`src/batch-service.js:123`）。因此带槽位、不带 `principalKey` 的调用会被解析回已登记主体，而不是新造一个 `session:<id>` 身份。
3. `assertReviewer` 取消 `overall-commander` 免登记通道（`src/batch-service.js:165`）：指挥槽位不是独立主体，免登记会让同一会话切权直接变成自审。
4. `taskReview` 判定顺序固定为：主体键相同 → 会话号相同 → 审核资格 → owner 提交保护，四道任一命中即 409。

新增用例 `test/batch-delivery-identity.test.js`（4 例）逐条复现复核给出的绕过：
`task-review 同一会话切指挥槽位仍判自审`、`task-review 未绑定会话无审核资格`、`task-review owner 提交不能被控制台或指挥槽位自行复核`、`一个会话只能绑定一个受信主体`。

### B-2 汇总把未回报算成已交付

- `store.latestReport(batchId, targetId, submissionId)` 改为按提交版本过滤（`src/batch-store.js:645`），不再跨版本按 `report_revision DESC` 混排。
- `describeDelivery` 的 `report` 只采纳「属于当前提交版本、且 `reviewId` 等于当前通过审核」的回报，否则为 `null`（`src/batch-service.js:1202`）。
- `parentReportId` 只在同一提交版本内取上一版（`src/batch-service.js:1166`），新版首版回报的 `reportRevision` 从 1 起、`parentReportId` 为 `null`。

回归用例：`回报与未回报状态按提交版本隔离，不继承上一版回报`——新版通过但未回报时 `delivery.report === null`、`batch-summary.unreported = [{targetId:'ws-a',reason:'REPORT_MISSING'}]`；新版首版回报 `reportRevision === 1` 且 `parentReportId === null`。

### B-3 生产未接线 `principalKey`

复核指出 `owner-registration` 来源在生产不可达，只有测试能走到 `grantOf`。两条入口都补上了：

1. 模型工具面：`src/session-link-tools.js:25` 起注册 `batch_task_submit` / `batch_task_review` / `batch_report_target` 三个工具，调用时携带宿主注入的会话主体；`session-link-integration.test.js` 的工具清单断言由 13 增至 16。
2. 控制台面：`src/index.js:450` 定义 `BATCH_CONSOLE_ACTIONS`，`:1131` 的 HTTP 路由条件改为 `batch-` 前缀或该集合命中，`principal-register` / `principal-revoke` / `task-submit` / `task-review` / `batch-report-target` / `batch-summary` 不再因为缺少 `batch-` 前缀而 404。

会话主体进入 `taskReview` 后走会话绑定解析（B-1 的锚点），因此「登记执行人 + 另一登记审核人」这条生产路径可实际走到，不再只有 owner 一种键。

## 非阻断项处置

| 编号 | 问题 | 处置 |
| --- | --- | --- |
| N-1 | `basename` 覆盖导致清单两行同 path | 冻结时保留源文件在工作区内的相对路径，目标目录按相对路径重建（`src/index.js:408` 附近） |
| N-2 | 冻结失败留孤儿目录 | 未处理，保留为已知限制：冻结目录在提交事务失败时可能残留，不影响清单哈希 |
| N-3 | `resolveInsideRoot` 纯词法，junction 逃逸 | 追加 `realpathSync(root)` / `realpathSync(target)` 真实路径前缀校验，越界与不可读都判 400 `INVALID_FIELD`（`src/index.js:63`） |
| N-4 | `retryTracker` 返回 false 仍 200 | 改为 503 `TRACKER_RETRY_FAILED`（`src/batch-service.js` 重放分支） |
| N-5 | tracker `record_batch_review` 同 ID 无条件 no-op | 未处理，保留：审核记录写入以批次侧 `reviews` 表为准，tracker 只是镜像 |
| N-6 | 唯一索引兜底抛裸 SQLITE | `insertReview` 包 try/catch，唯一约束冲突转 409 `REVIEW_CONFLICT` |
| N-7 | `verified` 无本地复核 | 未处理：`verified` 恒由宿主声明决定，登记来源一律 `false`，汇总固定标注「未核验」 |
| N-8 | `writeSummary` 不返 sha256 | 返回 `{path, sha256}`（`src/index.js:441`） |

N-2 / N-5 / N-7 保留为已知限制，均不改变「未核验不得声称已核验」与「不得据此关批」的对外口径。

## 仍属未核验的部分（不得据此关批）

1. 真实宿主上的稳定主体一致性（同一主体跨会话归一、两主体可区分）仍未在真实 DSH 采集，来源恒为 `owner 登记`，`independenceVerified` 恒 `false`。
2. LiveShare 三元组探针仍为并行加固项，未接入交付判定。
3. 生产环境的「两个独立已登录主体」现场证据缺失，路线 A 的过渡性质不变。

## 复核请求

请按同一批判定点复审 `4ca5051`，重点确认：B-1 的三条绕过路径是否全部关闭、B-2 的跨版本回报是否不会再被当成已交付、B-3 的两个入口是否能实际走到登记主体分支。
