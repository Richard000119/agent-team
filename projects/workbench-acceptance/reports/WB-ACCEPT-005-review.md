needs_revision

# WB-ACCEPT-005 第五轮独立对抗性复审（最小用户验收路径）

**复审性质**：falsification（证伪优先）。默认假设实现者在第四轮修复中引入了新错误。本轮**自写**变异扫描器与行为级裁决器，不依赖项目自带的 `scripts/mut-round2.mjs` 作为唯一证据来源（该脚本被独立审计并单独评价，见 §5）。

**复审范围**：`plugin/dsh-agent-team/src/client.js`、`src/index.js`、`src/management.js`、`src/evidence-index.js`、`scripts/mut-round2.mjs`、`dsh-agent-team-0.5.7.tgz` 候选包，以及 4 个验收测试文件。

---

## 0. 源冻结确认与哈希

复审**开始于源冻结之后**。以下哈希在**复审开始时**逐一核对，全部匹配；复审**结束时**再次核对，**仍然全部匹配**（期间仓库有并行的 `workbench-v10` 项目在改动其它文件，但下述 4 个文件内容未变）。

| 文件 | SHA-256 | 开始时 | 结束时 |
|---|---|---|---|
| `plugin/dsh-agent-team/src/client.js` | `41C9F7C0DCD6B1A348CF44B24B83014B6748D0C55A860B3777F39415349AF756` | ✅ 匹配 | ✅ 匹配 |
| `plugin/dsh-agent-team/src/index.js` | `7EB1A2DFFDC959F011D309987BC847F77F2BF638B527E008030B33E3092E94CB` | ✅ 匹配 | ✅ 匹配 |
| `plugin/dsh-agent-team/lib/client.js` | `BA53BFC66B19E8F0DF86CAA727BC04048D1A613462E88F86DD81214201ACF5D6` | ✅ 匹配 | ✅ 匹配 |
| `plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz` | `ACB8543C174FF39AD547092F2B089061C16135B175754142B6163BF6A7D3E25F`（197927 B，26 文件） | ✅ 匹配 | ✅ 匹配 |

