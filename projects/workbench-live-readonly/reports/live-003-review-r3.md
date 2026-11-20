# LIVE-003 rev.3 独立复审报告

- **审查人**：`LIVE-001-reviewer-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9`（真实 DSH_SESSION_ID 实读）
- **被审任务**：LIVE-003 rev.3（作者 `37f37dba-a427-4563-bc4d-5da282251bea`，与本审查人不同）
- **轮次**：第三轮（rev.1、rev.2 均被同一审查人 REJECT；history 2 条）
- **cwd**：`D:\技术研发部\agent-team`
- **时间**：2026-11-20T18:49:10–18:58 +08:00（Asia/Shanghai）
- **性质**：只读复核。未安装/卸载、未写宿主配置、未碰 `app.asar`、未启动/重启、未读凭证；**本轮未发 HTTP 请求**，只读文件与 JSON。
- **本轮写入**：本文件、`artifacts/live-003-review-r3-verification.json`；未覆盖前两份报告，未改作者产物。

## 0. 裁决：APPROVE

R-2 已按上一轮意见**真正闭合**：A-5 被定义为**可重复执行的观测动作**，分档路径有两个明确的观测点；`executionPaths.staged`、T-3/T-4 的 `includes`、T-3/T-4 的 `canProve`、§6 硬约束四处一致；一次性令牌覆盖两次观测的写法具体可操作；D-11/D-11b/c/d 真正解析了 `executionPaths`/includes/action 字段，补上了"只查可达、不查执行点"的缺口。R-1、R-3、R-4…R-7 未被破坏；A/B 未被改动（readAt 仍 18:38:59、probe 未重跑、25/18 条与数值不变）。

## 1. R-2 核实

### 1.1 A-5 已写成可重复执行的观测动作
- A-5 正文（L309）："**A-5 是可重复执行的观测动作，不是一次性动作**；分档路径需要两次观测：① 第一次重启后（看加载）；② 第二次重启 + A-4 后（看启用）。若用令牌，必须覆盖两次观测——**两个一次性令牌**，或**用户手工回报两次**；不得把一个一次性令牌当成可跨两次复用的通道。"
- evidence A-5 action：`repeatable: true`、`observationPoints` 两项（第一次重启后 / 第二次重启且配置生效后、A-4 之后）、`prerequisites` 明写"分档两次观测需两个令牌或手工回报两次"。
- §6 硬约束第 4 条（L366）：A-5 可重复，分档必须在第一次重启后与第二次重启（+A-4）后各执行一次；只做一次拿不到另一半结论。

→ **A-5 的可重复性与令牌覆盖写法已闭合。**

### 1.2 staged 序列与两条路径
- `executionPaths.staged`：`A-6 → A-1 → A-3 → A-5(第一次观测) → A-2 → A-3(第二次重启) → A-4 → A-5(第二次观测)`（two A-5；我已核 count=2）。
- `executionPaths.singleRestart`：`A-6 → A-1 → A-2 → A-3 → A-4 → A-5(唯一一次观测·配置已生效)`；仍自洽。
- §6 L354："两种路径任选其一，不要混用"仍明确；L352 分档路径块与 evidence 一致。

### 1.3 T-3/T-4 的 includes 与 canProve
- T-3 `includes` = `T-2 → A-3 → A-5(第一次观测)`；`canProve` 4 条全部以 **【第一次重启后观测】** 开头：候选 GUI、boot 段加载失败记录、默认 schema 503、client.js 摘要。
- T-4 `includes` = `T-3 → A-2 → A-3(第二次重启) → A-4 → A-5(第二次观测)`；`canProve` 4 条全部以 **【第二次重启且配置生效后观测】** 开头：modelDispatch 是否真正生效、p0-contract-v1 是否注册、P0 契约校验、启用后端点行为。
- T-4 风险列："写配置 + 建库 + 共 2 次重启 + 2 次观测"；T-4 `stillCannotProve` 仍保留"真实业务分派成功（需构造任务并 POST）"。

→ **includes 与 canProve 按观测点分别标注，不再有笼统的"能证明 GUI/端点"。**

## 2. T-4 第二次观测的"可观测性"判断

- **modelDispatch 是否生效**：A-5 的观测手段（登录态 GUI / 带权 GET）可以看到分派端点是否仍返回 `DISPATCH_DISABLED`、capabilities/目录是否显示已启用；这属于"已启用/端点行为"的可观测范围。**实际模型分派（POST 构造任务、runtimeDispatchAccepted）不在 A-5 手段内**，但 T-4 `stillCannotProve` 已明确列出"真实业务分派成功（需 POST）"，与 B-08 一致。**前后不矛盾**；建议把 canProve 的"真正生效"改为"是否已启用（端点不再返回 DISPATCH_DISABLED）"以避免被读成实际分派，属非阻断措辞。
- **p0-contract-v1 是否注册**：A-5 可通过带权 GET 查看候选 capabilities（C-08 里 `p0-contract-v1` 在 capabilities 列表中）；这属于 A-5 可观测。**B-07 的 `neededAction` 仍写 `A-1+A-4`（未列 A-5）**，与 T-4 用 A-5 观测注册存在一处文档不一致：B-07 若被单独照做，只能证明"安装 + 基线库"，不能证明"运行时注册"。T-4 已含 A-5，主路径不受影响；建议把 B-07 的 neededAction 补成 `A-1+A-3+A-4+A-5`。**非阻断**。
- **P0 契约校验**：A-4 建/校验基线 + A-5 读端点；可观测。
- **启用后端点行为**：A-5 的带权 GET；可观测。
- T-3 的"加载的可观测迹象"只写"候选 GUI/加载失败记录"，不再断言"装载成功"，符合 B-16；**这一条认可**。

