# QA-002 Delegation Brief — 独立 Reviewer 审查指引

**任务**：QA-002「审查依赖图实现的状态一致性与安全性」
**状态**：已提交（status=review），assignee=`qa_lead`
**提交时间**：2026-11-24T22:36:34+08:00
**被审对象**：`D:\06_personal\agent-team\agent_team.py`（worktree 512 行版，含 ENG-001 实现）

---

## 一、结论摘要（先看这个）

| 项 | 结论 |
|---|---|
| S-1 ~ S-8 判定 | **全部通过**，29/29 项断言全绿 |
| 现有测试套件 | **71 个测试全绿**（`Ran 71 tests in 6.265s` / `OK` / rc=0） |
| CLI 层安全缺陷 | **未发现** |
| K-17（命令面未扩张） | **通过**（`--help` 与 pristine HEAD 逐字节一致） |
| 新增发现 | **1 条 P2 加固建议**（FINDING-01，CLI 不可达，不阻塞交付） |

**建议审查结论**：APPROVE，附带 1 条 P2 加固建议转交 ENG-001 后续处理。

---

## 二、给 Reviewer 的自检清单

请 Reviewer **独立复核**下列各项，不要只读我的报告：

### 2.1 必查项（对应 PRD §5.4）

| # | 检查项 | 我的结论 | 复核方式 |
|---|---|---|---|
| 1 | **原子性**：环检测失败路径是否有部分写入 | PASS | 读路径 + 写路径各造一次成环账本，比对 `tasks.json` SHA-256 与 `events.jsonl` 行数前后 |
| 2 | **锁残留**：失败后能否再次获取锁 | PASS | 连续 2 次失败调用后再执行一次命令，断言 exit=2（业务错误，非锁超时）且锁文件 size=1 |
| 3 | **信息泄露**：stderr 是否含绝对路径/主目录/临时目录/堆栈 | PASS | 禁用串清单逐项匹配，命中数须为 0 |
| 4 | **递归深度与复杂度**：深图是否栈溢出或明显退化 | PASS（+1 FINDING） | n=500/2000/5000 各跑一次，断言 exit=0、无 traceback |
| 5 | **排序确定性**：ready 连跑是否逐字节相同 | PASS | 连跑 3 次比对 stdout；**必须同时覆盖环路径**，不只覆盖 ready 排序 |
| 6 | **并发安全**：多进程并发是否互相破坏 | PASS | 8 进程并发在成环账本上，断言 exits 全 2、stderr distinct=1、账本 SHA-256 未变 |

### 2.2 反面检查（防止我的断言是空断言）

请重点验证以下三点是否被我的断言**有效覆盖**：

1. **S-5.2 深度非降序断言是否可能空跑？**
   我加了候选集守卫（`got_candidates == {"S1","S2","S3"}`，空集判 FAIL）。请确认这个守卫真的生效 —— 例如故意把图改成 ready 为空，看断言是否 FAIL 而不是 PASS。
2. **S-6.2 的 `distinct=1` 是否因为并发命令写错而恒真？**
   我用的是合法命令轮转 `[["ready","s6"],["list-tasks","s6"],["status","s6"]]`。请自行验证这三条命令确实被执行（而不是全部退化成同一条）。
3. **S-8.1 的 71 个测试是否真的全跑？**
   `Ran N tests` 由 unittest 写入 **stderr**。请自行确认 `Ran 71 tests` 与 `OK` 两个结论行。

### 2.3 变异抽样（判定「发现为真」）

若 Reviewer 认可 FINDING-01，请独立复核其关键证据 **M-4**：

> 给 `compute_depths` 注入环检测（前置 `find_cycle` 拦截并抛错）后，现有 71 个测试**依然全绿**。

这在逻辑上证明：现有测试对「`compute_depths` 对成环输入的行为」**零覆盖**，因此 FINDING-01 是真实的实现缺陷 + 真实的测试盲区，而非「实现与测试一起错」。

变异台：`artifacts/qa-002-mutation-probe.py`，全部变异在 `%TEMP%\qa002-mutation\<id>` 独立副本执行，`finally` 逐字节回滚。**工作树 `agent_team.py` 全程未被写入**（变异前后 SHA-256 均为 `9febd776...`）。

变异结果全表：

| 变异 | 描述 | rc | 结论 |
|---|---|---|---|
| — | 基线（未变异） | 0 | 71 测试全绿 |
| M-1 | `sort_ready_by_topology` 排序键 `(depth, position)` → `(depth,)` | 1 | 测试捕获 |
| M-2 | `compute_depths` 深度公式 `1+max(...)` → `max(...)` | 1 | 测试捕获 |
| M-3 | `find_cycle` 去掉自环判定 | **TIMEOUT 120s** | 测试挂死（强捕获） |
| **M-4** | **给 `compute_depths` 注入环检测** | **0** | **测试未捕获 ⇒ 覆盖盲区** |

