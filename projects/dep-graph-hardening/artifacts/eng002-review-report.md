# ENG-002 独立审核报告 —— 依赖图功能单元测试

| 项 | 值 |
|---|---|
| 项目 | `dep-graph-hardening`（DSH Agent Team MVP） |
| 任务 | ENG-002 补充依赖图功能的单元测试 |
| 审核员 | `eng-reviewer-2`（独立第三方，非 `engineering_lead`） |
| 审核方式 | 只读核验（未改动工作树、未改动他人交付物、未改动账本） |
| 报告路径 | `projects/dep-graph-hardening/artifacts/eng002-review-report.md` |
| **总判定** | **通过（APPROVE）** —— 详见 §8 |

---

## 0. 审核链说明（两层基线漂移）

本审核跨越了两次测试文件变更。为了让读者不必回溯对话即可判断每条证据的时效，本节一次性交代清楚。

### 0.1 基线指纹链

| 阶段 | 文件 | SHA-256 | 字节 | LF | `splitlines()` | 测试数 |
|---|---|---|---|---|---|---|
| L0 取证基线 | `tests/test_dep_graph.py` | `94d08575959ae7ffb29d62c553d2e7e4537c148fc73eab8bec866d07c303c8d5` | 29455 | 604 | 605 | 45 |
| L1 变更后 | `tests/test_dep_graph.py` | `e8ef105bcc2f406a7a64ba271cfaaeb7ea09285da6315f08f37954b5e386461e` | 30974 | 631 | 631 | 46 |
| L1 同步后（终稿） | `projects/.../artifacts/test_dep_graph.py` | `e8ef105bcc2f406a7a64ba271cfaaeb7ea09285da6315f08f37954b5e386461e` | 30974 | 631 | 631 | 46 |

`agent_team.py` 在整个审核期间**逐字节未变**：

| 文件 | SHA-256 | 字节 | LF | `splitlines()` | CR | BOM |
|---|---|---|---|---|---|---|
| `agent_team.py` | `9febd7767cddab9c914bed577573ba26eb805c50cd8a73011ac5f10beaa7e123` | 30099 | 512 | 512 | 0 | 无 |

### 0.2 哪些取证基于哪个基线

- **必查 1 的 L0 数据**（45 个测试 / 71 个 discover）→ 基于 L0
- **必查 1 的 L1 数据**（46 个测试 / 72 个 discover）→ 基于 L1
- **必查 2**（audit hook 零副作用）→ 基于 L0（跑满 71 个测试）；L1 侧由必查 6（全部用例自建临时账本）+ 必查 5（无真实账本引用）交叉印证
- **必查 3 / 4 / 5 / 6**（R-A~R-D、PRD T-1~T-8 覆盖、断言口径、隔离性）→ 基于 L1
- **必查 7**（两份副本一致性）→ 初次取证命中 L0 时的 artifacts 副本（`0bb983d9…`），复核命中 L1 同步后的终稿
- **必查 9**（变异实验）→ 全部基于 L1

### 0.3 必查 7 的 3 行差异：成因与归一

初次取证时，`artifacts/test_dep_graph.py` 与 `tests/test_dep_graph.py` 相差 3 行（artifacts 副本缺少通用谓词兜底）：

```python
+        # Generic predicate as well, so the assertion does not hinge on this
+        # one fixed ID set (PRD §5.1.1 L340/L342).
+        self.assert_depth_nondecreasing(ordered, tasks)
```

**成因**：engineering-lead 补谓词兜底时只改了 `tests/` 那一份，artifacts 副本的同步动作滞后。其当时上报的「两份 SHA 一致 = `e8ef105b…`」为**自述误报** —— 那个值只是 `tests/` 那一份的正确哈希。

**这是执行者的同步遗漏，不是审核者的误判，也不是实现缺陷。** Commander 已查明成因并指令 engineering-lead 机械同步。

**复核结果（终稿）**：两份副本已归一

```
tests/test_dep_graph.py                             e8ef105bcc2f406a7a64ba271cfaaeb7ea09285da6315f08f37954b5e386461e
projects/.../artifacts/test_dep_graph.py            e8ef105bcc2f406a7a64ba271cfaaeb7ea09285da6315f08f37954b5e386461e
```

两份均 30974 字节 / 631 行 / 46 个测试 / 无 BOM / 纯 LF / 以换行结尾，且**均含**三条关键断言（`assert_depth_nondecreasing(ordered, tasks)`、`assert_insertion_stable(ordered, tasks)`、`the ledger position must break ties, not the input order`）。

