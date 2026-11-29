# ENG-002 delegation brief —— 补充依赖图功能的单元测试

- **任务 ID**：ENG-002
- **团队 / 角色**：engineering / reviewer
- **assignee**：`engineering_lead`
- **依赖**：ENG-001（completed，审核 APPROVE）
- **状态**：已提交审核（status = review）
- **执行会话**：由 Commander 创建的独立 Reviewer 负责审核，本 brief 为交付说明

---

## 1. 交付物

| 产物路径 | 内容 | 说明 |
|---|---|---|
| `tests/test_dep_graph.py` | 新建，46 个测试 | `unittest discover -s tests` 自动收编 |
| `projects/dep-graph-hardening/artifacts/test_dep_graph.py` | 与上一行**内容一致**（SHA256 相同） | 因 `artifact_path` 要求产物必须在项目目录内，登记用此副本 |
| `projects/dep-graph-hardening/artifacts/implementation-notes.md` | §8 重写 + 新增 §6.4 / §6.5 / §6.6 + §8.6 | 见 §4 补齐清单 |
| `projects/dep-graph-hardening/artifacts/mutation_probe_eng002.py` | 变异探针 | 3 个定向变异全部被杀死，证明测试有真实判别力 |

`cmd_complete` 会**覆盖** `task["artifacts"]`，本次提交显式列全全部产物（已核对账本：
ENG-002 artifacts = `['artifacts/implementation-notes.md', 'artifacts/test_dep_graph.py',
'artifacts/delegation-brief-ENG-002.md', 'artifacts/mutation_probe_eng002.py']`）。

**行号口径**（本次 resubmit 按 eng-reviewer-2 §0.4 定案重校）：
`agent_team.py` = **512 行**（LF 512 / `splitlines()` 512 / CR 0 / 无 BOM）；
`tests/test_dep_graph.py` = `artifacts/test_dep_graph.py` = **631 行**
（LF 631 / `splitlines()` 631），两份 SHA-256 一致 =
`E8EF105BCC2F406A7A64BA271CFAAEB7EA09285DA6315F08F37954B5E386461E`。
PowerShell 5.1 `Get-Content | Measure-Object -Line` 在这两文件上分别给出 433 / 540，
是其**流式分块计数口径**造成的低估（两文件均为纯 LF，与 CRLF 无关），**不作为依据**。

---

## 2. 测试文件结构

`tests/test_dep_graph.py`（**631 行**，按 `splitlines()` 口径）：

### 2.1 `DepGraphTestCase` 基类

- `setUp`：tempfile.TemporaryDirectory + patch `team.ROOT` / `team.PROJECTS` / `team.TEAMS`
  → **不触碰真实 `projects/` 目录**（PRD A-6 / PRD T-7）
- `cli(*args, code=0)`：patch `sys.argv` + 捕获 stdout/stderr，断言返回码
- `ready_ids(*args)`：跑 `ready` 并按**输出顺序**返回任务 ID
- `write_ledger(tasks)` / `ledger_bytes()`：直写 `tasks.json`（构造环的唯一可行路径）
- `event_types()`：读取 `events.jsonl` 的事件类型序列
- `assert_cycle_error(stderr, expected_ids)`：**语义**断言（B-1/B-2/B-3/A-5）
- `_extract_path(stderr)`：正则 `([A-Za-z0-9_-]+(?:\s*->\s*[A-Za-z0-9_-]+)+)` 提取闭合路径
- `assert_depth_nondecreasing(ordered_ids, tasks)`：**通用谓词**
  `depth(out[i]) <= depth(out[i+1])`
- `assert_insertion_stable(ordered_ids, tasks)`：同层保插入序

### 2.2 五个测试类

| 类 | 测试数 | 覆盖 |
|---|---|---|
| `PureFunctionTests` | 15 | 三形态环检测、菱形/独立链/纯 DAG 放行、`new_task` 合并分支、不修改入参、确定性、完整图深度、跨团队深度、排序键 |
| `CycleRejectionTests` | 13 | 三形态拒绝、菱形/独立链/DAG 放行、原子性（字节不变/不新增事件/不入账）、锁释放、错误互斥、§4.3 优先级 |
| `ReadyOrderingTests` | 9 | 输出格式、深度非降序、可区分性、3 次逐字节一致、同层插入序（CLI + 纯函数）、候选集不变、`--team` 过滤、空结果 |
| `CompatibilityTests` | 6 | K-2 / K-12 / K-13 / K-15 / K-16 / K-17 |
| `DeepGraphTests` | 3 | 深链不崩、深环完整路径、深图深度正确 |

