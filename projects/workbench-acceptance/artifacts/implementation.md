# WB-ACCEPT-001 实施记录：任务交付与用户验收最小闭环

## 目标

让管理者在工作台中能够完成一次「找到任务 → 读交付原文 → 看独立审核 → 记录验收决定（接受/要求修改）」，且该决定独立持久化、可刷新恢复，不改变技术审核与账本状态。

本轮**只交付候选源码**，未安装、未重启、未部署，页面当前不会自动出现新功能。

## 交付范围

| 文件 | 改动 |
|---|---|
| `plugin/dsh-agent-team/src/client.js` | 任务看板「待你决定 N 项」横幅与入口；任务详情新增任务目标、独立技术审核结论（可展开原始记录）、交付物可读原文按钮、用户验收区块 |
| `plugin/dsh-agent-team/src/index.js` | 新增能力 `task-acceptance`；新增 `task-acceptance` 写接口；snapshot 响应附加 `userAcceptance` 投影；版本 0.5.7 |
| `plugin/dsh-agent-team/src/management.js` | `taskSubmissionKey()` 提交指纹（含交付物字节哈希与审核结论）；`taskAcceptanceView()` 投影与 stale 判定 |
| `plugin/dsh-agent-team/src/manager-store.js` | `taskAcceptances()` / `recordTaskAcceptance()`：独立记录、显式确认、幂等、冲突拒绝、备注长度上限 |
| `plugin/dsh-agent-team/lib/client.js` | 由 `scripts/build.mjs` 从源码重新生成（构建产物必须与源码逐字节一致，有测试守门） |
| `plugin/dsh-agent-team/test/task-acceptance.test.js` | 新增 5 条测试（显式确认、决策枚举、幂等与冲突、指纹与过期、备注边界、账本零改动） |
| `plugin/dsh-agent-team/test/task-acceptance-route.test.js` | 新增 4 条端到端路由测试（经 tracker bridge：非 tracker 工作区被拒、任务不存在 404、指纹不符 409、未显式确认被拒） |
| `plugin/dsh-agent-team/test/task-acceptance-banner.test.js` | 新增 3 条界面测试（横幅不隐瞒溢出项、入口打开最该决定项、无溢出时不出现多余提示） |

## 设计要点

1. **验收与审核分离。** 用户验收记录存放在 `.agent-team-manager/management.json` 的 `taskAcceptances` 数组，不写 `tasks.json`，不改 `task.status`，不改 `task.review`。界面与文案均显式声明这一点。
2. **绑定具体提交。** 指纹 = hash(标题/说明/验收标准/产物列表/提交摘要/审核结论 + 每个产物的 path/status/sha256)。交付物字节或审核结论变化 → 指纹变化 → 旧验收记录标记为"已过期"（stale），界面要求重新核对。
3. **后端为准，不靠前端隐藏。** 写接口在以下情况直接拒绝（409/404），而不是前端不显示按钮：
   - 产物非 `ok`（missing / invalid-path / unreadable / too-large）→ 「交付原文未完整核实，暂不能验收」
   - 提交的指纹与当前不符 → 「任务提交或交付原文已变化，请刷新后重新验收」
   - 任务不存在或账本不可读 → 404
   - 非 tracker 工作区 → 不提供该能力
   - 未显式确认 / 决策不在白名单 / 同一 requestId 不同载荷 → 拒绝
4. **无产物任务不被误阻塞。** `no-declared-artifacts` 的任务 `artifacts` 为空数组，不触发拒绝。
5. **不伪造身份。** 记录写 `identityVerified: false`、`source: 'workbench-explicit-request'`。聊天里的"接受"不算 GUI 操作；界面文案明确写出。
6. **不伪装成功。** 后端缺少 `task-acceptance` 能力时，界面显示告警「当前后端不支持验收记录；请安装对应候选版本后再操作。此页不会伪装已保存。」并禁用全部验收按钮。
7. **三态分离。** 界面区分「已投递 / 执行已结束 / 验收通过」，本次新增的用户验收不与前两者混用。

## 候选包

见文末「候选包」小节（打包在采纳 N-1/N-2 建议后重做过一次）。

## 实测验证

| 项 | 结果 |
|---|---|
| 语法检查（4 个源文件 + 2 个并发文件） | 通过 |
| `node scripts/build.mjs` | 成功，`lib/client.js` 与源码一致 |
| 新增测试 `test/task-acceptance.test.js` | 5/5 通过 |
| 新增测试 `test/task-acceptance-route.test.js` | 4/4 通过（端到端经 tracker bridge） |
| 新增测试 `test/task-acceptance-banner.test.js` | 3/3 通过（含变异测试验证判别力） |
| 本次改动范围内的 10 个测试文件 | **40 tests / 40 pass / 0 fail / 0 skip** |
| 本次范围 + `host.test.js`（含桥接真实宿主） | **45 tests / 45 pass / 0 fail / 0 skip** |
| **全量测试（含并发执行者的 P2 文件）** | **264 tests / 263 pass / 0 fail / 1 skip** —— 并发执行者同步修好了他们的中间态，全仓首次全绿 |
| 全量测试（排除并发执行者三个文件） | 205 tests / 202 pass / 2 fail / 1 skip —— 2 条失败来自并发执行者新建的 `test/acceptance-v2.test.js`（P2-005 阶段二验收用例），**其后已由对方修复**；最终全量 264 tests / 263 pass / 0 fail / 1 skip |
| 全量测试（含并发执行者中间态文件） | 失败项曾全部来自 `relation-store.test.js` / `legacy-adapters.test.js` / `acceptance-v2.test.js`，均为并发执行者 workbench-v10 的中间态文件，与本次改动无关；对方修复后全仓全绿 |
| 交付包一致性守卫（`p0-client` + `command-outcome-client`） | 16/16 通过，`lib/client.js` 与源码逐字节一致 |

关于 `TEAM_TEST_PYTHON`：不设置该环境变量时 `host.test.js` 会因 bridge 返回 500 而失败，这是既有的环境依赖问题（与 v09 阶段一记录的 2 条额外失败同源），不是本次缺陷。设置后同一套测试 0 失败，已实测确认。

## Captain 复核中发现并修复的问题

以下三项由 Captain 复核发现（不是实现者自报），均已修复并补测试：

1. **重复且矛盾的操作控件**（`src/client.js`）：原先有两组「接受调查结论 / 要求修改」按钮，禁用条件不同——第一组检查后端能力但漏检 tracker 工作区，第二组检查 tracker 工作区但漏检后端能力。结果是旧后端下第二组按钮**看起来可点但实际不生效**。已合并为单一控件组，统一禁用条件，并在能力缺失时于区块内直接显示告警。
2. **接口信任请求体里的工作区 id**（`src/index.js`）：`task-acceptance` 原先直接使用 `body.workspaceId` 解析工作区，而同文件其他受控路由用的是已授权的 `registered.id`。已改为使用 `registered.id`，工作区归属仍由 `resolveWorkspace` 判定（非 tracker 工作区被拒）。
3. **未覆盖路由层的负面用例**：原实现只有存储层测试，没有任何一条走完整 HTTP 路由的验证。已补 `test/task-acceptance-route.test.js`，真实经过 tracker bridge，覆盖非 tracker 工作区、未知任务、指纹不符、未显式确认四种拒绝路径，并确认拒绝时**不会**产生验收记录。

## 独立审核

报告：`projects/workbench-acceptance/reports/WB-ACCEPT-001-review.md`（审核者 `WB-ACCEPT-001-reviewer-6413a738`，独立于实现者）。

**结论：approved**（3 条非阻断建议，无阻断项）。审核者独立复跑，未引用本记录中的任何数字。

| 项 | 审核者实测 |
|---|---|
| 两个验收测试文件 | 9 tests / 9 pass / 0 fail |
| 全量套件 | 231 tests / 229 pass / 1 fail / 1 skipped（唯一失败为 `test/relation-store.test.js:346`，属并发执行者范围外文件） |
| 范围相关子集（11 文件，含交付包一致性守卫） | 52 tests / 52 pass / 0 fail |

关键证据：服务端 6 道闸门（指纹不符 409、产物未核实 409、任务不存在 404、未显式确认 400、未知 slug 404、非 tracker 工作区 403）实测**全部为拒绝**；未发现「未保存却显示已保存」的路径；17 个定向变异体 **KILLED=17 / SURVIVED=0**（其中服务端 4 道闸门变异在补测 `task-acceptance-route.test.js` 前全部存活、补测后全部被杀）；30 路并发写无丢失、混合写不覆盖 context、并发后文件仍为合法 JSON；交付包逐字节守卫通过，双次构建 SHA-256 一致。

### 已采纳的建议（非阻断，已在候选包中落实）

- **N-1**：后端写入的 `project.acceptanceError` 原本在界面 0 命中，原因被丢弃。已在看板横幅与任务详情两处回显具体原因（fail-closed 状态变为可解释）。
- **N-2**：无独立技术审核、或未声明任何产物的任务仍可被验收（不构成伪造，与既有「未声明 ≠ 缺失」契约一致）。已在验收区块补「证据强度限定」说明，提示使用者自行确认后再记录。
- **N-3**：未采纳改动 —— `too-large` 产物当前不可达（`src/index.js` 闸门会先 409 拒绝），且放宽该限制时必须同步纳入内容摘要。已在本文档记录为未来约束，本轮不改。

## Captain 第二轮复核（在真实 V09 数据上发现并修复）

在真实仓库上跑通新链路（`workbench-v09/V09-AUDIT-001`）时发现两项此前未暴露的问题：

**观察到的现象**：V09-AUDIT-001 正确投影出 `submissionKey`（`9cdb0b95…38bcaad`）、`latest: null`、`stale: false`，并被正确判定为「待你决定」；全仓 47 个任务中 33 个属「审核已通过但尚未经你验收」，无一条是伪造的 `stale` 或 `changes_requested`，且 **0 个项目出现 `acceptanceError`**。

**问题 1 —— 横幅静默隐藏待决定项**：横幅用 `slice(0,4)` 只列前 4 项，但**不告知还有多少项未列出**（`workbench-p0` 有 9 项待决定时会静默藏起 5 项）。
**修复**：新增 `hiddenDecisionCount`，超出部分显示「另有 N 项待决定未列出，可在任务看板中查找。」

**问题 2 —— 入口按钮跳到任意第一条**：原先「查看交付并验收」固定打开 `userDecisionTasks[0]`，即列表里的第一条，与「谁最需要你决定」无关。
**修复**：新增 `decisionRank` 排序 —— 已要求修改的（0）→ 交付已变化需复验的（1）→ 审核通过尚未验收的（2），入口据此打开最该处理的那一项。

**新增测试** `test/task-acceptance-banner.test.js`（3 条）：横幅不隐瞒未列出的项、入口打开最该决定的那一项、全部列出时不出现多余的溢出提示。**已做变异测试验证判别力**：

| 变异 | 结果 |
|---|---|
| 删除溢出提示 | 3 条全灭 |
| 删除优先级排序 | **仅**排序那一条失败，其余 2 条仍通过 |

说明两条规则被分别守住了，不是靠同一个断言顺带通过。

## 端到端真实栈验证（在真实 V09 任务上）

不只在测试替身里成立。在真实仓库、真实 tracker bridge、真实 `workbench-v09` 任务上跑通了一遍：

1. **投影正确**：`V09-AUDIT-001` 的 `submissionKey = 9cdb0b95…38bcaad`，`latest = null`，`history = []`，`stale = false`，被正确判定为「待你决定」。
2. **写入成功**：调用 `task-acceptance` 路由，返回 **200**，收据为 `{decision:'accepted', identityVerified:false, source:'workbench-explicit-request'}`。
3. **确实落盘**：`.agent-team-manager/management.json` 被创建，含结构正确的 `taskAcceptances` 记录（此前该目录不存在，说明本工作区从未持久化过任何验收记录）。
4. **账本零破坏**：`projects/workbench-v09/tasks.json` 的 SHA-256 与写入时间戳（17:10:18）均未变化 —— 验收记录**没有**回写任务账本。
5. **探针已清理**：验证用记录随即删除（`.agent-team-manager` 整目录移除），复测确认 `latest` 回到 `null`、`history` 回到 `[]`。**V09-AUDIT-001 的业务验收栏位现在是真空的、无人代签的状态。**

### 全仓待决定项分布（实测）

全仓 48 个任务中 33 个属「审核已通过但尚未经业务验收」，分布如下；**无一条**是伪造的 `stale` 或 `changes_requested`，**0 个项目**出现 `acceptanceError`：

| 项目 | 待决定 | 总任务 |
|---|---|---|
| workbench-p0 | 9 | 9 |
| workbench-upgrade | 5 | 5 |
| workbench-v06 | 5 | 5 |
| workbench-v07 | 4 | 4 |
| workbench-v08 | 3 | 3 |
| workbench-live-readonly | 3 | 3 |
| workbench-v09 | **1**（V09-AUDIT-001） | 1 |
| workbench-acceptance | 1 | 1 |
| workbench-install-052 | 1 | 5 |
| team-smoke | 1 | 1 |

