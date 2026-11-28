# BT-P0-4 路线 A 交付说明（owner 登记受信主体）

提交：`82d4b23 feat(agent-team): P0-4 交付/独审/回报按 owner 登记受信主体落地`
分支：`codex/p0-4-delivery-review`（基线含 P0-3 合并提交 `671dc53`）
包：`output/p0-4-delivery/dsh-agent-team-0.7.0-rc.55.tgz`（SHA-256 `3708e23108cb84cae8383861f8d3ee55c53b366c7691faddfed017618f28aafe`）

## 1. 契约变更（为什么会变）

s1 的证据把问题钉在宿主入口上：普通 Fetch 只接受 `{kind:"owner"}` peer
（`dsh-client-connection/lib/index.js:830`），带 `providerId/tenantId/subjectId`
的 `share-viewer` 只能走实验性 LiveShare（`dsh-api-session-controller/lib/typert.host.js:3532,3984`）。
契约 §7 原文要求 P0-4 开工前先拿到真实稳定主体，于是整条交付链路被身份预检卡死。

路线 A 的处理是把身份来源拆成两级（契约 §7 + 新增 §7.1）：

- 宿主可解析时用宿主主体（`host-live-share` 三元组哈希），标为已核验；
- 宿主不可解析时用 **owner 登记受信主体**（`principal-register`），
  来源标 `owner-registration`，`independenceVerified` 一律 `false`，
  汇总与关批必须显示「独立性依据：owner 登记（未核验）」。

只新增可选字段（`identitySource`/`principalKey`/`independenceVerified`/`reportRevision`）
与可选动作，未改动 §2 实体与 §3 状态派生表；LiveShare 探针保留为并行加固项，
不再是交付链路的开工前置。

## 2. 实现面

存储 `src/batch-store.js`：新增 `principals` / `submissions` / `reviews` / `reports` 四表。
`reviews` 上有 `reviews_one_approved ... WHERE decision='approved'` 部分唯一索引，
同一提交版本不可能留下两条通过记录。

服务 `src/batch-service.js` 新增六个动作：

| 动作 | 关键判定 | 拒绝码 |
| --- | --- | --- |
| `principal-register` | 仅管理范围可登记；范围内目标必须存在 | `TARGET_NOT_FOUND` |
| `principal-revoke` | 撤销后立即失去执行/复核资格 | `PRINCIPAL_NOT_FOUND` |
| `task-submit` | 必须先有关联任务；证据先冻结再登记 | `ASSOCIATION_REQUIRED` / `EVIDENCE_FREEZE_FAILED` |
| `task-review` | 主体键相同即拒；旧提交版本不作数 | `SELF_REVIEW_FORBIDDEN` / `SUBMISSION_STALE` / `REVIEW_CONFLICT` |
| `batch-report-target` | 必须引用当前通过审核的提交 | `REVIEW_NOT_FOUND` / `REVIEW_REQUIRED` / `REVIEW_STALE` / `REPORT_CONFLICT` |
| `batch-summary` | 逐目标列未回报原因，落控制根 | `SUMMARY_WRITE_FAILED` |

独立性判据是**主体键**而不是会话：`independenceOf()` 比较
`submission.principalKey` 与 `reviewer.key`，同一主体换一场会话仍然判自审
（用例 `task-review 同一主体换会话仍判自审`）。

提交顺序固定为「先冻结、后登记」：`freezeArtifacts` 把校验过的文件复制到
`artifacts/<taskId>/submissions/<submissionId>/{deliverables,evidence}/`，
按清单计算 `manifestHash = sha256(JSON([{path,role,sha256,size}]))`，
再在同一个批次事务里写 submission + operation + audit 并 bump 修订号，
最后才写 tracker。tracker 失败时操作标 `needs-recovery`，同一 `requestId`
重放会走 `retryTracker` 而不是重复插入。

API `src/batch-api.js` 为六个动作加字段白名单与取值校验（角色、来源、清单条目、
审核结论、遗留项数量、修订号安全整数），错误体透出 `currentSubmissionId`。

生产接线 `src/index.js` 注入五个端口：`freezeArtifacts`、`recordSubmission`、
`recordReview`、`readEvidenceFile`、`writeSummary`；路径一律经
`resolveInsideRoot()` 限制在工作区内；`src/workspace-context.js` 增加
`batch-task-submit` / `batch-task-review` / `batch-report-target` 三个
`ledgerWrite` 能力。

`src/bridge.py` 新增 `batch-task-submit` / `batch-task-review`：先用 p0 identity 库
复核 binding、mission generation、task entity+generation、项目绑定，再在
`module.project_lock(project)` 内调用 tracker 的
`record_batch_submission` / `record_batch_review`。tracker 侧把记录写进
`task["batch_submissions"]` / `task["batch_reviews"]`，同 ID 重放幂等，
同 ID 换清单哈希直接报错，不静默覆盖。

## 3. 退化与未核验项

- 未注入端口时（`actionAvailable()`）交付动作不外露，`capabilities.actions` 里就没有，
  调用返回 `TRACKER_UNAVAILABLE`；用例 `未注入交付端口时不外露交付动作` 守住。
- 本版**没有**在真实 DSH 上完成主体核验：`independenceVerified` 恒为 `false`，
  这是设计上如实标注，不是遗漏。真实宿主核验仍按 s1 的
  `evidence/typert-principal-probe.md` 现场步骤推进。

## 4. 待独立复核

本提交的作者会话不能作为复核主体（契约 §7.1 自审禁止）。复核请核对：
契约 §7/§7.1 与实现的对应关系、`SELF_REVIEW_FORBIDDEN` 是否只按主体键判定、
证据冻结是否先于登记、tracker 失败重放是否只写一次、汇总是否始终带未核验标注。
