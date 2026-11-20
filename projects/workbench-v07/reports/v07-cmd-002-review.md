# V07-CMD-002 前端车道独立复审报告

- 任务：V07-CMD-002「处理记录展示命令结局与 Agent 模型路线」
- 车道 / 复审：前端实现 / `V07-CMD-002-reviewer-lane2r`
- 结论：**APPROVE（无阻断项，非阻断建议 9 条）**
- 基线：git `81e4d13`（V07-CMD-001 后端 APPROVE 后）
- 复审时点：2026-11-21 00:04–00:20 (+08:00)
- 方式：只读审计。未改 `src/`、`lib/`、`test/`、账本或作者产物；未运行仓库 `scripts/build.mjs`（构建一致性在内存中重建 + `%TEMP%` 副本比对）；未安装/重启插件；git 只用只读命令；未创建子代理。
- 复审产物：
  - 探针：`projects/workbench-v07/artifacts/v07-cmd-002-review-probe.mjs`（只读，9 组自检）
  - 原始输出：`projects/workbench-v07/artifacts/v07-cmd-002-review-utf8.txt`（探针原文 + 语法/测试/变异实验原始输出）
  - 本报告：`projects/workbench-v07/reports/v07-cmd-002-review.md`

---

## 一、结论

**APPROVE。** 判定清单中的 7 类 REJECT 条件均未出现：

| REJECT 条件 | 复核结果 |
|---|---|
| 字段名错 | **未出现**：客户端消费的是 `resolved.outcome/reason/basis/reasonMapped/turn/state`、`resolved.evidence.reasonKind`、`resolved.times.claimedAt/settledAt`、`subscription.{available,reason}`、`stats.*`，全部由 `describe()`/`commandOutcome()` 真实产生 |
| 结局被升级 | **未出现**：`unknown` 渲染「未验证」、`truncated` 渲染「截断」；只有 `succeeded` 渲染「成功」；账本 `unverified` 分栏独立显示；变异实验证明测试可抓住「unknown→成功」 |
| 原因码编造 | **未出现**：客户端 12 个原因键与后端 `deriveOutcome()` 5 个非终态码 + `REASON_OUTCOME` 7 个 turn/end kind 一一对应，无多余键 |
| 借父模型 | **未出现**：`memberRoute()` 只读 `member.route`，缺失即「未观测」；后端 `agentRoute(row.id)` 同样只读成员自身 options；哨兵测试可证伪 |
| 构建不可重建 | **未出现**：内存重建 196651 B / sha256 `93764dff…` 与 `lib/client.js` 逐字节一致 `byte-equal=true` |
| 范围越界 | **未出现**：相对 81e4d13 只有 `src/client.js`、`lib/client.js`（各 +190/−5）与 1 个新增测试；`src/` 其余文件、`test/` 跟踪文件、服务端与配置全部零 diff |
| 既有断言被改 | **未出现**：`git diff 81e4d13 -- plugin/dsh-agent-team/test` 为空；新测试为未跟踪文件 |

唯一确凿的作者证据偏差是「隐藏时中止请求」的表述（见 §四.1），属文档/声明不准确，不改变结局语义、不造成升级或越界，按规则非阻断。

---

## 二、独立复算证据（命令原文 / 输出摘录）

### 2.1 范围与零 diff（只读 git）

```
git diff --name-status 81e4d13 -- plugin/dsh-agent-team
M       plugin/dsh-agent-team/lib/client.js
M       plugin/dsh-agent-team/src/client.js

git diff --numstat 81e4d13 -- plugin/dsh-agent-team
190     5       plugin/dsh-agent-team/lib/client.js
190     5       plugin/dsh-agent-team/src/client.js

git status --porcelain -- plugin/dsh-agent-team
 M plugin/dsh-agent-team/lib/client.js
 M plugin/dsh-agent-team/src/client.js
?? plugin/dsh-agent-team/test/command-outcome-client.test.js

git diff 81e4d13 -- plugin/dsh-agent-team/test        → ""（空）
src/ 目录除 client.js 的 diff                          → []
服务端/配置（index.js、command-outcome.js、evidence-index.js、management.js、
overview.js、core.js、manager-store.js、package.json、scripts/build.mjs、
cordis.patch.yml、README.md）diff                       → ""（空）
```