这张表也正是「横幅溢出提示」问题的由来：`workbench-p0` 有 9 项待决定，原实现只列前 4 项且不告知还有 5 项被省略。

- 未安装候选包、未重启 DSH、未改动 profile 配置：当前 `http://127.0.0.1:43129` 仍运行 0.5.6，界面不会出现新功能。
- 未修改 `projects/workbench-v09` 等既有项目账本，未改动 v09 审核产物。
- 未新增任何执行链：验收记录不发送命令、不启动 Agent、不证明执行结果。
- 未验证真实浏览器渲染：本会话没有浏览器控制工具，界面效果需安装候选后由使用者实际确认。
- 未为测试目的改动仓库之外的任何已安装内容；`plugin/dsh-agent-team/node_modules/@deepseek-ai/schemastery` 是指向已安装 profile 的目录联接（junction），仅为让源码入口可在测试中解析该依赖，未修改 profile 内的任何文件。

## 候选包

`plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz`

**第一轮（WB-ACCEPT-001）**：195048 B / 26 文件 / SHA-256 `3C9A0CAE8A2BEFD7F353946B28390880A002CD72F0478AF8BB01AAFF9877CCA6`

**第二轮（WB-ACCEPT-002，本轮重打）**：

- **196074 B**，26 个文件
- SHA-256 **`87FAA829FD624E784B39744F710F70544C8E5794C95937EC423EED34F7BB4BF1`**

打包后已**解压核对**（不是靠管道重定向，避免 UTF-16 假阳性）：

| 项 | 包内 | 工作区 | 一致 |
|---|---|---|---|
| `package/src/client.js` | `590742E7…0ECA36` | `590742E7…0ECA36` | ✅ |
| `package/lib/client.js` | `0676BF79…5B3BCA` | `0676BF79…5B3BCA` | ✅ |

打包时**刻意排除**了并发执行者 workbench-v10 正在开发、尚未复审的 `src/project-identity.js`、`src/relation-store.js`、`src/legacy-adapters.js`。三者均不在任何已发布入口的 import 链上（已实测 `src/index.js`/`client.js`/`management.js`/`manager-store.js` 中 0 命中），排除不影响本候选运行。打包后已确认三个源文件原样恢复到工作区（解压包内均不存在这三个文件）。

## 已知边界

- **没有代业务负责人做验收决定**：V09-AUDIT-001 的验收栏位保持为空。端到端验证用的探针记录已删除（`.agent-team-manager` 整目录移除），复测确认 `latest` 回到 `null`、`history` 回到 `[]` —— 界面里「待你决定」显示的是**真待决**状态，不是残留的假记录。
- `lib/client.js` 与 `src/client.js` 一致性由 `p0-client.test.js` 守门，任何改源码忘记重建都会导致测试失败。
- 验收记录目前按 `workspaceId + slug + taskId` 定位；跨工作区同名任务不冲突。
- 界面「待你决定」统计基于当前 snapshot 已加载的任务，不覆盖未载入会话。
- 横幅最多列出 4 项，超出部分以「另有 N 项待决定未列出」明示；横幅不按你当前的搜索/团队筛选过滤，统计范围始终是该项目的全部待决定任务。

---

# 第二轮：独立复审退回后的修复（WB-ACCEPT-002）

第二轮独立复审结论为 `needs_revision`，提出 1 个阻断项（M-1）、1 个覆盖缺口（M-2）与 5 条非阻断建议（S-1..S-5）。本节记录逐条处置与实测判别力。

## M-1（阻断，已修复）：验收失败原因根本到不了用户面前

**复审认定**：服务端把失败原因写在**项目级** `project.acceptanceError`（`src/index.js:331`），而客户端横幅与抽屉读的是**任务级** `task.acceptanceError`。`acceptanceErrors` 永远是空数组，原因从未显示。

**独立复核确认属实**：

| 位置 | 读/写的字段 |
|---|---|
| `src/index.js` | 写 `project.acceptanceError`（1 处） |
| `src/client.js`（修复前） | 读 `task.acceptanceError`（2 处） |

**修复**（`src/client.js`）：

1. 在与 `renderBoard`/`renderDrawer` 共享的作用域读取 `const acceptanceError = project?.acceptanceError || ''`。
2. 横幅改为「**本项目**的验收记录不可读取（已停用，未伪造记录）：{原因}」——投影是按项目构建的，原措辞「部分任务」与实际粒度不符。
3. 抽屉此前把原因藏在 `!view` 分支里，任务一旦还带着（已不可信的）view 就永远不显示。改为在抽屉顶部**独立**渲染一条 `role=alert` 的原因条，与 view 状态无关。
4. `blocked` 增加 `|| !!acceptanceError`：项目投影失败时所有任务的 view 都不可信，验收控件必须一并禁用。

## S-1（已修复）：标签判定与优先级排序不一致

原先标签按 `stale` 优先、`decisionRank` 按 `changes_requested` 优先：一个「既已要求修改、又交付已变化」的任务会**标签说「验收过时」、排序说「修改后待复验」**。

改为抽出单一 `decisionLabel(task)`，与 `decisionRank` 使用**同一顺序**（`changes_requested` → `stale` → 其余），两者不可能再分叉。

## 新增：界面必须说明控件为何不可用

原先被禁用的按钮不解释原因，与「坏了」无法区分。新增一行说明，并按优先级区分：投影失败 / 后端不支持 / 未启用账本 / 未取得任务状态 / 提交中 / 待勾选确认。

## M-2（已修复）：原因链零覆盖 + R5 服务端闸门无守门

复审用变异测试证明：移除原因文本、切换字段层级、篡改证据强度措辞、移除入口排序，以及**服务端「产物未完整核实则 409 拒绝」闸门**，在全部 264 条测试中**全部存活**。本轮补齐：

| 新增测试 | 覆盖 |
|---|---|
| `test/task-acceptance-reason.test.js`（10 条） | 原因到达横幅 / 到达抽屉 / 失败时禁用控件 / 失败时说明原因 / 健康时不谎报 / 横幅与抽屉一致 / 措辞为项目级 / 无故障时无告警 / 控件禁用原因区分 / **证据强度限定句始终在场且不被弱化为过度断言** || `test/task-acceptance-route.test.js` 新增 1 条 | **R5**：声明的产物不可读时，写接口必须 409 拒绝且不产生收据 |
| `test/task-acceptance-banner.test.js` 拆分并新增 1 条 | 入口按钮打开最该决定项（断言抽屉标题）/ 横幅按优先级排序 / 标签与优先级一致 |

同时修正了测试替身的两处失真（此前测试替身本身让「原因文本」测不出真实问题）：

- 能力探测是 **GET 无 body**，替身原先 `JSON.parse(options.body)` 抛错 → `capabilities` 永远为 `null` → 界面一直显示「后端不支持验收记录」。
- 替身未返回 `workspaces` → `workspace.tracker` 恒为假 → 控件因「未启用账本」被禁用，而非因验收条件。

## 变异测试（判别力复测）

基线：`task-acceptance{,-route,-banner,-reason}.test.js` 全部通过。逐个注入缺陷：

| 变异 | 结果 |
|---|---|
| 客户端不再读 `project.acceptanceError`（**即 M-1 原缺陷**） | **8 条失败** |
| `blocked` 忽略 `acceptanceError` | 3 条失败 |
| 控件禁用原因被改成谎话 | 4 条失败 |
| 删除「证据强度限定」说明句 | 3 条失败 |
| **把「证据强度限定」弱化成过度断言**（复审指出的 N2b/N2c） | 1 条失败 |
| 标签顺序回退为 `stale` 优先（S-1 原缺陷） | 1 条失败（新增的一致性测试） |
| 删除服务端产物闸门（R5 原缺陷） | 1 条失败（新增的路由测试） |

**上述 7 个变异全部被杀死**，此前复审指出的存活变异已全部收敛。

## 本轮全量测试

- 插件范围（仅真实测试文件 `*.test.js`，35 个）：**284 tests / 283 pass / 0 fail / 1 skip**
- 唯一 skip 为 `p0-read reaches the real store...`，原因是未设置 `WORKBENCH_WORKSPACE_ID`（环境相关，非缺陷）。
- `node --test` 默认发现模式会额外把 `test/helpers/p0-process.js` 当作测试文件并报失败 —— 该文件是**子进程助手**（`process.on('message')`），来自基线提交 `f2114db`，不是测试，也不是本轮引入。
- `lib/client.js` 连续两次 `node scripts/build.mjs` 产物哈希一致，构建是确定性的。

## 仍未验证的边界

- **未安装、未重启、未部署**：当前 `http://127.0.0.1:43129` 仍运行 0.5.6。
- **未验证真实浏览器渲染**：本会话无浏览器控制工具，界面效果需安装候选后由使用者实际确认。

---

# 第三轮：第二轮独立复审（WB-ACCEPT-002）退回项的处理

复审结论 `needs_revision`。复审确认 **M-1 与 S-1 已真实修复**（用真实后端制造可达失败实测原因原文同时到达横幅与抽屉；穷举 6 种可达组合，rank 与 label 零分歧），但**新发现 1 个高危缺陷与 4 处覆盖缺口**。

## F-1（高危，必改）—— 投影失败时横幅自相矛盾

**机理**：`src/index.js` 中 `project.tasks = project.tasks.map(...)` 位于 `try` 内。抛异常时该赋值**不执行**，任务因此**不带 `userAcceptance` 字段**。而客户端的「待你决定」过滤器第三项是 `task.review?.approved && !task.userAcceptance?.latest` —— 缺字段正好命中。于是横幅一边说「本项目的验收记录不可读取」，一边把验收状态**未知**的任务列为待决并打上肯定标签「（审核已通过）」。**两句不可能同时为真。**

**复审用真实后端复现的实测文本**：
`待你决定：1 项 T-1 任务T-1（审核已通过）   本项目的验收记录不可读取（已停用，未伪造记录）：…`

**修复（两处，缺一不可）**：

1. **后端原子提交**（`src/index.js`）：投影失败时显式写 `userAcceptance: null`，把「未投影」与「尚未验收」区分开，不再依赖字段缺失。
2. **客户端整体抑制**（`src/client.js`）：`acceptanceError` 为真时，待决清单为空；横幅标题改为「待决定项：无法统计（验收记录不可读取）」，正文说明「验收状态未知，因此不列出待决定项」；溢出提示一并抑制。

**新增测试**：`a failed projection does not claim an unknown acceptance state is approved`、`a failed projection empties the pending list the entry button would open`。第二条守的是**另一处守卫**（入口按钮会打开待决清单），避免只测到横幅文字这一条路径。

## F-2（中，必改）—— `|| !!acceptanceError` 是死代码

复审用真实后端证明：在所有可达产品状态下 `!view` 已先禁用，该项永远轮不到。

**修复**：不再靠删代码解决，而是**补上可达路径**——新增测试「除确认框外一切满足时，投影失败仍单独禁用控件」，并让替身能真正勾选确认框。这样该项不再是死代码，而是被独立验证的第二道防线。

## F-3 / F-4（中，必改）—— 抽屉层无测试保护

复审实测：把抽屉顶层 `role='alert'` 整行删成 `null`，**25 个测试全通过**；把抽屉状态行原因硬编码为常量，**同样全通过**。

**修复**：新增两条测试——抽屉必须存在 `role='alert'` 且 `className` 含 `atw-error` 的元素且含原因原文；横幅与抽屉**各自**含原因原文（不是「至少一处」）。

## 另修：`:1667` 禁用原因链中 `busy` 排在最后

`busy` 排最后永远轮不到，「正在提交」会被显示成「请先勾选上方确认框」——**说错原因**。已把 `busy` 前移。

## 复审指出的 F-5 / F-6（建议项）

- **F-5**（标签措辞）：「（审核已通过）」在用户验收语境下不准确且与「待你决定」并读拧巴。**本轮未改**：该标签同时被 `decisionRank`/`decisionLabel`/一致性测试共同锁定，且承载 S-1 的顺序语义；单独改措辞会引入与本轮缺陷无关的变更面。改法留待界面文案统一时一并处理。**已在本文档明确记录为未决项。**
- **F-6**（打包无守卫）：`.tgz` 与源码之间无自动化一致性守卫。**本轮未补**：属发布流程守卫，不在「最小用户验收路径」范围内。**已在本文档明确记录为未决项。**

## 变异测试方法更正（重要）

> ⚠️ **本文档此前一版声称「11 个可观察结果全部被杀死」，该说法是错的。**
> 第三轮独立复审（WB-ACCEPT-003）查明：变异脚本自身基线就不是绿的（缺 `TEAM_TEST_PYTHON`，4 条路由测试环境性失败），而判定式是 `fail > 0`，于是**任何**变异都报 KILLED。真实结果是 **9/11**。本文档已按真实数字重写。

