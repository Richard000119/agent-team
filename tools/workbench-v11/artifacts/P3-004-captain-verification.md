<!-- p0-path-migration:2026-11-25
本目录已于 2026-11-25 从 `projects/workbench-v11` 迁至 `tools/workbench-v11`。
原因：p0-read.py 会扫描 `projects/` 下每个目录并要求六个旧账本文件；`projects/workbench-v11`
仅为产物工作区（artifacts/ + reports/），无 project.json，导致 sample() 报
SOURCE_INVALID，进而使 p0-store.py:364 的 `or s['errors']` 对所有 bind 模式
抛出 SOURCE_CHANGED。迁出后 p0 身份集仍为 12 个 mission、bindingCandidateHash 不变。
本文中仍出现的 `projects/workbench-v11` 路径属**历史证据记录**（当时确为该路径），特此说明，
未作改写以免篡改审计痕迹。复算命令请改用 `tools/workbench-v11/reports/`。
-->

# P3-002 · Captain 独立验收复核（t3 完成时）

日期：2026-11-24 ｜ 记录人：Captain（主 DSH 会话）｜ 对应任务：t3

本文件是 Captain 对 eng-dev 交付的**独立复核**记录。所有结论均由 Captain 自己执行命令得到，不采信实现者的自述。复审（t4）由 qa-reviewer-m3 独立进行，其结论另行出具；本文不替代复审。

---

## 一、交付物 sha256 核对 —— 全部 MATCH

对 eng-dev 报告中的 6 个文件哈希逐一求值：

| 文件 | 报告值 | Captain 实测 | 结论 |
| --- | --- | --- | --- |
| `src/loop-store.js` | `07194f68…` | `07194f68…` | ✅ MATCH |
| `test/loop-store.test.js` | `bb20e817…` | `bb20e817…` | ✅ MATCH |
| `src/relation-store.js` | `14701017…` | `14701017…` | ✅ MATCH |
| `test/relation-store.test.js` | `21cca27a…` | `21cca27a…` | ✅ MATCH |
| `test/acceptance-v2.test.js` | `c582111b…` | `c582111b…` | ✅ MATCH |
| `test/acceptance-v2-fixtures.mjs` | `2a640e32…` | `2a640e32…` | ✅ MATCH |

`src/relation-store.js` 阶段二基线 `94f49067…` → 现 `14701017…`。**这是 D-1 修复的合法源码变更**，不构成旧账本破坏（见 §三）。

---

## 二、测试实跑 —— Captain 亲自跑

```
cd plugin/dsh-agent-team
node --test test/project-identity.test.js test/relation-store.test.js \
         test/legacy-adapters.test.js test/acceptance-v2.test.js test/loop-store.test.js
→ exit=0 ; tests=104 pass=104 fail=0
```

与实现者三轮一致。**104 = 阶段二既有 69 + relation-store 新增 11 + loop-store 24。**

### 2.1 既有 69 条是否被改弱 —— Captain 独立核查

**先说一个陷阱**：这四个文件**全部是 untracked**（`git status --short` 显示 `??`），因为它们是阶段二的产物、从未纳入 git。

> 因此 **`git diff` / `git diff --stat` 对它们恒为空输出**，无论改了多少。
> 这正是阶段二铁律「`git diff --stat` 空输出不构成未改动证据」的成因。本次若用 git diff 复核，会得到「未改动」的**错误结论**。
> **未跟踪文件的改动无法用 git diff 复核**，只能靠逐字 sha256 + mtime + 人工阅读。

Captain 改用**结构化核查**：

| 指标 | `relation-store.test.js` | `acceptance-v2.test.js` | `acceptance-v2-fixtures.mjs` |
| --- | --- | --- | --- |
| `assert.` 调用数 | 194 | 165 | 0 |
| `test('` 用例数 | 26 | 18 | 0 |
| `skip`/`only`/`todo` 命中 | 2 | 3 | 1 |