- `manager-store.js:17` 仍是 `outcome:{status:'unverified', …}`，服务端语义零改动。
- `package.json` 版本仍 `0.5.1`；未新增依赖、未改构建脚本。
- 基线 `test/` 共 **22** 个 `*.test.js`（`git ls-tree -r --name-only 81e4d13 …`，作者产物里写「既有 21 个」是计数笔误，但「0 行改动」本身为真，见 §四.6）。
- 项目账本 `projects/workbench-v07/{tasks.json,events.jsonl}` 的改动是 review 流转账本，不属于插件代码范围。

### 2.2 字段契约：真读后端源码，不是照抄任务书

`src/command-outcome.js`：

- `OUTCOME`（:18–24）= `succeeded/interrupted/failed/truncated/unknown`（无 `pending`）。
- `REASON_OUTCOME`（:33–41）= `completed→succeeded`、`aborted/interrupted→interrupted`、`error/blocked→failed`、`max-tokens→truncated`、`forked→unknown`。
- `deriveOutcome()`（:304–330）：settled → `record.reasonKind` 映射；否则 `subscription-unavailable` / `claimed-without-terminal-event` / `claim-timeout` / `delivered-not-claimed` / `awaiting-claim`，`outcome` 恒为 `unknown`。
- `describe()`（:565–601）返回：`outcome`、`reason`、`basis`、`reasonMapped`、`turn`、`state`、`times.{registeredAt,deliveredAt,claimedAt,settledAt}`、`evidence.reasonKind`、`subscriptionAvailable`；无记录时 `return null`（:567）。
- `src/index.js:163–189`：`commandOutcome()` 返回 `commands[].{commandId, requestId, …, resolved: outcomes.describe(...)}`、`records: outcomes.list(...)`、顶层 `subscription`、`stats`、`errors`；`limit` 夹在 1..100（:164）；`capabilities` 含 `command-outcome`（:30）。
- `src/index.js:73–99`：`agentRoute(id)` 只读 `ctx.agents.get(id)?.options` 的 `provider/model/reasoningEffort`，不完整返回 `null`；`getAgents()` 给每个成员 `route: agentRoute(row.id)`；`root` 不含 route。

客户端实际读取（`src/client.js`）：

```
observed?.outcome / ?.reason / ?.basis / ?.reasonMapped / ?.turn / ?.state
observed?.evidence?.reasonKind
observed?.times?.claimedAt / ?.settledAt
subscription?.available === false / subscription.reason
outcomeData.stats?.sessionEvents / .claimedEvents / .applied
```

探针逐项输出均为 `true`（证据文件 A 段）。**没有对着不存在的 `status` 字段写代码**；任务书里的 `status/reasonKind/claimedAt` 简写已被作者正确映射为真实字段。

### 2.3 结局枚举与原因码（完整、无编造）

```
backend OUTCOME values: succeeded, interrupted, failed, truncated, unknown
backend REASON_OUTCOME kinds: completed, aborted, interrupted, error, blocked, max-tokens, forked
backend deriveOutcome reason literals: not-registered, subscription-unavailable,
  claimed-without-terminal-event, claim-timeout, delivered-not-claimed, awaiting-claim
client OUTCOME_BADGES: succeeded=成功, interrupted=中断, failed=失败, truncated=截断,
  unknown=未验证, pending=待定
backend outcomes without a client badge: (none)
client badges not produced by backend: pending
backend reason literals without client explanation: (none)
client reason keys not produced by backend deriveOutcome/REASON_OUTCOME: (none)
```

- `not-registered` 是 `deriveOutcome(null)` 的基值，`describe()` 对无记录先返回 `null`，不可达；客户端未映射它，正确。
- `pending` 是唯一后端不产生的枚举：作者明确声明「仅前向兼容，且不由 unknown 推断」。代码 `outcomeKey = … Object.hasOwn(OUTCOME_BADGES, value) ? value : 'unknown'`，`unknown` 永远落在 `unknown`；新增测试 3 用伪造 fixture 覆盖该分支，属测试专用、非推断路径。
- 五个 unknown 原因码全部在 `OUTCOME_REASON_TEXT` 中有中文解释；`unknown` 无原因时显示「原因：未观测」而不是编造。

### 2.4 结局不升级、账本独立

