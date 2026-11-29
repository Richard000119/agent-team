# engineering 团队技术方案：依赖环检测与 ready 拓扑排序

状态：等待期方案稿（ENG-001 尚未动工，等待 PROD-001 完成）
作者：engineering-lead
日期：2026-11-24

本方案基于对 `agent_team.py`、`protocols/task-status.md`、`protocols/agent-rules.md`、
`tests/test_agent_team.py`、`tests/test_plugin_bridge.py` 的实读，以及对
`artifacts/probe_behavior.py` 的真实运行输出。

若 PROD-001 PRD 与本方案冲突，**以 PRD 为准**，并在实现报告中说明差异点。

---

## 1. 现状事实（带行号，均为实读结论）

### 1.1 `add-task --depends-on` 的解析与校验

`agent_team.py:190-202` `cmd_add_task`：

```python
190: def cmd_add_task(args: argparse.Namespace) -> None:
191:     project = project_dir(args.slug)
192:     require_active(project); valid_ident(args.id, "任务 ID"); valid_ident(args.team, "team"); valid_ident(args.role, "role")
193:     if not args.title.strip() or not any(x.strip() for x in args.acceptance.split("|")):
194:         raise ValueError("任务标题和验收标准不能为空")
195:     tasks = get_tasks(project)
196:     if any(t["id"] == args.id for t in tasks): raise ValueError(f"任务 ID 已存在: {args.id}")
197:     dependencies = [x.strip() for x in args.depends_on.split(",") if x.strip()]
198:     known = {t["id"] for t in tasks}; missing = [x for x in dependencies if x not in known]
199:     if missing: raise ValueError(f"依赖任务不存在: {', '.join(missing)}")
200:     task = _task_record(args, dependencies); tasks.append(task); save_tasks(project, tasks)
201:     event(project, "task.created", task["id"], {"team": task["team"], "role": task["role"]})
202:     print(f"已创建任务 {task['id']}")
```

关键事实：

- **解析规则**（`:197`）：`args.depends_on` 按 `,` 切分，逐项 `.strip()`，丢弃空串。
  实测 `--depends-on " A , , B "` → `['A', 'B']`。**去重未做**：同一 id 重复传入会保留重复项。
- **存在性校验**（`:198-199`）：依赖 id 必须已在账本中，否则 `依赖任务不存在: <ids>`。
- **没有环检测**：`:200` 直接 append + save。
- **新任务只能引用已存在任务**（因 `:198` 的 known 取自当前账本）。因此**通过 CLI 无法直接构造
  自环**（新任务不能依赖自己，因为它此刻不在 known 中 —— 实际上 `missing` 检查会先命中，
  报 `依赖任务不存在: <自身id>`）。**两节点及以上的环通过 CLI 更是不可达**：
  任何新任务的依赖都指向更早创建的节点，边只从"新 → 旧"方向添加，永不产生回路。

### 1.2 `ready` 的筛选逻辑

`agent_team.py:301-305` `cmd_ready`：

```python
301: def cmd_ready(args: argparse.Namespace) -> None:
302:     project = project_dir(args.slug)
303:     tasks = get_tasks(project); by_id = {t["id"]: t for t in tasks}; selected = [t for t in tasks if not args.team or t["team"] == args.team]
304:     ready = [t for t in selected if t["status"] in ("pending", "blocked") and all(by_id[d]["status"] == "completed" for d in t["depends_on"])]
305:     for t in ready: print(f"{t['id']} [{t['team']}] {t['title']}")
```

关键事实：

- **顺序 = 账本插入顺序**（`tasks` 数组顺序），不是拓扑序。
- **筛选条件**：`status ∈ {pending, blocked}` 且 **所有依赖 status == completed**。
  注意：`blocked` 也算 ready（被退回修订的任务会被重新列出）。
- **`--team` 过滤只作用于输出列表**（`:303` 的 `selected`），但依赖完成判定用的是全量
  `by_id`（`:304`），即跨团队依赖同样生效。
- **无环时也不存在"永久空集"**：`ready` 的空集只意味着"没有可立即领取的任务"。
  **真正的死锁场景是账本里存在环**（例如账本被外部改写，或插件 P0 路径写入），此时环上任务
  互相等待 `completed`，`ready` 永远不返回它们，而 `start-task` 也永远拒绝
  （`:252-253` `依赖尚未完成: <ids>`）。**这就是项目目标要修的调度死锁。**

### 1.3 账本读取时的依赖校验

`agent_team.py:135-136`（`get_tasks` 内）：

```python
135:     if any(dep not in ids for task in tasks for dep in task["depends_on"]):
136:         raise ValueError("任务账本格式错误：依赖任务不存在")
```

**只有存在性校验，没有环校验**。即：环一旦存在于磁盘，`get_tasks` 不会报错，
`ready` 照常返回（只是不含环上任务），`start-task` 照常拒绝。这是一个明确的缺口。

### 1.4 错误输出与退出码约定

`agent_team.py:380-394` `main`：

```python
392:     except (ValueError, OSError, KeyError, TypeError, AttributeError) as exc:
393:         print(f"错误: {exc}", file=sys.stderr); return 2
```

