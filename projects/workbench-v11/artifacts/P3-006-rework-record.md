# P3-006 · 返工记录 —— 修复 t4 复审判定的两处真实缺陷

日期：2026-11-24 ｜ 记录人：eng-dev（阶段三 · 工程执行）
任务：t5 ｜ attempt_id：`642cad8c-c8cc-4532-a18d-cf0ce99d114f`
上游依据：`P3-005-captain-confirmed-defects.md`（Captain 独立探针复现两处缺陷，结论成立）
复审结论：**t4 = rejected**，两处缺陷进入返工轮。本文件是**返工记录**，不覆盖 `P3-002-loop-store.md` 的 §5.x。

> **本任务不得自审通过。** 本文件只陈述做了什么、实测到什么、没做什么。
> 返工后由 Captain 再次下发独立复审（qa-tester-m3 → qa-reviewer-m3）。

---

## §0 证据等级与未验收声明（先说清楚，不能被后文稀释）

| 项 | 结论 |
| --- | --- |
| 证据等级 | **源码级 + 接口替身**。宿主通道是注入的 double，**真实宿主从未被演练**。 |
| T2-07 / T2-12 | **仍未在真实宿主验收**。本批不改变该状态。 |
| 阶段三真实闭环验收 | **未完成，不得宣告完成**。本轮只闭合两处源码级缺陷。 |
| 本文件的"通过"含义 | 仅指**本批源码级守门在本地测试中生效**；不等于宿主级验收通过。 |

---

## §1 两处缺陷与采取的修复路径

### §1.1 缺陷 1 · `hostVerified: true` 可用编造证据清除未知原因码

**位置**：`plugin/dsh-agent-team/src/relation-store.js:502-523`（`normalisePlanReference`）

**Captain 实测（原文）**：
```
=== 缺陷 1 探针：hostVerified:true + 编造证据 ===
结果：接受登记 = TRUE
  confirmationUnknownReason = null
  >>> 判定：DEFECT-1 CONFIRMED
```

**采取路径：C（有意关闭 `hostVerified` 通道）**，并加一条 Captain 未要求但同向的处置：**不是静默忽略，而是 400 拒绝**。

#### 为什么选 C 而不是 A / B

| 方案 | 是否采纳 | 理由 |
| --- | --- | --- |
| A 移除调用方可控的 `hostVerified` 输入 | 部分采纳 | 本批**没有宿主侧写入路径**，"宿主确认只能由宿主侧产生"这句话**无法落地**——移除输入后连表达该意图的位置都没有，将来接线时仍要新建通道。 |
| B 保留 `hostVerified` 但要求可验证宿主凭据 | **不采纳** | 本批**没有**可校验的宿主凭据可查（没有真实宿主、没有签名回执、没有可核对的来源表）。强行实现 B 会造出一个"看起来在校验、实际无从校验"的空壳——这正是缺陷 1 的同类病根（自洽性检查冒充真实性检查）。 |
| **C 删除 `hostVerified` 通道，所有登记一律保留 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`** | **✔ 采纳** | 与 Captain 倾向一致。本批是源码 + 接口替身级，**根本没有真实宿主确认可用**。保留一个能被自由伪造的开关比没有它更危险——它制造了"宿主确认已具备"的错觉。 |

**C 路径的两项必要声明（Captain 明文要求）：**

1. **`hostVerified` 通道是「有意关闭」，不是遗漏。**
   代码里以 12 行注释写明：为什么关闭（t3 的自洽性检查冒充真实性检查）、关闭后的后果（每条 `confirmed` 登记都带 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`）、以及重新开启的**唯一决策点**（`:523` 那一个 `if`）。

2. **未来接线批次如何重新开启。**
   需要宿主侧写入路径产生**机器可验证的凭据**（例如宿主签名的回执 id），并对该凭据做**存在性与来源**校验；校验通过才允许清除未知原因码。
   **调用方自填的布尔值永远不足以清除未知原因码。** 重新开启时只需改 `:523` 一处（注释里已指明该处是唯一决策点）。

#### 为什么额外做「400 拒绝」而不是「静默忽略」

静默忽略有一个致命缺陷：调用方传入 `hostVerified: true` 后**看不到任何错误**，会误以为"我声明了宿主已确认，它生效了"——这正是缺陷 1 的认知危害本身。
拒绝（`PLAN_HOST_VERIFICATION_UNSUPPORTED`, 400）把"这个通道不存在"变成**可观测的事实**，调用方无法误判。