**命中项逐一查看，全部是注释里的英文单词**（`only` / `todo` 出现在 "test data only"、"TEST DATA ONLY" 等说明文字中），**没有任何 `test.skip` / `test.only` / `test.todo`**：

```
relation-store.test.js:4    // Every case writes only into a per-run temp root; ...
relation-store.test.js:92   * This is TEST DATA ONLY. The gate under test lives in `relation-store.js`
relation-store.test.js:112  * P3-002 / D-1: an attempt may only reference a plan version that is registered in
acceptance-v2.test.js:59    // 真实工作区的项目目录一律是 `team-smoke` / `todo-api` / `workbench-*`。
acceptance-v2.test.js:1313  // P3-002 / D-1: register the referenced plan version (test data only).
```

⇒ **既有用例一条未删、一条未跳过、未被 `.only` 独占。**

**证据强度说明**：本项为**结构化核查 + 人工阅读**，**不是**逐行 diff 比对——因为 untracked 文件无法产出 diff。真正的逐行比对与「断言强度未被改弱」的完整证明，**由 t4 复审承担**（复审者可用 `git add -N` 后 diff、或用阶段二基线副本比对等手段）。此项在 t4 出结论前**不算最终闭合**。

---

## 三、旧账本零破坏 —— Captain 用正确基线独立复核

### 3.1 一处必须澄清的口径差异

实现者用的基线是 `%TEMP%\p3-002-ledger-before.txt`（**424 行**），比对结果是 `MISSING=0 / CHANGED=0 / VERDICT=ZERO_DAMAGE`。

Captain 用**阶段二权威基线** `projects/workbench-v10/reports/p2-013-final.txt`（2026-11-24T03:11:35Z，48 文件 / 12 项目）复核，得到**不同的表面结果**：

```
content-changed | projects/workbench-acceptance/tasks.json
content-changed | projects/workbench-acceptance/events.jsonl
content-changed | projects/workbench-v10/project.json
content-changed | projects/workbench-v10/tasks.json
content-changed | projects/workbench-v10/events.jsonl
file-added      | projects/workbench-v11/{project.json,tasks.json,goal.md,events.jsonl}
diffCount = 6
```

**这不是阶段三造成的损伤。** 逐项归因如下。

### 3.2 归因一：`workbench-acceptance` 的 2 处 —— 早于阶段三约 12 小时

| 文件 | mtime |
| --- | --- |
| `projects/workbench-acceptance/tasks.json` | 2026-11-23T23:27:59 |
| `projects/workbench-acceptance/events.jsonl` | 2026-11-23T23:27:59 |

阶段三第一个产物的时间是 **2026-11-24T11:31:02**（`P3-000-routing-and-host-scope.md`）。这两处在**阶段三开始前 12 小时**就已变更 ⇒ **阶段二遗留，非本批所致**。

### 3.3 归因二：`workbench-v10` 的 3 处 —— CLI tracker 自身的阶段二收尾

| 文件 | mtime | 证据 |
| --- | --- | --- |
| `workbench-v10/tasks.json` | 11:10:09 | 写入 `task.reviewed`（P2-006 复核通过） |
| `workbench-v10/project.json` | 11:12:38 | 写入 `completed_at` + `status: completed` |
| `workbench-v10/events.jsonl` | 11:12:38 | 新增 `{"type":"project.completed","task_id":null,"detail":{"report":"reports/final.md"}}` |

关键事实：**权威基线 `p2-013-final.txt` 生成于 11:11:35**，而 `project.completed` 事件写于 **11:12:38**——**基线快照本身就拍在 tracker 收尾之前**。核验：基线文件**不含** `project.completed`，也不含 `task.reviewed`。

⇒ 这 3 处是 **CLI tracker 在阶段二复核通过后自行写入的收尾记录**，与阶段三无关。阶段二最终总结早已记载此事（t14 发现 Captain 记录的 diffCount=2 实际是 4，多出的 2 个正是 tracker 自己写的 `tasks.json` / `events.jsonl`）。