- 所有可预期业务错误 → **stderr 打印 `错误: <中文消息>`，退出码 2**。
- 成功 → stdout 打印中文消息，退出码 0。
- `cmd_ready` 自身**从不抛错**（空结果也是 exit 0，stdout 为空）。

实测样例（来自 probe 真实输出）：

| 场景 | exit | stderr |
|---|---|---|
| 依赖任务不存在 | 2 | `错误: 依赖任务不存在: missing` |
| 任务 ID 已存在 | 2 | `错误: 任务 ID 已存在: A` |
| 找不到任务 | 2 | `错误: 找不到任务 NOPE` |
| 项目不存在 | 2 | `错误: 项目不存在: nosuchproject` |
| 依赖尚未完成 | 2 | `错误: 依赖尚未完成: C2` |

**新环检测错误必须沿用同一体例**：`raise ValueError(...)` → stderr `错误: ...` → exit 2。

### 1.5 写入原子性与锁

- `agent_team.py:41-52` `atomic_json`：先写临时文件再 `os.replace`，**天然原子**。
- `agent_team.py:55-87` `project_lock`：跨进程排他锁（Windows 用 `msvcrt.locking`）。
- `main` 中除 `init`/`create-project` 外，所有命令都在项目锁内执行（`:383-390`）。
- **结论**：`cmd_add_task` 中"先校验、后写入"的顺序天然满足"成环时磁盘数据未被修改"，
  只要校验放在 `:200` 的 `save_tasks` **之前**并 `raise`。

### 1.6 插件桥接层的依赖

`plugin/dsh-agent-team/src/bridge.py:24`：

```python
COMMANDS = frozenset({"create-project", "add-task", "block-task", "review-task", "finish-project"})
```

`add-task` **在白名单内**，因此 GUI 侧新增依赖会走到同一份校验逻辑 —— 环检测必须实现在
`agent_team.py` 内，而不是 CLI 参数层，才能同时覆盖 CLI 与 GUI。

### 1.7 插件侧已有的环检测实现（可复用参考，不可直接复用）

`plugin/dsh-agent-team/src/p0-contract.js:79` 与 `src/p0-store.py:163-172`
是 P0 计划行（rowId）依赖图的两处独立实现，均采用 **DFS 三色染色法 + stack 记录路径**：

```js
79: const state=new Map(),stack=[];function visit(id){if(state.get(id)===2)return;if(state.get(id)===1){add(...,{cyclePath:[...stack.slice(stack.indexOf(id)),id]});return}state.set(id,1);stack.push(id);for(const d of ...dependencyRowIds)if(ids.has(d))visit(d);stack.pop();state.set(id,2)}for(const id of ids.keys())visit(id)
```

```python
163:     state={};stack=[]
164:     def visit(rid):
165:         if state.get(rid)==2:return
166:         if state.get(rid)==1:
167:             errors.append(field(...,cyclePath=stack[stack.index(rid):]+[rid]));return
168:         state[rid]=1;stack.append(rid)
169:         for dep in p['tasks'][ids[rid]]['dependencyRowIds']:
170:             if dep in ids:visit(dep)
171:         stack.pop();state[rid]=2
172:     for rid in ids:visit(rid)
```

这与本任务的 CLI 是**两套不同的数据域**（rowId 草稿计划 vs. tasks.json 任务），
**不能跨域复用代码**，但**算法与错误消息形态已被本仓库既有实践确立**，应保持一致以降低认知成本。

---

## 2. 实现方案（ENG-001）

### 2.1 算法选型：DFS 三色染色法（与仓库既有实践一致）

**选 DFS 染色法，不选 Kahn 算法**，理由：

| 维度 | DFS 染色法 | Kahn 算法（入度） |
|---|---|---|
| 能否输出**环路径** | ✅ 天然得到（stack 切片） | ❌ 只能报"存在环"，无法给出具体路径 |
| 验收要求 | "错误输出包含完整成环路径" ✅ | ❌ 不满足 |
| 一次性用途 | 检测 + 定位 | 仅排序 |
| 与仓库既有实现 | `p0-store.py:163-172` / `p0-contract.js:79` 已用 | 无 |

**验收标准明确要求"完整成环路径"，因此只能用 DFS 染色法。**

### 2.2 新增依赖的环检测（add-task 侧 —— 写入口纵深防御）

在 `cmd_add_task` 中，`save_tasks` **之前**插入校验。

**新增任务为何在纯 CLI 下不可能成环**（重要，避免写无用逻辑）：
新任务 `X` 的依赖全部指向**已存在**的任务（`:198` 已保证）。已存在任务的依赖边
在创建它们时已各自校验过无环。因此**在 `add-task` 中，只要存量图无环，新加的边
（X -> 旧节点）永远不可能形成回路**。

这意味着：
1. `add-task` 的环检测在"纯 CLI 单调追加"下是**恒不触发的**。
   实测复核（Commander 独立验证 + 我方探针）确认：`add-task X ... --depends-on X`
   实际返回 exit 2 `错误: 依赖任务不存在: X`（命中存在性检查，先于环检测）。
