# engineering 团队报告（复核轮次 2 · AUDIT-001 独立复核）

时间：2026-11-27（Asia/Shanghai）。执行身份：DSH Team Lead `lead`，assignee `codex-workspace-review`。

> 本文件为**增量**复核记录，不覆盖 `reports/engineering.md`（该文件为 2026-11-25 的原始团队报告，保留原状）。

## 摘要

AUDIT-001 的产物 `artifacts/AUDIT-001.md` 经本轮独立复核**有效**，验收标准逐条满足，维持 `completed` 与已通过的 review 状态。产物中引用的源码 file:line 已因后续 rc.3/rc.4 提交漂移，但按符号重新定位后，**原裁定结论未受影响**。执行契约的 `start-task` / `complete-task` 两条命令均已实际执行并被账本状态机拒绝（AUDIT-001 在本会话前已 completed 且 review 已通过），属状态机正确行为，非权限或模型不匹配。

## 执行契约执行记录

| 步骤 | 命令 | 结果 |
|---|---|---|
| 1 开工登记 | `.\team.cmd start-task session-link-review AUDIT-001 --assignee codex-workspace-review` | `错误: 不能从 completed 状态启动任务`（`agent_team.py:271`，仅允许 pending/blocked） |
| 2 完成提交 | `.\team.cmd complete-task session-link-review AUDIT-001 --summary "..."` | `错误: 只有 in_progress 任务可以提交完成；请先 start-task`（`agent_team.py:283`，仅允许 in_progress） |
| 3 汇报 | 本报告 + `REPORT:` 段 | 已完成 |

说明：`start-task` 的 `--assignee` 为必填参数，照抄契约原文不带该参数会先因参数缺失报错；补齐后才触发状态拒绝。

## 产物核验

- 路径 `projects/session-link-review/artifacts/AUDIT-001.md`，5967 字节
- SHA256 `E120C7E5355124403AF99DDCB76E0C6A17FAD62E435D2D0CF119E1876F12A6EC`
- mtime 2026-11-25T13:58:44+08:00；git 已跟踪（提交 `b3a9ffc`）
- 产物内引用的 6 条证据路径本轮逐一验证存在

## 验收标准逐条判定

| # | 要求 | 判定 |
|---|---|---|
| AC1 | 区分源码实现与真实宿主可用 | 满足（§裁定 5 行矩阵，显式声明「accepted≠业务完成」「hash 一致≠加载状态」） |
| AC2 | 核实普通会话创建与通信缺口 | 满足（§裁定 创建入口 + 双向通信缺口；§审查结果 3 条分级缺陷附位置） |
| AC3 | 记录测试结果及证据路径 | 满足（§验证与历史证据 记录 JS/Python 全量实际失败用例与错误码，明确「不能引用历史全绿作为本轮通过」；§下一步安排给出依赖/角色/验收） |

## 复核发现：源码行号漂移（结论不受影响）

| 产物原引用 | 当前实际位置 |
|---|---|
| `client.js:1508-1511` `service.ensureSession({folder})` | `client.js:2645-2646` |
| `client.js:1523-1533` `ctx.remote.session.prompt` | 已重构迁移，不在 client.js |
| `org-model.js:1008-1012,1056-1062` `sessionController.prompt` | `org-model.js:519-543`（`mainDelivery()`，`mechanism:'session-controller-prompt'`） |
| `org-model.js:1057,1100` 投递/落盘顺序 | `org-model.js:1104` 附近为角色寻址校验，需重新定位 |
| `org-model.js:330-333,375-392` `chain` 串行化 | `org-model.js:368` / `:411` / `:426`（风险仍在） |
| `index.js:145-170` 子成员消息 | `index.js:145-171`（基本未位移） |

按符号重新定位后的四项核心事实（均仍成立）：①普通主会话创建入口存在；②主会话投递机制仍为 `sessionController.prompt`；③「普通会话双向通信」缺口判定成立——main 投递方向单一，角色寻址在 `body.target!=='commander'` 时走 `ORG_ROLE_NOT_BOUND` 拒绝，无 project-commander → overall-commander 回复投递分支；④单实例 `chain` 串行化风险仍在。

## 给 SESS-008 的提示

SESS-008 是项目唯一未完结任务（`in_progress`，review 为 null）。其验收脚本若沿用 AUDIT-001 的旧行号取证会取到错误位置，请按上表重新定位。

SESS-008 的 A→B 真实链路受**权限边界**而非功能缺陷阻断：`session-root-service.js` 的 `management(auth, slot)` 要求调用方为 owner 或已绑定 `overall-commander`，而验收会话是项目子会话（bindings count=0），`ensureRoot` 首步即 403 `MANAGEMENT_FORBIDDEN`。交接方案：由 owner 会话显式绑定 A 为 `overall-commander`，再由 A 派发至 B。

另一取证陷阱：`GET /api/agent-team/session-link` 无 owner 凭据返回 401，与不存在的探针路径同样返回 401——401 只证明鉴权层存在，不证明路由存在；静态证据为 `src/index.js` 的 `ctx.connection.fetch.register({path:...})` 注册 3 条路由。

## 本轮未做

未重跑/未改写 `artifacts/AUDIT-001.md`；未触碰 SESS-008 产物与验收脚本；未覆盖 `reports/engineering.md`；未创建会话、未调用模型、未读取或输出凭据。

详细证据：`artifacts/AUDIT-001-round2-verification.md`
