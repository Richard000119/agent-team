# P3-009 · 阶段三收尾总结（打通单任务闭环）

> ## ⚠️ 2026-11-24 19:59 口径更正（Captain 自更）
>
> **本文件的「阶段三通过」表述已收窄。** 经 P3-011 独立验收与用户口径确认，正确表述是：
>
> > **阶段三源码与接口替身批次通过；真实宿主接线、真实模型执行、真实任务投递、回执、提交、审核与验收仍待后续接线批次完成。**
>
> 原路线图阶段三的通过条件是「选择**真实低风险任务**，经受支持的**宿主通道**走通指派—执行—提交—审核—验收」。
> **源码测试通过不足以满足该条件** —— 本批全部证据为源码层 + 接口替身层。
> 引用本文件时**必须**带上「源码 + 接口替身级；真实宿主未验收」这一限定。
>
> **两处已过期的事实已更正（详见 §五 与更正文档）：**
> 1. **实装宿主已是 0.5.7**（mtime 11-24 13:37:07），不是本文原写的 0.5.6。
>    但实装包**仍无** `relation-store.js` / `loop-store.js`，`src/index.js` 检索命中 **0 处**
>    ⇒ **阶段三新模块未安装、未接线**，结论不变。
> 2. **ENOBUFS 在真实仓库内必现**（子进程 stdout 3 768 646 B > 1 MB），在只含 plugin+projects 的
>    TEMP 副本内**不复现**（75 700 B）。⇒ 「是否复现」取决于运行位置，`maxBuffer` 缺陷客观存在且未修复。
>
> 更正文档：`1b45113e-fae1-4226-8901-379c60324220`。

---

## 一、阶段三的通过条件与达成情况

> 桌面方案 §八 阶段三「打通单任务闭环」通过条件：
> **选一个真实低风险任务，完整走通「指派—执行—提交—审核—验收」，每一步可追溯。**

| 通过条件 | 达成情况 |
| --- | --- |
| 一个任务走完全流程 | ✔ `T3-01`…`T3-12` 共 12 条用例**全部 passed（t3）** |
| 每一步可追溯 | ✔ Attempt / Command / Submission / Review 四类记录各有唯一 owner，字段级写入权属 13 组 175 字段、重复 0（P3-001 v2） |
| 真实低风险任务 | ✔ 以「返工修复缺陷 1/缺陷 2」为该任务 |
| 真实模型调用范围事先明确 | ✔ **全程未发送任何付费探针**；阶段三未安装、未接线，所有验证在**工作区源码 + 接口级替身**层面完成，并逐处标注〔未在真实宿主验收〕 |

**证据等级声明（不可被后文稀释）**：
本阶段全部结论为**源码 + 接口替身级**。阶段三**未接线 `src/index.js`**（P3-000 §7.1 明令禁止）、
**未安装**到实装宿主、**未执行真实模型调用**、**未向真实任务投递指令**。
**T2-07 / T2-12 的真实宿主行为至今未验收。**

---

## 二、四道门的闭合过程

```
        ┌─────────────────┐
        │ t4 独立复审      │  verdict = REJECT
        │ qa-reviewer-m3  │  认定 2 处阻断缺陷成立
        └────────┬────────┘
                 │ 缺陷 1：hostVerified 可伪造宿主确认
                 │ 缺陷 2：rework 不校验 taskId
                 ▼
        ┌─────────────────┐
        │ t5 返工          │  修复 + 9 条判别力测试
        │ eng-dev         │  产物在 429 中断前已落盘
        └────────┬────────┘
                 │ Captain 独立探针复验通过
                 ▼
        ┌─────────────────┐
        │ t6 独立测试执行  │  7 项证据，含 6 轮稳定性
        │ qa-tester-m3    │  成员署名，非 Captain 代劳
        └────────┬────────┘
                 ▼
        ┌─────────────────┐
        │ t7 第二轮复审    │  verdict = PASS / approved
        │ qa-reviewer-m3  │  ★ 纠正了 Captain 的判据措辞
        └────────┬────────┘
                 ▼
        ┌─────────────────┐
        │ P3-008/009 收尾  │  ★ 纠正了 Captain 的一处误报
        │ Captain         │
        └─────────────────┘
```

