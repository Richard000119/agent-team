needs_revision

# WB-ACCEPT-006 第六轮独立对抗性复审（最小用户验收路径）

**复审性质**：falsification（证伪优先）。默认假设实现者在第七轮修复中引入了新错误，或留下了"源码行为正确但没有断言钉住"的缺口（第五轮的 U-3/U-4、第四轮的 N-1/N-2 属于同一个反复出现的缺陷类别）。

**复审独立性**：本轮**自写**变异电量（58 项）、自写逐格真值表覆盖探针（17 格）、自写并发竞态探针、自写包核对器，**未**把 `scripts/mut-round2.mjs` 当作唯一证据来源（该脚本被独立审计并单独评价，见 §6）。所有探针与临时副本位于 `%TEMP%\wbacc6\`，复审结束时整体删除。**未使用 `git checkout`**；所有还原均以已知良好字节重新写回并以 SHA-256 复核。

---

## 0. 源冻结确认与哈希

复审开始时逐一核对下列哈希，**全部匹配**；复审结束时再次核对，**仍然全部匹配**（变异电量跑完后再次复核，见 §5.3）。

| 文件 | SHA-256 | 开始时 | 结束时 |
|---|---|---|---|
| `plugin/dsh-agent-team/src/client.js` | `41C9F7C0DCD6B1A348CF44B24B83014B6748D0C55A860B3777F39415349AF756` | ✅ | ✅ |
| `plugin/dsh-agent-team/src/index.js` | `BB77FB3358010FB5772EF649760CF52134C29675831421B3E9F5FAB4382CEFE2` | ✅ | ✅ |
| `plugin/dsh-agent-team/src/core.js` | `A92AC2B437E5DC4CF1D315C8DFC4D4CE06730C24C23E11BB1B9419B45AB13042` | ✅ | ✅ |
| `plugin/dsh-agent-team/src/management.js` | `9E633090F759289B78B98FD8C95B74C6D9E3426CC5716501CC8375F5886536DF` | ✅ | ✅ |
| `plugin/dsh-agent-team/src/manager-store.js` | `E4479234A142972884DD98DF272E00CF2A821DDE80CAEA0EA53BA532E6B07BC4` | ✅ | ✅ |
| `plugin/dsh-agent-team/src/evidence-index.js` | `F6B6DC61E4318E1F89EB68D702729E3954EC6B8788A17430FEA14B42269E8E3A` | ✅ | ✅ |
| `plugin/dsh-agent-team/lib/client.js` | `BA53BFC66B19E8F0DF86CAA727BC04048D1A613462E88F86DD81214201ACF5D6` | ✅ | ✅ |
| `plugin/dsh-agent-team/scripts/test.mjs` | `67C9B1B55213CE177DFB923A67F67783250086D39B788690108352F6322ACF52` | ✅ | ✅ |
| `plugin/dsh-agent-team/scripts/mut-round2.mjs` | `2C79F68F473A378C64EC3A71AA49F0CCB597B067EBDBEF8D26E1E8C6BBF213A8` | ✅ | ✅ |
| `plugin/dsh-agent-team/test/task-acceptance.test.js` | `0C6FD7CDE90A61AC9C9475C2C5C0E2EDCD83CF8581AC59981C20C1DE062DE99B` | ✅ | ✅ |
| `plugin/dsh-agent-team/test/task-acceptance-banner.test.js` | `9EC5AF7F055770B82D1CC5066CF797CC2A0C32D28F38C1065FEC098F896F91FD` | ✅ | ✅ |
| `plugin/dsh-agent-team/test/task-acceptance-reason.test.js` | `4AB7C9CF65BA095D813FFAAD97E6ABC1ED629AFF87D8D9BD120EF666CF435EB8` | ✅ | ✅ |
| `plugin/dsh-agent-team/test/task-acceptance-route.test.js` | `98E3E0B21C11E2BB12110B745E778475D1763185A612C76A574A73AE1AA5549F` | ✅ | ✅ |
| `plugin/dsh-agent-team/test/core.test.js` | `B444D89677111AED3EA3FF7F90778E3F0A54D65E9AF7134B85EBD39F675ACCD5` | ✅ | ✅ |
| `plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz` | `F8B50E3DE691127EFB97C8C23C354C4D79EF35F9D6AFD0100EC49D940512C0F8` | ✅ | ✅ |

**基线**：`node scripts/test.mjs` → `# tests 295 / # pass 294 / # fail 0 / # skipped 1`，退出码 `0`，耗时约 49.8 s。

**本轮未改动真实仓库的任何交付文件。** 唯一写入物是本报告 `projects/workbench-acceptance/reports/WB-ACCEPT-006-review.md`。`projects/workbench-acceptance/tasks.json` 的 SHA-256 在复审前后一致（`9C74AB6C1DDD8505976FF149897542A5C85F61F6D25AC279C79E07A0B8892486`）。`agent_team.py` 未触碰。

---

## 1. 判决

**判决：`needs_revision`。**

理由：本轮**证实**了上一轮的 U-3 与 U-4 两处"代码是对的、但没人盯着"的缺口**确实已被补上并且承重**——我用自写的逐格变异探针独立证明：U-3 对应格（已验收且交付未变 → 不列为待决）在 `Δ+1` 下被杀（`task-acceptance-banner.test.js` 的 *"a task that was already accepted and whose delivery has not changed is NOT pending a decision"*），U-4 对应格（抽屉如实显示审核结论）在 `Δ+1` 下被杀（`task-acceptance-reason.test.js` 的 *"the drawer states the technical review verdict truthfully"*）。第七轮修的真实缺陷（Windows 8.3 短路径）也是真缺陷且已被双层钉住（核心层 `Δ+7`、路由层 `Δ+4`）。候选包 26 文件、4 个关键文件逐字节一致、被排除的 3 个未评审文件确实不在包内且仍在工作树中。

**但本轮在同一个缺陷类别上又找到三处新的缺口**，其中两处是真实的用户可见缺陷且落在系统最常见的形态上：

1. **V-1（medium）**：`src/client.js:1591` 的 `unprojected` 守卫里 `typeof task.userAcceptance!=='object'` 这一分支——源码注释明确说这是为了"不是对象的形状也要排除"——**没有任何断言钉住**。把该分支改成只判假值（`!task.userAcceptance`），一个 `userAcceptance` 为字符串的畸形投影会立刻被列为待决并**贴上「（审核已通过）」标签**，也就是把一个未知的验收状态宣称为"已通过"。这是本项目第五轮 M-1 缺陷的同一种形状。
2. **V-2（medium）**：`src/client.js:1592` 里 `latest.decision` 的取值白名单没有任何断言钉住。把 `changes_requested` 之外任意取值（例如 `'weird'`）也算作待决，同样会贴上「（审核已通过）」标签。
3. **H-2（high，测量装置）**：`scripts/mut-round2.mjs` 的判决机制把 **`NOT_APPLIED` 的变异静默从统计里剔除**（第 237 行 `continue`），而**部分应用（`applied < edits.length`）的变异与完全应用的变异被同等判决**。我实测注入一个锚点不存在的变异后，脚本仍然输出 `21 KILLED / 0 SURVIVED`、退出码 `0`，与"全部变异被杀"的完美结果**在统计上不可区分**。该脚本正是本项目用来证明"变异电量 21/21 KILLED、0 项 SURVIVED、0 项 NOT_APPLIED"的唯一证据来源。