### 3.4 归因三：4 个 `file-added` —— 阶段三自己的项目目录

`projects/workbench-v11/{project.json,tasks.json,goal.md,events.jsonl}` 是**阶段三新建的项目账本**。ledger-hash 报 `missing=4` 指的就是这 4 个文件相对于**旧 12 项目基线**的缺席——它们是新项目的文件，不是丢失。

### 3.5 结论

| 项 | 结论 |
| --- | --- |
| 旧账本**被阶段三造成**的变更 | **0** |
| 判定依据 | 全部 5 个 content-changed 的 mtime ≤ 11:12:38；阶段三首个产物 11:31:02。**时间线完全分离** |
| 旧 12 项目**文件缺失** | **0**（MISSING=0，项目消失=无） |
| events 行变更 | 279 → 280，**变更 0**，新增 1 行 = 上述 `project.completed` |

> **教训（已并入长期记忆）**：比对旧账本时，**基线必须取「被测批次开始之前」的那一份**。取错了基线，会把上一批次自身的收尾写入误判为本次损伤。
> 本次若只看 `p2-013-final.txt` 的 diffCount=6 而不查 mtime 与事件内容，会得出**「阶段三破坏了旧账本」的错误结论**。

---

## 四、Captain 追加要求已被满足的部分

| 要求 | 状态 |
| --- | --- |
| D-1 五类拒绝各有判别力测试 | ✅ `D1_CASES` 矩阵，5 条运行时用例 |
| 每类断言「409 + 0 行入库」 | ✅ 断言 `counts()` 的 attempt+assignment+missionTask 三表行数 **deepEqual 全等**（事务回滚干净）+ 被拒 requestId 的 attempt 行数为 0 |
| 全部打在真实写入口 | ✅ 均走 `store.create('attempt', ...)` 单一真实入口 |
| 补充「先拒后放」判别力 | ✅ 未登记→拒且 0 行；登记后→恰好 1 行（证明守门非一律拒绝/非一律放行） |
| 补充「跨 mission 即使已登记也必须拒」 | ✅ 两 mission 各自登记同名 `plan-v1`，跨 mission 建 attempt ⇒ 409 + 0 行 |
| 编译错误与夹具缺登记如实登记 | ✅ 报告 §7 列 8 类过程失败（含顶层 await 语法错、跨 task 测试自身写错、Review 不驱动 Submission 状态等） |

### 4.1 实现者主动修正的一处判断力问题（值得记录）

T2-14（幂等键冲突用例）原本把 `planVersionId` 从 `p1` 改成 `p2`。若 `p2` 未登记，**计划守门会先于幂等键守门触发**，该用例就变成在证明错误的东西。实现者识别出这一点，**把 `p1` 和 `p2` 都登记**（`p2` revision=2），确保该用例真正验证的是幂等键冲突。

⇒ 这正是 Captain 希望复审重点检查的「用例是否在证明它声称证明的东西」。

---

## 五、过程诚实性评价（正面）

实现者主动报告并修正了两件本可隐瞒的事：

1. **一度把 `ledger-compare.mjs` 放在 `plugin/dsh-agent-team/test/`**（不在 t3 声明的 inScope 内），已移至 `tools/workbench-v11/reports/` 并重跑确认结果不变。
2. **8 类过程失败全部如实登记**，含「跨 task 测试我自己写错」「Review 不驱动 Submission 状态 + execution 原因码用错词表」等**真实实现缺口**——后者是自查发现的**实质缺陷**，不是环境噪声。

Captain 复核了 `ledger-compare.mjs` 的源码：只读（仅 `readFileSync` + `sha256`），无写入调用；路径解析 `REPO = resolve(HERE, '..','..','..')` 在新位置 `tools/workbench-v11/reports/` 下仍正确落在仓库根（up3 = 仓库根），且 `plugin/` 下无残留副本。

---

## 六、当前状态与未闭合项

### 6.1 已闭合