### 门 1 · t4 独立复审 —— **rejected（针对 t3 冻结版）**

`projects/workbench-v11/reports/P3-002-independent-review.md`（12491 B）

- 冻结 6 文件 SHA 表
- 3 轮全套 104/104 绿
- TEMP 9 种守门变异**全部转红**
- 旧账本逐文件 MISSING=0 / CHANGED=0
- **判定两处阻断缺陷成立** ⇒ 拒绝

### 门 2 · t5 返工 —— **交付完成，Captain 逐项复核通过**

`projects/workbench-v11/artifacts/P3-006-rework-record.md`（30084 B，sha `f81471a1a44b…`，mtime 12:41:39）

| 缺陷 | 修复 | 手法 |
| --- | --- | --- |
| 1 · `hostVerified` 可伪造宿主确认 | **有意关闭该通道**：`src/relation-store.js:523` 任何输入（含 `false`）一律 400 `PLAN_HOST_VERIFICATION_UNSUPPORTED`，**不静默忽略** | 方案 C；代码注释写明未来重开条件（须宿主侧写入路径产生可验证凭据并校验存在性与来源，调用方布尔值永远不足），且只有单一决策点 |
| 2 · `rework` 不校验 `taskId` | `src/loop-store.js:820` 加校验，**位于 `rerun:true` 建 attempt 之前** | 比对复合身份两轴（`previousAttempt.payload.taskId` vs 请求 taskId） |

**Captain 独立探针实测（非采信自报）**：

