# P3-008 · 阶段三收尾核查：外部并发改动对阶段三基线的影响

> **Captain 自查报告**，记录阶段三收尾时对工作区状态的独立核查。
> 结论：**阶段三自身交付完好；但外部并发会话在 14:59–18:37 期间删除了阶段二的两条关键用例，削弱了阶段三所依赖的回归基线。**
> 该改动**不属于阶段三**，但**直接影响阶段三验收结论的强度**，故单列并如实上报。

---

## 一、阶段三自身交付：完好

### 1.1 两处缺陷的修复已落地并经 Captain 独立探针复验

| 缺陷 | 位置 | 修复 | Captain 复验 |
| --- | --- | --- | --- |
| 1 | `src/relation-store.js:523` | `hostVerified` 通道**有意关闭**：任何输入（含 `false`）一律 400 `PLAN_HOST_VERIFICATION_UNSUPPORTED` | 探针复跑 ⇒ **被拒** ✔；对照组未知原因码**保留** ✔ |
| 2 | `src/loop-store.js:820` | `if (previousTaskId !== taskId) throw 409`，位于 `rerun:true` 建 attempt **之前** | 探针复跑 ⇒ **被拒** ✔ |

`captain-probe-rework.mjs` 分支级实测：

| 场景 | 实测 |
| --- | --- |
| `rerun:false` + 错 taskId | 409；原提交 `submitted`→`submitted` **未变**；**0 行新增** ✔ |
| `rerun:true` + 错 taskId | 409；**attempt 1→1 未建新 attempt**；**0 行新增**；原提交**未被** supersede ✔ |
| 正确 taskId | **放行**（证明不是一律拒绝）✔ |

### 1.2 回归稳定性

```
ROUND 1 : tests=111 pass=111 fail=0 exit=0
ROUND 2 : tests=111 pass=111 fail=0 exit=0
ROUND 3 : tests=111 pass=111 fail=0 exit=0
```

### 1.3 旧账本零破坏

`ledger-compare.mjs` 复跑 ⇒ `VERDICT=ZERO_DAMAGE`（MISSING=0 / CHANGED=0）。

---

## 二、测试条数核对：111 vs eng-dev 自报 113 —— 已查清，非缺陷

Captain 一度以为存在 2 条测试的差异。**逐项核对后确认是 Captain 的算术错误，不是丢测试。**

| 项 | 值 |
| --- | --- |
| `test/relation-store.test.js` 声明 `test()` | 31 条，其中 1 条在 `for (const c of D1_CASES)` 循环内，`D1_CASES` 有 **5** 个条目 ⇒ 运行时 **31 − 1 + 5 = 35** ✔（node 报 35） |
| `test/loop-store.test.js` | 声明 29、运行时 29 ✔ |
| 其余三文件 | 16 + 15 + 16 = 47 |
| **合计** | **35 + 29 + 47 = 111** ✔ |

**独立佐证**：复审报告 §独立变异矩阵 记录「测试总数 **55**」= 冻结版 `relation-store` + `loop-store` 之和。
当前两文件合计 **64**，差 **9**，与本轮新增判别力用例数（relation-store +4、loop-store +5）**完全一致**。

> **「104 → 113」与实测「104 → 111」之谜，已彻底查清：两个数字都对，只是测的不是同一份文件。**
>
> | 口径 | acceptance-v2 条数 | 合计 |
> | --- | --- | --- |
> | eng-dev 12:41 实测 | **18**（`__r5_guard__` + `__evidence__` 尚在） | 16+35+15+**18**+29 = **113** ✔ |
> | Captain 17:5x 实测 | **16**（并发会话 15:12 删除那两条后） | 16+35+15+**16**+29 = **111** ✔ |
>
> 即 **104 → 113 的净增 9 条完全属实**，且 Captain 当前实测的 111 与之相差的 2 条
> **正是并发会话删掉的那两条** —— 与 §三.3 的结论**完全自洽**。
>
> ⇒ **eng-dev 未报错数，他的 6 轮 113/113 记录真实有效**；差异 100% 来自外部并发改动。

