# product 团队报告

时间：2026-11-24T22:18:00+08:00（第 4 轮定稿版 / 含第 2 轮修订 + 第 3 轮加固 + D-1/D-2 修正）

> **版本说明**：本文件为 product 团队报告的第 4 轮定稿版（第 2 轮修订 + 第 3 轮加固 + 第 4 轮 D-1/D-2 修正）。首轮报告（2026-11-24T21:56:04+08:00）随 PROD-001 首次提交，已被首轮 `prod-reviewer` approve 并完整保留在 `tasks.json` 的 `review_history` 中。首轮 5310 字审核反馈属不可覆盖的审计留痕。第 2 轮修订版报告（2026-11-24T22:08:30+08:00）与第 3 轮加固版报告（2026-11-24T22:12:30+08:00）同样随本轮固化于仓库文件历史与 `product-report-r2-summary.txt`。本轮**未改动 `tasks.json`**（PROD-001 保持 `completed`；`review_history` 现有 2 条完整记录：首轮 5310 字 + `prod-reviewer-2` 9237 字）。修订以 PRD 增量修订版形式交付，审阅链已闭合。

> **第 4 轮修正内容摘要**（依 Commander 裁决，**纯文档性修正，不改变任何验收判定，不需下游四个团队重新验证**）：
> 1. **D-1（行号错误）**：§5.1 E-8 的 `agent_team.py:300` → **`agent_team.py:193-194`**。HEAD 基线 `:300` 是空行（L298 = `print(f"任务 {task['id']} 已标记阻塞")`，L301 = `def cmd_ready(...)`）；标题与验收标准非空校验实际在 `:193-194`（`def cmd_add_task` 在 `:190`）。PRD 自身 §4.3 L288 已正确引用 `:193-194`，原写法构成同文档自相矛盾。
> 2. **D-2（缺行号基线总声明）**：前言新增 **L10「行号基线声明」**（全文 `agent_team.py:NNN` 统一针对 HEAD 基线 396 行），§8 段末新增 **L445 同义说明**，两处口径统一。
> 3. PRD 行数 442 → **445**，SHA-256 `3c58426b327c2c38be18b7a1c88be765a7686a3e6ca3c9a20e28388f3d1d446b`。
> 4. **零副作用已核验**：A/B/C/K/E/T/Q/S/R 九套编号体系全部连续无缺号无重复；35 条验收判定逐行在位；5 条 DEC-001 constraints 逐条命中；深度数值与「14 个单元测试」等全部数字未动；`agent_team.py:` 引用最大行号 393（≤396 无越界）。

## 摘要

产品团队交付依赖图功能 PRD 的**第 2 轮修订版 + 第 3 轮加固版 + 第 4 轮定稿版**（`projects/dep-graph-hardening/artifacts/requirements.md`，399 → 423 → 442 → **445 行**）。本轮针对首轮独立审核提出的 **3 项必改 + 1 项建议改** 全部逐条落盘；依 Commander 裁决补做了 **3 处纯注释加固 + §8 基线口径列**（第 3 轮），并以 **P-D~P-G** 四个新探针段完成深度口径自洽性与「未绑死」的形式化证明；最后按 `prod-reviewer-2` 第 2 轮复核的附条件通过结论，闭合 **D-1 / D-2** 两项文档性残留缺陷（第 4 轮），PRD 定稿。