## 3. R-1、R-3、R-4…R-7 未回退

- **R-1**：A-2/A-3/T-4/§6 仍一致；单次路径 `A-6→A-1→A-2→A-3→A-4→A-5(唯一观测)`；分档路径含 A-3 第二次；旧顺序 0 残留。
- **R-3**：A-1 前置仍要求无论路径都备份 `package.json`/`pnpm-lock.yaml` 并记 sha256 + 安装登记；回退 = 目录 + 依赖清单 + 登记；T-2 风险仍写"目录 + 依赖清单"；A-7 前置一致。
- **R-4**：T-1 仍为"零安装、零配置改动"并注明浏览可能更新会话/状态（O-2）。
- **R-5**：T-3 仍为可观测判据、不断言装载成功。
- **R-6**：probe 仍有 `occurrences` 32/14 与 `lineCounts` 28/18/10；C-18 用行数。
- **R-7**：`tasks.json` 摘要仍不含日志 hash（检索 `79B251`/`D2FF874` 均 False）。

## 4. A/B 未被改动

- `probe.json` mtime 仍 **18:38:59**，md/evidence 18:48；**rev.3 未重跑 probe、未重读活文件**。
- 四份活文件 readAt 仍为 **18:38:59.288–.290**；C-18 仍 28/18/10、快照 35592 行/5987185 B/`2B29A7F9…`。
- evidence：confirmed **25**、unconfirmed **18**；candidate 150043/`7BA63D57…D419…`/23；old 68195/`7483E976…`；9 同/5 异/9 候选独有；与 rev.2 一致。
- **未发现 A/B 被改动或误伤。**

## 5. §11 / §12

- §11 已按上轮意见更正：明确"§1.3 与 C-18 的活文件快照值随 18:38:59 的 `--no-http` 重读刷新；结论不变"（L438），不再说"仅 §1.3"。
- §12 列出 6 处改动：① T-3 观测点；② T-4 第二次观测；③ staged 两次 A-5；④ A-5 可重复+令牌覆盖；⑤ 硬约束第 4 条；⑥ D-11。**与实际改动一致。**

## 6. D-11/D-11b/c/d 判断

- **D-11**：解析 `executionPaths.staged`，断言 A-5 恰好 2 次，且 `A-3(1) < A-5(1) < A-2 < A-3(2) < A-4 < A-5(2)` —— **真正校验执行点/顺序**，不是复述文字。
- **D-11b**：T-4 includes 含 `A-5(第二次观测)`；**D-11c**：T-3 includes 含 `A-5(第一次观测)`；**D-11d**：A-5 action `repeatable=true`、`observationPoints` 2 项、action 文本含"可重复"/令牌覆盖。
- 这四条与 D-1…D-10 合计 81 条断言，`LIVE-003-verify.json` **PASS 81/81**。D-2 仍是"可达"级检查，但 D-11 已补上"执行点"缺口；D-11b/c 是 includes 存在性，D-11 是位置断言，二者组合足以覆盖本轮问题。
- 结论：**不是纯自证**；D-11 系列解析的是 evidence 的执行路径与 action 字段，属于跨节一致性校验。D-6…D-10 仍是文本/元数据检查，但与本轮 R-2 无关。

## 7. 用户照着做能否完成验收（最终判断）

- **单次重启路径**：`A-6 → A-1(23/23) → A-2 → A-3(唯一重启) → A-4 → A-5(唯一观测)`；一次重启、一次观测，配置已生效；可执行。
- **分档路径**：`A-6 → A-1(23/23) → A-3(1) → A-5(1) → A-2 → A-3(2) → A-4 → A-5(2)`；两次重启、两次观测；若用令牌，两个一次性令牌或手工回报两次；可执行。
- T-3 证明"重启后是否出现候选 GUI/加载失败/默认 503/client 摘要"；T-4 证明"启用后 modelDispatch 已启用、p0-contract-v1 注册、P0 契约校验、端点行为"；真实业务分派仍明确不在 T-4 内（需 POST/业务授权）。**用户按清单执行可以完成"安装→加载→启用→观测"的验收，不会漏掉观测点。**
- 非阻断建议：① B-07 `neededAction` 补 A-5（或 A-1+A-3+A-4+A-5）；② T-4 "真正生效"改为"是否已启用（端点不再返回 DISPATCH_DISABLED）"，与 stillCannotProve 的"真实业务分派需 POST"更一致；③ D-11b/c 可再断言 observationPoints 文本与 includes 标签一致（当前 D-11d 已覆盖 action，属可选加固）。

## 8. 边界与命令

- 只读文件/JSON；未发 HTTP、未启动/重启、未写宿主配置、未碰 app.asar、未读凭证。
- 关键复核：A-5 action/observationPoints；T-3/T-4 includes/canProve；`executionPaths` staged/single；D-11 系列；A/B 数值与 readAt；§11/§12；probe `requestCount=1`/`requestsSentTotal=1`/`requestsSentInThisRun=0`。
- 未发现越界；本批准不表示 GUI 已验证或候选已加载。

## 9. 结论

R-2 已闭合；R-1/R-3/R-4…R-7 未回退；A/B 未改动；§11/§12 准确；D-11 补上了执行点校验。**裁决：APPROVE**。§7 的三条为非阻断建议，可在交付说明或后续维护中处理，不需要再开修订轮。