同时我独立确认了两个**真实功能缺陷**（不是覆盖缺口，是行为本身错）：

4. **H-1（medium）**：`src/manager-store.js:20` 的幂等去重键是 `workspaceId + requestId`，**不含 `slug` / `taskId`**。实测：同一 tracker 下两个不同项目用同一个 `requestId`，第二次合法验收被拒（409）并**静默不落盘**——用户的决定丢失。
5. **M-1（medium）**：整套测试**不是封闭的**——`test/host-route-guard.test.js:92` 把**真实仓库根目录**当作 `workspaceRoot`，导致 `src/index.js:237` 的 `createDispatchStore({root:config.workspaceRoot})` 在真实仓库里创建并写入 `.agent-team-model-dispatch/dispatch.sqlite3`。实现者在第七轮 P-2 里修好了路由测试的临时目录隔离，**漏掉了这一个文件**。

按本轮标准（"no new surviving mutations or functional defects"），以上 5 项中的 3 项（V-1、V-2、H-2）属于**第五轮已确立的"源码行为正确但没有断言钉住"这一类**的复发，不能按"等价变异"放过。因此不通过。

---

## 2. 已确认承重的部分（CONFIRMED load-bearing）

以下结论均由**我自写的**探针/变异独立证明，不采信实现者自述。

| 编号 | 主张 | 我的独立证据 | 结论 |
|---|---|---|---|
| U-3 | 已验收且交付未变 → 不列为待决 | 自写 C11 探针：`accepted && !stale` 被列为待决 → `Δ+1` KILLED，被 `task-acceptance-banner.test.js` *"a task that was already accepted and whose delivery has not changed is NOT pending a decision"* 杀死 | ✅ 承重 |
| U-4 | 抽屉如实显示账本审核结论 | 自写 A13/A14 变异：反转结论 / 恒说"通过" → 各 `Δ+1` KILLED，被 `task-acceptance-reason.test.js` *"the drawer states the technical review verdict truthfully"* 杀死 | ✅ 承重 |
| N-1 | stale 任务仍列为待决 | 自写 A2/A8 变异：删 stale 子句 / 改写 stale 判定 → 各 `Δ+1` KILLED | ✅ 承重 |
| N-2 | 审核未通过不列为待决 | 自写 A3 变异：`review.approved` → truthy `task.review` → `Δ+1` KILLED | ✅ 承重 |
| M-1 | 投影失败时不得把未知状态当作"已通过" | 自写 A6 变异：`unprojected` 改为 `=== null` → `Δ+1` KILLED | ✅ 承重 |
| 8.3 短路径（核心层） | `sameRealPath` 必须展开短名 | 项目自带 `8dot3-B` 变异 `Δ+7` KILLED；`test/core.test.js` 直接断言 `sameRealPath` | ✅ 承重 |
| 8.3 短路径（路由层） | 短路径下快照不得为空 | 项目自带 `8dot3-A` 变异 `Δ+4` KILLED；`task-acceptance-route.test.js` *"the snapshot is not empty when the workspace is spelled the Windows 8.3 way"* | ✅ 双层承重 |
| 写路由工作区授权 | 非 tracker 工作区被拒 | 我直接调用 `resolveWorkspace(registry,'b',A)` → **403 本版仅管理已授权的当前工作区**；`resolveAnyWorkspace` 则放行 | ✅ 行为正确（但覆盖缺口，见 §4 F-5） |
| 提交指纹绑定交付字节 | 指纹随产物 sha256 变化 | 我独立探针：`taskSubmissionKey` 对不同 sha256 / 不同 path / 不同 review / 不同 artifacts 均给出不同指纹 | ✅ 承重 |
| 幂等重放 | 同载荷同 `requestId` → 同回执；异载荷 → 409 | 我独立探针确认（另见 H-1 的键缺陷） | ✅ 承重 |

---

## 3. 待决定项筛选器的真值表（Task 2）

筛选器真值（`src/client.js:1591-1604`，逐字取自源码）：

```js
const unprojected = task => !task.userAcceptance || typeof task.userAcceptance !== 'object'
const userDecisionTasks = acceptanceError ? [] : tasks.filter(task =>
  !unprojected(task) &&
  ( task.userAcceptance?.stale
  || task.userAcceptance?.latest?.decision === 'changes_requested'
  || (task.review?.approved && !task.userAcceptance?.latest) ))
```

我**不复述源码来构造真值表**：我用一段脚本从 `src/client.js` 里**正则抽出上面这段表达式本身**（`const userDecisionTasks=acceptanceError?\[\]:tasks\.filter\((task=>.*)\)\s*$`），再对新写出的 `unprojected` 求值，枚举 17 个格。抽出的表达式在运行时**逐字来自被审源码**，因此下表的"待决?"列是**实测**而非推断。

覆盖判定方法：对每一格施加**能翻转该格结果的最小变异**，跑测试套件，看失败增量 Δ。
- **Δ>0 ⇒ 该格被钉住（PINNED）**，并列出杀死它的测试名。
- **Δ=0 ⇒ 该格没被钉住（UNPINNED）**，随后再单独做**用户可见后果**裁决，区分"真缺口"与"等价变异"。

| # | 格 | 待决? | 覆盖它的测试 | 钉住？ |
|---|---|---|---|---|
| C01 | 项目级 `acceptanceError` 已设 | ✗（列表清空） | `task-acceptance-reason.test.js` *"a failed projection empties the pending list the entry button would open"*（断言的是**渲染出来的横幅**，非筛选器本身） | ⚠️ UNPINNED（筛选器层）；**等价变异**——横幅文案由 `client.js:1606` 的 `acceptanceError?...:` 独立分支决定，实测基线与突变体**渲染输出逐字相同**，入口按钮也照样打开 T-1 |
| C02 | `userAcceptance` 字段**缺失** | ✗ | `task-acceptance-reason.test.js` *"a task whose acceptance field is missing entirely is excluded too"* | ✅ PINNED（Δ+1） |
| C03 | `userAcceptance === null` | ✗ | `task-acceptance-reason.test.js` *"a task with an unprojected acceptance state is excluded even without a project error"* | ✅ PINNED（Δ+2） |
| C04 | `userAcceptance` **不是对象**（如字符串） | ✗ | **无**（NONE） | ❌ **UNPINNED 且真缺口 → V-1** |
| C05 | `approved=true` + `latest=null`（新交付待决） | ✓ | `task-acceptance-banner.test.js` *"the decision banner reports how many pending items are not listed"* / *"the banner lists the pending items in decision priority"* | ✅ PINNED（Δ+4） |
| C06 | `approved=false` + `latest=null`（审核未过） | ✗ | `task-acceptance-banner.test.js` *"a task whose technical review was rejected is not pending your decision"* | ✅ PINNED（Δ+1） |
| C07 | `review` 缺失 + `latest=null` | ✗ | 同上（同一断言覆盖） | ✅ PINNED（Δ+1） |
| C08 | `stale=true` + `latest=null` | ✓ | `task-acceptance-banner.test.js` *"a task that was accepted and whose delivery later changed is still pending a decision"* | ✅ PINNED（Δ+1） |
| C09 | `stale=true` + `latest=accepted` | ✓ | 同上（*"a task that was accepted and whose delivery later changed"* 的夹具正是这个形状） | ✅ PINNED（Δ+1） |
| C10 | `stale=true` + `latest=changes_requested` | ✓ | `task-acceptance-banner.test.js` *"the banner lists the pending items in decision priority"* / *"the entry button opens the item that most needs a decision first"* | ✅ PINNED（Δ+2） |
| C11 | `stale=false` + `latest=accepted`（**U-3**） | ✗ | `task-acceptance-banner.test.js` *"a task that was already accepted and whose delivery has not changed is NOT pending a decision"* | ✅ PINNED（Δ+1） |
| C12 | `stale=false` + `latest=changes_requested` | ✓ | `task-acceptance-banner.test.js` *"the entry button opens the item that most needs a decision first"* / *"the banner lists the pending items in decision priority"* | ✅ PINNED（Δ+2） |
| C13 | `stale=false` + `latest=accepted` + 审核未过 | ✗ | **无**（NONE） | ⚠️ UNPINNED；**等价变异**——`latest=accepted` 分支本身已排除该形状（实测突变体与基线横幅逐字相同） |
| C14 | `stale=false` + `latest=changes_requested` + 审核未过 | ✓ | `task-acceptance-banner.test.js` *"the entry button opens the item that most needs a decision first"* | ✅ PINNED（Δ+2） |
| C15 | `stale=false` + `latest=null` + `review` 缺失 | ✗ | `task-acceptance-banner.test.js` *"a task whose technical review was rejected is not pending your decision"*（`review.approved!==false` 形状覆盖） | ✅ PINNED（Δ+1） |
| C16 | `stale` 未定义 + `latest=accepted` | ✗ | `task-acceptance-banner.test.js` *"a task that was already accepted and whose delivery has not changed is NOT pending a decision"* | ✅ PINNED（Δ+1） |
| C17 | `latest.decision` = **其它取值**（如 `'weird'`） | ✗ | **无**（NONE） | ❌ **UNPINNED 且真缺口 → V-2** |

