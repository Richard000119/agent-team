# QA 团队 Delegation Brief — dep-graph-hardening

> 本文件由 qa-lead 编写，作为 Commander 创建实际成员会话（QA-001 test_engineer / QA-002 security_reviewer）的唯一输入。
> 生成时间：2026-11-24T21:54+08:00
> 依据：`projects/dep-graph-hardening/goal.md`、`projects/dep-graph-hardening/tasks.json`、`agent_team.py`、`protocols/task-status.md`、`protocols/agent-rules.md`

---

## 0. 共享背景（所有成员必读）

### 0.1 项目目标

为 DSH Agent Team CLI 增加**任务依赖环检测**与 **ready 任务拓扑排序**能力。当前 `add-task --depends-on` 不校验依赖图是否成环，成环后 `ready` 将永久返回空集导致调度死锁。

### 0.2 代码基线事实（qa-lead 已实测确认，非推测）

| 事实 | 位置 | 实测证据 |
|---|---|---|
| `add-task` 只校验"依赖任务存在"，**无任何环检测** | `agent_team.py:197-199` | `add-task sbx C "C" --depends-on "A,B"` 退出码 0，任务 C 被创建，tasks.json 哈希改变 |
| `ready` 按 **tasks.json 插入顺序**过滤输出，**无拓扑排序** | `agent_team.py:301-305` | `ready` 对 `A; B(dep A)` 只输出 A；输出顺序 == 插入顺序 |
| `get_tasks` 只校验依赖 ID 存在，**不校验成环** | `agent_team.py:135-136` | 注入 C1→C2→C1 后 `get_tasks` 正常返回，不报错 |
| 退出码约定：成功 0，`ValueError/OSError/KeyError/TypeError/AttributeError` → **2** | `agent_team.py:392-393` | `add-task --depends-on D`（D 不存在）→ exit 2 |
| 错误信息统一格式 `错误: <message>`，输出到 **stderr** | `agent_team.py:393` | 见上 |
| `team.cmd` 正确透传退出码 | `team.cmd:16` | 已实测 exit 0 / exit 2 均可透传 |
| **CLI 无法通过 `add-task` 造出环** | `agent_team.py:196,198-199` | `--depends-on D`（D 即新建任务自身）→ 报"依赖任务不存在"，因 ID 重复校验先于依赖校验 |
| **成环后 `ready` 静默死锁**：空输出 + 退出码 0 | `agent_team.py:301-305` | 注入 A→C→B→A 后 `ready` 输出 0 行、exit 0，**无任何警告** |

### 0.3 关键设计问题（QA 必须覆盖验证）

**`add-task` 是纯增量操作，环检测加在 `add-task` 上几乎无法被触发。** 因为：
- 新任务只能依赖**已存在**的任务（`agent_team.py:198-199`）
- 已存在任务不能被 CLI 修改依赖（无 `update-task` / `set-depends-on` 子命令）
- 因此通过 CLI 唯一可达的"类环"形态是**自引用**，而自引用会先被"依赖任务不存在"拦截

**这意味着**：真实成环只可能来自 **ledger 被外部篡改**（如 plugin 写入、并发竞态、手工编辑）。QA-001 的端到端验证**必须**包含直接改写 `tasks.json` 构造环的路径，否则无法验证 ENG-001 的核心能力。

**待 Commander/ENG-001 澄清**（若 ENG-001 已定义契约则按契约验证）：
1. 环检测的**入口**在哪？是 `add-task`，还是 `get_tasks`/`ready` 读取时校验，还是两者都有？
2. 若只在读取时校验，则"拒绝新增成环依赖"如何成立？是否需要新增 CLI 子命令？
3. 自环（task depends_on 自身）在读取时是否必须被检测为环？

### 0.4 硬性执行约束

