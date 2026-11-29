# qa 团队报告

时间：2026-11-24T22:35:30+08:00

## 摘要

QA-002（security_reviewer）完成 ENG-001 实现的安全与状态一致性审查：**S-1~S-8 全部通过（29/29 项断言全绿）**，现有测试套件 **71 个测试全绿**（`Ran 71 tests ... OK`），**未发现 CLI 层安全缺陷**。原子性、锁释放、信息泄露、递归深度、排序确定性、并发安全六项重点均取得可复现证据。

审查过程中定位并独立证实了 **1 条库级加固建议（非 CLI 契约失败）**：`compute_depths` 未做环检测，在成环输入上无限循环并伴随内存爆炸。经**变异抽样验证**（M-4：给 `compute_depths` 注入环检测后现有 71 个测试仍全绿）证明：现有测试套件对该行为维度**零覆盖**，该发现真实存在且是测试盲区。CLI 层不可达（唯一调用链被 `get_tasks()` 的环检测前置拦截），但若未来 `edit-task`/`set-depends` 等写入口复用该函数，防线一旦失效即成为进程级 DoS。**建议列为 P2 加固项，不阻塞本次交付。**

全部取证在 `$env:TEMP` 独立沙箱副本中完成，**未触碰真实项目账本**；工作树 `agent_team.py` SHA-256 全程不变。

## 基线口径声明（方法论）

本审查全部结论基于以下**显式基线**，读者无需推测：

| 基线 | 来源 | 行数 | SHA-256 | 用途 |
|---|---|---|---|---|
| **worktree** | `D:\06_personal\agent-team\agent_team.py`（工作树在途修改，含 ENG-001 实现） | 512 | `9febd7767cddab9c914bed577573ba26eb805c50cd8a73011ac5f10beaa7e123` | **S-1~S-8 全部判定的被审对象** |
| **pristine** | `git show HEAD:agent_team.py`（HEAD=`d9373e0` "chore: merge GitHub repository initialization"） | 396 | `7f650a5c12502465dd9a4704ccfb5f9193c4672cbf7b9d96bac692a1a5449e95` | **回归对照**：证明未破坏旧行为；无环检测/无拓扑排序 |

- pristine 基线由 QA **自行导出**（`git show HEAD:agent_team.py`），未引用 ENG-002 的任何结论。
- pristine HEAD **不含** `find_cycle` / `compute_depths`（实测确认 `has_find_cycle=False`、`has_compute_depths=False`），因此**功能类断言只能跑 worktree**；pristine 仅用于「合法账本输出一致」与「`--help` 命令面未扩张」两项对照。
- PRD 引用基线：`artifacts/requirements.md` 第 4 轮定稿，445 行，SHA-256 `3c58426b327c2c38be18b7a1c88be765a7686a3e6ca3c9a20e28388f3d1d446b`（与 Commander 通报值逐字节一致）。
- 变异的判定基线：`tests/` 现有套件在**未变异** worktree 副本上 `rc=0`、71 测试全绿；变异仅在 `%TEMP%\qa002-mutation\<id>` 独立副本执行，`finally` 块逐字节回滚，**工作树文件全程未被写入**（变异前后 SHA-256 均为 `9febd776...`）。

## 任务

### QA-001 - 端到端验证依赖图行为
- 状态：pending（依赖 ENG-001 + ENG-002，ENG-002 当前 status=review）
- 角色：test_engineer
- 摘要：尚无提交

### QA-002 - 审查依赖图实现的状态一致性与安全性
- 状态：completed
- 角色：security_reviewer
- 摘要：S-1~S-8 全部通过，29/29 断言全绿，71 测试全绿。定位 1 条库级加固建议（`compute_depths` 缺环检测，CLI 不可达，经 M-4 变异验证为测试盲区）。

---

# QA-002 详细审查报告

## 一、审查对象与方法

### 1.1 审查对象

ENG-001 落在 `agent_team.py` 的实现（worktree 512 行版）：