| 场景 | 实测 |
| --- | --- |
| 缺陷 1 · `hostVerified:true` + 编造证据 | **被拒**（`PLAN_HOST_VERIFICATION_UNSUPPORTED`）✔ |
| 缺陷 1 · 对照组（不声明） | **放行**且 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED` 原因码**逐字保留** ✔ |
| 缺陷 2 · `rerun:false` + 错 taskId | **409**；原提交 `submitted→submitted` **未变**；**0 行新增** ✔ |
| 缺陷 2 · `rerun:true` + 错 taskId | **409**；**attempt 1→1 未建新 attempt**；**0 行新增**；原提交**未被** supersede ✔ |
| 缺陷 2 · 正确 taskId | **放行**（证明不是一律拒绝）✔ |

### 门 3 · t6 独立测试执行 —— **completed**

`projects/workbench-v11/artifacts/P3-007-independent-test-execution.md`（46668 B，sha `e2ddeda41435…`，mtime 18:14:54）

七项证据，**均含命令原文 + 原始输出**，且**未下最终判据结论**（pass/fail 归复审方）—— 职责边界正确。

### 门 4 · t7 第二轮独立复审 —— **approved / pass，findings = []**

`projects/workbench-v11/reports/P3-010-review-r2.md`（10119 B，sha `04ac5f235a14…`，mtime 18:41:18）

**Captain 的复核方式：直接核读复审方留存的 TEMP 原始日志，而非只读其报告结论。**
核读结果：全部相符。

| 复审项 | 复审方结论 | Captain 核读原始日志结果 |
| --- | --- | --- |
| hostVerified true/false | 400 `PLAN_HOST_VERIFICATION_UNSUPPORTED`，8 表零副作用 | ✔ `probe-amended.log` 逐条相符 |
| 确认守门四分支 | 缺原因→`NOT_HOST_VERIFIED`、缺证据→`EVIDENCE_REQUIRED`、错原因→`UNKNOWN_REASON_INVALID`、合法→放行 | ✔ 逐条相符，**且 Captain 更正判据后复审方仍自行追加探针复现，未因 Captain 结论而免验** |
| 缺陷 2 · 10 组负例 | 全 409 + `zeroRows` + `oldUnchanged` | ✔ 相符（含真实已存在任务 `T-002`） |
| 变异体 M1 / M2 | 35/33/**2**、29/26/**3**，SyntaxError=0 | ✔ 相符 |
| 回归 | 三轮 120/120/0/exit=0 | ✔ `regression-1..3.log` 相符 |
| 基线未弱化 | 字节前缀比对 `retained=true`；T2 共 16 名称全保留；`caseCountAtSnapshot >= 16` 逐字迁移 | ✔ 相符 |
| 旧账本 | 48 文件 missing=0、46 hash 一致、2 变化 mtime 早于阶段三起点 | ✔ `ledgers.json` 相符 |

**值得记入的方法论亮点**：复审方证明「既有测试未被弱化」用的是**字节前缀比对**
（`relation old full prefix retained=true` / `loop old full prefix retained=true`），
**刻意不依赖 `git diff` 对 untracked 文件的空输出** —— 正好避开了 Captain 先前踩过的坑。

**复审方亦如实标注**：报告开头写明「仅为 S 级源码/注入替身验收；宿主未接线，
T2-07 / T2-12 均『未在真实宿主验收』。**不得将本报告当作阶段三真实任务闭环已完成**」。

---

## 三、三方交叉印证（Captain 探针 vs 成员独立执行）

| 项 | Captain 探针 | qa-tester-m3 独立执行 | 一致？ |
| --- | --- | --- | --- |
| 全套回归 | 111/111 连续 **3** 轮 | 111/111 连续 **6** 轮；run 前后 6 文件 sha256 **完全相同** | ✔ |
| 变异体 1 | 35/33/**2 fail** | 111/109/**2 fail** | ✔ 同一批用例转红 |
| 变异体 2 | 29/26/**3 fail** | 111/108/**3 fail** | ✔ 同一批用例转红 |
| 假红排除 | `node --check` 自检 | `node --check` PASS；输出中 **SyntaxError 出现 0 次**；红因全为 `AssertionError [ERR_ASSERTION]` | ✔ |
| 缺陷 2 样本 | 少量 | **5 个错误 taskId × 2 分支 = 10 组**全被拒；含**真实存在的 `T-B`** | ✔ 成员更强 |
| 旧账本 | `VERDICT=ZERO_DAMAGE` | 48 基线文件 missing=0；2 处变化 mtime **早于**阶段三起点 ⇒ 可归因 = 0 | ✔ |

**最终收尾复跑（Captain，18:30）**：
```
阶段三五文件   ROUND 1/2/3 : tests=111 pass=111 fail=0 exit=0   （三轮完全一致）
官方运行器全集（直接跑）: tests=91  pass=91  fail=0  skipped=0  todo=0  cancelled=0
旧账本                        : VERDICT=ZERO_DAMAGE
```

---

## 四、★ 本阶段最重要的一件事：Captain 被成员纠正了一次误报

**Captain 曾断言**（P3-008 §3.3 原始版本）：
> 「阶段二的两条『套件自检』用例（`__r5_guard__`、`__evidence__`）于 15:12 被**另一并发会话删除，未经记录**，
> **削弱了回归基线的自检强度**。」

**qa-tester-m3 的独立测试执行报告推翻了它。** Captain 18:16 复核确认：

| 断言 | 事实 |
| --- | --- |
| 「被删除」 | ❌ **被搬移**至 `test/zzz-acceptance-v2-guard-final.test.js`（mtime 15:12:22），用例名**逐字一致** |
| 「`__evidence__` 覆盖断言丢失」 | ❌ **逐字保留**：`assert.ok(caseCountAtSnapshot >= 16, '必须覆盖全部 14 条验收用例 + __r5_guard__ + __evidence__')` 在新文件 `:256`，另 3 条同在 `:257/:258/:259` |
| 「未记录理由」 | ⚠️ 成立 —— 并发会话的 `stage2-candidate-report.md` / `stage12-closeout.md` 检索 `acceptance-v2`/`__evidence__`/`r5_guard` **均无命中** |

**Captain 误判的成因**（写进长期记忆）：
只比对了 `acceptance-v2.test.js` **单文件**的用例名集合（18 → 16），
**没有先看测试目录整体是否新增了承接文件** ⇒ **取样不足即定性**。
这与 Captain 12:35 那次「先定性后取证」是**同一类毛病的另一形态**：不是没取证，是**取的样本不够就下了结论**。

**处置**：P3-008 §3.3 与 §四已当场更正；「建议要求恢复被删用例」一条作废；长期记忆已更新。

> **这正是第二道门存在的价值** —— 若 Captain 的自测就是唯一证据，这个误报会直接进入阶段三的最终结论。

---

## 五、附带发现

### 5.1 官方套件运行器存在真实缺陷（**非阶段三造成**）

Captain 在复核时发现 `node test/run-suite.mjs` **退出码 1**，但把它内部的 `SUITE_FILES` 直接跑则 **91/91 绿、exit=0**。

**根因**（`test/run-suite.mjs:120-128`）：
```js
const res = spawnSync(
  process.execPath,
  ['--test', '--test-concurrency=1', ...SUITE_FILES, ...extra],
  { cwd: PLUGIN, encoding: 'utf8', env: {...} },   // ← 未设 maxBuffer
)
```
- Node `spawnSync` 默认 `maxBuffer` = **1 MB**
- 子进程 stdout 实测 **2 779 468 B（约 2.8 MB）** ⇒ **ENOBUFS**
- ⇒ `res.status` = **`null`** ⇒ `process.exit(res.status ?? 1)` ⇒ **退出 1**
- 且 stdout 被截断（实测截在 1 114 112 B 处的半个字符串）⇒ **TAP 汇总根本打不出来**

**独立最小复现**：
```
spawnSync(node, ['-e','process.stdout.write("x".repeat(1200000))'], {encoding:'utf8'})
   → status = null ; error = ENOBUFS ; stdout = 1114112 B