---

## 3. 验证方式与结果

```powershell
$py = "C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"

& $py -X utf8 -m unittest tests.test_dep_graph -v
# Ran 46 tests in 1.106s
# OK

& $py -X utf8 -m unittest discover -s tests -v
# Ran 72 tests in 4.275s
# OK
```

**全量 72 个测试全绿**（基线 26 = `test_agent_team` 14 + `test_plugin_bridge` 12，新增 46），**无回归**。

> PowerShell 下该命令末尾仍报 exit code 1（stderr 重定向噪声），实际 unittest 结果为
> OK —— 判定看 unittest 汇总行，不看 pwsh exit code。

**连跑一致性**：全量套件连跑 3 次，均 `Ran 72 tests ... OK`。

**真实 `projects/` 未被触碰**：跑套件前后递归取文件清单 + 全部 SHA-256 快照比对，
**1094 个文件逐字节一致**、文件数不变。

**变异测试**（`artifacts/mutation_probe_eng002.py`，详见 `implementation-notes.md` §6.5）：

| 变异 | 目标类 | 结果 |
|---|---|---|
| M1 排序键丢掉插入序决胜 | `ReadyOrderingTests` | **KILLED**（1 个方法捕获） |
| M2 深度丢掉 +1 偏移 | `PureFunctionTests` | **KILLED**（3 个方法捕获） |
| M3 自环不再算环 | `PureFunctionTests.test_find_cycle_detects_self_loop` | **KILLED** |

`SURVIVED_MUTATIONS = []`

> M1 有一个值得记录的技术细节：`sort` 稳定 + `cmd_ready` 传入的 ready 列表本身即
> 账本序 → 纯 `depth` 键与 `(depth, position)` 键在 **CLI 路径上输出完全相同**，
> 该差异只在**纯函数层**（喂入乱序 `ready_ids`）可观测。故 M1 的断言落在
> `test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled`。

---

## 4. 审查意见四处补齐（R-A / R-B / R-C / R-D）

| 编号 | 审查员意见 | 本轮处理 | 证据 |
|---|---|---|---|
| **R-A** | PRD T-2 要求"≥2 个独立测试方法"，原 §8 把"独立链"和"纯 DAG"合在 T-5 一行 | **拆成 T-5a / T-5b 两个独立测试方法** | `PureFunctionTests.test_find_cycle_accepts_independent_chains`、`..._accepts_pure_dag` |
| **R-B** | PRD T-6（K-1~K-18 未回归）在 §8 设计表中完全缺行 | **补 T-17 行**："现有套件全绿即覆盖"，并对 K-2/K-12/K-13/K-15/K-16/K-17 做六条显式用例 | `CompatibilityTests`（6 个）；`implementation-notes.md` §8.2 |
| **R-C** | §8 标题写「T-1~T-8」但表内列到 T-16，QA-001 按 PRD T-3 核对会误判 | **标题改为**「PRD §5.2 T-1~T-8 + 实现者扩展 T-1~T-17」，并**新增 §8.1 映射表**（PRD T 编号 ↔ 实现者 T 编号 ↔ 实现位置） | `implementation-notes.md` §8.1 |
| **R-D** | 拓扑序断言须用通用谓词，不得绑死固定 ID/链长/深度数值 | 断言实现为 `assert_depth_nondecreasing()`，谓词 `depth(out[i]) <= depth(out[i+1])`；测试用例本身也不绑定固定链长。**审查期进一步补成三层断言**（§7.2）：① 硬编码列表（唯一能杀死 M1，核心）+ ② 深度非降序谓词 + ③ 同层插入序谓词 | `DepGraphTestCase.assert_depth_nondecreasing`；§8.4；§7.2 |

### 4.1 §8.1 映射表（PRD T ↔ 实现者 T）