| 位置 | 函数 | 职责 |
|---|---|---|
| `:111-163` | `find_cycle(tasks, new_task=None)` | 三色染色 + 显式栈迭代，返回闭合环路径 |
| `:166-200` | `compute_depths(tasks)` | 全图拓扑深度 `depth(T)=0 / 1+max(depth(D))` |
| `:203-212` | `sort_ready_by_topology(tasks, ready_ids)` | 按 `(depth, 插入序)` 排序 |
| `:241-243` | `get_tasks` | 读路径：存在性检查 → 环检测 → 抛错 |
| `:304-307` | `cmd_add_task` | 写路径：重复 ID → 环检测 → 依赖存在性 → 保存 |
| `:415-421` | `cmd_ready` | `get_tasks` → 过滤 → `sort_ready_by_topology` |

### 1.2 方法

1. **独立取证**：QA 自建审查台 `artifacts/qa-002-security-audit.py`，每个用例记录命令、exit code、stdout、stderr，以及 `tasks.json` / `events.jsonl` 的字节数、SHA-256、行数前后对照。
2. **沙箱隔离**：全部在 `%TEMP%\qa002-audit\{pristine,worktree}` 独立副本执行（`agent_team.py` + `team.cmd` + `teams/` + `projects/`），**真实项目账本零写入**。
3. **变异抽样**：`artifacts/qa-002-mutation-probe.py` 做定向变异，验证「发现为真」而非「实现与测试一起错」。
4. **环构造**：纯 CLI 造不出环（新任务边只从「新→旧」添加，永不闭合回路；`add-task SELF --depends-on SELF` 命中的是**存在性检查**而非环检测）。故按 Commander 坑 1，改写 `tasks.json` 造环，**用 `Path.write_text(encoding="utf-8")` 等价无 BOM 写入**（未使用 `Set-Content -Encoding UTF8`，后者会写 BOM 导致 `Unexpected UTF-8 BOM`）。

## 二、判定结果：S-1 ~ S-8

> 证据日志：`artifacts/qa-002-audit-run.log`；机读结果：`artifacts/qa-002-audit-results.json`
> **总计 29 项断言，通过 29，失败 0。**

### S-1 原子性 ✅

| 断言 | 结果 | 证据 |
|---|---|---|
| S-1.1 读路径 `ready` | PASS | exit=2；`tasks.json` SHA-256 前后一致；`events.jsonl` 行数 1→1 |
| S-1.2 写路径 `add-task` | PASS | exit=2；`tasks.json` SHA-256 前后一致；`events.jsonl` 行数 1→1 |

环检测发生在 `save_tasks` 之前（`cmd_add_task:304-307` 的检测 → `:308` 才 `tasks.append` + `save_tasks`），失败路径无部分写入。

### S-2 锁残留 ✅

| 断言 | 结果 | 证据 |
|---|---|---|
| S-2.1 连续失败调用后可再入锁 | PASS | 连续 2 次失败调用后第 3 次仍 exit=2（业务错误，非锁超时）；锁文件 size=1 |
| S-2.2 无锁超时残留 | PASS | stderr 不含 `等待项目锁超时` |

`project_lock`（`:55-87`）用 `try/finally` 保证 `msvcrt.locking(LK_UNLCK)` 释放；`.agent-team.lock` 是锁文件本体（1 字节标记），非残留。

### S-3 信息泄露 ✅（QA-002 独有职责）

| 断言 | 结果 | 证据 |
|---|---|---|
| S-3.1 `ready` | PASS | 禁用串命中数=0；含「环」✓；含闭合路径 `CYCLE-A -> CYCLE-B -> CYCLE-A` ✓ |
| S-3.2 `list-tasks` | PASS | 同上 |
| S-3.3 `status` | PASS | 同上 |
| S-3.4 三命令 stderr 一致 | PASS | distinct=1 |