#### 修复后的语义（不可打折的结果要求）

> **一次手工登记动作无法伪装成宿主确认。**
> 任何 `confirmationStatus: 'confirmed'` 的登记，`confirmationUnknownReason` **必定**是 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`（或登记被拒）。

### §1.2 缺陷 2 · `rework()` 不校验 `taskId`

**位置**：`plugin/dsh-agent-team/src/loop-store.js:794-841`

**Captain 实测（原文）**：
```
=== 缺陷 2 探针：rework 的 taskId 未核对 ===
结果：rework 成功 = TRUE
  原提交现状态 = superseded
  >>> 判定：DEFECT-2 CONFIRMED
```

**修复**：新增 taskId 维度校验，与 missionId **合成复合键**一起比较。

**关键结构事实（Captain 补充，修复时必须顾及）**：`submission` 表**没有 `task_id` 列**，任务身份经 `attempt_id` 推导。
⇒ 因此被退回提交的 taskId 必须**回溯**：`previous.payload.attemptId` → attempt → `attempt.payload.taskId`。

**强制顺序约束（Captain 明文要求）**：校验必须发生在 `rerun: true` 建 attempt **之前**，否则新 attempt 已建、脏记录已落库才报错。

**本轮的一处重要发现（不止是"照做"，而是查清了为什么顺序约束是实质性的）**：

`relations.create()` 走的是 relation-store **自己的**事务（`relation-store.js:1416` 的 `write(...)` → `:1060` `connectForWrite()` → `:1044` `BEGIN IMMEDIATE` / `:1047` `COMMIT`）。
**`rework()` 外面没有包一层事务**，所以 `relations.create('attempt', …)` 一旦成功就**独立提交**，后续步骤抛错**不会回滚它**。

我用独立探针实测证实了这一点（`%TEMP%\p3-006-probe-tmp.mjs` 一类的一次性脚本，输出）：
```
BEFORE attempts = 2
新 attempt 已创建 = 4661d751-4f09-4f37-ac30-976fc0e241d3
submission 被拒 = REFERENCE_SCOPE_MISMATCH
AFTER attempts = 3
>>> attempt 已提交但 submission 失败 ⇒ 脏 attempt 留在库里
```

⇒ 也就是说：**如果把校验放到建 attempt 之后，脏 attempt 真的会留在库里。** 顺序约束不是形式主义。
⇒ 而 `relation-store.js:1201-1203`（`previousAttemptId` 范围检查）与 `:1227`（`supersedesId` 范围检查）**碰巧**也会拦住跨 task 返工——但那是**内层的、附带的**守门，属于 Captain 反复警告的"依赖别人兜底"陷阱（阶段二 t11 同类形态）。**修复不能建立在这种偶然性上。**

---

## §2 逐条改动清单 + 改动前后 sha256

### §2.1 源码改动

| 文件 | 改动前 sha256（t3 交付） | 改动后 sha256（t5 交付） | 字节 | mtime |
| --- | --- | --- | --- | --- |
| `src/relation-store.js` | `14701017acb0aa0238bf37d4c51518a9b1c9800aab6f26c2fe42f4e27abd2969` | **`dffba2a3f4b4bfe35893a700338a53f95149ab6648e5622de5ca1cdc0eab9896`** | 83722 → 85348 | 12:26:01 |
| `src/loop-store.js` | `07194f6809762122b02f024d504c399d8e9e855c168dcb059a4f3c394044e08e` | **`d9c5054b253a0303fa0689e768db42a96bd6d09af228e946e89c583b4e44b846`** | 40343 → 41777 | 12:35:32 |
| `test/relation-store.test.js` | `21cca27a9542e8763ddde394b5048081a5f2afa816b2d43a4439d8637950a2a6` | **`8af74100686b4ec89807a21b1ad2c516e277b53a9dfe2b2dbaefd9f4a20d3753`** | 53901 → 61947 | 12:29:21 |
| `test/loop-store.test.js` | `bb20e81750dd49199ab9f25417a97e2ec56984e020c202d670daec8c48066da0` | **`2703d5aa4e57f0bd3214f6464286c7662ed2f53916fae1ed7e3a1db5a2627d6a`** | 57941 → 71038 | 12:34:16 |

> 改动前哈希取自 `P3-002-loop-store.md` §1 的交付表（独立留档），非事后推测。

**改动点逐条列举：**

#### `src/relation-store.js`（缺陷 1）

| # | 位置 | 改动 |
| --- | --- | --- |
| R-1 | `:500-522` | 新增 12 行注释：说明 `hostVerified` 通道**有意关闭**的原因、后果与未来重新开启的条件（宿主签名的可验证凭据 + 存在性/来源校验）。 |
| R-2 | `:523-533` | **新增守门**：出现 `hostVerified` 字段（`!== undefined && !== null`）即抛 `storeFault('PLAN_HOST_VERIFICATION_UNSUPPORTED', 400, …, { field: 'hostVerified' })`。 |
| R-3 | `:534-548` | 删除原 `hostVerified` 分支（含 `PLAN_HOST_VERIFICATION_CONFLICT` 两处与 `hostVerified` 变量），改为：`confirmed` 一律要求 `confirmationUnknownReason === 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED'`，否则抛 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED` / `PLAN_CONFIRMATION_UNKNOWN_REASON_INVALID`。 |
| R-4 | — | **未新增/未修改任何数据库 DDL**（`plan_reference` 表结构不变），**未改** `registerPlanReference` 的写路径（`:1308`）、**未改**任何既有 400 守门（`:484` 的 `PLAN_CONFIRMATION_EVIDENCE_REQUIRED` 等）。 |