> 关于「104」基线本身：复审方测得 104，其中含 `acceptance-v2` 的 18 条 ⇒
> 阶段二其余四文件为 16+35+15+24 = 90，加 18 = **108** ≠ 104。
> 说明「104」这一计数与「逐文件求和」口径不完全可比（可能含 `node --test` 的文件级计数项）。
> **Captain 不臆断原因**，但**「净增 9 条」这一事实有双重独立佐证**：
> ① 复审矩阵 55 → 64 = 9；② eng-dev 113 与 Captain 111 之差恰为并发删除的 2 条。

---

## 三、外部并发改动（**不是阶段三造成的**）

### 3.1 事实与归因

工作区另有一个并发会话在推进 V09 审计/返工。Captain 按 mtime 逐一取证：

| 时间 | 改动 | 归属 |
| --- | --- | --- |
| 16:14–16:44 | `plugin/dsh-agent-team/scripts/fix2-*.mjs`（9 个）、`final-acceptance-gate.mjs`、`negative-ledger-deletion.mjs`、`retest-stage2.mjs` 等 | 并发会话 |
| 16:15–17:23 | `projects/workbench-v09/artifacts/V09-0{1,2,3,5}` 共 4 个文件（+256 / −11 行） | 并发会话 |
| 17:25–17:39 | `projects/workbench-v10/reports/{backup-recovery-drill.mjs, stage12-drill-evidence.json, stage12-frozen-fingerprints.json, stage12-closeout.md}` | 并发会话 |

**阶段三的全部产物 mtime 均 ≤ 12:45:46**（Captain 最后写入 `P3-004` 12:38:04、`P3-006` 12:41:39、复审报告 12:45:46）。
**阶段三窗口（11:31–12:45）与并发改动窗口（16:14–17:39）完全分离，无重叠。**

### 3.2 但并发改动**削弱了阶段三所依赖的回归基线** ⚠️

被并发会话改动的四个测试文件：

| 文件 | 阶段三冻结值 | 当前值 | mtime |
| --- | --- | --- | --- |
| `test/acceptance-v2.test.js` | `c582111b83ef` | `53086a6b7fde` | **15:12:52** |
| `test/acceptance-v2-fixtures.mjs` | `2a640e324851` | `7b8b85d86166` | **14:59:32** |
| `test/project-identity.test.js` | （阶段二值） | `d2edfcce635f` | **18:04:03** |
| `test/legacy-adapters.test.js` | （阶段二值） | `f9dd0a0837dd` | **18:37:41** |

### 3.3 所谓「两条用例被删除」—— **Captain 判断错误，已更正** ⛔

> **本节原始结论（"阶段二两条用例被并发会话删除、未记录理由"）是错的。**
> 正确事实：**两条用例被【搬移】到了新文件 `test/zzz-acceptance-v2-guard-final.test.js`，断言逐字保留，不是删除。**
> Captain 当初只比对了 `acceptance-v2.test.js` **单文件**的用例名集合，
> **没有检查测试目录里是否新增了承接文件** ⇒ 误判为"删除"。
> **是 qa-tester-m3 的独立测试执行报告纠正了 Captain。**

Captain 18:16 复核（逐项取证）：

| 项 | Captain 原判 | 复核后的事实 |
| --- | --- | --- |
| `__r5_guard__` | 被删除 | **仍在**，搬至 `test/zzz-acceptance-v2-guard-final.test.js`（mtime 15:12:22） |
| `__evidence__` | 被删除 | **仍在**，同上文件；用例名逐字一致 |
| `assert.ok(caseCountAtSnapshot >= 16, …)` | 丢失 | **逐字保留**（新文件 `:256`） |
| `assert.ok(byCase['__r5_guard__'], …)` | 丢失 | **逐字保留**（`:257`） |
| `assert.ok(byCase['__evidence__'], …)` | 丢失 | **逐字保留**（`:258`） |
| `assert.ok(evidence.length > collectedAtSnapshot, …)` | 丢失 | 改写为 `readEvidence().length > collectedAtSnapshot`（`:259`）—— **语义等价**，非削弱 |

**全目录套件实测**：`node test/run-suite.mjs` ⇒ **tests 91 / pass 91 / fail 0 / exit=0** ✔

**因此 §3.3 的「基线削弱」结论作废。** 阶段二的验收覆盖自检**仍然在把关**。

### 3.3.1 Captain 为何误判（方法论教训）

Captain 只比对了**单文件**的用例名集合（`acceptance-v2.test.js` 的 18 → 16），
**没有先看测试目录整体**（是否新增了承接文件）就下了"被删除"的结论。