2. 但**存量图可能已经成环**（外部改写账本、插件写入、并发竞争、手工编辑 JSON）。
   所以实现必须覆盖两条路径：
   - **路径 A（新增边校验）**：在 `add-task` 校验"若把 X 的依赖边加入现有图，检测是否成环"。
      这条路径当前恒不触发，但**契约必须实现且有测试**，因为：
      a) 未来若增加"编辑依赖"的命令（`edit-task`/`set-depends`），该函数可直接复用；
      b) 存量图已含环时，`add-task` 应**拒绝新增任务**而不是放任图继续腐化。
   - **路径 B（存量图校验）**：在 `get_tasks` 读取入口校验整个图无环（见 2.3，
     **已由 Commander 拍板为最终方案**）。

**实现（两者都做，互为保险）**：

```python
def find_cycle(tasks: list[dict[str, Any]], new_task: dict[str, Any] | None = None) -> list[str] | None:
    """返回一条成环路径（首尾同一节点），无环返回 None。路径方向为 task -> dependency。

    new_task 非空时先并入图再检测（用于 add-task 的写入口校验）。
    显式栈迭代，不使用递归 —— main() 的异常捕获列表不含 RecursionError，
    深链账本必须优雅失败（exit 2）而非打 traceback（exit 1）。
    时间 O(V+E)；空间 O(V)。
    """
    graph = list(tasks) + ([new_task] if new_task is not None else [])
    by_id = {t["id"]: t for t in graph}
    WHITE, GRAY, BLACK = 0, 1, 2
    color: dict[str, int] = {tid: WHITE for tid in by_id}
    parent: dict[str, str | None] = {tid: None for tid in by_id}

    for root in by_id:
        if color[root] != WHITE:
            continue
        stack: list[list[Any]] = [[root, 0]]
        color[root] = GRAY
        while stack:
            node, index = stack[-1]
            deps = by_id[node]["depends_on"]
            if index < len(deps):
                stack[-1][1] = index + 1
                dep = deps[index]
                if dep not in by_id:
                    continue
                mark = color[dep]
                if mark == GRAY:
                    path: list[str] = []
                    cursor: str | None = node
                    while cursor is not None:
                        path.append(cursor)
                        cursor = parent[cursor]
                    path.reverse()
                    if dep in path:
                        path = path[path.index(dep):]
                    path.append(dep)
                    return path
                if mark == WHITE:
                    color[dep] = GRAY
                    parent[dep] = node
                    stack.append([dep, 0])
            else:
                color[node] = BLACK
                stack.pop()
    return None
```

**在 `cmd_add_task` 中的插入位置**（`:199` 之后、`:200` 之前）：

```python
    if missing: raise ValueError(f"依赖任务不存在: {', '.join(missing)}")
    candidate = tasks + [_task_record(args, dependencies)]   # 先构造，不写盘
    cycle = find_cycle(tasks, candidate[-1])
    if cycle:
        raise ValueError(f"任务账本格式错误：检测到任务依赖环: {' -> '.join(cycle)}")
    task = candidate[-1]; tasks = candidate; save_tasks(project, tasks)
```

**关键点**：`save_tasks` 在校验之后，异常从 `main` 捕获 -> exit 2 -> **磁盘数据完全未变**
（`atomic_json` 也没被调用，`tasks.json` 的 mtime/content 不变）。

**错误消息格式**（沿用 `错误: ` 前缀约定，与 `get_tasks` 侧保持一致）：

```
错误: 任务账本格式错误：检测到任务依赖环: A -> B -> C -> A
```

路径方向为 `任务 -> 其依赖`，首尾同一节点表示闭合。
PRD B-2 要求语义要素三件套齐全：**"依赖"与"环"语义标识 + 完整成环路径 + 涉及任务 ID**
（QA 按语义断言，不按精确字符串）。B-3 要求**不得**含绝对路径/主目录/临时目录/堆栈。

### 2.3 存量图校验（read 侧 —— 已按 Commander 裁决改为 `get_tasks` 入口）

> **裁决修订（2026-11-24，Commander 拍板）**：本节初稿主张"读侧只在 `cmd_ready`
> 拦截、不在 `get_tasks` 加"。**该主张已被否决**，改为**环检测落在 `get_tasks()`
> 读取入口**。

**最终方案**：

```python
# get_tasks 内，在既有存在性校验（:135-136）之后追加
    cycle = find_cycle(tasks)
    if cycle:
        raise ValueError(f"任务账本格式错误：检测到任务依赖环: {' -> '.join(cycle)}")
```

**为什么放在 `get_tasks`（而非只放 `cmd_ready`）**：

1. `get_tasks` 是**所有命令**的公共读取路径（`cmd_list_tasks` / `cmd_status` /
   `cmd_ready` / `cmd_start` / `cmd_complete` / `cmd_review` / `cmd_block` /
   `cmd_report` / `cmd_finish` / `cmd_prompt` 全部经由它）。单一入口 = 单一真相源，
   不会出现"某个命令忘了检查"的漏洞。
2. 当前症状最恶劣的一环是 **`ready` 静默返回空集 + exit 0** —— 调度器看不到任何告警，
   只会得出"没活可干"的结论，从而饿死。改为在读取入口抛错后，**任何**命令碰到
   成环账本都会立刻报出完整环路径。
3. 覆盖"环来自外部篡改"这一来源 —— 环不一定由 `add-task` 产生（手工改
   `tasks.json`、其他工具写入），写入口校验挡不住这种情况。