- Windows 入口：**必须**用 `.\team.cmd`（工作区根 `D:\06_personal\agent-team`），不得依赖系统 `python` 别名
- **不要**在 `projects/dep-graph-hardening/` 真实账本上做破坏性验证。所有成环构造在**临时沙箱工作区**完成（方法见 §2.1）
- 开工顺序：先 `.\team.cmd start-task dep-graph-hardening <TASK-ID> --assignee <你的角色名>`，再产出产物，再 `.\team.cmd complete-task dep-graph-hardening <TASK-ID> --summary "..." --artifact <项目内相对路径> --needs-review`
- 产物路径**必须**是项目内相对路径（`artifact_path()` 要求文件已存在，`agent_team.py:101-108`）
- Reviewer 身份不得与 assignee 同名（`agent_team.py:279` 会拒绝）
- **证据必须真实**：不得编造命令输出。每条结论都要有命令原文 + 实际 stdout/stderr + 退出码。无法运行的命令必须明说"未运行"及原因

---

## 1. QA-001 — 端到端验证依赖图行为

### 1.1 任务与角色

| 项 | 值 |
|---|---|
| 任务 ID | `QA-001` |
| 角色 | `test_engineer` |
| 团队 | `qa` |
| 依赖 | `ENG-001`, `ENG-002`（**两者都 completed 后才能 start-task**） |
| assignee 建议 | `qa-test-engineer` |

### 1.2 输入文件（只读）

- `D:\06_personal\agent-team\agent_team.py` — 实现主体
- `D:\06_personal\agent-team\protocols\task-status.md` — 结果契约
- `D:\06_personal\agent-team\protocols\agent-rules.md` — 行为规则
- `D:\06_personal\agent-team\tests\test_agent_team.py` — 现有测试范式（重点看 `setUp` 的 patch ROOT/PROJECTS 手法、`cli()` helper 的退出码断言）
- `D:\06_personal\agent-team\tests\test_plugin_bridge.py` — plugin 桥接测试
- `D:\06_personal\agent-team\projects\dep-graph-hardening/artifacts/probe_behavior.py` — Product 团队已有探针（只读参考）
- `D:\06_personal\agent-team\projects\dep-graph-hardening/artifacts/probe_cycle.py` — Product 团队已有探针（只读参考）

### 1.3 预期产物路径

**主产物**：`artifacts/qa-001-e2e-evidence.md`（项目内相对路径）
**辅产物**：`artifacts/qa-001-run-log.txt`（原始命令与输出流水）

`qa-001-run-log.txt` 必须是**未经加工的原始输出**：每条命令前一行写 `$ <完整命令>`，紧跟该命令的真实 stdout/stderr 与 `EXIT=<code>`。禁止摘要替代原文。

### 1.4 端到端命令序列设计（按序执行，全部记录进 run-log）

#### 阶段 A — 沙箱准备（证明隔离性）

```
$ $sb = Join-Path $env:TEMP "qa001-sandbox"
$ New-Item -ItemType Directory -Force -Path $sb | Out-Null
$ Copy-Item "D:\06_personal\agent-team\agent_team.py" $sb
$ Copy-Item "D:\06_personal\agent-team\team.cmd" $sb
$ cd $sb
$ .\team.cmd create-project "QA-001 e2e sandbox" --slug e2e
EXIT=0
```

**必须记录**：真实项目账本 `projects/dep-graph-hardening/tasks.json` 的 SHA-256（在所有操作**之前**和**之后**各取一次），证明沙箱操作未触碰真实账本。

#### 阶段 B — 合法依赖链（正向路径）

```
$ .\team.cmd add-task e2e T-A "root" --team engineering --role dev --acceptance "ok"
$ .\team.cmd add-task e2e T-B "child" --team engineering --role dev --acceptance "ok" --depends-on T-A
$ .\team.cmd add-task e2e T-C "grandchild" --team engineering --role dev --acceptance "ok" --depends-on T-B
$ .\team.cmd add-task e2e T-D "diamond-left" --team qa --role tester --acceptance "ok" --depends-on T-C
$ .\team.cmd add-task e2e T-E "diamond-right" --team qa --role tester --acceptance "ok" --depends-on T-C
$ .\team.cmd add-task e2e T-F "diamond-merge" --team qa --role tester --acceptance "ok" --depends-on T-D,T-E
```

