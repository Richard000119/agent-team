# Captain 独立复核 · qa-reviewer-m3 报出的两处缺陷

日期：2026-11-24 ｜ 记录人：Captain（主 DSH 会话）
复现脚本：`projects/workbench-v11/reports/captain-probe-defects.mjs`（只读探针，TEMP 隔离根，不触碰被审版本与真实账本）

> 结论：**两处缺陷均经 Captain 独立复现确认成立**。复审结论为 `rejected` 是正确的。

---

## 缺陷 1 · `hostVerified: true` 可用编造证据清除未知原因码

### 1.1 缺陷位置

`plugin/dsh-agent-team/src/relation-store.js:502-523`（`normalisePlanReference`）

```js
const hostVerified = src.hostVerified === true
if (confirmationStatus === 'confirmed') {
  if (hostVerified) {
    if (confirmationUnknownReason) {
      throw storeFault('PLAN_HOST_VERIFICATION_CONFLICT', 400, '...自相矛盾', ...)
    }
    // ← 此处没有对 confirmationEvidenceRef 的真实性做任何校验
  } else if (!confirmationUnknownReason) {
    throw storeFault('PLAN_CONFIRMATION_NOT_HOST_VERIFIED', 400, ...)
  }
  ...
```

### 1.2 缺陷性质

该分支只做**自洽性**检查（`hostVerified` 与 `confirmationUnknownReason` 不能同时给出），**不做真实性检查**：

- `confirmationEvidenceRef` 是**调用方自填的自由文本**，没有任何格式、来源或存在性校验
- `hostVerified: true` + 任意 `confirmationEvidenceRef` ⇒ **未知原因码被置空**
- 登记记录因此**在结构上与"宿主确实确认过"不可区分**

⇒ **手工调用者只要声称 `hostVerified: true` 并附一句编造的证据，就可以让一条人工声明看起来像宿主确认。**

这直接违反 P3-001 §2.1 的铁律：**「人工证据只表明"有人声明"，不因此取得 Runtime 验证资格」**，以及 Captain 在 t3 任务书中要求的：**「一次登记动作无法伪装成宿主确认」**。

### 1.3 Captain 实测输出

```
=== 缺陷 1 探针：hostVerified:true + 编造证据 ===
结果：接受登记 = TRUE
  confirmationUnknownReason = null
  confirmationEvidenceRef  = 编造的证据：从未发生过的宿主确认 #99999
  >>> 判定：DEFECT-1 CONFIRMED

=== 对照组：同样内容但不声明 hostVerified ===
结果：接受登记 = TRUE，confirmationUnknownReason = PLAN_CONFIRMATION_NOT_HOST_VERIFIED
  >>> 期望行为：保留未知原因码
```

**对照组证明这不是"字段一律被丢弃"**：不声明 `hostVerified` 时原因码**正确保留**。是 `hostVerified: true` 这条路径**主动清除了它**。

### 1.4 修复方向（供 eng-dev 参考，非本 Captain 指定的实现）

必须让「声明宿主已确认」这件事**不可由调用方单方面自证**。可选路径：

| 方案 | 说明 |
| --- | --- |
| A | 移除调用方可控的 `hostVerified` 输入；宿主确认只能由**宿主侧写入路径**产生（如带宿主签名的凭据 / 由真实宿主回调写入），手工登记路径永远只能产出"声明" |
| B | 保留 `hostVerified` 但要求它必须携带**可验证的宿主凭据**（如宿主签名的回执 id），并对该凭据做存在性/来源校验；校验不通过则拒绝登记（400），而不是静默接受 |
| C | 若本批确实无法验证宿主确认，则**删除 `hostVerified` 通道**：所有登记一律保留 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`，把"宿主已确认"留到接线批次 |

> Captain 倾向 **C 或 A**：本批是**源码 + 接口替身**级，**根本没有真实宿主确认可用**。保留一个能被自由伪造的 `hostVerified` 开关，比没有它更危险——它制造了"宿主确认已具备"的错觉。

---

## 缺陷 2 · `rework()` 不校验 `taskId`，跨 task 返工被接受

### 2.1 缺陷位置

`plugin/dsh-agent-team/src/loop-store.js:794-841`（`rework`）

```js
const taskId = need(src.taskId, 'TASK_ID_REQUIRED', '返工必须带 taskId')   // :797
const previousSubmissionId = need(src.previousSubmissionId, ...)
const previous = relations.get('submission', previousSubmissionId)
if (previous.missionId !== missionId) {                                    // :800
  throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, '返工的 missionId 与被退回提交不一致', ...)
}
// ← 此处没有比较 taskId
```

### 2.2 缺陷性质

**只校验 `missionId`，完全不校验 `taskId`。**

这与 Captain 在 t3 任务书与 P3-002-input-and-review 中反复强调的核心不变量直接冲突：

> **「任务侧走复合键」——mission/task 都必须一致。**
> 阶段二 t3 的 `validateParents` 之所以有 `previous_attempt_id` 的 OR 语义检查，就是为了让 `taskId` 参与判定；`loop-store.js` 的 `rework` 是**同一业务语义的新实现，却漏掉了 taskId 维度**。

### 2.3 Captain 实测输出

```
=== 缺陷 2 探针：rework 的 taskId 未核对 ===
结果：rework 成功 = TRUE
  新提交 taskId = undefined
  被 supersede 的原提交 taskId = undefined
  原提交现状态 = superseded
  >>> 判定：DEFECT-2 CONFIRMED — taskId 未核对，跨 task 返工被接受