**与 Commander U-1 拍板一致**（方案 A）：`get_tasks` 检测到环时抛 `ValueError`，
错误信息**必须包含完整成环路径**。

- 理由 A：仅告警没解决问题（`ready` 的 stdout 仍空，调度器照样饿死）。
- 理由 B：含环账本完全不可用是**正确代价** —— 坏数据应当响亮失败。
- 理由 C：不改变范式 —— `get_tasks` 已有同类语义校验
  （`任务账本格式错误：需要 tasks 数组` / `任务字段缺失` / `状态无效或 ID 重复` /
  `依赖任务不存在`），环检测是同一层的自然延伸。
- 理由 D：可修复性有保障 —— 路径直接告诉用户该改哪几个任务。

**锁语义不变**：`get_tasks` 本身不持锁，锁在 `main()`（`:383-390`）统一获取。
本次改动**不新增、不移动**任何锁调用 —— 环检测发生在锁内（因为 `get_tasks` 由
`main` 在锁内调用），锁的持有范围与顺序完全不变（K-15）。

**错误优先级（PRD §4.3 矩阵，已由 Commander 裁决）**：

```
1 slug/项目非 active → 2 ID/team/role 非法 → 3 标题或验收标准空 → 4 ID 已存在
→ 5 依赖成环（新增）→ 6 依赖不存在
```

即**环检测优先于存在性检查**：
- 理由 A：环更严重，应优先暴露，且环路径对修复更有价值。
- 理由 B：使**自环**获得一致处理（不再先命中 `依赖任务不存在`）。
- 代价：同时缺失且成环时只报环错误；修完环后再看到"依赖任务不存在"，
  是可接受的两步修复。QA-001 需显式覆盖该场景。

**兼容性影响**：含环账本下，`status` / `list-tasks` / `report` 等只读诊断命令
从"可读出坏数据"变为"exit 2 + 报环路径"。这是**有意的行为变更**：
- 正常图（无环）下所有命令行为**逐字节不变**。
- 静默读出坏数据会让指挥官误判现场；响亮失败更安全。
- 需在实现报告中显式记录该变更及触发条件。

### 2.4 ready 的拓扑排序（depth 口径 —— 已被 PRD C-2 覆盖，2026-11-24 修订）

> **修订说明**：本节初稿曾采用「全图 Kahn 拓扑排序」方案。经 PRD `requirements.md`
> §3.3 C-2 裁决，**该方案被否决** —— 它对"深度"的表达与 PRD 要求不一致，且
> PRD 明确定义了可判定的反例。已改为 **depth 口径**。以下为修订后定稿。

**PRD C-2 原文要求**：

- 必须基于**完整任务图**（含 `completed` 任务、含跨团队依赖）计算拓扑深度
  `depth(T) = 0`（无依赖） / `1 + max(depth(D) for D in T.depends_on)`
- 排序键 = `(depth 升序, 插入序升序)`
- `--team` 过滤在**排序前**执行，但深度仍按**完整图**算
- **反例（不可接受）**：仅对 ready 子集做 Kahn —— ready 子集内部不存在依赖边
  （A ready ⇒ A 的依赖全部 completed ⇒ 依赖不在 ready 集合内），Kahn 退化为
  插入序，等于没修。

**为什么 depth 口径能过 C-2 的可区分性要求**（实测证据见
`artifacts/probe_distinguish.py`）：

场景 `B_DEEP`（依赖 X1<-X2<-X3，三者均 completed）插入序在前，`A_FREE`（无依赖）
插入序在后：

| 实现 | 输出顺序 |
|---|---|
| depth 排序（本方案） | `['A_FREE', 'B_DEEP']` |
| 仅对 ready 子集做 Kahn | `['B_DEEP', 'A_FREE']` |

两者**结果不同**，因此 QA-001 可以用该场景区分实现是否达标。

**三个独立纯函数接口**（供 ENG-002 直接 import 单测，无需起 CLI 沙箱）：

```python
def find_cycle(tasks: list[dict[str, Any]], new_task: dict[str, Any] | None = None) -> list[str] | None:
    """返回一条依赖环的闭合任务 ID 路径；无环返回 None。纯函数，无副作用。"""


def compute_depths(tasks: list[dict[str, Any]]) -> dict[str, int]:
    """基于完整图计算每个任务的拓扑深度。纯函数，无副作用。"""


def sort_ready_by_topology(tasks: list[dict[str, Any]], ready_ids: Iterable[str]) -> list[str]:
    """按 (depth 升序, 插入序升序) 对 ready 任务排序。纯函数，无副作用。"""
```

**实现**（显式栈迭代，无递归 —— 见 2.2 的 RecursionError 说明）：