> 说明：原 `PLAN_HOST_VERIFICATION_CONFLICT` 错误码随通道一起消失（它只服务于已关闭的通道）。新增的 `PLAN_HOST_VERIFICATION_UNSUPPORTED` 取代它。

#### `src/loop-store.js`（缺陷 2）

| # | 位置 | 改动 |
| --- | --- | --- |
| L-1 | `:817-819` | 新增三行：回溯被退回提交所属 attempt —— `previousAttemptId = need(previous.payload.attemptId, 'ATTEMPT_ID_REQUIRED', …)`、`previousAttempt = relations.get('attempt', previousAttemptId)`、`previousTaskId = previousAttempt.payload.taskId`。 |
| L-2 | `:820-826` | **新增守门**：`if (previousTaskId !== taskId) throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, '返工的 taskId 与被退回提交所属任务不一致', { field: 'taskId', expected: {missionId, taskId: previousTaskId}, actual: {missionId, taskId} })`。**位于 `if (src.rerun === true)` 之前**。 |
| L-3 | `:828-833` | `let attemptId = previous.payload.attemptId` → `let attemptId = previousAttemptId`；`const oldAttempt = relations.get('attempt', attemptId)` → `const oldAttempt = previousAttempt`（复用已回溯的记录，避免二次读取）。**逻辑等价**，`rerun:true` 分支行为不变。 |
| L-4 | — | **未改**任何 DDL、**未改** `createSubmission` / `createReview` / `deliver` / `persistDeliveryIntent`、**未改**四套状态机与转移表。 |

#### 测试文件

| 文件 | 新增 | 说明 |
| --- | --- | --- |
| `test/relation-store.test.js` | 4 个 test | t5-D1 判别力矩阵 + 对照组 + 无 `hostVerified` 时的守门 + 变异体对照 |
| `test/loop-store.test.js` | 5 个 test（含 1 个本地 `catchError` helper） | t5-D2 `rerun:false` / `rerun:true` / 正确 taskId 放行 / 变异体对照 / **顺序约束专测** |

---

## §3 判别力测试与变异体证明

### §3.1 判别力测试清单（全部打在**真实写路径**上）