| 修订 | 落点 | 处置 |
|---|---|---|
| 必改 1 — 事实性数字错误 | §4.1 K-18、§5.1 E-10 | 「现有 15 个单元测试」→ **14**，并补注实测依据（HEAD `def test_` 计数 = 14；`Ran 14 tests, OK`） |
| 必改 2 — 验收判定缺口（空断言） | §5.1 E-6 (L315)、**新增 §5.1.1 E-6a 规范场景 (L321)**、§5.2 T-3 (L350)、§5.3 Q-4 (L366) | E-6 改为**拓扑深度非降序**断言 `depth(o[i]) <= depth(o[i+1])`（depth 按 §3.3 C-2 基于**完整图**计算）；新增 E-6a 规范场景（R1→R2→R3 / M1→M2，R3 先插入，depth(R3)=2 > depth(M2)=1，正确输出 M2 在 R3 前）；T-3 / Q-4 同步改为必须含 E-6a 且**禁止**仅用「依赖者不早于被依赖者」作唯一断言 |
| 必改 3 — 状态标注过时 | §6 建议 3 (L396,L398,L399)、§7 R-1 (L409)、§7 未决事项 (L415-418) | 三处均改为「已拍板（DEC-001）」并引用 `decisions.json`；**保留并强化**「必须在 get_tasks 抛错信息中包含环路径」；U-1 移出未决清单；R-4 列为「新开口（不阻塞实现）」 |
| 建议 4 — E-8 正则误判（低风险） | §5.1 E-8 | 增加前置条件「标题不含换行符」，并说明原因（`agent_team.py:300` 标题仅做非空校验、可含换行 → ready 输出多行 → 逐行正则对第二行误判失败） |
| 加固 1 — C-2 口径澄清 | §3.3 C-2 (L202-203) | 增补「根=0 归一化口径（无依赖→0）；`1+max(...)` 仅适用于有依赖的递归分支。非降序判定对整体常数平移不敏感，但断言深度值时须用本口径」+ 实现侧参考 `compute_depths`（`0 if not deps else 1 + max(depth[d] for d in deps)`） |
| 加固 2 — E-6a 深度值口径 | §5.1.1 E-6a (L336) | 增补「表中深度值为根=0 归一化口径，与 §3.3 C-2 一致（差一个常数平移不影响非降序判定，但深度值断言以此为准）」 |
| 加固 3 — E-6a 未绑死声明（**审查价值最高**） | §5.1.1 E-6a (L340) | 增补「本表是必须覆盖的基准实例，不是唯一允许的图。E-6 的判定口径为深度非降序谓词，不依赖具体任务 ID 或链长；QA-001 可自行构造其他同构图」，并附 P-F 替代图（`ALPHA→BETA→GAMMA→DELTA` 深度 3 + `EPSILON→ZETA` 深度 1）实测为证 → 直接消除 prod-reviewer-2 的「绑死 QA-001」质疑 |
| 加固 4 — §8 基线口径列 | §8 证据索引 (L424 起) | 证据索引表由 3 列重构为 **5 列**（探针 / 段 / **基线口径** / 覆盖内容 / 运行方式），9 行覆盖 A、Q、P-A、P-B、P-C、P-D、P-E、P-F、P-G、DEC-001 一致性；并新增「基线口径说明（重要）」段落（pristine HEAD 用于证明改造前行为，工作树用于证明实现与 PRD 口径一致） |
| **D-1 — E-8 行号错误** | §5.1 E-8 (L319) | `agent_team.py:300` → **`agent_team.py:193-194`**（HEAD `:300` 是空行；标题与验收标准非空校验实际在 `:193-194`，`def cmd_add_task` 在 `:190`；与 §4.3 L288 的既有正确引用一致，消除同文档自相矛盾） |
| **D-2 — 缺行号基线总声明** | 前言 **L10** + §8 段末 **L445** | 新增「**行号基线声明**」：全文 `agent_team.py:NNN` 引用统一针对 **HEAD 基线（396 行，`git show HEAD:agent_team.py`）**，ENG-001 落地后行号漂移，按 PRD 行号定位应以基线代码为准或改用符号名定位 |

新增只读探针 `artifacts/probe_review.py`（P-A~P-C）与 `artifacts/probe_depth_consistency.py`（P-D~P-G），均在 §8 证据索引中登记，并附基线口径列。