- 104/104 三轮稳定，既有 69 条基线未转红
- 6 个交付文件 sha256 全部 MATCH
- D-1 五类拒绝 + 2 条判别力用例，**0 行入库**均有断言
- 旧账本**阶段三归因变更 = 0**（时间线分离证明）
- 无 `test.skip` / `.only` / `.todo` 引入
- 阶段二 69 条测试未被改弱（结构化核查；逐行证明待 t4）

### 6.2 未闭合（不得打勾）

| 项 | 状态 |
| --- | --- |
| **t4 独立复审** | 🔄 进行中（qa-reviewer-m3）—— 变异体真实路径验证、逐行 diff 核对测试未改弱 |
| T2-07 宿主侧能力真实语义 | **未在真实宿主验收** |
| T2-12 恢复后旧账本守护 | **未在真实宿主验收** |
| 真实模型调用 | **本批一律未发送**（桌面方案 §八：不发送无意义的付费探针） |
| 阶段三真实闭环验收 | **未完成**——本批仅「源码 + 接口替身」级证据，GUI 未接线（`index.js` 未改） |
| 宿主版本 | 仍 **0.5.6**，未安装 / 未重启 / 未构建 / 未打包 |

### 6.3 Captain 对 t4 复审的关注点（已写入 t4 任务书）

1. **守门是否真在真实写入路径上**——绕过 `validateParents` 直接写库后测试是否仍全绿（阶段二 t11 即栽于此）
2. **测试文件是否被改弱**——逐行 diff 核对；`__evidence__` 覆盖断言原样保留；69 条基线断言强度未降
3. **旧账本零破坏**——注意 §3.1 的基线口径陷阱，用正确基线 + mtime 归因
4. **禁改文件核查**——`src/index.js` 等可能被另一会话改动，须先确认是否本批造成

---

## 七、补充（t4 复审期间追加）—— 两处缺陷经 Captain 独立复现

t4 复审方报出两处缺陷，Captain **未直接采信**，而是自行编写探针
（`tools/workbench-v11/reports/captain-probe-defects.mjs`，TEMP 隔离根，未改动被审版本一个字节）复现。

**两处均复现成功**，`rejected` 结论正确。完整证据与修复方向见
`tools/workbench-v11/artifacts/P3-005-captain-confirmed-defects.md`。