同一条命令加 maxBuffer: 64*1024*1024
   → status = 0    ; error = (none) ; stdout = 1200000 B
```

**修复已验证**：插件目录内临时副本加一行 `maxBuffer` ⇒ 输出 `tests 91 / pass 91 / fail 0 / exit=0` ✔
**探针副本已删除；仓库 `test/run-suite.mjs` 未被修改**（sha `2aad2aa83709`，mtime 15:31:13 保持原值）。

**归因**：`run-suite.mjs` mtime **15:31:13**，属并发会话的测试基建重构，**非阶段三范围**。

**⚠️ 19:59 更正 —— 「是否复现」取决于运行位置**：Captain 与 P3-011 的结论看似矛盾，实则都成立：

| 运行位置 | 子进程 stdout | vs 1 MB 默认缓冲 | 运行器结果 |
| --- | --- | --- | --- |
| **真实仓库**（`plugin/dsh-agent-team`） | **3 768 646 B（≈3.6 MB）** | **超出** | ENOBUFS ⇒ **退出 1（假红）** |
| TEMP 副本（只含 plugin+projects） | **75 700 B（≈74 KB）** | 未超出 | **91/91 绿，退出 0** |

驱动因素是 **R-5 守门用例的输出体积随仓库树规模增长**（真实仓库 3614 个文件，基线快照 661 785 B；
TEMP 副本只含两个子树，体积小一个量级）。
⇒ **准确表述**：ENOBUFS **在真实仓库内必现**，**在只含 plugin+projects 的 TEMP 副本内不复现**。
**方法论要点：「复现/未复现」的结论必须绑定运行位置** —— 不指定复制范围就等于没测。

**⚠️ 影响提示**：该运行器当前的退出码 1 是**假红**。若并发会话以它的退出码作验收闸门，会得到错误的失败信号。

**建议（需用户决策，Captain 未擅自修改他人文件）**：补 `maxBuffer: 64 * 1024 * 1024`。

### 5.2 t7 复审发现的契约边界疑点 —— **Captain 的判据写错了，实现是对的**

qa-reviewer-m3 在 18:37 主动上报（**未静默改期望**）：

> 「confirmed、有 evidenceRef、无 hostVerified 且缺 confirmationUnknownReason，源码 535-541 返回
> `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`，而 t7 acceptance 要求 `PLAN_CONFIRMATION_EVIDENCE_REQUIRED`」

Captain 18:40 用独立探针（TEMP 副本）实测**四个互斥分支**：

| 输入 | 实测结果 | 源码位置 |
| --- | --- | --- |
| `confirmed` + **有** `confirmationEvidenceRef` + **缺** `confirmationUnknownReason` | `PLAN_CONFIRMATION_NOT_HOST_VERIFIED` | `:534-541` |
| `confirmed` + **无** `confirmationEvidenceRef` | `PLAN_CONFIRMATION_EVIDENCE_REQUIRED` | `:484-485` |
| `confirmed` + evidenceRef + **正确**原因码 | **放行** | — |
| `confirmed` + evidenceRef + **错误**原因码 | `PLAN_CONFIRMATION_UNKNOWN_REASON_INVALID` | `:542-547` |

**结论：实现正确，错的是 Captain 写的 acceptance 措辞** —— 原文「不声明且无原因码 → 400
`PLAN_CONFIRMATION_EVIDENCE_REQUIRED`」把两个**不同输入**的分支混成了一句：
「无原因码」且**有** evidenceRef ⇒ 正确码是 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`；
`PLAN_CONFIRMATION_EVIDENCE_REQUIRED` 对应的是「**无** evidenceRef」。