## 任务
### PROD-001 - 编写任务依赖图功能的 PRD 与验收标准
- 状态：**completed**（首轮审核已 approve，本轮为增量修订版，未改动账本）
- 角色：analyst
- 首轮摘要：已完成依赖图功能 PRD。文档基于对 agent_team.py 的逐行代码走查与两个只读探针脚本（probe_behavior.py / probe_cycle.py）的实测输出，覆盖三类行为契约：环检测规则（检测时机须在任何持久化写入前、检测对象为合并后完整图、覆盖自环/二节点环/长环/菱形/独立链/DAG 六种形态、确定性算法、原子性拒绝）、错误输出格式（沿用 stderr + '错误: ' 前缀 + exit 2 约定；错误须含'环'语义与完整成环路径，但 QA 按语义要素断言而非精确字符串匹配）、拓扑排序稳定性（必须基于完整图计算拓扑深度而非仅 ready 子集，同层按插入序保持稳定且多次运行逐字节一致，输出行格式不变）。另记录 18 条兼容性约束 K-1~K-18（每条均标注代码依据或实测输出）、错误优先级矩阵（环检测优先于依赖存在性检查）、以及 4 个团队共 26 条可执行验收判定。实测澄清两项关键事实：当前 add-task 因依赖必须已存在而无法直接构造环（自环报'依赖任务不存在'），故本需求属防御性加固，必须覆盖 add-task 与账本加载两个入口。
- 产物（**首轮提交清单，保持不变**）：artifacts/requirements.md, artifacts/probe_behavior.py, artifacts/probe_cycle.py
- **本轮增量补充证据**：artifacts/probe_review.py（P-A~P-C）、artifacts/probe_depth_consistency.py（P-D~P-G）、artifacts/probe_dec001_consistency.py（DEC-001 一致性核对）、artifacts/probe_review_output.txt（三探针合并 stdout 留档，8984 字节）—— 均已登记于 PRD §8 证据索引（含基线口径列）。**未写入 `tasks.json` 的 artifacts 字段**（首轮 review 已引用那份清单，且按 Commander 决策本轮不动账本）。

## 产物清单
| 文件 | 说明 |
|---|---|
| `artifacts/requirements.md` | PRD 第 2 轮修订 + 第 3 轮加固版，**442 行**。含 §5.1.1 E-6a 规范场景、DEC-001 引用回写、E-8 前置条件、C-2 根=0 口径说明、E-6a 未绑死声明、§8 基线口径列 |
| `artifacts/probe_behavior.py` | 首轮探针：`--depends-on` 解析、任务创建、错误格式与退出码、账本字段结构、事件类型、锁行为 |
| `artifacts/probe_cycle.py` | 首轮探针：自环可达性、环下 ready 静默饿死、ready 插入序、账本环校验缺失、finish-project 对环无感 |
| `artifacts/probe_review.py` | **第 2 轮新增**：P-A pristine HEAD 上复现 E-6a 并断言深度非降序为 False；P-B 复现标题含换行导致逐行正则误判；P-C 统计 HEAD 与工作树 `def test_` 计数（均 = 14） |
| `artifacts/probe_depth_consistency.py` | **第 3 轮新增**（工作树基线）：P-D 三方口径对照（PRD C-2 / 实现 `compute_depths` / E-6a 表，均为根=0）；P-E 常数平移不变性；P-F E-6a 未绑死（替代同构图）；P-G 旧谓词恒真的脚本证明 |
| `artifacts/probe_dec001_consistency.py` | **第 3 轮新增**：DEC-001 与 PRD 逐条比对（5 条 constraints 全部落地 / 无「待拍板」残留 / 未误引新增 CLI 参数） |
| `artifacts/probe_review_output.txt` | **第 3 轮新增**：三探针合并 stdout 留档（8984 字节），供 prod-reviewer-2 直接核对原始输出 |
| `artifacts/product-report-r2-summary.txt` | 本轮修订说明全文（与 PRD 提交反馈同源，避免长文本经 CLI 参数传递被截断） |
| `artifacts/_check_r4.py` | **第 4 轮新增**：第 4 轮修正自检脚本（只读）—— 校验 D-1 / D-2 落点、九套编号体系连续性、35 条验收判定逐行在位、DEC-001 五条 constraints、深度数值与测试数等关键内容未被改动、引用行号无越界 |