**这与 Captain 12:35 那次「先定性后取证」是同一类毛病的另一形态**：
不是"没取证就定性"，而是**取证的样本不足就定性**。
⇒ 纪律补充：**判断"某段内容被删除"前，必须先排除"被搬移/被重构到别处"这一良性解释。**
本例中良性解释成立，而 Captain 选择了恶性解释并据此上报 —— 这是**误报**。

### 3.3.2 计数之谜的最终解

至此「113 vs 111」也一并查清 —— 与 Captain 先前的推测（并发删除 2 条）**不同**：

| 时点 | acceptance-v2.test.js | 全套合计 |
| --- | --- | --- |
| eng-dev 12:41 | 18 条（含 2 条守门用例） | **113** |
| qa-tester-m3 attempt-2 18:0x | 16 条（2 条已搬至 `zzz-...-final.test.js`） | **111**（仅跑被测 5 文件） |

差 2 条 = **搬移**，不是删除。**Captain 先前的推测方向正确（并发改动所致），但性质判反了（搬移 vs 删除）。**

### 3.4 Captain 侧一个取证方法的失败（已撤销）

Captain 曾用 `git add -N` + `git diff --numstat` 试图证明「新增是纯插入、0 删除」，
**该方法对 untracked 文件无效** —— `git add -N` 后整文件呈现为新增（实测 relation-store.test.js 1364/0、
loop-store.test.js 1615/0），**这不能证明基线未被改弱**。
Captain 已 `git reset` 撤销该 intent-to-add。

**但首次 `git reset` 并未完全清除**：`.git/index` mtime 17:57:31，两个文件仍以 intent-to-add
（空 blob `e69de29`）留在索引里。**这是 Captain 自己造成的**（qa-tester-m3 独立发现并如实上报
「已被他人 `git add -N`」，并正确指出该动作**不落在任何 agent inbox 的活动时间线上 ⇒ 非本人**——
Captain 由此确认那正是自己的操作）。Captain 于 18:23 已彻底还原为 `??` 未跟踪态，
两个文件 sha256 未变（`8af74100686b` / `2703d5aa4e57`），全目录套件复跑仍 111/111 绿。

### 3.5 附带发现：官方套件运行器 `test/run-suite.mjs` 存在真实缺陷（**非阶段三造成**）

Captain 在复核 §3.3 时发现 `node test/run-suite.mjs` **退出码 1**，但把其 `SUITE_FILES` 直接跑则 **91/91 绿、exit=0**。
逐层定位后查明根因：

```js
// test/run-suite.mjs:120-128
const res = spawnSync(
  process.execPath,
  ['--test', '--test-concurrency=1', ...SUITE_FILES, ...extra],
  { cwd: PLUGIN, encoding: 'utf8', env: {...} },   // ← 未设 maxBuffer
)
```

- Node `spawnSync` 的 **默认 `maxBuffer` = 1 MB**
- 该子进程 stdout 实测 **2 779 468 B（约 2.8 MB）** ⇒ **超出上限 ⇒ `res.error = ENOBUFS`**
- ⇒ `res.status` 为 **`null`** ⇒ `process.exit(res.status ?? 1)` ⇒ **退出 1**
- 且 `res.stdout` 被截断（实测截到 1 114 112 B 处的半个字符串）⇒ **TAP 汇总根本打不出来**

**独立最小复现（Captain 18:28）**：
```
spawnSync(node, ['-e', 'process.stdout.write("x".repeat(1200000))'], {encoding:'utf8'})
  → status = null ; error = ENOBUFS ; stdout = 1114112 B
同一条命令加 maxBuffer: 64*1024*1024
  → status = 0    ; error = (none) ; stdout = 1200000 B
```

**验证修复有效**：在插件目录内放置**临时副本**（`test/.run-suite-probe-tmp.mjs`，仅加一行 `maxBuffer`），
实测输出 **`[R-5 baseline] … 3577 files` → `tests 91 / pass 91 / fail 0` → exit=0** ✔
**探针副本已删除；仓库 `test/run-suite.mjs` 未被修改**（sha `2aad2aa83709`，mtime 15:31:13 保持原值）。

**归因**：`run-suite.mjs` mtime **15:31:13**，属并发会话 14:30–15:12 那轮测试基建重构的文件，
**不是阶段三造成的**，也不是阶段三的范围。

