# ENG-001 实现说明 —— 任务依赖环检测 + ready 拓扑排序

> **文档状态**：§1~§7 为 ENG-001 实现内容；**§8 已由 ENG-002 落地为
> `tests/test_dep_graph.py`（46 个测试）**，§8 的编号表与映射表按 ENG-002 实际
> 交付状态更新（补 R-A / R-B / R-C / R-D 四处）；§6.4 为 ENG-002 的验证证据；
> **§6.5 为变异测试证据**（证明新测试有真实判别力）。

- **任务**：ENG-001（engineering / developer）；§8 由 ENG-002（engineering / reviewer）落地
- **assignee**：`engineering_lead`
- **实现文件**：`agent_team.py`（仓库根，HEAD 396 行 → 512 行）
- **测试文件**：`tests/test_dep_graph.py`（ENG-002 新建，46 个测试）
- **变异探针**：`artifacts/mutation_probe_eng002.py`（3 个定向变异全部被杀死）
- **PRD**：`artifacts/requirements.md`（PROD-001，审核通过）
- **技术方案**：`artifacts/engineering-technical-plan.md`
- **自检脚本**：`artifacts/selfcheck_eng001.py`（69 项，全部 PASS）

---

## 1. 改动清单

| 位置 | 改动 | 对应 PRD |
|---|---|---|
| `agent_team.py:111-163` | 新增纯函数 `find_cycle(tasks, new_task=None)` —— 显式栈迭代 DFS 三色染色，返回闭合环路径 | A-2 / A-4 / A-5 |
| `agent_team.py:166-200` | 新增纯函数 `compute_depths(tasks)` —— 完整图拓扑深度 | C-2 |
| `agent_team.py:203-212` | 新增纯函数 `sort_ready_by_topology(tasks, ready_ids)` —— `(depth, 插入序)` 排序键 | C-2 / C-3 |
| `agent_team.py:241-243` | `get_tasks()` 内新增环检测，抛 `ValueError` + 完整环路径 | A-1 / B-1 / B-2 / U-1 |
| `agent_team.py:306-311` | `cmd_add_task()` 写入口新增环检测（纵深防御），检测优先于存在性检查 | A-1 / A-2 / PRD §4.3 |
| `agent_team.py:413-421` | `cmd_ready()` 改用 `sort_ready_by_topology`，输出格式逐字节不变 | C-1 / C-4 / C-5 |

**未改动**：`tasks.json` 结构（K-12）、事件类型名集合（K-13）、`atomic_json` 写入方式（K-14）、
锁的持有范围与顺序（K-15）、既有校验逻辑（K-16）、CLI 参数集合（K-17）、
`plugin/dsh-agent-team/src/*`（P0 独立数据域）。

---

## 2. 三个纯函数接口（供 ENG-002 直接单测）

```python
def find_cycle(tasks: list[dict[str, Any]], new_task: dict[str, Any] | None = None) -> list[str] | None:
    """返回一条依赖环的闭合任务 ID 路径（首尾同节点）；无环返回 None。

    边方向：X -> Y 表示 "X 依赖 Y"，故路径为「任务 -> 其依赖」。
    new_task 非空时先并入图再检测（写入口校验用）。
    显式栈迭代，不使用递归 —— main() 不捕获 RecursionError。
    时间 O(V+E)；空间 O(V)。
    """


def compute_depths(tasks: list[dict[str, Any]]) -> dict[str, int]:
    """完整图拓扑深度：depth(T) = 0（无依赖）/ 1 + max(depth(D) for D in T.depends_on)。

    含 completed 任务、含跨团队依赖。
    时间 O(V+E)；空间 O(V)。
    """


def sort_ready_by_topology(tasks: list[dict[str, Any]], ready_ids: list[str]) -> list[str]:
    """按 (depth 升序, 插入序升序) 排序 ready 任务 ID。

    深度按完整图算；插入序 = tasks.json 数组下标 => 同层稳定、多次运行逐字节相同。
    """
```

三者**均为纯函数**：无 I/O、无全局状态、不修改入参。ENG-002 可直接
`from agent_team import find_cycle, compute_depths, sort_ready_by_topology` 单测，
无需起 CLI 沙箱。

---

## 3. 关键设计取舍

### 3.1 为什么环检测落在 `get_tasks()` 读取入口

`get_tasks` 是所有命令的公共读取路径（`list-tasks` / `status` / `ready` / `start` /
`complete` / `review` / `block` / `report` / `finish` / `prompt` 全部经由它）。

- **单一真相源**：不会出现"某个命令忘了检查"的漏洞。
- **覆盖非 CLI 来源的环**：环可能来自手工改 `tasks.json`、插件写入、并发竞争 ——
  写入口校验挡不住读取路径上的这类环。
