# AUDIT-001 独立复核（复核轮次 5）

复核日期：2026-11-27（Asia/Shanghai）。执行身份：DSH Team Lead `lead`，任务 assignee `codex-workspace-review`。本轮**未**创建 DSH 会话、未调用模型、未部署、未改源码、未改写既有产物（只读校验）。

## 0. 执行契约执行记录

| 步骤 | 命令 | 结果 |
|---|---|---|
| 1 开工登记 | `.\team.cmd start-task session-link-review AUDIT-001` | `usage: start-task [-h] --assignee ASSIGNEE slug task_id`（`--assignee` 必填） |
| 1' 补齐参数重试 | `.\team.cmd start-task session-link-review AUDIT-001 --assignee codex-workspace-review` | `错误: 不能从 completed 状态启动任务`（仅允许 `pending`/`blocked`） |
| 2 完成提交 | `.\team.cmd complete-task session-link-review AUDIT-001 --summary "..."` | `错误: 只有 in_progress 任务可以提交完成；请先 start-task`（仅允许 `in_progress`） |

两条契约命令本轮**均已实际执行**，均被账本状态机拒绝。`AUDIT-001` 在本会话开始前已处于 `completed` 且 `review.approved=true`（reviewer `codex-commander`，2026-11-25T13:54:10+08:00）。**这是状态机正确行为，不是权限故障，也不是模型不匹配。** 故本轮不重跑、不改写既有产物，改为对既有产物做第五次独立复核并留痕。

> 契约原文的 `start-task` 不带 `--assignee` 会先在参数校验阶段失败；补齐后才触及状态机拒绝。与轮次 2、3、4 记录一致。

## 1. 产物指纹复测（本轮实测值）

| 项 | 本轮实测值 | 与轮次 2/3/4 比对 |
|---|---|---|
| 路径 | `projects/session-link-review/artifacts/AUDIT-001.md` | 一致 |
| 字节 | 5967 | 一致 |
| SHA256 | `E120C7E5355124403AF99DDCB76E0C6A17FAD62E435D2D0CF119E1876F12A6EC` | **逐字节一致** |
| mtime | 2026-11-25T13:58:44.6077227+08:00 | 一致 |
| git | `git ls-files --error-unmatch` 通过，已被跟踪 | 一致 |

产物自 2026-11-25 起未被篡改。

## 2. 验收标准逐条核对

任务字段原文：`区分源码实现与真实宿主可用；核实普通会话创建与通信缺口；记录测试结果及证据路径`

| # | 验收要求 | 产物对应位置 | 判定 |
|---|---|---|---|
| AC1 | 区分源码实现与真实宿主可用 | §裁定 能力矩阵 5 行，逐行分列「源码事实」与「裁定」；显式声明「accepted 只能证明宿主收件，不能代表业务完成」「落盘 hash 一致或差异均不证明当前进程加载状态」 | **满足** |
| AC2 | 核实普通会话创建与通信缺口 | §裁定 第 1 行（普通主会话创建入口 `service.ensureSession`）、第 4 行（双向通信缺口）；§审查结果 3 条缺陷按严重度分级并附文件位置 | **满足** |
| AC3 | 记录测试结果及证据路径 | §验证与历史证据 记录 JS 全量 exit 1（`evidence-index` 用例 ENOTEMPTY）、Python 全量 37 例 error 1（`test_reports_and_lock_symlink_escape`，WinError145），并明确「当前不能引用历史全绿作为本轮通过」 | **满足** |

产物内引用的 6 条证据路径，本轮逐一复测**全部存在**：

```
projects/session-link-review/artifacts/commander-verification.md   True
plugin/dsh-agent-team/src/client.js                              True
plugin/dsh-agent-team/src/org-model.js                           True
plugin/dsh-agent-team/src/index.js                               True
plugin/dsh-agent-team/src/model-dispatch-api.js                  True
tools/workbench-v11/artifacts/P4-013-minimax-followup.md          True
```

## 3. 本轮独立复现：按符号重新定位核心事实

轮次 2、3 已记录产物中的 `file:line` 在 rc.3/rc.4 提交后发生漂移，轮次 4 已重定位一次。本轮**未沿用**轮次 2、3、4 的定位表，而是重新做符号检索独立复现（当前工作树已再次演进，行号再次微移）。

| 待验证事实 | 本轮实测位置与内容 | 结果 |
|---|---|---|
| 普通主会话创建入口存在 | `client.js:2663-2664` → `service.ensureSession({ folder: workspace.path, sessionId: rootId })`（前置条件 `owned(rootId) && workspace?.path && service?.ensureSession`） | **成立** |
| 主会话投递机制为 `sessionController.prompt` | `org-model.js:451` 注释「`sessionController.prompt({sessionId,...})` resumes and prompts ANY」；`:517` 注释明确 main 走 `sessionController.prompt`、child 走 `subagents.prompt`（后者要求父 Agent 在线）；`:542` `mechanism: 'session-controller-prompt'`；`:573` `mechanism: 'subagent-prompt'` | **成立** |
| 子成员投递能力受限 | `org-model.js:538` reason「宿主未提供 sessionController.prompt，无法向主会话投递指令。」；`:569` reason「宿主未提供 subagents.prompt，无法向角色成员投递指令。」 | **成立** |
| 单实例串行化风险仍在 | `org-model.js:368` `let chain = Promise.resolve()` | **成立（仅位移）** |
| 普通会话双向通信缺口 | 见 §3.1 专项取证 | **成立** |