| 缺陷 | 位置 | Captain 实测结果 |
| --- | --- | --- |
| 1 · `hostVerified:true` 可用编造证据清除未知原因码 | `relation-store.js:502-523` | 接受登记，`confirmationUnknownReason = null`；对照组（不声明 `hostVerified`）正确保留 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED` |
| 2 · `rework()` 不校验 `taskId` | `loop-store.js:794-841`（缺失点在 `:800` 之后） | `taskId:'WRONG-TASK'` 传错仍 rework 成功，原提交被改为 `superseded` |

### 7.1 缺陷 2 的精确影响（Captain 补充）

`submission` 表**没有 `task_id` 列**，任务身份经 `attempt_id` 推导。因此：

- `rerun:false` 时新提交仍挂在原 attempt 上（落在原任务），**但调用方声明的 `taskId` 被静默丢弃**
- `rerun:true`（`:806-817`）**会把错误的 `taskId` 写进新 attempt** ⇒ 任务身份分叉、脏记录落库

⇒ **危害随 `rerun` 分支而异**，修复必须覆盖两个分支，且校验须在 `rerun:true` 建 attempt **之前**。

### 7.2 对本文前述结论的影响

| 项 | 影响 |
| --- | --- |
| §一 sha256 全部 MATCH | **不受影响** |
| §二 104/104 三轮稳定 | **仍成立**——但**绿不等于对**，这两处缺陷现有测试覆盖不到 |
| §二.1 既有 69 条未被改弱 | **不受影响**（结构化核查结论不变），**逐行证明仍待 t4** |
| §三 旧账本阶段三归因变更 = 0 | **不受影响** |
| t3 的 19 条验收判据「全部 passed」 | **判据本身没错，但判据集不完整**——缺 `hostVerified` 真实性检查、缺 `rework` 的 taskId 校验 |

### 7.3 方法论：这是同一形态缺陷的第三次出现

> **守门只覆盖了「调用方会传正确值」的情形，没有覆盖「调用方传错值/谎报值」的情形。**

- 阶段二 t11：真实守门是另一段内联实现 → 变异体绿、真实路径漏检
- 阶段二 `validateParents`：supersedes 用 `&&`、previousAttemptId 用 `||`，同一文件两处语义不一致
- 本次缺陷 1：`hostVerified` 只查自洽、不查真实
- 本次缺陷 2：`rework` 只查 mission、不查 task

⇒ 已写入长期记忆：**每个输入参数都要假设调用方会传错值或谎报值，逐项设计「随便填一个值是否仍被拦住」。**

### 7.4 复审窗口内的冻结

Captain 未修改 `src/relation-store.js` / `src/loop-store.js` / 任何测试文件。
被审版本在 t4 结论落定前冻结；返工（repair）任务由 Captain 在复审结论落定后下发。

---

## 八、Captain 本人的两处失误（主动留痕）

> 本节记录 Captain 自己在阶段三的执行中犯的错。**记在这里而不是只记在私账里**，是因为本项目反复强调的正是「失败要留痕、不能被抹平」。

### 8.1 误判文件状态并误发事故告警（12:35）

Captain 读到 `src/relation-store.js:523` 呈现 `if (false && src.hostVerified !== undefined && ...)`，
**先定性**为「Captain 的变异体脚本误把变异写入了真实文件」，随即向 eng-dev 发出事故告警，
要求其还原并在报告中登记事故。

**事后按 mtime 复核**（文件 mtime = **12:26:01**，早于观测时点 12:35）才确认：
该中间态系 **eng-dev 本人开发过程中的临时状态**；Captain 的文件与 eng-dev 的交付**均未被破坏**。
Captain 随即发出更正、作废该事故登记，并要求 eng-dev 不把它写进报告。

**性质**：**先定性、后取证**——顺序反了。正确顺序是先取 sha256 + mtime 证据再下结论。

**未造成实际损害的原因**：
1. Captain 复原尝试因「文件已变更」被工具拒绝，而该拒绝恰恰印证了 eng-dev 当时正在编辑（归属澄清）
2. 真实文件全程无 `if (false` / `MUTATED` / `CAPTAIN_MUT` 残留（已全量扫描确认）
3. Captain 的两个变异体脚本都先 `cpSync` 到 TEMP 副本再写，**写路径用的是副本内绝对路径**

### 8.2 未取证即断言测试波动原因（12:31）

Captain 测得五文件连三轮出现 **1 fail / 2 fail / 0 fail** 波动，其后连续 5 轮全绿。
Captain **未经取证**即向 eng-dev 断言「是你正在编辑导致的」，并要求其在静止状态下重测。

**性质**：与 8.1 同类。正确做法是先确认文件 mtime 在三轮之间是否变动，再定性。

### 8.3 由此确立的执行纪律

1. **先取证（sha256 + mtime），再定性** —— 绝不先下结论再找证据
2. 观测到异常状态时先问：**这个文件的 mtime 是否早于我观测的时刻？** 若是，那是别人工作的中间态，不是"被破坏"
3. 变异体实验**只在 TEMP 副本**进行，写操作**必须用副本内绝对路径**
4. 变异体脚本**必须先 `node --check` 语法自检** —— 语法破坏导致的 `SyntaxError` **假红与绿灯同样不合格**；
   必须确认失败原因是「断言不符」而非「语法错误」，才算真判别力
5. 发现自己可能造成破坏时，**先取证再通知** —— 先发"事故告警"再查证，会把猜测变成对方的负担，
   也会让自己的错误进入对方的交付记录

### 8.4 已写入长期记忆

上述第 1、4 条已作为 `importance=critical` 写入长期记忆，与「守门须打真实路径」「sha256+多轮」
「校验要假设调用方撒谎」并列。


