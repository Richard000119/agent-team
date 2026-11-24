needs_revision

# WB-ACCEPT-003 第三轮独立复审（对抗性复审）

- **复审对象**：`plugin/dsh-agent-team` 第三轮变更（F-1 ~ F-6 + 第 10/11 项自查）
- **复审者**：独立对抗性复审（未参与实现）
- **复审基线**：冻结后的源码树，全程只读；除本报告外未改动仓库任何文件
- **被审声明**：`artifacts/implementation.md` 第三轮终版（360 行）

---

## 一、结论摘要

第三轮**实质上修好了 F-1 的核心机理**，但**没有把它宣称的判别力真正测出来**。核心问题有三处：

| # | 结论 | 严重度 |
|---|---|---|
| **H-1** | **`scripts/mut-round2.mjs` 的「11/11 KILLED」结论不成立**。该脚本不设 `TEAM_TEST_PYTHON`/`DSH_PROFILE_DIR`，其自身基线为 `fail=4`（4 条路由测试因环境失败）。判定式 `Number(fail) > 0 ? 'KILLED' : 'SURVIVED'` 因此**对任何变异都报 KILLED**。在正确环境下重跑，**11 项中有 2 项实际存活**。 | **高** |
| **H-2** | **F-2 的新测试是同义反复（tautology）**。`test/task-acceptance-reason.test.js:238` 用 `h.text(n.parent)` 选确认框，但 `h.text` 是 `() => text(tree)`——**忽略实参、返回整棵树文本**，于是该谓词恒真，实际选中的是「自动刷新」复选框而非「我已核对交付原文」确认框。测试注释声称「确认已勾选、只剩项目级故障」，实际确认框**始终未勾选**，按钮被 `!form.acceptanceConfirm` 禁用。把该选择器改对后，同一个变异立刻被杀死。 | **高** |
| **H-3** | **实现.md 变异表的每个数字都等于「真实值 + 4」**，即**全部在缺少环境变量的情况下测得**。台账声称的具体失败条数无一与正确环境下的实测一致。 | **中**（台账诚实性问题） |

其余部分**复核通过**：F-1 的后端原子提交在真实后端上确已生效；F-3/F-4 的抽屉告警测试**确实**有判别力；M-1、S-1 未回归；`busy` 前移确已落实；`null` 与「字段缺失」的语义在**除 L1586/L1587 之外的所有消费点**上均安全；`acceptanceError` 的抑制**严格限于项目级**，不波及其他项目。

---

## 二、已验证项与验证方法（含真实输出）

### 2.1 环境（决定一切，后续所有数字均基于此）

```
$py = "$env:LocalAppData\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
$env:TEAM_TEST_PYTHON=$py
$env:DSH_PROFILE_DIR="C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web"
```

**缺失这两个变量时，4 条路由测试必然失败**（`TypeError: Cannot read properties of undefined (reading 'find')`，因为 `PYTHON` 为 undefined 导致 bridge 失败），实测基线为 `pass=27 fail=4` / `pass=31 fail=0`。这是环境问题，不是缺陷；但它同时使**任何在此基线上测得的变异判定失效**（见 H-1）。

### 2.2 全量测试

```
node --test --test-reporter=tap test/*.test.js
# tests 284
# pass 283
# fail 0
# skipped 1
```

唯一 skip 为 `p0-read reaches the real store and reports the registered binding # SKIP set WORKBENCH_WORKSPACE_ID to run against this installation` —— 环境门控，非缺陷。**与实现.md 的 284/283/0/1 声明一致。**

默认发现模式（`node --test` 无参）额外把 `test/helpers/p0-process.js` 当测试文件并报失败。该文件是子进程助手（`process.on('message')`），来自基线提交 `f2114db`（`git show f2114db:plugin/dsh-agent-team/test/helpers/p0-process.js` 与现文件一致），**非本轮引入**。实现.md 第 239 行的说明属实。

### 2.3 F-1 修复：真实后端复现与确认 ✅

**制造失败**：把 `<repo>\.agent-team-manager\management.json` 写成 `{ this is not valid json`（先备份、事后按字节还原）→ `metadata.taskAcceptances` 抛错 → 进入 `src/index.js` 的 catch 分支。