```

调用参数：`{ missionId: M1, taskId: 'WRONG-TASK', previousSubmissionId: <任务 T-A 的提交>, rerun: false }`

**结果**：
- ✅ **未抛错**，返工成功
- ✅ 原提交状态被改为 `superseded`（**状态发生了改变**）
- ✅ 新提交被创建

**关于 `taskId = undefined` 的说明**（避免误读）：`submission` 表**没有 `task_id` 列**——任务身份经 `attempt_id` 关联推导。因此：

- `rerun: false` 时，新提交**仍挂在原 attempt 上**（`:804` `attemptId = previous.payload.attemptId`），所以**它落在原任务 T-A 上**；
- 但调用方**声明的 `taskId: 'WRONG-TASK'` 被完全忽略且从不校验**。

⇒ 真实风险是：**`rework` 的契约表面要求 `taskId`，实则该输入是一个被静默丢弃的必填参数**。一旦 `rerun: true`（`:806-817`），`taskId` 会被**写进新 attempt** —— 此时任务身份与被返工的提交**发生分叉**，产生一条"宣称属于任务 X、却取代任务 Y 的提交"的脏记录。

> **重要**：本条缺陷的**危害程度取决于 `rerun` 分支**。`rerun: false` 时脏数据不落库；`rerun: true` 时会落库。修复必须**两个分支都覆盖**。

### 2.4 修复方向（供 eng-dev 参考）

在 `:800` 的检查之后（或合并为一次复合键比较），增加：

```js
// 取 previous 所属 attempt 的 taskId，与请求的 taskId 比对
const prevAttempt = relations.get('attempt', previous.payload.attemptId)
if (prevAttempt.payload.taskId !== taskId) {
  throw storeFault('REFERENCE_SCOPE_MISMATCH', 409,
    '返工的 taskId 与被退回提交所属任务不一致', { field: 'taskId', expected: ..., actual: ... })
}
```

且**必须在 `rerun: true` 分支之前**，否则新 attempt 已建、脏记录已落库才报错。

---

## 四、返工后复核（t5）—— 两处缺陷已闭合并经独立验证

> 本节由 Captain 于 t5 返工后补入。**上文第一至三节记录的是缺陷被复现时的状态（针对 t3 冻结版），结论不变**；本节记录缺陷被修复后的闭合验证。

### 4.1 缺陷 1 的修复方式

eng-dev 选择 **方案 C —— 有意关闭 `hostVerified` 通道**：

`src/relation-store.js:523` 起，任何 `hostVerified` 输入（含 `false`）一律 **400 拒绝**
（`PLAN_HOST_VERIFICATION_UNSUPPORTED`），**不是静默忽略**——避免调用方误以为已清除未知状态。
同时 `:485` 与 `:1194` 增加 `PLAN_CONFIRMATION_EVIDENCE_REQUIRED` 守门。

代码注释明确写明**重新开启的条件**（未来接线批次须由宿主侧写入路径产生可验证凭据并校验其存在性与来源，
调用方自填布尔值永远不足以清除未知原因码），且**只有单一决策点**。

⇒ 符合 Captain 倾向：**不保留可被自由伪造的开关**。

### 4.2 Captain 独立探针复测（`captain-probe-defects.mjs` 复跑）

```
缺陷 1 ⇒ 被拒 PLAN_HOST_VERIFICATION_UNSUPPORTED ✅
对照组（不声明 hostVerified）⇒ 未知原因码保留 PLAN_CONFIRMATION_NOT_HOST_VERIFIED ✅
缺陷 2 ⇒ 被拒 REFERENCE_SCOPE_MISMATCH ✅
```

### 4.3 缺陷 2 的分支级验证（`captain-probe-rework.mjs`）

| 场景 | 结果 |
| --- | --- |
| `rerun:false` + 错误 taskId | 409 `REFERENCE_SCOPE_MISMATCH`；原提交状态 `submitted`→`submitted` **未变**；行数 **0 新增** ✅ |
| `rerun:true` + 错误 taskId | 409 `REFERENCE_SCOPE_MISMATCH`；**attempt 行数 1→1 未建新 attempt**；submission 1→1 **0 新增**；原提交仍 `submitted`（未被 superseded） ✅ |
| 正确 taskId | **放行** ✓（证明不是一律拒绝） ✅ |

### 4.4 判别力验证（Captain 自建变异体，`captain-mutation-check.mjs`）

在 **TEMP 副本**中解除守门后重跑：

| 变异体 | 语法自检 | 结果 | 失败原因 |
| --- | --- | --- | --- |
| 解除 `hostVerified` 通道拒绝 | ✓ | tests=35 pass=33 **fail=2** | 「拒绝码不符」断言失败 —— **真判别力** |
| 中和 `rework` 的 taskId 校验 | ✓ | tests=29 pass=26 **fail=3** | 含「rerun:true 顺序约束」用例转红 —— **真判别力** |

新增判别力用例共 8 条，Captain 已逐条确认存在：

`test/relation-store.test.js`
- `t5-D1: hostVerified:true + 编造证据 → 被拒，且 0 行落库（无论证据写成什么）`
- `t5-D1: 同内容但不声明 hostVerified → 放行且未知原因码必须保留`
- `t5-D1: 不声明 hostVerified 且不带原因码 → 仍被拒（守门不是靠 hostVerified 才生效）`
- `t5-D1 变异体对照：守门与正常路径共用同一入口 —— 放行路径仍能登记（证明不是一律拒绝）`

`test/loop-store.test.js`
- `t5-D2: rework 的 taskId 校验 · rerun:false + 错误 taskId → 409，原提交状态不变，0 行新增`
- `t5-D2: rework 的 taskId 校验 · rerun:true + 错误 taskId → 409 且未创建新 Attempt，0 行新增`
- `t5-D2: 正确的 taskId → 正常放行（证明不是一律拒绝）· 两个分支都放行`
- `t5-D2 变异体对照：rework 的守门与正常路径共用同一个函数——把 taskId 校验去掉，变异体必须变红`
- `t5-D2 顺序约束：rerun:true 的 taskId 校验必须由 rework 自己拦下（不得依赖内层 attempt 守门兜底）`

### 4.5 Captain 的一次误判及其更正（留痕）

12:35 Captain 读到 `src/relation-store.js:523` 呈现 `if (false && ...)`，**先定性**为「Captain 的变异体脚本误写入真实文件」，
并向 eng-dev 发了事故告警。**随后按 mtime 复核（文件 mtime = 12:26:01，早于观测时点）才确认：**
该中间态系 **eng-dev 本人开发过程中的临时状态**，Captain 的文件与 eng-dev 的交付**均未被破坏**。

Captain 随即发出更正并作废该事故登记。

**留痕理由**：这与 §4.4 的判别力问题是同一类毛病——**先定性、后取证**。
本项目反复强调的顺序是**先取证（sha256 + mtime），再定性**。Captain 这次顺序反了。

Captain 由此确立两条执行纪律：
1. 变异体实验**只在 TEMP 副本**进行，写操作**必须用副本内绝对路径**
2. 每个变异体脚本**必须先 `node --check` 语法自检**——首次变异把 `throw` 块留成孤儿语法，
   测试因 `SyntaxError` **假红**（**假红同样不合格**，阶段二 t12 教训）；修正后方得真判别力证据

### 4.6 遗留观察

Captain 12:31 测得全套五文件连三轮出现 **1 fail / 2 fail / 0 fail** 波动，其后 12:33 起连续 **5 轮全绿**。
Captain 当时判断为「eng-dev 正在编辑」，**未经验证即先下了结论**——与 §4.5 同类问题。
**该波动必须由 eng-dev 在文件静止状态下给出连续 ≥3 轮一致的实测结果方可结案。**

---

## 五、对 t3 验收结论的影响

| 项 | 结论 |
| --- | --- |
| t3 的 19 条验收判据"全部 passed" | **不推翻**——判据本身没错，但**判据集不完整**：缺 `hostVerified` 真实性检查、缺 `rework` 的 taskId 校验 |
| 104/104 三轮全绿 | **仍然成立**，但**绿不等于对**——这两处缺陷现有测试覆盖不到 |
| qa-reviewer-m3 的 `rejected` 结论 | **正确** |
| Captain 的独立验收（P3-004） | **需补充两处缺陷**；其余结论（sha256 匹配、69 条基线未转红、旧账本阶段三归因变更 = 0、无 skip/only）**不受影响** |

### 3.1 这两处缺陷暴露的方法论问题

**这是阶段二 t11 同类问题的第三次出现。** 共同形态：

> **守门只覆盖了"调用方会传正确值"的情形，没有覆盖"调用方传错值/谎报值"的情形。**

- t11：真实守门是另一段内联实现 → 变异体绿、真实路径漏检
- t2 阶段：跨 task supersedes 用 `&&` → 只在"两个都不同"时拒绝
- 本次缺陷 1：`hostVerified` 只查自洽、不查真实
- 本次缺陷 2：`rework` 只查 mission、不查 task

⇒ **必须补入长期记忆**：校验必须针对**调用方可能撒谎的每一个输入**逐项设计，尤其要问「如果调用方随便填一个值，这道门还会拦住吗？」

---

## 四、Captain 已做的处置

1. 本文件与复现脚本落盘（Captain 自行运行，**未改动被审版本一个字节**）。
2. t4 复审**保持 rejected**，不改判。
3. 缺陷清单交 eng-dev 进入返工轮（repair 任务由 Captain 在 t4 结论落定后下发）。

**被审版本在复审期间冻结**：Captain 未修改 `src/relation-store.js` / `src/loop-store.js` / 任何测试文件。