- **消除静默饿死**（本次修复的核心症状）：修复前成环账本下 `ready` 输出仅
  `HEALTHY [engineering] Build` 且 exit=0，调度器看不到任何告警，只会得出
  "没活可干"的结论。

Commander U-1 拍板 **方案 A**：`get_tasks` 遇环抛错，错误信息**必须包含完整成环路径**。

### 3.2 为什么用 DFS 三色染色而非 Kahn

验收要求 A-5 给出**具体成环路径**，Kahn 算法只能报"存在环"无法给路径。
DFS 染色在回边处可直接切出 `stack[stack.index(node):] + [node]` 的闭合路径。

仓库内已有同形态实践（P0 计划行依赖图，独立数据域，未跨域复用代码）：
`plugin/dsh-agent-team/src/p0-store.py:163-172`、`plugin/dsh-agent-team/src/p0-contract.js:79`。

### 3.3 为什么全部用显式栈迭代而非递归

`main()` 的异常捕获列表是 `(ValueError, OSError, KeyError, TypeError, AttributeError)`，
**不含 `RecursionError`**（继承自 `RuntimeError`）。递归 DFS 遇到深链账本会打印完整
traceback 并 exit 1，而不是优雅的 `错误: <msg>` + exit 2。

实测（`artifacts/probe_cycle_cases.py`）：

| 规模 | 环检测耗时 | 结果 |
|---|---|---|
| n=5 | 0.0000s | path_len=6 |
| n=500 | 0.0005s | path_len=501 |
| n=2000 | 0.0021s | path_len=2001 |
| n=5000 | 0.0087s | path_len=5001 |

深度计算 n=5000 为 0.0120s。**全部无栈溢出**。

### 3.4 为什么排序用 depth 口径而非全图 Kahn

PRD C-2 明确定义：必须基于**完整任务图**算 `depth(T)`，排序键 `(depth 升序, 插入序升序)`，
并给出反例 —— "仅对 ready 子集做 Kahn"（ready 子集内无依赖边，退化为插入序，等于没修）。

Commander 审查员进一步指出 **E-6 原判定谓词恒真**（"依赖者不早于被依赖者"对 ready
集合对任意排列都成立，无法区分两种实现），修订为 depth 非降序断言。

**可区分性实测**（同一张图，HEAD 基线 vs 本实现）：

```
场景：R1->R2->R3（R1/R2 completed、R3 pending）、M1->M2（M1 completed、M2 pending）
      深度：R1=0 R2=1 R3=2 M1=0 M2=1
      ready = {R3(depth2), M2(depth1)}，插入序 R3 在前

HEAD 基线（旧实现）: exit=0 ids=['R3', 'M2']   ← depth 非降序被违反
工作区   （本实现）: exit=0 ids=['M2', 'R3']   ← 期望
```

对照脚本：临时目录重建工作区 + `git show HEAD:agent_team.py` 导出的基线同图对跑。

### 3.5 错误优先级：环检测优先于存在性检查

PRD §4.3 错误优先级矩阵（已由 Commander 裁决）：

```
1 slug/项目非active → 2 ID/team/role 非法 → 3 标题或验收标准空 → 4 ID 已存在
→ 5 依赖成环（新增）→ 6 依赖不存在
```

- 理由 A：环更严重，应优先暴露，且环路径对修复更有价值。
- 理由 B：使**自环**获得一致处理（不再先命中 `依赖任务不存在`）。
- 代价：同时缺失且成环时只报环错误；修完环后再看到"依赖任务不存在"，
  是可接受的两步修复。QA-001 需显式覆盖该场景（自检已覆盖，PASS）。

---

## 4. 错误消息契约

```
错误: 任务账本格式错误：检测到任务依赖环: A -> B -> C -> A
```

| PRD 条款 | 要求 | 本实现 |
|---|---|---|
| B-1 | stderr + `错误: ` 前缀 + exit 2 | ✅ 走 `main:392-393` 的 ValueError 通道 |
| B-2 | 语义三件套："依赖"与"环"标识 + 完整路径 + 任务 ID | ✅ 消息含"依赖环"、完整闭合路径、真实任务 ID |
| B-3 | 不得含绝对路径/主目录/临时目录/堆栈 | ✅ 只列任务 ID（自检逐项断言） |
| B-4 | "仅缺失"与"成环"两类错误互斥 | ✅ 仅缺失 → `错误: 依赖任务不存在: missing`（不含环路径） |

**路径方向**：`A -> B -> C -> A`，方向为「任务 -> 其依赖」，与 `depends_on` 字段语义
（我依赖谁）一致；首尾同节点表示闭合；分隔符为 ASCII `->` 两侧各一空格。