禁用串清单：仓库绝对路径、项目绝对路径、`%USERPROFILE%`、`%TEMP%`、`Traceback`、`File "`、`line `、`.py`、`agent_team.py` —— **命中数 0**。
stderr 形态：`错误: 任务账本格式错误：检测到任务依赖环: C1 -> C2 -> C1` —— 首尾闭合、ASCII `->`、**真实任务 ID**、无堆栈、无路径。
「闭合路径含真实任务 ID」是 DEC-001 C2 的落地证据：用户可直接据此定位并断边。

### S-4 递归深度与复杂度 ✅（含 1 条 FINDING）

| 断言 | 结果 | 证据 |
|---|---|---|
| S-4.1 深链 n=500 | PASS | exit=0，0.243s，无 traceback |
| S-4.1 深链 n=2000 | PASS | exit=0，0.241s，无 traceback |
| S-4.1 深链 n=5000 | PASS | exit=0，0.286s，无 traceback |
| **S-4.2 库级 `compute_depths` 对成环输入** | **FINDING** | 20s 超时（无限循环）；CLI 不可达 |

**递归安全性源码级复核**：`main()` 的 except 元组为 `(ValueError, OSError, KeyError, TypeError, AttributeError)`，**不含 `RecursionError`**（继承自 `RuntimeError`）—— 若实现依赖递归，深链会打 traceback 并 exit 1。实际实现中 `find_cycle`（`:134` `stack: list[list[Any]] = [[root, 0]]`）与 `compute_depths`（`:185` `stack: list[list[Any]] = [[root, False]]`）**均为显式栈迭代，无递归辅助函数**，故 `RecursionError` 在结构上不可达。实测 n=500/2000/5000 全部 exit=0、无 traceback，与源码判断一致。

**S-4.2 详情见第三节 FINDING-01。**

### S-5 排序确定性 ✅

| 断言 | 结果 | 证据 |
|---|---|---|
| S-5.1 `ready` 连跑 3 次逐字节相同 | PASS | distinct=1，stdout=`S1 [qa] task S1\nS2 [qa] task S2\nS3 [qa] task S3\n` |
| S-5.2 深度非降序（区分退化实现） | PASS | order=`['S1','S2','S3']`，depths=`[1,2,3]`，**候选集={S1,S2,S3}** |
| S-5.3 环路径 3 次相同 | PASS | distinct=1，stderr=`错误: 任务账本格式错误：检测到任务依赖环: Z1 -> Z2 -> Z1` |

S-5.2 特别说明：按 Commander 校准第 3 条，断言形态为**深度非降序**（`depth(output[i]) <= depth(output[i+1])`），并**内建空断言守卫**——候选集为空即判 FAIL。理由：PRD 原文 E-6「依赖者不早于被依赖者」对 ready 集合**恒真**（ready 内部无依赖边），是空断言；本用例用**插入序刻意倒置**的图（S1/S2/S3 插入序为 S3→S2→S1，深度序应为 S1→S2→S3），可精确区分退化实现（纯插入序实现会输出 `['S3','S2','S1']`）。实测输出 `['S1','S2','S3']` ⇒ 退化实现已被排除。

**环路径确定性**：`find_cycle` 的起始节点选取按 `by_id` 迭代序（Python dict 保持插入序）确定，环内回溯按 `parent` 链确定 ⇒ 同一账本必得同一环路径，连跑 3 次逐字节相同已验证。

### S-6 并发安全 ✅

| 断言 | 结果 | 证据 |
|---|---|---|
| S-6.1 8 进程并发 | PASS | exits=`[2,2,2,2,2,2,2,2]` 全为 2 |
| S-6.2 并发 stderr | PASS | distinct=1，全为业务错误，无 traceback、无 argparse usage |
| S-6.3 并发后锁可再获取 | PASS | lock size=1 |
| S-6.4 并发后账本字节不变 | PASS | `tasks.json` SHA-256 `48c31f5654050011...` 未变 |