| # | 用例 | 真实写路径 | 断言要点 |
| --- | --- | --- | --- |
| D1-1 | `hostVerified:true` + 编造证据（**5 种**证据值） | `store.registerPlanReference(...)` | 4xx 拒绝 + **0 行落库** + 库中**无任何** `confirmationUnknownReason === null` 的登记 |
| D1-2 | 同内容但**不声明** `hostVerified` | `store.registerPlanReference(...)` | 放行，且 `confirmationUnknownReason === 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED'` **保留** |
| D1-3 | 不声明 `hostVerified` 且不带原因码 | `store.registerPlanReference(...)` | 仍被拒（`PLAN_CONFIRMATION_NOT_HOST_VERIFIED`, 400）+ 0 行 |
| D1-4 | 变异体对照 | `store.registerPlanReference(...)` | 放行路径仍能登记（证明不是一律拒绝） |
| D2-1 | `rerun:false` + 错误 taskId（**5 种**） | `store.rework(...)` | 4xx 拒绝 + **0 行落库** + 原提交状态**不变**（不得变 `superseded`）+ revision 不变 |
| D2-2 | `rerun:true` + 错误 taskId（**5 种**） | `store.rework(...)` | 4xx 拒绝 + **0 行落库** + **attempt 行数不变**（未创建新 attempt）+ 原提交状态不变 |
| D2-3 | 正确 taskId（两个分支） | `store.rework(...)` | 正常放行（证明不是一律拒绝）+ `rerun:true` 新 attempt 的 taskId 正确 |
| D2-4 | 变异体对照 | `store.rework(...)` | 同一入口，错误 taskId 被同一守门拦下 |
| D2-5 | **顺序约束专测** | `store.rework(...)` | 拒绝必须由 rework **自己**发出（`err.field === 'taskId'` 且带 `expected/actual` 两个 taskId），**不得**由内层 attempt 守门兜底（内层只会给 `field: 'previousAttemptId'`）；且 attempt 行数不变 |

### §3.2 「随便填一个值是否仍被拦住」—— 覆盖矩阵

**缺陷 1（证据值，5 种，全部被拦住）**：

| 证据值 | 结果 |
| --- | --- |
| `"x"`（单字符） | 被拒 400 |
| `""`（空串） | 被拒 400（更早的 `PLAN_CONFIRMATION_EVIDENCE_REQUIRED` 守门拦下：空串不得冒充证据） |
| `"宿主已确认"`（自称） | 被拒 400 |
| `"C:/nonexistent/receipt-99999.txt"`（不存在的路径/单号） | 被拒 400 |
| `"编造的证据：从未发生过的宿主确认 #99999"`（Captain 原始用例） | 被拒 400 |

**缺陷 2（错误 taskId，5 种，全部被拦住）**：

| taskId | 结果 |
| --- | --- |
| `""`（空串） | 被拒 400（`need()` 的 `TASK_ID_REQUIRED`） |
| `"WRONG-TASK"`（不存在） | 被拒 409 `REFERENCE_SCOPE_MISMATCH` |
| `"T-B"`（**另一个真实存在的任务**） | 被拒 409 `REFERENCE_SCOPE_MISMATCH` |
| `" T-A "`（空白变体） | 被拒 409 `REFERENCE_SCOPE_MISMATCH` |
| `"t-a"`（大小写变体） | 被拒 409 `REFERENCE_SCOPE_MISMATCH` |

> **一处断言口径的说明（诚实登记，不是放宽判据）**：
> 空串 evidence 与空串 taskId 会被**更早的既有守门**拦下（`PLAN_CONFIRMATION_EVIDENCE_REQUIRED` / `TASK_ID_REQUIRED`），错误码因此不是 `PLAN_HOST_VERIFICATION_UNSUPPORTED` / `REFERENCE_SCOPE_MISMATCH`。
> 断言写成「被拒（4xx）+ 错误码属于 {本通道守门码, 更早守门码} + 0 行落库」，**而不是**断言某一个特定错误码。
> 理由：断言"被拦住"这个**结果**才是判据；把"以另一种正确方式被拦住"判成失败是误判。
> **实质要求（拒绝 + 0 行落库 + 未知原因码不得被清除）一条未放松**，且 D1-1 里另有一条更强的断言：库中不得存在 `confirmationUnknownReason === null` 的登记。

### §3.3 变异体证明矩阵（5 个变异体，全部转红）

工具：`projects/workbench-v11/reports/t5-mutation-matrix.mjs`

**工具自身的三条纪律**（吸收本轮两次事故）：
1. 每个变异体**只在 TEMP 副本**上做（`cpSync` 整包到 `%TEMP%`，写操作一律指向副本内绝对路径），**绝不写真实仓库**；
2. 每个变异体落盘后先 `node --check` **语法自检**——**假红同样不合格**（阶段二 t12 教训）；
3. **前置完整性校验**：运行前先比对真实源码 sha256 与交付版本，不一致就 `exit 2` 拒绝运行；每个变异体跑完再复核真实源码 sha256 未变。