→ **必查 7 通过。**

### 0.4 行数口径声明

工程侧此前在对话中出现过 631 / 632 两个数字。三套口径都不是错的，只是统计定义不同：

- **`count(LF)`**：统计换行符个数。有尾随换行的文件，`count(LF)` = 真实行数（如 631）。
- **`splitlines()`**：统计逻辑行数。有尾随换行时，`splitlines()` 也 = 真实行数（如 631）。
- **`count(LF) + 1`**：把有尾随换行的文件**多算 1**（得 632）。这是唯一会产生偏差的口径。

**本报告统一采用 `splitlines()` 口径**，并同时给出 `count(LF)`，两值一致即为无歧义。

**为什么必须统一**：三套口径混用会让审计链自相矛盾 —— 读者拿报告里的行号去 `tests/test_dep_graph.py` 里定位会错位一行。`agent_team.py` 的 512 行在两种口径下**完全一致**（纯 LF、恰好 512 个换行符、无尾随空行歧义），所以本报告引用的全部 `agent_team.py` 行号**无需重新校准**。

**根因澄清**：`Measure-Object -Line` 在 PowerShell 5.1 下报出的 433 / 540 与真实行数不符，原因是 `Get-Content` 默认编码 + 流式分块的计数口径，**与 CRLF 无关**（三份文件均为纯 LF，CR 计数 = 0）。**SHA-256 完全不受任何口径影响**，哈希是唯一权威指纹。

---

## 1. 审核对象与技术基线

ENG-001 已将 `agent_team.py` 从 396 行扩展到 512 行，实现环检测与拓扑排序。本审核的全部行号引用基于 **512 行基线**。

| 锚点 | 行号 | 内容 |
|---|---|---|
| 1 | `agent_team.py:111` | `def find_cycle(tasks, new_task=None)` — 显式栈迭代 DFS，三色染色 |
| 2 | `agent_team.py:163` | `return None` — 无环时的返回 |
| 3 | `agent_team.py:166` | `def compute_depths(tasks)` — 完整图拓扑深度 |
| 4 | `agent_team.py:180` | `return 0 if not deps else 1 + max(depth[d] for d in deps)` — 根深度 = 0 |
| 5 | `agent_team.py:200` | `return depth` |
| 6 | `agent_team.py:203` | `def sort_ready_by_topology(tasks, ready_ids)` |
| 7 | `agent_team.py:212` | `return sorted(ready_ids, key=lambda tid: (depth[tid], position[tid]))` |
| 8 | `agent_team.py:241` | `cycle = find_cycle(tasks)` — `get_tasks` 读路径环检测 |
| 9 | `agent_team.py:243` | `raise ValueError(f"任务账本格式错误：检测到任务依赖环: {' -> '.join(cycle)}")` |
| 10 | `agent_team.py:306` | 环检测注释（`cmd_add_task` 写入口） |
| 11 | `agent_team.py:311` | `if missing: raise ValueError(f"依赖任务不存在: ...")` |
| 12 | `agent_team.py:413` | `def cmd_ready(...)` |
| 13 | `agent_team.py:421` | `for tid in order: print(...)` |
| 14 | `agent_team.py:512` | `if __name__ == "__main__": raise SystemExit(main())` |

**这 14 个锚点我逐条独立复核，全部命中**（与 Commander 和 engineering-lead 的清单逐条一致）。

### 1.1 实现侧的一处重要结构性事实（审核中新发现）

`compute_depths` **自身不是环安全的**。其主循环 `agent_team.py:186-199` 在展开节点时只把**尚未计算**的依赖压栈（`:193` 的 `d not in depth`），因此在**成环**图上会无限重复压入环上的节点，形成**永不终止的 `while stack` 循环**。

实测（直接调用纯函数，绕开 `get_tasks` 守卫）：

```
A->A self loop     -> *** HANG (infinite loop in compute_depths) ***
A->B->A            -> *** HANG (infinite loop in compute_depths) ***
A->B->C->D->A      -> *** HANG (infinite loop in compute_depths) ***
```

**这不构成 ENG-001 的缺陷**，因为 `get_tasks` 的读路径守卫（`:241-243`）保证了 `cmd_ready` 永远不会在成环账本上调用 `compute_depths`。但它是一条**必须写进文档的重要耦合约束**：

