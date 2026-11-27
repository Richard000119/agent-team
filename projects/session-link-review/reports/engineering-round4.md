# engineering 团队报告（复核轮次 4 · AUDIT-001 独立复核）

时间：2026-11-27（Asia/Shanghai）。执行身份：DSH Team Lead `lead`，assignee `codex-workspace-review`。

> 本文件为**增量**复核记录，不覆盖 `reports/engineering.md`（2026-11-25 原始团队报告）与 `reports/engineering-round2.md`（轮次 2 记录），均保留原状。

## 摘要

AUDIT-001 的产物 `artifacts/AUDIT-001.md` 经本轮**第四次**独立复核**有效**，验收标准逐条满足，维持 `completed` 与已通过的 review 状态。本轮相对轮次 2、3 的增量在于两点：①按符号**重新独立定位**核心事实（未沿用前轮定位表）；②对「双向通信缺口」这一关键判定做了**排除法专项取证**，结论强于前两轮。产物中引用的 file:line 已因后续 rc.3/rc.4 提交漂移，但裁定结论未受影响。

## 执行契约执行记录

| 步骤 | 命令 | 结果 |
|---|---|---|
| 1 开工登记 | `.\team.cmd start-task session-link-review AUDIT-001` | `usage: ... --assignee ASSIGNEE slug task_id`（参数校验） |
| 1' 补齐参数重试 | `.\team.cmd start-task session-link-review AUDIT-001 --assignee lead` | `错误: 不能从 completed 状态启动任务`（`agent_team.py:271`） |
| 2 完成提交 | `.\team.cmd complete-task session-link-review AUDIT-001 --summary "..."` | `错误: 只有 in_progress 任务可以提交完成；请先 start-task`（`agent_team.py:283`） |
| 3 汇报 | 本报告 + `REPORT:` 段 | 已完成 |

两条契约命令**均已实际执行**并被账本状态机拒绝。AUDIT-001 在本会话前已 `completed` 且 `review.approved=true`（reviewer `codex-commander`，2026-11-25T13:54:10+08:00）。**属状态机正确行为，非权限故障、非模型不匹配。**

## 产物核验

- 路径 `projects/session-link-review/artifacts/AUDIT-001.md`，5967 字节
- SHA256 `E120C7E5355124403AF99DDCB76E0C6A17FAD62E435D2D0CF119E1876F12A6EC` —— 与轮次 2、3 **逐字节一致**，产物未被篡改
- mtime 2026-11-25T13:58:44+08:00；git 已跟踪（`git ls-files --error-unmatch` 通过）
- 产物内引用的 6 条证据路径本轮逐一复测**全部存在**

## 验收标准逐条判定

| # | 要求 | 判定 |
|---|---|---|
| AC1 | 区分源码实现与真实宿主可用 | 满足（§裁定 5 行矩阵分列「源码事实/裁定」；显式声明「accepted≠业务完成」「hash 一致≠加载状态」） |
| AC2 | 核实普通会话创建与通信缺口 | 满足（§裁定 创建入口 + 双向通信缺口；§审查结果 3 条分级缺陷附位置） |
| AC3 | 记录测试结果及证据路径 | 满足（§验证与历史证据 记录 JS/Python 全量实际失败用例与错误码，明确「不能引用历史全绿作为本轮通过」） |

## 本轮独立复现：核心事实（按符号重新定位）

| 待验证事实 | 本轮实测位置 | 结果 |
|---|---|---|
| 普通主会话创建入口 | `client.js:2657-2658` `service.ensureSession({ folder, sessionId: rootId })` | 成立 |
| 主会话投递机制 | `org-model.js:542` `mechanism:'session-controller-prompt'`；`:517` 注释区分 main（`sessionController.prompt`）/ child（`subagents.prompt`，需父在线） | 成立 |
| 单实例串行化风险 | `org-model.js:368` `let chain = Promise.resolve()` | 成立（仅位移） |
| 普通会话双向通信缺口 | 见下 | 成立 |

### 缺口判定的排除法专项取证（本轮新增）

为避免「`overall-commander` 字符串出现在文件里」被误读为「存在回复投递分支」：

