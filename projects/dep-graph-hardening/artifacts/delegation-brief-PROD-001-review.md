# Delegation Brief — PROD-001 独立审核（product 团队）

> 提交给 Commander：由 Commander 据此创建独立 Reviewer 会话（直属子会话，禁止 Reviewer 再建孙 Agent）。
> 审核对象：`PROD-001` — 编写任务依赖图功能的 PRD 与验收标准
> 提交者（assignee）：`analyst`（即我，product-lead 执行的 analyst 角色）
> 审核者身份要求：**必须不同于 `analyst`**，且不得是提交者本人。

---

## 1. 任务上下文

| 项 | 值 |
|---|---|
| 项目 | `dep-graph-hardening` |
| 项目目标 | 为 DSH Agent Team CLI 增加任务依赖环检测与 ready 任务的拓扑排序能力 |
| 工作区根目录 | `D:\06_personal\agent-team` |
| 项目目录 | `D:\06_personal\agent-team\projects\dep-graph-hardening` |
| 被审产物 | `projects/dep-graph-hardening/artifacts/requirements.md` |
| 辅助证据 | `projects/dep-graph-hardening/artifacts/probe_behavior.py`、`probe_cycle.py` |
| 当前状态 | `review`（等待独立审核） |

---

## 2. Reviewer 需要做什么

1. **独立核实** PRD 的每条行为契约是否能在真实代码中找到依据 —— 核心审核动作。
   - 参考代码：`D:\06_personal\agent-team\agent_team.py`
   - 参考协议：`D:\06_personal\agent-team\protocols\task-status.md`、`protocols\agent-rules.md`
   - 参考现有回归基线：`D:\06_personal\agent-team\tests\test_agent_team.py`
2. **独立复现**探针脚本的结论（探针为只读，不修改仓库与账本）：
   ```powershell
   $py = "$env:LocalAppData\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
   & $py -X utf8 projects/dep-graph-hardening/artifacts/probe_behavior.py
   & $py -X utf8 projects/dep-graph-hardening/artifacts/probe_cycle.py
   ```
   核对 PRD 引用的输出字符串是否与实测一致。
3. **核对 PRD 的三条验收标准**（见下 §4）是否真的被文档满足。
4. **判断 PRD 是否足以作为下游 engineering / qa 的输入契约** —— 即：ENG-001 能否只凭 PRD 实现，QA-001/QA-002 能否只凭 PRD 写出断言。
5. 记录审核决定。

**不需要**：实现环检测、编写测试、执行 `start-task`。

---

## 3. 审核重点（请重点核实这些）

| 编号 | 审核要点 | 核查方式 |
|---|---|---|
| R-1 | PRD 声称的每条"现有行为"是否与 `agent_team.py` 真实代码一致 | 逐条对照代码行号，抽查 ≥ 8 条 K-1~K-18 |
| R-2 | 探针脚本的实测输出是否可复现、是否与 PRD 引用一致 | 实跑两个探针，比对关键字符串 |
| R-3 | PRD 对"自环当前不可通过 CLI 构造"的结论是否正确 | 自行验证 `add-task SELF --depends-on SELF` 的实际行为 |
| R-4 | PRD 的拓扑排序口径（基于完整图深度）是否真正区别于"仅对 ready 子集排序"的退化实现 | 推演两种实现在菱形图/多链图下的输出差异 |
| R-5 | 错误优先级矩阵（环检测优先于依赖存在性检查）是否与现有代码顺序兼容，会不会破坏 K-2 | 对照 `cmd_add_task` 的实际语句顺序 |
| R-6 | PRD 是否存在**过度约束**（如把措辞锁死成精确字符串匹配）导致下游实现被绑死 | 检查 B-2 与各验收判定 |
| R-7 | PRD 标记的未决事项 U-1（`get_tasks` 遇环抛错 vs 仅告警）是否被清楚标注为需 Commander 拍板 | 查 §7 与 §6 建议 3 |
| R-8 | PRD 是否越界替 engineering / qa 团队做了实现决策 | 查 §1.2 与 §5 各判定是否只描述行为契约 |

---

## 4. PRD 的三条验收标准与判定依据

来自 `tasks.json` 中 PROD-001 的 `acceptance_criteria`：

| 验收标准 | 判定依据（在 requirements.md 中的位置） |
|---|---|
| 需求文档覆盖成环检测规则、错误输出格式、拓扑排序稳定性三类行为，每条规则有可执行的验收判定 | §3.1 类别 A（A-1~A-6）、§3.2 类别 B（B-1~B-4）、§3.3 类别 C（C-1~C-5）；可执行判定集中在 §5.1~§5.4（E-1~E-10 / T-1~T-8 / Q-1~Q-9 / S-1~S-8） |
| 明确列出不应被破坏的现有 CLI 行为（兼容性约束） | §4.1 兼容性约束表 K-1~K-18（每条标注代码依据或实测输出）、§4.2 兼容性影响边界、§4.3 错误优先级矩阵 |
| 文档落在 projects/dep-graph-hardening/artifacts/requirements.md 并在任务提交中登记该路径 | 文件实际存在于 `projects/dep-graph-hardening/artifacts/requirements.md`；`tasks.json` 中 PROD-001 的 `artifacts` 字段已登记 `artifacts/requirements.md`（另有两个探针脚本一并登记为证据） |

---

## 5. 记录审核决定

```powershell
.\team.cmd review-task dep-graph-hardening PROD-001 --approve --reviewer <你的独立审查员标识> --feedback "详细反馈"
```
或
```powershell
.\team.cmd review-task dep-graph-hardening PROD-001 --reject --reviewer <你的独立审查员标识> --feedback "详细反馈"
```

- `--feedback` **不能为空**，会被写入 `review_history`，是后续修订的唯一依据
- `--reviewer` 必须**不同于** `analyst`，否则 CLI 报 `错误: 执行者不能审核自己的任务`
- `--reject` 会把任务置为 `blocked`，由产品团队修订后重新提交

---

## 6. 给 Commander 的说明

- PROD-001 已提交审核，状态 `review`，产物 3 个路径已登记
- 本任务**无未决阻塞**，但 PRD 标记了 **1 项需 Commander 拍板的事项**：
  - **U-1**：账本级环检测采用"`get_tasks` 遇环抛错"（防御更深，但存量成环账本会完全不可用）还是"仅告警不抛错"（保留存量可用性，但静默饿死问题未完全消除）。PRD §6 建议 3 与 §7 R-1 已完整展开该取舍。
- **下游阻塞提示**：ENG-001 依赖 PROD-001，待审核通过后方可启动。ENG-001 实现前需 Commander 就 U-1 给出结论，否则实现者需自行决策，存在返工风险。