**实测输出（原文）**：
```
--- 前置完整性校验（真实仓库必须逐字等于交付版本）---
  src/relation-store.js: dffba2a3f4b4bfe35893a700338a53f95149ab6648e5622de5ca1cdc0eab9896 ✔ MATCH
  src/loop-store.js: d9c5054b253a0303fa0689e768db42a96bd6d09af228e946e89c583b4e44b846 ✔ MATCH
  ⇒ 前置校验通过，可以开始。

[M1] 删除 hostVerified 通道守门（缺陷 1 主变异体）
      语法自检: PASS（node --check）
      结果: tests=35 pass=33 fail=2 ⇒ RED ✔（守门被测出）
      转红用例:
        - t5-D1: hostVerified:true + 编造证据 → 被拒，且 0 行落库（无论证据写成什么）
        - t5-D1 变异体对照：守门与正常路径共用同一入口 —— 放行路径仍能登记（证明不是一律拒绝）
      真实仓库未被写入: ✔（sha256 逐字一致）

[M2] hostVerified 守门改为「静默忽略」（不再抛错，仍继续登记）
      语法自检: PASS（node --check）
      结果: tests=35 pass=33 fail=2 ⇒ RED ✔（守门被测出）
      转红用例: （同 M1 两条）
      真实仓库未被写入: ✔（sha256 逐字一致）

[M3] 删除 rework 的 taskId 守门（缺陷 2 主变异体）
      语法自检: PASS（node --check）
      结果: tests=29 pass=26 fail=3 ⇒ RED ✔（守门被测出）
      转红用例:
        - t5-D2: rework 的 taskId 校验 · rerun:false + 错误 taskId → 409，原提交状态不变，0 行新增
        - t5-D2 顺序约束：rerun:true 的 taskId 校验必须由 rework 自己拦下（不得依赖内层 attempt 守门兜底）
        - t5-D2 变异体对照：rework 的守门与正常路径共用同一个函数——把 taskId 校验去掉，变异体必须变红
      真实仓库未被写入: ✔（sha256 逐字一致）

[M4] 把 rework 的 taskId 守门挪到建 Attempt 之后（顺序约束变异体）
      语法自检: PASS（node --check）
      结果: tests=29 pass=26 fail=3 ⇒ RED ✔（守门被测出）
      转红用例: （同 M3 三条）
      真实仓库未被写入: ✔（sha256 逐字一致）

[M5] rework 的 taskId 守门只比 missionId（回退到 t3 的半截校验）
      语法自检: PASS（node --check）
      结果: tests=29 pass=26 fail=3 ⇒ RED ✔（守门被测出）
      转红用例: （同 M3 三条）
      真实仓库未被写入: ✔（sha256 逐字一致）
```

**M4 是最关键的一个**：它证明**顺序约束本身**被测到了 —— 把校验挪到建 attempt 之后，`t5-D2 顺序约束` 那条**转红**，失败原因是拒绝来源变了（`err.field` 从 `taskId` 变成 `previousAttemptId`），而不是语法错误。

**M5 是 Captain 在 P3-005 §2.4 建议的写法**（"取 previous 所属 attempt 的 taskId，与请求的 taskId 比对"若只比 missionId 会退化成 t3 的半截校验）—— 证明修复没有退化成只查一半。

**M1 与 Captain 12:37 独立复核的变异体 1 完全一致**（35 tests / 33 pass / 2 fail，转红的是同样两条用例），**M3 与 Captain 的变异体 2 完全一致**（29 tests / 26 pass / 3 fail，转红的是同样三条用例）。两路独立复核相互印证。

---

## §4 验收命令与实测输出

### §4.1 全套五文件 · 连续 6 轮（要求 ≥3 轮，结果完全一致）

命令：
```
cd D:\技术研发部\agent-team\plugin\dsh-agent-team
node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js test/loop-store.test.js
```

实测（连续 6 轮）：
```
第 1 轮: ℹ tests 113 | ℹ pass 113 | ℹ fail 0 | ℹ cancelled 0 | ℹ skipped 0 | ℹ todo 0 | EXIT=0
第 2 轮: ℹ tests 113 | ℹ pass 113 | ℹ fail 0 | ℹ cancelled 0 | ℹ skipped 0 | ℹ todo 0 | EXIT=0
第 3 轮: ℹ tests 113 | ℹ pass 113 | ℹ fail 0 | ℹ cancelled 0 | ℹ skipped 0 | ℹ todo 0 | EXIT=0
第 4 轮: ℹ tests 113 | ℹ pass 113 | ℹ fail 0 | EXIT=0
第 5 轮: ℹ tests 113 | ℹ pass 113 | ℹ fail 0 | EXIT=0
第 6 轮: ℹ tests 113 | ℹ pass 113 | ℹ fail 0 | EXIT=0
---- 失败用例 ----（三轮均为空）
```