> `compute_depths` / `sort_ready_by_topology` 这两个公开纯函数**隐含前置条件**：输入图必须无环。它们的调用方（当前只有 `cmd_ready`）必须先经过 `get_tasks` 的环检测。

**后果**：一旦有人绕过 `get_tasks` 直接调用这两个纯函数（例如未来的新子命令、或第三方插件），就会得到**静默挂死**而非报错 —— 没有超时、没有异常、没有输出。

**这正是 §7 变异 M5 揭示的核心风险**，也是本审核认为最值得写入最终交付摘要的技术发现之一。

---

## 2. 必查项逐项结论

### 必查 1 —— 测试可复现 ✅ PASS

| 阶段 | 单模块 | `discover -s tests` | exit |
|---|---|---|---|
| L0（45 测试） | `Ran 45 tests` / OK | `Ran 71 tests` / OK | 0 |
| L1（46 测试） | `Ran 46 tests in 0.955s` / OK | `Ran 72 tests` / OK | 0 |

L1 侧连跑 3 次：`Ran 72 tests` / `OK`，exit 均为 0，耗时 4.322s / 3.768s / 3.839s。

> 注：三次运行的 stdout 整体哈希不同，差异**仅来自 unittest 输出里的耗时行**（`in 4.322s` vs `in 3.768s`）。断言相关的内容逐字相同。PRD 对确定性字节级一致的要求针对的是 **`ready` 命令的输出**，该项由 `test_ready_order_is_byte_identical_across_runs` 独立覆盖（见必查 4 的 T-4）。

### 必查 2 —— 不触碰真实 `projects/` ✅ PASS（本审核最有说服力的证据）

**方法**：用 `sys.addaudithook` 拦截运行期**所有** `open` 事件，跑满 71 个测试，然后统计落在真实 `projects/` 目录下的 open 事件。

**结果**：

```
真实 projects/ 目录 open 事件 = 0   （写 0 / 读 0）
```

**为什么这个方法比哈希快照强**：哈希快照依赖「取证时间窗内文件不变」这一**推断**，而 audit hook 是**直接观测**每一次 open 调用 —— 不依赖任何时间窗口假设。

**一次假阳性的记录（留痕）**：哈希快照法最初报出 `POLLUTED`。经溯源，实为并发 agent（qa-lead / engineering-lead）在同一时刻写入 `projects/dep-graph-hardening/artifacts/qa-002-audit-run.log`、`qa-002-audit-results.json`、`mutation_probe_eng002.py` 所致，**与测试无关**。audit hook 的零事件结果直接排除了这一疑虑。

**踩坑记录**：`unittest discover -s tests` 可用，但 `discover('tests', top_level_dir=...)` 会失败 —— `tests/` 目录**没有 `__init__.py`**，报 `ImportError: Start directory is not importable`。替代方案：`sys.path.insert` + `importlib.import_module('tests.test_dep_graph')` 逐模块加载（`tests.test_dep_graph` 可作为 namespace package 导入）。

### 必查 3 —— R-A / R-B / R-C / R-D 四项补齐 ✅ PASS

| 编号 | 要求 | 核验结果 |
|---|---|---|
| **R-A** | PRD T-2 要求 ≥2 个独立测试方法 | `test_find_cycle_accepts_independent_chains`（`tests/test_dep_graph.py:187`）与 `test_find_cycle_accepts_pure_dag`（`:192`）确为**两个独立 `def`**，非同一方法内的两个断言 ✅ |
| **R-B** | `implementation-notes.md` §8.2 总表补 PRD T-6 行（K-1~K-18 回归） | 总表含 **T-17 行**；`CompatibilityTests`（`:536`）含 **7 条**显式用例，覆盖 K-2 / K-12 / K-13 / K-15 / K-16 / K-17 ✅ |
| **R-C** | §8 标题 + PRD T 编号 ↔ 实现者 T 编号映射表 | §8 标题已改为「PRD §5.2 T-1~T-8 + 实现者扩展 T-1~T-16」；**§8.1 映射表 7 条齐全**：PRD T-1→T-1~T-4（恰好 4 个独立方法）、T-2→T-5a/T-5b、T-3→T-7、T-4→T-8、T-5→T-9、T-6→T-17、T-7→「测试写法要求」块 ✅ |
| **R-D** | ready 顺序断言改用通用谓词，不绑死固定 ID / 链长 | 使用 `assert_depth_nondecreasing`（`tests/test_dep_graph.py:136`），语义为 `depth(o[i]) <= depth(o[i+1])`；**全文扫描未发现把 ready 输出绑死成固定 ID 列表** ✅ |