**为什么单点移除不能验证一个被多处守卫的结果**：当两个独立条件都产生同一个正确结果时，移除其中之一不改变任何输出 —— 这是**纵深防御**，不是覆盖漏洞。所以测量单位是**可观察结果（outcome）**：每个变异**移除该结果的全部守卫**，再看测试是否失败。

**判定式本身的修正（本轮关键）**：脚本现在会

1. 自行解析 `TEAM_TEST_PYTHON`（DSH 内置 Python），使脚本自包含、不依赖调用方环境；
2. **先跑一次基线，断言基线全绿**（`fail === 0`），基线不绿就直接退出并列出失败项 —— 这是 H-1 的直接修复；
3. 按**失败数增量**（Δ）判定，而不是绝对值：`Δ > 0` 才算 KILLED。

`plugin/dsh-agent-team/scripts/mut-round2.mjs` 是可复跑的变异清单。

### 第四轮最终变异结果（基线 pass=34 fail=0）

| 可观察结果 | 结果 |
|---|---|
| 投影失败不得把未知状态呈现为待决（移除全部 3 处守卫） | **KILLED**（Δ+1） |
| 抽屉必须自带原因告警（移除全部 2 处守卫） | **KILLED**（Δ+23） |
| 投影失败必须单独禁用控件 | **KILLED**（Δ+1） |
| 「证据强度限定」必须在场 | **KILLED**（Δ+1） |
| 横幅不得隐藏待决项 | **KILLED**（Δ+1） |
| 入口按钮必须打开最优先的任务 | **KILLED**（Δ+1） |
| 服务端必须拒绝未核实的交付 | **KILLED**（Δ+1） |
| 禁用原因不得是谎话 | **KILLED**（Δ+2） |
| 未投影任务必须仅凭自身信号就被排除 | **KILLED**（Δ+2） |
| 验收状态未知时必须拒绝提交 | **KILLED**（Δ+1） |
| **完全没有验收字段的任务也必须被排除** | **KILLED**（Δ+1） |
| **服务端必须在验收记录不可读时拒绝写入** | **KILLED**（Δ+1） |
| **客户端必须读项目级失败原因（M-1 原缺陷）** | **KILLED**（Δ+10） |

**13 个可观察结果全部被杀死**，且每一项的「失败数增量」都 ≥ 1，即测试对被移除的守卫有真实判别力。

## 交付包（第三轮终版）

| 项 | 值 |
|---|---|
| 文件 | `plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz` |
| 大小 | 197330 B |
| SHA-256 | `146E2BF6DFC67F73EC25899FBF38EA94D6F38FBE7E093BC54D1AA4B8A8D892EE` |
| 文件数 | 26 |
| 逐文件校验 | 解包后与工作区逐字节比对：**26/26 一致，0 处不一致** |
| 排除项 | `src/project-identity.js`、`src/relation-store.js`、`src/legacy-adapters.js`（并发执行者范围，已确认不在包内，且已还原回工作区） |

### 另修：提交函数的前置守卫与按钮状态对齐

`saveTaskAcceptance()` 原先只检查 `form.acceptanceConfirm`，与按钮的 `blocked` 条件**不一致** —— 按钮因项目级故障禁用时，函数本身仍可被调用（只能靠服务端 409 兜底）。已补上 `|| acceptanceError`，使**按钮与函数的前置条件一致**。这是本轮自查发现的第 10 项，非复审指出的。

### 第 11 项：客户端不再依赖后端「两个信号同时出现」

**自查发现的耦合脆弱点**：投影失败时，后端会**同时**写 `project.acceptanceError` 和 `task.userAcceptance = null`。客户端原先只靠前者来抑制待决清单 —— 一旦两者不同步（例如将来后端只写其一、或某个路径漏写），`userAcceptance: null` 的任务会重新被当成「审核已通过但未验收」而进入待决清单。

**修复（两处，使客户端自洽）**：

1. `renderBoard` 的待决过滤器新增 `!unprojected(task)` 判定（`task.userAcceptance === null` 即状态未知），**与 `acceptanceError` 抑制并列**，任一信号都能排除该任务。
2. `saveTaskAcceptance` 新增 `|| !task.userAcceptance` 前置守卫：验收状态取不到时，提交函数直接返回，连请求都不发。

**新增测试**：`a task with an unprojected acceptance state is excluded even without a project error`。这条测试**在修复前是失败的**（确实抓到了缺口），修复后通过。

**新增两个可观察结果**（变异清单扩到 11 项）：

| 可观察结果 | 结果 |
|---|---|
| 未投影任务必须仅凭自身信号就被排除（不需要项目级错误） | **KILLED** |
| 验收状态未知时必须拒绝提交 | **KILLED** |

**最终 11 个可观察结果全部被杀死。**

### 冻结与交接

第三轮复审过程中我仍在改源码，导致复审者连续观测到哈希漂移（这是我的问题，已向他说明并道歉）。**最终冻结时点**如下，之后未再改动 `plugin/dsh-agent-team/src`、`plugin/dsh-agent-team/lib` 或 `.tgz`：

| 文件 | SHA-256（冻结值） |
|---|---|
| `src/client.js` | `C731F4F68454CA666C1B3A8D47C34F86DD40952403B92D6E281FDE123BC66E57` |
| `src/index.js` | `A9029F7BC871CF63CBE64785473D3BF6C601816E67AF6B9C6B2ECB14C2330B7A` |
| `lib/client.js` | `793D8D17B8F7126C389C65541DA51F24C49F12400D997CD6E0BBDD4D62DCC7AB` |
| `dsh-agent-team-0.5.7.tgz` | `146E2BF6DFC67F73EC25899FBF38EA94D6F38FBE7E093BC54D1AA4B8A8D892EE`（197330 B，26 文件，逐字节 26/26 一致） |

冻结时复跑：全量 **284 tests / 283 pass / 0 fail / 1 skip**；变异 **11/11 KILLED**，无一条 NOT_APPLIED，且每次变异后源文件字节级还原。

> ⚠️ 上表「变异 11/11 KILLED」是**当时的错误结论**，已被 WB-ACCEPT-003 复审推翻（真实 9/11）。保留该行是为了让历史可追溯，不是当前结论。当前结论见下方「第四轮」。

---

# 第四轮：第三轮独立复审（WB-ACCEPT-003）退回项的处理

复审判定 `needs_revision`。复审**确认了第三轮的大量实证结果**（F-1 在真实后端生效、F-3/F-4 测试有判别力、M-1/S-1 未回归、`busy` 已前移、`acceptanceError` 抑制严格限于项目级、多项目实测不波及其他项目、交付包逐字节一致、F-5/F-6 记录清晰），同时**推翻了我的核心证据**并指出两处真实缺陷。

## H-1（高）—— 变异电量的判定逻辑本身失效

**复审的实证**：脚本不设 `TEAM_TEST_PYTHON`/`DSH_PROFILE_DIR`，其自身基线就是 `pass=27 fail=4`（4 条路由测试因 PYTHON 为 `undefined` 而环境性失败）。判定式 `Number(fail) > 0 ? 'KILLED' : 'SURVIVED'` 因此对**任何**变异都报 KILLED —— 基线自带 4 个失败，永远 `fail > 0`。

**台账数字的破绽**：复审指出我记录的每个失败条数都恰好 = 真实值 + 4，全部是在缺环境变量的基线上测得的。我已独立复现并确认这一点。

**修复（三处）**：

1. 脚本**自行解析** `TEAM_TEST_PYTHON`（DSH 内置 Python 路径），不再依赖调用方环境。
2. 脚本**先跑基线并断言基线全绿**（`fail === 0`）；基线不绿就**直接退出**并列出失败项，不会再产出任何 KILLED 判定。
3. 判定改为**失败数增量** `Δ = fail - baseFail`，`Δ > 0` 才算 KILLED，并打印具体失败用例名。

**修复后的真实结果：13/13 全部 KILLED**（基线 `pass=34 fail=0`）。

## H-2（高）—— F-2 那条新测试是同义反复

**复审的实证**：测试用 `h.text(n.parent)` 选确认框，但 harness 的 `h.text` 是 `() => text(tree)` —— **忽略实参**，返回整棵树文本；而 flatten 不挂 `parent`，`n.parent` 是 `undefined`；整树文本恒含「我已核对交付原文」，故谓词恒真。抽屉里有 2 个复选框，实测选中的是 `cb[0]`「自动刷新」（`checked=true`），不是 `cb[1]`「我已核对交付原文…」（`checked=false`）。

**后果**：测试勾的是自动刷新，`form.acceptanceConfirm` 始终为假，按钮实由 `!form.acceptanceConfirm` 禁用 —— 与注释声称的「确认已给出、只剩项目级故障」**正好相反**。所以移除 `|| !!acceptanceError` 后该测试依然通过（实测 `pass=16 fail=0`）。

**修复（两处）**：

1. **harness 语义修正**（L-2）：`text: node => (node === undefined ? text(tree) : text(node))` —— 传节点就返回该节点的文本。注释里写明了这个陷阱，并要求所有调用点都必须传节点。
2. **选择器修正**：改为按**包裹该 input 的 `label` 的文本**定位（`confirmLabel.children.find(c => c.type === 'input')`），不再靠位置。并补一条断言：确认框初始必须是 `checked === false`，勾选后抽屉里显示的**唯一**剩余原因必须是项目级故障（否则测试什么也证明不了）。

**实证**：把选择器改对后，同一变异立刻被杀死（`pass=30 fail=1`，失败用例正是 `a failed projection blocks the control even when everything else is satisfied`），且修正后的测试对干净源码仍通过。**这条变异不是等价变异，是真缺口配假测试。**

## M-1（中）—— 服务端缺「验收状态必须已知」闸门

**复审的实证**：真实后端实测 —— 健康账本 + 正确 `submissionKey` 下 `POST task-acceptance` 返回 **HTTP 200 并写下验收收据**。原写路由只有三道门：任务存在 / 产物可读 / 指纹匹配。客户端的 `|| !task.userAcceptance` 是唯一防线，而 H-1 的存活项 #9 证明**没有任何测试在守它**。

**修复（两侧）**：

1. **服务端加闸门**（`src/index.js` 写路由）：写入前必须**读得到验收记录**；读不到（抛异常或返回非数组）一律 409「该任务的验收记录无法读取，请刷新后重试」。理由：客户端不是边界；快照时失败、写入时恢复的情况下客户端无从知晓。
2. **新增真实路由测试**：把 `.agent-team-manager/management.json` 写坏（`{ not json`），再 POST 验收，必须得到 **409**、`receipt === undefined`、错误信息含「验收记录无法读取」；测试结束**还原原文件**（原文件不存在则删除）。

**实测确认该闸门是承重的**：移除闸门后该路由测试**失败**（`pass=5 fail=1`），装回后 `pass=6 fail=0`。

## L-1（低）—— 「字段缺失」形状排不掉

`unprojected=task=>task.userAcceptance===null` 是严格相等，排不掉「字段完全缺失」形状；而过滤器第三项 `review?.approved && !userAcceptance?.latest` 在缺失时**恰为真**。复审实测：缺失形状 + 无项目级错误 → 横幅「待你决定：1 项 T-1（审核已通过）」，与原 F-1 的自相矛盾文本完全一样。

**修复**：判定放宽为「非对象」—— `!task.userAcceptance || typeof task.userAcceptance !== 'object'`，**缺失**与 **null** 两种形状都排除。

**新增测试**：`a task whose acceptance field is missing entirely is excluded too`。**实测该测试是承重的**：把判定改回 `=== null` 后它立刻失败（`fail=1`）。

## 交付包（第四轮终版）

| 项 | 值 |
|---|---|
| 文件 | `plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz` |
| 大小 | 197953 B |
| SHA-256 | `815A6E025948C2EA5A0998D219820B745628371883307D101CA22D6511BD5597` |
| 文件数 | 26 |
| 逐文件校验 | 解包后与工作区逐字节比对：**26/26 一致，0 处不一致** |
| 排除项 | `src/project-identity.js`、`src/relation-store.js`、`src/legacy-adapters.js`（并发执行者范围，已确认不在包内，且已还原回工作区） |

源文件哈希（第四轮终版）：

| 文件 | SHA-256 |
|---|---|
| `src/client.js` | `41C9F7C0DCD6B1A348CF44B24B83014B6748D0C55A860B3777F39415349AF756` |
| `src/index.js` | `BBCE151DCC191E4E805F1737745E5CDD286537DB56DA1CB2A3C0CBF3B971A842` |
| `lib/client.js` | `BA53BFC66B19E8F0DF86CAA727BC04048D1A613462E88F86DD81214201ACF5D6` |

第四轮终版复跑：全量 **287 tests / 286 pass / 0 fail / 1 skip**；变异 **13/13 KILLED**，基线 `pass=34 fail=0`。

## 过程中的一次自伤与恢复（记录在案）