## 关键方法论教训（已同步 Commander 并转告 eng-reviewer）

### 教训 1 — 探针必须跑 pristine 基线，不能跑工作树
本轮修订时 `agent_team.py` 已被 ENG-001 并发改到 **512 行**（含 `sort_ready_by_topology` 实现）。第一版探针直接跑工作树，输出 `['M2','R3']`（已符合深度序），与审核员报告的 `['R3','M2']` 矛盾 —— 若就此下结论会误判审核员有误。修正做法：探针显式 `git show HEAD:agent_team.py` 导出 pristine 基线（396 行）到临时目录执行，结论不受在途改动影响。修正后 HEAD 基线输出 `['R3','M2']`、深度序列 `[2,1]`、非降序判定 **False**，完整复现审核员结论。此方法已写入 §8 并已同步 Commander。

### 教训 2 — 探针的基线选择是判定结论的前提，必须显式声明（已作为团队规范推广）
第 3 轮加固中，Commander 采纳了把「哪个探针跑哪个基线」直接写进 §8 证据索引表的方案（新增**基线口径**列），理由是放在证据索引里比藏在探针源码注释里更显眼、评审员一眼就能对齐；探针源码注释保留作双保险。

| 探针 | 段 | 基线口径 | 用途 |
|---|---|---|---|
| `probe_review.py` | P-A | **pristine HEAD**（`git show HEAD:agent_team.py`，396 行） | 证明 HEAD 基线违反深度非降序 → 证实旧 E-6 是空断言 |
| `probe_review.py` | P-B | **pristine HEAD** | 证明 E-8 对含换行标题误判 |
| `probe_review.py` | P-C | pristine HEAD + 工作树 | 证明测试数 = 14 |
| `probe_depth_consistency.py` | P-D~P-G | **工作树**（ENG-001 当前实现） | 证明实现口径与 PRD C-2 一致（P-D）、平移不变性（P-E）、未绑死 ID/链长（P-F）、旧谓词恒真（P-G） |

> **注**：Commander 明确否决了「P-D 同时打印 pristine HEAD」的替代方案 —— pristine HEAD 根本不存在 `compute_depths` 函数，打印出来是误导。基线差异是**故意不同**的：P-A~P-C 回答「改造前是什么行为」，P-D~P-G 回答「改造后实现与 PRD 是否一致」。

### 教训 3 — 深度口径必须三方对照，且「根=0」是两段式定义
Commander 在裁决时曾把 C-2 读反（误当成对所有任务成立，推出 R1=1）。经 P-D 段三方对照确认**三方自洽**：PRD C-2 字面定义 = 根=0；ENG-001 实现 `compute_depths`（`0 if not deps else 1 + max(depth[d] for d in deps)`）实测 `{R1:0,R2:1,R3:2,M1:0,M2:1}` = 根=0；E-6a 表数值 = 根=0。**E-6a 表数字不动**，仅加口径注释。
P-E 段进一步证明**非降序谓词对整体常数平移不敏感**（根=0 与根=1 两种口径下，插入序实现均判 False、深度序实现均判 True）→ 口径歧义不影响判定结果，但深度值断言须按根=0 口径。

### 教训 4 — 一条「恒真」谓词必须用脚本证明，而不是靠直觉
旧 E-6 谓词「依赖者不早于被依赖者」在 ready 集合上恒真（ready 集合内部无依赖边，依赖已全 completed）。P-G 段用脚本对 2!/3!/4! 个排列逐一求值，取值集合恒为 `{True}`，把「这是空断言」从直觉升级为可复核证据。