并发命令为**合法**组合轮转（`ready` / `list-tasks` / `status`）。8 个 `team.cmd` 进程同时在成环账本上运行，全部得到同一条环错误、全部 exit=2、账本零变更 ⇒ 环检测在锁保护内执行，无 TOCTOU 窗口。

### S-7 错误优先级 ✅

| 断言 | 结果 | stderr 实测 |
|---|---|---|
| S-7.1 仅缺失不成环 | PASS | `错误: 依赖任务不存在: MISSING-1, MISSING-2`（不含「环」） |
| S-7.2 缺失 + 成环 → 只报环 | PASS | `错误: 任务账本格式错误：检测到任务依赖环: C1 -> C2 -> C1`（不含「依赖任务不存在」） |
| S-7.3 重复 ID | PASS | `错误: 任务 ID 已存在: DUP` |
| S-7.4 空标题 | PASS | `错误: 任务标题和验收标准不能为空` |
| S-7.5 新任务依赖既有任务 | PASS | exit=0，`已创建任务 SELF2`（合法路径放行） |
| S-7.6 自环识别为环 | PASS | `错误: 任务账本格式错误：检测到任务依赖环: A -> A` |

S-7.1 与 S-7.2 共同验证 PRD §4.3 的优先级分层：**写路径环检测先于依赖存在性检查**（`cmd_add_task:304` 环 → `:306` 存在性），**读路径相反**（`get_tasks:239` 存在性 → `:241` 环）—— 二者措辞不同（`依赖任务不存在` vs `任务账本格式错误：依赖任务不存在`）属既有语义，**非回归**。

### S-8 无回归 ✅

| 断言 | 结果 | 证据 |
|---|---|---|
| S-8.1 现有套件全绿 | PASS | `Ran 71 tests in 6.265s` / `OK` / rc=0 |
| S-8.1b 测试总数 | PASS | **71**（14 基础 + 45 `test_dep_graph` + 12 `test_plugin_bridge`） |
| S-8.2 pristine/worktree 合法账本输出一致 | PASS | 两侧均 `P2 [qa] task P2\nP3 [qa] task P3\n` |

### K-17 命令面未扩张 ✅

| 断言 | 结果 | 证据 |
|---|---|---|
| K-17.1 `--help` 输出与 pristine 逐字节一致 | PASS | same=True |

比对的是 `agent_team.py --help` 的**完整 stdout**（pristine vs worktree），确认 ENG-001 **未新增任何 CLI 参数**（DEC-001 约束）。

## 三、FINDING（加固建议，非 CLI 契约失败）

### FINDING-01 —— `compute_depths` 缺少环检测，对成环输入无限循环并伴随内存爆炸

**严重度**：P2（加固建议）—— CLI 层不可达，**不阻塞本次交付**
**位置**：`agent_team.py:166-200` `compute_depths`

#### 现象

`compute_depths` 对成环图（哪怕只有 2 个节点）无限循环：

| 图形态 | n | 结果 |
|---|---|---|
| 无环链 | 2 / 3 / 4 / 6 / 10 / 20 / 50 / 100 / 200 | 全部 OK（≤0.3ms） |
| **尾部成环链** | **2** | **TIMEOUT（20s 超时）** |
| `find_cycle` 对照（成环） | 100 / 500 / 1000 / 5000 | 全部 OK（0.10 / 0.54 / 0.93 / 4.65ms） |

最小复现：`tasks = [{'id':'X0','depends_on':['X1']}, {'id':'X1','depends_on':['X0']}]` → `compute_depths` 永不返回。

#### 机制（源码级）

`compute_depths:193-197`：

```python
pending = [d for d in by_id[node]["depends_on"] if d in by_id and d not in depth]
if pending:
    for dep in pending:
        stack.append([dep, False])
    continue
```

栈中节点**没有"正在解析"标记**，也没有在栈上的去重。成环图上：解析 X0 → 依赖 X1（`depth` 中无）→ 压栈 X1；解析 X1 → 依赖 X0（`depth` 中仍无）→ 再次压栈 X0 —— 同一节点在栈中无限重复，栈无限增长 ⇒ **CPU 100% + 内存线性爆炸**。