**统计**：17 格里 **13 格 PINNED**、**2 格 UNPINNED 且真缺口**（C04 → V-1、C17 → V-2）、**2 格 UNPINNED 但等价变异**（C01、C13 —— 用户可见输出不变）。

对比第五轮：第五轮的真值表里 **U-3 那一格是空的**（没有任何人为"已验收且交付未变"建过夹具）。本轮逐格覆盖后，剩余的 2 个真缺口正是**同一类**：源码明确写了要防的形状，却没有人建过夹具。

---

## 4. 本轮新发现（Task 4）

### 4.1 V-1（medium）— `unprojected` 守卫的"非对象"分支无断言钉住

**位置**：`plugin/dsh-agent-team/src/client.js:1591`

```js
const unprojected=task=>!task.userAcceptance||typeof task.userAcceptance!=='object'
```

**问题**：源码注释（`client.js:1586-1590`）明确说明守卫写成"不是对象"而不是"等于 null"是为了让**字段缺失**的形状也被排除。这个"不是对象"的分支**没有任何测试夹具**：`task-acceptance-banner.test.js` 与 `task-acceptance-reason.test.js` 的所有 `userAcceptance` 夹具要么是对象、要么是 `undefined`、要么是 `null`，**没有一个是非对象**。

把守卫改成 `const unprojected=task=>!task.userAcceptance`（即只判假值）后：

```
基线  banner: "待你决定：0 项 当前没有待决定任务。 查看交付并验收"
突变体 banner: "待你决定：1 项 T-1 任务T-1（审核已通过） 查看交付并验收"
```

即：一个 `userAcceptance` 是字符串（畸形投影 / 版本错配的后端）的任务，被列为"待你决定"，并被贴上 **「（审核已通过）」** —— 也就是把一个**未知的验收状态**宣称为"审核已通过"。这正是第五轮 M-1 缺陷的同一种形状。

**可达性**：`src/index.js:348` 的 `userAcceptance` 恒为 `taskAcceptanceView(...)` 的返回值（永远是对象），`:357` 的失败分支写 `null`。所以**当前**后端产生不出非对象。但 `src/client.js` 与 `lib/client.js` 是**独立交付的前端**，后端通过 `capabilities?.includes('task-acceptance')` 显式支持版本错配；守卫的存在本身就是为了防御这个场景。守卫不变量不被断言，就等于没有守卫。

**要求的修法**：在 `test/task-acceptance-banner.test.js`（或 reason）加一条夹具 `userAcceptance: 'corrupted'`（或任意非对象），断言 **不列为待决、不出现「（审核已通过）」**。同时把 `unprojected` 的三态（`undefined` / `null` / 非对象）合并成一条参数化断言。

**复现命令**：
```
node --test --test-concurrency=1 --test-reporter=tap test/task-acceptance-reason.test.js test/task-acceptance-banner.test.js
```
（把 `src/client.js:1591` 改成 `const unprojected=task=>!task.userAcceptance` 后执行，Δ=0，无测试失败）

**状态**：CONFIRMED（真缺口）。

---

### 4.2 V-2（medium）— `latest.decision` 取值白名单无断言钉住

**位置**：`plugin/dsh-agent-team/src/client.js:1592`

**问题**：筛选器只识别 `'changes_requested'`。后端写入口 `src/manager-store.js:16` 有白名单 `['accepted','changes_requested']`，但**存量数据**（`management.json` 里已被人工编辑或由旧版本写入的记录）不受该白名单约束。若 `latest.decision` 是别的值，这条记录既不被 `changes_requested` 命中、`latest` 也非空，于是被 `approved && !latest` 排除——**行为正确**。但没有任何断言说明"其它取值必须排除"。

把 `approved && !latest` 改写为额外接受 `decision==='weird'` 后：

```
基线  banner: "待你决定：0 项 当前没有待决定任务。 查看交付并验收"
突变体 banner: "待你决定：1 项 T-1 任务T-1（审核已通过） 查看交付并验收"
```

同样出现「（审核已通过）」这种**对未知状态的肯定性断言**。

**要求的修法**：加一条夹具 `userAcceptance.latest.decision = 'weird'`（或 `'accepted '`、大写变体等），断言 **不列为待决**；并考虑在 `decisionLabel`（`client.js:1604`）里对未知 decision 走"未知结论"分支而不是落到「（审核已通过）」兜底。

**复现命令**：同上（改写 `client.js:1592` 的 `approved && !latest` 分支后执行，Δ=0）。

**状态**：CONFIRMED（真缺口）。

---

### 4.3 H-1（medium，功能缺陷）— 幂等去重键缺少 `slug` / `taskId`，合法验收被静默丢弃

**位置**：`plugin/dsh-agent-team/src/manager-store.js:20`

```js
const previous=data.taskAcceptances.find(row=>row.workspaceId===record.workspaceId&&row.requestId===record.requestId)
if(previous){if(Object.keys(record).some(key=>previous[key]!==record[key]))throw fail('同一请求ID不能用于不同验收操作',409);return previous}
```

**问题**：去重键是 `workspaceId + requestId`，**不含 `slug` / `taskId`**。于是"同一个工作区里第二个项目复用同一个 `requestId`"会被判定为"同一请求ID用于不同验收操作"并抛 409。

**我的独立实测**（两个项目 `proja` / `projb` 在同一个 tracker root，走真实路由）：

```
1 proja/REQ-1 -> 200 0ec749f1
2 projb/REQ-1 -> 409 同一请求ID不能用于不同验收操作
   after: projb latest = null stale = false
```