---

## 5. 原子性（A-6）验证结果

| 场景 | exit | stderr | tasks.json | events.jsonl | 任务入账 |
|---|---|---|---|---|---|
| 自环 | 2 | 含路径 | 字节不变 | 未新增 | 否 |
| 二节点环 | 2 | 含路径 | 字节不变 | 未新增 | 否 |
| 长环 | 2 | 含路径 | 字节不变 | 未新增 | 否 |

机制：校验在 `save_tasks` 之前；`atomic_json`（temp + `os.replace`）根本没被调用。
失败后锁正常释放，后续命令可正常执行（自检 S-2 三项 PASS）。

---

## 6. 验证证据

### 6.1 现有单元测试回归（K-18）

```
& $py -X utf8 -m unittest tests.test_agent_team -v
Ran 14 tests in 1.311s
OK

& $py -X utf8 -m unittest discover -s tests
Ran 26 tests in 3.831s
OK
```

`tests/test_agent_team.py` **14 个**、`tests/test_plugin_bridge.py` **12 个**，
合计 26 个全绿，**无回归**。

> 注：PRD K-18/L269 与 E-10/L316 原写"15 个"，实测 HEAD 基线为 **14 个**。
> Commander 已确认为 PRD 笔误，以 14 为准。

### 6.2 ENG-001 验收自检（69 项全部 PASS）

```
& $py -X utf8 projects/dep-graph-hardening/artifacts/selfcheck_eng001.py
总计 69 项，通过 69，失败 0
```

覆盖分组：

| 分组 | 项数 | 覆盖 PRD |
|---|---|---|
| A-3 / E-1 六形态判定 | 6 | 自环/二节点/长环拒绝；菱形/独立链/DAG 放行 |
| E-1~E-4 / A-6 原子性 | 21 | exit / 路径 / 字节不变 / events 不新增 / 未入账 / B-3 无路径泄露 |
| E-5 放行场景 | 6 | 依赖正确落库 |
| K-2 / B-4 / §4.3 优先级 | 5 | 仅缺失文案、环优先于缺失 |
| E-6~E-9 / C-2~C-5 拓扑序 | 12 | 深度排序、可区分性、稳定性、格式、team 过滤 |
| §6.1 纯函数接口 | 6 | 三个纯函数直接单测 |
| S-4 / S-5 深图与性能 | 9 | n=500/2000/5000 无栈溢出 + 深度正确 |
| S-2 失败路径无残留锁 | 3 | 锁可再获取、后续命令可执行 |
| U-1 含环账本下只读命令 | 3 | ready / list-tasks / status 均明确报错 |

### 6.3 探针脚本（只读，不污染 `projects/`）

| 脚本 | 用途 |
|---|---|
| `artifacts/probe_behavior.py` | PRD 侧既有行为基线 |
| `artifacts/probe_iterative_cycle.py` | 迭代 DFS 环检测原型 |
| `artifacts/probe_cycle_cases.py` | 环形态 + 深图性能 |
| `artifacts/probe_depth_topo.py` | depth 口径 vs Kahn 子集对照 |
| `artifacts/probe_distinguish.py` | C-2 可区分场景验证 |
| `artifacts/selfcheck_eng001.py` | 69 项验收自检（主证据） |

### 6.4 ENG-002 新增单元测试（`tests/test_dep_graph.py`，46 个全部通过）

```
& $py -X utf8 -m unittest tests.test_dep_graph -v
Ran 46 tests in 1.106s
OK

& $py -X utf8 -m unittest discover -s tests -v
Ran 72 tests in 4.275s
OK
```

| 分组 | 类 | 测试数 | 覆盖 PRD |
|---|---|---|---|
| 纯函数（环检测 / 深度 / 排序键） | `PureFunctionTests` | 15 | A-2/A-4/A-5、C-2、C-3、`new_task` 合并分支 |
| 环拒绝与原子性 | `CycleRejectionTests` | 13 | A-1/A-2/A-3/A-6、B-1~B-4、§4.3 优先级、S-2 |
| ready 输出与顺序 | `ReadyOrderingTests` | 9 | C-1~C-5、E-6/E-7/E-9、K-7 |
| 兼容性 | `CompatibilityTests` | 6 | K-2、K-12、K-13、K-15、K-16、K-17 |
| 深图不栈溢出 | `DeepGraphTests` | 3 | S-4、S-5、T-12 |

全量 **72 个测试全绿**（基线 26 + 新增 46），**无回归**。

> PowerShell 下该命令末尾仍报 exit code 1（stderr 重定向噪声），实际 unittest
> 结果为 OK —— 判定看 unittest 汇总行，不看 pwsh exit code。