- `commandRecord`（:439）保留 `账本口径：Outcome 未核实（unverified） · <note>`，运行时观测另起一行（:440–441），两者并列、互不覆盖。
- `accepted = 已接收（不代表完成）` 原文保留（:435）。
- `truncated` 徽章文案固定「截断」；探针断言「所有非 succeeded 徽章文案均不含『成功』」为 `true`。
- 订阅不可用横幅（:559）：`结局归因不可用：<reason>…这不代表命令没有执行；账本口径仍是“未核实”`，明确否定「没结局=没执行」。
- 变异实验（`%TEMP%` 副本，未改仓库）：
  - 变异 A：`memberRoute` 增加 `?? {provider:'parent-provider',model:'parent-model'}` → 测试 6 失败，断言 `the parent session model is never substituted`（test:399），exit=1。
  - 变异 B：把 `unknown` 徽章文案改成「成功」→ 测试 1 失败，断言 `unknown renders 未验证, never 成功`（test:246），exit=1。
  - → 结局升级与父模型借用都有可证伪的回归网。

### 2.5 降级路径

| 场景 | 复核结果 | 证据 |
|---|---|---|
| 后端无 `command-outcome` 能力 | 不发送请求，`outcomeError='后端未提供 command-outcome 能力'`，页面保留账本 | 代码 :299；**无动态测试**（见 §五.3） |
| 全部读取失败 | `outcomeData=null` + `结局读取失败：<message>`；三行徽章全 `unknown`；页面仍渲染 3 条 Command | 新测试 2 通过 |
| 部分工作区失败 | 成功响应照常合并；错误条「部分工作区结局读取失败」；失败工作区的行「未验证 + 未观测」 | 新测试 8 通过（2 次请求、`succeeded`/`unknown`） |
| `subscription.available===false` | 顶部警告条 + 每条未知命令追加「事件订阅不可用，无法归因」 | 新测试 1 断言横幅与后端 reason |
| 有响应但无该命令记录 | 「未观测到运行时记录（可能未登记，或超出本次读取范围）」+ `unknown` | 新测试 5 通过 |
| 记录存在但未结算 | 原因码 + 解释；`turn/claimedAt` 有则显示、无则「未观测」 | 新测试 1/4 |
| 多工作区任一不可用 | 合并时保守取 `available:false` | 代码 :100 |
| 超限（每工作区 100 条 / 最多 8 工作区） | `limit:100`、`slice(0,8)`；超出部分显示「未观测」不推断 | 代码 :297/:306；**无动态测试**（见 §五.3） |

失败路径不会让页面崩溃：records 页仍渲染全部 Command 与 Decision；decisions 页命令区块复用同一 `commandRecord`（新测试 7）。

### 2.6 轮询与 AbortController

```
diff 新增行含 setInterval：0
diff 新增行含 setTimeout：0
client 源码 setInterval：2 处（:339 既有 overview 5s、:1437 既有另一组件 5s）
新测试断言 intervals = [5000]
卸载 cleanup 中止 outcomeFlight：true（:271）
新一次读取中止上一次 outcomeFlight：true（:300）
关闭/过期响应在 setState 前被丢弃：true（:309/:318）
可见性处理中止 outcomeFlight：false（:327 只 abort flight.current）
```

- **没有新增轮询定时器**，结局读取由 `useEffect(..., [active, enabled, managerPage, data])` 驱动，跟随既有 overview 5s 刷新与页面打开；测试 1/7 证明 overview 页 0 次、records/decisions 各 1 次、数据不变时无追加请求。
- 需要澄清：每次结局请求仍走既有 `api()` 帮助函数，会在 :127 `setTimeout(abort, 30000)` 并在 `finally` 清掉——这是既有的请求级超时，不是新增轮询；作者「不新增定时器」的措辞宜改为「不新增轮询定时器 / interval」。
- **隐藏时不中止**：`visibility` 只 abort overview 的 `flight`；`outcomeFlight` 只在卸载（:271）和下一次读取（:300）时中止。作者 §5 与 summary 写的「页面卸载/隐藏时中止」与实现不符，且新测试没有 hidden/visibilitychange 用例（见 §四.1）。

### 2.7 模型路线

- `memberRoute()`（:1584）只读 `member?.route`，`provider/model` 缺失即 `h('span', null, '未观测')`，不读 `root`/`agentData`/兄弟成员；探针静态断言全部 `true`。
- 后端 `agentRoute(row.id)`（index.js:77–88）只读该成员 live agent 的 `options`；`getAgents` 组装 `route`（:97）。前后端两层都不做父级兜底。
- 新测试 6 用 `root.route={parent-provider,parent-model}` 哨兵 + 成员 B `route:null`，断言成员 B 显示「未观测」且全文不含 `parent-provider/parent-model/model-a/m3`；变异 A 证明该断言确实会失败，不是只靠读代码。