第二次是**完全合法**的验收（不同项目、不同任务、不同指纹），却被拒绝，且**静默不落盘**——用户点了"接受"，系统告诉他失败了，实际记录也没了。这是数据丢失。

对照 `src/manager-store.js:29` 的 `reserve()`：那里的去重键是 `workspaceId + requestId`，但**载荷里带 `fingerprint`**，且命令本身是单工作区单例语义——那里是合理的。验收记录是**按 (workspaceId, slug, taskId)** 组织的（`taskAcceptances(workspaceId,slug)` 就是这么过滤的，第 13 行），幂等键却只按 (workspaceId, requestId)，**与存储的分区维度不一致**。

**可达性**：客户端每次提交生成新的 `randomUUID()`（`client.js:52`），正常路径不会撞。但 `requestId` 是**客户端提供的自由字符串**，服务端没有跨项目的唯一性保证。同一工作区内的多项目并发提交、或任何复用 `requestId` 的调用方，都会触发。

**要求的修法**：去重键改为 `workspaceId + slug + taskId + requestId`；冲突检测（409）只在**同一 (slug, taskId) 内的同 `requestId` 载荷不同**时触发。

**复现命令**：我的探针 `%TEMP%\wbacc6\probe-idem.mjs`（写两个项目、同一 `requestId`、走真实路由）。等价最小复现：直接对 `managerStore(root)` 连续调用两次 `recordTaskAcceptance`，第二次换 `slug`/`taskId` 但保持 `requestId`。

**状态**：CONFIRMED。

---

### 4.4 M-1（medium，测量装置）— 测试套件写入真实仓库，套件不是封闭的

**位置**：`plugin/dsh-agent-team/test/host-route-guard.test.js:92`

```js
apply(ctx, {
  workspaceRoot: ROOT,   // ROOT = resolve(process.cwd(), '../..')  ← 真实仓库根目录
  ...
  modelDispatch: { enabled: true, ... },
})
```

**问题**：`src/index.js:237` 的 `modelStore??=createDispatchStore({root:config.workspaceRoot})` → `src/model-dispatch-store.js:12-21`：

```js
const directory=join(root,'.agent-team-model-dispatch')
mkdirSync(directory,{recursive:true})
const file=join(directory,'dispatch.sqlite3')
const db=new DatabaseSync(file)          // 读写打开
```

于是测试运行会在**真实仓库**里创建/写入 `.agent-team-model-dispatch/dispatch.sqlite3`。

**我的独立实测**（复审前后对整个真实仓库做文件指纹快照并对比）：

```
=> D:\技术研发部\agent-team\.agent-team-model-dispatch\dispatch.sqlite3|32768|639310416123875579
<= D:\技术研发部\agent-team\.agent-team-model-dispatch\dispatch.sqlite3|32768|639310411141182883
```

**逐文件隔离**（把每个 `test/*.test.js` 单独跑一遍并比对 `dispatch.sqlite3` 的哈希与 mtime）：

```
=== per-test isolation of the dispatch.sqlite3 write ===
  WRITES: host-route-guard.test.js
```

只有这一个文件。文件**内容 SHA 也变了**（`E509EA02…` → `D3718B68…`），不只是 mtime。

**为什么这条重要**：实现者第七轮的 P-2 明确把路由测试从"真实仓库根目录"改成临时目录，理由是"真实仓库零写入"——**这个承诺目前不成立**。而且该路径被 `.gitignore` 覆盖，所以 `git status` **看不见**这次写入：任何"仓库未被污染"的断言（无论作者的还是复审的）都会漏掉它。

**注**：`host-route-guard.test.js` 不是本轮验收范围内的文件（它来自模型分发那条线），但**本轮验收的 `scripts/test.mjs` 会运行它**，因此它属于"这套装置会写进真实仓库"这一事实。

**要求的修法**：`host-route-guard.test.js` 改用 `mkdtemp(tmpdir())` 的临时根目录作为 `workspaceRoot`（与 `task-acceptance-route.test.js` 同样做法）。若该测试**必须**用真实根目录，则 `createDispatchStore` 应支持显式的"只读/内存"模式，或 `src/index.js` 延迟创建 store（仅在真正需要写入时才 `mkdirSync`）。

**复现命令**：
```
# 在仓库根执行
Get-FileHash .agent-team-model-dispatch\dispatch.sqlite3 -Algorithm SHA256
node scripts/test.mjs
Get-FileHash .agent-team-model-dispatch\dispatch.sqlite3 -Algorithm SHA256   # 哈希不同
```

**状态**：CONFIRMED。

---

### 4.5 M-2（medium）— 并发写入 `management.json` 会丢记录并留下 112 个残留 `.tmp`（跨进程）

**位置**：`plugin/dsh-agent-team/src/manager-store.js:11`

```js
function mutate(fn){const result=chain.then(async()=>{const data=await read();const value=await fn(data);
  await mkdir(dir,{recursive:true});
  const temp=join(dir,`management-${randomUUID()}.tmp`);
  await writeFile(temp,JSON.stringify(data,null,2),'utf8');
  await rename(temp,path);return value}); ...}
```

**问题**：`mutate` 的串行化只存在于**单个 `managerStore` 实例**的 promise 链里。`src/index.js:50` 的 `metadata=managerStore(config.workspaceRoot)` 是**模块级单例**——单进程内安全（我实测 60 个并发写全部落盘、无 `.tmp` 残留）。但**跨进程**没有文件锁、没有重试、没有冲突检测。

**我的独立实测**（4 个并发 Node 进程，每个进程一个自己的 `managerStore(root)`，各写 60 条验收记录）：

```
{"worker":"te","ok":32,"err":"EPERM: rename"}
{"worker":"99","ok":35,"err":"EPERM: rename"}
{"worker":"kt","ok":33,"err":"EPERM: rename"}
{"worker":"zp","ok":28,"err":"EPERM: rename"}
EXPECTED 240, ACTUAL 77 => LOST 163
files left in .agent-team-manager: 113  112 stale .tmp files
management.json parses OK; taskAcceptances = 77
```

- **240 条里只落盘 77 条，163 条静默丢失**；
- 每个 worker 都抛了**未捕获**的 `EPERM`（Windows 上 `rename` 覆盖一个正被读的文件时的典型错误），该错误会从路由里冒出去；
- `.agent-team-manager/` 里留下 **112 个孤儿 `.tmp` 文件**，且**永远不会**被清理；
- `management.json` 本身仍可解析（原子 rename 保住了完整性），所以**没有任何错误提示**指向数据丢失。

**可达性**：需要两个进程同时写同一个 `workspaceRoot` 的 `.agent-team-manager/management.json`。这不是常见部署形态（DSH 一个工作区一个进程），但插件的 manager 存储是**按工作区根**组织的，团队场景下多工作区/多实例完全可能命中。这条我评为 **medium** 而非 high，正是因为默认部署下不可达。

**要求的修法**：`mutate` 增加"读-改-写"的乐观并发控制（记录读到的 `management.json` 的 mtime/哈希，写入前复核；不符则重试有限次），并给 `rename` 加 `EPERM` 重试（Windows 语义）；`chain` 之外增加跨进程文件锁或改为带版本号的追加日志。

**复现命令**：`%TEMP%\wbacc6\probe-race3.mjs`（4 个并发 `spawn` 的 Node 进程，各 60 次 `recordTaskAcceptance`）。