## 决策与账本状态
- **DEC-001 已入账本**：`projects/dep-graph-hardening/decisions.json` 记录 Commander 对 U-1 的拍板 —— 采用 §6 建议 3，`get_tasks()` 遇环抛 ValueError 且**错误信息必须含完整成环路径**，同时 `cmd_add_task` 写路径纵深拦截，**不新增任何 CLI 参数**（K-17）。PRD §6 建议 3 / §7 R-1 / §7 未决事项三处已回写引用该决策。
- **DEC-001 的 5 条强制约束已写入 PRD §6 建议 3 (L398)**：①错误须符合现有约定（stderr + `错误: ` 前缀 + exit 2 + ValueError）；②必须含完整闭合成环路径、节点为真实任务 ID；③禁含绝对路径/主目录/临时目录/堆栈；④检测须在任何持久化写入之前完成（拒绝原子性）；⑤**禁无深度限制的递归 DFS**（`main()` 异常捕获列表不含 `RecursionError`，深会话会打印 traceback 并 exit 1）。
- **`probe_dec001_consistency.py` 机器核验结果**：5 条 constraints 全部 OK；无「待拍板」残留；无「新增 CLI 参数」误引。

## 审计轨迹说明
- `events.jsonl` 中的 `task.reviewed` 事件（257 字截断 + 5310 字 + 9237 字）为 **append-only 审计留痕，刻意保留，未清理**。
- PROD-001 的 `review_history` 现有 **2 条**：`[0]` `prod-reviewer`（5310 字，`at=2026-11-24T22:02:35+08:00`）、`[1]` `prod-reviewer-2`（9237 字，`at=2026-11-24T22:13:43+08:00`，approved=True）。经核对 `cmd_review` 为 `task.setdefault("review_history", []).append(review)`（**append，不覆盖**），两条记录均安全。
- 本轮**未执行任何 CLI 账本变更命令**：`start-task` 因 `agent_team.py:363` 状态守卫（要求 ∈ pending/blocked）报「不能从 completed 状态启动任务」；`block-task` 因 `agent_team.py:406` 守卫报「不能阻塞 completed/cancelled 任务」。CLI 未提供 completed → blocked 的合法迁移，故按 Commander 决策走**不动账本的增量修订 + 独立复核**路径（`prod-reviewer-2`）。

## PRD 行号对照表（第 4 轮定稿后 · 445 行）

> prod-reviewer-3（第 4 轮独立复核）请以此表为准。

| 落点 | 第 3 轮行号 | **第 4 轮行号** |
|---|---|---|
| 前言「行号基线声明」（**D-2 新增**） | — | **L10** |
| §3.3 C-2 深度定义 | L202 | L204 |
| §3.3 C-2 口径说明（根=0 归一化） | L203 | L205 |
| §5.1 E-6 条目 | L315 | L317 |
| §5.1 E-8 条目（**D-1 修正**） | L317 | **L319** |
| §5.1.1 E-6a 小节起点 | L321 | L323 |
| §5.1.1 E-6a 深度值口径 | L336 | L338 |
| §5.1.1 E-6a 未绑死声明 | L340 | L342 |
| §5.2 T-3 | L350 | L352 |
| §5.3 Q-4 | L366 | L368 |
| §6 建议 3（DEC-001 引用） | L396 | L398 |
| §6 建议 3（强制约束 5 条） | L398 | L400 |
| §7 R-1 | L409 | L411 |
| §7 未决事项 | L415 | L417 |
| §8 证据索引表头 | L424 | L426 |
| §8 段末同义说明（**D-2 新增**） | — | **L445** |

### 第 4 轮 PRD 指纹

- 行数：**445**
- SHA-256：`3c58426b327c2c38be18b7a1c88be765a7686a3e6ca3c9a20e28388f3d1d446b`
- 第 3 轮基线：442 行，SHA-256 `dfb1e8fb8e42e4d3681e1e7fdbcb71a0793ab717034612ccc636dda8fd86fb14`
