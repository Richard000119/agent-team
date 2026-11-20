# V07-CMD-002 处理记录展示命令结局与 Agent 模型路线（实施说明）

- 任务：V07-CMD-002「处理记录展示命令结局与 Agent 模型路线」
- 团队 / 角色：engineering / developer
- assignee：`V07-CMD-002-developer-lane2`
- 车道：前端实现（只消费 V07-CMD-001 已复审通过的后端，不改服务端）
- 工作目录：`D:\技术研发部\agent-team\plugin\dsh-agent-team`
- 证据：`artifacts/V07-CMD-002-tests-utf8.txt`（原文输出）

## 0. 交付摘要

| 项 | 结果 |
| --- | --- |
| 允许改动的文件 | `src/client.js`、`lib/client.js`（构建产物）、新增 `test/command-outcome-client.test.js` |
| `git diff --numstat` | `src/client.js` +190/−5；`lib/client.js` +190/−5（两者等量，构建生成） |
| 服务端文件 | 零改动（`src/index.js`、`src/command-outcome.js`、`src/evidence-index.js`、`src/management.js`、`src/overview.js`、`src/core.js`、`package.json`、`scripts/build.mjs`、`cordis.patch.yml`、`README.md` 均未触碰） |
| 既有测试断言改动 | **0 行**（`git diff --numstat -- plugin/dsh-agent-team/test` 为空） |
| `node --check src\client.js` | exit 0 |
| `node scripts\build.mjs` | exit 0（`Built dsh-agent-team client`，src 最终定稿后执行一次；证据采集时未再运行） |
| 新增测试 | 9 pass / 0 fail / 0 skip，exit 0 |
| 全量 `node --test test\*.test.js` | **146 pass / 0 fail / 0 skip**，exit 0（既有基线 137 + 本任务 9） |
| 构建一致性 | 只读探针在内存中重建期望产物并比对：`byte-equal: true`；src 196545 B（sha256 `0bbb662b…`）/ lib 196651 B（sha256 `93764dff…`） |

## 1. 消费的后端契约（按源码确认，不照抄任务描述）

真实字段来自 `src/command-outcome.js` 的 `describe()`（:565-601）与 `src/index.js` 的 `commandOutcome()`（:163-189）。任务描述中的 `status`、`reasonKind`、`claimedAt` 是简写，**实际字段名不同**，客户端按真实字段消费：

| 任务描述 | 真实字段 | 说明 |
| --- | --- | --- |
| `status` | `resolved.outcome` | `succeeded` / `interrupted` / `failed` / `truncated` / `unknown`；`deriveOutcome()` 的下限是 `unknown`，不会返回 `pending` |
| `reasonKind` | `resolved.evidence.reasonKind` | 仅 `turn/end` 结算后才有；未结算为 `null` |
| `claimedAt` | `resolved.times.claimedAt` | `times` 还含 `registeredAt` / `deliveredAt` / `settledAt` |
| 原因码 | `resolved.reason` | 未结算时是 `awaiting-claim` / `delivered-not-claimed` / `claim-timeout` / `claimed-without-terminal-event` / `subscription-unavailable`；结算后是 turn/end 的 reason kind |
| — | `resolved.turn` / `resolved.basis` / `resolved.state` / `resolved.reasonMapped` | 证据链 |
| — | `subscription.{available,mechanism,reason}` | 顶层；`available === false` 时必须显式提示 |
| — | `commands[].{commandId,requestId,commandStatus,ledgerOutcome,resolved}` | 账本行与结局并列 |
| — | `records[]`（`describe()` 数组） | 可选兜底（覆盖超出账本切片的记录） |
| — | `stats.{sessionEvents,claimedEvents,applied,ignoredBy}` | 归因可见性 |

请求为只读 `POST /api/agent-team {action:'command-outcome', workspaceId, limit:100}`。`limit` 是后端已允许的可选字段（`src/index.js:164` 夹在 1..100）；客户端不发送 `commandId`、不发送账本写入字段，也不复用 `management-dispatch`。

## 2. UI 改动点（`src/client.js`）