**真实 `POST /api/agent-team {action:'snapshot'}` 返回**：

```
project.acceptanceError: "Expected property name or '}' in JSON at position 2 (line 1 column 3)"
task has userAcceptance key: true
task.userAcceptance: null
```

即：**F-1 的「字段缺失」形状在冻结后的后端已不再产生**，改为显式 `null`。后端侧确认无误。

**「字段缺失」形状是否仍可达？** 我用真实后端逐一排除了三条候选路径（circular review 对象、`tasks.json` 为空、bridge 各返回形状），**均不产生缺失形状**。结论：当前后端不会产出缺失形状。

### 2.4 客户端对两种形状的处理（关键区分）✅ / ⚠️

| 任务形态 | 有项目级错误 | 横幅实测文本 |
|---|---|---|
| `userAcceptance === null` | 无 | 「待你决定：0 项当前没有待决定任务。」 ✅ 正确 |
| `userAcceptance` **字段缺失** | 无 | 「**待你决定：1 项 T-1 任务T-1（审核已通过）**」 ⚠️ **即原 F-1 的自相矛盾文本** |
| `null` + 健康任务混合 | 无 | 只列健康任务 ✅ |
| 两种形态 | 有 | 「待决定项：无法统计（验收记录不可读取）… 已停用，未伪造记录：boom-projection-failed」 ✅ 正确 |

**原因**：`src/client.js:1586` 的 `unprojected=task=>task.userAcceptance===null` 是**严格等于 null**；而 L1587 过滤器的第三项 `task.review?.approved && !task.userAcceptance?.latest` 在字段缺失时 `!undefined===true` → **命中**。所以**缺失形状仅靠客户端自身信号排不掉**。

这是 **M-1 类耦合的残留**：客户端在「项目级错误」与「任务级 `null`」两个信号之外，**没有第三个信号**能识别缺失形状。现有测试也从未覆盖「缺失形状 + 无项目级错误」这一组合（见 2.6）。

### 2.5 F-3 / F-4 的新测试：有判别力 ✅

- F-3（`test/task-acceptance-reason.test.js:161-169`）断言抽屉存在 `role==='alert'` 且 `className` 含 `atw-error` 且含原因原文。
- F-4（`:171-182`）断言横幅与抽屉**各自**含原因原文。

独立变异验证（`scripts/mut-round2.mjs` 第 2、12 项）：删除抽屉告警整行 → **21 条失败**；抽屉状态行不再回显原因 → **被杀死**。**这两条测试确有判别力**，是本轮质量最高的部分。

### 2.6 F-2 的新测试：同义反复 ❌（H-2，本轮最重要的发现）

`test/task-acceptance-reason.test.js:227-246`，注释写：

> The confirmation gate and the missing-view gate would disable the control on their own, so they can mask a broken project-level block. This case removes both of those reasons: the task DOES carry a view and the confirmation IS given.

**实测证明它两件事都没做到。**

**（a）确认框根本没被勾上。** 测试 L237 的选择器是：

```js
const checkbox = h.nodes().find(n => n.type === 'input' && n.props?.type === 'checkbox' && h.text(n.parent).includes('我已核对交付原文'))
```

但 harness 返回的 `text` 是 `() => text(tree)`（`test/task-acceptance-reason.test.js:110`）——**它忽略实参**。`n.parent` 在 React 替身里是 `undefined`（`flatten` 不挂 `parent`，实测「携带 `.parent` 属性的节点数 = 0」），而 `h.text(n.parent)` 返回的是**整棵树的文本**，其中恒含「我已核对交付原文」（抽屉打开时）。

**结果：该谓词恒真，选中的是树里第一个复选框。** 抽屉里有两个复选框，实测：

```
cb[0] checked=true   ownerLabel=" 自动刷新"
cb[1] checked=false  ownerLabel=" 我已核对交付原文与独立审核，确认记录本次选择"
the predicate picks cb index 0      <-- 选中了「自动刷新」
```

**测试勾的是「自动刷新」，不是验收确认框。** 勾选后实测：