**基线未被改弱**：
- t3 交付基线 **104 条**（pass 104 / fail 0）→ t5 **113 条**（pass 113 / fail 0），**净增 9 条**（relation-store +4、loop-store +5）。
- **既有 104 条一条未转红**：无 skip、无 only、无 todo、无 cancelled（见上方 `cancelled 0 / skipped 0 / todo 0`）。
- 本轮**未改动** `test/acceptance-v2.test.js`（sha256 仍为 `c582111b83efd6a0…`，mtime 12:00:21）与 `test/acceptance-v2-fixtures.mjs`（`2a640e324851b62b…`，mtime 11:59:54）。

**测试期间文件处于静止状态**（Captain 12:37 特别要求说明）—— 运行前后 sha256 + mtime 逐字比对：
```
=== 运行前 ===                                  === 运行后 ===
src/relation-store.js   dffba2a3f4b4bfe3 12:26:01   dffba2a3f4b4bfe3 12:26:01
src/loop-store.js       d9c5054b253a0303 12:35:32   d9c5054b253a0303 12:35:32
test/relation-store.test.js 8af74100686b4ec8 12:29:21  8af74100686b4ec8 12:29:21
test/loop-store.test.js 2703d5aa4e57f0bd 12:34:16   2703d5aa4e57f0bd 12:34:16
```
⇒ 运行期间**四个被测文件一个字节都没被写过**，6 轮结果完全一致由此得到解释（不存在"边改边测"的窗口）。

### §4.2 Captain 探针（两处缺陷的独立复现脚本）

命令：
```
cd D:\技术研发部\agent-team
node projects/workbench-v11/reports/captain-probe-defects.mjs
```

实测输出（原文）：
```
=== 缺陷 1 探针：hostVerified:true + 编造证据 ===
结果：被拒 = PLAN_HOST_VERIFICATION_UNSUPPORTED hostVerified 通道在本批次已有意关闭：本批是源码 + 接口替身级，没有可校验的真实宿主确认。手工登记永远只能产出「声明」，因此 confirmationUnknownReason 必须保留 PLAN_CONFIRMATION_NOT_HOST_VERIFIED。未来接线批次须由宿主侧写入路径产生可验证凭据（宿主签名的回执 id）并校验其存在性与来源，才可重新开启该通道；调用方自填的布尔值永远不足以清除未知原因码。
  >>> 判定：缺陷不成立

=== 对照组：同样内容但不声明 hostVerified ===
结果：接受登记 = TRUE，confirmationUnknownReason = PLAN_CONFIRMATION_NOT_HOST_VERIFIED
  >>> 期望行为：保留未知原因码

=== 缺陷 2 探针：rework 的 taskId 未核对 ===
结果：被拒 = REFERENCE_SCOPE_MISMATCH 返工的 taskId 与被退回提交所属任务不一致
  >>> 判定：缺陷不成立
```

⇒ 两处缺陷的判定均从 `DEFECT-n CONFIRMED` 变为 **`缺陷不成立`**。

> **关于该命令的退出码**：探针脚本自身在 `finally` 里 `rmSync(root, {recursive:true, force:true})`，在 Windows 上因文件句柄未释放而抛 `EPERM`，导致进程退出码 1。
> 这是**探针脚本的清理环节**（Captain 脚本自带），**不是**守门失败——守门判定行「判定：缺陷不成立」已在 EPERM 之前打印。修复前同样如此（修复前实测输出末尾也是同一个 EPERM）。本轮**未修改该探针脚本**（它不在 t5 的 inScope 内）。

### §4.3 旧账本零破坏

命令：
```
cd D:\技术研发部\agent-team
node projects/workbench-v11/reports/ledger-compare.mjs "$env:TEMP\p3-002-ledger-before.txt"
```

实测输出（摘要行原文）：
```
BASELINE_FILES=424
CURRENT_FILES=2277
MISSING=0
CHANGED=0
ADDED=1853 (not in baseline — outside the zero-damage claim set)
VERDICT=ZERO_DAMAGE
EXIT=0
```