- 全文件 `overall-commander` 命中 `org-model.js:54, 211, 331, 695, 783, 790, 802, 840, 848, 941, 950`，逐条核对后确认**全部**属于 `writeRoot()` 绑定管理（bind/rebind/unbind）、`ORG_KINDS`/`HISTORY_KINDS` 常量或 `authority.inspect()` 绑定查询，**无一处是消息投递分支**。
- 投递路径 `body.target` 的唯一判定点在 `org-model.js:1104`：`body.target!=='commander'` 即抛 409 `ORG_ROLE_NOT_BOUND`。即**只接受 `'commander'`**，投给 `'overall-commander'` 会被拒绝。

**结论**：不存在 project-commander → overall-commander 的回复投递分支。原裁定不仅成立，且本轮以排除法独立确证。

## 新增观察：产物测试失败基线的下游闭环

产物 §验证与历史证据 记录的是**审计当时**的失败基线（JS exit 1 / Python 37 例 error 1，Windows symlink 清理 WinError145、ENOTEMPTY）。该基线**已被下游闭环**：

- SESS-001（completed, approved）：定位并修复 Windows 空文件符号链接清理顺序问题，仅改 fixture、保留全部警告断言且不 skip；Python 全量 37 通过，JS 400 用例 398 通过 0 失败 2 原有条件跳过，guard 通过。
- SESS-007（completed, approved）：第二轮固定基线独立全量通过 Python 37/37、JS 503 用例 501 通过 0 失败 2 原有条件跳过，guard 零变更；产出候选包 `dsh-agent-team-0.5.8-session-link.1.tgz`（SHA256 `89dbb7e77870f65f1df832b0059af586d500b457237a637e226a54492b400d66`）。

产物保留失败基线是**正确的**——它应记录审计当时的现场事实；引用时不得把该基线当作当前回归状态，也不得把后修的全绿当作审计当时的通过。

## 与项目当前态的关系

- 项目 `session-link-review`：`active`，10 个任务中 9 个 `completed`、1 个 `in_progress`（实测 `90% (9/10 tasks)`）；账本最后写入 2026-11-27T14:24:09+08:00。
- 唯一未完结任务：**SESS-008**「真实DSH普通会话双向闭环验收」（assignee `dsh-acceptance-session`，team `qa`），`review` 为 `null`、`summary` 为空。
- **SESS-008 声明的产物在磁盘上均已存在**：`artifacts/DSH-acceptance-round2.md`（10294 B）、`artifacts/会话协作使用手册.md`（11389 B）；另有 `artifacts/DSH-acceptance.md`（6220 B）、`artifacts/DSH-acceptance-handoff.md`（4160 B）。即**验收证据已产出，但任务尚未完成提交与独立复审**——这是当前唯一待办，也是项目收尾的阻塞点。
- SESS-008 的 A→B 真实链路此前受**权限边界**阻断（`session-root-service.js` 的 `management(auth, slot)` 要求调用方为 owner 或已绑定 `overall-commander`，验收会话为项目子会话、bindings count=0，`ensureRoot` 首步即 403 `MANAGEMENT_FORBIDDEN`），非功能缺陷；既定解法为「由 owner 会话显式绑定 A 为 `overall-commander`，再由 A 派发至 B」。
- 取证陷阱仍在：`GET /api/agent-team/session-link` 无 owner 凭据返回 401，与不存在的探针路径同样 401 —— **401 只证明鉴权层存在，不证明路由存在**。

## 给指挥的处置建议

1. **AUDIT-001 可直接验收**：产物有效、AC 全满足、review 已通过，无需返工。
2. **项目收尾只需推动 SESS-008**：其验收产物已齐备但任务未 `complete-task`、未 `review-task`。请指挥确认其 `summary` 与 `review`（`review-task`）后 `finish-project`。
3. **验收脚本取证纪律**：若 SESS-008 脚本引用 AUDIT-001 的旧行号，须按本轮 §符号定位表重新定位；不得以 401 单独断言路由存在。

## 本轮未做

未重跑/未改写 `artifacts/AUDIT-001.md`；未触碰 SESS-008 产物与验收脚本；未覆盖 `reports/engineering.md` 与 `reports/engineering-round2.md`；未创建会话、未调用模型、未读取或输出凭据、未改任何源码。

详细证据：`artifacts/AUDIT-001-round4-verification.md`