```
after tick cb[1] checked=false        <-- 验收确认框仍未勾选
accept disabled: true
reason: 当前不可记录：本项目的验收记录不可读取，请刷新后重试。
```

即 `form.acceptanceConfirm` 始终为假，`blocked` 是被 `!form.acceptanceConfirm` 禁用的，**不是**被 `!!acceptanceError` 禁用的。测试的意图与实际断言完全相反。

**（b）因此该测试无法杀死它要守的变异。** 把 `|| !!acceptanceError` 从 `blocked` 移除后：

```
=== A) 原始测试文件 + #2 变异 ===
   pass=16 fail=0 -> *** SURVIVED ***

=== B) 同一变异，但选择器改对 ===
   pass=15 fail=1 -> KILLED (the corrected test now discriminates)
     failing: a failed projection blocks the control even when everything else is satisfied
   修正后的测试对干净源码：pass=16 fail=0 -> passes
```

**只改选择器一行，测试即恢复判别力，且对干净源码仍然通过。** 这既证明该变异**不是等价变异**（是真实可观测缺陷），也证明 F-2 的验收测试**目前没有测到它声称测的东西**。

**顺带说明**：`|| !!acceptanceError` 在**当前**后端行为下确实不可达（catch 分支把**所有**任务都置为 `userAcceptance:null`，`!view` 先命中）。所以这不是「守卫失效」，而是「守卫不可达 + 声称守它的测试是假的」。

### 2.7 变异电量：11 项中 2 项实际存活（H-1、H-3）

**用正确环境、清空工作区污染后，逐项隔离复跑**（每个变异单独施加→运行→按字节还原）：

| # | 可观察结果 | 台账声称失败条数 | **正确环境实测** | 判定 |
|---|---|---|---|---|
| 0 | 投影失败不得把未知状态呈现为待决 | 6 | 2 | 杀（数字不符） |
| 1 | 抽屉必须自带原因告警 | 24 | 21 | 杀（数字不符） |
| **2** | **投影失败必须单独禁用控件** | **4** | **0** | **存活 ❌** |
| 3 | 「证据强度限定」必须在场 | 5 | 1 | 杀（数字不符） |
| 4 | 横幅不得隐藏待决项 | 5 | 1 | 杀（数字不符） |
| 5 | 入口按钮必须打开最优先的任务 | 5 | 1 | 杀（数字不符） |
| 6 | 服务端必须拒绝未核实的交付 | 4 | 1 | 杀（数字不符） |
| 7 | 禁用原因不得是谎话 | 6 | 2 | 杀（数字不符） |
| 8 | 未投影任务必须仅凭自身信号就被排除 | 5 | 1 | 杀（数字不符） |
| **9** | **验收状态未知时必须拒绝提交** | **4** | **0** | **存活 ❌** |
| 10 | 客户端必须读项目级失败原因（M-1 原缺陷） | 14 | 10 | 杀（数字不符） |

**台账的每个数字都恰好等于「实测值 + 4」**（0+4=4 ✓、1+4=5 ✓、1+4=5 ✓、1+4=5 ✓、1+4=4 ✓、2+4=6 ✓、2+4=6 ✓、21+4=25≈24 ✓、10+4=14 ✓、2+4=6 ✓）。这证明**台账的变异表是在缺少环境变量的基线上测得的**。

**为什么脚本本身必然误报？** `scripts/mut-round2.mjs` 的 `run()` 只执行 `node --test --test-reporter=tap <4 个测试文件>`，**不设 `TEAM_TEST_PYTHON`/`DSH_PROFILE_DIR`**。其自身基线为 `pass=27 fail=4`，而判定式是 `Number(fail) > 0 ? 'KILLED' : 'SURVIVED'`。**基线自带 4 个失败 → 任何变异都至少保留这 4 个失败 → 永远判 KILLED。**

实测佐证：
- 不设环境变量运行脚本 → 打印 11/11 KILLED。
- 设正确环境运行同一脚本 → 基线 `pass=31 fail=0`，脚本输出：
  ```
  OUTCOME: a failed projection must block the control on its own -> pass=31 fail=0 SURVIVED
  OUTCOME: a submission must be refused when the acceptance state is unknown -> pass=31 fail=0 SURVIVED
  ```
  其余 9 项 KILLED。`restored=true`，事后三个哈希不变。