### 必查 4 —— PRD §5.2 T-1~T-8 覆盖对照 ✅ PASS（8/8 无缺口）

| PRD 条目 | 覆盖的测试方法（`tests/test_dep_graph.py`） | 判定 |
|---|---|---|
| **T-1** | `test_find_cycle_detects_self_loop`(:164) / `..._two_node_loop`(:168) / `..._long_loop`(:173) / `..._accepts_diamond_graph`(:182) | ✅ 恰好 4 个独立方法 |
| **T-2** | `test_find_cycle_accepts_independent_chains`(:187) + `test_find_cycle_accepts_pure_dag`(:192) | ✅ 2 个独立方法 |
| **T-3** | `test_ready_order_is_depth_non_decreasing`(:412) —— **用的正是 E-6a 规范场景**（R1→R2→R3 / M1→M2，R1/R2/M1 completed）+ `test_ready_order_distinguishes_depth_from_insertion_order`(:436) | ✅ |
| **T-4** | `test_same_depth_tasks_keep_insertion_order`(:465) + `test_ready_order_is_byte_identical_across_runs`(:451) | ✅ |
| **T-5** | `test_rejection_does_not_append_task_created_event`(:375) + `test_rejected_task_is_not_recorded`(:382) + `_cycle_ledger`(:285) 的字节不变断言(:290) | ✅ |
| **T-6** | `CompatibilityTests`(:536) 全部 7 条 + discover 全绿 | ✅ |
| **T-7** | 全文件 `tempfile` + `patch.object` 隔离，无网络依赖 | ✅ |
| **T-8** | 字节相同断言(:290, :451) + audit hook 零副作用实证 | ✅ |

**E-6a 规范场景独立实测**（审核员自行复算，不依赖被测断言）：

```
depths   = {'R1':0, 'R2':1, 'R3':2, 'M1':0, 'M2':1}
ready    = ['R3', 'M2']          # R3 先插入（深度 2），M2 后插入（深度 1）
sorted   = ['M2', 'R3']          # 深度序
深度非降序 = True
```

与 PRD §5.1.1 E-6a 表逐值一致。

### 必查 5 —— 断言口径 ✅ PASS

- **全文无精确错误字符串断言**。所有错误断言均为语义断言：`错误:` 前缀 + 含「依赖」或「环」+ 路径闭合（`path[0] == path[-1]`）+ 路径项匹配 `TASK_ID` 正则 + 不含绝对路径 / 主目录 / 临时目录 / `Traceback` / `File "`（`tests/test_dep_graph.py:104-134`）
- **空 ready 用 `ready --team <不存在的团队>` 验证**（`test_empty_ready_output_is_blank_and_succeeds`:524），而非用空 DAG 构造 —— 后者在数学上不可达（有根的无环 DAG 必然至少有一个 ready 任务）
- **`find_cycle(tasks, new_task)` 纵深防御分支有独立覆盖**（`test_find_cycle_merges_new_task_argument`:199）

### 必查 6 —— 不依赖真实账本 ✅ PASS

全部用例自建 `make_task()` 数据 + `write_ledger`（`:88`）写入 `tempfile` 临时项目；`setUp`（`:60`）用 `patch.object` 把 `ROOT` / `PROJECTS` / `TEAMS` 三个模块级常量重定向到临时目录。**无一条用例读取或写入真实 `projects/`** —— 由必查 2 的 audit hook 零事件结果直接证实。

### 必查 7 —— 两份副本一致性 ✅ PASS（复核后）

见 §0.3。两份 SHA-256 相等 = `e8ef105bcc2f406a7a64ba271cfaaeb7ea09285da6315f08f37954b5e386461e`。

### 必查 8 —— 账本只读核对 ✅ PASS

审核期间对 `projects/dep-graph-hardening/tasks.json` 的读取结果：

```
top-level keys : ['updated_at', 'tasks']        # K-12 结构未变
updated_at     : 2026-11-24T23:16:28+08:00

PROD-001 | status=completed | assignee=analyst           | artifacts= 3 | review_history=3
ENG-001 | status=completed | assignee=engineering_lead   | artifacts= 3 | review_history=1
ENG-002 | status=review     | assignee=engineering_lead   | artifacts= 4 | review_history=0
QA-001  | status=pending    | assignee=None               | artifacts= 0 | review_history=0
QA-002 | status=review     | assignee=qa_lead             | artifacts=11 | review_history=0
```