**处置**：t7 契约已用 `amend_task` 更正（revisions ledger 已记录），新增一条把四个分支分别列开的判据；
Captain 已向 qa-reviewer-m3 说明并请其**自行复现**四分支。

**若 Captain 当初照抄自己的措辞**，会得出一个**假的 needs_revision** —— 而这个假缺陷是**Captain 自己写的判据**制造的，
不是实现的问题。**这与 §四那次误报是同一类毛病的第三种形态**：不是取样不足，而是**判据本身写得不严谨**。

**附带教训（探针必须确认触达目标分支）**：`registerPlanReference` 的必填字段为
`workspaceId / projectId / missionId / planVersionId / revision(≥1) / contentHash`。
Captain 第一次写探针时**连续两次撞上前置守卫**（缺 `revision` → `PLAN_REVISION_INVALID`；
缺 `contentHash` → `PLAN_CONTENT_HASH_REQUIRED`），第三次才真正触达确认守门。
⇒ **测某个守门，必须先确认前置守卫没有先拦下来。**

### 5.3 关于测试计数的口径差异（120 vs 111）

qa-reviewer-m3 报「TEMP 全副本回归首轮 **120/120**（SUITE_FILES 7 文件 + loop 8 文件），不同于历史 111」。

**属正常口径差异，不是回归**：
- **111** = 阶段三**五个被测文件**（project-identity 16 + relation-store 35 + legacy-adapters 15 + acceptance-v2 16 + loop-store 29）
- **120** = 更宽集合（官方 `SUITE_FILES` 7 文件 + loop-store），多出并发会话新增的
  `acceptance-v2-guard.test.js`(6) 与 `aaa-acceptance-v2-guard-baseline.test.js`(1) 等

Captain 已请其在报告中**注明所用文件清单与各自计数**，避免口径混淆（同一教训的第 N 次出现：
**任何测试计数必须逐文件分解后再陈述，不得只报总数**）。

---

## 六、Captain 自曝的失误（留痕，不美化）

| # | 失误 | 性质 | 处置 |
| --- | --- | --- | --- |
| 1 | 「阶段二两条守门用例被删除、未记录理由」 | **取样不足即定性**（只比对单文件，未查目录整体） | 18:16 被成员纠正后**当场更正** P3-008，撤回误报 |
| 2 | `git add -N` 试图证明「纯插入 0 删除」 | **方法对 untracked 文件无效**，且**首次 reset 未彻底清除** intent-to-add（空 blob `e69de29` 残留） | 18:23 已彻底还原为 `??` 未跟踪态；两文件 sha256 未变（`8af74100686b` / `2703d5aa4e57`）；全目录套件复跑仍 111/111 绿 |
| 3 | t7 acceptance 把两个互斥输入分支的错误码混写成一句 | **判据本身写得不严谨** | 18:40 amend 更正 + revisions ledger 留痕；已请复审方自行复现四分支（见 §5.2） |

**三次失误的共同根因**：Captain 都**先有了结论/判据，再去找证据**或**没核对判据与实现的对应关系**：
① 取样不足就定性；② 用不适用的方法取证；③ 判据与实现的对应关系没先核。
⇒ 已在长期记忆中补入两条纪律：
- **判断「某段内容消失」前，必须先排除「被搬移/重构到别处」这一良性解释**（对应 #1）
- **给复审任务写判据时按「输入组合 ⇒ 期望错误码」矩阵逐条列，并注明源码行号；
  发现判据与实现冲突时先问「是实现错还是我写错」，不要默认实现错**（对应 #3）

**成员侧的反向发现同样值得记录**：qa-tester-m3 独立发现 `.git/index` mtime 17:57:31 的 `git add -N`
**不在其活动时间线上 ⇒ 非本人所为**，并如实上报 —— Captain 由此确认那正是自己的操作；
qa-reviewer-m3 在 t7 中发现判据疑点后**明确表示「待自建探针确认后如实给判据，不静默改期望」**。
**这两个成员行为都是 Captain 得以纠正误报的前提 —— 复审方的独立性不是形式。**