**字节级还原验证**：无论运行官方脚本还是我自己的猎手，每次变异后都重新计算 SHA-256 并与冻结基线比对，**全部相等**。`src/.mut-backup.js` 由官方脚本自行创建与删除。**还原行为本身是可信的**——问题只在判定逻辑。

### 2.8 存活项 #9 的严重性：这是**唯一**的防线，且服务端没有对应闸门

`src/index.js:278-293` 的写路由只有三道门：任务存在（404）、产物可读（409）、指纹匹配（409）。**没有任何「验收状态必须已知」的检查**。

**真实后端实测**（健康账本 + 正确 `submissionKey`）：

```
HTTP status: 200
response: {"ok":true,"receipt":{...,"decision":"accepted","note":"probe",...}}
==> ledger records written for this project: 1
    {"workspaceId":"ws-1","slug":"acc9b-probe-...","taskId":"T-1","decision":"accepted",...}
```

即：**服务端会为「验收状态未知」的任务写下验收收据。** 唯一拦住这件事的是客户端 `src/client.js:1643` 的 `|| !task.userAcceptance`。而变异 #9 证明：**没有任何测试能发现这道防线被移除。**

（账本污染已清理：`acc9b-probe-*` 记录与探针项目目录均已删除，`.agent-team-manager/management.json` 已还原为复审前字节一致、仅剩仓库自身路由测试留下的 `accept-probe-306832-*` 一条。）

### 2.9 我独立设计的变异（16 项）结果

以「干净基线差分法」独立猎杀，KILLED 6 / SURVIVED 10。存活项逐个判定后，**8 项为等价变异**（客户端防御纵深，无可观测差异，合理）；**2 项即上表的 #2、#9**，是真缺口。

**另外发现一个组合缺口（真实后端实测）**：后端同时移除 `project.acceptanceError` 赋值与 `userAcceptance:null` 写入（即 `src/index.js` L338/L339 同时去掉），则**原 F-1 高危缺陷原样复现**：

```
banner: "待你决定：1 项 T-1 Audit（审核已通过）"    <-- 状态未知被当作待决，且打肯定标签
```

说明当前防线**在这一个方向上只有一层信号深**。这是**纵深防御的自然边界**，不单独记为缺陷，但应知悉。

### 2.10 F-5 / F-6 的台账记录 ✅

`artifacts/implementation.md:285-286` 明确写明：

- **F-5**（标签措辞）：「**本轮未改**」，理由是标签被 `decisionRank`/`decisionLabel`/一致性测试共同锁定，承载 S-1 顺序语义，单独改会引入无关变更面；「**已在本文档明确记录为未决项**」。
- **F-6**（打包守卫）：「**本轮未补**」，理由是属发布流程守卫，不在最小用户验收路径范围；「**已在本文档明确记录为未决项**」。

**记录清晰、理由成立、无夸大。这两处台账是诚实的。**

### 2.11 台账其余部分

- 第三轮终版的**冻结哈希与实测完全一致**（见文末边界声明）。
- 交付包：**26 文件逐字节与工作区一致，0 处不一致**（真实 `tar -xzf` 解包比对，非管道重定向，避免 UTF-16 假阳性）。
- `lib/client.js` 与 `src/client.js` 一致性：**与全新 `scripts/build.mjs` 重建产物逐字节相同**，构建确定性成立。
- 第二轮章节（L150-160）中的旧哈希/旧包信息属于**历史轮次记录**，非当前声明，不计为缺陷。

### 2.12 M-1 / S-1 未回归 ✅

```
client.js:1368  const acceptanceError = project?.acceptanceError || ''      <-- 项目级，正确
client.js:1592  const decisionRank = ... 'changes_requested'?0 : stale?1 : 2
client.js:1599  const decisionLabel = ... 'changes_requested'? '（修改后待复验）' : stale? '（验收过时）' : '（审核已通过）'
```