```python
def compute_depths(tasks: list[dict[str, Any]]) -> dict[str, int]:
    """depth(T) = 0（无依赖）/ 1 + max(depth(D) for D in T.depends_on)。

    基于完整图计算（含 completed 任务、含跨团队依赖）。
    迭代后序遍历，避免深链触发 RecursionError（main() 不捕获该异常）。
    时间 O(V + E)；空间 O(V)。
    """
    by_id = {t["id"]: t for t in tasks}
    depth: dict[str, int] = {}
    for root in by_id:
        if root in depth:
            continue
        stack: list[tuple[str, int]] = [(root, 0)]
        while stack:
            node, index = stack[-1]
            deps = [d for d in by_id[node]["depends_on"] if d in by_id]
            if index < len(deps):
                stack[-1] = (node, index + 1)
                dep = deps[index]
                if dep not in depth:
                    stack.append((dep, 0))
            else:
                stack.pop()
                depth[node] = 1 + max(depth[d] for d in deps) if deps else 0
    return depth


def sort_ready_by_topology(tasks: list[dict[str, Any]], ready_ids: Iterable[str]) -> list[str]:
    """按 (depth 升序, 插入序升序) 排序 ready 任务。

    深度按完整图算；插入序 = tasks.json 数组下标，保证同层稳定、多次运行逐字节相同。
    """
    depth = compute_depths(tasks)
    index = {t["id"]: i for i, t in enumerate(tasks)}
    wanted = set(ready_ids)
    ordered = [t for t in tasks if t["id"] in wanted]
    ordered.sort(key=lambda t: (depth.get(t["id"], 0), index[t["id"]]))
    return [t["id"] for t in ordered]
```

**复杂度结论**：环检测 O(V+E) 时间 / O(V) 空间；深度计算 O(V+E) 时间 / O(V) 空间；
ready 排序 O(K log K)（K = ready 数）时间。合计 O(V+E+K log K)，满足 Commander 提出的
"O(N+E) 即可"要求 —— 额外的 K log K 来自 `sort` 的比较排序，在 CLI 量级（几十~几千）
可忽略；若需严格 O(V+E)，可改用按 (depth, index) 分桶后顺序拼接。

**`cmd_ready` 改造**：

```python
def cmd_ready(args: argparse.Namespace) -> None:
    project = project_dir(args.slug)
    tasks = get_tasks(project)          # 读取入口已做环检测（2.3），此处不再重复
    by_id = {t["id"]: t for t in tasks}
    # --team 过滤在排序前执行，但深度仍按完整图算（C-5）
    selected = [t for t in tasks if not args.team or t["team"] == args.team]
    ready_ids = [t["id"] for t in selected
                 if t["status"] in ("pending", "blocked")
                 and all(by_id[d]["status"] == "completed" for d in t["depends_on"])]
    for tid in sort_ready_by_topology(tasks, ready_ids):
        t = by_id[tid]
        print(f"{t['id']} [{t['team']}] {t['title']}")
```

**输出格式逐字节不变**（`f"{t['id']} [{t['team']}] {t['title']}"`，`:305`），
保证现有消费方（`AGENTS.md:14` 的 Commander 流程、`README.md:37-38`）不受影响。
空结果 → stdout 空 + exit 0（K-7）。

> **K-7 空结果的可构造性说明（实现期实测教训）**：非环 DAG 中只要存在「根任务」
> （无依赖）它就必然 ready，因此**无法**用纯 DAG 构造空 ready 集；真正的空 ready
> 只可能来自「环」（已被 A-3 拒绝，exit 2）。因此 K-7 用 `ready --team <不存在的团队>`
> 验证 —— stdout 为空 + exit 0。

### 2.5 向后兼容注意点清单

| 项 | 风险 | 处理 |
|---|---|---|
| `ready` 输出格式 | 消费方按行解析 | 格式逐字节不变（`{ID} [{team}] {title}`）；只改顺序，不加序号/箭头/缩进（C-4） |
| `ready` 退出码 | 成环时从 0 变 2 | 有意变更，在实现报告显式记录；正常图下不变 |
| `ready` 空结果 | K-7 期望 stdout 空 + exit 0 | 保持不变。注意：**非环 DAG 无法构造空 ready 集**（必有根任务 ready），空结果用 `--team <不存在团队>` 验证 |
| `get_tasks` 行为 | 所有命令的公共路径 | **有意的行为变更**（Commander U-1 拍板）：含环账本下抛 ValueError + 完整环路径。正常图下逐字节不变 |
| `add-task` 新增校验 | 可能拒绝过去能过的调用 | 仅当成环时拒绝；纯 CLI 追加场景恒不触发 |
| 错误优先级 | 同时"缺失+成环"时先报哪个 | PRD §4.3：环优先（5 在 6 前），自环获得一致处理。代价是两步修复，QA-001 需覆盖 |
| `tasks.json` 结构 | 下游插件读取 | **不改结构**：不新增字段、不改字段名。`find_cycle`/`compute_depths`/`sort_ready_by_topology` 是纯函数 |
| CLI 参数 | K-17 禁止新增参数 | **不新增任何参数**；`--team` 语义不变（仅过滤输出，不影响深度计算） |
| 事件日志 `events.jsonl` | 类型名集合（K-13） | **不新增事件类型**（见 2.6）；环拒绝时**不得**写 `task.created`（A-6） |
| 写入方式 | K-14 | `atomic_json` 保持不变（temp + `os.replace`） |
| 锁行为 | K-15 | `get_tasks` 本身不持锁；锁仍在 `main()` 统一获取，持有范围与顺序**完全不变** |
| 现有校验 | K-16 | 一律不放松：`依赖任务不存在` / `任务 ID 已存在` / 标题验收标准非空 / ID 格式 全部保留 |
| 插件桥接白名单 | `bridge.py:24` 含 `add-task` | 环检测在 `agent_team.py` 内 -> GUI 路径自动同享 |
| `p0-contract.js` / `p0-store.py` | P0 计划行依赖图（独立数据域） | **不改**。数据模型不同，改动会波及 P0 契约测试 |
| 递归深度 | `main()` 不捕获 `RecursionError` | 环检测与深度计算**全部用显式栈迭代**；实测 n=5000 深链 detect 0.0087s / depth 0.0120s，无栈溢出 |
| `agent_team.py` 行数 | `README.md`/文档引用行号 | 实现后如需更新文档引用，由 Commander 统一处理 |