**影响**：
- 该运行器**当前的退出码 1 会被误读为"套件失败"**，而实际套件是绿的 —— 这是**假红**，与本项目反复强调的
  「假红同样不合格」同类
- 同时**丢失了 TAP 汇总**，使调用方无法读出 `tests/pass/fail` 计数
- **该缺陷可能使并发会话自己误判**：若它依赖 `run-suite.mjs` 的退出码做验收闸门，将得到错误的失败信号

**建议（需用户决策，Captain 未擅自修改他人文件）**：在 `spawnSync` 选项中补 `maxBuffer: 64 * 1024 * 1024`。
Captain 已备好**可直接套用的一行修复**与**验证证据**，但该文件属另一条工作线，**未擅自改**。

### 3.6 一个取证局限的说明

Captain 用 `git add -N` + `git diff --numstat` 试图证明「新增是纯插入、0 删除」，
**该方法对 untracked 文件无效** —— 整文件呈现为新增（1364/0、1615/0），**不能证明基线未被改弱**。
本节的全部删除/搬移结论**不依赖 git diff**，而是基于：
1. 阶段二留存的**文件副本**（`%TEMP%\p3-002-baseline\acceptance-v2.test.js`，09:58:21）逐条比对
2. `__evidence__` 出现次数 9 → 1（单文件内）
3. `test()` 声明条数 18 → 16（单文件内）
4. **测试目录整体清单**（发现 `zzz-acceptance-v2-guard-final.test.js` 承接）—— 这一步正是 Captain 第一次漏掉的

---

## 四、对阶段三验收结论的影响评估