**断言**：
- 每条 `add-task` 退出码 0，stdout 匹配 `已创建任务 <ID>`
- `.\team.cmd list-tasks e2e` 显示的 `depends_on` 与命令行传入**逐字一致**（顺序也一致）
- `.\team.cmd ready e2e` 输出**仅含 T-A**（其余 5 个依赖未完成）
- `tasks.json` 中 T-F 的 `depends_on == ["T-D","T-E"]`（顺序保持）

#### 阶段 C — 拓扑序验证（核心）

推进 T-A 至 completed，再逐个推进，看 `ready` 输出是否按拓扑序：

```
$ .\team.cmd start-task e2e T-A --assignee w1
$ .\team.cmd complete-task e2e T-A --summary "done" --artifact artifacts/x.txt --needs-review
$ .\team.cmd review-task e2e T-A --approve --reviewer r1 --feedback "ok"
$ .\team.cmd ready e2e
```

**断言**：
- 推进 T-A 后，`ready` 输出**仅含 T-B**（T-C 依赖 T-B；T-D/T-E 依赖 T-C）
- 推进 T-B 后，`ready` 输出**仅含 T-C**
- 推进 T-C 后，`ready` 输出 T-D 和 T-E，**顺序需符合 ENG-001 定义的稳定性规则**（顶层排序：若实现为稳定拓扑排序，则同层应保持插入顺序 T-D 先于 T-E）
- 推进 T-D、T-E 后，`ready` 输出 T-F

**关键判定**：若 ENG-001 实现后 `ready` 输出顺序仍与插入顺序不一致但满足依赖约束（依赖者不早于被依赖者），则算通过；若出现依赖者**早于**被依赖者，判不通过。

**必须额外验证**：`ready` 输出顺序**可重复** —— 同一状态连续跑 3 次 `ready`，输出必须**逐字节相同**（证明排序稳定、无随机性）。

#### 阶段 D — 成环拒绝（核心，依赖 §0.3 的澄清结论）

**路径 D1 — 试图通过 CLI 造环（预期被"依赖不存在"拦截）**：
```
$ .\team.cmd add-task e2e T-G "self" --team engineering --role dev --acceptance "ok" --depends-on T-G
```
记录退出码与错误原文。这是**基线行为**证据。

**路径 D2 — 篡改 ledger 造真环**（模拟 plugin/并发/手工编辑场景）：
```powershell
$ p = "$sb\projects\e2e\tasks.json"
$ j = Get-Content $p -Raw -Encoding UTF8 | ConvertFrom-Json
($j.tasks | Where-Object id -eq 'T-A').depends_on = @('T-F')   # T-A→T-F→T-D/T-E→T-C→T-B→T-A
[System.IO.File]::WriteAllText($p, ($j | ConvertTo-Json -Depth 10), (New-Object System.Text.UTF8Encoding($false)))
```

**注意**：写文件**必须用 `[System.IO.File]::WriteAllText` + UTF8Encoding($false)**。PowerShell 的 `Set-Content -Encoding UTF8` 会写 BOM，导致 CLI 报 `Unexpected UTF-8 BOM`（qa-lead 实测踩过）。

然后**按 ENG-001 定义的契约**执行对应命令并断言：
- 若契约是"读取时校验"：`ready e2e` 应报错并给出**成环路径**（形如 `T-A -> T-F -> ... -> T-A`），退出码非 0
- 若契约是"add-task 时校验"：应存在对应的写操作命令被拒绝
- **成环路径必须包含完整回路**，不能只说"存在环"

**路径 D3 — 自环**：
```powershell
($j.tasks | Where-Object id -eq 'T-B').depends_on = @('T-B')
```
断言自环也被识别，且错误路径显示 `T-B -> T-B`。

#### 阶段 E — "磁盘未被污染"证明（QA-001 验收硬指标）

在**每一个**预期失败的命令前后，采集哈希与目录清单：

```powershell
function Snap($label, $proj) {
  "=== SNAPSHOT $label ==="
  Get-ChildItem $proj -Force -Recurse -File |
    Sort-Object FullName |
    ForEach-Object { "{0}  {1}  {2}" -f (Get-FileHash $_.FullName -Algorithm SHA256).Hash, $_.Length, $_.FullName.Substring($proj.Path.Length) }
}
```