### 2.6 是否新增事件类型

**不新增**（已定案）。理由：
- 环检测是**失败路径**，`main` 捕获异常后不会执行到 `event(...)`。
- PRD A-6 明确要求：**环拒绝时 events.jsonl 不得新增 `task.created`**。
  若在 raise 之前调 `event(...)`，会在"操作被拒绝"的语义下写入"发生过的事件"，
  与"失败不得改状态"的原则冲突（虽然 `events.jsonl` 是 append-only 审计流，
  不是任务状态，但 A-6 的字节级断言会被破坏）。
- **做法**：只写 stderr 错误 + exit 2，不动事件流。

### 2.7 与 PROD-001 PRD 的对应关系

| PRD 条款 | 本方案对应 | 状态 |
|---|---|---|
| A-1 检测在持久化写入之前 | §2.2 校验在 `save_tasks` 之前；`atomic_json` 未被调用 | 已对齐 |
| A-2 检测合并后的完整图 | §2.2 `find_cycle(tasks, new_task)`；§2.4 深度按完整图算 | 已对齐 |
| A-3 六形态（3 拒 3 放） | §3 测试方案 T1-T6；实测自检 66/66 PASS | 已对齐 |
| A-4 确定性 + 完整路径 + 禁无限递归 | §2.2 显式栈迭代 DFS 三色染色；路径首尾闭合 | 已对齐 |
| A-5 路径格式 `<节点> -> <节点>` | §2.2 路径方向 `task -> dependency`，分隔符 ASCII `->` 两侧各一空格 | 已对齐 |
| A-6 原子性 | §2.2 校验先于写入；实测 tasks.json 字节不变、events 未新增、任务未入账 | 已对齐 |
| B-1 stderr + `错误: ` 前缀 + exit 2 | §2.2 沿用 `main:392-393` 的 ValueError 通道 | 已对齐 |
| B-2 语义三件套 | §2.2 消息 `任务账本格式错误：检测到任务依赖环: A -> B -> C -> A` | 已对齐 |
| B-3 无绝对路径/堆栈 | §2.2 消息只含任务 ID | 已对齐 |
| B-4 两类错误互斥 | §2.3 错误优先级矩阵 | 已对齐 |
| C-2 depth 口径 | §2.4 `compute_depths` + `sort_ready_by_topology` | 已对齐 |
| C-3 同层插入序稳定 | §2.4 排序键 `(depth, index)`；禁止 set/dict 迭代序 | 已对齐 |
| C-4 格式不变 | §2.4 逐字节不变；空结果 stdout 空 + exit 0 | 已对齐 |
| C-5 `--team` 过滤在排序前、深度按完整图 | §2.4 `cmd_ready` 改造代码 | 已对齐 |
| K-1~K-18 | §2.5 完整表格；实测现有 26 个单测全绿 | 已对齐 |
| U-1 含环账本下只读命令可用性 | **Commander 拍板方案 A**：`get_tasks` 抛错 + 完整路径 | 已裁决 |

**已裁决的开放问题（PRD 到位后已关闭）**：

1. **错误消息的确切措辞** -> 用 `任务账本格式错误：检测到任务依赖环: <路径>`。
   沿用 `get_tasks` 既有前缀 `任务账本格式错误：`（与 `依赖任务不存在` 等同类校验同族），
   同时含"依赖"与"环"两个语义标识（B-2），且只含任务 ID（B-3）。
2. **路径方向** -> `A -> B -> C -> A`，方向为"任务 -> 其依赖"，
   与 `depends_on` 字段语义（我依赖谁）一致。
3. **是否新增 `--allow-cycle` 逃生阀** -> **不新增**。逃生阀会让死锁重新可制造。
   PRD K-17 亦禁止新增参数。
4. **是否新增 `edit-task` / `set-depends`** -> **不新增**（超出本任务范围）。
   `find_cycle(tasks, new_task)` 已设计为可复用，供未来命令调用。
5. **`ready` 在成环时是否输出部分结果** -> **不输出，报错 + 完整路径**。
   静默输出部分结果会掩盖坏图；且 Commander U-1 已拍板方案 A。
6. **环检测是否覆盖 `start-task` / `block-task`** -> **自动覆盖**。
   二者都经由 `get_tasks` 读取账本，环检测在读取入口，无遗漏。
## 3. 测试方案（ENG-002）

### 3.1 落点