`events.jsonl` 共 33 行，尾段事件序列（时序自洽，无跳变）：

```
22:22:27  task.submitted   ENG-002
22:22:59  team.reported    (engineering)
22:23:05  task.reviewed    PROD-001   approved=True, reviewer=prod-reviewer-3
22:36:34  task.submitted   QA-002
23:16:28  task.blocked     ENG-002
23:16:28  task.started     ENG-002    assignee=engineering_lead
23:16:28  task.submitted   ENG-002   "新增 46 个单元测试"
23:16:40  team.reported    (engineering)
```

**与 lead 告知的预期一致**：ENG-002 = `review` 状态、4 项 artifacts（`implementation-notes.md` / `test_dep_graph.py` / `delegation-brief-ENG-002.md` / `mutation_probe_eng002.py`）、events 尾段 `task.blocked → task.started → task.submitted`。

**我未对账本做任何写操作** —— `review-task` / `complete-task` / `tasks.json` 修改一律由 Commander 统一执行。

### 必查 9 —— 变异实验 ✅ PASS（M1~M5 全部 KILLED）

见 §7。

---

## 3. PRD §5.2 T-1~T-8 覆盖对照表

见必查 4。**8/8 无缺口。** 此外，`implementation-notes.md` 的实现者扩展编号 T-1~T-16 与 PRD 编号的映射完整登记于该文件 §8.1。

---

## 4. R-D 判定：新增测试方法是否违反 PRD §5.1.1 L340 / L342

**结论：不违反。且 PRD T-3 无缺口。**

### 4.1 L340 / L342 约束的对象是什么

PRD §5.1.1 E-6a 处的 L340/L342 禁止的是：

> 把 **PRD 基准实例**（E-6a 的 R1→R2→R3 / M1→M2）的 **ID / 链长 / 深度**写成 **QA-001 唯一合法输入形式**。

**约束的对象是 QA-001 的输入自由度**，而不是禁止测试代码中出现具体 ID。

### 4.2 新方法测的是另一个契约维度

新增方法 `test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled`（`tests/test_dep_graph.py:478`）传入乱序 ready 列表 `["CCC","AAA","BBB"]`，断言输出为 `["AAA","BBB","CCC"]`。

这里必须严格区分两个不同的契约：

| 契约 | 排序键第二键 | 语义 |
|---|---|---|
| 「保**输入**顺序」 | 依赖调用方传入 `ready_ids` 的顺序 | 纯函数对任意输入顺序稳定 |
| 「保**账本**插入序」（PRD C-3） | `position`（tasks 数组下标） | 同深度任务按账本位置排列 |

**两者只有在「传入顺序 ≠ 账本顺序」时才可区分。** 新方法正是**故意让它们不等** —— 这是它的设计意图，不是它的缺陷。

### 4.3 关键论证：断言①摆脱了对特定图的依赖

新方法的断言①在**任意** CLI 可达布局下都具备判别力，**不需要**构造任何特殊布局：

- M1 变异后键变为纯 `depth`，`sorted` 稳定 ⇒ **同深度组内保持输入顺序** ⇒ 输出必为 `["CCC","AAA","BBB"]` ⇒ 断言①**必然失败**
- 当前实现键为 `(depth, position)`，`position` 从 **tasks 数组下标现算**，与 `ready_ids` 传入顺序**完全解耦** ⇒ 输出必为 `["AAA","BBB","CCC"]` ⇒ 断言①**必然通过**

**推论**：断言①不是「靠恰好这张图成立的」，恰恰相反 —— 它**摆脱**了对特定图的依赖。这正面回答了 L340/L342 的关切。

### 4.4 三层断言的分层结构

| 层 | 断言 | 角色 |
|---|---|---|
| ① | `assertEqual(ordered, ["AAA","BBB","CCC"])` | **核心判别** —— 唯一能杀掉 M1 的断言，**不可删** |
| ② | `assert_depth_nondecreasing(ordered, tasks)` | 通用谓词兜底 —— 保证测试不依赖任何具体 ID / 链长 / 深度 |
| ③ | `assert_insertion_stable(ordered, tasks)` | 通用谓词兜底 —— 同层插入序的通用判定 |

分层正确：①提供判别力，②③保证即使①的输入形态变化，测试仍保持 PRD L340 要求的谓词性质。