**状态**：CONFIRMED。

---

### 4.6 F-5（low，覆盖缺口）— 写路由的工作区授权无断言钉住

**位置**：`plugin/dsh-agent-team/src/index.js:285`

```js
const workspace = await resolveWorkspace(ctx.workspaceRegistry,registered.id,config.workspaceRoot)
```

**问题**：把 `resolveWorkspace` 换成 `resolveAnyWorkspace`（**完全绕开工作区授权**）后，测试套件 **Δ+0，全部存活**。

**行为本身是正确的**——我直接调用验证：

```
resolveWorkspace(B)      REFUSED -> 403 本版仅管理已授权的当前工作区；请切换回团队项目目录。
resolveAnyWorkspace(B)   ALLOWED -> b C:\Users\Administrator\AppData\Local\Temp\rb-vgbUZH
```

之所以等价，是因为 `resolveAnyWorkspace` 放行之后，随后的 `runBridge(...snapshot)` 在非 tracker 工作区上读不出项目，`project?.tasks?.find(...)` 得到 `undefined`，于是被下一道 `if(!task) throw fail('任务不存在或账本不可读',404)` 挡住。**两道闸门碰巧串上了**，而不是授权闸门本身被钉住。

**要求的修法**：加一条路由测试——注册一个**非 tracker** 工作区，用**那个工作区的**任务指纹提交，断言返回 **403**（而不是 404）。当前 `task-acceptance-route.test.js` 的 *"the acceptance route refuses a workspace that is not the tracker workspace"* 走的是另一条路径（`isTracker` 判定），没有钉住 `resolveWorkspace` 这一步。

**状态**：CONFIRMED（覆盖缺口；行为正确）。

---

### 4.7 已被证伪（REFUTED）的怀疑项

| 怀疑 | 结论 | 证据 |
|---|---|---|
| `sameRealPath` 在大小写不同的路径上误判为同一 | **REFUTED（在本平台为良性）** | 我实测 `sameRealPath('…\TeamRoot','…\teamroot')` ⇒ `true`。原因：`realpath(Y)` 抛错 → 回落 `resolve(Y)`（调用方拼写，被 `samePath` 小写化），而 `realpath(X)` 给出盘上真实大小写。Windows 文件系统本身大小写不敏感，故**同一路径必然是同一目录**。`samePath` 只在 `process.platform==='win32'` 时小写化，Linux 不受影响。代码路径不可被攻击者控制（注册路径 vs 配置根，两者都存在）。**建议补一条断言把这条不变量钉住，但不计为缺陷。** |
| `sameRealPath` 对空字符串返回 true | **REFUTED（无害）** | 实测 `sameRealPath('','.')` ⇒ `true`（`resolve('')` → cwd）。传入的是注册路径与配置根，不是用户输入，不可达。 |
| `sameRealPath` 对 UNC 路径处理错误 | **REFUTED** | 实测 `sameRealPath('\\\\srv\\share\\x','\\\\srv\\share\\x')` ⇒ `true`；`sameRealPath('\\\\srv\\share\\x','C:\\x')` ⇒ `false`。正确。 |
| `taskEvidence === undefined`（`src/index.js:307`）会让产物闸门空转并放过不可读产物 | **REFUTED** | `readEvidenceIndex` 对账本里**每个**任务都产出一行，`find()` 必然命中。若 `taskEvidence` 为 `undefined`，则 `taskSubmissionKey(task, undefined)` 与带证据的指纹**不同**（实测 `d7c1383d…` vs `9001a825…`），提交会被 409 挡下。 |
| 声明为空数组的任务会被产物闸门挡住 | **REFUTED（设计如此，且有断言）** | 实测 `no-declared-artifacts` 任务 `artifacts: []`，`some(status!=='ok')` 为 `false` → 不拦。这是实现者明文的设计（实现记录 §4）。证据层对此有专门断言：`evidence-index.test.js:182`（`summary.tasks.noDeclared === 1`）、`health-evidence.test.js:127`（`/未声明产物不等于产物缺失/`）。 |
| 产物在读证据之后、落盘之前被改动（TOCTOU） | **REFUTED（自愈）** | 实测：产物改动后指纹从 `797089c4…` 变为 `e326436a…`，路由返回 409。残留窗口（改在证据读之后）记录的指纹仍对应**写入时刻**的真实哈希，且下一次快照会按当前哈希重算 `stale` ⇒ 验收自动变陈旧。自愈。 |
| `expectedRevision` 在验收路径上缺失导致重复应用 | **REFUTED（按设计）** | `expectedRevision` 只用于 `p0-*` 路由；验收路径用 `requestId` 做幂等，见 §2 / H-1。 |
| 单进程并发写丢记录 | **REFUTED** | 实测单进程 60 个并发 `recordTaskAcceptance` → 全部落盘，0 错误，0 残留 `.tmp`（promise 链串行化有效）。跨进程才丢，见 M-2。 |

---

## 5. 我自己的变异电量（Task 5）

**电量来源**：全部由我**自写**，**未复用** `scripts/mut-round2.mjs` 的任何一条变异（该脚本的 21 条与我写的 58 条无重叠）。

**判决规则**（与项目一致）：基线必须绿；按**失败增量** `delta = fail − baseFail` 判决；`delta > 0` 判 KILLED，`delta ≤ 0` 判 SURVIVED。

**还原方式**：每条变异后用**已知良好的原始字节**重新写回（不是 `git checkout`），并立即以 SHA-256 复核；任一次复核失败即中止。

**基线**：`pass=45 fail=0`（5 个测试文件：`task-acceptance-reason` / `task-acceptance-banner` / `task-acceptance-route` / `task-acceptance` / `core`）。

### 5.1 结果总览

```
TOTAL=66   KILLED=39   SURVIVED=27   NOT_APPLIED=0   allRestored=True
```

### 5.2 逐条明细