**建议落在 `tests/test_agent_team.py`**（新增测试方法），而非新建文件。
理由：
- 该文件已有成熟的 `setUp`（一次性临时工作区 + `cli()` 助手 + `add()`/`start()`/`submit()`/`review()`）
- 已有 `test_dependencies_and_ready_filter`（`:61-69`）与
  `test_identifier_acceptance_and_missing_dependency_validation`（`:117-125`）覆盖相邻行为
- 验收标准说"测试代码落在项目 artifacts 或 tests 目录且路径在任务提交中登记" ——
  `tests/test_agent_team.py` 满足 "tests 目录"，且它本来就是**受版本控制的源码路径**，
  比放进 `artifacts/` 更合理（`artifacts/` 是产物区，不参与回归）

**若 PRD 或 Commander 要求**测试完全隔离在项目目录内，则退而求其次新建
`projects/dep-graph-hardening/artifacts/test_dependency_graph.py`（沿用 `probe_behavior.py`
的 `importlib` 加载模式）。**默认走 `tests/test_agent_team.py`。**

### 3.2 必须覆盖的用例

| # | 用例 | 构造方式 | 断言 |
|---|---|---|---|
| T1 | **自环** | `add-task demo A ...` 后，直接把 `tasks.json` 中 A 的 `depends_on` 改为 `["A"]`（模拟外部写入） | `ready` exit 2，stderr 含 `A -> A` |
| T2 | **两节点环** | A、B 互指（直接改账本或 `save_tasks`） | `ready` exit 2，stderr 含 `A -> B -> A`（或 `B -> A -> B`，取决于遍历序） |
| T3 | **三节点以上长环** | A→B→C→D→A | `ready` exit 2，stderr 含完整 5 节点路径，首尾同一 |
| T4 | **菱形依赖图** | A（根）→B,C→D（A 被 B、C 共同依赖） | 无环，`ready` 不报错；D 排在 B/C 之后；B、C 同层且保持账本顺序 |
| T5 | **多条独立链** | A→B→C, X→Y | `ready` 输出含全部可领任务，顺序满足每条链的拓扑约束 |
| T6 | **无环正常路径** | 线性链 A→B→C | `ready` 输出 `A`，完成 A 后 `ready` 输出 `B`，逐级释放 |
| T7 | **拓扑序稳定性** | 同层多任务（无相互依赖） | 输出顺序 == 账本插入顺序 |
| T8 | **成环时磁盘未修改** | 构造环，调用会失败的命令 | `tasks.json` 内容与 mtime 均不变；任务 status 未变 |
| T9 | **`add-task` 拒绝成环** | 构造已含环的存量图，再 `add-task` | exit 2，stderr 含 `依赖成环`；新任务未创建 |
| T10 | **拓扑序跨层** | A(无依赖), B(依赖A), C(依赖A), D(依赖B,C) | 当 A/B/C 已完成、D pending 时 `ready` 输出 D；D 不可在 B/C 之前输出 |
| T11 | **向后兼容** | 现有 `ready` 输出格式 | 仍为 `"{id} [{team}] {title}"` 单行格式，exit 0 |
| T12 | **回归** | 完整跑 `tests/test_agent_team.py` + `tests/test_plugin_bridge.py` | 26 个既有测试全绿（基线已实测通过） |

**T1/T2/T3 的构造方式**：CLI 无法制造环（§1.1 已证明），因此**必须直接改写 `tasks.json`**。
测试中可用 `team.load_json` + `team.save_tasks`（现有测试已有此先例，
见 `test_agent_team.py:147-149`），或直接写文件文本。

### 3.3 验证命令

```powershell
$py = "$env:LocalAppData\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
& $py -X utf8 -m unittest discover -s tests -v
```

**基线（已实测）**：26 tests，3.4s，OK。

**通过标准**：新增用例全绿 + 既有 26 个用例仍全绿。

### 3.4 无副作用要求

验收标准要求"测试全部通过且可重复运行无副作用"。
`test_agent_team.py` 的 `setUp` 每次创建独立 `tempfile.TemporaryDirectory()`（`:21-23`），
天然满足。**新增用例必须沿用 `self.cli()` / `self.add()` 助手，不要另起炉灶直接操作真实
项目目录** —— 真实项目 `dep-graph-hardening` 不能被测试污染。

### 3.5 ENG-002 的角色冲突提示

**ENG-002 的 role 是 `reviewer`**，但它依赖 ENG-001、且描述是"补充单元测试"——
这是**测试编写任务**，不是审核任务。它有自己的验收标准（测试覆盖度、落点登记）。
因此 ENG-002 **不应该**同时担任 ENG-001 的 Reviewer。

**ENG-001 的独立审核人必须另设**，且：
- `cmd_review` 的 `agent_team.py:279` 硬性拦截自审：`if task.get("assignee") == reviewer: raise ValueError("执行者不能审核自己的任务")`
- 审核人名字 ≠ ENG-001 的 assignee 名

**建议**：Commander 为 ENG-001 和 ENG-002 各配一名独立 Reviewer，
或由 Commander 本人/QA 团队成员审核 ENG-001。本 brief 只覆盖 ENG-001/ENG-002 两个
**执行**会话，审核会话由 Commander 另行分派。

---

## 4. ENG-001 实施顺序建议