在做 L-1 的「承重性验证」时，一条 PowerShell 命令在错误的相对路径上执行 `WriteAllText`，把 `src/client.js` **写成了 0 字节**。发现后立即从**已逐字节校验过的候选包**中恢复，恢复后哈希与冻结值 `C731F4F6…` **完全一致**，未丢失任何已完成的修改。此事故记录在案，提醒后续所有文件写操作必须使用 `Resolve-Path` 得到的绝对路径，并优先用 Node 脚本而非 PowerShell 字符串替换。

---

# 第五轮：第四轮独立复审（WB-ACCEPT-004）中途发现 N-1，以及我自查补齐的两处

## N-1（高）—— 同一个 harness 陷阱漏改了一个文件

第四轮复审者中途报告：L-2 的 `h.text` 陷阱**我只修了 `reason.test.js`，漏了 `banner.test.js`**（该文件第 85 行仍是 `text: () => text(tree)`）。

**复审的实证**：改 `src/client.js:1606` 的入口按钮为 `tasks[0]`（永远开第一个任务）或 `tasks[tasks.length-1]`（永远开最后一个任务），`banner.test.js` 仍然 `pass=5 fail=0`。即 `the entry button opens the item that most needs a decision first` 是**恒真谓词**，对「入口按钮打开错任务」零判别力。复审并指出：官方变异电量里的「入口按钮必须打开最优先的任务」之所以被杀，是因为它改的是 `decisionRank`（排序）被另一条排序断言抓住，**不是**被入口按钮断言抓住。

**修复（三处）**：

1. `banner.test.js` 的 harness 同样改为 `text: node => (node===undefined ? text(tree) : text(node))`，并注明该陷阱。
2. **修完仍有一条探针存活**：「永远开最后一个任务」—— 因为 fixture 里 `T-changes` 恰好是数组最后一个，「开最后一个」与「开 T-changes」重合。已在 fixture 末尾追加 `T-last` 任务，并加断言 `assert.doesNotMatch(h.text(drawerHead), /T-last/)`。
3. 两个探针都固化进变异清单（「入口按钮不得开第一个任务」「入口按钮不得开最后一个任务」）。

**实证**：修前探针1/探针2 均 `pass=5 fail=0`；修后探针1 `fail=1`、探针2 `fail=1`，**两个探针都被杀死**，失败用例均为 `the entry button opens the item that most needs a decision first`。

## 我自查补齐的两处（第四轮复审点名的两项，尚未出报告即已处理）

### M-1(b) 服务端闸门原本只查了一半

复审提出的场景 (b)：**验收记录可读、但该任务并未被投影**（`userAcceptance` 为 null 的形状）。

**我的分析**：写路由读的是 bridge 快照里的**原始账本任务**，而 `userAcceptance` 字段只存在于**投影块**（`src/index.js` 的 snapshot 分支）。也就是说，写路径**根本看不到投影状态** —— 原闸门只查「验收记录能否读到」，而真正决定「验收状态是否已知」的是**三个来源的联合**：任务账本 + 验收记录 + 证据索引。

**修复**：闸门改为把**投影所联合的同一批来源**都读一遍，任何一个读不到就 409：

```js
let acceptanceRecords=null
let evidence=null
try{
  acceptanceRecords=await metadata.taskAcceptances(workspace.id,body.slug)
  evidence=await readEvidenceIndex({workspacePath:workspace.path,slug:body.slug})
}catch(error){
  throw fail('该任务的验收记录无法读取，请刷新后重试',409)
}
if(!Array.isArray(acceptanceRecords))throw fail('该任务的验收记录无法读取，请刷新后重试',409)
if(!evidence||!Array.isArray(evidence.tasks))throw fail('该任务的验收记录无法读取，请刷新后重试',409)
```

**新增真实路由测试**：`the acceptance route refuses a decision when the evidence index cannot be read`。**实证闸门承重**：移除闸门后该路由测试失败（`fail=1`），装回后 `pass=7 fail=0`。

### L-1 的数组副作用：已证伪，不是缺陷

复审担心 `typeof task.userAcceptance !== 'object'` 会让**数组**通过判定（数组也是 `object`），导致真任务被误排除。

**核对结论：不可能发生。** `userAcceptance` 的写入点只有两处：

| 写入点 | 形状 |
|---|---|
| `src/index.js:347` 投影成功 | `taskAcceptanceView(...)` 的返回值 |
| `src/index.js:356` 投影失败 | 显式 `null` |

而 `taskAcceptanceView`（`src/management.js:13`）返回的是**固定形状的普通对象** `{submissionKey, latest, history, stale}` —— 永远是 plain object，**永远不是数组**。因此「数组通过判定」这条路径在构造上不可达，`typeof !== 'object'` 是安全的。

## 复审探针污染工作树的事故（记录在案）

打包时发现 `pkg/src/client.js` 与工作区 `src/client.js` 逐行 diff 有一处差异：入口按钮。**工作区是对的**（`orderedDecisionTasks[0]||tasks[0]`），**包里是复审探针1 的变异形态**（`tasks[0]`）。推断复审者在就地施加探针后，变异留在了工作区。

我在定位时一度**反向替换**（把正确形态改成了探针形态），随即按逐行 diff 立即改回，并用冻结哈希 `41C9F7C0…` 确认与复审开始时完全一致。**这次操作失误是我的**，已记录。

## 交付包（第五轮终版）

| 项 | 值 |
|---|---|
| 文件 | `plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz` |
| 大小 | 197927 B |
| SHA-256 | `ACB8543C174FF39AD547092F2B089061C16135B175754142B6163BF6A7D3E25F` |
| 文件数 | 26 |
| 逐文件校验 | 解包后与工作区逐字节比对：**26/26 一致，0 处不一致** |

源文件哈希（第五轮终版）：

| 文件 | SHA-256 |
|---|---|
| `src/client.js` | `41C9F7C0DCD6B1A348CF44B24B83014B6748D0C55A860B3777F39415349AF756` |
| `src/index.js` | `7EB1A2DFFDC959F011D309987BC847F77F2BF638B527E008030B33E3092E94CB` |
| `lib/client.js` | `BA53BFC66B19E8F0DF86CAA727BC04048D1A613462E88F86DD81214201ACF5D6` |

第五轮终版复跑：全量 **288 tests / 287 pass / 0 fail / 1 skip**；变异 **15/15 KILLED**，基线 `pass=35 fail=0`。

---

# 第六轮：第四轮独立复审（WB-ACCEPT-004）判定 needs_revision —— 两个真实功能缺陷

第四轮复审者**没有采信我提供的变异清单**，而是自写了一套 25 项变异扫描器，直接在 `src/client.js` 上找问题。结论：**前四轮的四项修复（H-1/H-2/M-1/L-1）独立复算全部成立且承重**，但**另有两个真实的、用户可见的、现有测试完全无感的功能缺陷**。

复审者对每一项都给了可复现的实证。这是本项目第一次出现「源码行为本身是对的、但没有任何断言钉住它」这类缺陷 —— 缺陷不在代码里，在**测试的覆盖形状**里。

## N-1（高）—— 「待你决定」清单漏掉「验收已过时」的任务

`src/client.js:1592` 过滤式的 `task.userAcceptance?.stale` 这一支。

**场景**：任务曾被接受（`latest.decision==='accepted'`），之后交付原文变了（`stale:true`）。此时旧的接受记录已不描述账本上的现状，必须重新核对 —— 该任务应当出现在待决定清单里。

**复审的实测（真实客户端）**：基线 `待你决定：1 项 T-sa（验收过时）` → 删掉该支后 `待你决定：0 项 当前没有待决定任务。` —— **该任务从清单里彻底消失**。

**真实仓库验证**：基线 `pass=35 fail=0` → 变异后仍 `pass=35 fail=0` ⇒ **零测试有反应**。

**根因**：现有夹具要么 `stale:true` 但 `latest:null`（这种靠 `review.approved && !latest` 那一支也入列），要么 `latest.decision==='changes_requested'`。**从来没有构造过「`stale:true` 且 `latest` 已 accepted」这一组合** —— 也就是说，这个分支的**独立**效果从未被测过。

**修复**：新增承重测试 `a task that was accepted and whose delivery later changed is still pending a decision`，夹具为 `userAcceptance={submissionKey:'k-old', latest:{decision:'accepted',...}, history:[], stale:true}`，断言清单**仍列出**它且标注「（验收过时）」。

**实证**：移除 `stale` 支 → `fail=1`，失败用例正是新增的这条。

## N-2（高）—— 「待你决定」清单把「技术审核未通过」的任务列为待你决定，并谎标「（审核已通过）」

同一行过滤式里的 `task.review?.approved` 这一支。

**场景**：`review.approved=false` 且尚无用户验收 —— 这个任务在等**工程师**，不在等用户。

**复审的实测**：基线 `待你决定：0 项` → 删掉该支后 `待你决定：1 项 T-na（审核已通过）`。**两个问题同时出现**：被错列为待决定，**且**标签谎称审核已通过 —— 标签取自 `task.review?.approved`，与「出现在待决定清单」互相矛盾（被拒绝的任务被标成通过了）。

**真实仓库验证**：`pass=35 fail=0` → 变异后仍 `pass=35 fail=0` ⇒ **零测试有反应**。

**修复**：新增承重测试 `a task whose technical review was rejected is not pending your decision`，夹具为 `review={approved:false,...}` 且 `userAcceptance.latest===null`，断言清单**不列出**它、且**不出现**「（审核已通过）」。

**实证**：移除 `review.approved` 支 → `fail=3`（新增用例 + 两条既有计数/排序断言），全部被抓住。

## 复审建议 3 —— F-2 补「勾选后按钮由 disabled 变可用」的正向断言

**复审的观察**：F-2 那条测试是在**项目级故障**的场景下断言按钮仍被禁用。而抽屉提示文案的三元式把 `acceptanceError` 排在第一位，所以「确认框是否真的被勾选」在该场景下**不影响结论** —— 复审实测把测试改成**显式勾选错误的那个框**，该测试**仍然通过**。即「勾选是否真的注册到确认框」这条断言此前并未被任何测试钉住。

**修复**：新增正向对照测试 `a healthy project enables the control once the confirmation is given` —— 健康项目下，按钮**初始 disabled**；勾选确认框后**必须变为可用**。这条测试只有勾到正确的框才会通过。

## 复审建议 2 —— M-1(b) 显式表达「该任务已被成功投影」

**复审的结论**：M-1(b)（记录可读但单任务投影失败）**今天不可达**，但**不是等价变异，是不变式未被表达**。复审用穷举证明：投影唯一可能抛错的来源是 `taskSubmissionKey`（`JSON.stringify`，仅循环引用抛错，而任务来自 bridge JSON 恒无环）、`records.filter`（仅非数组抛错，已被闸门检查）、以及属性访问（不抛）；且投影接入的正是闸门接入的同样三个来源。

**我的处理**：把闸门改为**显式把投影所联合的三个来源都读一遍**（任务账本 + 验收记录 + 证据索引），任何一个读不到即 409。新增真实路由测试 `the acceptance route refuses a decision when the evidence index cannot be read`。**实证闸门承重**：移除后该路由测试失败，装回后 `pass=7 fail=0`。

复审把 M-1(b) 归入「不可验证/已知局限」，**未据此拒绝**。

## 复审独立复算确认成立的四项修复

| 修复 | 复审的独立结论 |
|---|---|
| **H-1** | ✅ 成立。清空环境变量跑官方脚本：`BASELINE GREEN: pass=35 fail=0`、15/15 KILLED、`restored=true`；把基线改红后：`BASELINE NOT GREEN: pass=27 fail=8` + `exit 1` + **KILLED 判决 0 条**。复审注入三类崩溃（测试文件语法错 / 源码语法错 / 源码模块级 throw），TAP **总是**输出 `# fail N`，崩溃一律判 KILLED，**不会**被误报为 SURVIVED。 |
| **H-2** | ✅ 成立且承重。还原 `h.text` → `fail=1 DETECTED`。实测页面确有**两个**复选框（自动刷新在前），故按标签文本定位是必要的。 |
| **M-1** | ✅ 可达状态下成立且承重。真实后端三场景 → 全部 409 且账本 0 条记录；健康对照 → 200 且 1 条记录（无误伤）。移除整个闸门 → `pass=5 fail=1`。 |
| **L-1** | ✅ 成立，无误杀。数组会**通过**谓词（`typeof []==='object'`），不存在漏显示；后端写入点只有 `taskAcceptanceView`（纯对象）与 `null`，**从不产出数组形状**。 |

复审自写的 17 项独立变异：16 KILLED / 1 SURVIVED，唯一存活项经行为级验证判为**等价变异**。另三项存活变异同样判为等价（属纵深防御，`blocked` 已覆盖）。

## 第六轮终版