1. **结局常量与合并器（模块级）**
   - `OUTCOME_BADGES`（:62）：六个枚举的文案 + CSS 类；
   - `OUTCOME_REASON_TEXT`（:72）：后端 reason 码与 turn/end reason kind 的中文解释；
   - `mergeCommandOutcomes()`（:92）：把一次或多次只读响应折叠为 `byCommandId` / `byRequestId` 两张表，并保留 `subscription` / `stats` / `errors`。`commands[].resolved` 优先，`records[]` 只补充、不覆盖。
2. **处理记录页每条 Command 的展示（`commandRecord`，:430）**
   - 标题行右侧新增「运行时观测 + 结局徽章」（`data-outcome` 属性便于核验）；
   - 保留原投递状态文案 `accepted = 已接收（不代表完成）`、接收回执、错误；
   - 新增 `账本口径：Outcome 未核实（unverified） · <账本 note>`（原 `Outcome：未核实` 语义保留，明确标注来源）；
   - 新增 `运行时观测：原因：<code> · <解释>`；
   - 新增 `证据：turn=… · reasonKind=… · claimedAt=… · settledAt=… · 记录状态=…`，缺失一律写「未观测」。
3. **事项详情里的命令区块**：同页 `managementForm()` 复用 `commandRecord`，因此决策中心里同一 Decision 的命令区块自动获得相同徽章与证据（测试 7 覆盖）。
4. **记录区顶部说明（:555-563）**
   - 既有说明句追加「账本口径（unverified）与运行时观测是两件事」；
   - `subscription.available === false` → 警告条：`结局归因不可用：<reason>。运行时结局只能停在“未验证”，这不代表命令没有执行；账本口径仍是“未核实”。`；
   - 全部读取失败 → 错误条：`结局读取失败：<message>。下列 Command 只显示账本口径与投递状态，不推断成功或完成。`；
   - 部分工作区失败 → 错误条：`部分工作区结局读取失败：<message>。已读取的结局照常显示，失败部分不推断成功或完成。`；
   - 成功读取（含部分成功）→ 一行统计（读取时间 / 会话事件 / 领取事件 / 归因命中）+「账本未核实不等于未执行」。
5. **Agent 团队（`memberRoute`，:1584）**：成员卡片在「模式」行下新增「模型路线：」，显示 `provider / model`，有 `reasoningEffort` 时追加 `/ effort=<value>`；`route` 为 `null` 或不完整时显示「未观测」。
6. **样式（MANAGER_CSS，:165-174）**：新增六类结局徽章、证据换行、成员路线与 warning 条样式；颜色与文案一一对应。

页面数据只进不出：新接口只读，客户端不写回账本、不写回 outcomes 存储。

## 3. 结局枚举、文案与颜色映射

| 枚举 | 徽章文案 | CSS 类 | 颜色（前景 / 背景） | 语义 |
| --- | --- | --- | --- | --- |
| `succeeded` | 成功 | `atw-outcome-succeeded` | 绿 `#0b6b3a` / `#e5f6ec` | 同 turn 观测到 `completed` 的 `turn/end` |
| `interrupted` | 中断 | `atw-outcome-interrupted` | 琥珀 `#7a4a00` / `#fdf1dc` | `aborted` / `interrupted` |
| `failed` | 失败 | `atw-outcome-failed` | 红 `#9c1c1c` / `#fdeaea` | `error` / `blocked` |
| `truncated` | 截断 | `atw-outcome-truncated` | 紫 `#5d2a8a` / `#f3e9fc` | `max-tokens`；**真实被截断，绝不并入成功** |
| `unknown` | 未验证 | `atw-outcome-unknown` | 灰 `#45525c` / `#eef1f4` | 未结算、未映射、订阅不可用或读取失败；**绝不渲染成成功** |
| `pending` | 待定 | `atw-outcome-pending` | 蓝 `#14506e` / `#e6f1f9` | 仅为前向兼容：仅当后端真的返回 `pending` 时显示；不由 `unknown` 推断 |

账本口径的 `unverified` **不进入**上表，也不用徽章渲染：它固定以文本 `账本口径：Outcome 未核实（unverified）` 出现，避免与运行时枚举混淆。后端 reason 码与徽章并存：