本次审查前一轮准备期曾实测到：N=20000 时进程工作集达 **23.1 GB**、持续占 CPU 288s；N=1000 的子进程 >120s timeout，工作集 10.74GB / 13.23GB。**测量时必须用独立子进程 + 超时 + 内存上限，绝不能在主进程直接跑**（教训：一次爆炸把整机内存压到 24 GB 空闲）。

#### CLI 可达性：不可达（但防线单薄）

完整调用链：

```
compute_depths (:210)  ←  sort_ready_by_topology (:203)  ←  cmd_ready (:419)
                                                            ↑
                                        cmd_ready :415 先调 get_tasks(project)
                                        get_tasks :241-243 环检测 → raise ValueError
```

`compute_depths` 在 `agent_team.py` 中**仅有一处调用**（`:210`），`sort_ready_by_topology` **仅一处调用**（`:419`），而 `cmd_ready` 在 `:415` 已先经 `get_tasks()` 的环检测抛错。`grep` 确认 `get_tasks()` 覆盖全部 14 个子命令的 14 个调用点 ⇒ **CLI 永远到不了 `compute_depths`**。

结论：**CLI 层安全**（响亮失败，符合 DEC-001），但**唯一的防线是 `get_tasks()` 一处**。若未来新增 `edit-task` / `set-depends-on` 等能改写依赖的写入口，或有人直接复用 `compute_depths`，防线一旦失效即成为**进程级 DoS**（无限循环 + 内存耗尽）。

#### 变异抽样验证：证明发现为真，且是测试盲区

`artifacts/qa-002-mutation-probe.py`（全部变异在 `%TEMP%` 独立副本执行，`finally` 逐字节回滚，**工作树全程未变**）：

| 变异 | 描述 | rc | 结论 |
|---|---|---|---|
| — | **基线（未变异）** | **0** | 71 测试全绿 ✅ |
| M-1 | `sort_ready_by_topology` 排序键 `(depth, position)` → `(depth,)`（去插入序） | 1 | 测试捕获 ✓ |
| M-2 | `compute_depths` 深度公式 `1+max(...)` → `max(...)`（深度偏一） | 1 | 测试捕获 ✓ |
| M-3 | `find_cycle` 去掉自环判定（`mark==GRAY and dep==node` 时跳过） | **TIMEOUT 120s** | 测试挂死 —— 强捕获信号 ✓ |
| **M-4** | **给 `compute_depths` 注入环检测（加固版）** | **0** | **测试未捕获 ⇒ 覆盖盲区** |

**M-4 是本条发现成立的关键证据**：给 `compute_depths` 加上环检测后，现有 71 个测试**依然全绿**。这在逻辑上证明 —— 现有测试套件对「`compute_depths` 对成环输入的行为」这一维度**零覆盖**。因此 FINDING-01 不是「实现与测试一起错」，而是**真实的实现缺陷 + 真实的测试盲区**双重问题。

#### M-3 挂死机制（与 FINDING-01 同源）

M-3 使 `find_cycle` 不再识别自环 → `get_tasks` 放行 → `cmd_ready` 走到 `compute_depths` → 在自环图上无限循环 ⇒ 测试套件挂死。

`artifacts/qa-002-m3-hang-analysis.py` 逐规模实测确认（各规模独立子进程 + 15s 超时）：

| 图形态 | 原版（工作树） | 变异版（去自环判定） |
|---|---|---|
| 单点自环 `A->A` | `cycle=["A","A"]` ✓ | `cycle=null`（自环漏检） |
| 自环 + 链 n=5/50/200 | `cycle=["A","A"]` ✓ | `cycle=null` |
| 链中含自环 n=10/100/500 | `cycle=["A","A"]` ✓ | `cycle=null` |
| 二节点环 `A->B->A` | `cycle=["A","B","A"]` ✓ | `cycle=["A","B","A"]` ✓ |