### 4.5 PRD T-3 逐条覆盖状态

| T-3 要求 | 状态 | 证据 |
|---|---|---|
| 断言深度非降序（谓词式） | ✅ | `test_ready_order_is_depth_non_decreasing`(:412) 使用 `assert_depth_nondecreasing` |
| 必须包含 E-6a 规范场景 | ✅ | 同一用例的输入正是 R1→R2→R3 / M1→M2 |
| 不得用「依赖者不早于被依赖者」作唯一断言 | ✅ | 全文扫描该谓词 **0 次** |
| 期望输出 M2 在 R3 之前 | ✅ | **未写死**，由谓词式覆盖 |

**→ PRD T-3 无缺口。**

---

## 5. 变异方法学：变异必须移除被测行为

### 5.1 一条必须写进团队规范的教训

**M5 的第一次构造方式有缺陷，而这个缺陷本身产生了一次「假 SURVIVED」。**

| 构造方式 | 结果 | 问题 |
|---|---|---|
| `cycle = find_cycle(tasks)` → `cycle = None`（**保留** `if cycle:`） | `CycleRejectionTests` 整类 TIMEOUT；`test_empty_ready_output_is_blank_and_succeeds` **SURVIVED** | ① `if cycle:` 变成**死分支**；② 更糟 —— 该用例本就期望「stdout 空 + exit 0」，而 M5 让 `cmd_ready` 在成环账本上**恰好**返回空输出 + exit 0 ⇒ **反向通过** |
| **整块删除** `if cycle: raise ...`（**正确**） | `CycleRejectionTests` **13/13 全部 KILLED** | — |

> **规范**：变异测试的变异必须**移除被测行为**，而不是**替换为其 falsy 值**。把 `cycle = find_cycle(tasks)` 改成 `cycle = None` 会让 `if cycle:` 变成死分支，且可能让「期望空输出」的用例反向通过 —— 这类变异产生的是**假 SURVIVED**，掩盖真实覆盖。正确做法是**整块删除判定分支**，让被测行为彻底不存在。

### 5.2 一个必须写进变异方法学的技术事实

**M5 正确构造后，`CycleRejectionTests` 整类单进程运行会 TIMEOUT，但 13 个方法逐个隔离运行全部 KILLED。**

**已定位根因（审核员实测）**：

- 同一批 13 个方法在**未变异**的工作树上单进程运行 → `LOADED 13 / BROKEN 0`，正常结束
- 变异后单进程逐个打印进度 → 挂在 **`test_long_cycle_is_rejected`**（`tests/test_dep_graph.py:301`）
- 但该方法**单独**运行时 → KILLED
- 直接对纯函数 `compute_depths` 喂成环图 → **三种形态全部 HANG**

**机理**：M5 让 `get_tasks` 不再抛错 → `cmd_ready` 拿到成环账本 → 调用 `compute_depths` → 该函数在成环图上**无限循环**（见 §1.1）→ 进程**永不返回**。

**这条链条的价值**：它把「为什么 `get_tasks` 的环检测守卫不可移除」从「规范要求」升级为「**移除即静默挂死，无超时无报错**」的实证。而且它**证明 `CycleRejectionTests` 确实杀死了 M5** —— 变异后的代码路径被真实触达并被检测，只是以挂死的形式暴露。

**对变异测试规范的影响**：

1. **变异实验必须在子进程 + 超时下运行**（engineering-lead 的 `mutation_probe_eng002.py` 已如此实现）
2. **超时必须区分两种含义**：`TIMEOUT` 可能是「变异导致挂死」（**变异被检测**，属 KILLED 的一种形态），也可能是「变异构造本身有缺陷」（如死分支）。**判读规则**：若挂死点在被测行为的作用域内（如 M5 挂在 `cmd_ready` 触达的 `compute_depths`），判 **KILLED（以挂死形式检测）**；若挂死点在测试框架自身（fixture / 补丁泄漏），判 **变异构造有缺陷**，须修正后重跑。
3. **优先逐方法隔离运行**：类级单进程运行会把多个测试的共享状态问题混在一起，无法定位。

---

## 6. C-3 决胜键的可观测性限制（独立成节）

> **CLI 端到端路径永远无法证明 C-3 决胜键（`position`）被实现，因为 `cmd_ready` 传给排序函数的 ready 列表本身就是账本插入序，`sorted` 稳定 ⇒ 纯 `depth` 键与 `(depth, position)` 键在 CLI 上输出逐字节相同。该契约的判别力只在纯函数层（乱序输入）成立。**