`decisionRank` 与 `decisionLabel` 使用**同一顺序**，S-1 未分叉。M-1 变异（客户端不读项目级原因）在正确环境下**被杀死**（10 条失败）。

### 2.13 `busy` 前移 ✅

`src/client.js:1662` `const blocked=busy || !form.acceptanceConfirm || !view || ...`，`busy` 在链首；L1682 的原因文本同样 `busy ? '正在提交，请稍候。' : ...` 在链首。**已落实，未回归。**

### 2.14 全部 `userAcceptance` 消费点逐一核对（父会话要求）

`src/` 内共 8 处读取（`lib/client.js` 对应同源）：

| 位置 | 代码 | `null` vs 缺失 | 判定 |
|---|---|---|---|
| L1586 | `unprojected=task=>task.userAcceptance===null` | 严格 `===null`，**不排除缺失** | ⚠️ 见 2.4 |
| L1587 | 待决过滤器 | 缺失形状会命中第三项 | ⚠️ 见 2.4 |
| L1592 | `decisionRank` | `?.` → 两者同序 | ✅ |
| L1599 | `decisionLabel` | `?.` → 两者同标签 | ✅ |
| L1643 | `|| !task.userAcceptance` | **同时排除 null 与缺失** | ✅ 关键防线 |
| L1647 | `submissionKey:task.userAcceptance?.submissionKey` | 缺失 → undefined | ✅ 由 L1643 先行拦截 |
| L1657 | `view=task.userAcceptance` | `null` → `!view` 成立 | ✅ |
| index.js L330/L339 | 写入 | 后端显式写 `null` | ✅ |

**结论：`null` 与缺失的区分只在 L1586/L1587 重要，其余全部安全。** 唯一实质风险即 2.4 所述的缺失形状。

### 2.15 `acceptanceError` 抑制是否掩盖别处的待决项？（父会话要求）

**不会。抑制严格限于项目级**，实测多项目：

```
[good 项目] banner = "待你决定：1 项 G-1 任务G-1（审核已通过）查看交付并验收"
[bad  项目] banner = "待决定项：无法统计（验收记录不可读取）… boom-projection-failed查看交付并验收"
```

原因：`src/index.js:338` 逐项目赋值 `project.acceptanceError`；`src/client.js:1361` 按 `slug` 选**单个**项目；L1368 读 `project?.acceptanceError`。**一个项目投影失败不会波及其他项目。**

**同一项目内部**，全部待决项确实被隐藏，计数报为「无法统计」——措辞诚实（不是「0 项」），但用户失去可操作清单，只能「请刷新后重试」。这是**可接受的产品取舍**（宁可不可统计也不谎报），不记为缺陷。

### 2.16 入口按钮回退 `orderedDecisionTasks[0] || tasks[0]`

待决清单被清空后，入口按钮仍打开 `tasks[0]`。实测**该抽屉仍携带项目级告警**：

```
drawer alerts: ["用户验收记录不可读取（已停用，未伪造记录）：boom-projection-failed"]
drawer mentions the reason? true
```

`src/client.js:1668` 的告警与具体任务无关，只要 `acceptanceError` 存在就渲染。**回退路径正确。**

### 2.17 「无法统计」措辞是否诚实？ ✅

所有可达的失败态下均为「无法统计（验收记录不可读取）」，**从不显示「0 项」**（0 项只出现在健康项目）。健康项目下不出现任何不可读取告警（实测）。**措辞诚实。**

---

## 三、发现（按严重度）

### H-1（高）变异电量脚本的判定逻辑无效，11 项中 2 项实际存活

- **文件与行**：`plugin/dsh-agent-team/scripts/mut-round2.mjs`（`run()` 与判定式所在处）；判定式为 `Number(fail) > 0 ? 'KILLED' : 'SURVIVED'`
- **问题**：
  1. 脚本不设 `TEAM_TEST_PYTHON` / `DSH_PROFILE_DIR`，其自身基线为 `pass=27 fail=4`（4 条路由测试因 `PYTHON` 为 undefined 而失败）。
  2. 判定式只看 `fail > 0`。基线自带 4 个失败，**任何**变异都至少保留这 4 个失败，因此**每个变异都被判 KILLED**——无论有没有任何测试察觉到它。
  3. 实测：正确环境下重跑，**「投影失败必须单独禁用控件」与「验收状态未知时必须拒绝提交」两项输出 `pass=31 fail=0 SURVIVED`**，其余 9 项 KILLED。
  4. 连带地，`artifacts/implementation.md` 的变异表每个数字都等于「真实值 + 4」，台账的「11 个可观察结果全部被杀死」（L312、L347）**不成立**。