**连跑一致性**：全量套件连跑 3 次，均为 `Ran 72 tests ... OK`。

**真实 `projects/` 未被触碰**：跑套件前后对 `projects/` 递归取文件清单 + 全部
SHA-256 快照比对，1094 个文件**逐字节一致**、文件数不变（详见 §6.5）。

---

### 6.5 变异测试（证明测试有真实判别力，不是空跑）

脚本：`projects/dep-graph-hardening/artifacts/mutation_probe_eng002.py`

方法：把 `agent_team.py` 的源码**在内存中**做定向变异后交给测试模块执行
（工作树文件从不被修改），每个变异在独立子进程里跑，超时不会拖死探针。

```
& $py -X utf8 projects/dep-graph-hardening/artifacts/mutation_probe_eng002.py

[M1] sort_ready_by_topology drops the insertion-order tiebreaker
     target=dep_graph_tests.ReadyOrderingTests child_exit=0
     LOADED 9
     BROKEN 1
     KILLED_BY dep_graph_tests.ReadyOrderingTests.test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled
     -> KILLED
[M2] compute_depths loses the +1 offset
     target=dep_graph_tests.PureFunctionTests child_exit=0
     LOADED 14
     BROKEN 3
     KILLED_BY dep_graph_tests.PureFunctionTests.test_compute_depths_counts_cross_team_dependencies
     KILLED_BY dep_graph_tests.PureFunctionTests.test_compute_depths_uses_complete_graph
     KILLED_BY dep_graph_tests.PureFunctionTests.test_sort_ready_by_topology_orders_by_depth_then_insertion
     -> KILLED
[M3] find_cycle stops treating a self-loop as a cycle
     target=dep_graph_tests.PureFunctionTests.test_find_cycle_detects_self_loop child_exit=0
     LOADED 1
     BROKEN 1
     KILLED_BY dep_graph_tests.PureFunctionTests.test_find_cycle_detects_self_loop
     -> KILLED
SURVIVED_MUTATIONS = []
```

**M1 的关键发现（值得记录）**：`sort` 是**稳定排序**，而 `cmd_ready` 传给
`sort_ready_by_topology` 的 ready 列表本身就是账本插入序
（`agent_team.py:416` 按 `tasks` 顺序构造），所以在 **CLI 路径上**纯 `depth`
键与 `(depth, position)` 键输出**完全相同** —— 该差异在 CLI 层**不可观测**。

因此 M1 只能在**纯函数层**被观测：`sort_ready_by_topology(tasks, ready_ids)`
在 `ready_ids` 顺序与账本顺序不一致时，`(depth, position)` 才会把账本位置
作为决胜键。对应测试方法：
`test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled`
（`ReadyOrderingTests`）。

> 这一条同时说明：**仅用 CLI 端到端断言无法证明 C-3 的插入序决胜键被实现**，
> 必须存在一条直接调用纯函数、喂入乱序 `ready_ids` 的用例。

### 6.6 纯函数前置条件：`compute_depths` / `sort_ready_by_topology` 隐含「输入图必须无环」

**这是独立审查（eng-reviewer-2）发现的重要技术事实，实现方在此登记。**

两个纯函数**隐含前置条件「输入图必须无环」**，该前置条件完全依赖
`get_tasks` 的守卫（`agent_team.py:241-243`）：

```python
# agent_team.py:241-243（get_tasks 内）
cycle = find_cycle(tasks)
if cycle:
    raise ValueError(f"任务账本格式错误：检测到任务依赖环: {' -> '.join(cycle)}")
```

**实测**：把 `agent_team.py` 直接喂成环图给纯函数（绕过 `get_tasks` 守卫）：

| 喂入的图 | `compute_depths` 结果 |
|---|---|
| `A → A`（自环） | **HANG** |
| `A → B → A` | **HANG** |
| `A → B → C → D → A` | **HANG** |

**机理**：`compute_depths` 的主循环（`agent_team.py:186-199`）在压栈时只把
**尚未计算**的依赖压入（`:193` 的 `d not in depth`）。环上节点的依赖永远不会被
计算完成 → 无限重复压栈 → `while stack` 永不终止。

**严重性**：**移除守卫 = CLI 静默挂死** —— 无超时、无异常、无报错、进程不返回。

**因此**：
- 守卫 `agent_team.py:241-243` 是**功能性安全边界**，不只是"友好报错"；
- 任何**绕过 `get_tasks`** 直接调用 `compute_depths` / `sort_ready_by_topology`
  的代码路径，都必须**自行保证图无环**；
