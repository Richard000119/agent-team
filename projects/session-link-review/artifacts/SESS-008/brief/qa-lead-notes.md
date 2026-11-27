# QA Lead 交接备注（SESS-008）

- 配套简报：`projects\session-link-review\artifacts\SESS-008\brief\qa-lead-brief.md`（v1 / 2026-11-27 14:22:56 +08:00）
- 本文件只给 Commander 做会话编排与结果路由，不含验收结论。

---

## 1. 实际会话登记（Commander 创建后回填）

| 团队 | 角色 | CLI 名 | DSH session id | 工作区 | 启动时间 |
|---|---|---|---|---|---|
| qa | test_engineer（Worker） | `dsh-acceptance-session` | 待填 | `D:\技术研发部\agent-team` | 待填 |
| qa | security_reviewer（Reviewer） | `dsh-independent-review` | 待填 | `D:\技术研发部\agent-team` | 待填 |

> 两个会话必须是**平级子会话**（直接挂在 Commander 下），不得互相派生；执行深度上限 1 层。

---

## 2. 启动 Worker 的 prompt 要点（可直接粘贴）

- 你是 SESS-008 的 **test_engineer**（CLI 名 `dsh-acceptance-session`），只做验收、不做实现。
- 先读：`projects\session-link-review\goal.md`、`tasks.json` 中 SESS-008、`artifacts\SESS-008\commander-baseline\`（3 份）、`artifacts\SESS-008\brief\qa-lead-brief.md` 全文。
- 产物只写 `projects\session-link-review\artifacts\SESS-008\qa\`；宿主目录只读。
- 红线（违反即作废）：不重启宿主、不装/卸包、SQLite 只 `mode=ro`、不发消息不唤醒 A、不改 `tasks.json`/源码、不创建孙 Agent。
- 四项验收各自只能判 **通过 / 未通过 / 未核实**；`未核实` 必须写原因。
- 所有哈希/ID/时间/计数必须能追到 `qa\raw\` 原始输出；与简报锚点不一致时以自己重算结果为准并记录差异。
- 完成后按简报 §8 的 Worker 模板回复 Commander（≤20 行，不贴长日志）。

## 3. 启动 Reviewer 的 prompt 要点

- 你是 SESS-008 的 **security_reviewer**（CLI 名 `dsh-independent-review`），只读独立复核。
- 只读输入：Worker 的 `artifacts\SESS-008\qa\**` + 简报 §2 锚点 + `commander-baseline\**`；**不得**在 `qa\` 写文件、不得补证据。
- 必须自己重跑简报 §4.2 的 7 组命令并落 `artifacts\SESS-008\review\raw\`；逐条执行 §4.3 反造假检查。
- 结论只允许 **通过 / 退回**；退回须给 P0/P1/P2 + 位置 + 证据 + 须修。
- 完成后按简报 §8 的 Reviewer 模板回复 Commander（≤20 行）。

---

## 4. 结果路由与 QA Lead 复核清单

Commander 收到 Worker/Reviewer 回复后，把两条回复原样路由回 QA Lead。QA Lead 会：

1. 按简报 §5 映射逐项核对四项判定是否都有产物支撑；
2. 抽查 Worker 产物里的哈希/ID/时间/计数能否在 `raw\` 找到原值（≥10 项）；
3. 检查 Reviewer 是否真的独立重跑（`review\raw\` 时间戳晚于 `qa\raw\`、命令不雷同引用）；
4. 检查三条禁令（未重启/未安装/未发消息）是否有反证（PID 变化、包哈希变化、消息数 >2）；
5. 汇总团队报告，给出最终裁定：**通过验收 / 退回补证 / 判定未通过（附缺口）**。

**QA Lead 不会**替 Worker 补数据，也**不会**把 `未核实` 改写成通过。

---

## 5. 需要 Commander 决策的两件事（我不改台账）

1. **`tasks.json` 的 SESS-008 `artifacts` 字段过时**：仍指向 0.5.8/0.6.0 时代的 `artifacts\DSH-acceptance-round2.md`、`artifacts\a2-workbench\*`。建议由 Commander 在执行 `complete-task` 时补上本轮真实产物路径（`artifacts\SESS-008\qa\**` 与 `artifacts\SESS-008\review\**`），并保留旧路径为历史。
2. **`block_reason` 已过时**：其内容为 2026-11-25 "打开真实对话入口待重启生效"，而当前已装为 `0.7.0-rc.8` 且 14:10:58 已重启。建议 Commander 在启动 Worker 前把它改述为"待本轮 rc.8 真实双向验收"，或在完成时以真实结论覆盖；**本轮验收不依赖该字段**，Worker 已被要求在简报中忽略其旧结论。

---

## 6. 若 Worker/Reviewer 无法完成时的升级路径

- 若 401 门禁导致 AC1 无法给"已加载"以外的任何运行期结论 → 这**不是**阻塞，按"推断 + 旁证 + 未核实"交付即可。
- 若宿主 PID 在验收期间变化（重启）→ Worker 立即停手、记录证据、上报 Commander，QA Lead 判断是否需要重开基线（**不允许**成员自行重构基线或再重启）。
- 若 A 会话文件被清空/迁移导致 AC2 无法取证 → 判 AC2"未核实"，不得重建会话补证。
- 若 Reviewer 与 Worker 结论冲突且无法用原始数据裁定 → 由 QA Lead 组织第二轮定向复核（仍只读），必要时上报 Commander 定夺，不自行升级为"通过"。