- **必要修复**：
  1. 脚本必须显式设置 `TEAM_TEST_PYTHON`（指向 DSH 内置 Python）与 `DSH_PROFILE_DIR`（指向已安装 profile），并在运行前**断言基线 `fail === 0`**，基线非绿则直接报错退出、不得给出任何 KILLED 判定。
  2. 判定必须使用**相对基线的失败数增量**（`fail_after > fail_baseline`），而不是 `fail > 0`。
  3. 重测两项存活项，并把真实数字写回台账。

### H-2（高）F-2 的新测试是同义反复：确认框选择器失效，实际勾的是「自动刷新」

- **文件与行**：`plugin/dsh-agent-team/test/task-acceptance-reason.test.js:238`（选择器）、`:227-246`（F-2 测试本体）；根因在 `:110` 的 `text: () => text(tree)`
- **问题**：
  1. harness 暴露的 `h.text` 签名是 `() => text(tree)`，**忽略实参**。`h.text(n.parent)` 因此返回整棵树文本，而非该复选框所在标签的文本。
  2. `flatten`（`:90`）不挂 `parent`，`n.parent` 为 `undefined`；而整棵树文本恒含「我已核对交付原文」（抽屉打开时），故谓词**恒真**。
  3. 抽屉内有两个复选框，实测谓词选中 `cb[0]` = **「自动刷新」**（`checked=true`），而非 `cb[1]` = 「我已核对交付原文与独立审核，确认记录本次选择」。
  4. 后果：勾选后 `form.acceptanceConfirm` **仍为假**，按钮实为 `!form.acceptanceConfirm` 禁用。测试注释所称「确认已给出、只剩项目级故障」**与实际相反**。
  5. 后果：`|| !!acceptanceError` 被移除时该测试**依然通过**（实测 `pass=16 fail=0`）。把选择器改对后同一变异立刻被杀死（`pass=15 fail=1`），且修正后的测试对干净源码仍通过（`pass=16 fail=0`）。**证明该变异不是等价变异，是真实缺口 + 假测试。**
- **必要修复**：
  1. 修正选择器，精确锁定「我已核对交付原文与独立审核」那个标签内的复选框（例如按 `label` 元素文本匹配后再取其 `input`）。
  2. **同时修 harness 的 `text` 语义**：把 `text` 改成接受节点参数（`text: node => text(node)`），否则任何 `h.text(x)` 调用都无法表达「x 的文本」这一意图，文件中其余 `h.text(...)` 用法也一并失效。
  3. 修正后重跑变异 #2，必须出现 KILLED。
  4. 补一条断言：勾选后确认框的 `checked` 为 `true`（防止再次退化成「勾了别的框」）。

### H-3（中）台账的变异数字全部在缺环境变量的基线上测得

- **文件与行**：`projects/workbench-acceptance/artifacts/implementation.md:298-312`、`:340-347`
- **问题**：台账表格中 11 个失败条数（6/24/4/5/5/5/4/6/5/4/14）逐一等于「正确环境实测值 + 4」，即**全部含 4 条环境性失败**。台账「11 个可观察结果全部被杀死」「最终 11 个可观察结果全部被杀死」的表述**与实测不符**（真实为 9/11）。
- **必要修复**：在修复 H-1 的脚本后重跑，把**真实**失败条数写回台账，并显式记录两项存活的判定结论与原因。

### M-1（中，服务端缺闸门）写路由没有「验收状态必须已知」的服务端闸门

