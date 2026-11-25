# 阶段三 · 版本与调度治理记录

日期：2026-11-24 ｜ 记录人：Captain（主 DSH 会话）

本文件记录阶段三过程中发生的**一次调度事故及其治理**，以及契约版本沿革。目的是让后续审计能看清：谁在什么时候做了什么、哪些改动是被授权的、哪些是被拒绝的。

---

## 一、调度事故：t2 / t3 重复派发

### 1.1 经过

| 时刻 | 事件 |
| --- | --- |
| T0 | Captain 建团队，DAG 写为 `t1 → t2`；t2 的 description 仅写交付物「Attempt/Command/Submission/Review 关联存储与状态机实现」，objective 留空 |
| T1 | t1（契约）完成。Captain 复核通过后，按完整实现契约**新下 t3**（objective 明确写「实现」），交 eng-dev |
| T2 | 调度器自动派发 t2 给 **eng-architect**（契约方）—— 因 t2 的 objective 为空，调度器按标题/描述判角色 |
| T3 | eng-architect 开工先只读，发现 `relation-store.js` 已由 1311 行变为 1596 行、出现 P3-002/D-1 注释与 `plan_reference` 实现 → **立即停手上报，未写任何代码** |
| T4 | Captain 确认 t2 与 t3 为同一交付物，接管并取消 t2（留痕） |

### 1.2 根因

**任务 objective 留空 ⇒ 调度器无法判角色 ⇒ 同一交付物被派给两个不同角色的成员。**

### 1.3 为什么没有造成损坏

**eng-architect 的停手是唯一的防线。** 若他未做开工前的只读核实，两人同时写 `relation-store.js` / `loop-store.js` 会互相覆盖，D-1 的修复与 loop-store 的实现将同时报废。

> **这条已写入长期记忆**：成员开工前必须先只读核实目标文件是否已在被改动；发现异常立即停手上报。

### 1.4 处置留痕

- t2 状态：`cancelled`，输出字段记录了重复原因与实际承担方（t3 / eng-dev）
- 任务契约经 `amend_task` 三次修订，全部进 revisions ledger（见下）

---

## 二、任务契约修订沿革（t3）

| # | 修订内容 | 触发原因 |
| --- | --- | --- |
| 1 | 授权 `test/relation-store.test.js` 最小改动（补 `plan_reference` 登记 + 新增 D-1 判别力用例）；明确「仅补登记，不改断言、不放宽校验、不删用例」 | 原任务书自相矛盾：inScope/outOfScope 禁改该文件，同时 verify 要求其 exit 0；而 D-1 守门落在真实写入路径后该文件必然转红 |
| 2 | 移除 outOfScope 中残留的同一路径 | 修订 1 后 inScope 与 outOfScope 仍互相矛盾 |
| 3 | 授权 `test/acceptance-v2.test.js` + `acceptance-v2-fixtures.mjs` 同方案 A；追加 D-1 五类拒绝的判别力测试要求；确认复合主键方案 | 同根因的第二个受害文件；并确认 `plan_reference` 复合主键 `(mission_id, plan_version_id)` 为收紧而非放松 |

### 2.1 修订 1 的事实基础（Captain 独立复核）

```
node --test test/relation-store.test.js
→ tests=20 pass=6 fail=14 exit=1
→ 失败码：PLAN_REFERENCE_NOT_FOUND = 14（唯一一种）
```

14 个失败**全部同因**，**无一个断言被破坏**；`test/relation-store.test.js:80` 的 `chain()` 用裸 `planVersionId` 创建 attempt 且从未登记。⇒ **测试数据缺登记，不是实现回归。**

### 2.2 修订 3 的事实基础

```
node --test test/acceptance-v2.test.js
→ tests=18 pass=10 fail=8
→ 失败码：PLAN_REFERENCE_NOT_FOUND = 7 ；ERR_ASSERTION = 1
```

**第 8 个失败是连带效应**：`acceptance-v2.test.js:1890` 的 `__evidence__` 断言「必须覆盖全部 14 条验收用例」，而那 7 条上游用例抛错时**未走到自己的 `record()`** ⇒ 汇总自然缺证据。**修好上游即自然转绿，不需要也不允许动 `__evidence__` 的覆盖断言。**

结构同构性已核对：`acceptance-v2-fixtures.mjs:796` 的 `chain()` 与 `relation-store.test.js:80` 的 `chain()` 同一模式。

---

## 三、两个既有缺陷的复核（Captain 亲自读码，非转述）

### 3.1 D-1 · planVersionId 从不校验父项

| 位置 | 事实 |
| --- | --- |
| `relation-store.js:276` | `plan_version_id TEXT NOT NULL` |
| `relation-store.js:452` | 输入侧强制要求 `planVersionId`（`PLAN_VERSION_REQUIRED`） |
| `relation-store.js:884-900`（修复前） | `validateParents` 的 attempt 分支**只校验 assignment 与 previousAttemptId，从不触及 plan_version_id** |
| `relation-store.js:287` | `CREATE INDEX attempt_plan_ix ON attempt (mission_id, plan_version_id)` —— **索引在阶段二就已存在** |

**关键洞察**：阶段二的表结构**早就假定了 (mission, planVersion) 复合语义**，只是 D-1 缺失的校验让这个假定从未被强制执行。修复是让实现**追上既有数据模型**，不是发明新模型。