- `awaiting-claim`：指令尚未被成员领取，没有可归因的 turn；
- `delivered-not-claimed`：已投递到成员收件箱，但成员尚未领取；
- `claim-timeout`：超过领取时限仍未被领取；
- `claimed-without-terminal-event`：成员已领取，但未观测到该 turn 的结束事件；
- `subscription-unavailable`：宿主未提供事件订阅，结局归因不可用；
- `completed` / `aborted` / `interrupted` / `error` / `blocked` / `max-tokens` / `forked`：turn/end 的 reason kind；
- 未映射的 turn/end reason kind（`reasonMapped === false`）：额外提示「宿主报告了未映射的结束原因，按未验证处理」。

## 4. 信任边界：账本口径 vs 运行时观测

| | 账本口径 | 运行时观测 |
| --- | --- | --- |
| 来源 | `src/manager-store.js`（`management.json`） | `src/command-outcome.js` 归约的宿主事件 |
| 写权限 | 只有 `reserve()/finish()` 写 | 客户端只读；`{readOnly:true}` |
| 状态语义 | `submitted` / `accepted` / `failed` / `unknown`；`outcome.status` **恒为 `unverified`** | `succeeded` / `interrupted` / `failed` / `truncated` / `unknown` |
| `accepted` 的含义 | **只表示已接收，不代表完成** | 与 `accepted` 无映射关系 |
| 失败时的下限 | 记录仍在，页面照常显示 | 读取失败 → 未验证；不推断成功 |

- 两条链路**只并列、不互相升级**：`accepted` 不会因为页面渲染变成「成功」；账本 `unverified` 也不会被运行时 `succeeded` 覆盖（页面只是把两者分栏展示）。
- 对齐规则：先按 `commandId`，再按 `requestId`；不跨命令、不跨工作区、不拿相邻记录顶替。
- Agent 路线规则：只读成员行自身的 `route`；缺失即「未观测」，**不**使用父会话/Commander 的模型，也不使用团队其它成员的模型，不发明默认模型。
- 归因不可用（`subscription.available === false`）时明确写「这不代表命令没有执行」：`unknown` 是「没观测到」，不是「没发生」。

## 5. 数据获取与降级路径

**获取时机（不新增轮询）**

- 只在渲染 Command 行的页面（`records`、`decisions`）触发；由既有 5 秒 overview 刷新节奏（`data` 对象换代）与「打开页面时已有数据」驱动，`useEffect` 依赖 `[active, enabled, managerPage, data]`（:342-351）。
- 组件没有为结局单独建定时器：测试实测客户端注册的 interval 只有既有的 `[5000]`；重复渲染且数据不变时不会追加请求。
- 一次读取覆盖 overview 中出现的各工作区（去重，最多 8 个），每个工作区一次请求；请求带 `AbortController`，页面卸载/隐藏时中止，不再 setState。
- 单次最多 `limit:100`，不去读全量历史。

**降级路径（逐条实现并有测试）**

| 情况 | 表现 |
| --- | --- |
| 后端无 `command-outcome` 能力 | 不发送请求，显示「结局读取失败：后端未提供 command-outcome 能力」，保留账本内容 |
| 全部工作区读取失败（HTTP / 非 JSON / 5xx） | 记录区错误条「结局读取失败：<message>」，所有徽章为「未验证」，账本内容与投递状态照常显示 |
| 部分工作区读取失败 | 已成功的响应照常合并展示，错误条写「部分工作区结局读取失败：<message>」；失败工作区的行显示「未观测到运行时记录」，不推断成功 |
| `subscription.available === false` | 记录区顶部警告条（含 reason），每条未结算命令的原因行追加「事件订阅不可用，无法归因」 |
| 有响应但该命令无运行时记录 | `未观测到运行时记录（可能未登记，或超出本次读取范围）`，徽章「未验证」，绝不显示成功 |
| 记录存在但未结算 | 原因码 + 解释，徽章「未验证」；`turn`/`claimedAt` 有则显示、无则「未观测」 |
| `reasonMapped === false` | 追加「宿主报告了未映射的结束原因，按未验证处理」 |
| 命令数/记录数超过读取上限 | 超出的行显示「未观测到运行时记录」，不推断 |
| 多工作区中任一读取报告订阅不可用 | 合并时保守取「不可用」，显示警告条 |