- 本实现中该前置条件由 `get_tasks` 统一保证（`cmd_ready` 等全部走 `get_tasks`）；
- 纯函数单测因此**不得**喂入成环图 —— 见 §6.5 的 M3 变异处理：M3 让 `find_cycle`
  失去自环判定后，整类跑会因该 HANG 而 TIMEOUT，这属于**在被测行为作用域内的
  挂死 → 判为 KILLED**（以挂死形式检出），而非"变异构造有缺陷"。

> 后续可选加固（不在本次交付范围，未实施）：在 `compute_depths` 内加一个
> 独立的环检测短路，或把 `compute_depths` 改为对已计算节点做 visited 标记而非
> `d not in depth`。当前依赖调用方保证，**无 CLI 可达路径会违反该前置条件**。

---

## 7. 有意的行为变更（需 Commander 知悉）

| 命令 | 变更前 | 变更后 | 触发条件 |
|---|---|---|---|
| `ready` | 永远 exit 0，成环时静默返回空集/部分结果 | exit 2 + `错误: ...检测到任务依赖环: <路径>` | 账本含环 |
| `list-tasks` | 正常读出坏数据 | exit 2 + 环路径 | 账本含环 |
| `status` | 正常读出坏数据 | exit 2 + 环路径 | 账本含环 |
| `add-task` | 恒不触发环检测 | 成环时 exit 2 | 纯 CLI 下**恒不触发**（见下） |

**正常图（无环）下所有命令行为逐字节不变。**

### 7.1 为什么 `add-task` 的环检测在纯 CLI 下恒不触发

新任务 `X` 的依赖只能引用**已存在**的任务（`cmd_add_task` 的 known 集合来自当前账本），
边只从"新 → 旧"方向添加，**永不产生回路**。实测 `add-task SELF --depends-on SELF`
返回 exit 2 `错误: 依赖任务不存在: SELF`（命中存在性检查，先于环检测）。

因此环检测在写入口**恒不触发**，但契约仍必须实现：
- 存量图已含环时，`add-task` 应**拒绝新增任务**而不是放任图继续腐化；
- 未来若增加 `edit-task` / `set-depends`，`find_cycle(tasks, new_task)` 可直接复用。

**端到端验证环检测的唯一可行路径是改写 `tasks.json` 构造存量环** —— 这也是
QA-001 必须采用的路径（QA Lead 在 `artifacts/qa-briefs.md` D 阶段已确认）。

---

## 8. ENG-002 交接：测试用例设计（PRD §5.2 T-1~T-8 + 实现者扩展 T-1~T-17）

**最终落点（ENG-002 实际交付）**：`tests/test_dep_graph.py`（新建独立文件，71 个测试
总数中的 46 个来自本文件）。理由：`unittest discover -s tests` 会自动收编独立文件，
无需改动既有 `tests/test_agent_team.py`，避免与既有 14 个用例的基线产生耦合。
路径在任务提交的 `--artifact` 中登记。

> **行号口径统一**（本次 resubmit 按 eng-reviewer-2 §0.4 定案重校）：
> `agent_team.py` = **512 行**（字节层 LF 512 / `splitlines()` 512 / CR 0 / 无 BOM）；
> `tests/test_dep_graph.py` = `artifacts/test_dep_graph.py` = **631 行**
> （字节层 LF 631 / `splitlines()` 631）。两份测试文件 SHA-256 一致 =
> `E8EF105BCC2F406A7A64BA271CFAAEB7EA09285DA6315F08F37954B5E386461E`。
> PowerShell 5.1 的 `Get-Content | Measure-Object -Line` 在这两个文件上分别给出
> 433 / 540，是其**流式分块计数口径**造成的低估，与 CRLF 无关（两文件均为纯 LF），
> **不作为行数依据**。

### 8.1 PRD T 编号 ↔ 实现者 T 编号 映射表

审查员指出的 R-C 风险（§8 标题写「T-1~T-8」但表内列到 T-16，会让 QA-001 按
PRD T-3 核对时误判）在此消除。两侧编号对照如下：