---

## 三、FINDING-01（唯一新增发现，P2）

**位置**：`agent_team.py:166-200` `compute_depths`
**现象**：对成环图无限循环 + 内存线性爆炸。
**最小复现**：`tasks = [{'id':'X0','depends_on':['X1']}, {'id':'X1','depends_on':['X0']}]` → `compute_depths` 永不返回。
**机制**（`:193-197`）：栈中节点无「正在解析」标记、无栈上去重 ⇒ 成环图上同一节点反复压栈。
**爆炸实测**：N=20000 时进程工作集达 **23.1 GB**、占 CPU 288s；N=1000 子进程 >120s timeout、工作集 10.74GB / 13.23GB。
**CLI 可达性**：**不可达**。调用链 `compute_depths(:210) ← sort_ready_by_topology(:203) ← cmd_ready(:419)`，而 `cmd_ready(:415)` 先经 `get_tasks(:241-243)` 环检测抛错。`get_tasks()` 覆盖全部 14 个子命令的 14 个调用点 ⇒ CLI 永远到不了 `compute_depths`。
**M-3 挂死机制已独立取证**（`artifacts/qa-002-m3-hang-analysis.py`）：`find_cycle` 自身不会挂死；M-3 挂死发生在 `compute_depths` —— 自环未被识别 → `get_tasks` 放行 → `compute_depths` 无限循环 ⇒ 套件挂死。**M-3 与 FINDING-01 同源**，工作树的 `find_cycle` 正确识别自环（`A -> A`），故当前防线有效。
**建议**：`compute_depths` 入口加环检测前置拦截（抛错而非挂死），并补一条测试「`compute_depths` 对成环输入必须在有限时间内返回」。**优先级 P2，建议在引入 `edit-task`/`set-depends-on` 等依赖编辑类命令之前修复。**

---

## 四、基线口径（Reader 无需推测）

| 基线 | 来源 | 行数 | SHA-256 | 用途 |
|---|---|---|---|---|
| **worktree** | `D:\06_personal\agent-team\agent_team.py` | 512 | `9febd7767cddab9c914bed577573ba26eb805c50cd8a73011ac5f10beaa7e123` | **被审对象** |
| **pristine** | `git show HEAD:agent_team.py`（HEAD=`d9373e0`） | 396 | `7f650a5c12502465dd9a4704ccfb5f9193c4672cbf7b9d96bac692a1a5449e95` | 回归对照 |
| PRD 第 4 轮定稿 | `artifacts/requirements.md` | 445 | `3c58426b327c2c38be18b7a1c88be765a7686a3e6ca3c9a20e28388f3d1d446b` | 判定依据 |

- pristine 基线由 QA **自行导出**，**未引用 ENG-002 的任何结论**。
- pristine HEAD **不含** `find_cycle`/`compute_depths`（实测 `has_find_cycle=False`）⇒ 功能类断言只能跑 worktree；pristine 仅用于「合法账本输出一致」与「`--help` 未扩张」两项对照。
- PRD SHA-256 与 Commander 通报值逐字节一致，视为内容未变。**引用行号请用第 4 轮对照表**（L10 / L204 / L205 / L317 / L319 / L323 / L338 / L342 / L352 / L368 / L398 / L400 / L411 / L417 / L426 / L445）。

---

## 五、造环方法（Reviewer 复核时必须用同一方法）

**纯 CLI 造不出环** —— 新任务边只从「新→旧」添加，永不闭合回路；`add-task SELF --depends-on SELF` 命中的是**存在性检查**（`错误: 依赖任务不存在: SELF`）而非环检测。

唯一可行路径：**改写 `tasks.json`**。**必须无 BOM 写入**：

```powershell
[System.IO.File]::WriteAllText($p, $json, (New-Object System.Text.UTF8Encoding($false)))
```

`Set-Content -Encoding UTF8` 会写 BOM → CLI 报 `Unexpected UTF-8 BOM`。审查台用 Python `Path.write_text(encoding="utf-8")` 等价实现，无 BOM。

---

## 六、交付物清单（已在账本登记，11 项）