| ID | 变异 | Δ | 判决 |
|---|---|---|---|
| A1 | 筛选器：`latest.decision==='accepted'` 也算待决（U-3 回归） | +1 | KILLED |
| A2 | 筛选器：删掉 stale 子句（N-1 回归） | +1 | KILLED |
| A3 | 筛选器：`review.approved` → truthy `task.review` | +1 | KILLED |
| A4 | 筛选器：`review.approved` → `review.approved!==false` | 0 | **SURVIVED**（等价：C13 同形，见 §3） |
| A5 | 筛选器：删掉 changes_requested 子句 | +2 | KILLED |
| A6 | 筛选器：`unprojected` 弱化为 `=== null` | +1 | KILLED |
| A7 | 筛选器：`unprojected` 弱化为只判假值 | 0 | **SURVIVED** ← **V-1** |
| A8 | 筛选器：stale 子句改用 `latest.submissionKey !== submissionKey` | +1 | KILLED |
| A9 | `decisionLabel` 的兜底标签被改写 | 0 | **SURVIVED**（文案变更，无断言——见 §6 建议） |
| A10 | `decisionRank` 把 changes_requested 与 stale 互换 | +2 | KILLED |
| A11 | `shownDecisionTasks` 的 slice 从 4 放宽到 8 | +1 | KILLED |
| A12 | 溢出提示阈值 `>0` → `>1` | 0 | **SURVIVED**（等价：溢出 ≥1 时总数已 ≥5，故 ≥2） |
| A13 | 抽屉：反转审核结论（U-4 回归） | +1 | KILLED |
| A14 | 抽屉：审核结论恒为「通过」 | +1 | KILLED |
| A15 | 提交：`!task.userAcceptance` 守卫移除 | +1 | KILLED |
| A16 | 提交：`acceptanceError` 守卫移除 | 0 | **SURVIVED**（等价：`!view` 守卫同时兜住） |
| A17 | 提交：`!form.acceptanceConfirm` 守卫移除 | 0 | **SURVIVED**（等价：`blocked` 守卫同时兜住） |
| A18 | 提交：`!workspace?.tracker` 守卫移除 | 0 | **SURVIVED**（等价：`!workspace?.tracker` 的服务端闸门兜住） |
| A19 | 控件：`blocked` 去掉 `!form.acceptanceConfirm` | +2 | KILLED |
| A20 | 控件：`blocked` 去掉 `!!acceptanceError` | +1 | KILLED |
| A21 | 控件：`blocked` 去掉 `!view` | +1 | KILLED |
| A22 | 控件：`blocked` 去掉 `!capable` | 0 | **SURVIVED**（等价：`!workspace?.tracker`/服务端兜住） |
| A23 | 控件：`blocked` 去掉 `!workspace?.tracker` | 0 | **SURVIVED**（等价） |
| A24 | 控件：确认框写入 `acceptanceNote` 而非 `acceptanceConfirm` | +1 | KILLED |
| A25 | 提交：发送 `confirmed:false` | 0 | **SURVIVED**（等价：服务端 409，且 A15/A19 挡住路径） |
| A26 | 提交：发送硬编码 `submissionKey` | +1 | KILLED |
| A27 | 提交：`requestId` 改成固定串 | 0 | **SURVIVED**（等价：`requestId` 幂等语义对单次提交无影响） |
| A28 | 横幅：`acceptanceError` 不再清空待决清单 | 0 | **SURVIVED**（等价：横幅文案分支独立，见 C01） |
| A29 | 横幅：`acceptanceError` 不再换标题 | +1 | KILLED |
| A30 | 抽屉：删掉 `acceptanceError` 告警元素 | +1 | KILLED |
| A31 | 抽屉：删掉"证据强度限定"说明 | +1 | KILLED |
| A32 | 入口按钮：打开 `tasks[0]` | +2 | KILLED |
| A33 | 入口按钮：打开最后一个任务 | +2 | KILLED |
| A34 | 抽屉：陈旧状态文案改写 | 0 | **SURVIVED**（等价/无断言） |
| A35 | 抽屉：`changes_requested` 显示为「已接受调查结论」 | 0 | **SURVIVED** ← 与 V-2 同类（`latest.decision` 取值无断言） |
| B1 | 路由：删掉产物可读性闸门 | +1 | KILLED |
| B2 | 路由：删掉 `submissionKey` 闸门 | +1 | KILLED |
| B3 | 路由：删掉任务存在性闸门 | +1 | KILLED |
| B4 | 路由：删掉验收记录可读性闸门 | +1 | KILLED |
| B5 | 路由：`resolveWorkspace` → `resolveAnyWorkspace` | 0 | **SURVIVED** ← **F-5** |
| B6 | 路由：投影失败被吞（不设 `acceptanceError`、不写 `null`） | 0 | **SURVIVED** ← 见下 |
| B7 | 路由：投影失败保留原 tasks（不写 `userAcceptance:null`） | 0 | **SURVIVED**（等价：客户端 `unprojected` 守卫兜住） |
| B8 | 路由：投影失败**不设** `acceptanceError` | 0 | **SURVIVED** ← **与 B6 同族** |
| B9 | 路由：投影不传证据行 | 0 | **SURVIVED**（等价：指纹不同 → 409） |
| B10 | 路由：投影完全不读验收记录 | 0 | **SURVIVED**（等价：无记录时 `latest=null`，但 `stale` 判据失效——见 §6） |
| C1 | 核心：`sameRealPath` 退回字符串比较 | +7 | KILLED |
| C2 | 核心：`sameRealPath` 只规范化一侧 | +7 | KILLED |
| C3 | 核心：`sameRealPath` 吞掉 realpath 错误返回固定串 | 0 | **SURVIVED**（等价于"不存在即不同"，在本平台无害） |
| C4 | 核心：`sameRealPath` 无条件小写 | 0 | **SURVIVED**（等价：在 win32 上与 `samePath` 同；在 POSIX 上会误判——**建议补断言**） |
| C5 | 核心：`sameRealPath` 去掉非字符串守卫 | 0 | **SURVIVED**（等价：调用方传的都是字符串） |
| D1 | 存储：删掉幂等去重 | +1 | KILLED |
| D2 | 存储：去重只按 `taskId` | 0 | **SURVIVED** ← 与 **H-1** 同族（键维度不一致） |
| D3 | 存储：去重不比较载荷 | +1 | KILLED |
| D4 | 存储：删掉 `confirmed` 闸门 | +1 | KILLED |
| D5 | 存储：删掉 decision 白名单 | +1 | KILLED |
| D6 | 存储：删掉备注 4000 字上限 | +1 | KILLED |
| D7 | 存储：`identityVerified` 改成 true | 0 | **SURVIVED**（等价：`source` 仍在；但"不伪造身份"的承诺无断言——见 §6） |
| D8 | 存储：`source` 改成 `'workbench'` | 0 | **SURVIVED**（等价：文案常量不变——见 §6） |
| D9 | 存储：`taskAcceptances` 不按 slug 过滤 | +1 | KILLED |
| E1 | 投影：`stale` 只要有记录就为 true | +1 | KILLED |
| E2 | 投影：`stale` 恒为 false | +1 | KILLED |
| E3 | 投影：指纹丢掉产物 sha256 | +1 | KILLED |
| E4 | 投影：指纹丢掉 review 结论 | +1 | KILLED |
| E5 | 投影：`latest` 取第一条而非最后一条 | 0 | **SURVIVED** ← **真实覆盖缺口**（见 §6） |
| E6 | 投影：`history` 不按 `taskId` 过滤 | 0 | **SURVIVED** ← **真实覆盖缺口**（见 §6） |

### 5.3 还原证明

电量结束后，五个被改过的文件逐一复核：

```
RESTORED OK  file        41C9F7C0DCD6B1A3…
RESTORED OK  fileIndex   BB77FB3358010FB5…
RESTORED OK  fileCore    A92AC2B437E5DC4C…
RESTORED OK  fileStore   E4479234A14297288…
RESTORED OK  fileMgmt    9E633090F759289B…
allRestored=True
```

与 §0 的基线哈希逐位一致。**全程未使用 `git checkout`。**

### 5.4 我自写电量的判决说明

27 条 SURVIVED 中，**多数是等价变异**（A4、A12、A16、A17、A18、A22、A23、A25、A27、A28、B7、B9、C3、C5）——它们被另一道独立闸门兜住，我逐一验证了兜底路径存在并生效。但其中**四条不是等价变异，而是真实的覆盖缺口**，与 §4 的发现互相印证：

- **A7** ⇒ **V-1**（用户可见："待你决定：1 项 …（审核已通过）"）
- **A35** ⇒ 与 **V-2** 同族（`latest.decision` 取值无断言）
- **B5** ⇒ **F-5**（写路由的工作区授权无断言）
- **B6 / B8** ⇒ **投影失败的服务端可见性无断言**（见下）

### 5.5 B6 / B8 的用户可见后果（我独立测量）