| PRD T 编号 | PRD 要求 | 实现者 T 编号 | 实现位置（`tests/test_dep_graph.py`） |
|---|---|---|---|
| PRD T-1 | 至少 4 个独立测试方法：自环 / 两节点环 / 三节点以上长环 / 菱形依赖 | T-1、T-2、T-3、T-4（恰好 4 个独立方法） | `PureFunctionTests.test_find_cycle_detects_self_loop`、`..._two_node_loop`、`..._long_loop`、`..._accepts_diamond_graph` |
| PRD T-2 | 至少 2 个独立测试方法：独立链 / 纯 DAG 均放行 | **T-5a、T-5b（已按 R-A 拆成 2 个独立方法）** | `..._accepts_independent_chains`、`..._accepts_pure_dag` |
| PRD T-3 | depth 口径可区分（不得沿用"依赖者不早于被依赖者"恒真谓词） | **T-7** | `ReadyOrderingTests.test_ready_order_is_depth_non_decreasing`、`..._distinguishes_depth_from_insertion_order` |
| PRD T-4 | 同层稳定 / 多次运行逐字节一致 | **T-8** | `test_same_depth_tasks_keep_insertion_order`、`test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled`、`test_ready_order_is_byte_identical_across_runs` |
| PRD T-5 | 原子性：tasks.json 字节不变 / events 不新增 / 不入账 | **T-9** | `CycleRejectionTests.test_rejection_does_not_append_task_created_event`、`test_rejected_task_is_not_recorded` |
| PRD T-6 | K-1~K-18 未回归 | **T-17（本轮补行）**：现有套件全绿即覆盖 | `CompatibilityTests`（K-2/K-12/K-13/K-15/K-16/K-17 六条显式用例）+ `discover -s tests` 全绿 |
| PRD T-7 | 测试写法要求（不改真实 `projects/`、不断言精确错误字符串） | 「测试写法要求」块 + `DepGraphTestCase` 全部助手 | 见下方「测试写法要求」块 |

> **PRD T-3 复核结论**：审查员已独立核实，实现者 T-7 承载 E-6a 场景
> （断言 `['M2','R3']` 且与 HEAD 旧实现结果 `['R3','M2']` 不同），整个设计表中
> "依赖者不早于被依赖者"出现 0 次 → 满足 PRD T-3 实质要求，无需修改。

### 8.2 实现者用例总表（T-1~T-17）

| 编号 | 用例 | 断言要点 | 优先级 |
|---|---|---|---|
| T-1 | 自环 | `find_cycle([A→A])` == `['A','A']`；CLI 读取路径 exit 2 + 路径首尾闭合 | P0 |
| T-2 | 两节点环 | `find_cycle` == `['A','B','A']`；CLI exit 2 + 完整路径 | P0 |
| T-3 | 三节点以上长环 | `find_cycle` 返回完整长路径（含首尾闭合）；CLI 同上 | P0 |
| T-4 | 菱形依赖图 | `find_cycle` 返回 None；CLI **不报错**、正常输出 | P0 |
| T-5a | 独立链放行 | `find_cycle` 返回 None；CLI 正常输出 ready 根任务 | P0 |
| T-5b | 纯 DAG 放行 | `find_cycle` 返回 None；CLI 正常输出 | P0 |
| T-6 | depth 口径排序 | `compute_depths` 在**完整图**上算（含 completed）；`sort_ready_by_topology` 按 `(depth, 插入序)` | P0 |
| T-7 | E-6 可区分场景 | depth 口径下 ready 输出**深度非降序**，且**与 HEAD 旧实现结果不同**（通用谓词，见 §8.4） | P0 |
| T-8 | 同层稳定性 | 同 depth 多个任务按插入序；连续多次运行 stdout 逐字节相同 | P1 |
| T-9 | 原子性 | 成环拒绝后 tasks.json 字节不变、events.jsonl 未新增 `task.created`、任务未入账 | P0 |
| T-10 | 错误互斥 | "仅缺失"→ 含 `依赖任务不存在` 且不含环路径；"成环"→ 含环路径 | P0 |
| T-11 | 错误优先级 | 同时缺失且成环 → 只报环错误（PRD §4.3 第 5 条优先于第 6 条） | P0 |
| T-12 | 深图不栈溢出 | n=2000 长链与长环：CLI exit 2 或 0，**不得**出现 RecursionError traceback（exit 1） | P0 |
| T-13 | 无残留锁 | 成环失败后锁可再次获取，后续命令可正常执行 | P1 |
| T-14 | B-3 无路径泄露 | 环错误消息不含绝对路径、主目录、临时目录、堆栈 | P0 |
| T-15 | `--team` 过滤 | 过滤在排序前执行，但深度按完整图算（跨队深度参与排序） | P1 |
| T-16 | 空结果 | `ready --team <不存在团队>` → stdout 空 + exit 0 | P1 |
| T-17 | K-1~K-18 未回归（本轮补行，R-B） | 现有套件全绿即覆盖；并对 K-2/K-12/K-13/K-15/K-16/K-17 六条做显式用例 | P0 |

**补充建议（P1，非 PRD 强制）**：T-9~T-16（超出 PRD §5.2 要求），审查员判为加分项，保留。

> **T-16 构造性提示**：非环 DAG 中只要存在「根任务」（无依赖）它就必然 ready，
> 因此**无法**用纯 DAG 构造空 ready 集；真正的空 ready 只可能来自「环」（已被 A-3
> 拒绝，exit 2）。空结果必须用 `--team` 过滤到空团队来验证 —— 这是实现期实测踩到的坑。