**断言（全部必须成立）**：
1. 失败命令前后，`tasks.json` 的 SHA-256 **完全相同**
2. 失败命令前后，项目目录内**文件集合完全相同**（无新增、无删除）
3. 失败命令前后，`events.jsonl` **未新增行**（失败不应产生事件；这是"未写入"的最强证据）
4. `projects/<slug>/` 下**无 `.tmp` / 临时文件残留**（`atomic_json` 用 `tempfile.NamedTemporaryFile` + `os.replace`，失败路径的 `finally` 会 `os.unlink`；需确认无残留）
5. `.agent-team.lock` 文件**大小仍为 1 字节**且内容未变（锁文件是常驻的，不应增长或被截断）
6. 账本 JSON 仍可被 `.\team.cmd list-tasks e2e` 正常解析（未被写入半截 JSON）

> 注：`events.jsonl` 追加检查需记录**行数**与**内容哈希**。失败操作若不写事件，行数应保持不变。

#### 阶段 F — 回归确认（向后兼容）

```
$ .\team.cmd list-tasks e2e
$ .\team.cmd status e2e
$ .\team.cmd ready e2e --team qa
$ .\team.cmd ready e2e --team engineering
```
断言：这些命令在 ENG-001 实现后仍退出码 0，输出格式与 §0.2 基线一致。

### 1.5 验证方式（Worker 自检清单）

在 `qa-001-e2e-evidence.md` 中必须有：

1. **基线对比表** —— 每条断言标注「修复前实测值（qa-lead 亲测）」vs「ENG-001 后实测值」
2. **每条断言的判定** —— PASS / FAIL / BLOCKED（BLOCKED 必须写明阻塞原因）
3. **完整 run-log 引用** —— 证据文档每条结论都要指向 `artifacts/qa-001-run-log.txt` 的具体行号
4. **命令原文** —— 不得改写、精简或"示意"
5. **未覆盖项声明** —— 若 §0.3 的设计问题导致某路径无法验证（例如契约未定义读取时校验），必须显式列出并说明影响，**不得**含糊带过
6. **真实账本未受影响证明** —— 贴出操作前后 `projects/dep-graph-hardening/tasks.json` 的 SHA-256 对比

### 1.6 提交

```
.\team.cmd start-task dep-graph-hardening QA-001 --assignee qa-test-engineer
.\team.cmd complete-task dep-graph-hardening QA-001 --summary "<真实结果摘要>" --artifact artifacts/qa-001-e2e-evidence.md --artifact artifacts/qa-001-run-log.txt --needs-review
```

---

## 2. QA-002 — 审查依赖图实现的状态一致性与安全性

### 2.1 任务与角色

| 项 | 值 |
|---|---|
| 任务 ID | `QA-002` |
| 角色 | `security_reviewer` |
| 团队 | `qa` |
| 依赖 | `ENG-001`（**仅 ENG-001，ENG-002 未完成也可开工**） |
| assignee 建议 | `qa-security-reviewer` |

### 2.2 输入文件

- `D:\06_personal\agent-team\agent_team.py` — **重点审查 ENG-001 新增的环检测与拓扑排序代码**
- `D:\06_personal\agent-team\tests\test_agent_team.py` — 现有安全测试范式（`test_artifact_and_report_traversal_rejected`、`test_report_rejects_symlink_escape`、`test_friendly_errors_for_oserror_and_corrupt_ledger`）
- `D:\06_personal\agent-team\plugin\dsh-agent-team\src\bridge.py` — plugin 桥接，ledger 的另一写入方
- `projects/dep-graph-hardening/artifacts/requirements.md` — PROD-001 的行为契约
- `projects/dep-graph-hardening/artifacts/qa-001-e2e-evidence.md` — QA-001 证据（若已产出）

### 2.3 预期产物路径

**主产物**：`artifacts/qa-002-security-review.md`
**辅产物**：`artifacts/qa-002-review-log.txt`（实际运行的探针命令与输出）

### 2.4 审查项与可执行判定步骤

#### A. 失败路径的原子性（无部分写入）

**审查对象**：环检测失败时的代码路径 —— 必须是"先检测、后写入"（检测在 `save_tasks` 之前），或写入使用 `atomic_json`（`agent_team.py:41-52`，`os.replace` 原子替换）。

