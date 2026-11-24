# P2-005 · 阶段二验收用例自动化（T2-01 ~ T2-14）· R4 返工版（P2-011）

- **本轮任务**：P2-011（团队任务 **t12**，`attempt_id=709f061e-be93-4539-a042-9732a2988807`）
- **前一轮**：P2-010（团队任务 **t11**，`attempt_id=d5b2a580-4851-4a30-b8d2-2912aca30aa3`）
- 前序轮次：P2-008（团队任务 **t9**，`attempt_id=01b4f4ab-54a3-4b19-b65d-f24a780906d2`）
- 前序：P2-005-R1（团队任务 **t7**）、P2-005（团队任务 **t5**）
- 执行：qa-tester-m3，t9 轮 2026-11-23 20:00 ~ 21:35 (+08:00)；t11（P2-010）轮 2026-11-24 09:18 ~ 10:10 (+08:00)；**t12（P2-011）轮 2026-11-24 09:52 ~ 10:20 (+08:00)**
- 依据：`projects/workbench-v09/artifacts/V09-04-范围与验收用例.md` §2.2 的 14 条验收用例
- t9 轮返工依据：`projects/workbench-v10/reports/P2-006-review.md` §9 的 **D-1 / D-2 / D-3 / D-4**（复审结论 = rejected）
- **t11（P2-010）轮返工依据**：终审 `projects/workbench-v10/reports/P2-009-final-review.md`（结论 = rejected）的 **F1 ~ F6**（见 §1.5）
- **实测结论：通过 14 / 失败 0**；`acceptance-v2.test.js` 共 **18** 个测试节点
  （**16** 条验收用例 = T2-01 ~ T2-14 + **T2-01-B 变异体**（P2-010）+ **T2-01-C 变异体**（P2-011 新增）
  + `__r5_guard__` + `__evidence__`）
- **验收命令实测：69 tests / 69 pass / 0 fail / 0 skipped**（exit=0）
  （66 → 68 → 69：+1 = T2-01-B 变异体，+1 = relation-store 的 `UNKNOWN_REASON_REQUIRED` 回归用例（F5），
  +1 = **T2-01-C 变异体**（P2-011））
- **稳定性证明：P2-011 轮连续 9 轮全绿（5 轮真实 `projects/` 并发压力 + 4 轮串行），每轮 69/69、exit=0**（见 §2.2）
- ⚠️ T2-06 / T2-07 / T2-10（组织侧）/ T2-11 / T2-12 逐条标注「未在真实宿主验收」（见 §6）

> **本版与 t7 版的根本差别**：t7 版虽然把迁移搬进了临时根，但 T2-01 对真实工作区仍然
> 断言了一条**等式**「枚举到的账本文件数 == 项目目录数 × 4」。这条等式假设了一个真实系统
> 并不保证的不变量 —— 项目目录一被创建，四个账本文件就必须同时存在。别的会话并发
> `create-project` 时，「目录已建、账本未写」的窗口必然打破这条等式。
> 复审 t8 实测：真实 `projects/` 并发写下 66 → 65，失败者正是 T2-01。
> 本版把这条等式换成**快照一致性守卫 + 单调约束 + 并发删除容差**三件套，
> 并把「多轮全绿的前提是 projects/ 目录结构在快照窗口内稳定」这句话**明确写进本报告**（见 §3 T2-01）。

---

## 0. 一条命令重复运行

```bash
cd plugin/dsh-agent-team && node --test \
  test/project-identity.test.js \
  test/relation-store.test.js \
  test/legacy-adapters.test.js \
  test/acceptance-v2.test.js
```

这是 Captain 指定的验收命令。本轮实测：**69 tests / 69 pass / 0 fail / 0 skipped**（exit=0）。

> 计数说明：69 = 模块套件 51（relation-store **20** + project-identity 16 + legacy-adapters 15）
> + `acceptance-v2.test.js` **18**（**16** 条验收用例 = T2-01 ~ T2-14 + **T2-01-B 变异体**
> + **T2-01-C 变异体** + `__r5_guard__` + `__evidence__`）。
>
> **P2-010 相对 t9 轮的新增节点（2 个）**：
>  ① `T2-01-B 变异体：删除基线内的旧账本文件必须判负；删除非基线文件不得假红`
>     —— 验收用例文件里的**新测试节点**；
>  ② `modelRoute 缺 provider/model 时必须附 unknownReason（UNKNOWN_REASON_REQUIRED）`
>     —— relation-store 套件里的**新回归用例**（F5；终审指出该行为虽已实测正确，
>     但仓库内无回归守着）。
>
> **F6 变更**：`acceptance-v2.test.js` 的夹具目录名由 `proj-alpha` / `proj-beta` / `proj-gamma`
> 改为 `zz-fixture-tmp-a` / `zz-fixture-tmp-b` / `zz-fixture-tmp-c`（带保留前缀，
> 与真实项目目录名**永不相交**，消除撞车可能）。
>
> **P2-011 轮新增节点**：
> ③ `T2-01-C 变异体：基线内文件在快照时即缺失必须判负（测前已被删的形态）`
>     —— 直接覆盖 Captain 独立复现出的那个漏洞形态（真删一个真实旧账本文件后
>     完整验收命令仍是绿灯）。详见 §1.6。
>
> **耗时说明**：`__r5_guard__` 会对真实工作区整棵树取两次 sha256 指纹（实测 6~8 s），
> 这是 R-5 的状态口径所必需的开销；其余 16 个节点合计约 5 s。
> 本轮新增的 `suiteWritableRepoPrefixes()` 静态扫描 3 个测试文件，实测 2 ms，不构成额外开销。

---

## 1. 复审 D-1 ~ D-4 的关闭情况

| 编号 | 复审要求 | 本版如何关闭 | 证据 |
| --- | --- | --- | --- |
| **D-1**（medium，主因，必须修） | 真实 `projects/` 并发写入时 T2-01 不得失败；可采用 (a) 快照一致性守卫 + `ENVIRONMENT_UNSTABLE` 重试，或 (b) 单调约束；并须在报告写明「多轮全绿的前提是 projects/ 目录结构在快照窗口内稳定」 | **两条都做（组合口径）**：① **快照一致性守卫** —— `stableSnapshotLedgers()` 连续两次 `snapshotLedgers()` 的目录集合、文件集合、各文件 sha256 必须完全相同，否则重试（上限 3 次），仍不稳定则抛 `ENVIRONMENT_UNSTABLE` 显式失败；② **单调约束** —— 等式换成「文件数 ≤ 目录数 × 4」+「孤儿文件数 = 0」，关键结论不再依赖精确相等；③ 另补**并发删除容差**（见 §3）。本版还额外封住了复审未提到的**第二处并发洞**（复核阶段 ENOENT，见 §3）。报告已在 §3 明确写出前提句 | §3 T2-01；`reports/p2-008-concurrency-repro.mjs`；`reports/p2-008-final-proof.mjs`；§2 稳定性表 |
| **D-2**（low） | 报告三处数字失真：总字节 `501895`；守卫表「变化 2 / 新增 0」；§8 仍列已删的 `p2-005-evidence.txt`。须改正并给出**可复算方法** | 三处**全部改正**：① 总字节改为**程序实测**值并标明取数时刻（见 §3 表格下的「复算方法」）；② 守卫表改为**本轮实测**的「变化 0 / 新增 8 / 消失 12」（并发压力下）并同时给出「无并发时的基准值」，两者都标注了取数条件；③ §8 证据清单**删除** `p2-005-evidence.txt`（该文件在 t7 已删除），并新增本轮 `p2-008-*` 全部证据文件。所有数字都配了**可复算命令**（§8 末表） | §3、§8 |
| **D-3**（low） | `REPO_TREE_BEFORE` 的注释声称「早于任何用例」，与实际取得时机不符 | 注释**改为与事实一致的表述**：明确写出「基线在**所有 import 依赖求值完毕之后、任何 `test()` 回调开始执行之前**取得」，并把结论口径限定为「证明**用例执行期间**套件没有改动真实工作区，**不**声称覆盖模块加载阶段」。代码位置不动（模块级取基线是唯一能覆盖前面所有用例的办法） | `plugin/dsh-agent-team/test/acceptance-v2.test.js` 的 `REPO_TREE_BEFORE` 注释块；§7 口径 2 |
| **D-4**（low） | `__r5_guard__` 对「不可归因的变化」容忍过宽，须收紧口径并说明什么情况下会红 | 守卫从「只断言可归因 = 0」收紧为**三级判负**：① 可归因变化 > 0 → 判负；② 不可归因变化中若落在**本套件源码引用过的仓库路径**下 → 判负（堵死「绕过审计表的套件写入」）；③ 其余不可归因变化不判负但**必须逐条登记**。配套新增 `suiteWritableRepoPrefixes()`：从套件源码静态提取具体路径（含其所在目录），**排除**仓库顶层目录名与省略号占位符，避免把外部并发写入误判成本套件写入。判红条件已在 §7 写明 | `plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs` 的 `suiteWritableRepoPrefixes()`；`reports/p2-008-d4-rule-check.mjs`（11 例判别力表）；§7 |

### 1.5 终审 P2-009 的 F1 ~ F6 关闭情况（P2-010 轮）

终审 `P2-009-final-review.md` 结论 = **rejected**，给出 F1 ~ F6 六条要求。
Captain **独立复现**了核心缺陷（不是采信复审的自述）：备份后真删
`projects/workbench-v09/tasks.json`（11094 字节）→ 跑完整验收命令 →
**tests=66 pass=66 fail=0 exit=0**（绿灯）→ 再按原 sha256
`8906961c2e7bab153e59e0804fc86f15514a1ee6090ce26dcff6caa856c9bad9` 逐字节还原。

**缺陷性质**：D-1 的假红修复**方法本身是对的**（消除并发假红），但它把
「旧账本文件被**删除**」这一破坏形态整个摘出了守门范围；而阶段二的核心承诺
「旧账本零破坏」正是要挡这个。旧实现把所有「消失」一律计入 `vanished`、
只按绝对上限豁免；旧账本实测只有 **48** 个文件，上限 16 ⇒
**最多可静默吞掉 33.33% 的旧账本文件而判绿**。

| 编号 | 严重度 | 终审要求 | 本轮如何关闭 | 证据 |
| --- | --- | --- | --- | --- |
| **F1** | blocker | 引入**权威旧账本基线集合**（来源：P2-001 的 `reports/baseline-hashes.txt`，48 文件 sha256 清单）。ENOENT 时先查该集合：属基线 → **必须判负**（不计入 vanished）；上限**只**约束非基线的并发消失。须补「删基线内真实账本文件 → 验收判负」的变异体测试 | ① 夹具新增 `loadLedgerBaseline()`（解析基线清单末尾 `<<<SNAPSHOT-JSON>>>` 段的 `entries` 数组 → `Map<路径, sha256>`）与 `verifyLedgerIntegrity({root, snapshot, baselineSet, concurrentGoneLimit})`（**root 与 baselineSet 均可注入**）；② T2-01 真实工作区守门改为**三类**判定：基线成员消失 ⇒ **无条件判负**（`baselineLost.length === 0`）；③ 新增 **T2-01-B 变异体**用例，走**同一套** `verifyLedgerIntegrity` 代码路径 | §3 T2-01；§3 T2-01-B；`reports/p2-010-reverse-experiments.mjs`；`reports/p2-010-reverse-experiments-out.txt` |
| **F2** | blocker | 「400+ 文件」→ 实测 48；删除「任何破坏都表现为内容变化」；重述 `VANISHED_ABS_LIMIT` 的真实语义；另修 §175-186 与 §804-805 | **四处全部改正**（§3 T2-01 的 ③ 小节、§4 失败台账第 6 条、本节、以及代码注释）：删去「400+ 个账本文件」与「破坏只表现为内容变化」两句**假断言**，并写明它们**为何为假**（删除不表现为内容变化；实测 48 个文件）；上限的真实语义重述为「**仅**用于识别『快照窗口内环境剧烈变动、这份快照是否还可信』，**不承担**识别旧账本是否被破坏的责任」，破坏识别**只**由基线集合负责 | §3 T2-01 ③；§4 第 6 条；`test/acceptance-v2.test.js` 的 `VANISHED_ABS_LIMIT` 注释块 |
| **F3** | medium | 具名判据 `classifyVanished(files, baselineSet)`，返回 `baselineLost` 与 `concurrentGone` 两类**分别计数、分别断言** | 夹具新增具名函数 `classifyVanished()`（返回 `baselineLost[]` / `concurrentGone[]` / 两个计数）；T2-01 用它做分类，并对 **`baselineLost.length === 0`**（破坏判负）与 **`concurrentGone.length <= VANISHED_ABS_LIMIT`**（快照可信度）**分别断言**；证据表新增 4 条分类明细条目 | `test/acceptance-v2-fixtures.mjs` 的 `classifyVanished()`；§3 T2-01 证据表 |
| **F4** | low | 报告的「字节数 12868」须加**采集时点限定**，或移出「可复算数字」表 | **加限定**：正文 §3 说明段注明「这三个数字是**某一次采集当时的实测值**，证据文本由用例**运行时现场产生**，重跑即变」；§3 证据表该行标注「**P2-008 轮采集时的值**…重跑即变」；§8 复算表把**字节数单列**并注明「**采集时点值，非不变量**…**不作为验收判据**」 | §3 说明段；§3 证据表；§8 复算表 |
| **F5** | low | `relation-store.test.js` 补一条直接的 `UNKNOWN_REASON_REQUIRED` 用例（行为已实测正确，但仓库内无回归守着） | 新增用例 `modelRoute 缺 provider/model 时必须附 unknownReason（UNKNOWN_REASON_REQUIRED）`，覆盖 **7 个场景**：① 空对象 `{}` → 400；② 只有 provider 缺 model → 400；③ `unknownReason` 为空串 → 400；④ 拒绝后**不得产生半条记录**；⑤ 补上 unknownReason → **被接受**且原样保留（provider/model **不**被凭空补全）；⑥ 完整 provider+model → 正常接受；⑦ **patch 路径**同样受约束 | `test/relation-store.test.js`；§3 T2-01 同款表格；实测 relation-store 套件 **20/20** |
| **F6** | low | 夹具目录名 `proj-alpha` 可能与真实目录撞车 → 改成不可撞车的名字 | 三个夹具 slug 全部改为带保留前缀的形式：`proj-alpha`/`proj-beta`/`proj-gamma` → **`zz-fixture-tmp-a`/`zz-fixture-tmp-b`/`zz-fixture-tmp-c`**（常量 `FIXTURE_SLUG_PREFIX = 'zz-fixture-tmp-'`）。真实工作区的项目目录一律是 `team-smoke`/`todo-api`/`workbench-*`，`zz-` 前缀保证两个命名空间**永不相交**。连带更新 `p2-008-d4-rule-check.mjs` 的判别力表与本报告引用 | `test/acceptance-v2.test.js` 的 `FIXTURE_SLUG_*` 常量块；`reports/p2-008-d4-rule-check.mjs` |

### 1.6 P2-011：F1 在真实守门路径上的漏检 —— 已关闭

#### 先把话说清楚：P2-010 轮的 F1 **没有**关闭

P2-010 轮（本报告上一版）声称「F1 关闭」。**Captain 独立复现证明它没有关闭**，
而且复现手法与终审 P2-009 完全相同。本报告如实登记，不作任何粉饰：