---

## 七、阶段三交付物清单

| 文件 | 大小 | 说明 |
| --- | --- | --- |
| `P3-000-routing-and-host-scope.md` | 5557 B | 路由与宿主边界（方案 A 拆分）、5 条验收边界规则、§7.1 禁止接线 `src/index.js` |
| `P3-001-loop-contract.md` | 37650 B | **契约 v2**：§0 生效范围/证据等级、§3 写入权属 13 组/175 字段/重复 0、§6 T3-01…12、§9 角色映射与标题规范 |
| `P3-001-loop-contract.v1.md` | 33002 B | v1 封存（sha `BD3B3931…`） |
| `P3-002-input-and-review.md` | 6415 B | 输入与审核定义 |
| `P3-002-loop-store.md` | 39025 B | 闭环存储与状态机实现说明 |
| `P3-003-scheduling-governance.md` | 9150 B | 调度治理 |
| `P3-004-captain-verification.md` | 16944 B | Captain 独立验证（§6.3 t4 关注点、§7 缺陷、§7.4 复审窗口冻结、§八 Captain 自曝失误） |
| `P3-005-captain-confirmed-defects.md` | 13578 B | 两处缺陷的完整取证（§四 t5 closure verification、§五 t3 影响） |
| `P3-006-rework-record.md` | 30084 B | t5 返工记录（§0 证据等级、§3 变异体矩阵、§6 过程失败如实登记） |
| `P3-007-independent-test-execution.md` | 46668 B | t6 独立测试执行（7 项证据） |
| `P3-008-captain-closeout-check.md` | 18456 B | ★ 收尾核查（含 §3.3 误报更正、§3.5 运行器缺陷） |
| `P3-009-stage3-closeout.md` | 本文件 | 阶段三最终汇总（四道门 + 附带发现 + 三次失误留痕） |
| `reports/P3-002-independent-review.md` | 12491 B | t4 独立复审（verdict=reject） |
| `reports/P3-010-review-r2.md` | 10119 B | **t7 第二轮独立复审（verdict=approved / pass，findings=[]）** |
| `reports/qa-r2-run.mjs` / `qa-r2-amended.mjs` | 6652 / 725 B | t7 的复审驱动（保留以便复算） |

**实现产物**：`src/relation-store.js`（1770 行）、`src/loop-store.js`（1004 行）、
`test/relation-store.test.js`（1364 行，31 声明→35 运行时）、`test/loop-store.test.js`（29 声明=29 运行时）。

---

## 八、仍然未闭合的事项（**不得表述为「已完成」**）

1. **真实宿主验收**：阶段三**未安装、未接线**。**T2-07 / T2-12 的真实宿主行为未验收。**
   **Captain 19:59 独立复核（对本节事实的更正）：**
   - 实装包 `%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team\package.json`
     版本已是 **0.5.7**（mtime 11-24 13:37:07）—— **本文原写「实装仍 0.5.6」已过期**。
   - **但实装目录仍无** `src/relation-store.js`、`src/loop-store.js`；
     实装 `src/index.js` 检索 `relation-store|loop-store|relationStore|loopStore` ⇒ **命中 0 处**。
   - ⇒ **阶段三新模块既未安装也未接线** —— 版本号不证明宿主已具备阶段三能力，磁盘检查也不能替代运行时验收。
   - **Captain 18:45 复核工作区 `src/index.js`（mtime 12:30，落在阶段三窗口内）：**
     该文件相对 HEAD 的 diff 是 **0.5.6 → 0.5.7 版本号 + `capabilities` 增 `task-acceptance` + `task-acceptance` 路由**，
     **属并发会话的工作线**，非阶段三产物。
   - **决定性证据**：工作区 `src/index.js` 全文检索 `relation-store` / `loop-store` / `relationStore` /
     `loopStore` / `plan_reference` / `planReference` / `registerPlanReference` / `attempt_command` /
     `command_observation` / `P3-00` / `workbench-v11` ⇒ **命中 0 处**。
     ⇒ **阶段三确实没有把新模块接入宿主**，**P3-000 §7.1 得到遵守**。