| 文件 | SHA-256 / 说明 |
|---|---|
| `reports/qa.md` | 完整 QA 团队报告（含 FINDING-01 全文、证据清单、诚实披露） |
| `artifacts/qa-002-security-audit.py` | `ded926c959dbc6adf74e487e9c4f128331fda97191aa03325826ec9fb0daa35d` —— S-1~S-8 + K-17 审查台（29 项断言） |
| `artifacts/qa-002-audit-run.log` | 审查台完整运行输出 |
| `artifacts/qa-002-audit-results.json` | 机读断言结果（含 before/after 哈希对照） |
| `artifacts/qa-002-mutation-probe.py` | `dbc38d74404dea7d813339cd5e51d631765f8d55eaa034045577086ea27c8fd0` —— 变异抽样台 M-1~M-4 |
| `artifacts/qa-002-mutation-run.log` | 变异运行输出（含前后 SHA-256） |
| `artifacts/qa-002-mutation-results.json` | 机读变异结果 |
| `artifacts/qa-002-depth-bisect.py` | `bd3838e9ebf0f8b55dae27a7db8b9cfc35bd6c92092b4f00cf44072d3cd914c6` —— 爆炸条件二分定位台 |
| `artifacts/qa-002-m3-hang-analysis.py` | `65d1d438549a931d37203cfd48c039268c855a720af65ad8c5b722db989623e6` —— M-3 挂死机制取证台 |
| `artifacts/qa-002-m3-hang-run.log` | M-3 机制取证输出 |
| `artifacts/qa-002-depth-cycle-repro.py` | `compute_depths` 成环/无环行为最小复现 |

**运行日志**：`artifacts/qa-002-audit-run.log`、`artifacts/qa-002-mutation-run.log`、`artifacts/qa-002-m3-hang-run.log`

---

## 七、诚实披露（请一并审查）

1. **审查台自身迭代 5 轮**，其间 FAIL 均已定位为**测量工具缺陷而非实现缺陷**，逐条记录在 `reports/qa.md` 第五节：team.cmd 路径位置、`|` 被 cmd.exe 当管道符、S-4.1 写死 exit==2（深链无环应 exit=0）、S-5.2 空断言假 PASS、S-6.2 并发命令数组写法错误、变异副本漏拷 `plugin/` 目录（致基线 rc=1）、`Ran N tests` 在 stderr。
2. **`projects/p2/` 陌生目录**：创建于 `2026-11-24T22:04:26+08:00`，`{"slug":"p2","goal":"g"}`，0 任务，1 条 `project.created` 事件。属占位参数 `create-project` 探测留下的空壳，**非 QA-002 产出**（QA 全部沙箱位于 `%TEMP%`，从不写 `projects/`）。**未删除** —— 非本人资产，且 `events.jsonl` 为 append-only 审计流。提请 Commander 知悉。
3. **真实账本改动**：QA-002 期间 `dep-graph-hardening/tasks.json` 仅被 `start-task QA-002 --assignee qa_lead` 与 `complete-task QA-002` 各改动一次（status/assignee/summary/artifacts/updated_at），**无任务增删、无依赖变更、无其他任务被触碰**。真实项目未执行任何造环写操作。
4. **工作树未被修改**：`agent_team.py` SHA-256 审查全程恒为 `9febd776...`；所有变异均在 `%TEMP%` 独立副本且 `finally` 逐字节回滚。

---

## 八、给 Reviewer 的 4 条具体核查建议

1. **重跑审查台**：`python -X utf8 artifacts/qa-002-security-audit.py`，应输出「总计 29 项，通过 29，失败 0」。
2. **重跑变异台**：`python -X utf8 artifacts/qa-002-mutation-probe.py`，确认 M-4 的 rc=0 与 M-3 的 TIMEOUT。
3. **自己导 pristine**：`git show HEAD:agent_team.py`，核对 SHA-256 = `7f650a5c...`、396 行，并独立比对 `--help`。
4. **独立复现 FINDING-01**：在 `%TEMP%` 建副本，改写 `tasks.json` 造 2 节点环，调用 `compute_depths`（**必须用子进程 + 超时**，直接跑会耗尽内存 —— 我曾把整机内存压到 24 GB 空闲），确认其不返回。

**推荐审查动作**：
```powershell
& "C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe" -X utf8 agent_team.py review-task dep-graph-hardening QA-002 --reviewer <your-name> --approve --feedback "<你的审查意见>"
```

---

## 九、后续

- **QA-002** → 待 Reviewer 审查。
- **QA-001** → 仍待 ENG-002 过审后开工（ENG-002 当前 status=review）。
- **建议 Commander** 向 ENG-002 的 `tests/test_dep_graph.py` 增补 1 条用例：`compute_depths` 对成环输入必须在有限时间内返回（抛错或 None）—— 覆盖 M-4 所揭示的盲区。