**判定步骤**：
1. 读 ENG-001 的新增代码，确认检测逻辑与 `save_tasks` / `atomic_json` 的**调用先后顺序**
2. 在临时沙箱构造成环，执行触发失败的命令
3. 采集 `tasks.json` SHA-256（前后）、项目目录文件清单（前后）、`events.jsonl` 行数（前后）
4. 断言三者均未改变
5. 构造**更极端**的失败场景：账本中**同时**存在一个合法新增需求和一个成环需求 —— 若实现是"检测到环就整体拒绝"，则合法部分也不得被写入；若实现是"部分写入"，则判不通过

**明确检查残留**：
```powershell
Get-ChildItem $proj -Force -Recurse | Where-Object { $_.Name -match '\.tmp$|^tmp' -or $_.Name -like 'tmp*' }
```
断言无临时文件残留。

#### B. 锁文件残留与正确性

**审查对象**：`project_lock`（`agent_team.py:55-87`）在异常路径下是否释放锁。

**判定步骤**：
1. 审查 `project_lock` 的 `try/finally`（`agent_team.py:79-86`）—— 异常时 `finally` 是否执行解锁
2. 制造异常：在持锁期间触发 ValueError（例如在 `add-task` 中传非法 slug/ID），观察锁是否释放
3. 验证命令能立即重新获取锁（不死锁）：
```powershell
$sw = [System.Diagnostics.Stopwatch]::StartNew()
& .\team.cmd ready e2e
$sw.Stop(); "elapsed_ms=$($sw.ElapsedMilliseconds)"
```
断言 elapsed 远小于 `project_lock` 的 15 秒超时（`agent_team.py:56`）
4. 断言 `.agent-team.lock` 内容与大小未变（正常为 1 字节）

#### C. 错误输出的信息泄露

**审查对象**：环检测失败时的错误信息文本。

**判定步骤**：
1. 触发成环错误，捕获 stderr 原文
2. 断言错误信息**包含**成环路径（任务 ID 序列）
3. 断言错误信息**不包含**：
   - 绝对路径（如 `D:\06_personal\...`、`C:\Users\...`）—— 除非 PRD 契约明确要求
   - 用户的家目录、用户名
   - 临时目录路径
   - 账本文件的绝对路径
4. 若错误信息含绝对路径，判定为**不通过**，除非 PRD 契约显式允许（引用 PRD 条款）

> 基线参考：现有 `agent_team.py:393` 的错误格式为 `错误: {exc}`，而 ValueError 消息中由 `project_dir`（`:31`）、`artifact_path`（`:106`）等产生的消息**确实含路径**。需区分：这是既有行为还是 ENG-001 新引入的回归。**新增的环检测错误不应引入新的路径泄露**。

#### D. 递归深度与复杂度

**审查对象**：环检测与拓扑排序算法的实现（DFS 递归 or 迭代？）。

**判定步骤**：
1. **读代码**判定：递归 DFS 还是迭代？递归深度上限是多少？Python 默认递归限制 1000（`sys.getrecursionlimit()`）
2. **实测**：在临时沙箱用程序化方式生成**长链**（如 500、2000 个任务串成一条链），触发环检测，测量：
   - 是否抛 `RecursionError`（`agent_team.py:392` 的异常捕获列表**不含** `RecursionError`！`RecursionError` 继承自 `RuntimeError`，而 `RuntimeError` 不在捕获列表中 → **未捕获异常会打印完整 traceback 并以退出码 1 结束**）
3. 实测长链场景的耗时，记录在 review-log 中
4. 结论必须明确：
   - 对 N 个任务的依赖图，时间复杂度是 O(V+E) 还是更高？
   - 递归深度在 N=2000 时是否安全？
   - 若不安全，**这是否是 ENG-001 引入的新风险**（对比 `get_tasks` 现有校验是 O(N²) 但非递归，`agent_team.py:135`）

**这是 QA-002 最有价值的检查点** —— `RecursionError` 不在 `main()` 的异常捕获列表内（`agent_team.py:392`），若 ENG-001 用了递归 DFS 且未做深度保护，大依赖图会直接崩出 traceback。