我把客户端夹具分别喂成三种服务端形状，观察渲染结果：

| 服务端形状 | 横幅实际文案 | 列出 T-1？ | 宣称「审核已通过」？ |
|---|---|---|---|
| (a) `acceptanceError` + `userAcceptance:null` | `待决定项：无法统计（验收记录不可读取） 本项目的验收状态未知，因此不列出待决定项…` | 否 | 否 |
| (b) `acceptanceError` + **无** `userAcceptance` 字段 | 同 (a) | 否 | 否 |
| (c) **无** `acceptanceError` + **无** `userAcceptance` 字段 | `待你决定：0 项 当前没有待决定任务。` | 否 | 否 |
| (d) **无** `acceptanceError` + `userAcceptance:null` | `待你决定：0 项 当前没有待决定任务。` | 否 | 否 |

**形状 (c)/(d) 就是 B8（服务端投影失败时不设 `acceptanceError`）的实际后果**：界面平静地报告"**当前没有待决定任务**"，而真实状态是"**无法知道**"。这两种含义对用户是天壤之别，而 `acceptanceError` 是**唯一**区分它们的信号。服务端代码（`src/index.js:356`）确实设置了它，客户端也渲染了它——**但没有任何一条断言钉住"服务端投影失败时必须设置 `acceptanceError`"**（B8 Δ=0）。这正是第五轮 M-1 的形状，只是从客户端搬到了服务端。

**要求的修法**：在 `test/task-acceptance-route.test.js` 加一条**端到端**断言——制造一次投影失败（例如让验收记录文件损坏），断言 `snapshot.projects[].acceptanceError` **非空**，且该项目的任务 `userAcceptance === null`。

---

## 6. 候选包核对（Task 6）

```
tar -xzf plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz -C %TEMP%\wbacc6\pkg
```

| 核对项 | 结果 |
|---|---|
| 包内文件总数 | **26** ✅ 与声明一致 |
| `src/client.js` | 包 `41C9F7C0DCD6B1A3…` = 工作树 `41C9F7C0DCD6B1A3…` → **逐字节一致** ✅ |
| `src/index.js` | 包 `BB77FB3358010FB5…` = 工作树 `BB77FB3358010FB5…` → **逐字节一致** ✅ |
| `src/core.js` | 包 `A92AC2B437E5DC4C…` = 工作树 `A92AC2B437E5DC4C…` → **逐字节一致** ✅ |
| `lib/client.js` | 包 `BA53BFC66B19E8F0…` = 工作树 `BA53BFC66B19E8F0…` → **逐字节一致** ✅ |
| `src/project-identity.js` **不得**在包内 | **不在** ✅（`present? False`） |
| `src/relation-store.js` **不得**在包内 | **不在** ✅（`present? False`） |
| `src/legacy-adapters.js` **不得**在包内 | **不在** ✅（`present? False`） |
| 三个被排除文件**仍须**在工作树中 | `project-identity.js` = `B500F15711C81B27…` ✅ / `relation-store.js` = `94F4906762E70909…` ✅ / `legacy-adapters.js` = `9E406B1AC42D3AF4…` ✅ |

**包内 26 个文件清单**（逐一列出核对）：

```
package/cordis.patch.yml            package/src/command-outcome.js
package/lib/client.js               package/src/core.js
package/LICENSE                     package/src/evidence-index.js
package/package.json                package/src/index.js
package/README.md                   package/src/management.js
package/src/attention.js            package/src/manager-store.js
package/src/bridge.py               package/src/model-dispatch-adapter.js
package/src/client.js               package/src/model-dispatch-api.js
                                   package/src/model-dispatch-store.js
package/src/observe.js              package/src/overview.js
package/src/org-model.js            package/src/p0-adapter.js
package/src/p0-api.js               package/src/p0-contract.js
package/src/p0-read.py              package/src/p0-store.js
package/src/p0-store.py
```

**结论**：候选包**可信**。未发现"包里偷带未评审文件"或"包内源码与工作树不符"。

---

## 7. 测量装置审计（Task 3）

### 7.1 `scripts/test.mjs`

| 项 | 结论 |
|---|---|
| 是否钉住绿色基线 | **否**。脚本自身不断言基线绿，只把子进程的退出码透传（`process.exit(result.status === null ? 1 : result.status)`）。作为"运行器"这是正确的职责划分；基线绿由 `mut-round2.mjs` 另行把关。 |
| 失败时是否退出非零 | ✅ **是**。我注入一条必然失败的测试：`# tests 296 / # pass 294 / # fail 1`，**退出码 1**。 |
| 从别的工作目录运行 | ✅ 稳健（`root = resolve(import.meta.dirname,'..')`）。我从 `D:\技术研发部\agent-team` 运行，仍得到 `295/294/0/0`，退出码 0。 |
| 环境坏掉时是否静默 | ✅ **不静默**。把 `TEAM_TEST_PYTHON` 指向 `C:\Windows\notepad.txt` → `# fail 28`，**退出码 1**。 |
| 是否枚举测试文件 | ✅ 显式枚举 `test/*.test.js`（避免 `test/helpers/p0-process.js` 被当成失败的测试）。 |
| 并发 | ✅ 固定 `--test-concurrency=1`。 |

**结论**：`scripts/test.mjs` 本身**可信**，实现者 P-1/P-2/P-3 的说法经我复核**成立**。

### 7.2 `scripts/mut-round2.mjs`

| 审计项 | 结论 |
|---|---|
| 是否先证明基线绿 | ✅ **是**。第 204-225 行：跑一次基线 → 校验 TAP 摘要存在（第 211 行，无摘要 ⇒ `BASELINE UNREADABLE` 并退出 1）→ 校验 `baseFail === 0`（否则 `BASELINE NOT GREEN` 并退出 1）。**这一段写得比第五轮之前好得多，确属承重。** |
| 按 Δ 还是绝对计数判决 | ✅ **按 Δ**：`const delta = fail - baseFail; const killed = delta > 0`（第 242-244 行）。正确。 |
| **NOT_APPLIED 能否静默通过** | ❌ **不能"计为通过"，但能静默消失——这是缺陷 H-2。** 第 237 行 `if (applied === 0) { console.log(\`${m.n}: NOT_APPLIED\`); continue }`。**实测**：我向电量注入一条锚点不存在的变异，脚本输出 `REVIEWER INJECT: anchor that does not exist: NOT_APPLIED`，然后**继续**，`KILLED=21 / SURVIVED=0`，**退出码 0**。脚本**没有**最终汇总行，因此"NOT_APPLIED"既不计入 KILLED 也不计入 SURVIVED——**读者从"KILLED 21 / SURVIVED 0"读到的结论与"21 条全被杀、0 条幸存"完全相同**，而实际情况是**有一条根本没跑**。实现者记录里写的"**0 项 NOT_APPLIED**"是**手工统计**出来的，不是脚本保证的——脚本**不会**在任何位置说"本次有 N 条 NOT_APPLIED"。 |
| 部分应用是否被区别对待 | ❌ **否——这是缺陷 H-2 的第二个面。** 第 231-237 行只判断 `applied === 0`；`applied < edits.length` 时照常判决。**实测**：我把一条"remove ALL guards"（2 条 edit）的其中一条换成不存在的锚点，脚本输出 `OUTCOME: a failed projection must block the control on its own [1/2] -> pass=44 fail=1 (Δ+1) KILLED`，汇总仍是 `KILLED 21 / SURVIVED 0`。**一个被削弱成一半的变异，与完整变异被同等判决。** |
| 还原是否可靠 | ⚠️ **有隐患**。还原用 `writeFileSync(target, base)`（第 248 行，写回内存中的原始字节，正确），末尾再比对 `readFileSync(file).equals(original)`（第 252 行）✅。但：① 备份 `copyFileSync(file, tmp)`（第 15 行）**从未被用于还原**——是死代码；② 若进程在循环中被中断，**文件停留在突变状态**，备份也不会被自动用上；③ 第 251 行的 `rmSync(tmp, {force:true})` 在本机上**删不掉**该文件（见下）。 |
| **副作用：残留 `.mut-backup.js`** | ❌ **CONFIRMED。** 跑完项目自带电量后，仓库里出现 `plugin/dsh-agent-team/src/.mut-backup.js`（206 410 B），`git status` 显示为 `??` 未跟踪文件。进一步隔离发现：**在本机上 `fs.rmSync(abs, {force:true})` 对新建文件静默失败（不抛异常、文件仍在）**——我连测三个新写文件（`.mut-backup.js` / `mut-backup-plain.js` / `.hidden-plain.js`）全部删不掉，而 PowerShell 的 `Remove-Item -Force` 可以删。**这意味着：任何"建临时文件 → 用 Node 删掉"的测试或脚本，在本机上都会留下垃圾。** 我已用 `Remove-Item -Force` 清理干净（已复验 `Test-Path` = False）。 |
| 结论 | 脚本的**基线闸门与 Δ 判决是对的**，但**统计口径有缺陷**（NOT_APPLIED 静默消失、部分应用被同等判决），且**不清理自己的备份文件**。 |