失败路径不会让页面崩溃：`records` 页仍渲染全部 Command 与 Decision；`decisions` 页的命令区块同理。

## 6. 未覆盖的边界（如实声明）

1. **未做真机/浏览器视觉验收**：本车道禁止安装插件、改宿主配置、重启 DSH；渲染由 React 替身（无 DOM/layout）在 `node:vm` 中验证，颜色类名与文案有断言，**截图级视觉未验证**。
2. **未点火真实事件**：真实 `agent/inbox/claimed` / `turn/end` 归因由 V07-CMD-001 的测试与复审负责；本车道只消费其只读结果，未在真实进程中观察订阅可达性。
3. **`pending` 不会由当前后端产生**：`deriveOutcome()` 的下限是 `unknown`，客户端只在后端未来真的返回 `pending` 时显示「待定」，**不**把 `unknown` 升格为「待定」。
4. **turn 级粒度**：同一 turn 内领取的多条命令共享该 turn 的 `turn/end`（V07-CMD-001 已声明）；客户端不做更细拆分，也不据 `subagent/end` 推断。
5. **读取上限**：每工作区最多 100 条命令 + 100 条记录；overview 中的 Command 列表本身未分页，超过部分只能显示「未观测」。
6. **多工作区上限 8**：超出部分不发请求也不显示结局（不会假装成功）。
7. **「无轮询」是组件级证明**：测试用 stub `setInterval` 断言无新增定时器、无数据变化时无追加请求；未做浏览器长时间运行的进程级观测。
8. **route 的语义**：只显示后端 `getAgents()` 返回的成员 `options` 快照（provider/model/reasoningEffort），不证明某次 turn 实际用到该路线，也不含 `maxTokens` 等字段。
9. **既有文案的细微变化**：原 `Outcome：未核实 · …` 改为 `账本口径：Outcome 未核实（unverified） · …`（语义保留、来源更明确）；既有测试未断言该字符串，故 0 行改动。
10. 未改动服务端、未新增依赖、未执行 `npm install`、未触碰其它项目目录。

## 7. 测试覆盖（`test/command-outcome-client.test.js`，9 条）

1. 记录页：徽章 `succeeded/unknown/truncated` 三类可区分；成功显示 turn/reasonKind/claimedAt；`unknown` 显示 `claimed-without-terminal-event`、`turn=4`、缺失项写「未观测」；`truncated` 显示「截断/max-tokens」且不含「成功」；记录区顶部出现「结局归因不可用」+ 后端 reason；打开 overview 不读结局，进入记录页恰好读一次，数据不变时无追加读取；客户端 interval 仅 `[5000]`。
2. 读取失败：显示「结局读取失败」与后端消息，账本 `未核实` 仍在，全部徽章 `unknown`，页面不崩。
3. 六个枚举逐一映射到固定文案与各自颜色类；只有 `succeeded` 渲染「成功」。
4. 订阅可用时不出现不可用警告条，`awaiting-claim` 原因码与解释正常显示。
5. 响应行缺 `commandId` 时按 `requestId` 对齐；完全无记录的 Command 显示「未观测到运行时记录」。
6. Agent 团队：成员 A 显示 `local / model-a`、成员 C 显示 `p3 / m3 / effort=high`；成员 B（`route: null`）显示「未观测」且不借用兄弟成员；Commander 的 `parent-model` 从未出现在成员行。
7. 决策中心的事项详情命令区块复用同一徽章与账本/运行时文案。
8. 两个工作区、其一读取 503：每工作区一次请求；错误条为「部分工作区结局读取失败」；可读工作区的行保留 `succeeded`，失败工作区的行为「未验证 + 未观测」，不显示「成功」。
9. `lib/client.js` 与 `src/client.js` 的构建结果逐字节一致（与既有 `model-client.test.js:456-457` 同一断言方式）。

## 8. 复现命令

```powershell
Set-Location 'D:\技术研发部\agent-team\plugin\dsh-agent-team'
node --check src\client.js
node scripts\build.mjs
node --test test\command-outcome-client.test.js
$env:TEAM_TEST_PYTHON="$env:LOCALAPPDATA\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
node --test test\*.test.js
```

原样输出与 exit code 见 `artifacts/V07-CMD-002-tests-utf8.txt`。