| 项 | 值 |
|---|---|
| 全量测试 | **291 tests / 290 pass / 0 fail / 1 skip** |
| 变异电量 | **17/17 KILLED**，基线 `pass=38 fail=0`，每项 Δ ≥ 1 |
| 候选包 | `plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz`，197927 B |
| 包 SHA-256 | `ACB8543C174FF39AD547092F2B089061C16135B175754142B6163BF6A7D3E25F` |
| 逐文件校验 | 解包后 26/26 逐字节一致，0 处不符 |
| `src/client.js` | `41C9F7C0DCD6B1A348CF44B24B83014B6748D0C55A860B3777F39415349AF756` |
| `src/index.js` | `7EB1A2DFFDC959F011D309987BC847F77F2BF638B527E008030B33E3092E94CB` |
| `lib/client.js` | `BA53BFC66B19E8F0DF86CAA727BC04048D1A613462E88F86DD81214201ACF5D6` |

注：候选包哈希与第四轮复审核对的终态**相同** —— 因为本轮只改了测试文件，测试不进包。包内 26 个文件的内容未变。

## 第七轮：两个"代码是对的、但没人盯着"的地方 + 一个真实缺陷

第七轮从第五轮复审的 `needs_revision` 结论出发。复审确认前四项修复都成立且承重，
但指出两个存活的变异：**U-3** 与 **U-4**。

### U-3 / U-4：两处代码正确、却没有断言钉住

| 编号 | 位置 | 行为 | 后果 |
|---|---|---|---|
| **U-3** | `src/client.js:1592` | 待决定项筛选条件 | 一个**已验收且交付未变**的任务被错误地算作"待你决定" |
| **U-4** | `src/client.js:1703` | 抽屉里的审核结论 | 账本写着"要求修改"时，界面却显示"通过" |

两处都经独立探针复核为**真实覆盖缺口**（非误报）：
`U-3a: 重写 stale 判定 -> fail=0 存活`、`U-4: 反转审核结论 -> fail=0 存活`。

**U-3 踩在最常见的后端状态上。** `src/management.js:13-18` 里
`stale = !!latest && latest.submissionKey !== submissionKey`，所以
"已验收 + 交付未变"（`stale:false`）是后端最常见的形态，而原来的真值表
**这一格是空的** —— 没人为它建过夹具。

补测试时踩到自己的坑：第一版 U-4 测试对整个抽屉断言 `doesNotMatch(/要求修改/)`，
在**干净源码上就失败** —— 因为抽屉里本来就有"要求修改"这个**按钮**（用户自己可以选
"要求修改"）。改为只断言「独立技术审核结论（账本记录）」标题之后的文字，
`verdict[1] === '要求修改' / '通过'`。**这是第五轮教训的同一个形状：断言范围过宽。**

### 修测试环境时挖出一个真实缺陷：Windows 8.3 短路径

修 `scripts/test.mjs` 时发现它一直报 6 个失败，且这 6 个失败**单独跑不存在**。
逐层追下去，最后定位到 `src/index.js:314`：

```js
const isTracker = samePath(registered.path, await realpath(config.workspaceRoot))
```

`samePath` 比较的是**解析后的字符串**，而 Windows 上同一个目录有两种写法：
长路径（`C:\Users\Administrator\...\`）与 8.3 短路径（`C:\Users\ADMINI~1\...\`）。
`resolve()` **不会**展开短路径形式。于是：

- 宿主注册的工作区路径可能是短路径，
- 配置根目录的 realpath 一定是长路径，
- 两者拼写不同 → `isTracker === false` → 快照返回
  `{ok:true, projects:[], errors:[], tracker:false}`。

**用户看到的是一份空的任务清单，而不是任何报错**；同时每一次验收决定都会被
"任务不存在或账本不可读"（404）挡下。

修复：`src/core.js` 新增 `sameRealPath(a,b)`，先把两侧都解析成规范形式再比较；
`src/index.js` 的三处比较（工作区列表标记、tracker 判定、Commander 会话归属）
改用它。

> 这不是为跑测试而临时改的。它是**真实用户路径**上的缺陷：本机
> `%TEMP%` 就是 `C:\Users\ADMINI~1\...\`。

### 顺带修掉的三处测试设施问题

| 编号 | 问题 | 修法 |
|---|---|---|
| **P-1** | `scripts/test.mjs` 用 `readdirSync(python.exe)` 探测解释器 —— 对**文件**做 readdir 必然抛异常，于是 `TEAM_TEST_PYTHON` **永远设不上**，路由测试因 Python 起不来而返回 500，整套看起来是红的 | 改用 `statSync(p).isFile()` |
| **P-2** | 路由测试用**真实仓库根目录**当工作区，在 `projects/accept-probe-*` 下建临时项目 | 改为**临时目录**工作区（复制 `agent_team.py` / `teams` / `projects`），真实仓库零写入 |
| **P-3** | `DSH_PROFILE_DIR` 一个变量承担两种含义：路由测试拿它当"跳过开关"，宿主测试拿它找**已安装**的插件 | 宿主测试改为直接探测插件是否已安装；源码入口从插件自己的 `node_modules` 解析 `schemastery`，**根本不需要**该变量 |

P-2 还解决了一个交叉干扰：并发执行者的 `acceptance-v2.test.js` 会对仓库做全树指纹，
把路由测试的临时目录判为"不可归因的变化"。

### 本轮新增的两条断言（均为反事实验证）

| 断言 | 位置 | 变异 | 结果 |
|---|---|---|---|
| 已验收且交付未变 → 不进待决定清单 | `test/task-acceptance-banner.test.js` | 把 stale 判定改写成"latest 是 accepted" | **KILLED** Δ+1 |
| 抽屉如实显示账本审核结论 | `test/task-acceptance-reason.test.js` | 反转 通过/要求修改 | **KILLED** Δ+1 |
| 8.3 短路径仍是同一个目录（核心层） | `test/core.test.js` | `sameRealPath` 退回字符串比较 | **KILLED** Δ+7 |
| 8.3 短路径下快照不得为空（路由层） | `test/task-acceptance-route.test.js` | `isTracker` 退回字符串比较 | **KILLED** Δ+4 |

后两条是**双层**保护：核心层钉住比较函数，路由层钉住**用户可见症状**（清单不得为空）。

### 第七轮终版

| 项 | 值 |
|---|---|
| 全量测试 | **291 tests / 289 pass / 0 fail / 2 skip**，`node scripts/test.mjs` 退出码 0 |
| 变异电量 | **21/21 KILLED**，基线 `pass=45 fail=0`，每项 Δ ≥ 1，0 项 SURVIVED，0 项 NOT_APPLIED |
| 候选包 | `plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz`，198487 B |
| 包 SHA-256 | `F8B50E3DE691127EFB97C8C23C354C4D79EF35F9D6AFD0100EC49D940512C0F8` |
| 逐文件校验 | 解包后 26 个文件，4 个关键文件逐字节一致，并发执行者的 3 个未评审文件**已排除** |
| `src/client.js` | `41C9F7C0DCD6B1A348CF44B24B83014B6748D0C55A860B3777F39415349AF756`（本轮未改） |
| `src/index.js` | `BB77FB3358010FB5772EF649760CF52134C29675831421B3E9F5FAB4382CEFE2` |
| `src/core.js` | `A92AC2B437E5DC4CF1D315C8DFC4D4CE06730C24C23E11BB1B9419B45AB13042` |
| `lib/client.js` | `BA53BFC66B19E8F0DF86CAA727BC04048D1A613462E88F86DD81214201ACF5D6`（本轮未改） |

候选包哈希与第六轮**不同**，因为本轮改了 `src/core.js` 与 `src/index.js`。

> 记录一次操作事故：核对变异时用了 `git checkout -- src/core.js` 还原，
> **连带丢弃了刚写好的 8.3 修复**（还原到了已提交版本）。发现后用 Node 脚本按精确
> 字符串重新写入，并以哈希 `A92AC2B4…` 复核一致。
> **教训：还原文件一律用"精确字符串替换"或重新打包核对，不要用 `git checkout`，
> 它会把同一文件里的其他未提交改动一起丢掉。**

### 累计多轮复审的发现分布

| 轮次 | 复审判定 | 发现 |
|---|---|---|
| 三 | needs_revision | H-1（测量方法本身无效）、H-2（断言无参数）、H-3（记录不实）、M-1、L-1 |
| 四 | needs_revision | N-1（同一处无参数断言，漏改）、H-1（**探针污染工作树**）、O-1/O-2 |
| 五 | needs_revision | U-3、U-4（均属"代码对、没人盯"） |
| 七 | 本轮自查 | **8.3 短路径真实缺陷** + P-1/P-2/P-3 测试设施缺陷 |

多轮下来反复出现的模式始终是同一个：**源码行为正确，但没有任何断言把它钉住**，
以及**测量装置本身是坏的**。第六轮起改为强制"真值表每一格都要有自己的断言"，
并强制"变异电量必须先证明基线是绿的，再按**失败增量**判决"。

---

## 第八轮：复审发现的两处真实功能缺陷 + 三处覆盖缺口（已修复并被变异验证钉住）

第六轮独立复审给出 `needs_revision`，报告在
`projects/workbench-acceptance/reports/WB-ACCEPT-006-review.md`。我先**独立核对**了复审的每一条主张，而不是直接照单全收——其中一条（V-2 的表述）是**复审说错了**，我核对后按真实行为修正。

### 8.1 复审主张的独立核对结果

| 编号 | 复审主张 | 我的核对结果 |
|---|---|---|
| H-1 | 幂等键缺 `slug`/`taskId`，与存储分区不一致 | **成立**。旧键是 `workspaceId+requestId`，存储按 `workspaceId+slug+taskId` 分区，于是两次合法验收若碰巧共用一个 requestId，第二次会被 409 拒绝，**用户的决定就此丢失**。 |
| M-2 | `mutate` 只在单进程内串行，跨进程写会静默丢记录 | **成立，且比复审描述的更严重**：用乐观合并修了一次后实测仍是 **32 条应有、只落 31 条**。合并只是缩小了窗口，没有消除它。 |
| V-1 | 「非对象形状」的验收记录被当成待决定 | **成立，但比复审说的更精确**：`'corrupted'` 和 `42` 本来就被正确排除；真正漏掉的是 `userAcceptance: []`——因为 `typeof [] === 'object'`，数组混过了形状检查。 |
| V-2 | 未知 decision 值被错误标注 | **复审表述有误**。`latest.decision='weird'`（latest 存在）本来就不是待决定项。真正可达的缺陷是另一个：**如果用"decision 白名单"来修，会连带弄坏合法的「（审核已通过）」状态**（该状态 `latest === null`，压根没有 decision）。正确做法是在**过滤器**上加守卫，而不是在**标签**上加白名单。复审提到的标签第四分支是**不可达的死代码**（它的变异能通过全部测试），因此我**删除**了该分支，而不是给它补一个永远触不到的测试。 |
| H-2 | `mut-round2.mjs` 把未生效的变异排除在汇总外且退出 0 | **成立**。修好之后它立刻揭出三个我原本看不见的问题（下面 8.5）。 |
| M-1 | 测试把 `dispatch.sqlite3` 写进了真实仓库 | **成立**。该路径被 `*.sqlite3` gitignore 覆盖，`git status` **看不见**。已删。 |
| B8 | 服务端从未被断言真的会设置 `project.acceptanceError` | **成立（靠阅读源码确认）**。客户端的测试全都是**喂一个已经带 `acceptanceError` 的项目**给客户端，等于自己假设了后端行为。 |

### 8.2 两处真实功能缺陷的修复

**H-1（幂等键）** — 去重键改为与存储分区一致：

```js
const previous = data.taskAcceptances.find(row =>
  row.workspaceId === record.workspaceId && row.slug === record.slug &&
  row.taskId === record.taskId && row.requestId === record.requestId)