| PRD T | 实现者 T | 实现位置 |
|---|---|---|
| PRD T-1（≥4 独立方法） | T-1 / T-2 / T-3 / T-4（恰好 4 个独立方法） | `PureFunctionTests.test_find_cycle_detects_self_loop` / `..._two_node_loop` / `..._long_loop` / `..._accepts_diamond_graph` |
| PRD T-2（≥2 独立方法） | T-5a / T-5b（已拆） | `..._accepts_independent_chains` / `..._accepts_pure_dag` |
| PRD T-3（depth 可区分） | T-7 | `ReadyOrderingTests.test_ready_order_is_depth_non_decreasing` / `..._distinguishes_depth_from_insertion_order` |
| PRD T-4（同层稳定/字节一致） | T-8 | `test_same_depth_tasks_keep_insertion_order` / `test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled` / `test_ready_order_is_byte_identical_across_runs` |
| PRD T-5（原子性） | T-9 | `CycleRejectionTests.test_rejection_does_not_append_task_created_event` / `test_rejected_task_is_not_recorded` |
| PRD T-6（K-1~K-18 未回归） | **T-17（本轮补行）** | `CompatibilityTests` 六条 + `discover -s tests` 全绿 |
| PRD T-7（测试写法要求） | 「测试写法要求」块 + `DepGraphTestCase` 全部助手 | §8.4 |

---

## 5. `find_cycle(tasks, new_task)` 纵深防御分支的显式覆盖

Commander 指示"保持现状，不要改，但请在 ENG-002 的测试里**显式覆盖这个分支**，
把'纵深防御有效'变成有测试保证的行为"。

纯 CLI 到不了该分支（新任务只能引用已存在 ID，且重复 ID 检查先于环检测触发），
故**直接调用纯函数**覆盖，见
`PureFunctionTests.test_find_cycle_merges_new_task_argument`：

1. `find_cycle(tasks, new_task)` 在**合并图**上发现闭环（新任务与既有任务互指）→ 非 None
2. 返回路径首尾闭合 → `merged[0] == merged[-1]`
3. `find_cycle(tasks, None)` 与 `find_cycle(tasks)` 行为完全一致

另：`test_add_task_rejects_a_cycle_shaped_new_task_record` 从 CLI 侧覆盖
"新任务 ID 与既有任务重复"时的分支（此时重复 ID 检查先触发，断言错误信息含该 ID
且账本字节不变）。

---

## 6. 关键断言口径（供 Reviewer 核对）

1. **不断言精确错误字符串** —— PRD L162 明确"具体措辞由 ENG-001 决定，QA-001 不得
   依赖精确字符串匹配"。`assert_cycle_error` 只断言：含 `错误:` 前缀、含"依赖/环"
   语义标识、含**闭合完整路径**、路径项匹配任务 ID 形态、不含绝对路径/主目录/
   临时目录/堆栈。
2. **就绪集合用集合比较，顺序单独断言** —— 避免"顺序错"被"成员错"掩盖，或反之。
   `test_ready_candidate_set_is_unchanged` 断言集合 == `{"BLOCKED_TASK","BLOCKED_DEP"}`
   且 `RUNNING`（in_progress）不在集合内。
3. **深度非降序用通用谓词** —— `depth(out[i]) <= depth(out[i+1])`，断言消息里打印
   实际 depth 值便于定位，但**不**把任何固定 depth 数值写死为期望。
4. **空 ready 只能靠 `--team` 过滤** —— 非环 DAG 中只要有根任务它就必然 ready，
   无法构造空 ready 集；真正空 ready 只可能来自环（已被 A-3 拒绝 exit 2）。
   实现期实测踩到的坑，已在 §8.2 记录。

---

## 7. 首轮 2 处失败（自身断言写错，已修正；非实现缺陷）

| 失败 | 原因 | 修正 |
|---|---|---|
| `test_existing_dependency_validation_is_unchanged` — `'没有任务\n' != ''` | `list-tasks` 在账本为空时输出 `没有任务`，我误以为输出空串 | 断言改为"输出不含任务 ID"（仍验证"被拒的 add 未创建任务"） |
| `test_ready_candidate_set_is_unchanged` — 期望集缺 `BLOCKED_DEP` | `BLOCKED_DEP` 依赖已完成的 `DONE`，因此**也属于 ready**；期望集漏了它 | 期望集修正为 `{"BLOCKED_TASK","BLOCKED_DEP"}`，并补断言 `RUNNING` 不在集合内 |

第二轮（变异自查后）新增 1 个用例，见 §7.1。

### 7.1 变异自查暴露的一个测试缺口（已补）

Commander 指定 M1 变异（排序键从 `(depth, 插入序)` 改成纯 `depth`）应被某个测试
杀死。**首轮它打不掉任何测试** —— 原因不是实现有问题，而是：

- Python 的 `sorted` 是**稳定排序**；
- `cmd_ready`（`agent_team.py:416`）传给 `sort_ready_by_topology` 的 ready 列表
  本身**就是账本插入序**；