### 2.8 构建一致性（未运行仓库脚本）

- 在 `%TEMP%` 副本里复制 `src/client.js`，用与 `scripts/build.mjs` 完全相同的模板在内存中重建：

```
src/client.js bytes=196545 sha256=0bbb662bf059643a044c0cb7cee0d54a4799ec82755514b7e377bda718d73d29
lib/client.js bytes=196651 sha256=93764dffc0b86759ce13089ed8af8ee3e873fd6464e55c4ed76314bc7035622c
rebuilt       bytes=196651 sha256=93764dffc0b86759ce13089ed8af8ee3e873fd6464e55c4ed76314bc7035622c
byte-equal=true
```

与作者声明的尺寸、哈希前缀一致；`lib/client.js` 是 `src/client.js` 的唯一构建产物，无手改痕迹。仓库内 `lib/client.js` 未被本复审触碰。

### 2.9 测试（独立复跑）

```
node --check src\client.js                                   exit=0
node --test test\command-outcome-client.test.js              9 pass / 0 fail / 0 skip   exit=0
TEAM_TEST_PYTHON=随包 python
node --test test\*.test.js                                   146 pass / 0 fail / 0 skip  exit=0
```

- 146 = 既有 137 + 新增 9；`test/` 跟踪文件零 diff，唯一新增文件未跟踪。
- 新测试 9 条全部真实执行（read real `src/client.js` / `lib/client.js`，stub 只替换 React 与 fetch），未见跳过或条件短路。

---

## 三、逐条核对表（复审要求 1–10）

| # | 必核点 | 结论 | 关键证据 |
|---|---|---|---|
| 1 | 范围只有 3 个文件；服务端/配置零 diff；既有测试零改动 | **通过** | §2.1；numstat 190/5；`test` diff 空；`src/` 其余文件 diff `[]` |
| 2 | 字段契约真读源码，消费真实字段 | **通过** | §2.2；`describe()` :565–601、`commandOutcome()` :163–189；探针逐字段 true |
| 3 | unknown/truncated 绝不渲染成功；账本 unverified 独立；pending 不由 unknown 反推 | **通过** | §2.3–2.4；唯一「成功」只属 succeeded；`outcomeKey` 回退 unknown；变异 B |
| 4 | 原因码完整、无前端自编 | **通过（动态仅覆盖 2/5 原因码）** | §2.3；12 个键与后端字面量一一对应；awaiting-claim、claimed-without-terminal-event 有测试 |
| 5 | 订阅不可用提示不误导；全失败/部分失败/超限降级 | **通过（超限仅静态）** | §2.5；测试 1/2/8；`slice(0,8)`、`limit:100` |
| 6 | 无新增定时器、只跟随 5s 刷新；AbortController 卸载/隐藏中止 | **部分通过**：无新增轮询、卸载中止；**隐藏未中止**，与作者表述不符 | §2.6；:327 只 abort `flight`；测试无 hidden 用例 |
| 7 | route 只来自成员自身；缺失「未观测」；不借父/兄弟 | **通过** | §2.7；变异 A 证伪测试有效 |
| 8 | lib 可由 src 逐字节重建（尺寸/哈希） | **通过** | §2.8；byte-equal=true |
| 9 | 新测试 9、全量 146；test 仅新增文件 | **通过** | §2.9；exit=0 |
| 10 | 无服务端私货（manager-store unverified、index.js 等） | **通过** | §2.1；`src/` 仅 client.js 修改；manager-store:17 未变 |

### 验收标准对照

| AC | 结论 | 证据 |
|---|---|---|
| 每条命令显示结局（成功/中断/失败/未验证）与证据（turn、reason、时点） | **满足** | 徽章 + 原因码 + `turn/reasonKind/claimedAt/settledAt/记录状态`；测试 1–3/7 |
| 无结局时显示 unknown 及原因，不得默认成功 | **满足** | 无记录→「未观测到运行时记录」+ 未验证；测试 1/2/5 |
| Agent 团队显示真实 provider/model，缺失显示未观测 | **满足** | `memberRoute` + 后端 `agentRoute`；测试 6 |
| 运行 build 生成 lib 且既有客户端测试通过 | **满足** | byte-equal=true；9 + 146 全绿 |