### 6.1 机理

`agent_team.py:416` 处，`cmd_ready` 传给 `sort_ready_by_topology` 的 ready 列表**本身就是账本插入序**（它由账本遍历产生）。

- 当前实现键 = `(depth, position)`，其中 `position` = tasks 数组下标
- 纯 `depth` 键（M1 变异）
- 两者在同深度组内：`sorted` **稳定** ⇒ 纯 `depth` 键保留**输入顺序** = 账本顺序；`(depth, position)` 键按 `position` 排列 = 也是账本顺序

⇒ **两种实现输出逐字节相同。**

### 6.2 结论

**M1 只在纯函数层被杀。** CLI 端到端路径（含 QA-001 的端到端验证）**无法覆盖 C-3 决胜键**。

**必须写明这一点**，否则 QA-001 会误以为 CLI 路径已经覆盖了 C-3，从而给出一个虚假的完整性结论。

### 6.3 这是「更严格的选择」，不是「实现没生效」

1. `sort_ready_by_topology` 是**公开纯函数契约**（PRD C-3「同层保插入序」），必须在**任意输入顺序**下稳定
2. engineering-lead 新增的 `test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled`（`:478`）正是**直接测这个契约** —— 没有它，这个纯函数契约**毫无守卫**

### 6.4 对 QA-001 的直接影响

QA-001 的端到端验证**不能**声称覆盖了 C-3 决胜键。QA-001 应把 C-3 的判定建立在：
- 纯函数层的乱序输入测试（ENG-002 已覆盖），**或**
- 明确声明「C-3 决胜键的判别力限于纯函数层」

本项目最有价值的方法论产出之一即此条 —— Commander 已确认将其纳入最终交付摘要。

---

## 7. 变异实验结果

### 7.1 变异方法

- **实现**：内存变异 + 独立子进程执行 + `timeout` + `finally` 回滚，**不改工作树**
- **子进程加载**：`types.ModuleType` + `exec(compile(mutated, ...))` 执行变异源；`spec_from_file_location("dep_graph_tests", test_path)` 后必须 `sys.modules["dep_graph_tests"] = t` 再 `loadTestsFromName`，且使用**模块全名**（`dep_graph_tests.XxxTests`）
- **超时**：`subprocess.run(..., timeout=90)`；`TimeoutExpired` → 记为 `["TIMEOUT"]`

### 7.2 结果总表

| 变异 | 内容 | 判定 | 捕获者 |
|---|---|---|---|
| **M1** | `sort_ready_by_topology` 去掉插入序决胜键（纯 `depth`） | **KILLED** | `ReadyOrderingTests.test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled` |
| **M2** | `compute_depths` 丢失 `+1` 偏移 | **KILLED** | `PureFunctionTests.test_compute_depths_counts_cross_team_dependencies` / `test_compute_depths_uses_complete_graph` / `test_sort_ready_by_topology_orders_by_depth_then_insertion` |
| **M3** | `find_cycle` 不再把自环当作环 | **KILLED** | `PureFunctionTests.test_find_cycle_detects_self_loop` |
| **M4** | 整体改回纯插入序（ENG-001 之前的行为） | **KILLED** | `test_sort_ready_by_topology_orders_by_depth_then_insertion` / `test_ready_order_is_depth_non_decreasing` / `test_team_filter_applies_before_sorting` |
| **M5** | 从 `get_tasks` **整块删除**环检测分支 | **KILLED（13/13）** | `CycleRejectionTests` 全部 13 个方法 |

### 7.3 证据来源

- **M1 / M2 / M3**：使用 engineering-lead 的探针 `projects/dep-graph-hardening/artifacts/mutation_probe_eng002.py` 复跑，结果与其申报**完全一致**：

```
[M1] -> KILLED   (ReadyOrderingTests.test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled)
[M2] -> KILLED   (3 个方法)
[M3] -> KILLED   (PureFunctionTests.test_find_cycle_detects_self_loop)
SURVIVED_MUTATIONS = []
PROBE_EXIT=0
```