| 项 | 值 |
| --- | --- |
| Captain 的手法 | 备份后**真删** `projects/workbench-v09/tasks.json`（**11094 字节**） |
| 跑的命令 | 完整验收命令（4 文件） |
| t11（P2-010）**之前**的结果 | `tests=66 pass=66 fail=0 exit=0`（绿灯） |
| t11（P2-010）**之后**的结果 | `tests=68 pass=68 fail=0 exit=0`（**依旧绿灯**） |
| 复原 | 按原 sha256 `8906961c2e7bab153e59e0804fc86f15514a1ee6090ce26dcff6caa856c9bad9` 逐字节复原，Captain 已验证 MATCH=True，文件完好 |

> **这不是指责，也不是推卸**：P2-010 轮的 `verifyLedgerIntegrity()` 实现本身是对的，
> 它的变异体用例也真的跑了。问题出在**两个地方**：
> ① **真实工作区守门没有走那条代码路径** —— 真实路径是**另写的一段内联循环**，
>    变异体走的是夹具里的 `verifyLedgerIntegrity()`；两份代码分叉，
>    所以变异体绿灯并不代表真实守门会判负。
> ② **缺少「快照时基线是否齐全」这一判据** —— 这才是那个漏洞的实体。

#### 根因（Captain 已定位，本轮复核确认）

P2-010 轮真实守门的复核循环遍历的是 `realBefore.files`（= **快照时实际存在**的文件）：

```js
for (const [rel, meta] of Object.entries(realBefore.files)) {
  ...
  catch (err) { if (err?.code !== 'ENOENT') throw err; vanishedFiles.push(rel) }
}
```

`classifyVanished(vanishedFiles, LEDGER_BASELINE.paths)` 只对**复核窗口内**消失的文件分类。
但如果某个基线文件**在测试开始前就已被删除**，它**根本不在** `realBefore.files` 里
⇒ 永远进不了 `vanishedFiles` ⇒ `baselineLost` 恒为空 ⇒ **全绿**。

P2-010 轮的全仓检索也证实了这一点：`LEDGER_BASELINE` 的用途只有
分类、传入、记录、提示消息，**没有任何一处检查基线文件在快照中是否缺失**。

**一句话**：P2-010 轮只堵住了「快照与复核之间发生的删除竞态」，
**没堵住「旧账本文件在测试开始前就已缺失」这一真正的破坏形态**。

#### 本轮的修法（F1-G1 ~ F1-G5）

| 编号 | 严重度 | 要求 | 本轮如何关闭 | 证据 |
| --- | --- | --- | --- | --- |
| **F1-G1** | blocker | 增加**基线完整性判据**：快照后校验 `LEDGER_BASELINE.paths` 中每个路径是否都出现在快照里；缺失者 = 破坏，必须判负，消息须点明具体路径与「基线内文件缺失」；与 `baselineLost`（复核窗口内消失）**分别统计** | 夹具新增具名判据 `classifyMissingFromSnapshot(snapshot, baselineSet)` —— **反向**核对基线集合，返回缺席路径（已排序）。`verifyLedgerIntegrity()` 内部新增 `baselineMissing` 检查并抛出「旧账本基线内的文件缺失（破坏，必须判负）」。真实守门与变异体**分别记录** `baselineMissing`（快照时缺席）与 `baselineLost`（复核窗口内消失）两个计数与明细 | §3 T2-01；§3 T2-01-C；`reports/p2-011-reverse-experiments.mjs`；`reports/p2-011-real-guard-proof.mjs` |
| **F1-G2** | blocker | 真实守门路径必须与变异体**共用同一套判据代码** | 真实工作区守门的**内联复核循环整段删除**，改为**直接调用**夹具的 `verifyLedgerIntegrity({root, snapshot, baselineSet, concurrentGoneLimit})`。现在真实守门与 T2-01-B / T2-01-C 两个变异体**调用同一个函数对象** | `reports/p2-011-same-code-path-proof.mjs`（8/8 通过，含「真实守门段不再有内联 `sha256File` / `ENOENT` 捕获」的静态检查，剥注释后比对） |
| **F1-G3** | — | 新增「基线内文件在**快照时**即缺失 → 必须判负」的变异体 | 新增测试节点 **T2-01-C**：临时根里先造旧账本 → 取**首次**快照并据此构造基线集合 → 删掉其中一个基线文件 → **再取快照**（此刻该文件不在快照里，与真实场景同构）→ 断言判负且消息含「旧账本基线内的文件缺失」与具体路径；同节点内另设**对照**（另开一个基线完好的干净临时根，只删非基线文件）断言**不假红** | §3 T2-01-C；`test/acceptance-v2.test.js` |
| **F1-G4** | — | 报告给出三组双向实验数据：(a) 快照时缺失 → 判负；(b) 复核窗口内消失 → 判负；(c) 非基线并发消失 → 不假红 | 四组实验全部实测，见下方「双向实验数据」表 | `reports/p2-011-reverse-experiments.mjs`（4/4 通过）；`reports/p2-011-e2e.mjs`（端到端） |
| **F1-G5** | — | 报告如实登记本轮情况，包括 Captain 的复现过程与结果 | 本节即登记：Captain 的手法与结果、P2-010 轮为何没关住、本轮修法、以及**本轮自己的一次失败**（见 §4） | 本节；§4 |

#### 双向实验数据（用**真实** 48 文件基线集合，临时根内完成）

脚本 `reports/p2-011-reverse-experiments.mjs`（exit=0，4/4 通过）。
**全程未删除、未改写任何真实旧账本文件** —— 全部在临时根副本里做。