⇒ **`find_cycle` 自身不会挂死**；M-3 的挂死发生在 `compute_depths`。M-3 与 FINDING-01 是**同一缺陷在两条不同触发路径上的两次独立暴露**，因果链闭合：

> 自环未被识别 → 防线失效 → `compute_depths` 无限循环 → 内存爆炸 → 套件挂死。

工作树的 `find_cycle` 正确识别自环（`A -> A`）⇒ 防线当前有效 ⇒ CLI 安全。

#### 建议

在 `compute_depths` 入口加环检测前置拦截（与 M-4 的加固版等价），使其对成环输入**抛错而非挂死**：

```python
by_id = {t["id"]: t for t in tasks}
depth: dict[str, int] = {}
_guard = find_cycle(tasks)
if _guard:
    raise ValueError("任务账本格式错误：检测到任务依赖环: " + " -> ".join(_guard))
```

或等价地在栈中加"正在解析"标记以使栈有界。建议同时补一条测试：`compute_depths` 对成环输入必须**在有限时间内返回**（抛错或返回 None），而非挂死 —— 该用例正是 M-4 所揭示的盲区。

**优先级**：P2。当前 CLI 不可达，DEC-001 的取舍成立；但这是唯一防线后的第二道保险缺失，建议在引入依赖编辑类命令之前修复。

## 四、证据清单

### 4.1 交付物

| 文件 | SHA-256 | 说明 |
|---|---|---|
| `artifacts/qa-002-security-audit.py` | `ded926c959dbc6adf74e487e9c4f128331fda97191aa03325826ec9fb0daa35d` | S-1~S-8 + K-17 审查台（29 项断言） |
| `artifacts/qa-002-audit-run.log` | — | 审查台完整运行输出 |
| `artifacts/qa-002-audit-results.json` | — | 机读断言结果（含 before/after 哈希对照） |
| `artifacts/qa-002-mutation-probe.py` | `dbc38d74404dea7d813339cd5e51d631765f8d55eaa034045577086ea27c8fd0` | 变异抽样（M-1~M-4） |
| `artifacts/qa-002-mutation-run.log` | — | 变异运行输出（含前后 SHA-256） |
| `artifacts/qa-002-mutation-results.json` | — | 机读变异结果 |
| `artifacts/qa-002-depth-bisect.py` | `bd3838e9ebf0f8b55dae27a7db8b9cfc35bd6c92092b4f00cf44072d3cd914c6` | 爆炸条件二分定位台 |
| `artifacts/qa-002-m3-hang-analysis.py` | `65d1d438549a931d37203cfd48c039268c855a720af65ad8c5b722db989623e6` | M-3 挂死机制取证台 |
| `artifacts/qa-002-m3-hang-run.log` | — | M-3 机制取证输出 |
| `artifacts/qa-002-depth-cycle-repro.py` | — | `compute_depths` 成环/无环行为最小复现 |

### 4.2 被审对象与基线

| 文件 | SHA-256 | 说明 |
|---|---|---|
| `agent_team.py`（worktree） | `9febd7767cddab9c914bed577573ba26eb805c50cd8a73011ac5f10beaa7e123` | 被审对象，**审查全程未变** |
| `%TEMP%\qa002-baseline\agent_team_pristine.py` | `7f650a5c12502465dd9a4704ccfb5f9193c4672cbf7b9d96bac692a1a5449e95` | pristine HEAD d9373e0，396 行 |
| `artifacts/requirements.md` | `3c58426b327c2c38be18b7a1c88be765a7686a3e6ca3c9a20e28388f3d1d446b` | PRD 第 4 轮定稿，445 行 |

### 4.3 沙箱位置

- 审查沙箱：`%TEMP%\qa002-audit\{pristine,worktree}` —— 独立 `agent_team.py` + `team.cmd` + `teams/` + `projects/`
- 变异沙箱：`%TEMP%\qa002-mutation\{baseline,m_1,m_2,m_3,m_4}` —— 额外复制 `plugin/`（`test_plugin_bridge.py` 以相对路径加载 `plugin/dsh-agent-team/src/bridge.py`，缺失会致 ImportError）
- 二分沙箱：`%TEMP%\qa002-mutation\m3_probe`