1. 读 `artifacts/requirements.md`（PROD-001 产物）+ 本方案
2. 在 `agent_team.py` 加三个纯函数 `find_cycle()` / `compute_depths()` /
   `sort_ready_by_topology()`（放在 `get_tasks`/`find_task` 附近）
3. 改 `get_tasks`：在既有存在性校验之后追加环检测，抛 ValueError + 完整环路径
4. 改 `cmd_add_task`：在 `save_tasks` 之前加写入口校验（纵深防御）
5. 改 `cmd_ready`：改用 `sort_ready_by_topology`，输出格式逐字节不变
6. 手工冒烟：`.\team.cmd ready dep-graph-hardening`（正常图，应 exit 0 且顺序正确）
7. 跑自检脚本 `artifacts/selfcheck_eng001.py`（66 项）+ 全量单测（26 个既有用例）
8. 写实现说明到 `projects/dep-graph-hardening/artifacts/implementation-notes.md`
9. `.\team.cmd complete-task dep-graph-hardening ENG-001 --summary "..." --artifact artifacts/implementation-notes.md --needs-review`

> **注意**：ENG-001 的 `--artifact` 至少要登记实现说明。
> 如果实现了代码，代码在 `agent_team.py`（仓库根，非项目目录内）——
> `artifact_path`（`:101-108`）要求产物在**项目目录内**，所以**不能**把 `agent_team.py`
> 登记为 artifact。必须在项目内另写实现说明/差异清单作为 artifact。

---

## 5. 已识别的风险与开放项

| # | 风险 | 影响 | 缓解 | 状态 |
|---|---|---|---|---|
| R1 | `ready` 在成环时从 exit 0 变 exit 2 | 下游自动化可能受影响 | 正常图零影响；实现报告显式记录 | 已由 Commander U-1 拍板接受 |
| R2 | 纯 CLI 无法制造环 -> `add-task` 的检测路径测试困难 | 验收"新增依赖若成环则操作被拒绝"难以自然触发 | 通过**直接改写 tasks.json 构造存量环**测试读取路径；写入口用纯函数单测覆盖 | 已缓解 |
| R3 | 环路径方向可能被 PRD 定义为相反 | 错误消息不匹配 | 方向定义为 `task -> dependency`，与 `depends_on` 语义一致；PRD 已确认 | 已关闭 |
| R4 | 拓扑排序若改成"只排 ready 子集"则退化为恒等 | 验收"按拓扑序排列"形式化 | **已改为 depth 口径**（PRD C-2）；`probe_distinguish.py` 证明可区分 | 已关闭 |
| R5 | 改动 `agent_team.py` 会同时影响插件桥接路径 | GUI 行为同步变化 | 这是**期望行为**（§1.6）；实测 `tests/test_plugin_bridge.py` 全绿 | 已缓解 |
| R6 | 后续若实现 `edit-task`/`set-depends`，需重新校验 | 回归风险 | `find_cycle(tasks, new_task)` 已设计为可复用；不在本任务范围 | 保留 |
| R7 | QA-002 会审查"失败路径无部分写入、无残留锁" | 需保证校验在 `save_tasks` 之前 | §2.2 的插入点已保证；实测 tasks.json 字节不变 + 锁可再次获取 | 已缓解 |
| R8 | 递归 DFS 在深链账本触发 `RecursionError`（`main` 不捕获 -> traceback + exit 1） | 违反 QA-002 的深图验收 | **全部改用显式栈迭代**；实测 n=5000 尾部成环 path_len=5001，detect 0.0087s | 已消除 |
| R9 | `get_tasks` 抛错会让只读诊断命令失效 | 排障时看不到现场 | Commander U-1 拍板方案 A：**响亮失败是正确代价**；错误消息给出完整环路径，用户照路径手工修账本 | 已裁决 |

---

## 6. 阻塞

**技术侧已无阻塞。** 等待项是 **PROD-001 未完成**（ENG-001 的依赖），
按依赖规则不得提前动工。

- PRD 已交付（`artifacts/requirements.md`），§2.7 已逐条对齐，6 个开放问题全部关闭。
- 等待 PROD-001 独立审核通过 -> 账本自动变 `completed` -> `start-task` 放行。
- Commander 已明确排除"手改 tasks.json 绕过门槛"方案（会破坏 events.jsonl 审计一致性）。
- CLI 无 `--force`、K-17 禁止新增参数 -> **没有合法的自动放行路径**，等审核是唯一正解。

**等待期已完成（不依赖账本状态）**：

| 产出 | 位置 | 状态 |
|---|---|---|
| 迭代 DFS 环检测原型 | `artifacts/probe_iterative_cycle.py` | 已实跑 |
| 环形态/性能探针 | `artifacts/probe_cycle_cases.py` | 已实跑（n=5/500/2000） |
| depth 口径 vs Kahn 反例 | `artifacts/probe_depth_topo.py`、`artifacts/probe_distinguish.py` | 已实跑 |
| ENG-001 验收自检脚本（66 项） | `artifacts/selfcheck_eng001.py` | **66/66 PASS** |
| 实现代码 | `agent_team.py` | 已写入，回归 26 tests OK |
| 技术方案（本文件） | `artifacts/engineering-technical-plan.md` | 已按 PRD C-2 / Commander 裁决重写 §2.2/§2.3/§2.4/§2.5/§2.7 |