### 3.1 专项取证：缺口判定的精确边界

产物原裁定为「`org-model.js:981-1023` target 为 commander 或项目角色，无 overall-commander 投递分支」。本轮继续以「同名字符串 ≠ 投递分支」的排除法独立确证，避免误读：

1. 投递路径中 `body.target` 的唯一判定点仍在 `org-model.js` 的统一下发分支：

   ```js
   const workspace=await workspaceOf(body.workspaceId)
   const {data,error}=await store.read()
   if(error && body.target && body.target!=='commander')
     throw fail(`组织数据不可用，已拒绝角色寻址：${error}`,409,'ORG_ROLE_NOT_BOUND')
   if(typeof dispatchTask!=='function')
     throw fail('统一下发服务不可用，已拒绝直接宿主投递',503,'DELIVERY_UNAVAILABLE')
   return dispatchTask({...body,workspaceId:workspace.id},projectOf(data,workspace.id))
   ```

   即：**只接受 `'commander'`**；任何其他 target（含 `'overall-commander'`）走 409 `ORG_ROLE_NOT_BOUND` 拒绝路径。
2. 同分支另有 503 `DELIVERY_UNAVAILABLE` 前置闸门，宿主未提供 `dispatchTask` 时直接拒绝直接宿主投递。

**结论**：不存在 project-commander → overall-commander 的回复投递分支。产物裁定成立，且本轮为独立第三、四、五轮连续确证。

## 4. 产物中测试结论的后续闭环（复核）

产物 §验证与历史证据 记录的是**当时**的失败基线。本轮在账本中确认该基线**已被下游任务闭环**：

- **SESS-001**（completed，review approved）：定位 Windows 空文件符号链接清理顺序问题，两套测试**仅改 fixture**、保留全部警告断言且**不 skip**；Python 全量 37 通过、JS 全量 400 用例 398 通过 0 失败 2 原有条件跳过，guard 通过。
- **SESS-007**（completed，review approved）：第二轮固定基线独立全量通过 Python 37/37、JS 503 用例 501 通过 0 失败 2 原有条件跳过，guard 零变更；候选包 `dsh-agent-team-0.5.8-session-link.1.tgz`（SHA256 `89dbb7e77870f65f1df832b0059af586d500b457237a637e226a54492b400d66`）。

产物记录的是**审计当时**的真实失败状态（而非虚假全绿），该状态此后已被修复并通过独立复审。产物未修改是**正确的**——它应保留审计当时的现场事实。

`commander-verification.md` 亦为本轮只读复核确认存在（3640 字节），内容与产物 §验证与历史证据 的引用一致：HEAD `1610b52`、源码/安装包均为 0.5.7、`src/index.js` 与 `src/model-dispatch-api.js` 工作树与已安装 SHA256 不同而 `src/org-model.js`/`lib/client.js` 相同，并明示「文件一致不能证明当前运行进程已加载」。

## 5. 本轮裁定

**AUDIT-001 产物有效，三项验收标准全部满足，应维持 `completed` 与已通过的 review 状态。** 本轮未发现任何需要推翻原裁定的证据。

需留痕的三个边界（与轮次 2、3、4 一致，第 1 项已在 SESS-008 中实际兑现）：

1. **产物中的 `file:line` 已过期**，下游动作（尤其 SESS-008 验收脚本）必须按符号重新定位，不得直接按行号取证。本文件 §3 给出本轮复测的新位置。
2. **产物本身未记录这些行号的新位置**，下游需引用本文件 §3 的映射表。
3. **产物记录的测试失败是审计当时的事实**，已被 SESS-001 / SESS-007 闭环；引用时不得把失败基线当作当前回归状态，也不得反过来把后修的全绿当作审计当时的通过。

## 6. 与项目当前态的关系

- 项目 `session-link-review`：`active`，10 个任务中 9 个 `completed`、1 个 `in_progress`（`.\team.cmd status` 实测：`90% (9/10 tasks)`）。
- 账本 `tasks.json` 最后写入时间：2026-11-27T14:24:09+08:00。
- 唯一未完结任务：**SESS-008**「真实DSH普通会话双向闭环验收」（assignee `dsh-acceptance-session`，team `qa`），`review` 为 `null`、`summary` 为空。
- SESS-008 声明的产物在磁盘上**均已存在**（`artifacts/DSH-acceptance-round2.md`、`artifacts/会话协作使用手册.md`，另有 `artifacts/DSH-acceptance.md` 与 `artifacts/DSH-acceptance-handoff.md`）。即**验收证据已产出，但任务尚未完成提交与独立复审**，是当前唯一待办。
- SESS-008 的 A→B 真实会话链路此前被**权限边界**（`session-root-service.js` 的 `management(auth, slot)` 要求调用方为 owner 或已绑定 `overall-commander`，而验收会话为项目子会话、bindings count=0）阻断，而非功能缺陷；既定解法为「由 owner 会话显式绑定 A 为 `overall-commander`，再由 A 派发至 B」。
- 取证陷阱仍在：`GET /api/agent-team/session-link` 无 owner 凭据时返回 401，与不存在的探针路径同样返回 401 —— **401 只能证明鉴权层存在，不能证明路由存在**。

## 7. 本轮未做的事

- 未重复执行完整测试套件（证据已存在；§3 的符号检索已覆盖裁定相关的全部关键路径）。
- 未改写 `artifacts/AUDIT-001.md`，未触碰 SESS-008 的产物与验收脚本。
- 未创建会话、未调用模型、未读取或输出任何凭据、未改任何源码。
