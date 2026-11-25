# P3-002 输入 · Captain 独立复核结论

日期：2026-11-24 ｜ 记录人：Captain（主 DSH 会话）｜ 对应任务：t3（P3-002）

本文记录 Captain 对 P3-001 契约的**独立复核结果**，以及对 `relation-store.js` 两个既有缺陷的**源码级复核**。这些不是转述，是 Captain 自己读代码得到的结论。

---

## 一、P3-001 契约复核结论：通过

| 复核项 | Captain 独立验证 | 结果 |
| --- | --- | --- |
| 权属表可机读 | 解析契约内 JSON 块：`groups=13`、`fields=175`、`dupField=0`；owner 分布 RS:7 / MAP:2 / HOST:2 / TRACKER:1 / CHANNEL:1 | ✅ 与作者声明一致 |
| 四套状态机分离 | §2 表格四行独立枚举 + 合法边；§1.1 数据流图第 43-46 行写死「approved → 仅该 submission.status=accepted」 | ✅ |
| 「执行结束 ≠ 验收通过」 | §2 标题行显式声明；T3-07 判据要求「Attempt ended 但 Review approved=0」 | ✅ |
| T3 判据客观性 | T3-01…T3-12 每条均含可数判据（行数、哈希、状态码、唯一性），无「程序说通过」 | ✅ |
| 真实宿主标注 | §0 表格把「运行宿主各 action 功能」列为 unknown / `HOST_NOT_EXERCISED`；T2-07/T2-12 保留未验收标记 | ✅ 诚实 |
| 版本差记录 | §0 表格同时记录工作区 0.5.7 与实装 0.5.6，并注明后者不含阶段二模块 | ✅ |

**契约可作为实现输入。** 阶段三的真实闭环验收**尚未**完成——本批只做源码层 + 接口替身。

---

## 二、两个既有缺陷的源码级复核（Captain 亲自读码）

### 缺陷 1 · D-1：planVersionId 从不校验父项 —— **确认是真实缺陷**

`plugin/dsh-agent-team/src/relation-store.js`

| 位置 | 事实 |
| --- | --- |
| `:276` | `plan_version_id TEXT NOT NULL` — 列存在且非空 |
| `:452` | `need(src.planVersionId, 'PLAN_VERSION_REQUIRED', ...)` — 输入侧强制要求该字段 |
| `:884-900` | `validateParents` 的 attempt 分支：**只校验 assignment（:885-892）与 previousAttemptId（:893-899），从不触及 plan_version_id** |
| `:287` | `CREATE INDEX attempt_plan_ix ON attempt (mission_id, plan_version_id)` — 索引存在，但索引 ≠ 校验 |

**结论**：`planVersionId` 是一个 **NOT NULL 且必填、却从不与任何父对象核对的自由文本字段**。任意字符串可进库。
这与 V09-02 §1.7「Attempt = …, planVersionId, …」的意图不符——契约要求它指向一个已确认的计划版本，但存储层不保证这一点。

### 缺陷 2 · 同 mission 跨 task 返工漏检 —— **确认是真实缺陷**

`relation-store.js:908-916`

```js
if (columns.supersedes_id) {
  const prev = handle.prepare('SELECT * FROM submission WHERE submission_id=?').get(columns.supersedes_id)
  if (!prev) throw storeFault('PARENT_NOT_FOUND', 409, ...)
  if (prev.attempt_id !== columns.attempt_id && prev.mission_id !== columns.mission_id) {   // ← :911
    throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, 'supersedesId 指向其他执行尝试的提交', ...)
  }
```

**布尔逻辑错误**：用 `&&` 表示「指向别的任务」。当 **同 mission、不同 task** 时：
- `prev.attempt_id !== columns.attempt_id` → **true**（不同 attempt）
- `prev.mission_id !== columns.mission_id` → **false**（同一 mission）
- `true && false` → **false** ⇒ **不抛错，校验被绕过**

即：任务 A 的提交可以被声明为「取代」任务 B（同一 mission 内）的提交。

**对比**：同文件 `:896` 的 previousAttemptId 校验用的是 **OR**
```js
if (prev.mission_id !== columns.mission_id || prev.task_id !== columns.task_id) {
```
——`||` 才是正确的「任一不同即拒绝」。**同一文件里两种写法不一致，是漏检的直接原因。**

### 修复要求（已写入 t3 任务书）

1. **D-1**：新增 `plan_reference` 注册表；创建 attempt 时校验 planVersionId **已注册 + 同 mission + revision/hash 一致 + 有确认声明证据**；不存在 / 跨 mission / 未确认均 **409 且 0 Attempt、0 投递**。**存储直接 API 也必须拒绝绕过**，不得只在 UI 层校验。**不得自造不存在的 P0 计划。**
2. **跨 task 返工**：比较新旧 Attempt 的 `(missionId, taskId)`，**两者都要一致**（用 `||` 语义）；跨 task 必须 **409 且 0 状态变化**。

---

## 三、给实现者的三点提醒

1. **`&&` vs `||` 是本阶段最容易复发的错误类型。** 修 `:911` 时请把整个 `validateParents` 的所有「不一致即拒绝」分支统一扫一遍，确认没有第二处 `&&` 误用。契约 T3-12 要求「无 orphan、跨 mission/task/plan 均 409」。

2. **修复必须打在真实写入路径上。** `validateParents` 是存储层的公共校验入口——修它，UI、CLI、直接 API 三条路都受益。**但必须确认测试打的是同一条路径**（阶段二 t11 的教训：真实守门是另一段内联实现，变异体绿灯而真实路径漏检）。

3. **D-1 的修复会改变 `attempt` 的可创建条件。** 现有 `relation-store.test.js` 中若有创建 attempt 的用例没带 `plan_reference`，会开始失败。**这是预期的**——但请如实区分两类失败：
   - 「测试数据缺 plan_reference 登记」⇒ 测试需补登记，**不是**实现回归；
   - 「登记后仍被拒」⇒ 实现缺陷。
   **不得为了让测试变绿而放宽校验。**

---

## 四、本批不可逾越的边界（重申）

| 边界 | 依据 |
| --- | --- |
| 不接线 `src/index.js` | 实装宿主 0.5.6，接了不生效；且该文件属另一会话在途改动 |
| 不发送真实模型调用 | 桌面方案 §八「不发送无意义的付费探针」 |
| 不安装 / 不重启 / 不构建 / 不打包 | 阶段二用户决定延续 |
| 不改大页面与导航 | 桌面方案 §十二 |
| 旧账本零破坏（逐文件 sha256 比对） | 阶段二铁律 |
| 破坏性实验在 `%TEMP%` 副本 | 阶段二铁律 |
| T2-07 / T2-12 保留「未在真实宿主验收」 | 诚实性要求 |

---

## 五、验证命令（Captain 复现用）

```
cd plugin/dsh-agent-team && node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js test/loop-store.test.js
```

当前基线：69 测试全绿（阶段二四文件）。加入 loop-store 后应新增且不得使既有 69 个转红。