### 7.3 是否有测试写入真实仓库

❌ **有。** 见 §4.4（M-1）：`test/host-route-guard.test.js:92` 用真实仓库根作 `workspaceRoot`，导致 `.agent-team-model-dispatch/dispatch.sqlite3` 在真实仓库中被创建/写入。我用"整仓文件指纹前后对比"+"逐测试文件隔离"两种方法各自独立定位到同一个文件。

**其它检查（均为阴性）**：
- `.agent-team-manager/management.json` — 复审期间**未**在真实仓库出现（`Test-Path` = False）。
- `projects/workbench-acceptance/tasks.json` — SHA-256 前后一致（`9C74AB6C…`）。
- `agent_team.py` — 未触碰。
- `projects/accept-probe-*` — 无残留。
- 我自己的探针全部在 `%TEMP%\wbacc6\`，复审结束时整体删除。

---

## 8. 结论与要求

**判决：`needs_revision`。**

**必须修（阻塞本轮通过）**：

| 编号 | 严重度 | 位置 | 一句话要求 |
|---|---|---|---|
| **V-1** | medium | `src/client.js:1591` | 为 `unprojected` 的"非对象"分支加夹具与断言（`userAcceptance: 'corrupted'` → 不列为待决、不出现「（审核已通过）」） |
| **V-2** | medium | `src/client.js:1592` / `:1604` | 为 `latest.decision` 的"非白名单取值"加夹具与断言（不列为待决）；`decisionLabel` 对未知 decision 不得落到「（审核已通过）」兜底 |
| **H-1** | medium | `src/manager-store.js:20` | 幂等去重键改为 `workspaceId + slug + taskId + requestId`；409 只在**同一 (slug,taskId) 内**同 `requestId` 异载荷时触发 |
| **H-2** | high | `scripts/mut-round2.mjs:231-237` | NOT_APPLIED 必须**计入汇总并使脚本以非零退出**；`applied < edits.length` 必须判为 **PARTIAL** 并**单独统计**，不得与完全应用同等判决；脚本须在末尾打印 `TOTAL/KILLED/SURVIVED/NOT_APPLIED/PARTIAL` 汇总行；`rmSync` 失败必须被检出 |
| **M-1** | medium | `test/host-route-guard.test.js:92` | 改用临时根目录；或让 `createDispatchStore` 支持只读/内存模式 |
| **M-2** | medium | `src/manager-store.js:11` | `mutate` 增加乐观并发控制与 `rename` 的 EPERM 重试；清理孤儿 `.tmp` |

**强烈建议修（不阻塞，但属同一类"没人盯"）**：

| 编号 | 位置 | 要求 |
|---|---|---|
| F-5 | `src/index.js:285` | 加一条路由测试：非 tracker 工作区 → 断言 **403**（当前被 404 掩盖） |
| — | `src/index.js:356` | 加一条端到端断言：投影失败时 `snapshot.projects[].acceptanceError` **非空**且 `userAcceptance === null`（B8 的缺口） |
| — | `src/management.js`（E5/E6） | 为 `latest` 取"最后一条"、`history` 按 `taskId` 过滤加断言 |
| — | `src/manager-store.js`（D7/D8） | 为 `identityVerified:false` 与 `source:'workbench-explicit-request'` 加断言（"不伪造身份"是明文承诺，目前无守卫） |
| — | `src/core.js`（C4） | 为 `sameRealPath` 在 POSIX 上不误判大小写加断言 |
| — | `src/client.js`（A9/A34） | 为 `decisionLabel` 与抽屉文案加断言（文案断言目前完全缺失） |
| — | `scripts/mut-round2.mjs` | 备份文件用 `copyFileSync` 之外的方式（如 `process.on('exit')` 还原）或干脆不建备份；确保清理失败被报告 |

**复审纪律提醒**：本轮我实测出 `fs.rmSync` 在本机对新写文件**静默失败**。任何用 Node 建临时文件再删掉的测试，在本机都会留垃圾（项目自带电量就留下了 `.mut-backup.js`）。请在实现阶段就检查 `git status` 里是否多出 `??` 条目。

---

## 9. 复现清单

全部脚本位于 `%TEMP%\wbacc6\`（复审结束时整体删除）：

| 脚本 | 用途 |
|---|---|
| `my-mutations.mjs` | 我自写的 58 条变异电量（还原用已知良好字节 + SHA-256 复核） |
| `cell-coverage.mjs` | 17 格真值表的逐格钉住探针 |
| `truth-table3.mjs` | 从 `src/client.js` **抽出**真实筛选表达式后枚举真值 |
| `triage.mjs` | 4 个 UNPINNED 格的**用户可见后果**裁决 |
| `probe-idem.mjs` | 跨项目 `requestId` 冲突实测（H-1） |
| `probe-race3.mjs` | 4 进程并发写竞态实测（M-2） |
| `probe-race5.mjs` | 单进程并发写对照（证伪） |
| `probe-srp*.mjs` | `sameRealPath` 行为矩阵 |
| `probe-key.mjs` | `taskSubmissionKey` 绑定面矩阵 |
| `probe-evidence-*.mjs` | `taskEvidence` / 产物闸门空转取证 |
| `probe-toctou.mjs` | 产物 TOCTOU 自愈性取证 |
| `probe-banner2.mjs` | 四种服务端形状下的横幅渲染 |

**基线复现**：
```
cd D:\技术研发部\agent-team\plugin\dsh-agent-team
node scripts/test.mjs          # 期望：295 tests / 294 pass / 0 fail / 1 skip，退出码 0
node scripts/mut-round2.mjs    # 期望：BASELINE GREEN，21/21 KILLED，restored=true
```