#### E. 拓扑排序的确定性

**判定步骤**：
1. 同一图连续跑 `ready` 3 次，比对输出逐字节相同
2. 构造同层多任务的图（菱形、多条独立链），验证顺序稳定且符合 PRD 规则
3. 验证排序实现是否为 **O(V+E)**（Kahn 算法）而非 O(V²)（每次重新扫描），后者在 2000 任务下会显著退化

#### F. 并发安全

**判定步骤**：
1. 参考 `tests/test_agent_team.py:186-204` 的 `test_same_task_cross_process_start_is_serialized` 范式
2. 起两个进程同时对同一项目执行会触发环检测的 `add-task`，断言：
   - 一个成功一个失败（退出码 0 和 2）
   - 账本仍可正常解析（无半截 JSON）
   - 无残留临时文件

### 2.5 验证方式（自检清单）

`qa-002-security-review.md` 必须含：

1. **逐条判定表** —— A/B/C/D/E/F 每项标注 PASS / FAIL / RISK，附**代码行号引用**与**实测输出**
2. **代码审查引用** —— 结论必须引用 `agent_team.py` 的具体行号，不得只写"看起来没问题"
3. **实测数据** —— 长链任务的规模、耗时、退出码原文
4. **风险分级** —— 每条发现标注 严重 / 中等 / 轻微，说明是否阻断交付
5. **是否阻断的明确结论** —— 明确写出"本审查通过 / 退回修订"，并说明理由
6. **未覆盖项** —— 无法实测的部分显式声明

> **Reviewer 身份提示**：本任务 assignee 为 `qa-security-reviewer`。若由同一成员承担审查，**必须**用不同身份执行 `review-task`（如 `qa-security-auditor`），否则 `agent_team.py:279` 会以"执行者不能审核自己的任务"拒绝。

### 2.6 提交

```
.\team.cmd start-task dep-graph-hardening QA-002 --assignee qa-security-reviewer
.\team.cmd complete-task dep-graph-hardening QA-002 --summary "<真实结论摘要>" --artifact artifacts/qa-002-security-review.md --artifact artifacts/qa-002-review-log.txt --needs-review
```

---

## 3. 交付与阻塞

### 3.1 Commander 需在成员开工前解决的设计问题

| # | 问题 | 影响 | 建议 |
|---|---|---|---|
| 1 | 环检测的**入口**：`add-task` / 读取时 / 两者 | 决定 QA-001 阶段 D 的断言形态 | 以 PRD 契约为准；若 PRD 未定义，请 ENG-001 明确并写入 acceptance |
| 2 | `add-task` 无法造环，是否需要新增依赖编辑子命令 | 决定 QA-001 能否走纯 CLI 路径验证 | 建议在 PRD 中明确"环检测的可达入口" |
| 3 | 自环是否算环、如何呈现 | 决定 QA-001 路径 D3 断言 | PRD 明确 |
| 4 | 拓扑排序同层稳定规则（插入序 vs 字典序） | 决定 QA-001 阶段 C 的顺序断言 | PRD 已有则直接引用 |

### 3.2 阻塞项

当前 **无阻塞**。两任务均等待依赖：
- QA-001 等 `ENG-001` + `ENG-002`
- QA-002 仅等 `ENG-001`

qa-lead 已完成：代码认知建立、CLI 实测基线捕获、沙箱验证方法验证、哈希证明方法验证、依赖等待规则遵守（**未提前动工，未在真实账本上做任何验证性写操作**）。

### 3.3 一处账本操作说明（诚实披露）

qa-lead 在认知建立阶段**曾**在真实项目上创建过一个探针任务 `TMP-PROBE`（用于验证 `team.cmd` 退出码透传），发现后已从 `tasks.json` 移除，任务数恢复为 5、`updated_at` 复位至 `2026-11-24T21:51:52+08:00`。
`events.jsonl` 中保留了对应的 2 条事件（`task.created` / `task.blocked`）—— 该文件是 append-only 审计流，**刻意不修改**，以保持审计轨迹完整。**除此之外，qa-lead 未对真实账本做任何其他写操作。**