⇒ **MISSING=0、CHANGED=0**，旧账本逐文件零破坏。
⇒ 1853 条 ADDED 与 t3 交付时**完全一致**（基线只含每项目 4 个核心账本文件 + 380 个 `workbench-p0` 文件；ADDED 全部是 `reports/`/`artifacts/`/`tools/` 下的阶段二产物）。t5 **未新增**任何 `projects/` 下的探针目录或账本文件（本轮所有探针脚本写在 `%TEMP%` 或 `projects/workbench-v11/reports/` 这类报告目录下，且 `projects/workbench-v11` 下的账本 ADDED 仍为 0）。

---

## §5 禁改文件：未修改

| 文件 | sha256（前 16 位） | mtime | 判定 |
| --- | --- | --- | --- |
| `src/index.js` | `bb77fb3358010fb5` | 12:30:37 | **并行独立会话**（Captain 已确认归属） |
| `src/client.js` | `98c3ad830f80f772` | 12:28:50 | 并行独立会话 |
| `src/core.js` | `6e0d08932fff3aba` | 12:27:39 | 并行独立会话 |
| `src/management.js` | `9e633090f759289b` | 2026-11-23 22:27:13 | 未动 |
| `src/manager-store.js` | `a533ca403864c11b` | 12:32:07 | 并行独立会话 |
| `lib/client.js` | `54e7120a3dd1fea2` | 12:32:25 | 并行独立会话 |
| `package.json` | `87967b375aff0434` | 2026-11-23 18:17:20 | 未动（version 仍 `0.5.7`，属并行会话） |
| `test/acceptance-v2.test.js` | `c582111b83efd6a0` | 12:00:21 | **未动**（t3 A1 授权版本原样） |
| `test/acceptance-v2-fixtures.mjs` | `2a640e324851b62b` | 11:59:54 | **未动**（t3 A1 授权版本原样） |

**归因说明（与 t3 §5.1 同一口径）**：
本轮 eng-dev 的写入**只有 4 个文件**（inScope 内的两个 src + 两个 test），mtime 全部落在 **12:26:01 – 12:35:32**。
上表中 12:27–12:32 窗口内变动的 5 个文件（`index.js`/`client.js`/`core.js`/`manager-store.js`/`lib/client.js`）与 `package.json` 的 `0.5.7` 版本号，属**Captain 已确认的并行独立会话**（版本 0.5.7 工作），**不在 t5 的 inScope 内，不由阶段三背书**，eng-dev 对其状态**无解释义务、也不判定**。
两个 `acceptance-v2*` 文件 mtime 停在 **12:00:21 / 11:59:54**（t3 A1 授权时刻），落在本轮窗口**之前**，可证本轮**未碰**。

---

## §6 过程失败与如实登记

### §6.1 判别力测试第一版的断言过窄（已修正，未放宽实质要求）

首版断言把"被拒"绑定到**单一错误码**（`PLAN_HOST_VERIFICATION_UNSUPPORTED` / `REFERENCE_SCOPE_MISMATCH`），结果 2 条用例转红——因为空串被**更早的既有守门**拦下（`PLAN_CONFIRMATION_EVIDENCE_REQUIRED` / `TASK_ID_REQUIRED`）。
处置：断言改为「4xx 拒绝 + 错误码 ∈ {本通道守门码, 更早守门码} + **0 行落库**」，并在 D1-1 另加更强断言（库中不得有 `confirmationUnknownReason === null` 的登记）。
**实质要求一条未放松**；这是把断言对齐到"结果"而非"某条路径"，不是放宽判据（详见 §3.2 的说明）。

### §6.2 一处"顺序约束最初测不出来"的真实插曲（本轮最有价值的技术发现）

第一版的顺序约束断言只查"attempt 行数不变"。用它跑 **M4（把校验挪到建 attempt 之后）** 时，**测试全绿**——即第一版的顺序约束**没有被测到**。

追查原因：`relation-store.js:1201-1203` 的 `previousAttemptId` 范围检查**恰好**也拦住了跨 task 的 attempt 创建，所以即使 `rework` 自己的校验挪到后面，也不会留下脏行。
⇒ 这是**假绿**：守门被"别人兜底"掩盖了。