### 3.2 同 mission 跨 task 返工漏检

修复前 `relation-store.js:911`：
```js
if (prev.attempt_id !== columns.attempt_id && prev.mission_id !== columns.mission_id) { throw ... }
```
同 mission 不同 task 时 → `true && false` = false ⇒ **校验被绕过**。
同文件 `:896` 的 previousAttemptId 校验用 `||`（正确）。**同一文件两种写法不一致，是漏检的直接原因。**

### 3.3 修复后的守门强度（Captain 复核 `:1120-1160`）

复合主键 `(mission_id, plan_version_id)` 仅改变**定位方式**，三重校验全部保留：

| 校验 | 错误码 | 行号 |
| --- | --- | --- |
| 未登记 | `PLAN_REFERENCE_NOT_FOUND` | `:1127` |
| 跨 mission | `REFERENCE_SCOPE_MISMATCH` | `:1133` |
| 未确认 | `PLAN_NOT_CONFIRMED` | `:1140` |
| revision 不符 | `PLAN_REVISION_MISMATCH` | `:1150` |
| contentHash 不符 | `PLAN_CONTENT_HASH_MISMATCH` | `:1158` |

**属收紧，不属放松。**

### 3.4 `confirmationStatus='confirmed'` 的语义（`:500-522`）

- `hostVerified=true` 与 `confirmationUnknownReason` 同时给出 ⇒ 400 `PLAN_HOST_VERIFICATION_CONFLICT`
- `hostVerified=true` 但 `confirmationStatus≠'confirmed'` ⇒ 400 `PLAN_HOST_VERIFICATION_CONFLICT`
- 未声明 `hostVerified:true` 时，`confirmationUnknownReason` **必须**恰为 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`，否则 400 `PLAN_CONFIRMATION_UNKNOWN_REASON_INVALID`

⇒ **一次登记动作无法伪装成宿主确认。**

---

## 四、契约版本沿革

| 版本 | 文件 | sha256 | 说明 |
| --- | --- | --- | --- |
| v1 | `P3-001-loop-contract.v1.md` | `BD3B3931F2ACF1DB5326AC3CCA9B910A439C5B6F4ECA2F70BDABF68297301502` | **封存的原始版本**，33002 B，与 Captain 复核时测得的字节数一致（未被覆盖改写） |
| v2 | `P3-001-loop-contract.md` | `C721A718C78435174C340BD8F35D410B2659F0C5F529C89BFADC3D387687AF49` | 当前有效版本，37650 B，新增 §9 |

### 4.1 v2 新增 §9「角色映射与任务标题规范」要点

1. **标题首词必须是且只能是** `[契约]` / `[实现]` / `[测试]` / `[复审]` 之一，后接交付物编号、对象与明确动作。
2. **描述与 objective 必须显式写明** `workType`（contract/implementation/verification/review）、唯一 `assigneeRole`、`deliverableKey`、`dependsOn`、`writeSet`、`readSet` 和验收命令。**标题标签 / workType / 角色不一致时，派发前拒绝并由 Captain 修正，不得靠推测标题自动回落到别的成员。**
3. **以 `deliverableKey + workType + revisionScope` 检查重复任务**；同交付物的同类活跃任务只允许一个 owner；**已存在实现任务时不得从遗留种子再派第二个实现 owner**；依赖完成不等于允许重复启动。
4. **DAG 明确写成** `[契约] → [实现] → [测试] → [复审]`；返工须新建/重开修复任务后再次测试与复审，**不让契约方因依赖解锁接管实现**。
5. 明确声明：本表**不是调度器本身，也不是安全权限系统**；只有 Captain 能通过团队工具改派/取消任务。

### 4.2 §9 中对历史口径的澄清

> **旧项目账本守护 ≠ 源码 hash 不可变。**
> `projects/**` 下的旧项目账本必须**零变化**（逐文件 sha256 比对）；
> 实现文件（`src/*.js`、测试）的 sha256 **应当变化**——修 bug 就该改文件，但必须逐条列出改了什么。

---

## 五、当前验收基线

| 项 | 值 |
| --- | --- |
| 阶段二基线（4 文件） | 69 tests / 69 pass / 0 fail |
| t3 当前实测 | 97 tests / 89 pass / 8 fail（8 = 7 setup-only + 1 连带） |
| 97 的构成 | 69 + relation-store 新增 4（D-1 判别力）+ loop-store 24 |
| 目标 | 补完 A1 后 **97 / 97 / 0 / exit 0**，且既有 69 条一条不许转红 |

**口径**：`src/relation-store.js` 阶段二 sha256 基线 `94f49067…` 因 D-1 修复**必然变化**——这是合法变更，须给出新值 + 逐条列出改动。

---

## 六、本阶段仍未验证的项（不得打勾）

| 项 | 状态 |
| --- | --- |
| T2-07 宿主侧能力真实语义 | **未在真实宿主验收**（401 owner 门禁；实装 0.5.6 不含阶段二模块） |
| T2-12 恢复后旧账本守护 | **未在真实宿主验收** |
| 真实模型调用 / 付费探针 | **本批一律未发送**（桌面方案 §八） |
| 阶段三真实闭环验收 | **未完成**——本批仅「源码 + 接口替身」级证据 |