- **文件与行**：`plugin/dsh-agent-team/src/index.js:278-293`
- **问题**：写路由仅有「任务存在」「产物可读」「指纹匹配」三道门。真实后端实测：健康账本 + 正确 `submissionKey` 下，`POST task-acceptance` 返回 **HTTP 200** 并写下验收收据（账本新增 1 条记录）。**当验收状态未知（`userAcceptance` 为 `null` 或缺失）时，服务端不会拒绝。** 唯一防线是客户端 `src/client.js:1643` 的 `|| !task.userAcceptance`，而 H-2/H-1 已证明该防线当前**没有任何测试在守**。
- **必要修复**：在写路由加服务端闸门——若该任务在当前快照中的 `userAcceptance` 为 `null`/缺失（即投影未能建立），返回 409（如「验收状态未知，请刷新后重试」），并补一条真实路由测试。
- **说明**：本项**并非本轮引入**（第二轮即如此），但本轮把客户端防线称为「第二道防线」并新增了 11 项变异宣称覆盖它，实际未覆盖。作为遗留项一并记入。

### L-1（低）缺失形状（`userAcceptance` 字段不存在）仅靠客户端自身信号排不掉

- **文件与行**：`plugin/dsh-agent-team/src/client.js:1586-1587`
- **问题**：`unprojected` 用严格 `=== null`，不排除「字段缺失」；而 L1587 第三项 `task.review?.approved && !task.userAcceptance?.latest` 在字段缺失时恰好为真。实测：缺失形状 + 无项目级错误 → 横幅显示「待你决定：1 项 T-1（审核已通过）」，**与原 F-1 的自相矛盾文本完全相同**。
- **现状说明**：当前后端不再产生缺失形状（2.3 已实测），故**目前不可达**；但 `src/index.js` 的 catch 分支正是靠「显式写 `null`」才避免这一形状，一旦该写入被移除且 `acceptanceError` 同时缺失，缺陷即刻复现（2.9 的组合变异已在真实后端复现出「待你决定：1 项 T-1 Audit（审核已通过）」）。
- **必要修复**：把 `unprojected` 放宽为「`userAcceptance` 不是对象」，例如 `task=>!task.userAcceptance || typeof task.userAcceptance!=='object'`；并补一条「字段缺失 + 无项目级错误」的测试（当前测试文件 L191 只覆盖了 `null` 形状，**缺失形状从未被单独测过**）。

### L-2（低）测试替身的 `h.text` 忽略实参，是一个可复用的陷阱

- **文件与行**：`plugin/dsh-agent-team/test/task-acceptance-reason.test.js:110`
- **问题**：`text: () => text(tree)`。凡是写成 `h.text(someNode)` 的地方（本次即 H-2 的元凶），拿到的都是整棵树文本，谓词恒真。**这不是单点笔误，而是替身 API 的语义缺陷**，同类误用在其它新增测试中可能再次静默通过。
- **必要修复**：改为 `text: node => text(node)`，并复核本文件及同批测试中所有 `h.text(...)` 调用点。

### 继承自第二轮、本轮未回归的项（不计为本轮缺陷）

- **F-5（标签措辞）**：「（审核已通过）」在用户验收语境下不准确。**实现.md 已明确记录为未决项并说明理由**，处理得当。若需处理，注意 `decisionRank`/`decisionLabel`/一致性测试三者联动。
- **F-6（打包无守卫）**：`.tgz` 与源码无自动化一致性守卫。**实现.md 已明确记录为未决项**，处理得当。
- **S-2/S-5 等其余第二轮建议**：本轮未涉及，未回归。

---

## 四、明确无法验证的事项