处置：
1. 查清根因（`relations.create` 自带独立事务、`rework` 外层无事务 ⇒ 顺序约束是实质性的，用一次性探针实测到「AFTER attempts = 3」的脏落库场景）；
2. 改用**内层守门不可能给出的特征**来识别拒绝来源：要求 `err.field === 'taskId'` 且带 `expected/actual` 两个 taskId（内层只会给 `field: 'previousAttemptId'`）；
3. 并在用例中让调用方同时提供**与错误 taskId 自洽**的 `assignmentId`（属于 T-B），使内层 attempt 守门**不**构成兜底；
4. 重跑 M4 ⇒ **转红**（失败原因：拒绝来源从 `taskId` 变成 `previousAttemptId`），顺序约束**这才算被测到**。

### §6.3 一次变异体状态遗留（已修复，且暴露了工具缺陷）

第一次运行变异体矩阵脚本时，**M1 的锚点未命中**（SKIP）——因为更早的一次手工变异（`if (false && …)`）还留在文件里没还原。
随后检查发现：真实文件当时 sha256 = `a95e31be5e2eeb7e…`（含变异体），已用本轮自己的备份**逐字还原**为 `dffba2a3f4b4bfe3…`，并用 `node --check` 确认语法正确。
**该工具缺陷已在重写后的 `t5-mutation-matrix.mjs` 中根治**：改为 TEMP 副本内操作 + 前置 sha256 完整性校验（不一致即 `exit 2` 拒绝运行）+ 每个变异体后复核真实仓库 sha256。

> 附：Captain 12:35 曾就该 `if (false && …)` 中间态发过一次"Captain 误改被测文件"的告警，随后经 mtime 复核**主动更正并作废该登记**（mtime 12:26:01 早于 12:35 ⇒ 是 eng-dev 开发中的临时状态）。本文件按 Captain 更正后的口径处理：**不登记该事故**。Captain 自己的教训（先取证、后定性）另行记录。

### §6.4 本轮的一次性探针脚本

为追查 §6.2 的根因，写过若干一次性探针脚本。它们**全部写在 `%TEMP%` 或 `projects/workbench-v11/reports/` 下**，**未在真实 `projects/` 下创建探针目录**，**未删除任何真实账本文件**，**未在真实 projects/ 下留残留**。其中为定位导入路径而临时建在 `projects/workbench-v11/reports/` 下的 `.p3-00X-probe-tmp.mjs` 已在收尾时删除。

---

## §7 未完成 / 不声称的事

1. **真实宿主从未被演练**。本批证据仍是"源码级 + 接口替身"。**T2-07 与 T2-12 仍未在真实宿主验收**。
2. **阶段三真实闭环验收未完成**，本轮**不得**被引用为"阶段三闭环已验收"。
3. **`hostVerified` 通道当前是关闭的**（有意关闭）。**未来接线批次**必须引入宿主侧写入路径 + 可验证凭据（宿主签名的回执 id）+ 存在性/来源校验，才可重新开启；**重新开启前，所有登记一律带 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`**。
4. **本任务不构成自审通过**。返工后由 Captain 再次下发独立复审（qa-tester-m3 → qa-reviewer-m3）。
5. **禁改文件的并行会话改动**（版本 0.5.7 相关）**不由阶段三背书**，本轮只声明"eng-dev 未改动它们"，不评价其内容与质量。
6. **未修改** `projects/workbench-v10/`、`projects/workbench-v09/`（out of scope）；`P3-002-loop-store.md` **未改动**（§5.x 留给 t4 复审窗口的修订占用，本轮用新建的 P3-006 记录）。

---

## §8 复算方式

```powershell
cd D:\技术研发部\agent-team\plugin\dsh-agent-team
# ① 全套五文件（连跑 ≥3 轮，要求完全一致）
node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js test/loop-store.test.js

# ② Captain 探针（两处缺陷应判「缺陷不成立」）
cd D:\技术研发部\agent-team
node projects/workbench-v11/reports/captain-probe-defects.mjs

# ③ 旧账本零破坏
node projects/workbench-v11/reports/ledger-compare.mjs "$env:TEMP\p3-002-ledger-before.txt"

# ④ 变异体证明矩阵（5 个变异体全部转红；脚本自带 TEMP 隔离 + 语法自检 + sha256 前置校验）
node projects/workbench-v11/reports/t5-mutation-matrix.mjs

# ⑤ 交付物 sha256
cd D:\技术研发部\agent-team\plugin\dsh-agent-team
Get-FileHash src/relation-store.js,src/loop-store.js,test/relation-store.test.js,test/loop-store.test.js -Algorithm SHA256
```