## 五、诚实披露

1. **审查台自身迭代了 5 轮**，其间出现的 FAIL 均已定位为**测量工具缺陷而非实现缺陷**，逐条记录如下（均已在最终版修正）：
   - `team.cmd` 放在项目目录而非沙箱根目录 → 18 个 FAIL（`FileNotFoundError` / `is not recognized`）→ 修正为沙箱根目录。
   - `--acceptance "a|c"` 中 `|` 被 `cmd.exe` 当管道符 → exit=255 → 改用不含 `|` 的分隔符。
   - S-4.1 断言写死 `exit==2`，但深链**无环**、ready 正常返回 exit=0 → 断言改为「无 RecursionError/无 traceback，exit ∈ {0,2}」。
   - S-5.2 在 stdout 为空时产生**空断言假 PASS**（正是 PRD E-6 同类陷阱）→ 补候选集守卫，空集判 FAIL。
   - S-6.2 曾因并发命令数组写法错误触发 argparse usage（distinct=2）→ 改用合法命令轮转后 distinct=1。
   - 变异台基线 rc=1：`Ran 60 tests ... FAILED (errors=1)`，原因是变异副本漏拷 `plugin/` 目录 → 补齐后基线 rc=0、71 测试全绿。
   - `Ran N tests` 结论行由 unittest 写入 **stderr** 而非 stdout → 合并两流解析。
2. **`projects/p2/` 目录**：审查期间在 `git status` 中出现的陌生未跟踪目录。取证结论 —— 创建于 `2026-11-24T22:04:26+08:00`，`project.json` 为 `{"slug":"p2","goal":"g","status":"active"}`，`tasks.json` 为空任务数组，`events.jsonl` 仅 1 条 `project.created`，`goal.md` 内容为单字符 `g`。属占位参数 `create-project` 探测留下的空壳项目，**非 QA-002 产出**（QA 全部沙箱位于 `%TEMP%`，从不写 `projects/`）。**未删除** —— 非本人资产，且 `events.jsonl` 为 append-only 审计流，删除其痕迹比留痕更糟。提请 Commander 知悉。
3. **未执行**：真实项目 `dep-graph-hardening` 的账本在 QA-002 期间仅被 `start-task QA-002 --assignee qa_lead` 改动过一次（任务状态与 assignee 字段），无任务增删、无依赖变更。
4. **PRD 行号引用**：本报告引用 PRD 时只引用 Commander 通报的第 4 轮对照表行号（L10 / L204 / L205 / L317 / L319 / L323 / L338 / L342 / L352 / L368 / L398 / L400 / L411 / L417 / L426 / L445）。**未重新逐行校验 PRD 内容** —— PRD 第 4 轮定稿 SHA-256 与 Commander 通报值一致（`3c58426b...`），视为内容未变。

## 六、结论

- **S-1 ~ S-8 全部通过**（29/29 断言，71 测试全绿）。ENG-001 的实现满足 PRD §5.4 的 S-1~S-8 全部判定，**未发现 CLI 层安全缺陷**。
- **1 条 P2 加固建议**（FINDING-01：`compute_depths` 缺环检测），经 M-4 变异验证为**真实且为测试盲区**；CLI 不可达，**不阻塞交付**，建议在引入依赖编辑类命令前修复。
- DEC-001「响亮失败」的取舍在本次审查中得到实证支持：成环账本下 14 个子命令行为统一、无分裂、无静默饿死，错误信息含可定位的完整环路径。
- 建议 Commander 为 ENG-002 的 `test_dep_graph.py` 增补 1 条用例：`compute_depths` 对成环输入必须在有限时间内返回（抛错或 None），覆盖 M-4 所揭示的盲区。