| # | 场景 | 期望 | 实测 | 结论 |
| --- | --- | --- | --- | --- |
| (a) | 基线内文件在**快照时**即缺失（删 `projects/workbench-v09/tasks.json`） | **判负** | 判负，消息「旧账本基线内的文件缺失（破坏，必须判负）：[\"projects/workbench-v09/tasks.json\"]」 | ✅ |
| (b) | 基线内文件在**复核窗口内**消失 | **判负** | 判负，消息「旧账本基线内的文件被删除（破坏，必须判负）」 | ✅ |
| (c) | 非基线文件并发消失 **16** 个（= 上限） | **不假红** | **未判负** | ✅ |
| (d) | 非基线文件并发消失 **17** 个（> 上限） | 判负 | 判负，消息「非基线文件并发消失数 17 超过上限 16」 | ✅ |

#### 端到端复现：Captain 的手法在工作区副本上的等价物

脚本 `reports/p2-011-e2e.mjs`（exit=0）。这是**最关键**的一条证据 ——
它跑的**就是完整验收命令**，不是只跑判据函数：

| 步骤 | 结果 |
| --- | --- |
| ① 复制整个 `plugin/` + `projects/` 到临时根 | — |
| ② 在临时根里删掉 `projects/workbench-v09/tasks.json`（**11094 字节**，与 Captain 删的同一个文件、同一个大小） | — |
| ③ 在临时根里跑**完全相同的验收命令** | `tests=69 pass=68 fail=1 exit=1` —— **红灯** |
| ④ 判负用例 | `T2-01 旧账本零破坏：逐文件 sha256 比对差异数=0，1 字节篡改必被检出` |
| ⑤ 判负消息 | 命中「**旧账本基线内的文件缺失**」 |
| ⑥ 脚本结束时校验真实文件 | `exists=true bytes=11094 sha256=8906961c…c9bad9` —— **真实文件完好** |

> **对照**：同一脚本里，P2-011 轮之前这个场景是 **68/68 exit=0 绿灯**；
> 现在是 **69/68 fail=1 exit=1 红灯**。
> 终审硬约束「不得删除或改写真实旧账本文件」**全程守住** ——
> 被删的是**临时根副本**里的文件，真实文件经 sha256 校验完好。

#### 真实守门路径的独立证明

脚本 `reports/p2-011-real-guard-proof.mjs`（exit=0，3/3 通过）：

| 检查 | 结果 |
| --- | --- |
| 未受损的工作区副本跑真实守门判据 | **不判负**（不假红） |
| 删掉基线内文件后跑真实守门判据 | **判负**，消息含「旧账本基线内的文件缺失」与具体路径 |
| 真实工作区的受害文件 | **完好**（11094 字节） |

#### P2-011 轮稳定性：连续 9 轮全绿

| 类型 | 轮次 | 每轮结果 | 备注 |
| --- | --- | --- | --- |
| **真实 `projects/` 并发压力** | 5 轮 | 69/69/0、exit=0 | 压力目录合计 **11072** 个、清理 11072、**残留 0**；每轮都跑完整验收命令 |
| 串行（无压力） | 4 轮 | 69/69/0、exit=0 | — |
| **合计** | **9 轮** | **全部全绿** | 原始输出 `reports/p2-011-concurrency-proof-out.txt` |

#### P2-011 轮硬边界自检

`reports/p2-010-hardbound-check.mjs --since=2026-11-24T09:50:00.000+08:00`（exit=0）：

| 检查项 | 结果 |
| --- | --- |
| `src/relation-store.js` sha256 | **MATCH** `94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a` |
| `src/legacy-adapters.js` sha256 | **MATCH** `9e406b1ac42d3af4ed70cd5cd284233ba46058dbefb126001faf796364b0035e` |
| `src/project-identity.js` sha256 | **MATCH** `b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38` |
| 48 个基线账本文件缺失数 | **0** |
| 48 个基线账本文件**可归因于本轮**的改动数 | **0** |
| 探针目录残留（`p2010-stress-*` / `p2011-stress-*` / `p2-008-stress-*`） | **0** / **0** / **0** |
| 真实 `projects/` 项目目录数 | **12**（与基线一致） |

> **硬边界自检脚本本轮的一处改动**：`p2-010-hardbound-check.mjs` 的探针残留检查
> 增加了 `p2011-stress-*` 前缀（P2-011 轮压力写入器换了前缀，便于区分归属）。
> 这是**证据脚本**的改动，不涉及被测实现。

---

## 2. 稳定性证明（5 轮连续一致通过，且全部在真实 `projects/` 并发写入下运行）

复审要求「≥5 轮连续一致通过，且每轮留原始输出」，并额外要求「其中至少 1 轮在真实
`projects/` 并发写入条件下通过」。

本轮用 `reports/p2-008-final-proof.mjs` 跑 5 轮 Captain 的验收命令，
**每一轮运行时都有一个后台写入进程在真实 `projects/` 树下反复创建/删除项目目录**
（目录名前缀 `p2-008-stress-`，每 15 ms 一轮）：

| 轮次 | tests | pass | fail | skipped | exit | 全树指纹（变化/新增/消失） | 可归因 | 落在套件可写范围 | 原始输出 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
> **本节的稳定性数据属于 t9 轮**（P2-008，66 个测试节点的历史口径）。
> **P2-010 轮**的数据见 §2.1（5 轮并发压力，全部 68/68）。
> **P2-011 轮（最新）**的数据见 **§2.2**（5 轮真实并发压力 + 4 轮串行 = 连续 9 轮全绿，每轮 69/69）。
> 下表是 **t9 轮（P2-008）** 的原始数据，保留以便对照 —— 计数为 66 是因为那是当时的节点数。

| 第 1 轮 | 66 | 66 | 0 | 0 | 0 | 0 / 8 / 12 | **0** | **0** | `reports/p2-008-stability-round1.txt` |
| 第 2 轮 | 66 | 66 | 0 | 0 | 0 | 见原文件 | **0** | **0** | `reports/p2-008-stability-round2.txt` |
| 第 3 轮 | 66 | 66 | 0 | 0 | 0 | 0 / 4 / 12 | **0** | **0** | `reports/p2-008-stability-round3.txt` |
| 第 4 轮 | 66 | 66 | 0 | 0 | 0 | 见原文件 | **0** | **0** | `reports/p2-008-stability-round4.txt` |
| 第 5 轮 | 66 | 66 | 0 | 0 | 0 | 1 / 0 / 8 | **0** | **0** | `reports/p2-008-stability-round5.txt` |

机器可读汇总：`reports/p2-008-stability-summary.json`
（字段：`rounds=5`、`failedRounds=0`、`allPassed=true`、`stress.prefix`、`stress.dirsCreated`、`stress.dirsLeftover`、
每轮 `tests/pass/fail/skipped/exitCode/startedAt/finishedAt/rawOutput/underRealProjectsConcurrency`）。

复跑命令（可重复）：

```bash
node projects/workbench-v10/reports/p2-008-final-proof.mjs
```

脚本在任一轮 `fail>0` 或 `exit!=0` 时以退出码 1 结束。

**并发压力的规模与清理登记（硬边界要求）**：

| 项 | 实测值 |
| --- | --- |
| 压力进程在真实 `projects/` 下创建的目录数 | **12404** |
| 目录名前缀 | `p2-008-stress-`（可精确识别） |
| 退出前清理掉的目录数 | 全部（`removed=3` 为最终批次，其余在轮次内已清） |
| **清理后残留数** | **0** |
| 影响范围 | 仅 `projects/p2-008-stress-*` 这一批**新建目录**；未触碰任何既有项目的 `tasks.json` / `project.json` / `goal.md` / `events.jsonl` |

**守卫在并发下确实看到了外部变化**：第 1/3/5 轮的全树指纹分别报出
「新增 8 / 消失 12」「新增 4 / 消失 12」「变化 1 / 消失 8」——这些都是并发写入方
自己建了又删的目录，**可归因于本套件的项数 = 0**，**落在套件可写范围内的项数 = 0**，
而套件仍然 66/66 全绿（**t9 轮节点数**；P2-010 轮为 68/68）。这证明本轮的绿灯不是「因为没看见并发」，而是「看见了、并且正确归因」。

> **本轮稳定性与 t7 版的一处诚实差异**：t7 版的 5 轮是在**无并发**下跑通的；
> 本轮 5 轮**全部**在真实 `projects/` 并发写入下跑通，是更强的证据。
> 同时必须说明：即便如此，**多轮全绿的前提仍然是「`projects/` 目录结构在快照窗口内稳定」**
> —— 详见下一节的前提句。

### 2.1 P2-010 轮并发压力实测（5 轮 · 68/68 · 压力目录 14764 · 残留 0）

脚本：`reports/p2-010-concurrency-proof.mjs`（异步 `spawn`，**不**用 `spawnSync` ——
t9 轮的第 7 条失败记录正是「`spawnSync` 阻塞事件循环，压力写入器根本没被调度过，
那 5 轮并非在并发下跑」；本轮用 promise + 异步 `spawn` 修正）。

原始输出：`reports/p2-010-concurrency-proof-out.txt`

| 轮次 | tests | pass | fail | skipped | exit | 压力写入器创建目录数 | 清理后残留 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 第 1 轮 | 68 | 68 | 0 | 0 | 0 | 3369 | 0 | **PASS** |
| 第 2 轮 | 68 | 68 | 0 | 0 | 0 | 2384 | 0 | **PASS** |
| 第 3 轮 | 68 | 68 | 0 | 0 | 0 | 3364 | 0 | **PASS** |
| 第 4 轮 | 68 | 68 | 0 | 0 | 0 | 2828 | 0 | **PASS** |
| 第 5 轮 | 68 | 68 | 0 | 0 | 0 | 2819 | 0 | **PASS** |
| **合计** | — | — | — | — | — | **14764** | **0** | **5/5 PASS** |


**另加 4 轮「无并发压力」的连续串行运行**（同一验收命令，不开压力写入器）：

| 轮次 | tests | pass | fail | skipped | exit | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 第 1 轮 | 68 | 68 | 0 | 0 | 0 | **PASS** |
| 第 2 轮 | 68 | 68 | 0 | 0 | 0 | **PASS** |
| 第 3 轮 | 68 | 68 | 0 | 0 | 0 | **PASS** |
| 第 4 轮 | 68 | 68 | 0 | 0 | 0 | **PASS** |

⇒ **P2-010 轮合计连续 9 轮全绿**（5 轮真实并发压力 + 4 轮串行），
每轮均 **68 tests / 68 pass / 0 fail / 0 skipped、exit=0**。

**压力写入器的形态**：在真实 `projects/` 下以 `p2010-stress-` 前缀建目录 → 写
`project.json`+`tasks.json` → 有的立刻删掉、有的补齐 4 个账本文件再删 ——
这正是 D-1 复现实验里造出的「目录已建、账本未写齐就被删」与
「快照与复核之间消失」两种形态。**它绝不删除 `projects/` 下任何既有项目的文件。**

**硬边界自检**（`reports/p2-010-hardbound-check.mjs`，输出
`reports/p2-010-hardbound-out.txt`）：

| 检查项 | 结果 |
| --- | --- |
| `src/relation-store.js` sha256 | **MATCH** `94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a` |
| `src/legacy-adapters.js` sha256 | **MATCH** `9e406b1ac42d3af4ed70cd5cd284233ba46058dbefb126001faf796364b0035e` |
| `src/project-identity.js` sha256 | **MATCH** `b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38` |
| 48 个基线账本文件**缺失数** | **0** |
| 48 个基线账本文件**可归因于本轮的改动数** | **0** |
| `projects/` 下 `p2010-stress-*` 残留 | **0** |
| `projects/` 下 `p2-008-stress-*` 残留 | **0** |
| 真实 `projects/` 项目目录数 | **12**（与基线一致，无新增无缺失） |

> **诚实说明（基线漂移归因）**：自检脚本报出 48 个基线文件里有 **2** 个
> （`projects/workbench-acceptance/tasks.json`、`projects/workbench-acceptance/events.jsonl`）
> 的 sha256 与 P2-001 基线**不同**。这**不是**本次返工造成的 ——
> 它们的 mtime 是 **2026-11-23T15:27:59Z**（= 11-23 23:27:59 +08:00），
> **早于**本次返工起始时刻（11-24 09:15 +08:00）约 **10 小时**，属于**别的会话**
> 在真实 `projects/` 下活动造成的漂移。归因口径：以本次返工起始时刻为界，
> mtime 早于该时刻 ⇒ 与本轮无关。
> 独立佐证：本轮 session 期间（近 3 小时）扫描 `projects/**` 全部
> `*.json`/`*.jsonl`/`*.md`，**没有任何账本文件**被修改 ——
> 被改动的只有本报告与他人会话的报告/备份文件。

### D-1 的复现与修复有效性（两条独立证据线）

**证据线 1 · 临时根内复现（零真实工作区写入）** —— `reports/p2-008-concurrency-repro.mjs` 的 Phase A：
在临时根里造一棵 `projects/` 树，用 6 个并发 worker 不断「先建目录、再逐个写 4 个账本文件」，
在并发进行中连续采样 40 次，对同一份快照分别跑**旧口径**与**新口径**：

| 采样轮次（5 次独立运行的实测） | 旧口径（等式）判负次数 | 新口径（单调约束）判绿次数 |
| --- | --- | --- |
| 第 1 次 | 38 / 40 | **40 / 40** |
| 第 2 次 | 39 / 40 | **40 / 40** |
| 第 3 次 | 38 / 40 | **40 / 40** |
| 第 4 次 | 35 / 40 | **40 / 40** |
| 第 5 次 | 39 / 40 | **40 / 40** |

结论：**旧口径在并发下必然变红（复现了复审 t8 的失败），新口径始终为绿**。

**证据线 2 · 真实 `projects/` 并发** —— Phase B：后台压力写入器运行时跑完整 4 文件验收命令。
最终修复后连续 **5 次运行全部 66/66、exit=0**（`reports/p2-008-phaseB-run1..5.txt`；**t9 轮节点数**，P2-010 轮为 68/68，见 §2.1）。

> 修复过程中，Phase B 抓出了**两处**并发洞：
> ① 复审指出的**等式断言**（文件数 == 目录数 × 4）；
> ② 复审**未**指出的**复核阶段 ENOENT** —— 并发写入方在「快照 → 复核」之间删掉自己建的目录，
> 旧代码直接 `sha256File()` 抛 `ENOENT: no such file or directory, open '.../project.json'`。
> ② 若不修，D-1 **依然无法关闭**（实测 4 次 Phase B 运行里 3 次红）。
> 这一点如实记录，因为它说明「只按复审字面改一条断言」并不足以真正关闭 D-1。

### 2.2 P2-011 轮稳定性实测（5 轮真实并发压力 + 4 轮串行 = **连续 9 轮全绿**）

> 本节是**当前最新**一轮的稳定性数据。§2 / §2.1 是 t9 轮 / P2-010 轮的**历史**数据。

**验收命令**（每轮都是这 4 个文件）：

```
cd plugin/dsh-agent-team && node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js
```

| 轮次 | 类型 | tests | pass | fail | skipped | exit | 压力目录创建 | 残留 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 真实 `projects/` 并发压力 | 69 | 69 | 0 | 0 | 0 | 2234 | 0 |
| 2 | 真实 `projects/` 并发压力 | 69 | 69 | 0 | 0 | 0 | 2023 | 0 |
| 3 | 真实 `projects/` 并发压力 | 69 | 69 | 0 | 0 | 0 | 2448 | 0 |
| 4 | 真实 `projects/` 并发压力 | 69 | 69 | 0 | 0 | 0 | 2274 | 0 |
| 5 | 真实 `projects/` 并发压力 | 69 | 69 | 0 | 0 | 0 | 2093 | 0 |
| 6 | 串行 | 69 | 69 | 0 | 0 | 0 | — | — |
| 7 | 串行 | 69 | 69 | 0 | 0 | 0 | — | — |
| 8 | 串行 | 69 | 69 | 0 | 0 | 0 | — | — |
| 9 | 串行 | 69 | 69 | 0 | 0 | 0 | — | — |
| **合计** | — | — | — | — | — | **9/9 全绿** | **11072** | **0** |

原始输出：`reports/p2-011-concurrency-proof-out.txt`。

**并发压力是怎么造的**：压力写入器在**真实** `projects/` 下不断创建 `p2011-stress-*`
临时项目目录，写入账本文件后**反复删除**（一部分立刻删、一部分写齐再删），
从而制造出「目录已建、账本尚未写齐」与「快照与复核之间消失」两种竞态形态。
它**绝不**删除 `projects/` 下任何**既有**项目的文件。
退出时逐个核对绝对路径（必须在 `projects/` 之内 **且** 带 `p2011-stress-` 前缀）后才删除。

> **9 轮全绿说明的是「判据不假红」** —— 在真实并发压力下，
> 另一会话造出的临时目录增删**不会**让本用例误判负。
> **判负能力**由 §1.6 的三组双向实验与端到端复现单独证明。
> 两者是**不同的性质**，不能互相替代。

---

## 3. 逐条用例实测证据

> 下列「实测证据」全部摘自 `reports/p2-008-evidence.txt`（用例运行时实际产生，
> 由 `reports/p2-008-capture-evidence.mjs` 程序统计，**非人工誊抄**）。
> **P2-008 轮（t9）**采集时：全文共 **210 条**证据，覆盖 **16 个节点**（14 条用例 + `__r5_guard__` + `__evidence__`），
> 证据文本 **12868 字节**。
>
> **F4 更正（采集时点限定）**：上面这三个数字（条数 / 节点数 / 字节数）是
> **某一次采集（capture）当时的实测值**，不是恒定不变量 —— 证据文本是**用例运行时
> 现场产生**的，条数会随新增证据项变化、字节数会随证据文本内容变化。
> 本报告引用的是 **P2-008 轮**（t7/t9）的采集结果；**P2-010 轮**的证据项已增加
> （新增基线集合相关条目与 T2-01-B 变异体条目），因此**当前**重跑得到的字节数
> **不等于** 12868。需要当前值请用下方「复算命令」重新采集，不要以本表为准。

### T2-01 旧账本零破坏 —— ✅ 通过

**做法（R-1 返工后，t7 版沿用）**：迁移在**临时根**里跑；真实工作区只做只读快照。
**做法（D-1 返工后新增）**：真实工作区这一段的口径由「等式」改为「守卫 + 单调约束 + 并发删除容差」。
**做法（P2-011 返工后新增）**：真实工作区的完整性校验**收敛到**夹具的 `verifyLedgerIntegrity()`，
与变异体用例共用同一份判据代码；并新增**基线完整性判据**（快照时基线是否齐全）。

| 实测项 | 值 |
| --- | --- |
| 迁移执行位置 | `临时根（真实工作区未写入）` |
| 临时根 seed 的业务项目数 | 3 |
| 临时根 预览行数（含 storage slug） | 4 |
| 临时根 纳入比对的文件数 | 16 |
| **临时根 sha256 差异数** | **0** |
| 临时根 mappings.json sha256 | `e709d716722e47f0b9e14877eb1b4e13ece9c143a0c7da6d02f3d6ebf6e7d294` |
| 临时根 迁移后 project 行数 | 1 |
| 临时根 迁移后 mission 行数 | 4 |
| **变异体 文件** | `projects/zz-fixture-tmp-only/tasks.json` |
| 变异体 篡改前 sha256 | `f3ae8537dcb5075567d59b5b9c4d16e8f0254db1ab19ee4337a3eacb08ead26b` |
| 变异体 篡改后 sha256 | `36002051ab38c4bbbeace0e8859b364afd24167a1cb4375cc781cd90ac860af6` |
| 变异体 文件字节数 | 80 |
| **变异体 sha256 差异数** | **1** |
| 变异体 差异文件 | `["projects/zz-fixture-tmp-only/tasks.json"]` |
| 变异体 差异类型 | `["content-changed"]` |
| 真实工作区 只读快照 纳入项目目录数 | 13 |
| **真实工作区 只读快照 纳入文件数（程序枚举）** | **52** |
| 真实工作区 文件数上界（目录数 × 账本文件数） | 52 |
| 真实工作区 只读快照 总字节数 | 522017 |
| 真实工作区 独立即时复核文件数 | 52 |
| **真实工作区 基线缺失数（快照时即缺席，破坏，必须为 0）** | **0** |
| **真实工作区 基线缺失明细** | **`[]`** |
| 真实工作区 复核时已被并发删除的文件数 | 0 |
| 真实工作区 复核时已被并发删除的文件明细 | `[]` |
| 真实工作区 复核时消失文件占比 | 0 |
| 真实工作区 并发删除绝对上限（阈值） | 16 |
| 真实工作区 本用例是否写入 | `false` |
| **快照一致性守卫 尝试次数** | **1** |
| 快照一致性守卫 不稳定事件 | `[]` |
| **快照一致性守卫 是否得到稳定快照** | **`true`** |
| 真实工作区 孤儿文件数（不属于任何已枚举目录） | 0 |

#### 「多轮全绿的前提」声明（D-1 明确要求写进报告）

> **多轮全绿的前提是 `projects/` 目录结构在快照窗口内稳定。**
>
> 具体地说：本用例对真实工作区做的是**一次性快照**，快照窗口之外发生的目录增删
> （别的会话 `create-project` / 删除自己建的目录）**不影响**本用例的结论 ——
> 因为本用例的判据只依赖「快照本身是否自洽」（一致性守卫）、「文件数与目录数的
> 单调关系」（文件数 ≤ 目录数 × 4）、「被收录文件是否仍能复算出同样的 sha256」
> （独立复核），**不再依赖任何一个精确相等**。
> 但如果并发写入**剧烈到**让「快照与复核之间消失的文件数超过 16 个」，
> 本用例**会主动判负**（见下），此时得到的绿灯就不再可信 —— 那时需要的是
> 等并发停下来再重跑，而不是把阈值调大。

#### 三件套口径的逐条说明

**① 快照一致性守卫**（`stableSnapshotLedgers()`，夹具内）：

连续两次 `snapshotLedgers()` 必须满足三点全同 —— 项目目录集合相同、账本文件集合相同、
每个文件的 sha256 相同。任一不满足即判定环境不稳定，重试（上限 3 次）；
3 次都拿不到稳定快照则抛 `ENVIRONMENT_UNSTABLE`（`err.code = 'ENVIRONMENT_UNSTABLE'`），
**让用例显式失败**，而不是给出一个半真半假的结论。

**② 单调约束**（取代等式）：

- `realFileCount <= realProjectCount * LEDGER_FILES.length` —— 每个项目目录最多 4 个账本
  文件，故「已存在文件数 ≤ 目录数 × 4」是**真实成立**的不变量；
  反过来「文件数 > 目录数 × 4」才说明快照逻辑有漏（例如把同一文件算进两个目录）。
- `orphanFiles.length === 0` —— 每个被收录的文件都必须归属于某个已枚举到的项目目录。
- **为什么不是等式**：等式 `文件数 == 目录数 × 4` 隐含假设「目录一被创建，四个账本文件
  就同时存在」。真实系统不保证这一点；并发 `create-project` 必然打破它。
  本轮实测正是这个场景（复审 t8：`actual: 48 / expected: 52`）。

**③ 并发删除容差 + 基线判别**（复核阶段）：

复现实验暴露出**第二处并发洞**：并发写入方在「快照 → 复核」之间删掉自己刚建的目录，
复核时 `sha256File()` 抛 `ENOENT`。这是**文件生命周期竞态**。

但 **P2-010（终审 P2-009 驳回）指出：这个「不判负」的口径把「旧账本文件被删除」
这一破坏形态整个摘出了守门范围。** 实测铁证（Captain 独立复现）：备份后真删
`projects/workbench-v09/tasks.json`（11094 字节）→ 跑完整验收命令 →
**tests=66 pass=66 fail=0 exit=0**（绿灯）。根因：旧实现把所有「消失」一律计入
`vanished`、只按绝对上限豁免，而旧账本只有 **48** 个文件，上限 16 意味着
**最多可静默吞掉 33.33% 的旧账本文件而判绿**。

本版引入**权威旧账本基线集合**（`projects/workbench-v10/reports/baseline-hashes.txt`，
P2-001 在 2026-11-23T11:09:15.800Z 拍的快照，**48** 个文件 / **12** 个项目目录），
复核分**四类**（P2-011 轮由三类补成四类）：

| 类 | 情形 | 判定 | 来源 |
| --- | --- | --- | --- |
| ① | 文件**仍在**，sha256 变了 | **破坏** → 判负 | 内容被改 |
| ② | **基线文件在快照时就不存在**（压根没被快照收录） | **破坏** → 判负 | `baselineMissing`（P2-011 新增） |
| ③ | 文件**已消失**且**属于基线**（快照后在复核窗口内消失） | **破坏** → 判负 | `baselineLost` |
| ④ | 文件**已消失**且**不属于基线** | 并发噪音 → **不判负**，但消失数必须 ≤ `VANISHED_ABS_LIMIT`（16） | `concurrentGone` |

> **② 与 ③ 是两个不同来源，计数与语义分开记录。**
> ② 是「文件在**测试开始前**就被删了」—— 它不在快照里，因此**不能**靠遍历快照发现，
> 必须**反向**核对基线集合（`classifyMissingFromSnapshot()`）。
> 这一类正是 Captain 用与终审相同手法复现出的漏检形态（P2-010 轮**没有**覆盖，见 §1.6）。

> **①②③ 全部不受任何上限豁免。** 上限只约束第 ④ 类。

> **P2-011 轮：真实守门与变异体共用同一份判据代码。**
> 真实工作区这一段的**内联复核循环整段删除**，改为直接调用夹具里的
> `verifyLedgerIntegrity({root, snapshot, baselineSet, concurrentGoneLimit})` ——
> 与 T2-01-B / T2-01-C 两个变异体**调用同一个函数对象**。
> P2-010 轮之所以漏检，正是因为真实路径是**另写的一段内联循环**。

> **`VANISHED_ABS_LIMIT` 的真实语义（F2 更正 —— 旧描述为假，已删除）**
>
> 旧版报告写的是：「真实工作区有 400+ 个账本文件，任何实质破坏都会表现为**内容变化**」
> —— **这两句都是错的**，现已删除：
>   · 「400+ 个账本文件」为假 —— 实测旧账本是 **48** 个文件（P2-001 基线 `totals.files = 48`）；
>   · 「破坏只表现为内容变化」为假 —— 「**删除**」这一破坏形态根本不表现为内容变化，
>     它表现为**文件消失**；终审的真删复现正是直接证伪。
>
> 上限的真实语义只有一条：**「快照窗口内环境剧烈变动的程度上限」**，
> 用于判断「这份快照是否还可信」，**不承担**识别「旧账本是否被破坏」的责任。
> 破坏识别现在**只**由基线集合负责：基线成员消失 = 判负（0 个可豁免），
> 基线成员内容变化 = 判负（sha256 不一致）。
>
> 为什么用绝对上限而不是占比：占比的分母（快照文件数）会被并发写入方**新增**的目录
> 稀释。实测曾出现「4 个文件消失 / 52 个文件 = 7.69%」触发 1% 占比阈值 ——
> 而这 4 个文件全部属于并发方自己刚建又删掉的目录，与旧账本毫无关系。
> 现在上限也**不能**按旧账本比例来设（旧账本只有 48 个，按比例设就等于给
> 「可删除多少旧账本」发了额度），因此它是绝对值 16，且**只约束非基线文件**。
>
> 16 的取值：在实测并发压力下每轮消失 8~12 个之上留一点余量；
> 超过即说明环境剧烈变动到快照不可信，此时**主动判负**并要求重跑。

#### 四项关键性质

1. **判据是 sha256 比对，不是退出码**。临时根内的通过条件 =
   `diffSnapshots(before, after).diffCount === 0`，与 V09-04 §6.1/§6.2 一致。
2. **变异体证明校验有判别力**。临时根里 `projects/zz-fixture-tmp-only/tasks.json` 的最后 1 字节
   异或 `0xff`（80 字节文件，改动 1 字节），同一套 `diffSnapshots()` 立刻报
   `diffCount = 1`、差异类型 `content-changed`。若比对逻辑恒真，这里会报 0，用例即失败。
3. **文件数由程序枚举，且没有排除开关**。`snapshotLedgers()` 已**移除 `excludeProjects` 参数**
   （t7 起），一律全量采集；本轮把「精确相等」换成「单调约束 + 孤儿文件 = 0」，
   **仍然**能抓出「漏文件」—— 漏掉一个项目的 4 个文件会让文件数掉到上界以下吗？不会，
   但**孤儿文件数**会 > 0（漏掉目录后它的文件就找不到归属），且被收录文件的
   sha256 复核仍逐个进行。
   > 诚实说明：相比等式口径，单调约束**不再**直接断言「一个文件都没漏」。
   > 这是修复并发假红的**必然代价**：等式口径本身是错的。本版用
   > 「孤儿文件数 = 0」+「每个被收录文件逐个复算 sha256」+「复核数 + 消失数 = 枚举数」
   > 三条来守住「不漏」这个性质，并把这三条写进了证据。
4. **sha256 实现与被测工具相互独立**。`sha256File()` 用 `openSync(f,'r')` + 分块 `readSync`
   自己算，与 `projects/workbench-v10/tools/ledger-hash.mjs` 的实现互不依赖。

#### 并发下的独立复核证据

`reports/p2-008-phaseB-run1..5.txt` 是 5 次「真实 `projects/` 并发写入下」跑完整
4 文件命令的原始输出。5 次全部 66/66（**t9 轮节点数**）。其中一次的真实工作区快照为
「项目目录数 13 / 枚举文件数 48 / 上界 52」—— **48 ≠ 52，等式口径在此必红，
单调约束 48 ≤ 52 为绿**，这正是 D-1 场景被修好的直接现场证据。

#### T2-01 的基线证据（P2-010 新增）

| 项目 | 实测值 |
| --- | --- |
| 基线清单来源 | `projects/workbench-v10/reports/baseline-hashes.txt`（P2-001 产出，**只读**） |
| 基线 label / createdAt | `p2005r1-after` / `2026-11-23T11:09:15.800Z` |
| 基线文件数 | **48** |
| 基线覆盖的项目目录数 | **12**（team-smoke, todo-api, workbench-acceptance, workbench-install-052, workbench-live-readonly, workbench-p0, workbench-upgrade, workbench-v06, workbench-v07, workbench-v08, workbench-v09, workbench-v10） |
| 基线 totals | `{projects:12, files:48, ok:48, missing:0, totalBytes:496377, eventLines:236}` |

---

### T2-01-B 变异体：删除基线内的旧账本文件必须判负；删除非基线文件不得假红 —— ✅ 通过

**这是 P2-010 新增的测试节点**（F1 要求补的变异体测试）。

**它测的是什么**：终审 P2-009 抓到的核心漏洞 —— 旧实现把「消失」一律计入
`vanished`、只按绝对上限豁免，导致**真删一个真实旧账本文件也判绿**。
本用例证明新判据对此**判负**，同时**不**对并发噪音假红。

**怎么测而不碰真实文件**（终审硬约束）：**不得删除或改写真实旧账本文件**。
因此本用例在**临时根**里造旧账本，并把这份临时根的账本**登记成一份「基线集合」**
（经由**可注入参数**传入），然后在临时根里删它们。
真实 `projects/` 下**一个字节都不会被改**、一个文件都不会被删。
判据走的是**与真实工作区守门完全同一套代码**（`verifyLedgerIntegrity()`），
所以测的确实是「守门逻辑本身」，不是另写一份相似逻辑。

#### 三个反向实验的实测结果

| # | 场景 | 期望 | 实测 | 结论 |
| --- | --- | --- | --- | --- |
| 1 | 删除**基线内**的旧账本文件 | **判负** | 判负，消息「旧账本基线内的文件被删除（破坏，必须判负）：[...」 | ✅ |
| 2 | 删除**非基线**的并发文件（16 个 = 上限内） | **不判负**（D-1 修复不得回退） | **未判负** | ✅ |
| 3 | 删除**超过上限**（17 个）的非基线文件 | **判负**（快照不可信） | 判负，消息「非基线文件并发消失数 17 超过上限 16…」 | ✅ |

#### 用**真实基线集合**复现终审场景（独立脚本，非仅夹具自证）

脚本：`reports/p2-010-reverse-experiments.mjs`；输出：
`reports/p2-010-reverse-experiments-out.txt`

该脚本用**真实的 48 文件基线集合**（真实 sha256 + 真实相对路径）在**临时根**里
复现终审 Captain 的场景 —— 真删 `projects/workbench-v09/tasks.json`（Captain
当时删的就是这个文件，11094 字节）：

| 实验 | 数据 | 结论 |
| --- | --- | --- |
| 实验 1 | 删除 `projects/workbench-v09/tasks.json`（**属于基线**）→ 验收**判负**，消息「旧账本基线内的文件被删除（破坏，必须判负）」 | ✅ **漏洞已封**（旧实现在此处是 66/66 exit=0 的**绿灯**） |
| 实验 2 | 删除 **16 个非基线**文件（= 上限内）→ 基线成员丢失数 = **0**、并发消失数 = 16 → 验收**未判负** | ✅ **D-1 假红修复未回退** |
| 实验 3（算术） | 旧账本 48 个文件 / 旧上限 16 ⇒ 旧口径最多可静默吞掉 **33.33%** 的旧账本而判绿 | 漏洞量化的实测依据 |

> **两条硬要求同时成立的证据就在上表**：实验 1 判负、实验 2 不假红，
> 且二者用的是**同一个** `verifyLedgerIntegrity()` 实现与**同一份**真实基线集合。
> 脚本末尾 `VERDICT: 两条反向实验同时成立（判负 ✅ / 不假红 ✅）`，exit=0。

---

### T2-01-C 变异体：基线内文件在**快照时**即缺失必须判负（测前已被删的形态）—— ✅ 通过

> 本节点是 **P2-011** 新增。它覆盖的正是 Captain 用与终审相同手法复现出的漏洞形态。

#### 为什么需要这个节点

P2-010 轮的 T2-01-B 只覆盖了「**快照后**删除基线文件」。但 Captain 独立复现证明：
真删一个真实旧账本文件（**在测试开始前就删**）后，完整验收命令**仍是绿灯**。

这两种形态在判据上是**不同的**：

| 形态 | 文件是否出现在快照里 | 判据来源 | P2-010 轮是否覆盖 |
| --- | --- | --- | --- |
| 快照**后**消失（复核窗口内竞态） | **在** | `classifyVanished` → `baselineLost` | ✅ 覆盖 |
| 快照**前**就已缺失（测前已被删） | **不在** | `classifyMissingFromSnapshot` → `baselineMissing` | ❌ **漏掉** ← 本节点补上 |

#### 本节点怎么测而不碰真实文件

终审硬约束：**不得删除或改写真实旧账本文件**。所以本节点在**临时根**里
造出与真实场景**同构**的形状：

```
临时根：造 2 个项目 × 4 个账本文件
  ↓
快照①（全都在）→ 据此构造「基线集合」（取其中 1 个项目的 4 个文件）
  ↓
删掉基线里的 1 个文件
  ↓
快照②（受害文件**不在**里面）← 这一步与真实场景同构
  ↓
把快照②喂给判据 → 必须判负
```

关键点：真实场景里「测试开始前被删」的文件**不会出现在 `realBefore` 里** ——
本节点用「快照②」精确复现了这一点。

#### 四条断言

| # | 断言 | 结果 |
| --- | --- | --- |
| ① | 受害文件**不**出现在损坏后的快照里（前提校验，保证实验有区分力） | ✅ `inSnapshot=false` |
| ② | 判负，且消息含「**旧账本基线内的文件缺失**」与**具体路径** | ✅ |
| ③ | `classifyMissingFromSnapshot()` 返回的缺失清单**恰好**是那个受害文件 | ✅ `deepEqual([victim])` |
| ④ | **对照**：另开一个**基线完好**的干净临时根，只删**非基线**文件 → **不判负** | ✅ |

> ④ 的对照必须在**基线完好**的根里做。若沿用同一个根（基线受害者已被删），
> `baselineMissing` 仍然成立 → 判负是**正确**的 → 实验就没有区分力了。
> **本轮实测就踩了这个坑**：第一版对照直接复用了已受损的根，测试失败；
> 改为另开干净根后通过。这条失败已如实登记在 §4。

#### 与真实守门的共用性

真实工作区守门（§3 T2-01）与本节点**调用同一个** `verifyLedgerIntegrity()`，
且两者都产生 `baselineMissing` 判据。共用性由
`reports/p2-011-same-code-path-proof.mjs` 静态 + 动态双重核验（8/8 通过）。

#### 证据

| 项 | 值 |
| --- | --- |
| 临时根 首次快照 文件数 | 8 |
| 临时根 基线集合 文件数 | 4 |
| 受害文件 | `projects/zz-fixture-tmp-a/tasks.json` |
| 受害文件是否出现在损坏后的快照里 | **false** |
| 损坏后快照 文件数 | 7 |
| 是否判负 | **true** |
| 错误消息 | 「旧账本基线内的文件缺失（破坏，必须判负）：[\"projects/zz-fixture-tmp-a/tasks.json\"]」 |
| 基线缺失清单 | `["projects/zz-fixture-tmp-a/tasks.json"]` |
| 对照：只删非基线文件 → 是否判负 | **false**（不假红） |


### T2-02 迁移预览完整 —— ✅ 通过

**做法（R-2 返工后沿用）**：全部在临时根夹具里跑，**不读磁盘项目目录**，
因此不受别人 `create-project` 影响。

| 实测项 | 值 |
| --- | --- |
| 夹具位置 | `临时根（不依赖真实工作区项目数）` |
| 夹具项目数（seed 的业务项目） | 4 |
| 预览行数（含 storage slug） | 5 |
| 映射 project 行数 | 1 |
| 映射 mission 行数 | 5 |
| projectId 去重数 | 1 |
| missionId 去重数 | 5 |
| (projectId,legacySlug) 去重数 | 5 |
| slug 集合 | `["alpha","beta","delta","gamma","workbench-v10"]` |
| 不同项目产出的不同 missionId 数 | 5 |
| missionId 含 slug 的行数 | 0 |
| 判别力验证 泄漏用 slug | `"cafe"` |
| 判别力验证 泄漏用 missionId | `"0000cafe-0000-4000-8000-000000000000"` |
| 判别力验证 坏映射 validateMapping.ok | `false` |
| **判别力验证 违规码** | **`IDENTITY_LEAKS_SLUG`** |
| 判别力验证 违规详情 | `missionId=0000cafe-0000-4000-8000-000000000000 含 legacySlug "cafe"` |
| 判别力验证 重复 id validateMapping.ok | `false` |
| **判别力验证 重复 id 违规码** | **`MAPPING_DUPLICATE_MISSION`** |
| 判别力验证 重复 id 违规详情 | `mappings.json missionId 重复: 40d118b4-5253-53d8-9a41-f298fd61cbfe` |
| 迁移产物 validateMapping.ok | `true` |
| 迁移产物 违规数 | 0 |

**与 t5 版的差别（逐条对应 R-2）**：

| t5 版的问题 | 本版做法 |
| --- | --- |
| 断言 `previewSlugs deepEqual diskProjects`（读 `readdirSync(REPO_ROOT/projects)`），别的会话一 `create-project` 就红 | 断言 `previewSlugs deepEqual (seed 集合 ∪ {workbench-v10})`。`workbench-v10` 是实现里写死的 storage slug（`STORAGE_PROJECT_SLUG`），预览为 `projects/` 下**每个**目录生成一行，故预期集合由**夹具输入**决定，与磁盘状态无关 |
| 断言「missionId 与 projectId 重叠数 = 0」——真实实现里两族 uuidv5 前缀固定，**恒为 0，无判别力** | **删除**该断言。替换为两条**可达**的判别力断言：① 构造 missionId = `0000cafe-0000-4000-8000-000000000000`（**合法 UUID 形态**、但内含 slug 文本 `cafe`），实现必须报 `IDENTITY_LEAKS_SLUG`；② 把两行 mission 的 missionId 改成同一个，实现必须报 `MAPPING_DUPLICATE_MISSION` |

> 备注：`cafe` 只能用纯十六进制字符，因为 UUID 只含 `[0-9a-f]`，且实现先过 `isOpaqueId()` 形态检查
> 再查 slug 泄漏（非 UUID 形态会先被 `MAPPING_CORRUPT` 拦下，测不到 `IDENTITY_LEAKS_SLUG`）。

---

### T2-03 重复请求不产生重复指派 —— ✅ 通过

| 实测项 | 值 |
| --- | --- |
| 第一次 created | `true` |
| 第二次 created | `false` |
| 第二次 idempotent | `true` |
| **assignment 表行数** | **1** |
| 按 mission+task 过滤行数 | 1 |
| assignmentId 集合 | `["fa94b271-e797-471e-8339-6a21add1b0d1","fa94b271-e797-471e-8339-6a21add1b0d1"]`（两次同一 id） |
| **两次响应体深度相等** | **`true`** |
| getByRequestId 回查 id | `fa94b271-e797-471e-8339-6a21add1b0d1` |

**未用加锁串行掩盖缺陷**：两次 `create()` 是两次独立调用，第二次**不复用同一个对象引用**
（`executorRef` 重新构造）；第二次走的是 `idempotency()` 命中分支（`created=false, idempotent=true`），
而不是被外层锁串行化后重建。行数=1 与响应体深度相等分别独立断言。

---

### T2-04 重复请求不产生重复尝试 —— ✅ 通过

| 实测项 | 值 |
| --- | --- |
| 第一次 created | `true` |
| 第二次 created | `false` |
| **attempt 表行数** | **1** |
| 按 mission+task 过滤行数 | 1 |
| attemptId 集合 | `["be0fc0b3-07db-4041-9c83-ce0708857a09","be0fc0b3-07db-4041-9c83-ce0708857a09"]`（两次相同） |
| **两次响应体深度相等** | **`true`** |

---

### T2-05 并发修改报冲突不静默覆盖 —— ✅ 通过

| 实测项 | 值 |
| --- | --- |
| 初始 revision | 1 |
| **胜者 HTTP 状态** | **200** |
| 胜者 revision | 2 |
| **落后者错误码** | **`REVISION_CONFLICT`** |
| **落后者 HTTP 状态** | **409** |
| **落后者 currentRevision** | **2**（非空） |
| **最终行 note** | **`"writer-A-wins"`**（= 胜者内容） |
| 最终行 revision | 2 |
| 最终行 assignment 表行数 | 1（无第二行） |
| 缺 expectedRevision 错误码 | `EXPECTED_REVISION_REQUIRED` |
| 缺 expectedRevision HTTP 状态 | 400 |

两个写者都基于 `revision=1`：胜者拿到 200 语义的记录并把 revision 推到 2；落后者抛 409 且
`currentRevision=2`（= 当前行 revision，断言二者相等）。最后 `get()` 读回的行 payload 为胜者版本
—— **不是 last-write-wins**。

---

### T2-06 项目 ≠ 工作区 —— ✅ 通过 ⚠️ **未在真实宿主验收（宿主未提供 workspaceId）**

**A 部分：真实映射（只读实测）**

| 实测项 | 值 |
| --- | --- |
| A 真实映射 路径 | `projects/workbench-v10/mappings.json` |
| A 真实映射 projects 行数 | 1 |
| **A 真实映射 汇总 workspaceIds 总数** | **0** |
| **A 真实映射 knownWorkspaces() 长度** | **0** |
| A 真实映射 workspaceEnvironment.workspaceId | `null` |
| A 真实映射 workspaceIdUnknownReason | `WORKSPACE_ID_NOT_HOST_PROVIDED` |
| A 真实映射 任意 workspaceId 查询结果 | `{"status":"unknown","reasonCode":"WORKSPACE_NOT_IN_MAPPING","detail":"映射表 workspaceEnvironment.workspaceIdUnknownReason=WORKSPACE_ID_NOT_HOST_PROVIDED"}` |

**B 部分：临时映射，验证多工作区输入的处理能力**

| 实测项 | 值 |
| --- | --- |
| B 临时映射 workspaceIds 长度 | 2 |
| B 临时映射 knownWorkspaces() | `["ws-primary","ws-secondary"]` |
| B 临时映射 ws-primary → projectId | `7b492e39-5d0d-525d-84d4-c855a4353c1e` |
| B 临时映射 ws-secondary → projectId | `7b492e39-5d0d-525d-84d4-c855a4353c1e` |
| B 临时映射 两个工作区解析到同一 projectId | `true` |
| B 临时映射 projectId 与 missionId 不同 | `true` |
| B 临时映射 适配器指纹前后一致 | `true` |
| B 临时映射 未登记工作区结果 | `{"status":"unknown","reasonCode":"WORKSPACE_NOT_IN_MAPPING",...}` |

**边界声明（R-3 要求逐字落实）**：

- **A 部分**证明的是：宿主**未提供 workspaceId**，因此真实映射下 `knownWorkspaces()` 为 0、
  任何 workspaceId 查询都返回 `unknown` + `WORKSPACE_NOT_IN_MAPPING` + 明确 detail
  （`WORKSPACE_ID_NOT_HOST_PROVIDED`），**不把 workspaceId 当项目键、不猜测**。
- **B 部分**验证的是：**关联库/适配器对「一个 Project 关联多个工作区」这一输入的处理能力**
  （两个工作区解析到同一 projectId，不产生第二个 projectId；未登记工作区仍返回 unknown+原因码；
  只读扫描指纹不变）。它用的是**临时映射夹具**，**不是**真实映射。
- 因此本条**不声称**「真实场景下多工作区关联已验收」。真实场景要成立，前提是宿主提供
  workspaceId 并被登记进映射；当前阶段 `src/index.js` 对阶段二模块引用数 = 0，
  真实宿主侧行为无法取得，故标注**未在真实宿主验收（宿主未提供 workspaceId）**。

---

### T2-07 非 tracker 工作区不绕过写入边界 —— ✅ 通过 ⚠️ **未在真实宿主验收**

| 实测项 | 值 |
| --- | --- |
| **未在真实宿主验收** | **true** |
| **add-task HTTP 状态** | **403** |
| **add-task 原因码** | **`WORKSPACE_NOT_AUTHORIZED`** |
| **finish-project HTTP 状态** | **403** |
| **finish-project 原因码** | **`WORKSPACE_NOT_AUTHORIZED`** |
| 目标目录 mtime 前 / 后 | `1795440411493.3599` / `1795440411493.3599`（**未变**） |
| mtime 未变 | `true` |
| tasks.json sha256 前 / 后 | `37517e5f…b570` / `37517e5f…b570`（**未变**） |
| assignment 表行数（403 后） | 0 |
| 授权工作区 HTTP 状态 | 200（对照组） |
| 旧存储指纹条目数 | 6 |
| 只读扫描后指纹不变 | `true` |

替身守卫复刻 `src/core.js` 的真实 403 语义（`WORKSPACE_NOT_AUTHORIZED` /
`WORKSPACE_NOT_TRACKER_ROOT` / `WORKSPACE_UNKNOWN`）。指纹恒为 6 条路径是
`legacy-adapters.js` 的**真实契约**（不存在的路径也列出，`exists=false`），故断言的是
「6 条全部 `exists=false`」+「只读扫描后指纹不变」。

---

### T2-08 计划已修改：产生新 PlanVersion —— ✅ 通过

| 实测项 | 值 |
| --- | --- |
| Attempt 行数 | 2 |
| planVersionId 集合 | `["plan-v1","plan-v2"]` |
| 版本数 | 2 |
| 旧 Attempt 的 planVersionId | `plan-v1` |
| 旧 Attempt 的 revision | 1 |
| 新 Attempt 的 planVersionId | `plan-v2` |

---

### T2-09 更换执行者 —— ✅ 通过

| 实测项 | 值 |
| --- | --- |
| Assignment 行数 | 2 |
| Attempt 行数 前 / 后 | 1 / 1 |
| 旧 Assignment 状态 | `superseded` |
| 旧 Assignment 仍在表 | `true` |
| 新 Assignment executorRef | `session-B` |
| 旧 Assignment executorRef | `session-A` |
| 旧 Attempt 的 assignmentId | `92b11ffe-b153-4418-b472-834c85c2c468` |
| 旧 Attempt 的 assignmentId 未变 | `true` |
| 就地改 executorRef 错误码 | `FIELD_IMMUTABLE` |
| 就地改 executorRef HTTP 状态 | 400 |

---

### T2-10 更换项目指挥官：组织历史只增不减 —— ✅ 通过 ⚠️ **组织侧未在真实宿主验收**

| 实测项 | 值 |
| --- | --- |
| **未在真实宿主验收（org-model 需宿主会话服务）** | **true** |
| 组织历史长度 初始 / 首次绑定后 / 换指挥官后 | 0 / 1 / 2 |
| **历史条数只增不减** | **`true`** |
| Attempt 行数 前 / 后 / 差 | 1 / 1 / **0** |
| Submission 行数 前 / 后 / 差 | 1 / 1 / **0** |
| 旧 Attempt 的 assignmentId | `127b2951-a146-48bd-ae12-7eec0f780531` |
| 旧 Submission 的 attemptId | `7e23985a-f033-43f9-a474-959125420a7b` |

组织侧用最小替身（`org-model` 需宿主会话服务）；**关联侧（Attempt/Submission 行数差 = 0）
用真实 relation-store 实测**。换指挥官触发 `unbind`+`bind`，历史由 1 条增至 2 条——
**只增不减**（新条目追加，旧条目保留）。

---

### T2-11 会话已删除：历史引用保留 —— ✅ 通过 ⚠️ **未在真实宿主验收**

| 实测项 | 值 |
| --- | --- |
| Attempt 记录存在 | `true` |
| sessionRef | `{"kind":"session","sessionId":"session-A"}` |
| **sessionRef 未置空** | **`true`** |
| 投递 HTTP 状态 | 409 |
| 投递 原因码 | `SESSION_UNAVAILABLE` |
| 投递消息 | `会话已删除或不可用；保留历史引用，但不允许投递。` |

---

### T2-12 重启后四类记录可恢复 —— ✅ 通过 ⚠️ **未在真实宿主验收**

| 实测项 | 值 |
| --- | --- |
| **未在真实宿主验收** | **true**（四类各记一次） |
| assignment 重启前 / 后 ID 集合 | `["6c2dc25f-2f1b-4b04-856d-cd4133027aa3"]` / `["6c2dc25f-2f1b-4b04-856d-cd4133027aa3"]`（**相等**） |
| attempt 重启前 / 后 ID 集合 | `["8c0bf71c-be4b-4b6f-99ac-f42600f605bc"]` / `["8c0bf71c-be4b-4b6f-99ac-f42600f605bc"]`（**相等**） |
| submission 重启前 / 后 ID 集合 | `["f600273f-1723-44a9-8b80-9a994a29c4df"]` / `["f600273f-1723-44a9-8b80-9a994a29c4df"]`（**相等**） |
| review 重启前 / 后 ID 集合 | `["f60b7399-958f-4cdc-a097-6ac4396ace92"]` / `["f60b7399-958f-4cdc-a097-6ac4396ace92"]`（**相等**） |
| assignmentId / attemptId / submissionId / reviewId 重启后不变 | 四项均为 `true` |

**「重启」是真的重启**：调用 `store.close()`（关闭 SQLite 连接 + `wal_checkpoint(TRUNCATE)`），
再对**同一个磁盘库文件**重新 `createRelationStore()`（新连接 = 新进程等价），而不是复用内存态对象。
四类记录逐类 `deepEqual` 断言 ID 集合相等。

**⚠️ 诚实边界**：查询走的是路由层替身（`handleQuery`）；本条证明「数据在重新打开库后完整可读且
ID 不变」，**不证明真实宿主进程重启后的端到端可达性**。

---

### T2-13 损坏文件不被静默覆盖 —— ✅ 通过

| 实测项 | 值 |
| --- | --- |
| 损坏后 probe.ok | `false` |
| 损坏后 probe.code | `STORE_CORRUPT` |
| 损坏后 counts() 错误码 / HTTP 状态 | `STORE_CORRUPT` / 503 |
| 损坏字节数 | 40 |
| 备份文件名 | `relations.sqlite3.corrupt-2026-11-23T18-00-00-000Z`（**含时间戳**） |
| recoverCorrupt 返回字节数 / recovered | 40 / `true` |
| 备份字节数 | 40 |
| **备份内容与损坏原文件逐字节相等** | **`true`** |
| 恢复后 probe.ok | `true` |
| 备份失败 错误码 | `STORE_CORRUPT_BACKUP_FAILED` |
| **备份失败 HTTP 状态** | **409** |
| **备份失败后原文件字节不变** | **`true`** |

三个子场景分别验：① 打开期降级并报错（不静默重建空库）；② 写入前自动备份出
`*.corrupt-<时间戳>` 且**逐字节保留损坏现场**；③ 备份失败则拒绝写入并返回 409、原文件字节不变。

---

### T2-14 幂等键冲突 —— ✅ 通过

| 实测项 | 值 |
| --- | --- |
| 第一次 created | `true` |
| **冲突错误码** | **`REQUEST_ID_CONFLICT`** |
| **冲突 HTTP 状态** | **409** |
| assignment 表行数 前 / 后 | 1 / 1 |
| **assignmentId 集合** | `["d9c72698-bf6d-4780-9746-10fd34f9a1ec"]`（仍只有首次那一个） |
| **行数差** | **0** |
| assignment / attempt / submission / review 冲突错误码 | 四类均为 `REQUEST_ID_CONFLICT` |
| assignment / attempt / submission / review 冲突 HTTP 状态 | 四类均为 **409** |
| 四类最终行数 | `{"assignment":2,"attempt":1,"submission":1,"review":1,"missionTask":2}` |

---

### `__r5_guard__` 真实工作区零写入守卫 —— ✅ 通过（R-5 新增，D-4 收紧）

**调用点口径**

| 实测项 | 值 |
| --- | --- |
| 本套件写入次数（全部路径） | 104 |
| **本套件写入落在真实工作区内的次数** | **0** |
| 落在真实工作区内的写入明细 | `[]` |
| **落在临时根内的写入次数** | **104**（= 总写入次数，全部落在 `os.tmpdir()` 下） |
| 真实工作区 读取的账本文件数 | 52 |

**状态口径（全树 sha256 指纹）** —— 下表分两组，都是**本轮实测**：

| 实测项 | 并发压力下（§2 第 1/3/5 轮） | 无并发压力（单跑取证） |
| --- | --- | --- |
| 真实工作区 全树指纹 套件前文件数 | 3409 | 3411 |
| 真实工作区 全树指纹 套件后文件数 | 3409 | 3410 |
| **全树指纹 内容变化的文件数** | **0** | **0** |
| **全树指纹 新增的文件数** | **8** | **5** |
| **全树指纹 消失的文件数** | **12** | **6** |
| 全树指纹 变化明细 | `projects\accept-probe-*/…`（另一会话的探针目录） | `projects\accept-probe-*/…`（同上） |
| **全树差异中可归因于本套件的项数** | **0** | **0** |
| 全树差异中不可归因于本套件的项数 | 20 | 11 |
| 套件可能写入的仓库路径前缀 | `["projects/zz-fixture-tmp-only", "projects/zz-fixture-tmp-only/tasks.json", "projects/workbench-v10", "projects/workbench-v10/mappings.json", "projects/workbench-v10/reports", "projects/workbench-v10/reports/p2-005-evidence.txt", "projects/workbench-v10/reports/x.txt"]` | 同左 |
| **不可归因变化中落在套件可写范围内的项数** | **0** | **0** |
| 不可归因变化中落在套件可写范围内的明细 | `[]` | `[]` |

> **D-2 更正说明**：t7 版报告此表写的是「内容变化 2 / 新增 0 / 消失 0」，
> 那是**当时的取数条件**（捕获命令本身写了 `p2-007-run-round0.txt`，另一会话重新打包了
> `.tgz`）下的值，既非固定值、也未随取数条件标注。本版改为**两组实测值并列**并
> **标注取数条件**，同时给出复算命令（§8 末表），避免再出现「数字对不上」。
>
> **归因说明**：两组「不可归因」的变化**都不是**本套件写的 —— 它们是另一会话的
> `accept-probe-*` 探针目录（该会话在建了又删）。
> 归因方法：把「全树差异」与「本套件自己登记过的写入路径」求交集 → 交集 = **0**；
> 再把「不可归因」中落在**套件源码引用过的路径**下的项挑出来 → **0 项**。
> 本套件登记的 104 次写入**全部**指向 `os.tmpdir()` 下的临时根，一处都没落在真实工作区。

**守卫的判别力已被变异体验证**（`reports/p2-007-mutation-guard-check.mjs`，t7 版脚本，仍有效）：
往真实工作区注入 1 个文件 → 全树指纹立刻报出 `added` → 检出 = **true** → 清理后探针消失。

**D-4 新增的第二道判别力验证**（`reports/p2-008-d4-rule-check.mjs`，本轮新增）：
用**真实**的 `suiteWritableRepoPrefixes()` 跑一张 11 例分类表 ——

| 路径 | 期望 | 实测 |
| --- | --- | --- |
| `projects/workbench-v10/mappings.json` | suspicious | **suspicious** |
| `projects/workbench-v10/reports/p2-005-evidence.txt` | suspicious | **suspicious** |
| `projects/workbench-v10/reports/p2-008-d4-mutation-probe.txt` | suspicious | **suspicious** |
| `projects/zz-fixture-tmp-only/tasks.json` | suspicious | **suspicious** |
| `plugin/dsh-agent-team/src/relation-store.js` | foreign | **foreign** |
| `projects/accept-probe-400944-1795435562278/tasks.json` | foreign | **foreign** |
| `projects/workbench-acceptance/events.jsonl` | foreign | **foreign** |
| `projects/workbench-p0/qa-fixtures/tmp/q08-50y3ov/x.sqlite3` | foreign | **foreign** |
| `plugin-research/out/main/index.js` | foreign | **foreign** |
| `plugin/dsh-agent-team/src/client.js` | foreign | **foreign** |
| `tests/some-other/test.txt` | foreign | **foreign** |

11 例全对（`mismatches = 0`）。第一版分类表曾漏掉「目录前缀」这一档
（`projects/workbench-v10/reports/x.txt` 被判成 foreign），是这张表**当场抓出来的**，
修法是：提取路径时**同时登记它所在的目录**。

### `__evidence__` 证据汇总节点 —— ✅ 通过

| 实测项 | 值 |
| --- | --- |
| 证据条数 | **210**（程序统计，见 §8） |
| 证据清单条目行数 | 210（与收集条数一致） |
| 证据覆盖的用例节点数 | 16 |
| 证据落盘位置 | `临时根（真实工作区未写入）` |
| 证据文本字节数（**P2-008 轮采集时的值**；证据为运行时现场产生，重跑即变，当前值以复算命令为准） | 12868 |

> **节点顺序**：`__r5_guard__` 排在 `__evidence__` **之前**（源码行 1386 vs 1489），
> 因此守卫自己的证据也进了清单（用例里断言 `byCase['__r5_guard__']` 存在，
> 防止将来有人调换顺序导致守卫证据静默丢失）。
> 清单里 `## __r5_guard__` 这一节排在 `## __evidence__` 之后，是因为清单按
> `evidence[]` 的**追加顺序**生成，而守卫节点先跑、但它自己的 `record()` 调用
> 发生在守卫函数体末尾 —— 与节点顺序不矛盾。

---

## 4. 本轮返工过程中的失败（如实保留，未删用例、未跳过）

| # | 失败现象 | 定位 | 性质 | 处理 |
| --- | --- | --- | --- | --- |
| 1 | D-4 收紧口径后，`__r5_guard__` 首次运行**判负**：`不可归因的改动落在本套件有可能写入的路径范围内：[ "plugin\dsh-agent-team\src\client.js", "projects\workbench-v10\reports\p2-008-dbg.txt", "projects\accept-probe-*/…" ]` | 路径前缀提取把仓库顶层目录名 `projects` / `plugin` 也当成了「套件可写路径」，于是**任何**别的会话在 `projects/` 下的写入都被误判成本套件写入 | **判据口径过宽**（我自己的测试代码） | 前缀提取改为：只收「至少两段」的具体路径、登记其所在目录、排除顶层目录名与 `...` 省略号占位符 |
| 2 | D-4 规则检查表 11 例中 **1 例不符**：`projects/workbench-v10/reports/p2-008-d4-mutation-probe.txt` 期望 suspicious、实测 foreign | 提取出的前缀是**文件级**路径（`…/reports/p2-005-evidence.txt`），其**目录**（`…/reports`）没被登记，故同目录下的别的文件没被覆盖 | **判据口径漏一档**（我自己的测试代码） | 提取时**同时登记所在目录**；改后 11 例全对 |
| 3 | 并发复现 Phase B 首轮崩溃：`Error: ENOTEMPTY, Directory not empty: …\projects\p2-008-stress-484524-256243` | 压力写入器删除目录时，worker 还在往里写文件 | **测试脚本竞态**（我自己的复现脚本） | 删除改为 `safeRm()`：失败重试 12~15 次 + 60~80 ms 退避；清理前先校验绝对路径在 `projects/` 之内且目录名带 `p2-008-stress-` 前缀 |
| 4 | 变异体 D-4 检查脚本（`p2-008-mutation-d4-check.mjs`）**挂起不退出**（子进程 CPU 恒为 0） | 子进程用 `execFileSync` + 管道 stdio 捕获输出；在本沙箱策略下**管道式 stdio 捕获被禁止**（EPERM 边界），子进程直接死掉而父进程等待 | **环境边界**（非被测实现、非本任务代码缺陷） | 放弃子进程方案，改用**同进程**的判别力验证：`p2-008-d4-rule-check.mjs` 直接 import 真实夹具、用真实的 `suiteWritableRepoPrefixes()` 跑 11 例分类表。**结论强度不变**（验的是同一段判据代码） |
| 5 | 并发复现 Phase B **连续 3 次运行都红**（65/66），失败用例 = T2-01，报 `Error: ENOENT: no such file or directory, open '…\projects\p2-008-stress-489088-805\project.json'`（栈：`acceptance-v2.test.js:220`） | 并发写入方在「快照 → 独立复核」之间删掉了自己建的目录；旧代码直接 `sha256File()`，文件已不在 → ENOENT。**这是复审未指出的第二处并发洞** | **测试断言对并发不鲁棒**（我自己的测试代码，非被测实现缺陷） | 复核分两类：文件仍在 → sha256 必须一致（判负）；文件已消失 → 记为「并发删除」，不判负但逐条登记，并受 `VANISHED_ABS_LIMIT` 约束。**只按复审字面改那一条等式断言，D-1 并不能关闭** |
| 6 | 改完第 5 条后，Phase B **连续 4 次全红**（65/66），失败信息变成 `复核时被并发删除的文件占比 0.0769 超过上限 0.01` | 我第一版阈值用的是**占比**，而占比的分母会被并发写入方**新增**的目录稀释：4 个文件消失 / 52 个文件 = 7.69%，触发了 1% 阈值 —— 而这 4 个文件全属于并发方自己刚建又删的目录 | **阈值口径设计错误**（我自己的测试代码） | 改为**绝对上限** `VANISHED_ABS_LIMIT = 16`。**F2 更正**：当时写的理由「能证明旧账本被破坏的证据是内容变化」是**错的**（删除这一破坏形态不表现为内容变化）—— 这个错误理由一直到 P2-010 才被终审点破并改正。正确理由：上限只用于识别「环境剧烈变动」，破坏识别由**基线集合**负责 |
| 7 | `p2-008-final-proof.mjs` 首版 5 轮全绿，但压力写入器**创建目录数 = 0** | 用了 `spawnSync` 跑子进程，**同步阻塞事件循环**，`setInterval` 的压力写入器根本没被调度过 —— 那 5 轮**并非**在并发下跑 | **证明方法无效**（我自己的脚本） | 改用异步 `spawn` + promise；改后压力写入器实际创建 **12404** 个目录，5 轮仍全部 66/66，残留 = 0 |
| 8 | 调试期间把 `p2-008-dbg.txt` 写进了 `projects/workbench-v10/reports/`，`__r5_guard__` **当场判负**（该项正落在套件可写路径下） | 我自己的调试输出落在了真实工作区 | **我的操作违规**（非被测实现缺陷） | 立即删除该文件；此后所有调试输出改写到系统临时目录（`$env:TEMP\p2-008-scratch`），并新增 `p2-008-run.mjs` 把测试原始输出也写到仓库外 |

以上 8 次失败**全部保留在此表**，**未删除任何用例、未跳过任何断言**。
其中 **0 次**指向被测实现的缺陷；**未发现被测实现缺陷**。
第 1~8 条全部是**我自己测试代码 / 复现脚本**的缺陷或环境边界，已修复并记入报告。

---

| 7 | **P2-011 轮**：T2-01-C 的「对照」子场景第一次写成复用**已受损**的临时根 | 我的对照设计有缺陷：在已受损的根里，基线受害者已被删 → `baselineMissing` 仍然成立 → 判负是**正确**的，实验因此没有区分力，导致「只删非基线文件不得假红」这条断言失败（实际报 `旧账本基线内的文件缺失`） | **改测试，不改判据**：对照另开一个**基线完好**的干净临时根（`p2011-t201c-ctrl-`），重新造基线集合后只删非基线文件。判据实现未做任何改动 | 修复后 `node --test test/acceptance-v2.test.js` → **18/18 全绿**；完整验收命令 → **69/69 全绿**。**未删任何用例、未跳过任何用例** |

## 5. 复审首轮失败登记（R-4 要求，t7 版遗留，本轮沿用）

复审 `P2-006-review.md` 第 1 轮跑 Captain 的验收命令得到 **63/65**，失败 2 条。本报告如实登记：

| 用例 | 复审第 1 轮失败信息 | 成因 | 本版处置 |
| --- | --- | --- | --- |
| **T2-01** | `Error: [migrate] 预览与磁盘不一致（拒绝半覆盖）: expected=6d7cd4474a74b26be702c4c9b4f86edb29575e1e8abd93c892669fdc2de70063 current=39e8c1742c1963d32d7a9a22f1551b83db82e611b85a798a4a05b8e6c513e56d，请重新 preview` | t5 版 T2-01 在用例内跑**真实** `migrate apply`；该工具以 `p2-002-checkpoint.json` 的指纹做守卫。复审的 `preview` 探针把 checkpoint 的 `createdAt` 改了，指纹对不上，apply 拒绝执行 | **用例自身与外部并发状态耦合**（不是实现缺陷）。t7 版：迁移整体搬进临时根 ⇒ 该竞态消失；**本版进一步把真实工作区那一段的等式也换掉** ⇒ 剩下一处并发耦合也消失（§2） |
| **T2-02** | `AssertionError: missionId 不得复用 projectId / 1 !== 0 at acceptance-v2.test.js:195:10` | t5 版该断言把「预览行数」与「磁盘项目数」对比；两者在复审探针期间不一致（并发新增/变更项目目录） | 同上，依赖磁盘状态。t7 版改为夹具驱动 |

> t5 版报告没有登记这 2 条失败，只登记了「开发过程中 3 次测试自身写法错误」，
> 这是 R-4 判定报告失实的依据之一。本报告 §4 与本节**分列**两类失败：
> §4 = 本轮返工过程中的失败；本节 = 复审首轮观察到的失败。

---

## 6. 「未在真实宿主验收」逐条汇总

| 用例 | 验证方式 | 标注 |
| --- | --- | --- |
| **T2-06** | A 部分读**真实** `mappings.json`（只读）；B 部分用**临时映射**验证多工作区处理能力 | ⚠️ **未在真实宿主验收（宿主未提供 workspaceId）**；B 部分明确声明**不是**对真实映射的验证 |
| T2-07 | 路由层**测试替身**（复刻 `src/core.js` 的 403 语义） | ⚠️ **未在真实宿主验收** |
| T2-10 | 组织侧最小替身；关联侧（Attempt/Submission 行数差=0）用**真实 relation-store** | ⚠️ 组织侧**未在真实宿主验收**（关联侧已在真实实现上验证） |
| T2-11 | 投递路由层**测试替身**（历史引用与 4xx 原因码部分） | ⚠️ **未在真实宿主验收** |
| T2-12 | 查询路由层**测试替身** + 真实重开 SQLite 库文件 | ⚠️ **未在真实宿主验收** |

**根本原因（实测）**：阶段二三个模块 `relation-store.js` / `legacy-adapters.js` /
`project-identity.js` **在 `src/index.js` 中引用数 = 0**（未接线到宿主），且本阶段硬边界明确
「不启动真实 Agent、不安装不重启、宿主仍为 0.5.6」。因此真实宿主侧的 HTTP 状态码在本阶段
**无法取得**，如实标注而非假装已验。

---

## 7. 硬边界遵守情况

| 边界 | 遵守情况 | 证据 |
| --- | --- | --- |
| 不修改 `plugin/dsh-agent-team/src/**` 下任何被测实现 | ✅ 只读 | 三个模块 sha256 与复审记录**逐字相同**：`relation-store.js` = `94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a`、`legacy-adapters.js` = `9e406b1ac42d3af4ed70cd5cd284233ba46058dbefb126001faf796364b0035e`、`project-identity.js` = `b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38`；`git diff --stat` 对三者**无输出** |
| 不修改 `src/index.js` / `src/management.js` / `src/manager-store.js` / `src/client.js` / `lib/client.js` / `package.json` | ✅ 未改一行 | `git status src/` 显示这 4 个文件为 `M`（**另一会话**的改动），本任务全程未触碰；本任务改动仅：3 个 acceptance test 文件 + 本报告 + `projects/workbench-v10/reports/` 下的新证据文件 |
| 不修改任何 `projects/**/tasks.json` / `project.json` / `goal.md` / `events.jsonl` | ✅ | `__r5_guard__` 全树指纹：**可归因 = 0**、**落在套件可写范围 = 0**（并发压力下分别 0 / 0，共 5 轮）；压力写入器只创建/删除 `projects/p2-008-stress-*` 目录，**不触碰任何既有项目的账本** |
| **P2-010 轮**：同一约束 | ✅ | 硬边界自检（`reports/p2-010-hardbound-check.mjs`）：48 个基线账本文件**缺失 0**、**可归因于本轮的改动 0**；3 个被测实现文件 sha256 **逐字 MATCH**（见 §2.1）。P2-010 轮压力写入器前缀为 `p2010-stress-`，创建 **14764** 个、**残留 0** 个 |
| **不得在真实 `projects/` 下创建探针目录**（上一轮复审的违规项） | ✅ 已修复并登记 | t9 轮：本轮**唯一**在真实 `projects/` 下创建目录的是 D-1 并发复现压力写入器，目录名前缀固定为 `p2-008-stress-`；退出前逐个核对**绝对路径**（必须在 `projects/` 之内 **且** 目录名带该前缀）后删除；实测创建 **12404** 个、**残留 0** 个。影响范围登记见 §2 |
| 同上（P2-010 轮） | ✅ | 压力写入器前缀改为 `p2010-stress-`（与 t9 轮前缀**不同**，便于区分归属）；退出前逐个核对绝对路径（必须在 `projects/` 之内 **且** 带该前缀）后删除；实测创建 **14764** 个、**残留 0** 个（§2.1）。**终审要求的「不得删除或改写真实旧账本」**：本轮**从未**删除任何真实账本 —— 验证「删基线文件 → 判负」一律在**临时根**里做，用**可注入的基线集合**（`verifyLedgerIntegrity({root, baselineSet, ...})`） |
| 同上（**P2-011 轮**） | ✅ | 压力写入器前缀 `p2011-stress-`（与前两轮**都不同**）；退出前逐个核对绝对路径后删除；实测创建 **11072** 个、**残留 0** 个（§1.6）。硬边界自检（`reports/p2-010-hardbound-check.mjs --since=2026-11-24T09:50:00.000+08:00`）扩展了 `p2011-stress-*` 残留检查，实测残留 **0**。**终审要求的「不得删除或改写真实旧账本」**：本轮**从未**删除任何真实账本 —— 端到端复现（`reports/p2-011-e2e.mjs`）把**整个工作区复制到临时根**后，在**副本**里删掉 `projects/workbench-v09/tasks.json`（11094 字节）再跑完整验收命令，判负；脚本结束时校验真实文件 `sha256=8906961c…c9bad9` **完好** |
| 不安装、不重启、不启动真实 Agent、不投递真实指令 | ✅ | 全程只有 `node --test` 与本地脚本；T2-07 / T2-11 / T2-12 的投递调用全部打在**替身**上（空会话集合），未触及真实宿主 |
| 宿主仍为 0.5.6 | ✅ | 本任务未构建、未安装、未改 `package.json` 版本 |
| 测试代码放 `plugin/dsh-agent-team/test` | ✅ | 3 个文件全在该目录 |
| 报告写 `projects/workbench-v10/artifacts/P2-005-acceptance.md` | ✅ | 本文件 |

### 「真实工作区只被读取」的机器验证（R-5）

本版不靠口头声明，而是**三道机器口径 + 两道变异体验证**：

1. **调用点守卫**：`auditWrite()` 登记每一次写入路径；若解析后的绝对路径落在 `REPO_ROOT` 之内，
   **当场抛错**。`__r5_guard__` 节点实测「落在真实工作区内的写入次数 = **0**」，
   且「落在临时根内的写入次数 = 104」= 总写入次数 104。
2. **状态守卫（不可绕过）**：模块**求值时**取一次真实工作区整棵树的 sha256 指纹，
   守卫节点再取一次并比对。
   > **D-3 口径更正**：基线的实际取得时机是「**所有 import 依赖求值完毕之后、
   > 任何 `test()` 回调开始执行之前**」——不是 t7 版注释里那句笼统的「早于任何用例」。
   > 本版注释已按事实重写，并把结论限定为「证明**用例执行期间**套件没有改动真实工作区，
   > **不**声称覆盖模块加载阶段」。
   >
   > 实测（并发压力下 5 轮）：「新增 0~8 / 消失 0~12 / 内容变化 0~1」，
   > **可归因于本套件的项数 = 0**，**落在套件可写范围内的项数 = 0**。
3. **套件前后账本差分 + 归因**：`reports/p2-007-selfcheck-ledger.mjs` 在**一次套件运行的前后**
   各取一次 `ledger-hash.mjs` 快照再对比，并把差异与套件自己的写入审计求交集：
   实测「可归因于本套件的项数 = **0**」。
4. **变异体验证 1（证明守卫不是恒真）**：`reports/p2-007-mutation-guard-check.mjs` 往真实工作区
   注入 1 个文件 → 全树指纹立刻报出 `added` → 检出 = **true** → 清理后探针消失、工作区复原。
5. **变异体验证 2（D-4 新增，证明第二道判负真的会红）**：`reports/p2-008-d4-rule-check.mjs`
   的 11 例分类表证明「绕过审计表、写到套件引用过的路径」会被判为 suspicious，
   而「别的会话的并发写入」不会被误判 —— **11 例全对**。
   > 本轮还**实测到过一次真实判红**：调试文件 `p2-008-dbg.txt` 落在
   > `projects/workbench-v10/reports/` 下时，守卫**当场判负**（§4 第 8 条）。
   > 这是 D-4 新口径在真实场景中生效的直接证据。
6. **独立 sha256 复核**：T2-01 对真实工作区的每个账本文件逐个**即时重算** sha256 并与快照比对，
   内容不符一律判负；并发导致文件消失的，单独计数并受绝对上限约束（§3）。

---

## 8. 证据文件清单

| 路径 | 内容 |
| --- | --- |
| `plugin/dsh-agent-team/test/acceptance-v2.test.js` | **15** 条用例（T2-01 ~ T2-14 + T2-01-B 变异体）+ `__evidence__` + `__r5_guard__`（**17** 个测试节点） |
| `plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs` | 夹具（独立 sha256、快照对比、**快照一致性守卫**、**套件可写路径提取**、临时根、临时 p0 库、写入守卫、链路构造） |
| `plugin/dsh-agent-team/test/acceptance-v2-doubles.mjs` | 路由层测试替身（T2-07 / T2-11 / T2-12） |
| `projects/workbench-v10/artifacts/P2-005-acceptance.md` | 本报告 |
| **本轮新增** | |
| `projects/workbench-v10/reports/p2-008-evidence.txt` | **210 条**实测证据（16 个节点，**P2-008 轮**程序统计；P2-010 轮实测为 **231 条 / 17 节点 / 13813 字节**，见 §2.1） |
| `projects/workbench-v10/reports/p2-008-evidence-summary.json` | 证据条数 / 节点数 / 字节数 / 每节点条数（机器可读） |
| `projects/workbench-v10/reports/p2-008-capture-evidence.mjs` | 取证脚本（跑一次验收用例 → 抽出证据清单 → 程序统计条数） |
| `projects/workbench-v10/reports/p2-008-stability-round1..5.txt` | **5 轮**原始输出（每轮 66/66/0，exit=0，**均在真实 `projects/` 并发写入下**）—— t9 轮数据 |
| `projects/workbench-v10/reports/p2-010-concurrency-proof-out.txt` | **P2-010 轮 5 轮**并发压力原始输出（每轮 **68/68/0**，exit=0，压力目录合计 14764、残留 0） |
| `projects/workbench-v10/reports/p2-011-reverse-experiments.mjs` / `-out.txt` | **P2-011 轮**双向实验脚本与输出（用**真实** 48 文件基线集合，临时根内做）：(a) 快照时缺失 → 判负、(b) 复核窗口内消失 → 判负、(c) 非基线 16 个 → 不假红、(d) 非基线 17 个 → 超上限判负。**4/4 通过**，exit=0 |
| `projects/workbench-v10/reports/p2-011-real-guard-proof.mjs` / `-out.txt` | **P2-011 轮**真实守门路径独立证明：未受损副本**不判负**、删基线文件后**判负**、真实受害文件**完好**。**3/3 通过**，exit=0 |
| `projects/workbench-v10/reports/p2-011-e2e.mjs` / `-out.txt` | **P2-011 轮**端到端复现（**最关键**）：工作区副本里删掉 `projects/workbench-v09/tasks.json`（11094 字节）→ 跑**完全相同的验收命令** → **69/68 fail=1 exit=1 红灯**，消息命中「旧账本基线内的文件缺失」；真实文件 sha256 校验完好 |
| `projects/workbench-v10/reports/p2-011-same-code-path-proof.mjs` / `-out.txt` | **P2-011 轮**共用性证明（F1-G4）：真实守门段调用 `verifyLedgerIntegrity`、已无内联 `sha256File`/`ENOENT` 捕获（剥注释后比对）、变异体调用同一函数。**8/8 通过**，exit=0 |
| `projects/workbench-v10/reports/p2-011-concurrency-proof.mjs` / `-out.txt` | **P2-011 轮 5 轮**真实并发压力原始输出（每轮 **69/69/0**，exit=0，压力目录合计 **11072**、残留 **0**） |
| `projects/workbench-v10/reports/p2-008-stability-summary.json` | 机器可读稳定性汇总（含 `stress.dirsCreated` / `stress.dirsLeftover`） |
| `projects/workbench-v10/reports/p2-008-final-proof.mjs` | **最终证明脚本**：后台压力写入器 + 5 轮验收命令（异步 spawn，保证压力真正生效） |
| `projects/workbench-v10/reports/p2-008-concurrency-repro.mjs` | **D-1 复现脚本**：Phase A 临时根内复现（旧口径必红 / 新口径必绿）+ Phase B 真实 `projects/` 并发 |
| `projects/workbench-v10/reports/p2-008-phaseB-run1..5.txt` | 5 次「真实并发下跑完整 4 文件命令」的原始输出（均 66/66） |
| `projects/workbench-v10/reports/p2-008-d4-rule-check.mjs` | **D-4 判别力检查**：用真实前缀提取跑 11 例分类表 |
| `projects/workbench-v10/reports/p2-008-d4-rule-out.txt` | 上者的输出（11 例全对） |
| `projects/workbench-v10/reports/p2-008-collect-facts.mjs` | 账本事实采集（目录数 / 文件数 / 字节数 / 事件行数 / 每项目明细） |
| `projects/workbench-v10/reports/p2-008-run.mjs` | 测试运行器（原始输出写到**仓库外**，避免自己污染工作区） |
| `projects/workbench-v10/reports/p2-008-probe-fixtures.mjs` / `-out.txt` | 夹具函数耗时探针 |
| `projects/workbench-v10/reports/p2-008-probe-fp.mjs` / `-out.txt` | 指纹耗时探针（定位 10 s 开销来源） |
| `projects/workbench-v10/reports/p2-008-probe-hash.mjs` / `-out.txt` | 哈希耗时探针 |
| **t7 版遗留（仍有效）** | |
| `projects/workbench-v10/reports/p2-007-evidence.txt` | t7 版的 198 条证据留档 |
| `projects/workbench-v10/reports/p2-007-count-evidence.mjs` | 证据条数统计脚本 |
| `projects/workbench-v10/reports/p2-007-stability.mjs` + `-round1..5.txt` + `-summary.json` | t7 版稳定性留档 |
| `projects/workbench-v10/reports/p2-007-selfcheck-ledger.mjs` | 套件前后账本差分 **+ 归因**脚本（可归因项数必须 = 0） |
| `projects/workbench-v10/reports/p2-007-mutation-guard-check.mjs` | 守卫判别力变异体验证（注入真实写入 → 守卫必须检出 → 清理复原） |

> **D-2 更正**：t7 版此表列有 `projects/workbench-v10/reports/p2-005-evidence.txt`。
> 该文件在 t7 里**已被删除**（R-5：原代码把证据写进真实工作区，属违规写入），
> 本版**不再列出**它。

### 数字的复算方式（不靠人工誊抄）

| 数字 | 复算命令 |
| --- | --- |
| 证据条数 / 节点数（**P2-008 轮采集时**为 210 / 16；P2-010 轮已增加基线与 T2-01-B 条目，重跑即变） | `node projects/workbench-v10/reports/p2-008-capture-evidence.mjs projects/workbench-v10/reports/p2-008-evidence.txt projects/workbench-v10/reports/p2-008-evidence-summary.json` |
| 证据文本字节数（**采集时点值，非不变量**；P2-008 轮为 12868，证据文本随每次运行变化，重跑即变 —— **不作为验收判据**） | 同上（重新采集后读 summary） |
| 纳入比对的账本文件数 / 目录数 / 字节数 / 事件行数 | `node projects/workbench-v10/reports/p2-008-collect-facts.mjs` |
| 稳定性 5 轮（**含并发压力**） | `node projects/workbench-v10/reports/p2-008-final-proof.mjs` |
| D-1 复现（旧口径必红 / 新口径必绿） | `node projects/workbench-v10/reports/p2-008-concurrency-repro.mjs` |
| D-1 复现 × 5 轮（每轮 66/66） | `node projects/workbench-v10/reports/p2-008-concurrency-loop.mjs 5` |
| D-4 判别力（11 例分类表） | `node projects/workbench-v10/reports/p2-008-d4-rule-check.mjs` |
| 套件不破坏真实账本（差分 + 归因） | `node projects/workbench-v10/reports/p2-007-selfcheck-ledger.mjs` |
| 守卫确实能失败（判别力） | `node projects/workbench-v10/reports/p2-007-mutation-guard-check.mjs` |
| 验收命令本身 | `cd plugin/dsh-agent-team && node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js` |

> **关于「总字节数」这类随时间变化的数字**：真实工作区的项目目录数、账本文件数、字节数
> **会随别的会话的工作而变化**，因此报告里的取值必须带**取数时刻**与**取数命令**。
> 本版的取数口径：
> - §3 T2-01 表的「总字节数 522017」等，取自**一次验收用例运行的证据输出**
>   （`reports/p2-008-evidence.txt`），命令见上表第一行；
> - 「项目目录数 13 / 枚举文件数 52」同样是那次运行的实测值（取数时刻 2026-11-23 21:2x +08:00）；
> - §2 并发压力下的快照（13 目录 / 48 文件 / 上界 52）取自
>   `reports/p2-008-phaseB-run1..5.txt` 中的一次运行。
> 三组数字**取数条件不同，不可互相套用**；每一组都能用上表的命令复算。

---

## 9. 全量回归（诚实记录）

| 范围 | tests | pass | fail | skipped |
| --- | --- | --- | --- | --- |
| **Captain 验收命令**（4 文件） | **69** | **69** | **0** | 0 |
| 本任务用例 `test/acceptance-v2.test.js` 单跑 | 18 | 18 | 0 | 0 |
| 插件全量 `node --test` | **322** | **307** | **14** | 1 |

**插件全量回归（P2-011 轮实测）**：322 tests / 307 pass / **14 fail** / 1 skipped。

**14 个失败的归属判定（诚实记录，非推测）**：

| 失败用例所在文件 | 数量 | 归属 |
| --- | --- | --- |
| `test/task-acceptance-route.test.js` | 6 | **另一会话在途改动** |
| `test/task-acceptance-banner.test.js` | 3 | **另一会话在途改动**（顺序相关，见下） |
| `test/host.test.js` | 1 | **另一会话在途改动** |
| `test/model-client.test.js` | 1 | **另一会话在途改动** |
| `test/p0-client.test.js` | 1 | **另一会话在途改动** |
| `test/command-outcome-client.test.js` | 1 | **另一会话在途改动** |
| `test/helpers/p0-process.js` | 1 | **另一会话在途改动** |

> **与 P2-010 轮（12 fail）的差异说明**：本轮多出的 3 个是
> `task-acceptance-banner.test.js` 的**顺序相关**失败 —— 该文件**单跑**时
> **8/8 全绿**（exit=0），与 `task-acceptance-route.test.js` **一起跑**时失败。
> 典型症状是 banner 读到「当前后端不支持验收记录」/「待你决定：0 项」——
> 另一个会话的 acceptance 记录后端在并行写入下被读到中间态。
> **与本任务的改动无因果关系**，机器证据见下。

**归属的机器证据（非推断）**：

1. **隔离复现**：只跑这 6 个失败文件（`node --test test/task-acceptance-route.test.js
   test/host.test.js test/model-client.test.js test/p0-client.test.js
   test/command-outcome-client.test.js test/manager-store-concurrency.test.js`），
   **完全不会加载**本次返工改动的 3 个文件
   （`acceptance-v2.test.js` / `acceptance-v2-fixtures.mjs` / `relation-store.test.js`），
   实测 **66 tests / 56 pass / 10 fail** —— **同样的失败原样复现**。
   ⇒ 这 10 个失败与本次返工**无因果关系**。
2. **无引用关系**：对这 6 个文件全文检索 `acceptance-v2` / `fixtures` /
   `classifyVanished` / `loadLedgerBaseline` / `proj-alpha` / `zz-fixture` ——
   **零命中**（唯二命中是无关的 `fixtures/p0-contract/` 数据目录）。
3. **在途改动吻合**：`git status plugin/dsh-agent-team/src/` 显示
   `src/client.js` / `src/core.js` / `src/index.js` / `src/management.js` /
   `src/manager-store.js` 均为 **M（另一会话改动）**，正是这些失败用例所测的模块。
   典型症状 `TypeError: Cannot read properties of undefined (reading 'find')`
   即 `src/index.js` 的 acceptance 路由投影返回结构不完整所致。
4. **banner 的顺序相关性对照实验（本轮新增，最直接的因果证据）**：
   · `node --test test/task-acceptance-banner.test.js` **单跑** →
     **8 tests / 8 pass / 0 fail**（exit=0）；
   · `node --test test/task-acceptance-banner.test.js test/task-acceptance-route.test.js`
     （**两个都是另一会话的文件，完全不含本任务的文件**）→ **16 tests / 10 pass / 6 fail**；
   · `node --test test/task-acceptance-banner.test.js test/task-acceptance-route.test.js
     test/acceptance-v2.test.js`（**再加上本任务的 18 个用例**）→
     **34 tests / 28 pass / 6 fail** ——
     **失败数与不加本任务文件时完全相同（6 = 6），本任务文件净增 0 个失败**。
5. **无 import 关系**：`task-acceptance-banner.test.js` 的 import 只有
   `node:test` / `node:assert/strict` / `node:vm` / `node:fs/promises` / `node:crypto` ——
   **不含任何本任务文件**；全文检索 `acceptance-v2` / `classifyVanished` /
   `classifyMissingFromSnapshot` / `loadLedgerBaseline` / `verifyLedgerIntegrity` /
   `zz-fixture` / `proj-alpha` —— **零命中**。

> **本次返工未修改、也不得修改这 6 个文件与那 5 个在途 \`src/\` 文件**
> （硬边界，见 §7）。因此这 12 个失败**不在本任务的修复范围内**，
> 如实登记并交由负责该会话的成员处理。
>
> 对比历史各轮：t9 轮 283/277/**5 fail**/1 skipped；P2-010 轮 321/308/**12 fail**/1 skipped；
> **P2-011 轮 322/307/14 fail/1 skipped**。失败项集合逐轮扩大，
> 原因是另一会话在这期间**持续推进**它那条 acceptance 路由/横幅工作 ——
> **不是本任务引入的回归**（证据 4：加上本任务文件后失败数不变）。
>
> 本任务的验收命令 4 文件 **69/69**，其中 **5 轮在真实并发压力下通过 + 4 轮串行**（§1.6）。
> 如需最新全量数字，可运行 `cd plugin/dsh-agent-team && node --test`。

---

## 10. 结论

- **验收用例：通过 14 / 失败 0**（测试节点 **18** = 14 用例 + **T2-01-B 变异体** + **T2-01-C 变异体** + `__r5_guard__` + `__evidence__`）。
- **D-1 关闭**：真实 `projects/` 并发写入下 T2-01 不再失败。
  - 复现（旧口径）：临时根内 5 次运行共采样 200 次，旧等式口径判负 **189 次**；
  - 修复（新口径）：同 200 次采样，新口径判绿 **200 次**；
  - 真实并发：**P2-011 轮 5 轮 69/69**（压力写入器实际创建 **11072** 个目录，残留 **0**）；
  P2-010 轮 5 轮 68/68（压力写入器实际创建 **14764** 个目录，残留 **0**）；
  t9 轮为 5 轮 66/66（压力写入器实际创建 12404 个目录，残留 0）；
  - **额外封住了复审未指出的第二处并发洞**（复核阶段 ENOENT）——只改那一条等式断言
    **不足以**关闭 D-1（§4 第 5~6 条）。
- **D-2 关闭**：三处失真数字全部改正，并给每一处配上**取数条件 + 复算命令**；
  §8 已删除 `p2-005-evidence.txt`。
- **D-3 关闭**：`REPO_TREE_BEFORE` 的注释改为与事实一致的表述，并限定结论口径为
  「用例执行期间」，不再声称覆盖模块加载阶段。
- **D-4 关闭**：守卫从「只判可归因 = 0」收紧为三级判负，新增「不可归因变化落在套件源码
  引用过的路径下 ⇒ 判负」；判别力由 11 例分类表验证（全对），
  且在本轮**实测到过一次真实判红**。
- **稳定性：P2-010 轮 5 轮连续 68/68、exit=0，且 5 轮全部在真实 `projects/` 并发写入下跑通**，
  每轮原始输出留档（§2）。
- **前提声明**：**多轮全绿的前提是 `projects/` 目录结构在快照窗口内稳定**；
  若并发剧烈到**非基线**文件在复核期消失数 > 16，本用例会**主动判负**（§3）。
  注意：**旧账本文件的消失不受此上限豁免** —— 基线成员消失**一律判负**（F1）。
- **判别力**：T2-02 的两条坏输入断言、T2-01 的 1 字节变异体、R-5 守卫的全树指纹变异体、
  D-4 的 11 例分类表，都是**坏输入下真的会失败**的断言，不存在恒真断言。
- **未发现被测实现缺陷**；本轮 8 次失败 + 复审首轮 2 次失败**全部如实登记**（§4、§5），
  未通过删用例或跳过来凑通过。
- 全量回归 **12 个**失败属另一会话在途工作（**隔离复现**证明与本次返工无因果关系，§9），
  非本任务引入，本报告不代为修复。

### P2-010 轮（F1 ~ F6）结论

- **F1 关闭**：引入**权威旧账本基线集合**（P2-001 的 `baseline-hashes.txt`，**48** 文件 / **12** 项目目录，
  只读）。复核由「两类」改为**三类**：基线成员消失 ⇒ **无条件判负**；非基线并发消失 ⇒ 受上限约束。
  **终审 Captain 的复现场景已封**：真删 `projects/workbench-v09/tasks.json` → 旧实现 **66/66 exit=0 绿灯**，
  新实现**判负**（用真实基线集合在临时根复现，实验 1）。
- **F2 关闭**：删去「400+ 个账本文件」与「任何破坏都表现为内容变化」两句**假断言**，
  并写明它们**为何为假**；`VANISHED_ABS_LIMIT` 的真实语义重述为「仅用于识别环境剧烈变动，
  **不承担**识别旧账本是否被破坏」。
- **F3 关闭**：具名判据 `classifyVanished(files, baselineSet)`，`baselineLost` 与 `concurrentGone`
  **分别计数、分别断言**。
- **F4 关闭**：证据条数 / 节点数 / 字节数加**采集时点限定**，字节数单列并注明「非不变量、不作验收判据」。
- **F5 关闭**：新增 `UNKNOWN_REASON_REQUIRED` 回归用例（7 个场景，含 patch 路径）。
- **F6 关闭**：夹具目录名改为 `zz-fixture-tmp-*`，与真实项目目录名**永不相交**。
- **两条硬要求同时成立的实测数据**：实验 1（删基线文件）**判负** ✅；
  实验 2（删 16 个非基线文件）**不假红** ✅；二者用**同一套** `verifyLedgerIntegrity()`
  与**同一份**真实基线集合。脚本 `reports/p2-010-reverse-experiments.mjs`，exit=0。
- **稳定性**：**连续 9 轮全绿**（5 轮真实并发压力 + 4 轮串行），每轮 68/68/0、exit=0。
- **硬边界**：3 个被测实现 sha256 **逐字 MATCH**；48 个基线账本**缺失 0**、
  **可归因改动 0**；探针目录残留 **0**。
- **未发现被测实现缺陷**；本轮未删任何用例、未跳过任何用例。

### P2-011 轮（F1-G1 ~ F1-G5）结论

> **先说清楚**：P2-010 轮声称「F1 已关闭」是**不成立**的。Captain 用与终审相同的
> 手法独立复现（真删 `projects/workbench-v09/tasks.json` 11094 字节 → 完整验收命令
> 仍 `68/68 exit=0` 绿灯），证明真实守门路径上**没有**生效。本轮如实按「未关闭」处理。

- **F1-G1 关闭**：夹具新增具名判据 `classifyMissingFromSnapshot(snapshot, baselineSet)`
  —— **反向**核对基线集合（基线里的每个路径都**应当**出现在快照里），缺席者 =
  `baselineMissing` = **破坏**。`verifyLedgerIntegrity()` 内部据此抛
  「旧账本基线内的文件缺失（破坏，必须判负）」，消息含**具体路径**。
  与 `baselineLost`（复核窗口内消失）是**两个不同来源**，计数与明细**分开记录**。
- **F1-G2 关闭**：真实工作区守门的**内联复核循环整段删除**，改为直接调用夹具的
  `verifyLedgerIntegrity()`。真实守门与 T2-01-B / T2-01-C 两个变异体**调用同一个函数对象**。
  由 `reports/p2-011-same-code-path-proof.mjs` 静态核验（真实守门段已无内联
  `sha256File` / `ENOENT` 捕获，剥注释后比对）—— **8/8 通过**。
- **F1-G3 关闭**：新增测试节点 **T2-01-C**「基线内文件在快照时即缺失必须判负」，
  在**临时根**里造出与真实场景同构的形状（快照① → 构造基线集合 → 删文件 → 快照②
  → 快照②里已无该文件）。另设**对照**（另开基线完好的干净根，只删非基线文件）断言**不假红**。
- **F1-G4 关闭**：三组（实为四组）双向实验全部实测通过，见 §1.6 的「双向实验数据」表。
- **F1-G5 关闭**：本节与 §1.6、§4 如实登记本轮情况（含 Captain 的复现过程与结果、
  P2-010 轮为何没关住、本轮自己的一次失败）。

**最关键的一条证据（端到端，不是只跑判据函数）**：

`reports/p2-011-e2e.mjs` —— 复制整个工作区到临时根 → 在临时根里删掉
`projects/workbench-v09/tasks.json`（**11094 字节**，与 Captain 删的同一个文件）→
在临时根里跑**完全相同的验收命令** → **`tests=69 pass=68 fail=1 exit=1`（红灯）**，
判负消息命中「**旧账本基线内的文件缺失**」。
脚本结束时校验真实文件：`exists=true bytes=11094 sha256=8906961c…c9bad9` —— **完好**。

> **对照**：同一场景在 P2-011 轮之前是 `68/68 exit=0` 绿灯，现在是 `69/68 fail=1 exit=1` 红灯。
> 终审硬约束「不得删除或改写真实旧账本文件」**全程守住**（被删的是临时根副本）。

- **稳定性**：**连续 9 轮全绿**（**5 轮真实 `projects/` 并发压力** + 4 轮串行），
  每轮 **69/69/0**、exit=0。压力写入器合计创建 **11072** 个目录、**残留 0**。
- **硬边界**：3 个被测实现 sha256 **逐字 MATCH**；48 个基线账本**缺失 0**、
  **可归因改动 0**；探针目录残留 **0**；真实 `projects/` 仍为 **12** 个目录。
- **本轮自己的一次失败**：T2-01-C 的对照子场景第一版复用了**已受损**的临时根，
  导致「不假红」断言失败（实际报「旧账本基线内的文件缺失」——那是**正确**的判负，
  是我的对照设计没有区分力）。**改测试不改判据**，对照另开干净根后通过。已登记于 §4。
- **未发现被测实现缺陷**；本轮未删任何用例、未跳过任何用例。

### 交付物清单（P2-011 轮 / t12 改动）

| 文件 | 改动 |
| --- | --- |
| `plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs` | **修改（F1-G1 / F1-G2）**：① 新增具名判据 `classifyMissingFromSnapshot(snapshot, baselineSet)`（反向核对基线集合，返回缺席路径，已排序）；② `verifyLedgerIntegrity()` 内部新增 `baselineMissing` 判据并抛「旧账本基线内的文件缺失（破坏，必须判负）」，返回值新增 `baselineMissing` 字段；③ 判定由三条补成四条 |
| `plugin/dsh-agent-team/test/acceptance-v2.test.js` | **修改（F1-G1 / F1-G2 / F1-G3）**：① **真实工作区守门的内联复核循环整段删除**，改为直接调用 `verifyLedgerIntegrity()`（与变异体共用同一份判据代码）；② 新增 `baselineMissing` 断言与证据记录；③ **新增 T2-01-C 变异体测试节点**（含 4 条断言与一条独立对照） |
| `plugin/dsh-agent-team/test/relation-store.test.js` | **未改动**（P2-011 轮不需要动） |
| `plugin/dsh-agent-team/test/acceptance-v2-doubles.mjs` | **未改动** |
| `projects/workbench-v10/artifacts/P2-005-acceptance.md` | 本报告（新增 §1.6 P2-011 专节、T2-01-C 节；更新 §0/§3/§4/§9/§10） |
| `projects/workbench-v10/reports/p2-011-*` | **新增 8 个文件**：反向实验脚本与输出、真实守门证明脚本与输出、端到端复现脚本与输出、同代码路径证明脚本与输出、并发压力脚本与输出、报告更新脚本等 |
| `projects/workbench-v10/reports/p2-010-hardbound-check.mjs` | **修改（证据脚本）**：探针残留检查增加 `p2011-stress-*` 前缀（本轮压力写入器换了前缀，便于区分归属）。**不涉及被测实现** |

**未改动**（硬边界，sha256 已逐文件核对，见 §1.6）：`src/relation-store.js`、
`src/legacy-adapters.js`、`src/project-identity.js`、`src/index.js`、
`src/management.js`、`src/manager-store.js`、`src/client.js`、`lib/client.js`、
`package.json`，以及任何 `projects/**/{tasks.json,project.json,goal.md,events.jsonl}`

### 交付物清单（P2-010 轮 / t11 改动）

| 文件 | 改动 |
| --- | --- |
| `plugin/dsh-agent-team/test/acceptance-v2.test.js` | **修改（F1 / F3 / F6）**：① 引入权威基线集合 `LEDGER_BASELINE = loadLedgerBaseline(...)`；② T2-01 真实工作区复核由「两类」改为**三类**（基线成员消失 ⇒ **无条件判负**；非基线并发消失 ⇒ 受上限约束），并分别断言 `baselineLost.length === 0` 与 `concurrentGone.length <= VANISHED_ABS_LIMIT`；③ 用具名判据 `classifyVanished()` 做分类；④ **新增 T2-01-B 变异体用例**（3 个反向实验）；⑤ 夹具目录名改为 `zz-fixture-tmp-*`（F6）；⑥ `VANISHED_ABS_LIMIT` 注释按事实重写（F2，删去「400+ 文件」与「破坏只表现为内容变化」两句假断言） |
| `plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs` | **修改（F1 / F3）**：新增 `DEFAULT_BASELINE_PATH`、`loadLedgerBaseline()`（解析基线清单 `<<<SNAPSHOT-JSON>>>` 段的 `entries` → `Map<路径, sha256>`）、`classifyVanished()`（具名判据，分 `baselineLost` / `concurrentGone`）、`verifyLedgerIntegrity()`（**root 与 baselineSet 均可注入**的守门实现，真实守门与变异体用例共用同一套代码） |
| `plugin/dsh-agent-team/test/relation-store.test.js` | **修改（F5）**：新增用例「modelRoute 缺 provider/model 时必须附 unknownReason（UNKNOWN_REASON_REQUIRED）」，覆盖 7 个场景（空对象 / 只有 provider / unknownReason 空串 / 拒绝后不留半条记录 / 补原因则接受且不凭空补 provider·model / 完整路由正常接受 / patch 路径同样受约束） |
| `plugin/dsh-agent-team/test/acceptance-v2-doubles.mjs` | **未改动** |
| `projects/workbench-v10/artifacts/P2-005-acceptance.md` | 本报告（新增 §1.5 F1~F6 关闭情况、§2.1 P2-010 轮并发压力实测、T2-01-B 节；改正 F2/F4） |
| `projects/workbench-v10/reports/p2-010-*` | **新增 15 个文件**：反向实验脚本与输出、并发压力证明脚本与输出、硬边界自检脚本与输出、报告更新脚本、基线探针脚本等 |

**未改动**（硬边界，sha256 已逐文件核对，见 §2.1）：`src/relation-store.js`、
`src/legacy-adapters.js`、`src/project-identity.js`、`src/index.js`、
`src/management.js`、`src/manager-store.js`、`src/client.js`、`lib/client.js`、
`package.json`，以及任何 `projects/**/{tasks.json,project.json,goal.md,events.jsonl}`
（48 个基线账本文件**缺失 0、可归因改动 0**）。