### 8.3 `find_cycle(tasks, new_task)` 纵深防御分支的覆盖

Commander 指示："保持现状，不要改，但请在 ENG-002 的测试里**显式覆盖这个分支**，
把'纵深防御有效'变成有测试保证的行为。"

纯 CLI 到不了该分支（新任务只能引用已存在 ID，且重复 ID 检查先于环检测触发），
因此必须**直接调用纯函数**覆盖：

| 断言 | 实现位置 |
|---|---|
| `find_cycle(tasks, new_task)` 在**合并图**上发现闭环（新任务与既有任务互指） | `PureFunctionTests.test_find_cycle_merges_new_task_argument` |
| `find_cycle(tasks, new_task)` 返回的路径首尾闭合 | 同上 |
| `find_cycle(tasks, None)` 与 `find_cycle(tasks)` 行为完全一致 | 同上 |

### 8.4 测试写法要求（AGENTS.md + PRD A-6 + PRD §5.1.1）

- 必须沿用 `tests/test_agent_team.py` 现有 `setUp` 的 tempfile + patch
  `ROOT`/`PROJECTS`/`TEAMS` 助手，**不得**触碰真实 `projects/` 目录；
- 断言**不得依赖错误消息的精确字符串**（PRD L162 明确"具体措辞由 ENG-001 决定，
  QA-001 不得依赖精确字符串匹配"）—— 按**语义**断言：含"依赖"、含"环"、含完整闭合路径；
- **拓扑序断言必须用通用谓词** `depth(out[i]) <= depth(out[i+1])`，
  **不得绑死固定 ID / 链长 / 深度数值**（PRD §5.1.1 L340 明确禁止把设计表的
  ID/链长/深度写成 QA-001 的唯一合法输入形式）。实现见
  `DepGraphTestCase.assert_depth_nondecreasing()` 与 `assert_insertion_stable()`；
- **就绪集合断言必须用集合比较**（先比成员，再单独比顺序），
  避免"顺序错"被"成员错"掩盖，或反之；
- 环路径提取用正则 `([A-Za-z0-9_-]+(?:\s*->\s*[A-Za-z0-9_-]+)+)`，
  不假设任何具体措辞或固定 ID。

### 8.5 ENG-002 实测结果

`tests/test_dep_graph.py`：**46 个测试全部通过**。
全量 `unittest discover -s tests`：**Ran 72 tests, OK**
（基线 26 = `test_agent_team` 14 + `test_plugin_bridge` 12，新增 46）。
全量套件**连跑 3 次**均 `Ran 72 tests ... OK`。

真实 `projects/` 未被触碰：跑套件前后递归取文件清单 + 全部 SHA-256 快照比对，
**1094 个文件逐字节一致**、文件数不变。

首轮曾有 2 处断言自身写错（均已修正，属测试写法问题，非实现缺陷）：
1. `list-tasks` 在账本为空时输出 `没有任务`，而非空串 —— 断言改为"输出不含任务 ID"。
2. `BLOCKED_DEP` 依赖已完成的 `DONE`，因此**也属于 ready**；
   原期望集漏了它 —— 期望集修正为 `{"BLOCKED_TASK", "BLOCKED_DEP"}`，
   并补断言 `RUNNING`（in_progress）不在 ready 集内。

第二轮（变异自查后）新增 1 个用例：
3. `test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled`
   —— M1 变异（排序键丢掉插入序决胜）在 **CLI 路径上不可观测**（`sort` 稳定 +
   `cmd_ready` 传入的 ready 列表本身即账本序），因此该断言必须落在**纯函数层**，
   直接喂入乱序 `ready_ids`。详见 §6.5。

### 8.6 三层断言结构（审查期补齐，R-D 兜底）

`test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled`
现为**三层断言**：

```python
ordered = team.sort_ready_by_topology(tasks, ["CCC", "AAA", "BBB"])
self.assertEqual(ordered, ["AAA", "BBB", "CCC"],
                 "C-3: the ledger position must break ties, not the input order")
# Generic predicate as well, so the assertion does not hinge on this
# one fixed ID set (PRD §5.1.1 L340/L342).
self.assert_depth_nondecreasing(ordered, tasks)
self.assert_insertion_stable(ordered, tasks)
```