- 因此在 **CLI 路径上**纯 `depth` 键与 `(depth, position)` 键输出**完全相同**，
  该差异**在端到端断言里根本不可观测**。

实测确认（对同一账本分别用两种键）：输出逐字一致。

**修正**：把该断言下沉到**纯函数层**，直接喂入与账本顺序**不一致**的 `ready_ids`：

```python
def test_same_depth_tasks_keep_insertion_order_even_when_ready_input_is_shuffled(self):
    tasks = [make_task("AAA"), make_task("BBB"), make_task("CCC")]
    ordered = team.sort_ready_by_topology(tasks, ["CCC", "AAA", "BBB"])
    self.assertEqual(ordered, ["AAA", "BBB", "CCC"], ...)
```

修正后 M1 **被杀死**，M2 / M3 本就已被杀死，`SURVIVED_MUTATIONS = []`。

**对实现方的实际含义**（已写入 `implementation-notes.md` §9 第 7 条）：如果未来有人
把 `sort_ready_by_topology` 改成纯 `depth` 键，**生产行为在 CLI 路径上不会变化**，
只有这条纯函数用例会失败。反过来说，**只做 CLI 端到端断言永远无法证明 C-3 的
插入序决胜键被实现**。

### 7.2 三层断言结构（审查期补齐，R-D 兜底）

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
| ① | `assertEqual(ordered, ["AAA","BBB","CCC"])` | **核心**：证明第二决胜键是**账本位置**而非**输入顺序**。输入被刻意构造成与账本顺序不一致（`["CCC","AAA","BBB"]`），只有 `(depth, position)` 实现能输出账本序；纯 `depth` 键会原样返回输入序 | **不可删** —— 删了 M1 变异就杀不掉任何测试（§7.1） |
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

### 7.3 纯函数前置条件（独立审查发现，实现方登记）

`compute_depths` / `sort_ready_by_topology` **隐含前置条件「输入图必须无环」**，
完全依赖 `get_tasks` 的守卫（`agent_team.py:241-243`）。实测绕过守卫直接喂成环图
→ 自环 `A→A` / `A→B→A` / `A→B→C→D→A` **全部 HANG**（`compute_depths` 主循环
`agent_team.py:186-199` 压栈时只把**尚未计算**的依赖压入 `:193` 的 `d not in depth`
→ 环上节点无限重复压栈 → `while stack` 永不终止）。
**移除守卫 = CLI 静默挂死**（无超时、无异常、无报错）。
详见 `implementation-notes.md` §6.6。

---

## 8. 已知限制

1. 测试文件**不复用** `tests/test_agent_team.py` 的 `setUp` 助手，而是自带等价的
   `DepGraphTestCase` 基类 —— 好处是 46 个新用例与既有 14 个基线用例互不影响、可
   独立审阅；代价是少量助手代码重复。已登记在 `implementation-notes.md` §9 第 6 条。
2. 环的端到端验证仍依赖直写 `tasks.json`（纯 CLI 无法造环，§7.1）。
3. 深图用例取 n=2000（覆盖 QA-002 的 500/2000/5000 区间下限与上限之一）；
   性能上限由 QA-002 覆盖。
4. C-3 的"插入序决胜键"在 CLI 端不可观测（§7.1）—— 必须靠纯函数用例覆盖。
5. 纯函数的无环前置条件由调用方保证（§7.3）—— 绕过 `get_tasks` 直接喂成环图会
   **静默挂死**；守卫 `agent_team.py:241-243` 是功能性安全边界，不只是友好报错。

---

## 9. 请 Reviewer 重点核对

1. R-A / R-B / R-C / R-D 四处补齐是否到位（对照 §4 表格 + `implementation-notes.md` §8.1/§8.2/§8.4）
2. `tests/test_dep_graph.py` 是否**完全不触碰真实 `projects/`**（可核对 `setUp` 的 patch 目标）
3. 断言是否真的语义化（有无对精确错误字符串的依赖）
4. 拓扑序断言是否真的用了通用谓词（有无绑死 ID / 链长 / 深度数值）
5. 全量 72 个测试是否可重复运行且无副作用（连跑 3 次一致；`projects/` 1094 个文件
   跑前跑后 SHA-256 全等）
6. 变异探针的三个变异是否**真的打掉了测试**（请在**副本**上独立复跑
   `artifacts/mutation_probe_eng002.py`；注意 M1 的断言落在纯函数层，
   在 CLI 端复现会看到"打不掉" —— 那正是 §7.1 记录的结论）