1. **真实浏览器渲染效果**：本会话无浏览器控制工具。所有界面结论均来自 React 元素/钩子替身（无真实 React、无 DOM、无布局、无 a11y、无真实宿主）。CSS/视觉/键盘可达性**未验证**。
2. **真实 GUI 端到端**：未安装、未重启、未部署。当前 `http://127.0.0.1:43129` 仍运行 0.5.6 候选。候选包的实际安装后行为**未验证**。
3. **真实 React 下的状态时序**：替身把 `useState` 简化为「按调用顺序索引的槽位」，与 React 的批处理/重渲染时序不同。`form.acceptanceConfirm` 在**真实 React** 下由确认框勾选后是否与 H-2 的结论一致——H-2 依据的是替身实测，且替身的 `form` 槽写入路径与源码一致；但**真实 React 下的渲染轮次**未验证。
4. **`node --test` 默认发现模式下的 `test/helpers/p0-process.js` 失败**：已确认是基线提交 `f2114db` 引入的子进程助手被误当测试，非本轮引入；其**是否应当**被修（如改名为 `.mjs` 或移出 `test/`）属基线遗留，**未处置**。
5. **并发执行者文件**（`src/project-identity.js`、`src/relation-store.js`、`src/legacy-adapters.js`）：按边界要求未审查、未触碰。它们不在包内，也不在已发布入口的 import 链上（实现.md L161 的说法我**未独立复核**——只验证了包内确实不含这三个文件）。
6. **`.tgz` 与工作区一致性守卫**（F-6）：本轮仅做了一次性人工比对（26/26 一致），未验证任何自动化守卫。
7. **其他平台/语言/时区下的表现**：未测。
8. **性能**（大项目快照、大量任务、频繁刷新）：未测。

---

## 五、边界声明

**本次复审期间改动过的仓库文件：仅 1 个 —— 本报告**
`projects/workbench-acceptance/reports/WB-ACCEPT-003-review.md`

**未改动**（复审全程只读）：`plugin/dsh-agent-team/src/**`、`lib/**`、`test/**`、`scripts/**`、`.tgz`、`projects/workbench-acceptance/artifacts/implementation.md`、`projects/workbench-v10/**`、`.agent-teams/**`。

**临时污染已全部清理并逐项验证**：
- 所有变异/探针脚本位于 `%TEMP%\wbacc3\`，**从未写入仓库**。
- 变异施加前后均以 SHA-256 比对，**逐字节还原**，三个冻结哈希始终不变。
- 探针遗留的 `projects/probe*`、`projects/acc9*` 目录**已删除**。
- 探针写入 `.agent-team-manager/management.json` 的验收记录**已删除**，该文件已还原为复审前状态（仅剩仓库自身路由测试留下的 `accept-probe-306832-*` 一条）。

**最终 SHA-256（复审结束时实测，与冻结声明一致）：**

| 文件 | SHA-256 |
|---|---|
| `plugin/dsh-agent-team/src/client.js` | `C731F4F68454CA666C1B3A8D47C34F86DD40952403B92D6E281FDE123BC66E57` |
| `plugin/dsh-agent-team/src/index.js` | `A9029F7BC871CF63CBE64785473D3BF6C601816E67AF6B9C6B2ECB14C2330B7A` |
| `plugin/dsh-agent-team/lib/client.js` | `793D8D17B8F7126C389C65541DA51F24C49F12400D997CD6E0BBDD4D62DCC7AB` |
| `plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz` | `146E2BF6DFC67F73EC25899FBF38EA94D6F38FBE7E093BC54D1AA4B8A8D892EE` |

**复审基线声明**：本次复审的最终一轮在源码冻结**之后**开始；上述哈希为冻结值，且在全部变异运行结束后复测仍完全一致。

---

## 六、复审建议的下一步（按优先级）

1. 修 H-2 的选择器 **与** 测试替身的 `h.text` 语义（L-2），确认变异 #2 被杀死。
2. 修 H-1 的变异脚本：设环境变量、断言基线全绿、用失败数**增量**判定；重跑并把真实数字写回台账（同时消除 H-3）。
3. 修 H-1 中暴露的变异 #9：为写路由加服务端「验收状态必须已知」闸门（M-1），并补真实路由测试。
4. 按 L-1 放宽 `unprojected` 并补「字段缺失」形状的测试。
5. 处理 F-5 / F-6 两个已记录的未决项（可另行排期）。

> 复审者立场：本轮**不批准**。F-1 的核心机理已真实修好，后端原子提交、抽屉告警、原因原文双路送达、`busy` 前移、项目级作用域抑制均**经真实后端与实测验证通过**；但本轮**用来证明这些修复的那套方法**（变异电量 + 判别力宣称）本身是失效的，且新增的 F-2 测试是一个**会永远通过的空测试**。在这两点修好之前，本轮声称的「11/11 KILLED」不足以支撑通过。