**我没有改动真实仓库的任何文件。** 所有变异、探针、临时副本全部位于 `%TEMP%\wbacc5\`，已在结束时**整体删除**（已复验目录不存在）。

- 真实仓库 `.agent-team-manager/` 目录**存在但为空**，其中**没有** `management.json`；复审开始前即如此，复审结束后仍然如此（`Test-Path` = False）。我的路由探针写入的 `management.json` 只产生在 `%TEMP%` 的 fakeroot 内，随 TEMP 一并删除。
- 仓库内**没有**新增 `projects/probe*` 目录，无 `accept-probe-*` 残留。
- `git status` 中的 `M`/`??` 条目全部是实现者与并行项目的工作，不含本轮复审的产物。

---

## 1. 结论摘要

| 项 | 结论 |
|---|---|
| N-1 修复（stale 任务仍待决） | ✅ **成立且承重** —— 我用自写探针独立证明 |
| N-2 修复（审核未通过不列为待决） | ✅ **成立且承重** —— 我用自写探针独立证明 |
| 复审建议 3（勾选 → 按钮可用 正向对照） | ✅ **成立且承重**，**不是重言式** |
| 复审建议 2（M-1 闸门显式读三源） | ✅ **成立且承重**，正常路径无误伤 |
| H-1 / H-2 / M-1 / L-1 | ✅ 沿用第四轮结论，本轮未推翻（附 §8 一条旁证） |
| 交付包可信性 | ✅ 26/26 逐字节一致，入口按钮表达式原样保留 |
| **新发现 U-3** | ❌ **真实缺陷**：「已验收且未过时的任务不得再列为待决」无任何断言钉住 |
| **新发现 U-4** | ❌ **真实缺陷**：抽屉里的「独立技术审核结论」通过/要求修改 无任何断言钉住 |

**判决：`needs_revision`** —— 第四轮的四项修复本身全部成立且承重，但按本轮标准（"no new surviving mutations or functional defects"），**我自写的扫描器找到了两个存活的、行为确实会改变的变异**，其中 U-3 落在**后端真实可产生的形状**上（已验收且未过时的任务是系统最常见的状态），因此不能按"等价变异"放过。

---

## 2. 我如何工作（可复现）

### 2.1 环境（两个必须知道的陷阱）

1. **PATH 上的 `node` 是 shim**：`C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\.desktop-bin\node.cmd`。我用 `C:\nvm4w\nodejs\node.exe`（真实 Node v24.13.0）显式调用。
   - 附带发现（**不是项目缺陷**）：在 DSH 自带的 node shim 下，`process.execPath` 是 `…\DSH Desktop\DSH Desktop.exe` 而不是 `node.exe`，用它重新拉起子进程会去启动 Electron 应用。我第一版扫描器因此踩中，改用显式真实 node 路径解决。
2. **必须用 TAP 统一摘要 + `--test-concurrency=1`**：
   - 用默认 `spec` reporter 时每个文件各打一份汇总，naive 解析会少算；
   - 不加 `--test-concurrency=1` 时，路由测试共享同一 workspace root 并争抢 `.agent-team-manager/management.json`，会稳定出现 4 个**与本项目无关的**失败。**这是项目自身测试套件的一个真实健壮性属性**（见 §8 观察 O-1）。

### 2.2 基线

- 4 个验收测试文件（真实仓库）：**38 tests / 38 pass / 0 fail**。
- 全量套件（显式列出 `test/*.test.js`，排除 `test/helpers/`）：**291 tests / 290 pass / 0 fail / 1 skipped** —— 与 `implementation.md` 第 599 行声明**完全一致** ✅。
  - 注意：不显式列文件而直接 `node --test` 时，node 会把 `test/helpers/p0-process.js` 当测试文件收进来，得到 `301 / 299 / 1 fail`；那个文件是 IPC 辅助脚本（`process.send({ready:true})`），**不是测试**。这是既有现象，与验收工作无关（见 O-2）。

---

## 3. N-1 与 N-2：我自写的独立探针（不复制项目夹具）

我没有沿用项目的测试用例，而是**直接对 `src/client.js:1592` 的过滤式**做形状枚举与等价变异。

### 3.1 源码事实

```js
// src/client.js:1591-1592
const unprojected = task => !task.userAcceptance || typeof task.userAcceptance !== 'object'
const userDecisionTasks = acceptanceError ? [] : tasks.filter(task =>
  !unprojected(task) &&
  (task.userAcceptance?.stale
   || task.userAcceptance?.latest?.decision === 'changes_requested'
   || (task.review?.approved && !task.userAcceptance?.latest)))
```

### 3.2 我自写的形状矩阵（用**真实投影函数** `src/management.js:taskAcceptanceView` 构造，而非手写夹具）

后端 `taskAcceptanceView` 的定义是 `stale = !!latest && latest.submissionKey !== submissionKey`，且 `submissionKey`（`src/management.js:5-11`）**包含 `review`**。据此，后端能产生的形状及其正确行为如下：

| 后端可产生的真实形状 | 源码行为 | 是否正确 |
|---|---|---|
| 已验收 + 指纹当前（`latest=accepted, stale=false`） | **不**列为待决 | ✅ 正确 |
| 已验收 + 指纹过时（`stale=true`） | 列为待决，标「（验收过时）」 | ✅ 正确（N-1 场景） |
| `changes_requested` + 指纹当前 | 列为待决，标「（修改后待复验）」 | ✅ 正确 |
| 从未验收 + 审核通过 | 列为待决，标「（审核已通过）」 | ✅ 正确 |
| 从未验收 + 审核未通过 | **不**列为待决 | ✅ 正确（N-2 场景） |
| 已验收 + 审核事后被改为未通过 | 列为待决，标「（验收过时）」 | ✅ 正确（旧的接受记录已不描述账本现状，须重新核对） |

我另外穷举了 **36 个后端可产生的形状**（3 种审核状态 × 6 种验收历史 × 指纹过时/当前），把源码过滤式与 §4 的 U-3 变异逐形状对拍。

### 3.3 承重性（自写变异，用我自己的判定逻辑）

| 变异 | 结果 | 失败用例 |
|---|---|---|
| 删掉 `stale` 支 | **KILLED Δ+1** | `a task that was accepted and whose delivery later changed is still pending a decision` |
| `review.approved` 支改为 `task.review && ...`（真值对象） | **KILLED Δ+1** | `a task whose technical review was rejected is not pending your decision` |
| `unprojected` 守卫改为 `=== null`（只挡 null） | **KILLED Δ+1** | `a task whose acceptance field is missing entirely is excluded too` |

**结论：N-1 与 N-2 的新测试是真正承重的，且是对"分支形状"敏感，不只是对"删除"敏感**（`review.approved` 改成真值对象这种"看起来等价"的写法也会被抓到，Δ=+1）。

我自己写的另外 4 个 N-1 形状（记录带额外字段 / history 非空 / review 缺席 / stale+review 被拒）在源码下**全部**得到 `pending=true, 标签=（验收过时）`，与 N-1 的意图一致。

### 3.4 N-1/N-2 修复本身没有引入新问题

`stale` 支与 `review.approved` 支的**求值顺序**不会产生"标签与排序分叉"：`decisionLabel`（1604）与 `decisionRank`（1597）用的是同一顺序（`changes_requested` → `stale` → 其余），我在 §3.2 的 36 形状穷举里没有找到任何"标签说 A、排序说 B"的形状。

---

## 4. 两个新发现的「源码正确但未被钉住」缺陷

### 4.1 U-3（中高）—— 「已验收且未过时的任务」不得再列为待决：无断言

**这是什么**：把 `stale` 支改写成 `task.userAcceptance?.latest?.decision === 'accepted'`，语义从"交付变了"变成"曾经接受过"。

**源码（正确）**：
```
待你决定：0 项 当前没有待决定任务。
```
**变异后（错误）**：
```
待你决定：1 项 ACC T-ACC（审核已通过）
```
一个**用户已经验收完成**的任务被重新列入"待你决定"，并且被打上"（审核已通过）"这个肯定标签 —— 同时重现了 N-2 所禁止的"标签谎称"形态。

**为什么不是等价变异**：这个形状（`latest.decision==='accepted'` 且 `stale===false`）**是后端最常见的状态**——每一条已验收记录都长这样。我在 §3.2 的 36 形状穷举里，源码与该变异在 **6 个形状**上分歧，全部属于这一类。

**为什么测试抓不住**：项目现有的验收测试**从未构造过"已验收且指纹当前"的任务**。现有夹具是：`latest:null`（未验收）、`latest:{decision:'accepted'}` + `stale:true`（已验收且过时）、`latest:{decision:'changes_requested'}`。**"已验收且不过时"这一格是空的**——和第四轮 N-1 的根因（"从来没构造过 stale:true 且 latest 已 accepted 这一组合"）**形状完全对称**。

**证据**：
- 变异存活：`survived`（Δ=0），全套 38 个测试零反应。
- 行为差异已通过真实客户端渲染（`vm.runInNewContext` + 项目同款假 React harness）实测，上述两行横幅是**实际渲染输出**。

**需要的修复**：新增一条承重测试，夹具为 `userAcceptance={submissionKey:'k', latest:{decision:'accepted'}, history:[{decision:'accepted'}], stale:false}`，断言横幅为 `待你决定：0 项`、**不出现**该任务 id、**不出现**「（审核已通过）」。并实测"删掉 `stale` 支"与"把 `stale` 支改写为 `decision==='accepted'`"两种变异都能被抓到。

### 4.2 U-4（中高）—— 抽屉里的「独立技术审核结论」无断言

**这是什么**：把 `src/client.js:1703` 的
```js
task.review.approved ? '通过' : '要求修改'
```
取反。

**源码（正确）**：审核被拒的任务，抽屉显示 `独立技术审核结论（账本记录）：要求修改 · 审核者：r`。
**变异后（错误）**：显示 `通过`。

**为什么重要**：这个字符串是抽屉里**唯一**呈现技术审核结论的地方。横幅上只有验收标签（`（审核已通过）`/`（验收过时）`/`（修改后待复验）`），**不呈现审核结论本身**。也就是说，把"要求修改"显示成"通过"之后，**界面上再无任何一处**能告诉用户这个任务其实没通过技术审核——而这正是 N-2 存在的理由（未通过审核的任务在等工程师，不在等用户）。

**为什么测试抓不住**：我对 4 个验收测试文件做了全文检索：
- `通过` / `要求修改` / `独立技术审核结论` —— **零条断言**。仅有的 `通过` 命中全部出现在 `acceptance-v2.test.js` / `legacy-adapters.test.js` / `org-dispatch.test.js` 的**注释散文**里，与抽屉渲染无关。
- `（审核已通过）` 的命中是**横幅标签**，不是抽屉结论。

**证据**：
- 变异存活：`survived`（Δ=0），全套 38 个测试零反应。
- 行为差异已通过真实客户端渲染实测（打开抽屉后的实际文本）。

**需要的修复**：新增一条承重测试，断言抽屉在 `review.approved===false` 时显示 `要求修改`、在 `approved===true` 时显示 `通过`。实测"取反该三元式"能被抓到。

---

## 5. 独立审计 `scripts/mut-round2.mjs`（复审要求我检查它自身的漏洞）

我把该脚本**原样**在 `%TEMP%` 的 fakeroot 里跑了一遍，并对它的**判定逻辑**做了独立攻击。

### 5.1 它跑出来的结果（可信）

```
BASELINE GREEN: pass=38 fail=0
17/17 全部 KILLED（每项 Δ ≥ 1）
restored=true
```
其中 **N-1 变异 → Δ+1**、**N-2 变异 → Δ+3**，与实现者声明的 `fail=1` / `fail=3` **完全吻合**。两个新变异**确实在清单里**，且**确实有效**。清单锚点 `task.userAcceptance?.stale || ...` 在 `src/client.js` 中**只出现 1 次**，`replace` 的"只替换首个匹配"隐患不存在。

### 5.2 基线门禁（第三轮教训）已修好

第 174 行 `if (baseFail !== 0) { ... process.exit(1) }` —— 基线不绿就**打印并退出 1，且不产出任何判决**。我实测：把基线改红后，它报 `BASELINE NOT GREEN` + `exit 1` + **0 条判决**。这正是第三轮"11/11 KILLED 而真相是 9/11"的根因，已被正确堵死。

### 5.3 崩溃会不会被误判成 SURVIVED（我原以为会，实测不会）

我注入四类崩溃，用**与脚本完全相同的判定逻辑**复算：

| 崩溃形态 | 判定 | 摘要块 |
|---|---|---|
| 源码语法错误 | **KILLED Δ+26** | 存在 |
| 源码模块级 `throw` | **KILLED Δ+26** | 存在 |
| 源码清空 | **KILLED Δ+26** | 存在 |
| 源码中途截断 | **KILLED Δ+26** | 存在 |
| 语义中性改名 | SURVIVED Δ=0 | 存在 |

**结论：崩溃一律判 KILLED，不会被误报为 SURVIVED，也不会因语法错而"假 KILLED"。** 该脚本的判定是可靠的。

### 5.4 残留的小口子（低severity，不构成拒绝理由）

基线门禁只检查 `baseFail !== 0`。若**测试文件找不到**（node 打印 `Could not find '...'`、**不产生 TAP 摘要**），则 `count(out,'fail')` 返回 0 → `baseFail === 0` → **门禁放行**，基线变成假的 0/0。

- **可达性**：很窄。脚本第 7/9 行用 `resolve(process.cwd(),'src/client.js')`，cwd 不对时会先 `ENOENT` 崩溃（我实测：退出码 1，`Error: ENOENT ... 'C:\Windows\Temp\src\client.js'`）。所以要触发这个口子，必须**存在 `src/client.js` 但测试文件缺失**。
- **影响**：在这种环境里，脚本会报出一堆"看起来都没被杀掉"的 SURVIVED，而不是"环境坏了"。
- **建议**（非阻塞）：门禁再加一条 `if (!/^# fail \d+/m.test(baseOut)) { ... exit 1 }`，即"没有 TAP 摘要就当作环境坏了"。

### 5.5 另两条依赖（需在文档中写明）

- 脚本必须**在插件目录下**运行（`resolve(process.cwd(), ...)`）。
- 它用 `execFileSync('node', ...)`，即依赖 PATH 上的 `node` 可用。在本机 PATH 上是 `node.cmd` shim；实测该 shim 对 `--test` 转发正常，17/17 结果与真实 node 一致。

---

## 6. 复审建议 2 / 建议 3：我自己的实证

### 6.1 建议 2（M-1 闸门显式读三源）—— 成立且承重

我在 `src/index.js` 上自写了 8 个闸门变异（G1–G8）：

| 变异 | 结果 |
|---|---|
| G1 去掉闸门里的证据索引读取 | **KILLED Δ+2** |
| G2 去掉 `!Array.isArray(evidence.tasks)` 守卫 | SURVIVED（纵深防御，见下） |
| G3 去掉 `!Array.isArray(acceptanceRecords)` 守卫 | SURVIVED（纵深防御，见下） |
| G4 去掉整个 try/catch | **KILLED Δ+1** |
| G5 去掉产物状态闸门 | **KILLED Δ+1** |
| G6 去掉 `submissionKey` 闸门 | **KILLED Δ+1** |
| G7 去掉任务存在性闸门 | **KILLED Δ+1** |
| G8 去掉投影里的证据索引读取 | **KILLED Δ+1** |

**G2/G3 的存活是可解释的、非功能缺口**：这两行 `if(!Array.isArray(...))` 只有在"读取**成功**但返回非数组"时才生效；而 `readEvidenceIndex` 与 `metadata.taskAcceptances` 的失败路径都是 **throw**，已被 try/catch 统一转成 409。所以这两行在当前实现下**构造上不可达**，属纵深防御。

**闸门读取证据索引会不会因与验收无关的原因误伤？** 我用真实路由 + 真实 fakeroot 跑了 5 个场景：

| 场景 | 结果 | 写入的验收记录数 |
|---|---|---|
| R1 健康项目 | **200** | **恰好 1 条** ✅ |
| R2 `tasks.json` 不是合法 JSON | 404 `任务不存在或账本不可读` | 0 |
| R3 声明的产物读不出原文 | 409 `交付原文未完整核实，暂不能验收` | 0 |
| R4 `confirmed:false` | 400 `请显式确认用户验收操作` | 0 |
| R5 **任务没有任何声明产物** | **200** | **1 条** ✅（无误伤） |

R5 是关键：**没有声明产物的任务不会被"读证据"这一步误伤**——因为闸门只要求"读得到"，不要求"有产物"。**正常路径仍是 200 且恰好写 1 条记录。**

### 6.2 建议 3（勾选 → 按钮可用 正向对照）—— 成立、承重，且**不是重言式**

`src/client.js` 里**有两个复选框**：`1553` 行的通用确认框写 `form.confirm`，`1680` 行的验收确认框写 `form.acceptanceConfirm`。所以"按标签文本定位"是必要的。

项目的测试在 `task-acceptance-reason.test.js:307` 找到**文本含 `我已核对交付原文` 的那个 label 内部的 input**，断言初始 `checked===false`，调用 `onChange({target:{checked:true}})`，再断言 `accept().props.disabled === false`。

我的独立变异：

| 变异 | 结果 |
|---|---|
| C1 勾选框不接线（去掉 `onChange`） | **KILLED Δ+1** |
| C2 勾选框写到 `form.acceptanceNote`（写错字段） | **KILLED Δ+1** |
| C3 `blocked` 去掉 `!form.acceptanceConfirm` | **KILLED Δ+1** |

**C2 特别关键**：它证明这条测试**勾的是正确的那个框**（若测试勾错框、写到别的字段，C2 就抓不到）。因此"勾选是否真的注册到确认框"这条断言**确实被钉住了**，复审建议 3 **不是重言式**。

---

## 7. 交付包可信性（复审要求逐文件比对）

我把 `dsh-agent-team-0.5.7.tgz` **真正解包**（`tar -xzf`）到 `%TEMP%`，然后逐文件按 SHA-256 与工作区比对：

```
tgz 文件数: 26
IDENTICAL: 26/26      ← 0 处不符
```

- 包内 `src/client.js` 原样包含 **`const first=orderedDecisionTasks[0]||tasks[0]`** ✅（未被改写、未被换序、未被空格变体混淆）
- 包内 `lib/client.js` 同样包含 `const first=orderedDecisionTasks[0]||tasks[0]` ✅
- 包内 `src/client.js` 的待决过滤式与工作区**逐字符一致** ✅
- 未打包的文件（`scripts/**`、`test/**`、`src/legacy-adapters.js` 等）属正常：候选包只含运行时文件。

**结论：交付包可信。**

---

## 8. 观察（不构成拒绝理由）

- **O-1（中）测试套件的并发脆弱性**：不加 `--test-concurrency=1` 时，4 个验收测试文件并发跑会稳定出现 **4 个失败**——路由测试共享同一 workspace root 并争抢 `.agent-team-manager/management.json`。这不是本轮引入的，但**任何**按 `node --test` 默认并发跑验收测试的人都会撞上。建议在仓库里固化一个跑测试的脚本并写死 `--test-concurrency=1`，否则复审者/接手者很容易得出"测试是红的"的错误结论。
- **O-2（低）** `node --test` 不显式列文件时会把 `test/helpers/p0-process.js`（IPC 辅助脚本）当测试收进来，得到 301/299/1 fail。建议测试脚本用 `test/*.test.js` 显式枚举。
- **O-3（低）** 路由测试用 `resolve(process.cwd(),'../..')` 定位仓库根，对 **cwd 敏感**；在 Windows 8.3 短路径下 `resolve` 结果不同，基线会变成 34/4。我用长路径才得到 38/0。这是测试夹具的脆弱点，不是源码缺陷，但值得改成不依赖 cwd 的定位方式。
- **O-4（低）** `scripts/mut-round2.mjs` 的基线门禁未覆盖"没有 TAP 摘要"的情形（§5.4）。
- **O-5（低）** 抽屉里的技术审核结论同时还承担"这个任务在等工程师"的语义，但界面**没有**任何位置把"审核未通过"这件事提示给用户（U-4 修好断言之后，建议顺带考虑是否要在抽屉顶部给出醒目提示）。

---

## 9. 不可验证 / 已知局限（我不据此拒绝，但必须说清）

1. **假 React harness 不等于真实 React**。我的行为级裁决器和项目测试都用 `vm.runInNewContext` + 手写假 React（`createElement` / `useState` / `useRef` / `useEffect` 替身）。因此我**不能**证明：真实 React 的调度与批处理下的渲染结果、DOM 布局、滚动与焦点行为、屏幕阅读器语义、键盘可达性、CSS 实际呈现。我验证的是**渲染树的结构与文本**。
2. **没有真实浏览器/无障碍/视觉回归**。所有"用户可见"的结论都基于渲染树文本，不是像素。
3. **未覆盖真实后端 + 真实 DSH 宿主 + 真实 Electron 的端到端链路**。路由场景用的是真实路由处理器 + 真实 fakeroot（含真实 `agent_team.py` 与真实证据索引），但**不是**在安装后的 DSH 应用里跑的。
4. **`acceptanceError` 的真实触发条件**我只用夹具覆盖，没有在真实项目里制造出"验收记录不可读"的现场。
5. **并发/多用户同时验收**、**验收记录与证据索引的竞态**未测。
6. **我没有审计 `src/evidence-index.js` 的哈希正确性本身**（MAX_SHA_BYTES 边界、软链接逃逸等），只验证了它在闸门里的**调用**行为。
7. **我没有审计 v10 项目的并行改动**。复审期间仓库被另一个项目并发修改过（`test/fixtures/p0-contract/*.json` 等），我只对下述 4 个冻结文件做了哈希守门；其它文件的改动不在本轮范围。

---

## 10. 被证伪的怀疑（我怀疑过、实测推翻了）

| # | 我最初的怀疑 | 实测结果 | 结论 |
|---|---|---|---|
| S-1 | `mut-round2.mjs` 会在源码崩溃时把变异**误判为 SURVIVED**（因为 TAP 摘要缺失 → `count` 返回 0） | 四类崩溃（语法错 / 模块级 throw / 清空 / 截断）全部 **KILLED Δ+26**，摘要块存在 | **证伪**。脚本判定可靠。 |
| S-2 | `mut-round2.mjs` 的基线门禁不完整，可能在环境坏掉时放行 | 基线改红 → `BASELINE NOT GREEN` + `exit 1` + **0 条判决** | **证伪**（第三轮的漏洞已堵死）。残留的"没有 TAP 摘要"小口子见 §5.4。 |
| S-3 | 第四轮报告的 B15"存活"是真的存活 | 我独立复现：B15 **KILLED Δ+1** | **证伪**——是我自己读了被截断的管道输出产生的**误读**，不是项目缺陷。这条经验已写进我的工作方法：**扫描器输出一律重定向到文件，绝不管道截断**。 |
| S-4 | A6 / A10 / C6 / C7 / C9 / C10 / D3 等 9 个"存活"变异是真缺陷 | 逐个做行为级对拍（横幅 + 抽屉文本）：**全部行为完全一致** | **证伪**——都是等价变异/纵深防御。 |
| S-5 | 我的第一版探针里"崩溃被误判为 SURVIVED" | 根因是**我的探针漏了 `cwd`**，测试文件根本找不到 → node 打印 `Could not find` → 无摘要 → Δ=0 | **证伪——是我的探针 bug，不是项目缺陷**。修正 cwd 后崩溃一律 KILLED。 |
| S-6 | `stale:true` + `latest:null` 是一个后端能产生的形状，因此 N-2 与 N-1 冲突 | `taskAcceptanceView` 的 `stale = !!latest && latest.submissionKey !== submissionKey` —— `latest` 为 null 时 `stale` **恒为 false**，该形状**后端不可产生** | **证伪**。N-1 与 N-2 互不冲突。 |
| S-7 | `stale:true` + `review.approved:false` 会让"审核被拒"的任务仍被列为待决，与 N-2 矛盾 | 该形状**后端可产生**（审核结论在指纹里，改审核 → 旧接受记录 stale），此时标「（验收过时）」是**正确**的：旧接受记录已不描述账本现状 | **证伪**——不是矛盾，是正确行为。 |
| S-8 | `process.execPath` 在 DSH 的 node shim 下指向 `DSH Desktop.exe`，是项目测试的环境陷阱 | 确实如此，但项目测试**不**依赖 `process.execPath`；是我的扫描器踩到 | **证伪为项目缺陷**（属环境事实，已在 §2.1 记录以免后人重踩） |
| S-9 | 8.3 短路径导致 `resolve(process.cwd(),'../..')` 失败，是项目缺陷 | 属实，但只影响**测试夹具的定位方式**，不影响被测源码 | **证伪为源码缺陷**，降级为 O-3 观察。 |

---

## 11. 复审者对实现的反向确认（我确实验证成立的部分）

除 N-1/N-2/建议2/建议3 外，以下我在本轮**独立**确认（含自写探针），不依赖第四轮结论：

- **H-1（投影失败不伪造"已通过"）**：客户端在 `acceptanceError` 时置空清单 + 显式说明"无法统计"；`unprojected` 守卫用 `typeof !== 'object'`（排除字段完全缺失的形状）。变异 `unprojected → === null` **KILLED**。
- **H-2（勾选框定位）**：页面确有**两个**复选框，按标签文本定位是必要的；C1/C2/C3 全部 **KILLED**。
- **M-1（后端闸门）**：R1–R5 五个真实路由场景全部符合预期（见 §6.1 表）；G4–G8 全部 **KILLED**。
- **L-1（数组形状不被漏显示）**：`taskAcceptanceView` 只返回固定形状的普通对象或 `null`，从不产出数组；`typeof [] === 'object'` 使数组**会**通过谓词，不存在漏显示。
- **S-1 标签/排序一致性**：`decisionLabel` 与 `decisionRank` 同序；36 形状穷举无分叉。
- **计数 / 溢出提示 / 入口按钮优先级**：溢出提示 `另有 N 项待决定未列出` 有断言；入口按钮取 `orderedDecisionTasks[0]`，排序变更会被抓到。
- **交付包**：26/26 逐字节一致（§7）。

---

## 12. 复审结论与建议

**判决：`needs_revision`。**

理由：第四轮的四项修复**全部成立且承重**，我一条也推不倒；交付包**可信**；建议 2 / 建议 3 **是真修复不是重言式**。但按本轮标准，自写扫描器找到了 **2 个存活的、行为确实会改变的变异**，且其中 U-3 落在**后端真实可产生的最常见形状**上：

- **U-3（中高）**：已验收且未过时的任务被重新列入"待你决定"并误标「（审核已通过）」——**零断言**。与第四轮 N-1 的根因形状完全对称（那一格夹具是空的）。
- **U-4（中高）**：抽屉里的技术审核结论 `通过` / `要求修改` 被取反——**零断言**。这是界面上唯一呈现审核结论的位置，取反后用户再无任何途径得知该任务其实未通过技术审核。

**建议（按优先级）**

1. **补 U-3 承重测试**：夹具 `userAcceptance={submissionKey:'k', latest:{decision:'accepted'}, history:[{decision:'accepted'}], stale:false}`，断言横幅 `待你决定：0 项`、不含该任务 id、不含「（审核已通过）」。实测须同时抓住"删 `stale` 支"与"`stale` 支改写为 `decision==='accepted'`"两种变异。
2. **补 U-4 承重测试**：断言抽屉在 `approved===false` 时显示 `要求修改`、在 `approved===true` 时显示 `通过`。
3. **固化测试脚本**：写死 `--test-concurrency=1` 与显式的 `test/*.test.js` 枚举（消解 O-1 / O-2，否则下一个复审者会撞上同样的假红）。
4. **`mut-round2.mjs` 基线门禁加一条"没有 TAP 摘要即环境坏"**（低severity，可选）。
5. **在 `implementation.md` 里补记 U-3 / U-4**，并把变异清单从 17 项扩到覆盖"已验收且不过时"与"抽屉审核结论"这两格。
6. **H-1 / H-2 / M-1 / L-1 不需再改。**

---

*复审人：第五轮独立对抗性复审。所有变异均在 `%TEMP%` 副本中施加，真实仓库 4 个冻结文件在复审前后哈希完全一致；所有探针脚本与临时副本已删除。*
