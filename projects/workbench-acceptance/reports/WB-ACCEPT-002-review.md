needs_revision

# WB-ACCEPT-002「用户验收闭环 · 第二轮修复」独立复审

- 复审标签：`WB-ACCEPT-002-reviewer`
- 复审时间：2026-11-23 19:11–19:35（Asia/Shanghai）
- 复审对象：`plugin/dsh-agent-team` 候选源码 + `dsh-agent-team-0.5.7.tgz` 交付包
- 复审性质：**独立复跑 + 变异测试**。全部结论来自本次实测，未采信实现方或上一轮审核者的任何说法。
- 写入范围：唯一写入为本报告 `projects/workbench-acceptance/reports/WB-ACCEPT-002-review.md`；全部探针脚本与变异脚本位于 `%TEMP%\wbacc-mut\`、`%TEMP%\wbacc-build\`、`%TEMP%\wbacc-pkg\`，**未落入仓库**。

---

## 0. 结论

### **`needs_revision`**

上一轮的 **M-1（原因不达用户）** 与 **S-1（标签/排序不一致）** 经我独立复核，**确已真实修复**，且修复质量经变异测试证明有效。但本轮**新引入 1 个高危诚实性缺陷**，另有 **4 处测试覆盖缺口**（含 1 个 SURVIVED 变异体），故不予放行。

| 上一轮问题 | 复审判定 | 关键实测证据 |
|---|---|---|
| **M-1** 客户端读 `task.acceptanceError`、后端写 `project.acceptanceError` | **已修复（resolved）** | 读写字段现已同为项目级；`src/client.js:1368` 读 `project?.acceptanceError`，`src/index.js:331` 写 `project.acceptanceError`。变异体 (a) 重现原 bug → **5 个测试失败（KILLED）**；我用真实后端复现投影失败，**原因原文确实同时出现在看板横幅与任务抽屉** |
| **M-2** 原因链零覆盖、服务端产物闸门未测 | **部分修复（partially resolved）** | 新增 `test/task-acceptance-reason.test.js`（10 例）+ 1 条产物闸门路由测试（`test/task-acceptance-route.test.js:152-174`）；变异体 (d)(f) 均被杀死。但**另有 4 个覆盖缺口**（见 F-3 ~ F-6），其中 (b) **存活** |
| **S-1** 标签 `stale` 优先、排序 `changes_requested` 优先 | **已修复（resolved）** | `src/client.js:1592` 新增 `decisionLabel()`，与 `decisionRank()`（`:1585`）顺序完全一致；我对全部 6 种可达组合做了穷举验证，**rank 与 label 零分歧**；变异体 (e) → **KILLED** |

---

## 1. 发现清单（findings）

> 说明：M-1 / M-2 / S-1 为上一轮遗留项的复核结论；F-1 ~ F-6 为本轮新发现。

| 编号 | 严重度 | 问题 | 证据 | 必改项 | 状态 |
|---|---|---|---|---|---|
| **F-1** | **高** | **看板横幅在项目投影失败时仍把任务列为「待你决定」并打上「（审核已通过）」标签，与同一横幅里的「本项目的验收记录不可读取（已停用，未伪造记录）」自相矛盾。** 任务在该状态下验收状态**未知**，横幅却断言了一个肯定结论 | `src/client.js:1580` 过滤器第三项 `(task.review?.approved && !task.userAcceptance?.latest)`：投影失败时 `userAcceptance` 整体缺失 → 命中该项 → 进入「待你决定」清单；`src/client.js:1592` `decisionLabel` 对该任务返回「（审核已通过）」。**我用真实后端复现**（损坏 `.agent-team-manager/management.json`）：`project.acceptanceError="Expected property name or '}' in JSON at position 2 (line 1 column 3)"` 且 `task.userAcceptance` 缺失 → 实测横幅文本：`待你决定：1 项 T-1 任务T-1（审核已通过）   本项目的验收记录不可读取（已停用，未伪造记录）：…` | 投影失败时**不得**生成「待你决定」清单与肯定标签。应整体抑制该清单，或对所有受影响任务改用中性标签（如「（验收状态不可读）」），并在文案中明确「以下任务因投影失败而无法判定验收状态」。补 1 条测试断言：投影失败时横幅**不含**「审核已通过」/「待你决定：N 项」 | **新发现 / 未修复** |
| **F-2** | **中** | `blocked` 表达式中的 `\|\| !!acceptanceError` 项**在所有可达产品状态下均为死代码**，且**无任何测试覆盖**（变异体 (b) 存活） | `src/client.js:1650`。根因在 `src/index.js:327-331`：`project.tasks = project.tasks.map(...)` **位于 `try` 内**，抛异常时该赋值不执行 → 任务不带 `userAcceptance` → 客户端 `view===undefined` → `!view` 已为 true。我用真实后端实测确认：`task.userAcceptance present = false`、`view = undefined` → `!view === true`。故删除该项在真实链路上**不可观测**（非线上缺陷），但它是**未被测试保护的冗余项**，也使「投影失败 ⇒ 控件禁用」这一安全属性缺乏独立保障 | 二选一：**(i)** 删掉 `|| !!acceptanceError`（因 `!view` 已覆盖），并在 `src/index.js` 侧把 `project.tasks` 的投影结果改为**原子提交**（先算后赋值，失败时显式写入 `userAcceptance:null` + `acceptanceError`），使语义自洽；**(ii)** 保留该项，并补 1 条测试直接断言「在 `view` 存在且 `acceptanceError` 非空时控件仍被禁用」。**无论哪种，必须让该表达式有测试锁定** | **新发现 / 未修复** |
| **F-3** | **中** | **抽屉的「顶层失败 alert」完全没有测试保护** —— 把 `src/client.js:1656` 整行删掉（`acceptanceError ? h('p',{role:'alert',...}) : null` → `null`），**25 个验收测试全部通过**（变异体 q1，SURVIVED）。上一轮声称的「抽屉在独立顶层 alert 中渲染原因」这一修复点**未被证明** | 我注入 q1 后实测：`fail=0`，全部 25 例通过。原因是原因文本仍可经 `:1657` 的 `!view` 状态行到达用户，故「原因可达」这一**结果**成立，但**该修复点本身无测试** | 补 1 条测试：断言抽屉中存在 `role='alert'` 且 `className='atw-banner atw-error'` 的元素，且其文本包含原因原文 |
| **F-4** | **中** | **抽屉状态行里的原因被硬编码为常量，测试不报错** —— 把 `src/client.js:1657` 的 `用户验收记录不可用：${acceptanceError}` 改成 `用户验收记录不可用`（常量），**全部测试通过**（变异体 q2，SURVIVED） | 注入 q2 后实测 `fail=0`。`:1657` 的原因回显（上一轮 N-1 的直接修复点）**无独立断言** | 补 1 条测试：分别断言横幅与抽屉**各自**（而非仅"至少一处"）包含 `REASON` 原文 |
| **F-5** | **低** | **`decisionLabel` 的「（审核已通过）」标签在「用户验收」语境下措辞不准** —— 该标签描述的是**技术审核**结论，而横幅/抽屉语境是**用户验收**；且「审核已通过」并未表达"尚未验收、待你决定"这一真实语义 | `src/client.js:1592`。同一横幅里 `待你决定：1 项` 与 `（审核已通过）` 并列，读作"已通过所以待你决定"，语义拧巴 | 建议改为「（待你验收）」/「（待验收）」一类直接表达"等待用户决定"的措辞，避免与「独立技术审核」混淆 |
| **F-6** | **低** | **交付包 `.tgz` 与工作源码之间没有任何自动化守卫** —— 全量 `test/*.test.js` 中无任何用例断言 `dsh-agent-team-0.5.7.tgz` 内容与源码一致（`grep` 仅命中 `test/host.test.js:51` 读取已安装包的 `package.json`，非一致性校验） | 我手工比对：解包 26 个文件，**0 处不一致、0 处缺失**，SHA-256 全部匹配（见 §5）。但该结论**只能靠人工复核获得**，下一轮改动极可能漏改包 | 补 1 条测试：解包 `.tgz`（或读 `package/` 成员）并逐文件断言 SHA-256 与工作源码一致 |

### 已修复项（上一轮遗留）

| 编号 | 严重度 | 问题 | 证据 | 必改项 | 状态 |
|---|---|---|---|---|---|
| **M-1** | 阻断 | 后端写项目级、客户端读任务级，原因永不达用户 | `src/index.js:331` 写 `project.acceptanceError`；`src/client.js:1368` 读 `project?.acceptanceError`（字段一致）。真实后端复现投影失败后，原因原文同时出现在横幅与抽屉 | — | **已修复** |
| **M-2** | — | 原因链与产物闸门零覆盖 | `test/task-acceptance-reason.test.js`（10 例）+ `test/task-acceptance-route.test.js:152-174`（产物闸门）；变异体 (d)(f) 均 KILLED | 残余缺口见 F-2/F-3/F-4 | **部分修复** |
| **S-1** | — | 标签与排序顺序不一致 | `src/client.js:1592` `decisionLabel` 与 `:1585` `decisionRank` 顺序一致；6 种可达组合穷举零分歧；变异体 (e) KILLED | — | **已修复** |

---

## 2. M-1 复核：读写字段是否已对齐

### 2.1 字段对齐

| 角色 | 位置 | 代码 |
|---|---|---|
| **写入** | `src/index.js:331` | `}catch(error){project.acceptanceError=error.message}` — **项目级** |
| **读取** | `src/client.js:1368` | `const acceptanceError = project?.acceptanceError \|\| ''` — **项目级** |

`src/client.js:1362` `const tasks = array(project?.tasks)`；`:1363-1367` 有一段明确注释说明「后端记录在项目上而非任务上，从任务读会静默丢失原因」。**读写字段现已一致，M-1 成立。**

`grep -n "acceptanceError" src/client.js` 全文命中仅 5 处（`:1368` 定义、`:1594` 横幅、`:1650` blocked、`:1656` 顶层 alert、`:1657` 状态行、`:1667` 不可用原因），**无任何 `task.acceptanceError` 残留读取**。

### 2.2 原因是否真的渲染到两处（真实后端驱动，非 fixture 造假）

我用**真实后端**制造了一个可达失败（损坏 `.agent-team-manager/management.json`，`manager-store.js:10` 的 `read()` 会抛 JSON 解析错），经 `src/index.js` 的真实路由取到快照：

```
HEALTHY: acceptanceError = undefined
HEALTHY: task.userAcceptance present = true

CORRUPT STORE: project found = true
CORRUPT STORE: project.acceptanceError = "Expected property name or '}' in JSON at position 2 (line 1 column 3)"
CORRUPT STORE: task.userAcceptance present = false
```

以该**真实形状**（任务无 `userAcceptance`）驱动真实组件，实测渲染：

- **看板横幅**：`… 本项目的验收记录不可读取（已停用，未伪造记录）：Expected property name or '}' in JSON at position 2 …` ✅ 原因到达
- **任务抽屉**：`用户验收记录不可读取（已停用，未伪造记录）：<原因>` + `用户验收记录不可用：<原因>` + `当前不可记录：本项目的验收记录不可读取，请刷新后重试。` ✅ 原因到达

**结论：M-1 的"原因不达用户"确已修复。**

### 2.3 控件是否被禁用

实测 `accept.props.disabled === true`（真实后端失败态）。**是。** 但见 §4 对 `blocked` 表达式有效性的说明（F-2）。

### 2.4 抽屉内原因重复三次（低severity观察，未列为独立缺陷）

真实失败态下抽屉同时输出：顶层 alert（`验收记录不可读取（已停用，未伪造记录）：X`）、状态行（`用户验收记录不可用：X`）、不可用原因行（`当前不可记录：本项目的验收记录不可读取，请刷新后重试。`）。**三处措辞一致、不矛盾**，但冗余。建议保留顶层 alert + 不可用原因行，状态行在 `acceptanceError` 分支改为不复述原因。

### 2.5 一个此前未被报告的事实（支撑 F-1）

真实失败态下 `task.userAcceptance` **整体缺失**（不是"存在但字段错"）。因此 `src/client.js:1580` 的横幅过滤器第三项 `(task.review?.approved && !task.userAcceptance?.latest)` **必然命中** → 任务被列入「待你决定」。这正是 F-1 的机制。

---

## 3. 变异测试（核心）

### 3.1 方法

- 每次变异前对 `src/client.js` / `src/index.js` 做**字节级备份**并记录 SHA-256。
- 注入单个变异 → 运行 `node --test test/task-acceptance.test.js test/task-acceptance-route.test.js test/task-acceptance-banner.test.js test/task-acceptance-reason.test.js`。
- 每次**立即还原**备份 → 重新计算 SHA-256 与基线比对，确认 `match=true`。
- 全程结束再次核对 `client.js` 与 `index.js` 的 SHA-256 与基线一致（见 §3.4）。

**基线（变异前）**：`tests=25  pass=25  fail=0  skipped=0`

### 3.2 指定的 8 个变异体

| 变异 | 内容 | 结果 | 实测 pass/fail | 判定 | 被杀死的测试 |
|---|---|---|---|---|---|
| **(a)** | 客户端改读 `task.acceptanceError`（**重现原 M-1 bug**） | **KILLED** | pass=20 / **fail=5** | ✅ 有效 | the backend failure reason reaches the board banner / …the task drawer / a failed project projection blocks the acceptance control and says why / a failed project projection is announced in the drawer… / the banner and the drawer report the same failure consistently |
| **(b)** | `blocked` 去掉 `\|\| !!acceptanceError` | **SURVIVED** | pass=25 / **fail=0** | ❌ **覆盖缺口** | （无） |
| **(c)** | 「为什么不可用」说明替换为误导句 | **KILLED** | pass=24 / **fail=1** | ✅ 有效 | a failed project projection blocks the acceptance control and says why |
| **(d)** | 删除抽屉「证据强度限定」句 | **KILLED** | pass=24 / **fail=1** | ✅ 有效 | the evidence-strength limit is always stated to the user |
| **(e)** | 标签顺序回退为 `stale` 优先（**重现 S-1**） | **KILLED** | pass=24 / **fail=1** | ✅ 有效 | the label of a pending item agrees with its priority |
| **(f)** | 删除服务端产物闸门 `throw fail('交付原文未完整核实，暂不能验收',409)` | **KILLED** | pass=24 / **fail=1** | ✅ 有效 | the acceptance route refuses a decision when a declared artifact cannot be read |
| **(g)** | 删除横幅溢出提示「另有 N 项待决定未列出」 | **KILLED** | pass=10 / **fail=15** | ✅ 有效 | 15 条（含多条**看似无关**的用例也失败——因溢出提示是横幅文本的一部分，删除后多条文本断言连带失效） |
| **(h)** | 删除 `decisionRank` 优先级排序 | **KILLED** | pass=24 / **fail=1** | ✅ 有效 | the banner lists the pending items in decision priority |

**指定变异体结果：KILLED = 7 / 8，SURVIVED = 1（仅 (b)）。**

### 3.3 额外追加的变异体（针对本轮新发现）

| 变异 | 内容 | 结果 | 实测 pass/fail | 判定 |
|---|---|---|---|---|
| **(q1)** | 删除抽屉顶层失败 alert（`src/client.js:1656` → `null`） | **SURVIVED** | pass=25 / **fail=0** | ❌ 覆盖缺口（F-3） |
| **(q2)** | 抽屉状态行原因硬编码为常量（`:1657`） | **SURVIVED** | pass=25 / **fail=0** | ❌ 覆盖缺口（F-4） |
| **(q3)** | 横幅**总是**宣称故障（健康项目也报） | **KILLED** | pass=20 / **fail=5** | ✅ 有效 |
| **(q4)** | 横幅在投影失败时抑制待决清单（诚实沉默） | **SURVIVED** | pass=25 / **fail=0** | ❌ 覆盖缺口（F-1 无测试） |

### 3.4 源码还原完整性

```
client.js sha256=590742e74d2686020ec049014ffa56691e16acee3662e43532d96ef4030eca36  base=…0eca36  match=true
index.js  sha256=98e2cea44981a3633131939b787c69c8dfc51c22ea09623a88d26180912cd2fa  base=…cd2fa  match=true
```

**每一次变异后均单独核验 `restore verified (sha256=… == base: true)`，无一次残留。**

### 3.5 为什么 (b) 存活 —— 精确机理（已用真实后端证实）

`src/index.js:327-331`：

```js
try {
  const records = await metadata.taskAcceptances(...)      // 可能抛
  const evidence = await readEvidenceIndex(...)            // 可能抛
  project.tasks = project.tasks.map(task => ({...task, userAcceptance: ...}))  // ← 仅在 try 内成功时执行
} catch (error) { project.acceptanceError = error.message }
```

投影失败时 `project.tasks` **未被重新赋值** → 任务**不带** `userAcceptance` → 客户端 `view===undefined` → `!view===true` → `blocked` **本已为 true**。

我用真实后端（损坏 acceptance store）实测确认：

```
CORRUPT STORE: task.userAcceptance present = false
=> client `view` = undefined  => !view === true
=> blocked is ALREADY true via !view
```

因此 `|| !!acceptanceError` 是**不可达效果项**。同时我实测确认：**即使勾选确认框**（`form.acceptanceConfirm=true`）、`view` 存在、`capable=true`、`tracker=true` 全部成立，移除该项后按钮**仍为 disabled**（我以探针逐项打印 `blocked` 的 6 个分量：`{"busy":false,"confirm":false,"hasView":true,"capable":true,"tracker":true,"acceptanceError":"boom"}`）。

**结论：(b) 不是线上缺陷，而是「无测试保护的死代码 + 安全属性缺乏独立保障」**。已记为 F-2。

### 3.6 测试质量独立评估

**健康 vs 故障 两组用例是否可区分？—— 是，可区分。**

我额外做了「单向塌缩」实验：

| 注入 | 结果 | 失败用例 |
|---|---|---|
| 客户端**永远**报故障（`acceptanceError` 恒为常量） | **fail=6** | 故障侧 3 条 + **健康侧 3 条**（the backend failure reason reaches the board banner / …the task drawer / a healthy project shows no unreadable-record warning at all / an unfaulted project explains the ordinary confirmation gate instead / the banner and the drawer report the same failure consistently / a failed project projection is announced in the drawer…） |
| 客户端**永远**报健康（`acceptanceError` 恒为 `''`） | **fail=5** | 故障侧 3 条 + 健康侧 2 条（…blocks the acceptance control and says why 等） |

即：把任一方向塌缩为常量，**对侧测试都会失败**。**这两组用例是真实判别，不是同义反复。** ✅

**其余质量评价：**

- `test/task-acceptance.test.js`（5 例）：断言真实行为——确认开关、非法结论拒绝、幂等重放、指纹随产物/审核变化、备注上限、非字符串备注被忽略、**`tasks.json` 字节前后完全一致**。**质量高，非套套逻辑。**
- `test/task-acceptance-route.test.js`：真实 tracker fixture + 真实路由；覆盖非 tracker 工作区 403、任务不存在 404、指纹不符 409、未显式确认 400、**产物不可读 409**。**质量高。**
- `test/task-acceptance-banner.test.js`（5 例）：溢出计数、入口按钮打开最高优先级任务、优先级排序、标签与优先级一致、无溢出时不得出现溢出提示。**真实行为断言，且 (e)(g)(h) 均被杀死 → 判别力已证实。**
- `test/task-acceptance-reason.test.js`（10 例）：见 F-3/F-4 —— **其 fixture 恒带 `userAcceptance`（`:21`），与真实后端失败形状（任务不带 `userAcceptance`）不符**，导致「原因出现在顶层 alert」这一具体修复点无测试可断言。**这是本轮覆盖缺口的根因。**

---

## 4. 真实测试套件数字

### 4.1 显式列出 `test/*.test.js`（推荐口径）

```
$ node --test --test-reporter=tap "test/*.test.js"
# tests 278
# pass 277
# fail 0
# skipped 1
# todo 0
# duration_ms 28486.8483
```

**真实失败 = 0。** 唯一 skipped 为 `p0-read reaches the real store and reports the registered binding`，原因 `SKIP set WORKBENCH_WORKSPACE_ID to run against this installation` —— 与本次范围无关的环境跳过。

> 注：复审期间并发执行者新增了 `test/acceptance-v2.test.js`，故测试总数从 277 增至 278（该文件属并发范围）。

### 4.2 Node 默认发现

```
$ node --test --test-reporter=tap
not ok 15 - test\helpers\p0-process.js
# tests 288
# pass 286
# fail 1
# skipped 1
```

### 4.3 两者的差 = `p0-process.js` 发现产物（**非本次缺陷**）

- 差值：`288 − 278 = 10` 个文件，其中 1 个被判失败。
- 唯一失败项 `test\helpers\p0-process.js` 是**子进程辅助脚本**，其内容为：

  ```js
  import { p0Store } from '../../src/p0-store.js'
  process.send({ready:true})
  process.on('message',async message=>{ … process.send({result}); process.disconnect()})
  ```

  它依赖 `process.on('message')`（IPC 模式），被 Node 默认发现当成测试文件运行，因**没有父进程 IPC 通道**而报错。
- **已用 git 确认该文件在基线提交 `f2114db` 中原样存在**：

  ```
  $ git show f2114db:plugin/dsh-agent-team/test/helpers/p0-process.js
  import { p0Store } from '../../src/p0-store.js'
  process.send({ready:true})
  process.on('message',async message=>{…})
  ```

  → **基线既有，非本轮引入，非本轮缺陷。**

### 4.4 本次范围内的验收测试子集

```
$ node --test --test-reporter=tap test/task-acceptance.test.js test/task-acceptance-route.test.js \
    test/task-acceptance-banner.test.js test/task-acceptance-reason.test.js
# tests 25
# pass 25
# fail 0
```

（构成：banner 5 + reason 10 + route 5 + store/management 5）

### 4.5 环境

```
TEAM_TEST_PYTHON=$env:LocalAppData\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe
DSH_PROFILE_DIR=C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web
node v24.17.0
Python 3.12.14
```

---

## 5. 交付包 ↔ 源码字节一致性

### 5.1 `lib/client.js` ↔ `src/client.js` 构建产物

以 `scripts/build.mjs` 的**完全相同逻辑**构建到临时目录（不写仓库）后比对：

```
fresh build : 0676bf790acc2532b2b7a4903d37278222661f59b13ef68a5193b149dd5b3bca
repo lib    : 0676bf790acc2532b2b7a4903d37278222661f59b13ef68a5193b149dd5b3bca
BYTE-IDENTICAL: True
sizes: 204734 vs 204734
```

**✅ 字节一致。** 另有既有守卫测试 `test/command-outcome-client.test.js:457` 逐字节断言该关系 —— 我单独复跑该文件：`tests 9 / pass 9 / fail 0`，其中即包含 `9 the delivered bundle is exactly generated from the workspace source` ✅。

### 5.2 `dsh-agent-team-0.5.7.tgz` ↔ 工作源码

以 `tar -xzf … -C <dir>` 解包到 `%TEMP%\wbacc-pkg\`（**未使用 PowerShell 重定向**，避免 UTF-16 假失配），再逐文件计算 SHA-256 比对：

```
pkg file count = 26

--- MISMATCHED (both present, different bytes) ---
  (none)

--- MISSING FROM PACKAGE (in working src, not packaged) ---
  (none)

--- lib/client.js ---
  pkg = 0676bf790acc2532b2b7a4903d37278222661f59b13ef68a5193b149dd5b3bca
  src = 0676bf790acc2532b2b7a4903d37278222661f59b13ef68a5193b149dd5b3bca
  equal = true

--- concurrent-executor files excluded from package? ---
  src/project-identity.js packaged = false
  src/relation-store.js    packaged = false
  src/legacy-adapters.js   packaged = false

--- files in package but NOT in working source ---
  (none)
```

**✅ 26 个文件全部字节一致，无缺失、无多余、无内容差异。**
**✅ 并发执行者的 `project-identity.js` / `relation-store.js` / `legacy-adapters.js` 已正确排除在包外**（符合任务约束）。

**但：该一致性无任何自动化守卫**（见 F-6）。

---

## 6. 本轮新引入缺陷的排查（逐项回答）

| 排查项 | 结论 |
|---|---|
| 「为什么不可用」说明行在**所有**情况下都正确、不会说错原因？ | **基本正确，但存在一处说错可能的边界**。`:1667` 的判定链为 `acceptanceError → !capable → !workspace?.tracker → !view → busy → 默认`。当 **`busy` 为 true 且 `acceptanceError` 为空** 时落到默认分支「请先勾选上方确认框」，而真实原因是「正在提交」——**说错了**（`busy` 分支排在最后，永远轮不到）。顺序应为 `busy` 优先。**建议：把 `busy` 判断提到最前。** 另：`:1667` 的 `acceptanceError` 分支排在 `busy` 之前，投影失败 + 正在提交时会说「不可读取」——尚可接受。 |
| 抽屉新增的顶层 alert 是否与既有状态行重复/矛盾？ | **重复但不矛盾**：真实失败态下原因在抽屉出现 **3 次**（顶层 alert / 状态行 / 不可用原因行），措辞一致。建议状态行在 `acceptanceError` 分支不再复述原因。**未发现互相矛盾的文案。** |
| `decisionLabel` 是否在**所有**情况下与 `decisionRank` 一致（含 `latest.decision==='accepted'` 且 `stale:true`）？ | **完全一致**。我穷举 6 种可达组合：<br>`null/false`→rank2「（审核已通过）」(不入横幅)；`null/true`→rank1「（验收过时）」；`accepted/false`→rank2「（审核已通过）」(不入横幅)；`accepted/true`→rank1「（验收过时）」；`changes_requested/false`→rank0「（修改后待复验）」；`changes_requested/true`→rank0「（修改后待复验）」。**rank 与 label 零分歧。** 唯一语义瑕疵见 F-5（措辞），非一致性问题。 |
| `lib/client.js` 是否与新构建字节一致？ | **✅ 是**（§5.1，SHA-256 `0676bf79…3bca`）。 |
| `.tgz` 是否与工作源码一致？ | **✅ 是**（§5.2，26/26 文件 SHA-256 全等）。 |

---

## 7. 我无法核实的事项（诚实声明）

1. **真实浏览器渲染**：所有前端验证均通过 `node:vm` + React 元素替身完成，**未在真实 Chromium/DSH Web GUI 中打开过面板**。实际 CSS 布局、折行、滚动、窄屏表现、`role='alert'` 的实际可访问性播报**未经真实浏览器验证**。
2. **已安装 DSH GUI 的实际行为**：我只测试了**源码**（`src/index.js`），**未加载已安装的 `node_modules/dsh-agent-team`**，也无法确认用户当前运行的 GUI 是否已升级到本轮代码。宿主侧 `ctx.workspaceRegistry` / `resolveWorkspace` 的真实行为由 `test/host.test.js` 在**安装 profile** 下间接覆盖，但未做端到端人工验证。
3. **并发执行者改动的影响**：`src/project-identity.js` / `src/relation-store.js` / `src/legacy-adapters.js` 及 `test/acceptance-v2*.js` 属并发范围，**我未审查其实现**，仅在打包一致性检查中确认它们被正确排除。全量套件中它们当前全绿，但这不构成对它们的结论。
4. **`.tgz` 的可安装性**：我只做了字节比对，**未实际执行安装**（任务约束禁止安装/部署）。
5. **并发期间的源码漂移**：复审期间 `test/task-acceptance-reason.test.js` 被并发执行者改动过（219 → 218 行）。我在改动后**重跑了全部 8 个指定变异体与 4 个追加变异体**，结论完全可复现（KILLED=7 / SURVIVED=1，追加 3 存活）。但**最终提交前仍应再跑一次**，因为并发写入可能再次发生。
6. **`management.json` 的实际并发写语义**：我只验证了「损坏 → 投影失败 → 原因达用户」这一条路径；未穷举 `manager-store.js` 的 `chain` 串行化在并发写入下的全部边界。

---

## 8. 边界声明

- **全程未修改任何仓库文件**（除本报告）。`src/client.js`、`src/index.js`、`src/management.js`、`src/manager-store.js`、`lib/client.js` 的 SHA-256 在复审前后完全一致，`git status` 显示的 `M` 标记均为实现方本轮自己的改动。
- 全部变异注入均采用「**注入 → 立即还原 → 校验 SHA-256**」流程，共 12 次注入，**12/12 还原校验通过**，最终 `match=true`。
- 全部探针脚本位于 `%TEMP%\wbacc-mut\`、`%TEMP%\wbacc-build\`、`%TEMP%\wbacc-pkg\`，**未落入仓库**；临时 tracker fixture（`projects/accept-*-probe-*`）已全部清理（`Get-ChildItem projects -Filter "accept-*"` → 空）。
- 复现后曾临时损坏 `.agent-team-manager/management.json`，**已从备份原样还原**（`Test-Path` → True，内容为原始 JSON）。
- 未安装、未部署、未重启宿主、未投递命令、未修改账本或并发执行者的任何文件。

---

## 9. 结论签署

**`needs_revision`**

- **上一轮 M-1（阻断）与 S-1 已真实修复**，并经我独立复现 + 变异测试双重确认（M-1 重现 bug → 5 测失败；S-1 回退 → 1 测失败）。
- **M-2 仅部分关闭**：新增测试有效（(d)(f) 被杀死），但**存在 4 处覆盖缺口**，其中指定的变异体 **(b) 存活**，追加变异体 **(q1)(q2)(q4) 存活**。
- **新发现 1 个高危诚实性缺陷 F-1**：项目投影失败时，看板横幅会把验收状态**未知**的任务列为「待你决定」并打上**肯定标签「（审核已通过）」**，与同一横幅内的「验收记录不可读取（已停用，未伪造记录）」直接矛盾。**该缺陷在真实后端失败态下可复现**，且**无任何测试覆盖**（(q4) 存活）。
- 交付包与源码字节一致（26/26），`lib/client.js` 与新构建字节一致。

**放行门槛（建议按此顺序处理）**：

1. **必改**：F-1（投影失败时抑制「待你决定」清单与肯定标签）—— 高
2. **必改**：F-2（让 `blocked` 中 `|| !!acceptanceError` 要么被删并改为原子投影、要么被测试锁定）—— 中
3. **必改**：F-3 + F-4（补「顶层 alert 存在且含原因」与「横幅/抽屉各自含原因原文」两条断言）—— 中
4. **建议**：F-5（标签措辞改为直接表达「待你验收」）—— 低
5. **建议**：F-6（补 `.tgz` ↔ 源码一致性守卫测试）—— 低
6. **建议**：`:1667` 的 `busy` 判断前移（当前「正在提交」永远显示为「请先勾选确认框」）

---

*复审产出：真实后端驱动的失败态复现（损坏 acceptance store）、12 次定向变异（KILLED=9 / SURVIVED=3 指定与追加合计，其中指定变异体 7/8）、278 例全量套件独立复跑、交付包 26 文件 SHA-256 全量比对、6 种标签/排序组合穷举。复审过程未采信任何实现方或其他审核者的结论。*