2. **官方套件运行器的 `maxBuffer` 缺陷**（§5.1）：属并发会话文件，**Captain 未擅自修改**。
   **Captain 19:59 补充**：该缺陷**在真实仓库内必现**（子进程 stdout **3 768 646 B** > 1 MB ⇒ ENOBUFS ⇒ 退出 1），
   在只含 plugin+projects 的 TEMP 副本内**不复现**（**75 700 B** ⇒ 91/91 绿）——
   P3-011 的「未复现」与 Captain 的「必现」**都成立，差异来自运行位置**（stdout 体积随复制范围变化）。
   `test/run-suite.mjs` 至今**未设 `maxBuffer`**（sha `2aad2aa83709`，mtime 15:31:13）⇒ **缺陷客观存在且未修复**。
3. **两条守门用例的搬移未在并发会话报告中留痕**（§四）：断言未削弱，但**测试基建变更应记录**。
4. **阶段二遗留技术债**（`P2-006-final-summary.md` §6，均不阻塞阶段三）：
   N1 / N2 / N3 / D-2 / D-5，**SC-1**（12 个 mission 共享 1 个 projectId —— **阶段三接线前须重新分粒**）、
   TD-1（`immutable=1` 放弃文件锁）。
5. **宿主 owner 门禁**（401）使「已认证的只读快照」无法获取 —— 阶段三结论只能基于工作区源码。
6. **429 Token Plan 用量上限**：曾两次中断成员回合（t5/t6 attempt-1）。两者交付物均已在中断前落盘，
   但**宿主路由配额问题未解决**，后续大回合仍有再次中断的风险。
7. **队内账本状态与实现状态不一致**：t4 记为 `failed/rejected`、t5 记为 `failed/429`，
   属**闸门被中断的历史事实**，其内容已被 t6（独立测试执行）+ t7（第二轮复审 approved/pass）覆盖并闭合。
   团队 `Delivery` 状态仍显示 `blocked` 是这个历史账本状态所致，**不代表阶段三未完成** ——
   阶段三的实际闭合证据见本报告与 t7 的 `findings=[] / approved`。

---

## 九、最终结论

> ### 阶段三**源码与接口替身批次通过**（四道门全部闭合）
>
> - 四道门：**复审 rejected → 返工通过 → 独立测试执行通过 → 第二轮复审 approved/pass（findings=[]）**，全部闭合。
> - 12 条用例 T3-01…T3-12 全部 passed；缺陷 1 与缺陷 2 经**三路独立变异体**证明已闭合
>   （Captain / qa-tester-m3 / qa-reviewer-m3 三方数值一致：M1 → 2 fail，M2 → 3 fail）。
> - 回归 111/111 多轮稳定（阶段三五文件口径）；更宽口径 120/120 三轮稳定（t7 与 P3-011 两路一致）；
>   官方 `SUITE_FILES` 91/91；旧账本 `ZERO_DAMAGE`（Captain 与复审方两路独立一致）。
>
> ### ⛔ 但「阶段三（打通单任务闭环）整体完成」**不成立**
>
> **原通过条件要求走通「真实低风险任务 + 受支持的宿主通道」，源码测试不足以满足。**
> 以下**均未做**，全部留待后续接线批次：
>
> | 未做项 | 现状（Captain 19:59 独立复核） |
> | --- | --- |
> | 真实宿主接线 | 实装包虽已是 **0.5.7**，但**无** `relation-store.js` / `loop-store.js`，`index.js` 命中 **0 处** |
> | 真实模型执行 | 未调用；全程零付费探针 |
> | 真实任务投递 | 未投递任何指令 |
> | 回执（真实宿主 receipt） | 未取得 |
> | 提交 / 审核 / 验收（真实宿主） | 全部为接口替身级 |
> | **T2-07 / T2-12** | 仍标注〔**未在真实宿主验收**〕 |
>
> - 本阶段 Captain 曾有**三次失误**（§六），其中两次由成员独立复审纠正 ——
>   **若 Captain 的自测是唯一证据，两次误报与一次假缺陷都会直接写进阶段三结论。**
> - 本文件**已于 19:59 收窄口径并更正两处过期事实**（实装版本、ENOBUFS 触发条件），详见文首更正框。