---

## 四、非阻断建议

1. **「隐藏时中止」与实现不符（最值得修的一条）**：`src/client.js:327` 的 visibility 处理只 `flight.current?.abort()`（overview），没有 abort `outcomeFlight`；`outcomeFlight` 只在卸载（:271）和下一次读取（:300）时中止。作者实现文档 §5 与 tasks summary 写成「页面卸载/隐藏时中止」不准确，新测试也没有 hidden/visibilitychange 用例。建议二选一：在 visibility 分支补 `outcomeFlight.current?.abort()`，或把文档改为「卸载与下一次读取时中止」并补一条回归测试。当前行为不造成结局升级或资源泄漏（请求有 30s 兜底超时且在 finally 清理），故不阻断。
2. **「不新增定时器」措辞宜精确**：结局请求复用既有 `api()`，会为每次请求注册 30s `setTimeout`（:127，`finally` 清理）。这是请求级超时，不是轮询；建议文档写成「不新增轮询定时器」。
3. **三条降级路径只有静态证据**：能力缺失分支（caps 不含 `command-outcome`）、>8 工作区截断、>100 条截断，代码路径清晰但新测试未覆盖。建议至少补「能力缺失不发请求」「9 个工作区只发 8 次、第 9 个工作区的行显示未观测」两条。
4. **原因解释覆盖 2/5**：`delivered-not-claimed`、`claim-timeout`、`subscription-unavailable` 的文案只做了静态映射核对，未被测试渲染过；建议各加一个 fixture（尤其 `subscription-unavailable` 与警告条的叠加文案）。
5. **pending 是当前不可达的展示分支**：后端 `OUTCOME` 无 `pending`，测试 3 用伪造 fixture 覆盖；作为前向兼容无害，但建议后续要么删掉，要么在后端真正支持时再加测试锁。
6. **作者证据计数笔误**：`V07-CMD-002-tests-utf8.txt` 第 270 行写「既有 21 个测试文件」，基线实际为 22 个 `*.test.js`（`git ls-tree` 可数）。「0 行改动」结论不受影响，建议更正计数。
7. **渲染期写 ref**：`outcomeReader.current = async …`（:296）在 render 阶段赋值；功能正常、测试通过，但可移到 `useCallback` + `useEffect` 或事件回调里，避免依赖 render 次数（StrictMode 双调用下也无害，属风格建议）。
8. **订阅不可用时文案略重复**：`reason='subscription-unavailable'` 时既显示「宿主未提供事件订阅，结局归因不可用」，又追加「事件订阅不可用，无法归因」；建议去重。
9. **隐藏页打开 records 仍会发一次读取**：新 effect 未检查 `document.hidden`；影响很小，可与建议 1 一并处理。

---

## 五、未核实项与已知边界

1. **真机 GUI 视觉未验收**：禁止安装/重启插件，未做浏览器截图；颜色、布局、换行、移动端容器查询均只有 CSS/类名静态核对（六类徽章类名与文案一一对应）。
2. **真实宿主 route / subscription 状态未观测**：V07-CMD-001 的真机可达性边界仍有效；本车道只消费只读结果，测试用 fixture 形状与源码一致，但未在真实 DSH 进程里看到真实 `route` 与 live 事件。
3. **真实事件点火**：`agent/inbox/claimed` / `turn/end` 的归因正确性属 V07-CMD-001 范围，本任务未重复点火。
4. **超限与隐藏行为未做进程级观测**：>100 条 / >8 工作区、长时间 5s 轮询、浏览器 visibility 切换均为代码级/组件级证明，未做真机长跑。
5. **React 替身不是 DOM**：新测试用位置式 hooks 替身，验证的是组件输出树与副作用调用次数，不验证真实 React 调度、StrictMode 双调用或浏览器布局。
6. **项目账本流转**：`tasks.json`/`events.jsonl` 的 review 状态与提交动作由 CLI 负责，不属本代码审计范围。

---

## 六、判定

**APPROVE。**

- 后端契约、结局语义、原因码、模型路线、降级与构建一致性均独立复核通过；变异实验证明新增测试对「借父模型」和「unknown 升级成功」具备证伪能力。
- 唯一确凿偏差是「隐藏时中止」的声明与实现不符，以及若干测试覆盖/措辞问题；均不改变结局语义、不构成升级、不越界，列出为非阻断修订建议。
- 未发现判定清单中的任何 REJECT 条件。