- **M4**：**审核员独立构造**并独立运行（未使用工程侧探针）→ KILLED，捕获 3 个方法。
- **M5**：**审核员独立构造**（两个版本，见 §5.1）→ 正确版本 KILLED，捕获 `CycleRejectionTests` **全部 13 个方法**。
- 审核员自有 harness（`%TEMP%\er2_mut2.py`、`%TEMP%\er2_m5.py`、`%TEMP%\er2_m5_permethod.py`）结果：M1 KILLED、M2 KILLED、M4 KILLED、M5 KILLED。
- **工作树未被改动**：全部变异实验前后 `agent_team.py` SHA-256 一致 = `9febd7767cddab9c914bed577573ba26eb805c50cd8a73011ac5f10beaa7e123`，512 行未变。

### 7.4 一处「假 SURVIVED」的诚实留痕

`test_empty_ready_output_is_blank_and_succeeds`（`:524`）在 **M5 第一版构造**下 SURVIVED。**这不是覆盖盲区** —— 该用例的断言语义是「stdout 空 + exit 0」，与 M5 让 `cmd_ready` 在成环账本上产生的行为**恰好重合**。正确构造的 M5（整块删除）中，该用例仍 SURVIVED，原因是它**从不构造成环账本**，与 M5 的作用域正交 —— 这是**正确的职责分离**，不是缺陷。

`CycleRejectionTests` 才承载「成环必须被拒绝」这一职责，且它 13/13 杀死 M5。

---

## 8. 判定

### **通过（APPROVE）**

**必查 1~9 全部通过。** 无阻塞项，无待处理缺陷。

| 必查项 | 判定 |
|---|---|
| 1 测试可复现 | ✅ PASS |
| 2 不触碰真实 projects/ | ✅ PASS（audit hook 零事件实证） |
| 3 R-A/R-B/R-C/R-D | ✅ PASS |
| 4 PRD T-1~T-8 覆盖 | ✅ PASS（8/8） |
| 5 断言口径 | ✅ PASS |
| 6 不依赖真实账本 | ✅ PASS |
| 7 两份副本一致性 | ✅ PASS（同步后 SHA 归一） |
| 8 账本只读核对 | ✅ PASS |
| 9 变异实验 | ✅ PASS（M1~M5 全 KILLED） |

### 8.1 审核过程中形成的四条规范 / 结论（建议纳入最终交付摘要）

1. **C-3 决胜键的可观测性限制**（§6）：CLI 端到端路径永远无法证明 C-3 决胜键被实现；判别力只在纯函数层（乱序输入）成立。QA-001 不得据此宣称覆盖了 C-3。
2. **变异必须移除被测行为**（§5.1）：替换为 falsy 值会产生死分支，并可能让「期望空输出」的用例反向通过 —— 这是**假 SURVIVED**，掩盖真实覆盖。
3. **`compute_depths` 隐含「输入无环」前置条件**（§1.1）：该纯函数在成环图上**无限循环**（无超时、无异常）。它完全依赖 `get_tasks` 的守卫。当前无缺陷，但任何绕过 `get_tasks` 的新调用方都会踩坑 —— 建议在实现文档中显式登记。
4. **行数统计口径必须统一**（§0.4）：`count(LF)` / `splitlines()` / `count(LF)+1` 三种口径会差 1 行；本报告统一 `splitlines()`。SHA-256 是唯一权威指纹。

### 8.2 给下一阶段（QA-001）的交接注意

- QA-001 的端到端验证**不能**覆盖 C-3 决胜键（§6）
- QA-001 必须能区分「深度排序」与「仅 ready 子集 Kahn 排序」两种实现 —— ENG-002 已有对应纯函数测试，QA-001 应在 CLI 层构造**不同深度的 ready 任务**场景
- QA-002 元审查应带上 §5.1 的变异规范（否则会重复踩同一个坑）

---

## 9. 审核员声明

- 本次审核为**只读**核验：未修改 `agent_team.py`、未修改 `tests/test_dep_graph.py`、未修改任何他人交付物、未修改账本（`review-task` / `complete-task` / `tasks.json` 写入均由 Commander 统一执行）
- 所有变异实验均在**内存副本 + 独立子进程**中执行，工作树 `agent_team.py` SHA-256 前后一致
- 临时工作区全部位于 `%TEMP%`，已清理
- 报告与 engineering-lead 的 `implementation-notes.md` **路径分离**，互不覆盖

---

*审核员：`eng-reviewer-2` ｜ 生成时间：2026-11-24 23:5x +08:00 ｜ 基线：`agent_team.py` `9febd776…e123`（512 行）｜ `test_dep_graph.py` `e8ef105b…461e`（631 行 / 46 测试）*