| 层 | 断言 | 职责 | 能否删除 |
|---|---|---|---|
| ① | `assertEqual(ordered, ["AAA","BBB","CCC"])` | **核心**：证明第二决胜键是**账本位置**而非**输入顺序**。输入被刻意构造成与账本顺序不一致（`["CCC","AAA","BBB"]`），只有 `(depth, position)` 实现能输出账本序；纯 `depth` 键会原样返回输入序 | **不可删** —— 删了 M1 变异就杀不掉任何测试（§6.5） |
| ② | `assert_depth_nondecreasing(ordered, tasks)` | 通用谓词 `depth(out[i]) <= depth(out[i+1])`，兜底"深度口径"语义 | 可独立保留，不依赖固定 ID 集 |
| ③ | `assert_insertion_stable(ordered, tasks)` | 通用谓词"同层保持插入序"，兜底 C-3 的稳定性语义 | 可独立保留，不依赖固定 ID 集 |

②③ 存在的意义：① 虽然是杀死 M1 的唯一手段，但它写死了 ID 集与期望列表；
②③ 用**不依赖任何固定 ID 集 / 链长 / 深度数值**的谓词，把判定从"这一个具体
输入"解放出来，符合 PRD §5.1.1 L340/L342「禁止把设计表的 ID/链长/深度写成
QA-001 的唯一合法输入形式」。

> 口径说明：① 写死 ID 与"把 PRD 基准实例 ID 写死"**性质不同** —— PRD 基准实例
> （R1→R2→R3 / M1→M2）是一个**被测语义**；① 是**刻意构造反例输入**以暴露
> 纯函数第二排序键，是变异测试的判别探针。PRD 基准实例由
> `test_ready_order_is_depth_non_decreasing` /
> `test_ready_order_distinguishes_depth_from_insertion_order` 以**谓词式**覆盖，
> 未写死 ID 列表。

---

## 9. 已知限制

1. **纯 CLI 无法制造环** —— 环检测的端到端验证依赖改写 `tasks.json`（§7.1）。
2. **只读诊断命令在成环账本下不可用** —— `status` / `list-tasks` / `report` 均会 exit 2。
   这是 Commander U-1 拍板的方案 A（响亮失败优于静默读出坏数据）；错误消息给出完整
   环路径，用户可照路径手工修复账本。
3. **`ready` 的深度排序与"就绪"语义是两个维度** —— 深度反映的是完整图的依赖层级，
   而非"还有几层没解锁"。二者不冲突：ready 集合内无依赖边，depth 序反映的是
   各 ready 任务在整张图中的位置。
4. **悬空依赖**（dep 不在账本）由 `get_tasks` 的既有存在性校验先行拦截
   （`任务账本格式错误：依赖任务不存在`），环检测不会看到悬空边。
5. **`agent_team.py` 行号已从 396 变为 512** —— `README.md` 与
   `projects/workbench-v09/artifacts/V09-01-capability-matrix.md:89` 等文档引用了
   旧行号，是否更新由 Commander 统一处理（R-E）。
   **行数口径**：`agent_team.py` = 512 行（LF 512 / `splitlines()` 512 / CR 0 / 无 BOM）；
   `tests/test_dep_graph.py` = `artifacts/test_dep_graph.py` = 631 行（LF 631 /
   `splitlines()` 631）。PowerShell 5.1 `Get-Content | Measure-Object -Line` 在这两
   个文件上分别给出 433 / 540，是**流式分块计数口径**造成的低估（两文件均为纯
   LF，与 CRLF 无关），**不作为行数依据**。
6. **测试文件独立于既有测试基线** —— `tests/test_dep_graph.py` 不复用
   `tests/test_agent_team.py` 的 `setUp` 助手（而是自带等价的 `DepGraphTestCase`
   基类），目的是让 46 个新用例与既有 14 个基线用例互不影响、可独立审阅；
   代价是存在少量助手代码重复。
7. **C-3 的"插入序决胜键"在 CLI 端不可观测** —— 因为 `sorted` 稳定且
   `cmd_ready` 传入的 ready 列表本身已是账本序，纯 `depth` 键与
   `(depth, position)` 键在 CLI 路径上输出完全相同（§6.5）。这条性质意味着
   **任何只做 CLI 端到端断言的测试都无法证明决胜键被实现**；必须存在一条
   直接调用 `sort_ready_by_topology` 且喂入乱序 `ready_ids` 的用例，
   即 `test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled`。
   对未来维护者的实际影响：如果有人把 `sort_ready_by_topology` 改成纯 `depth` 键，
   **生产行为在 CLI 路径上不会变化**，只有该纯函数用例会失败。
8. **纯函数的无环前置条件由调用方保证** —— `compute_depths` /
   `sort_ready_by_topology` 喂入成环图会**静默挂死**（无超时、无异常），
   完全依赖 `get_tasks` 的守卫 `agent_team.py:241-243`。绕过守卫直接调用纯函数
   的代码路径必须自行保证图无环。详见 §6.6。