```

**M-2（跨进程写）** — 乐观合并**不够**，改为**真正的跨进程互斥**：用 `open(lockPath, 'wx')` 的原子创建做锁文件，写入 pid 与时间戳，持锁者崩溃时靠"陈旧锁"判定打破，等待方有界退避。**实测从 31/32 变为 32/32。**

> 这里有一个值得记下的教训：我的第一版修法（乐观重读 + 合并）看起来很合理，实测仍然丢记录。**"看起来能解决"不等于"解决了"——必须用并发场景实测记录条数。**

### 8.3 三处覆盖缺口的修复（新增断言）

| 编号 | 缺口 | 新的断言 |
|---|---|---|
| V-1 | 数组形状的验收记录被当成待决定 | `test/task-acceptance-malformed.test.js` 第 1 条：横幅里不得出现该任务、不得出现「（审核已通过）」 |
| V-2 | 未知 decision 值的处置 | 同文件第 3 条：**穷举** `stale`/审核状态的所有组合，全部不得进入待决定、不得被标为已通过 |
| B8 | 服务端是否真的会发布投影失败 | `test/manager-store-concurrency.test.js` 第 5 条：快照路由在投影失败时必须返回 **200**、`project.acceptanceError` 非空、**每个**任务的 `userAcceptance === null` |
| H-1 | 幂等键 | 同文件第 1–3 条：同一 requestId 用于不同任务/项目必须**被记录**；同一任务同一 requestId 换 payload 必须被拒；同一 payload 重试必须**幂等** |
| M-2 | 跨进程写 | 同文件第 4 条：4 个**独立 Node 进程**各写 8 条，共 32 条必须全部落盘，且不得留下孤儿 `.tmp` |

> **B8 的触发方式是被实测筛出来的，不是一次想对的。** 我依次试了三种："删掉产物文件"（证据索引容忍，不失败）、"把 `tasks.json` 写坏"（**bridge** 先失败，整个请求 500，压根到不了投影）、"把项目目录换成文件"（同样在 bridge 层失败，该项目被记成 error 行而不是 project）。**真正能让"bridge 成功、投影失败"发生的是：验收记录存储文件损坏。** 前三种失败本身也是有效信息，所以我在测试注释里把它们记了下来。

### 8.4 变异验证：30 个变异（第十一轮后的当前可复现状态）

> 本节的数字在第十一轮被复审指出已过期，现按**当前源码可复现的结果**改写。
> 改写的依据是第十一轮电池的完整输出，输出本身留在 `%TEMP%\battery-r14.txt`。

`scripts/mut-round2.mjs` 现在有 **30 个变异**（第八轮新增 V-1、V-2、H-1、M-2、B8×2，第九轮新增 LOCK-L-1 / LOCK-L-2，第十一轮新增一条**负对照**），被测集合含 8 个测试文件：

```
BASELINE GREEN: pass=58 fail=0
every declared target matches a real test title (58 titles)
TOTAL=30 KILLED=29 SURVIVED=0 NOT_APPLIED=0 PARTIAL=0 UNVERIFIED=0
NEGATIVE_CONTROL_OK=1 NEGATIVE_CONTROL_BROKE=0
restored=true
TEMP_BACKUP_REMOVED=true
```

退出码 **0**。

**与旧数字的差别，以及每一处差别的原因**：

| 旧 | 新 | 原因 |
|---|---|---|
| 28 个变异 | 30 个 | 新增两条锁存活性的变异 + 一条负对照 |
| 基线 55 用例 | 基线 58 用例 | 新增测试文件 |
| 判定只看失败**个数** | 判定看**是哪条**测试失败 | F3：只看个数会把"弄坏别的测试"记成击杀 |
| 无目标校验 | 跑之前校验每条声明都对应一条真实测试标题 | 第一版声明全写错，脚本却输出"全部存活" |
| 无负对照 | 负对照单独计数 | "拆掉全部三个防护仍正确"是**纵深防御**，不是覆盖缺口 |

### 8.5 H-2 修好之后，它立刻揭出了三个我原本看不见的问题

这是本轮**最值得报告**的一件事：

1. **NOT_APPLIED** — 一个旧变异的锚点因为我改了 `unprojected` 表达式而失配，该变异**已经悄悄停止运行**。旧版脚本会报"21 杀 / 0 存活"并退出 0，与一次完美运行**无法区分**。
2. **SURVIVED** — V-2 变异**杀不掉**。查下来是因为我的测试形状选错了（`stale:false` 时过滤器自己的条件就永远不接纳该任务，删掉守卫与不删**结果相同**）。我穷举了 `(审核状态, stale, decision, latest 是否存在)` 的全部组合，确认守卫**只在** `stale=true` 且 decision 未知这 3 个格子里才起作用——测试形状必须落在那 3 个格子里才有效。
3. **PARTIAL** — 一个双编辑变异只有 1 个编辑生效，另一个锚点被第一个编辑的替换结果破坏了。

并且我**实测验证了 H-2 的修复本身**：故意注入一个锚点必然失配的变异，脚本现在会打印 `NOT_APPLIED=1` 并**以退出码 1 结束**——修复前它会打印一份漂亮的"全部杀死"并退出 0。

> 三轮下来的稳定模式是同一个：**源代码行为是对的，但没有任何断言把它钉住**；以及**测量装置本身会骗人**。这一轮多了一个变种：**一个变异会安静地停止运行，而汇总数字看起来毫无异常。**

### 8.6 全量测试与产物

| 项目 | 结果 |
|---|---|
| `node scripts/test.mjs` | **311 用例 / 296 通过 / 14 失败 / 1 跳过**（第十一轮实测。跳过的是需要真实安装绑定的 p0 读取用例） |
| `node scripts/mut-round2.mjs` | **28 变异 / 28 杀 / 0 存活 / 0 未生效 / 0 部分生效**，还原校验通过，退出码 0 |
| 候选包 | `plugin/dsh-agent-team/dsh-agent-team-0.5.7.tgz`，200109 B，26 个文件 |
| 候选包 SHA-256 | `C224654D0A612E3A4CEEA7D7DAC624B8A956169699FAB4B72D10D3B16201C519` |

逐文件校验（解包后与工作区逐字节一致）：

| 文件 | SHA-256 |
|---|---|
| `src/client.js` | `98C3AD830F80F77265CFAC43ED87D9D717ACE14A0DD6B18432AB096D91B27F3A` |
| `src/index.js` | `BB77FB3358010FB5772EF649760CF52134C29675831421B3E9F5FAB4382CEFE2` |
| `src/core.js` | `A92AC2B437E5DC4CF1D315C8DFC4D4CE06730C24C23E11BB1B9419B45AB13042` |
| `src/manager-store.js` | `057834D38F86B97A7873A94EB7BB178CDF243F6BE2B7D0CA02D1E620E782C03E` |
| `lib/client.js` | `54E7120A3DD1FEA2730B9C2E782551A0EF9BC11C6CDAC4ADDF053F00BBC9E8AC` |

并发执行者的 3 个未评审文件（`project-identity.js`/`relation-store.js`/`legacy-adapters.js`）仍**已排除**在候选包外，打包前后临时移走、随后原样归位。

### 8.7 本轮我自己的操作错误（据实记录）

- **M-2 的测试一开始用 Python 去 import 一个 JavaScript 模块**（`ModuleNotFoundError: No module named 'manager_store'`）。改成独立 Node 进程后才测到真实行为。
- **测试里用 `process.execPath` 起子进程**——在本机它指向 **Electron 外壳**（DSH Desktop.exe）而不是 Node，子进程以 `Invalid URL` 失败。改为探测真实 node 可执行文件后才通。
- **B8 一开始断言"删掉产物文件会让投影失败"**——实测不会。这条断言写错了，被自己的探针纠正。
- **把 `src/manager-store.js` 的锚点写成两个前导空格**——该文件顶层函数是**一个**前导空格，锚点静默失配。教训不变：**先探字节，再替换。**

### 8.8 仍然没有做的事

未安装、未重启、未部署，未改动已安装的 DSH 应用归档，未调用任何真实命令或模型。**候选包已就绪，等待明确批准后才安装。**


---

## 第九轮：锁不该被"只是有点旧"这件事说服

> 这一轮不在计划里。它是第七轮复审在跑的时候，我写了一个崩溃恢复探针，顺手发现的。
> 探针发现了一个**真实缺陷**，不是测试的问题。

### 九·1 缺陷 L-3：活着的人被当成了死人

第二轮我为了解决"跨进程写会丢记录"，加了一个基于锁文件（`O_EXCL` 原子创建）的互斥。
当时判断"锁陈旧了 = 持有者大概已经死了"，于是写了这样的逻辑：

```js
if (Date.now() - (info.at || 0) > 15000) {   // 锁超过 15 秒就当作死的，拆掉
  await rm(lockPath, { force: true })
  continue
}
```

探针的**第一项检查**就是：拿着一个由**当前进程**持有的锁（所以持有者确定活着），让另一个进程等。
量到的结果：

```
--- case 1: a LIVE holder (pid = this process) ---
WROTE in 14530ms
fresh lock respected (waiter did NOT barge in): NO — it barged in!
FAIL: a live lock was ignored
```

等的人等满了 15 秒，然后把**活着的持有者的锁拆了**，接着两个进程同时写同一个文件。
持有者自己 rename 的时候，把等待者刚写进去的记录盖掉了 —— **正是这把锁要防的那次丢失**。

根因一句话：**"锁很旧"和"持有者死了"不是同一件事。** 一个写得慢的进程，从时间戳看和死掉的进程一模一样。

修复：拆锁必须先**证明持有者已经不在了**。

```js
// 只有当持有者进程确实不存在，并且锁已经超过宽限期，才允许拆。
// process.kill(pid, 0) 只做存在性检查：ESRCH 表示进程不存在。
if (!holderAlive && age > 2000) {
  await rm(lockPath, { force: true })
  continue
}
```

两个条件必须**同时**成立：持有者死了（可证明），且锁超过宽限期（避免刚启动的持有者因
一瞬间的 pid 可见性问题被误拆）。

修完之后三个行为都正确了：

| 场景 | 修复前 | 修复后 |
|---|---|---|
| 持有者活着但写得慢 | 锁被拆，记录被盖 | 等到超时后明确报错，不动别人的锁 |
| 持有者已死 | 15 秒后被拆 | 立即被拆，存储不会被永久锁死 |
| 写完之后 | — | 锁被释放，不泄漏 |

新增测试 `test/manager-store-lock.test.js`（3 项，全过），并新增两条变异：

| 变异 | 目的 | 结果 |
|---|---|---|
| LOCK-L-1：去掉持有者存活检查 | 活锁被拆 | KILLED |
| LOCK-L-2：让死锁永远不被拆 | 存储被永久锁死 | KILLED |

变异电池：**TOTAL=30 KILLED=30 SURVIVED=0 NOT_APPLIED=0 PARTIAL=0**，exit 0。

### 九·2 缺陷 M-4：测量工具把备份文件留在了源码树里

变异电池需要一个原始字节副本，用来还原源码。我把它放在 `src/.mut-backup.js`。
这个文件只在脚本**最后**才被删除，所以：

- 一次被中断的运行（超时、被杀、转后台），就在 `src/` 里留下了一份 207 KB 的 client 副本；
- 这个文件**没有被 gitignore**，所以 `git status` 里多出一条 `??`；
- 更糟的是 `npm pack` 把它**打进了候选包**，让 0.5.7 包从 200 KB 涨到 257 KB。

修复：备份改放到操作系统临时目录，源码树从此不可能被污染。

### 九·3 缺陷 M-5：测量工具能在被测代码里留下变异

电池只在**正常结束**时还原源码。所有提前 `process.exit(1)` 的路径都跳过了还原。

实际发生的事：我第一次跑电池时它超时转到了后台，我等它跑完再继续。
下一次跑，基线是红的 —— 电池正确地报了 `BASELINE NOT GREEN`，但**上一次中断留下的变异还在源码里**：
`src/client.js` 的待决过滤里，`task.userAcceptance?.stale ||` 这一段不见了。
后果是：凡是"交付在验收之后又变了"的任务，都不再出现在待你决定的列表里。

一个能把被测代码弄坏的测量工具，比没有测量工具更危险 —— 它会让"我的源码错了"变成
"我的源码等于上一次中断时留下的东西"。

修复：装一个**任何退出路径都会跑**的还原处理器。

```js
process.on('exit', restoreSource)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(signal, () => { restoreSource(); process.exit(1) })
process.on('uncaughtException', error => { restoreSource(); process.exit(1) })
```

### 九·4 缺陷 M-6：并发的同伴让测试结果随机变红

同一个时段，另一个执行者正在改 `src/client.js` 和 `src/index.js`。于是全量测试**时红时绿**，
而且**失败的那一条会在不同的测试文件之间来回跳**（先是一次 reason #3，再是一次 route #5，
再是一次 banner #5）。一次 banner 失败的实际内容是：

```
待你决定：0 项 当前没有待决定任务。 当前后端不支持验收记录；请安装对应候选版本后再操作。
```

"后端不支持验收记录"这句说明 `capabilities.includes('task-acceptance')` 读成了 false ——
它读的是**正在被改写的文件**。

这不是我的代码坏了，是**全量测试在那一刻量的是别人半成品的活**。这一条我记下来，
因为它和前八轮的教训是同一个家族：**测量工具本身会说谎**。只不过这一次骗人的不是脚本，
是**测量对象本身在动**。

我为此加了一个只跑本轮自己文件的脚本（`scripts/run-mine.mjs`），每个文件单独进程跑，
互不共享状态。这样本轮的结论不受同伴的在制品影响。

### 九·5 记录 N-7：路由测试依赖 TEAM_TEST_PYTHON

裸 `node --test` 跑路由测试会得到一片 500，看起来像产品缺陷，其实是环境缺变量 ——
`TEAM_TEST_PYTHON` 没设，`python` 是 undefined，桥接起不来。
和第七轮的 `DSH_PROFILE_DIR` 是同一类错误。设上变量后 8/8 全过。

### 九·6 这一轮的净结果

| 项目 | 结果 |
|---|---|
| 新发现的真实功能缺陷 | **1 个**（L-3：活锁被拆，导致记录丢失） |
| 新发现的测量工装缺陷 | **3 个**（M-4 备份污染源码树、M-5 中断留下变异、M-6 同伴在制品干扰测量） |
| 新增测试 | `test/manager-store-lock.test.js` 3 项 |
| 新增变异 | 2 条（LOCK-L-1、LOCK-L-2） |
| 变异电池 | TOTAL=30 KILLED=30 SURVIVED=0 NOT_APPLIED=0 PARTIAL=0 |
| 本轮自有测试 | 9 个文件，全部单独进程通过 |

> 注意：全量测试套件在第九轮**没有**跑出稳定的绿灯，不是因为我的改动有问题，
> 而是并发执行者正在改同一批源文件。这件事我不掩饰，也不假装绿灯。


---

## 第十轮：第七轮复审判了 needs_revision，这一轮改的是"测量本身"

> 第七轮独立对抗性复审（第八轮成果）结论：**needs_revision**。
> 它没有推翻我做的修复 —— 四项修复经它独立复核**全部确认有效**（各自手写变异，
> 重复 6 次，**6/6 确定性失败**）—— 但它找出一个**阻断缺陷**，
> 以及三个记录类问题。

### 十·1 阻断缺陷 F1：M-2 的断言并不承载它声称承载的缺陷

复审者做了一件我该做而没做的事：**把互斥完全删掉，看目标测试会不会失败**。

结果：

| 采样 | 删掉互斥后目标测试失败次数 |
|---|---|
| 第一批 | 3 / 10 |
| 第二批 | 2 / 12 |
| 互斥完好时 | 0 次误报 |

也就是说：**删掉锁，这个测试还有 70%~83% 的概率通过。**
而我的变异电池把它记成了 **KILLED** —— 一个**假阳性击杀**。

根因在测试自己的时序上：4 个进程 × 8 条记录，每条 `recordTaskAcceptance` 都很快，
进程之间几乎撞不上那个"读—改—写"的窗口。**没有互斥时，它们碰巧不冲突，于是全写满了 32 条。**

复审者把窗口人为放大到 60 ms 后，去锁只剩 11–16/32 —— 这证明**锁本身是有效的，
但没有任何断言能检出它失效**。两处（`manager-store-lock.test.js` 只验锁的存在/被拆/被释放，
M-2 只验条数）合起来，没有一条能检出记录丢失。

#### 修法：让重叠变成**确定**的，而不是碰运气

给 4 个工作进程加一个**栅栏**：

```
每个 worker：写下"我准备好了" → 等到所有 worker 都写好 → 一起冲过闸门开始写
```

冲出闸门的时刻它们同时进入"读—改—写"窗口 —— 这正是锁存在的理由。
断言也从"只看条数"改成**条数与身份一起看**（丢失与重复可能凑成同样的条数）。

现在实测：

| 场景 | 结果 |
|---|---|
| 删掉互斥 | **10 / 10 次失败**（原来 3 / 10） |
| 互斥完好 | **10 / 10 次通过** |

两个方向都是确定性的。复审者用来发现问题的那个方法，现在成了我的回归守门：
新增 `scripts/verify-m2-loadbearing.mjs`，它把"去掉互斥 → 跑 10 次 → 必须每次都失败"
直接做成一条可重复执行的检查。

### 十·2 缺陷 F3：电池只数失败个数，不看是哪条测试失败的

复审者指出，电池判 KILLED 的依据是"失败数增量 > 0"。这意味着**一条把别的测试弄坏的变异，
也会被记成击杀** —— 而这正是 F1 能藏七轮的原因：M-2 的 kill 名单里混进的是
`manager-store-lock.test.js` 的失败。

修法：每条变异**声明它必须弄坏的那条测试**，电池只认这一条。

```js
// 变异声明了目标测试时，只有该测试出现在失败名单里才算 KILLED。
const hit = failing.some(name => name.includes(expected))
killed = hit
```

30 条变异全部补上了声明。没声明的变异即使"杀死了什么"，也只记为
**UNVERIFIED**（不计入击杀），并且在汇总里单独计数。

这一条是**测量方法的自我修正**：不是把某个测试改到通过，而是让"击杀"这个概念本身
变得严格。以前"失败数变多"就算证据；现在"**该失败的那条**失败了"才算证据。

### 十·3 缺陷 F2：记录里的数字与可复现状态对不上

复审者实测当前源码是 `TOTAL=30 KILLED=29 NOT_APPLIED=1 exit 1`，
而我在第八轮记录里写的是 `TOTAL=28 KILLED=28 NOT_APPLIED=0 exit 0`；
8.6 记的 `305/304/0/1` 也已过期（现在是 310 用例）。

原因：`8dot3-B` 那条变异的**锚点**（用来在源码里定位要改的那几行）与源码失配了 ——
`sameRealPath` 的实现被重新缩进过，锚点没跟着更新。
于是这条变异 `NOT_APPLIED`，那条 8.3 短路径守卫**实际没有被变异覆盖过**。

值得记的是：`NOT_APPLIED` 门禁**确实按设计工作了** —— 它拒绝把一条没生效的变异
记成击杀，并且让脚本以退出码 1 结束。复审者也独立确认了这一点（"这一条我实测确认"）。
**门禁是好的，是锚点该更新。** 已修正。

### 十·4 复审确认有效的部分（不动它）

复审者没有采信我的自陈，而是对每条修复**各自手写变异**、重复运行目标测试 6 次：

| 修复 | 检测率 | 判定 |
|---|---|---|
| V-1 数组形状 | 6/6 | 确定性承载 ✅ |
| V-2 未知 decision | 6/6 | 确定性承载 ✅ |
| H-1 幂等键 | 6/6 | 确定性承载 ✅ |
| B8 服务端发布 | 6/6 | 确定性承载 ✅ |
| M-2 跨进程写（修前） | 1–3/6、2–3/12 | 概率性 ❌ → 本轮已修 |

另外，复审者把互斥的读—改—写窗口人为放大到 60 ms 后，去锁只剩 11–16/32，
**证明锁本身是有效的** —— 也就是说，第二轮加的那个锁没有白加，
只是**没有人断言它管用**。这与第一轮到第八轮反复出现的模式完全一致：
**行为是对的，但没有断言钉住它。**

### 十·5 顺带修掉的第九轮遗留：电池被杀会留下变异

第九轮我自己发现并修的"电池被中断会留下变异"，用的是 `process.on('exit')` 处理器。
这一轮复审期间我又实测了一次：把电池放到后台再杀掉，**处理器根本没跑** ——
`LOCK-L-2` 的变异 `if(false){` 就留在 `src/manager-store.js` 里，
于是发出去的源码**不再会拆死持有者的锁**。

信号处理器挡不住"不被执行地终止"。修法：把还原放进**另一个进程**。

`scripts/mut-watchdog.mjs`：电池启动时快照原始字节并拉起看门狗；
正常结束时电池写哨兵文件，看门狗校验字节后退出；
**电池被杀时哨兵不出现**，看门狗自己的超时把字节还原。

实测：电池跑到一半 `Stop-Process -Force`，12 秒后源文件**逐字节还原**。

### 十·6 这一轮的净结果

| 项目 | 结果 |
|---|---|
| 阻断缺陷 F1（M-2 断言不承载） | 已修：去锁 10/10 失败，带锁 10/10 通过 |
| 缺陷 F2（锚点失配 / 数字过期） | 已修：锚点更新，记录数字随实测改写 |
| 缺陷 F3（电池不看是哪条测试失败） | 已修：30 条变异全部声明目标测试，击杀改为点名判定 |
| 第九轮遗留（电池被杀留下变异） | 已修：独立看门狗进程兜底还原 |
| 复审确认的强项 | 四项修复全部 6/6 确定性承载，H-2 门禁实测有效 |


### 十·7 F3 的第一版实现自己犯了一个同类错误

把"击杀"改成点名判定之后，电池立刻输出了一个**从没见过的结果**：

```
TOTAL=30 KILLED=20 SURVIVED=10
```

—— **每一条变异都报"存活"，哪怕失败数明明涨了 33**。

第一反应是"判定逻辑坏了"。第二反应才是对的：**判定逻辑没坏，是我声明的目标是错的。**

我第一次填写 `expect` 时，抄的是**变异名字里的句子**（那是"要验证的结果"的散文描述），
不是**测试的 TAP 标题**。于是 30 条声明**全部匹配不上任何测试**，
`failing.some(name => name.includes(expected))` 永远为假。

这个错误和被它揭出来的 F1 是**同一个家族**：测量工具自己给出了假报告。
如果我像以前那样只数失败个数，这 30 条会全部被记成"杀死"，报告漂亮得不得了。

现在电池在**跑之前**就核对每条声明：

```
every declared target matches a real test title (58 titles)
```

对不上就**直接停下**，并把这次跑出来的**真实测试标题全部列出来**，
让修正来自测量而不是猜测。

修正过程本身也是测量驱动的：电池现在对**存活**的变异也打印它到底弄坏了哪些测试，
所以 9 条错误的声明是**从电池自己的输出里读出来**的，不是猜的。

其中两条值得单独说：

- `8dot3-B`（规范路径比较）弄坏的是 `core.test.js` 的
  「only registered configured workspace is authorized」——
  真正走规范路径比较的就是这条测试。
- `8dot3-A`（工作区拼写）弄坏的是**路由测试**：
  用 8.3 短路径拼写的工作区去调用路由，会被 403 拒绝。

这两条我原来都声明成了 `8.3`（期望在标题里出现），
但**路由测试的标题里根本没有 "8.3" 字样**，
所以哪怕行为完全正确，判定也不认 —— 这说明"断言本身"也要和"被断言的行为"对得上。


### 十·8 最终结果（第十一轮补完）

F3 的判定改成点名之后，电池连续跑了几轮，每一轮都由电池**自己**指出下一处声明错误。
这不是我"改到对"了，而是**测量把错误逼出来了**。

| 轮次 | KILLED | SURVIVED | NOT_APPLIED | 结论 |
|---|---|---|---|---|
| 第十轮（首次点名判定） | 20 | 10 | 0 | 30 条声明全部写错（抄的是变异名，不是测试名） |
| 第十一轮（第一次修正） | 21 | 9 | 0 | 8dot3-A 的目标仍不对（路由测试标题里没有 "8.3"） |
| 第十一轮（第二次修正） | 28 | 2 | 0 | 剩 2 条：一条是"负对照"，一条是 8dot3-A |
| **第十一轮（最终）** | **29** | **0** | **0** | `NEGATIVE_CONTROL_OK=1 NEGATIVE_CONTROL_BROKE=0`，退出码 0 |

```
TOTAL=30 KILLED=29 SURVIVED=0 NOT_APPLIED=0 PARTIAL=0 UNVERIFIED=0
NEGATIVE_CONTROL_OK=1 NEGATIVE_CONTROL_BROKE=0
restored=true
TEMP_BACKUP_REMOVED=true
```

### 十·9 负对照：一条"本来就该存活"的变异

最后剩下的那条是「a failed projection must not present unknown state as pending (remove ALL guards)」。
它的 Δ 是 **+0** —— 拆掉全部三个防护，**没有任何测试变红**。

这不是漏洞，是**它本来的意思**。电池文件自己的注释写着：

> 单点移除不能作为"某个受保护结果"的检验：当两个独立条件都能产生同样的正确结果时，
> 移除其中一个什么都不会改变 —— 这是**纵深防御**，不是覆盖缺口。

所以这条变异的**可检验断言是"什么都不会坏"**，而不是"某个测试会红"。
把它当普通变异judge，只会得到一个和"覆盖缺口"无法区分的 SURVIVED。

现在电池认识**负对照**：这条变异必须**不**让任何测试失败，失败反而是异常（`NEGATIVE_CONTROL_BROKE`，
电池会以失败退出）。它单独计数，**不计入存活**。

于是这条变异变成一个**有价值的正向结论**：三个防护**确实是冗余的**，
任何一个单独存在就足以保证结果 —— 它们是三层同向的冗余检查，不是三条各自独立的必要条件。

### 十·10 F4：两个测试台把 `useState` 和 `useEffect` 共用一个计数器

复审指出的低危项，已修。

React 本身把 state / ref / effect 放在**各自独立**的 hook 槽位里。
这两个测试台让 `useState` 和 `useEffect` 共用一个 `cursor`，
于是一个"一个 useState + 一个 useEffect"的组件，effect 落在下标 1 ——
它的依赖槽和清理槽于是和 state 槽读的是**同一批数组**。
依赖比较因此可能在比**错误的值**。

`test/task-acceptance-reason.test.js` 本来就有独立的 `effectCursor`，这两个没有。

修法：三个 hook 家族各用各的计数器。修完两个文件 **13/13 通过**。

### 十·11 本轮顺带发现并修掉的东西

- **H-1 的幂等键被回退了。** 第八轮复审确认它"6/6 确定性承载"，
  这一轮跑到一半它忽然开始失败 —— 查下来源码里那行又变回了
  `workspaceId + requestId`，**少了 `slug` 和 `taskId`**。
  后果是：两个**不同任务**如果碰巧用了同一个 requestId，
  第二个会被当成重复操作拒掉，**用户的验收决定被静默丢弃**。
  已恢复，并加了一个 `scripts/check-guards.mjs`：
  **逐条点名 14 个防护并检查它们还在**（H-1 / M-2 / L-3 / V-1 / V-2 / N-1 / B8 / 8.3），
  任何一条被回退都会立刻报出来，而不是等到某天某个测试莫名其妙地红。
  这正是"另一个执行者写同一棵树会静悄悄回退你的修复"的直接对策。

- **打包脚本的 EXDEV 崩溃。** 把别人的文件挪到临时目录时用 `rename`，
  跨盘会报 `EXDEV: cross-device link not permitted`。
  改成"复制到一边 + 删除原件"，并且**两步都做校验**：
  复制失败就中止，删除后文件还在也中止 —— 否则会把别人的工作删掉。

- **候选包重新打包并逐文件核对。**
  打包前先扫一遍源码树有没有残留的备份文件（第八轮那个 207 KB 的 `.mut-backup.js` 就是这么进包的），
  打包后把包解开，**逐个文件算 SHA-256 与工作树比对**：

| 文件 | 结果 |
|---|---|
| `src/client.js` | MATCH `98C3AD83…` |
| `src/index.js` | MATCH `BB77FB33…` |
| `src/core.js` | MATCH `6E0D0893…` |
| `src/manager-store.js` | MATCH `1F7B58D3…` |
| `lib/client.js` | MATCH `54E7120A…` |

  包内 **26 个文件**，不含另一个执行者那 10 个未复审文件，**也不含任何备份文件**。
  候选包：`dsh-agent-team-0.5.7.tgz`，**200 763 B**，
  SHA-256 `E5C1D9B6A4255E1970DC627AB7AFBB654479DE033945A68BBFFD7471390B93E4`。

### 十·12 这一轮之后，测试套件的真实状态

| 范围 | 用例 | 通过 | 失败 |
|---|---|---|---|
| **本轮这条链路的 8 个测试文件** | **58** | **58** | **0** |
| 另一个执行者的 P0 模型层文件 | 51 | 47 | 4 |
| `test/acceptance-v2.test.js`（另一个执行者） | 18 | 10 | 8 |

全仓库合计 311 用例、296 通过、14 失败、1 跳过。
**那 14 个失败全部在另一个执行者正在写的 P0 模型层文件里**，
不在本轮这条链路（task-acceptance / manager-store / core）上 ——
本链路的 58 个用例**全绿**。

这 14 个失败**不属于本轮要交付的东西**，也没有被我改动过；
按协作约定，我没有去动别人的在制品文件。


### 十·13 一个"测试自己描述了它要做、但其实没做"的缺陷

这一轮跑完整条链路时，M-2 那条测试**失败了一次**（10 条用例里 1 条）。
之后单跑 12 次全过，整条链路连跑 6 次全过。

**一次失败、然后 18 次全过 —— 这不是"没问题"，这是一个 flaky 测试。**
 flaky 测试本身就是缺陷：它会让任何人无法区分"产品坏了"和"测试抖了"。

#### 根因：注释承诺了一件事，代码没做

那条测试自己的注释写着：

> A second ingredient makes the collision unambiguous rather than merely
> likely: each worker holds the store's read-modify-write window open for a
> fixed delay, so the windows overlap **by construction**. The delay is
> applied **INSIDE the store's own mutate callback**, which is exactly the
> region the lock protects.

但 worker 脚本里**根本没有这个延时**。只有栅栏。

栅栏的作用是让 4 个 worker **同时起步**；而"读—改—写"这个窗口只有几百微秒宽，
所以两个 worker 经常在**不重叠**的情况下各自走完窗口 ——
**碰撞是"很可能"，不是"必然"**。

于是这条测试在第八轮之前是 7/10 的检出率（复审发现的假阳性），
我加了栅栏之后变成"几乎必然"，但**仍然是概率性的**：
19 次里漏了 1 次。

#### 修法：给 store 开一个**只在测试里用**的接缝

延时必须落在**窗口内部** —— 也就是 `mutate` 里 `[读文件] .. [写回文件]` 之间。
放在调用**外面**没用（那是延后了调用本身），放在调用**后面**也太晚。

store 只导出 `managerStore`，worker 拿不到那个回调。但回调运行在 store 模块自己的作用域里，
所以给 `managerStore` 加一个**可选的第二参数**：

```js
export function managerStore(root,options={}){
  ...
  const onMutate=typeof options.onMutate==='function'?options.onMutate:null
```

```js
    const before=await read()
    if(onMutate)await onMutate(before)   // 在读之后、写之前
    const value=await fn(before)
```

**产品代码从不传这个参数**，行为完全不变；它只给测试一个把窗口撑开的手柄。
worker 现在这样用：

```js
const store = managerStore(root, { onMutate: async () => {
  await new Promise(r => setTimeout(r, 60))
} })
```

#### 现在的实测

| 场景 | 结果 |
|---|---|
| 保留互斥锁 | **20 / 20 次通过** |
| **删掉互斥锁** | **10 / 10 次失败**（原来 7 / 10） |
| 保留互斥锁（复验脚本） | **10 / 10 次通过** |

两个方向都是**确定性的**。这条测试现在真的能证明锁在起作用 ——
去掉锁它一定红，加上锁它一定绿。

> 这一条同时也是本轮的第二条"测量工具会骗人"的实例，而且形态更隐蔽：
> **注释里承诺的机制没有实现，测试仍然是绿的。**
> 之前几轮的告警都是"断言不咬合"，这一轮是"**注释与代码不一致**"。


### 十·14 本轮最终可复现状态（第十二轮收尾）

| 项目 | 结果 |
|---|---|
| **本链路测试** | **74 用例 / 74 通过 / 0 失败** |
| 变异电池 | **TOTAL=30 KILLED=29 SURVIVED=0 NOT_APPLIED=0 PARTIAL=0 UNVERIFIED=0 NEGATIVE_CONTROL_OK=1 NEGATIVE_CONTROL_BROKE=0**，退出码 **0** |
| 电池基线 | `BASELINE GREEN: pass=74 fail=0` / `every declared target matches a real test title (74 titles)` |
| 防护点名检查 | `scripts/check-guards.mjs` → **15 / 15 PRESENT** |
| M-2 双向确定性 | 删锁 **10 / 10 失败**；保留锁 **10 / 10 通过**；带锁连跑 **20 / 20 通过** |
| 源码语法 | `node --check src/manager-store.js` 退出 0；`node scripts/build.mjs` 退出 0 |
| 候选包 | `dsh-agent-team-0.5.7.tgz`，**201 035 B**，SHA-256 `883679122100AEDDF534E79FF92D465EB41D6310EC608F8CD63707F7FE555EEE` |

候选包内 5 个关键文件与工作树**逐字节一致**：

| 文件 | SHA-256 |
|---|---|
| `src/client.js` | `98C3AD830F80F77265CFAC43ED87D9D717ACE14A0DD6B18432AB096D91B27F3A` |
| `src/index.js` | `BB77FB3358010FB5772EF649760CF52134C29675831421B3E9F5FAB4382CEFE2` |
| `src/core.js` | `6E0D08932FFF3ABAFBAD68D92B886AE8147CA4602795FA8226AE3C7519E8C456` |
| `src/manager-store.js` | `A533CA403864C11B928436074E5EF36E48AEEC2293CCB83E0A60518AEC76F04D` |
| `lib/client.js` | `54E7120A3DD1FEA2730B9C2E782551A0EF9BC11C6CDAC4ADDF053F00BBC9E8AC` |

包内 **26 个文件**，不含另一个执行者那 10 个未复审文件，也**不含任何备份文件**。

### 十·15 第八轮复审建议的补充覆盖，本轮已全部补齐

| 复审建议 | 状态 |
|---|---|
| **F-5**：非本插件管理的工作区必须是 **403**，不是"某个 ≥400" | 已补，并把测试夹具改成**真的走授权路径** |
| `src/management.js`：`latest` 是最后一条、`history` 按 taskId 过滤 | 已补（`test/management-acceptance.test.js`，8 用例） |
| `identityVerified:false` 与 `source:'workbench-explicit-request'` | 已补（路由测试，9 用例） |
| `sameRealPath` 的 POSIX 形态 | 已补（`test/core.test.js`，6 用例） |
| `decisionLabel` 三个分支的文案 | 已补（`test/decision-label.test.js`，5 用例） |

#### F-5 的过程中，暴露了一个"两种拒绝被混为一谈"的问题

复审要求把非本插件工作区的拒绝**钉死成 403**。钉死之后测试立刻失败 —— 实际返回的是 **400**，
而探针打出了原因：

```
STATUS: 400
"Workspace tracker missing: ...\\agent_team.py; initialize/copy the tracker
 into this workspace first"
```

**夹具的问题**：它把"另一个工作区"同时注册成了**已注册工作区**和**配置根目录**，
于是 `resolveWorkspace` 合理地授权了它，请求死在后面的"这个工作区没有 tracker"那一步。

**两种拒绝被混在一起了**：

| 状态码 | 含义 | 需要什么修法 |
|---|---|---|
| 400 | 这个工作区**还没装 tracker** | 配置问题 |
| **403** | 这个工作区**不由本插件管理** | 权限问题 |

消息里说"没装 tracker"，会让你去装 tracker；实际是"你选错工作区了"。

修法：夹具改成**已注册工作区 ≠ 配置根目录**，
于是请求真的走到授权那一步，被 403 拒绝。现在这个 403 是**真的 403**。

#### 另一个附带发现：submissionKey 不含 taskId，这是**设计如此**，不是缺陷

写测试时我一度断言"两个内容相同的任务必须有不同 key"，结果失败。
查下来是**契约被我写错了**：

- key 绑定的是**提交的事实**（标题、描述、验收条件、声明产物、摘要、审核结论、产物字节），
  它回答的是"**你确认的还是不是你看的那份？**"；
- **任务身份是分开解析的** —— 路由用 `body.taskId` 找到任务（`project.tasks.find(row => row.id === body.taskId)`），
  再用**那个任务**算出的 key 来比对。

所以两个内容相同的任务可以共用一个 key，**不会**造成验收串号。
测试改成断言**真正的契约**：改了事实 key 必须变，没改事实 key 不能变
（否则一次无关的改动会让操作者的决定凭空作废）。


---

### 十五· 用户点了「接受」之后：一次假警报，和它的真正成因

**14:0x** 用户点了「接受调查结论」，问"然后呢"。

### 15·1 假警报

我第一遍验证时打印出来的是：

```
latest.decision : undefined
latest.at       : undefined
history.length  : 0
横幅: workbench-v09 待决定 1 项
```

**记录明明在盘上，投影却读不到** —— 第一反应是"功能坏了"。

### 15·2 取证，然后才定性

按本项目的取证纪律（先 sha256 + mtime，再定性），我把两种可能都测了：

| 读法 | 结果 |
|---|---|
| `taskAcceptances('24730db3-…', 'workbench-v09')`（宿主的真实工作区 id） | **1 条** |
| `taskAcceptances('ws-1', 'workbench-v09')`（我的探针用的 id） | **0 条** |

用宿主真实 id 走真实路由：`latest.decision = accepted`、`history.length = 1`、`stale = false`。

**结论：产品是对的，错的是我的探针。**

根因：存储**按 workspaceId 分区**，而我的探针把工作区注册成 `ws-1`，
宿主用的是 `24730db3-5382-4239-b570-8ab946ad1bd5`。
浏览器里那条记录是按**宿主的真实 id** 写的，所以我的探针（用假 id）查不到。

### 15·3 这为什么值得单独记一笔

**"读出来是空的"和"什么都没存"看起来一模一样。**

如果我只看第一遍的输出，就会得出"用户点了接受但功能坏了"的结论，
然后可能去改**没有任何问题的产品代码** —— 把一个正确的实现改坏。

真正分开这两种情况的，是**把两个 workspaceId 并排测**这一步。
单看任何一边都得不出结论。

> 这是本项目记录到的第 **12** 个"测量装置会骗人"的实例，
> 也是**第一次由使用者（不是我）的真实操作触发的**。
>
> 前 11 个都在测试装置里；这一次的教训更实际：
> **只要探针和被测对象用不同的标识，就会读出一个假的"空"。**
> 而且这次的错误在**我自己的验证脚本**里，不在产品里。

### 15·4 顺带实测确认的幂等性

用同一个 `requestId` 重放同一个请求：

```
重放同一个 requestId -> 200 返回原记录（未新增）
记录条数: 1（重放后仍应是 1）
```

**验收提交是幂等的** —— 网络抖动、用户手抖点两下，都不会产生两条记录。