| 项 | 评估 |
| --- | --- |
| 两处缺陷是否已修复 | **是**，Captain 独立探针复验，两处均拒 |
| 判别力测试是否有效 | **是**，Captain 变异体实测（35/33/**2 fail**、29/26/**3 fail**），qa-tester-m3 独立复现（111/109/**2 fail**、111/108/**3 fail**）|
| 阶段三新增的 9 条判别力用例 | **全部在位**，未被并发改动触及 |
| 旧账本零破坏 | **成立**，`VERDICT=ZERO_DAMAGE`（Captain 与 qa-tester-m3 独立复核一致）|
| 阶段二 14 条 T2-xx 用例本体 | **全部保留**，逐条一致 |
| 阶段二两条「套件自检」用例 | ✅ **未被删除 —— 被搬移至 `zzz-acceptance-v2-guard-final.test.js`，断言逐字保留**（见 §3.3 更正）|
| 「既有基线未被改弱」 | ✅ **成立** —— 净增 9 条；两条守门用例搬移而非删除；全目录套件 91/91 绿 |

**结论**：阶段三**自身**未造成任何基线削弱；并发会话对测试基建做了**重构（搬移 + 夹具抽取）**，**断言内容未削弱**，已由 Captain 逐条取证核实。

> **本节结论在 18:16 被 qa-tester-m3 的独立测试执行报告纠正。** Captain 最初误判为"两条用例被删除、未记录理由"，
> 实为**搬移**。误判成因与教训见 §3.3.1。**本节所有"削弱"结论一律作废。**

### 4.1 三道门的当前状态

| 门 | 状态 | 依据 |
| --- | --- | --- |
| 复审 t4 | ✔ **rejected**（针对 t3 冻结版，两处阻断缺陷成立） | `projects/workbench-v11/reports/P3-002-independent-review.md`（12491 B） |
| 返工 t5 | ✔ **交付完成且经 Captain 独立复核通过** | `P3-006-rework-record.md`（30084 B）；Captain 验收证据已追加进任务记录 |
| 独立测试执行 t6 | ✔ **已完成**（attempt 2） | `projects/workbench-v11/artifacts/P3-007-independent-test-execution.md`（46668 B） |

> **t5 的任务状态在 AgentTeams 里显示为 `failed`（因 429 中断）**，
> 但**全部交付物已在中断前落盘并经 Captain 逐项独立复核通过**。
> Captain 已将完整验收证据（7 条 acceptanceResults + 5 条 commandsRun + evidence_note）
> 追加进该任务的补充证据记录 —— **终态不可改写，故以补充证据形式留痕，而非改写原结论。**

### 4.2 三方独立复核交叉印证（t6 报告 vs Captain 探针）

| 项 | Captain 探针 | qa-tester-m3 独立执行 | 一致？ |
| --- | --- | --- | --- |
| 全套回归 | 111/111 连续 3 轮 | 111/111 连续 **6** 轮，前后 sha256 完全相同 | ✔ |
| 变异体 1 | 35/33/**2 fail** | 111/109/**2 fail**（全目录口径） | ✔ 失败用例同一批 |
| 变异体 2 | 29/26/**3 fail** | 111/108/**3 fail** | ✔ 失败用例同一批 |
| 假红排除 | `node --check` 自检 | `node --check` PASS，输出中 **SyntaxError 出现 0 次**，红因全为 `AssertionError [ERR_ASSERTION]` | ✔ |
| 缺陷 2 错误 taskId 样本 | 少量 | **5 个 × 2 分支 = 10 组**全被拒；含**真实存在的 `T-B`** | ✔ 更强 |
| 旧账本 | `VERDICT=ZERO_DAMAGE` | 48 基线文件 missing=0，2 处变化 mtime 03:12:38Z **早于**阶段三起点 03:31:02Z ⇒ 可归因 = 0 | ✔ |
| 守门用例去向 | **误判为删除** | 搬移至 `zzz-acceptance-v2-guard-final.test.js`，断言逐字保留 | ⛔ **Captain 错，成员对** |

**结论**：三道门的证据链现已闭合，且 **t6 的独立执行确实纠正了 Captain 的一处误判** —— 这正是第二道门的价值所在。

---

## 五、建议（需用户决策，Captain 未擅自处置）

1. **不擅自回滚并发会话的改动** —— 那是另一条工作线，可能正处于其自身的返工中途，回滚会破坏它的状态。
2. **原「建议要求恢复被删用例」一条作废** —— 用例**未被删除**（是搬移），无需恢复。
   仍建议用户知悉：并发会话在 14:30–15:12 对**测试基建**做了重构（新增 `acceptance-v2-guard.test.js`、
   `aaa-acceptance-v2-guard-baseline.test.js`、`zzz-acceptance-v2-guard-final.test.js`，并把 `__r5_guard__`
   改为依赖 `run-suite.mjs` 预采集的仓库树基线）。**其断言内容未削弱**（Captain 逐条比对确认），
   但 **`__r5_guard__` 单独运行会 ENOENT 失败（按设计，须用官方运行器 `node test/run-suite.mjs`）**。
3. **阶段三的最终结论措辞**：
   > 阶段三新增判别力用例 9 条全部在位且经**两路独立变异体验证**有效；
   > 阶段二 14 条验收用例本体全部保留；两条「套件自检」用例于 2026-11-24 15:12 被**另一并发会话搬移**
   > 至 `zzz-acceptance-v2-guard-final.test.js`（断言逐字保留，**非删除、非削弱**）；
   > 全目录官方套件 `node test/run-suite.mjs` ⇒ **91/91 绿、exit=0**。
4. **阶段三三道门全部闭合**：复审 rejected → 返工通过 → 独立测试执行通过。
   **剩余未闭合项只有真实宿主验收**（宿主仍 0.5.6 未接线），以及阶段三 §五 的技术债（SC-1 等）。
5. **仍需上报用户**：429 Token Plan 用量上限曾两次中断成员回合（t5/t6 attempt-1）；
   两条守门用例的**搬移未在并发会话报告中留痕**（Captain 检索其 `stage2-candidate-report.md` /
   `stage12-closeout.md` 均无命中）—— 虽非削弱，但**测试基建变更应有记录**。

---

## 六、Captain 的取证纪律复核（本次实操）

- ✅ 所有文件状态判断**均先取 mtime/sha256 再定性**（12:35 那次误告警后确立的纪律，本次全程遵守）
- ✅ 变异体实验**只在 TEMP 副本**进行，写路径用副本内绝对路径
- ✅ 变异体**先 `node --check` 语法自检**，确认失败原因是「断言不符」而非「SyntaxError」
- ✅ 撤销了污染索引的 `git add -N`
- ⚠️ 仍犯过一次算术错误（把 111 误记为少了 2 条）⇒ **当场逐项核对后自行更正**，未影响交付
- ⛔ **§3.3「两条用例被删除」是误判**（取样不足 ⇒ 误报）⇒ **已被 t6 报告纠正并当场更正**。
      教训：**判断"内容被删除"前，必须先排除"被搬移/重构到别处"这一良性解释**
