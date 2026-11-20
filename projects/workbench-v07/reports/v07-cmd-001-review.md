# V07-CMD-001 独立复审报告

- 任务：V07-CMD-001「命令结局归因后端与 Agent 模型路线暴露」
- 复审标签：`V07-CMD-001-reviewer-lane1r`
- 结论：**APPROVE（无阻断项）**
- 复审时点：2026-11-20 23:44–23:47 (+08:00)
- 基线：git `2c0c7d2`（workbench-v06 收口后、本次提交前）
- 方式：只读审计。未改 `src/`、`test/`、`lib/`、账本或作者产物；未装插件、未改宿主配置、未重启；git 只用只读命令；未创建子代理。
- 复审产物：
  - 探针：`projects/workbench-v07/artifacts/v07-cmd-001-review-probe.mjs`（55 项自检，全部 PASS）
  - 原始输出：`projects/workbench-v07/artifacts/v07-cmd-001-review-utf8.txt`（探针原文 + 附录 A 复审独立复算日志）
  - 本报告：`projects/workbench-v07/reports/v07-cmd-001-review.md`

---

## 一、独立复算证据（命令原文 / 输出摘录 / 时点）

### 1.1 范围（无越界）

```
23:41:49 +08:00
PS> git diff --name-status 2c0c7d2 -- plugin/dsh-agent-team
M       plugin/dsh-agent-team/src/index.js
PS> git diff --numstat 2c0c7d2 -- plugin/dsh-agent-team
71      4       plugin/dsh-agent-team/src/index.js
PS> git status --porcelain -- plugin/dsh-agent-team
 M plugin/dsh-agent-team/src/index.js
?? plugin/dsh-agent-team/src/command-outcome.js
?? plugin/dsh-agent-team/test/command-outcome.test.js
```

- 相对基线**只有** `src/index.js` 一处修改（71 增 / 4 删）+ 两个新文件；其余跟踪文件零 diff。
- 作者点名的零 diff 文件逐项复核为空：
  `git diff --stat 2c0c7d2 -- src/client.js src/evidence-index.js src/management.js src/overview.js lib package.json scripts/build.mjs cordis.patch.yml` → 无输出。
- `test/` 目录：`git diff --name-status 2c0c7d2 -- plugin/dsh-agent-team/test` 为空；`git status` 仅 `?? test/command-outcome.test.js`。**既有测试断言 0 行改动。**
- `lib/client.js` mtime = `2026-11-20 15:40:04`（`src/client.js` = `15:38:57`），与「15:40 未 build」一致；`package.json` version 仍 `0.5.1`。
- 全仓 `git status --porcelain` 只有上述 3 项 + `?? projects/workbench-v07/`（作者/复审产物目录）。**未发现范围越界。**

### 1.2 时序（源码定位 + 变异证伪）

源码（`plugin/dsh-agent-team/src/index.js`）：

- `apply()`：`:42` `createCommandOutcomes(...)`，`:43` `outcomes.installSubscription(ctx)`。
- 两条路由注册在 `:194`（model-dispatch）与 `:218`（`/api/agent-team`）。→ **订阅确实先于任何路由注册**。
- `dispatch()`：`:136` `reserved.existing` 早退；`:141–150` `outcomes.register({...})`；`:152` `await control(...)`。→ **register 严格早于 control**。

证伪实验（在 `%TEMP%` 的一次性副本内做，未改仓库）：

```
临时副本：复制 src/*.js + test/command-outcome.test.js + test/p0-support/schema-stub.js
把 index.js 中 11 行的 outcomes.register 块整体移动到 const receipt=await control(...) 之后
控制组（未变异）：node --test --test-name-pattern "management dispatch registers before delivery"
  ✔ management dispatch registers before delivery: events fired inside prompt() still attribute
  ℹ tests 1 / pass 1 / fail 0        exit=0
变异组（register 移到 control 之后）：同一命令
  ✖ management dispatch registers before delivery: events fired inside prompt() still attribute
  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:
    + actual - expected
    + 'registered'
    - 'claimed'
    at test/command-outcome.test.js:505:12
  ℹ tests 1 / pass 0 / fail 1        exit=1
```

→ **作者那条对照测试确实能证伪「register 放到 control 之后」**（失败点正是最早那条断言 `resolved.state === 'claimed'`；若继续执行还会看到 `spliced-unmatched/claimed-unmatched` 各变 2、applied 变 0）。证明有效，不是只靠读代码。

### 1.3 事件 API 真实性（直接读宿主源，且与 app.asar 逐字节核对）

- `app.asar`：369,424,689 bytes，mtime `2026-10-20 19:15:50`，与作者声明一致。
- 复审用只读方式把作者抽取的 16 个宿主文件**重新从 app.asar 抽出**并逐文件 SHA-256 对比：`files=16 mismatches=0`（附录 A6）。作者抽取的是真实宿主源，不是臆造。
- 逐条核对（行号均为抽取文件内行号）：

| 事实 | 复核结果 |
|---|---|
| `ctx.on(name, listener, options?)` | `cordis/src/events.ts:288–302` 确认；监听器由 `ctx.reflect.bind` 包装（仅 trace 参数，不改个数/顺序，`cordis/lib/index.js:918–927`） |
| `dispatch` 两次 `args.shift()`（thisArg、事件名） | `events.ts:166–167` 确认；`emit` 里 `cb(...args)`（`:194–196`）→ 回调实参是事件名之后的剩余参数 |
| `session/event` 回调 `(session, event)` | `dsh-session/lib/types/index.js:714` `const callbackArgs=[this,event]`；`:716` `[entry.carrier,'session/event',...callbackArgs]`；`:721` + `:1231–1239` `callback(...args)` 原样调用 → **确认 (session,event)** |
| 事件形状 `{type,seq,time,data}` | `dsh-session/lib/types/index.js:396` 确认 |
| `agent/inbox/claimed` 单对象 `{message,turn,agent}` | `dsh-agent-loop/lib/index.js:103–111` 只 emit、无 append（live-only）；`dsh-agent/lib/types/dispatch.js:37–42` `({...payload, agent})`；`:49` `args=[carrier,name,fused(payload)]`；`:53` `callback(...args)` → **确认单对象** |
| `requestId → source.rpcId` | `dsh-subagent/lib/types/index.js:310–315`；`:329–331` 返回 `{messageId}`；`lib/index.js:2217–2233`（`:2232` 返回 message.id）；`deliver` 同步 steer/followup `:1585–1591` |
| `turn/start :945`、`turn/end {turn,reason} :1029–1032` | 确认 |
| 七类 reason 构造点 | `blocked :961`、`completed :966/:1165/:1167`、`aborted :1013–1017`、`error :1019–1026`、`max-tokens :1163`；`interrupted` `dsh-session/lib/index.js:908`、`forked :935` 确认 |
| 作用域准入 | `dsh-scope/lib/index.js:327–338`，`:332` `if (tag === void 0) return true;`；`:299` 只有 `createScope` 写 `kScope`；`cordis/lib/index.js:1054` `this.ctx = this.context = parent.extend({fiber:this})`；抽取内 `dsh-plugin-manager` 与 `cordis-plugin-loader` 对 `createScope|kScope|scopeTarget` grep 0 命中 → 插件 fiber ctx 无 scope tag，静态路径上未标记监听者全收 |
| Agent 模型路线 | `dsh-agent-loop/lib/index.js:774` `this.options=options`；`:1179–1185` 读 provider/model/reasoningEffort；`dsh-agent/lib/types/index.js:351–352` `agents.get(id)` 返回 live agent |

**参数解包顺序没有发现任何偏差**，与作者声明一致。

### 1.4 归约正确性（复审自建序列，node 直接 import 模块）

探针 `C01–C14` 全 PASS，关键结论：

- 七类映射与声明一致：`completed→succeeded`、`aborted/interrupted→interrupted`、`error/blocked→failed`、`max-tokens→truncated`、`forked→unknown`；未知 kind / 缺 reason / 非对象 → `unknown`，`mapped=false`；除 `completed` 外没有任何 kind 映射到 `succeeded`。
- `registered → spliced → claimed(turn) → turn/end` 全链 settled 到 `succeeded`，`turn/messageId/deliveredSeq/settledSeq` 证据齐全；claim 载荷无 rpcId 时按 messageId 绑定也成立。
- accepted 未领取：`awaiting-claim → delivered-not-claimed → claim-timeout → claimed-without-terminal-event`，**全程 unknown，永不成功**。
- 错误 turn（4/6）、错误 session、`turn=5.5`、缺 turn 的 `turn/end` 全部 `changed=false` 且记录字节不变；只有匹配 turn 才 settle。
- 先投递后注册：spliced/claimed 各记 1 次 unmatched，记录不会事后补配。
- `subagent/end`、`subagent/start`、`command/done`、`command/run`、`agent/inbox/inserted/discarded` 均 `ignored:*`，claimed 记录保持 claimed（unknown）。
- 幂等：同链重放 3 轮，记录 JSON 与 `stats.applied` 完全不变。
- **同一 turn 领取多条命令**：两条记录都在 turn=7 被领取，则由同一条 `turn/end` 各自 settle 成同一结局（truncated）；不同 turn 领取则只结算对应 turn。这是宿主 turn 级粒度（作者 §十.2 已如实声明），非逐命令独属，不构成假成功。
- **truncated 不会被任何代码路径误判为成功**：链上 `max-tokens` 得 `truncated`；即使把持久化记录的 `outcome` 伪造成 `succeeded`，`deriveOutcome` 仍按 `reasonKind` 重算为 `truncated`；`reasonKind=null` 的 settled 记录也只给 `unknown`。`truncated ≠ succeeded` 有断言。

### 1.5 持久化、降级、路线

探针 `C15–C25` 全 PASS：

- 仅安装订阅不写文件（`outcomes.json` 仍 ENOENT）→ `apply()` 无 I/O 副作用。
- 路径 = `<workspaceRoot>/.agent-team-manager/outcomes.json`，`relative()` 无 `..`，**未越出工作区**。
- 写入为 `outcomes-<uuid>.tmp` + `rename(temp,path)`；写后无 `.tmp` 残留，最终文件可解析。
- 重启后能从磁盘恢复 settled 记录、证据与结论。
- 损坏文件 → 空表 + `errors[scope='read']`（含「结局存储损坏」），不抛穿；下一次 register 成功写回即修复。
- 上限：`limit=3` 时 5 条只留最新 3 条；`errors` 上限 20 生效；同 requestId 二次注册 = 1 条记录 + 1 次计数。
- 降级：无 `ctx.on` → `available:false` + 明确原因，记录一律 unknown/subscription-unavailable；`ctx.on` 抛错被捕获为 `available:false`，不向上传播；正常 `ctx.on` → `available:true` 且事件被消费。`subscription.available` **如实反映的是「注册是否成功」**，而 `stats.sessionEvents/claimedEvents/applied` 用于区分「注册成功但无事件」。
- 路线：`getAgents()` 只读 `ctx.agents.get(id)?.options`，缺 `provider`/`model` 即 `null`，**无父会话模型兜底**（探针外，作者测试 `agents expose their own model route and never inherit the parent route` 独立复跑通过；代码 diff 仅在该行追加 `route`，既有字段未动）。

### 1.6 测试数与基线（独立复跑，随包 Python）

```
23:42:06 +08:00  node --test test\command-outcome.test.js   (TEAM_TEST_PYTHON=随包 python)
  tests 22 / pass 22 / fail 0 / skipped 0 / cancelled 0      exit=0  elapsed≈1.1s
23:42:07 +08:00  node --test test\*.test.js
  tests 137 / pass 137 / fail 0                              exit=0  elapsed≈44s
23:42:57 +08:00  node --test <21 个既有测试文件，排除新文件>
  filecount=21
  tests 115 / pass 115 / fail 0                              exit=0  elapsed≈45s
```

`115 + 22 = 137` 的拆分成立；既有 21 个文件一行未改（见 1.1）。

### 1.7 探针总览

```
checks=55 pass=55 fail=0
（附录 A 另含范围/mtime/asar 哈希/三次测试的原始命令与输出）
```

---

## 二、逐条核对表

| # | 必核点 | 结论 | 关键证据 |
|---|---|---|---|
| 1 | 范围只有 index.js + 2 新文件；点名文件零 diff；lib mtime 15:40 | **通过** | 1.1；numstat 71/4；lib/client.js 15:40:04 |
| 2 | `apply()` 订阅早于路由；`dispatch()` register 早于 control；对照测试可证伪 | **通过** | 1.2；变异后测试 `actual 'registered' / expected 'claimed'`，exit=1 |
| 3 | `ctx.on` / dispatch 两次 shift / `session/event=(session,event)` / claimed 单对象 | **通过** | 1.3；宿主源逐行核对，16/16 与 app.asar 哈希一致 |
| 4 | scope untagged 全收；插件 fiber 来自 `parent.extend({fiber:this})`；未点火声明诚实 | **通过（真机可达性 unknown）** | `dsh-scope:332`、`cordis:1054`；作者 §十.1 明确「未做一次真实点火」，未写成已验证 |
| 5 | 七类映射；unclaimed/无匹配永远 unknown；忽略 subagent/end、command/done；错 turn 忽略；幂等；同 turn 多命令；truncated 不成功 | **通过** | 1.4；C01–C14；同 turn 多命令为已声明的 turn 级粒度 |
| 6 | 原子写、损坏降级、上限、重启恢复、不越出工作区 | **通过** | 1.5；C15–C21 |
| 7 | route 只取 `ctx.agents.get(id).options`、缺失 null、不继承父模型、既有字段语义不变 | **通过** | index.js:77–88；diff 仅追加 route；作者测试独立复跑通过 |
| 8 | 账本 `outcome.status` 仍 `unverified`，真实结局只在 command-outcome 并列返回 | **通过** | `manager-store.js:17–18`（finish 不写 outcome）；测试 `command-outcome is read-only…` 两次读取均 `unverified`；index.js:160–162,183–184 |
| 9 | 22 / 137 / 115；test 只有新增文件、既有断言零改动 | **通过** | 1.1、1.6 |
| 10 | 订阅不可用全量 unknown + 原因明确；available 如实；未把静态当已验证 | **通过（有已声明边界）** | 1.5；C22–C25；作者 §6.5、§十.1 |

---

## 三、时序证明是否有效（明确回答）

**有效。** 理由有三：

1. **被证伪的对象是作者自己的测试**：变异只移动 `index.js` 中 11 行 register 块的位置，其余文件逐字节复制；变异前后同一命令、同一临时副本。
2. **对照组先自证环境**：未变异副本 `pass 1 / fail 0`，说明失败不是临时目录、依赖解析或测试过滤造成的。
3. **失败点与语义一致**：变异后第一条断言 `response.body.outcome.state` 由 `claimed` 变 `registered`（`test/command-outcome.test.js:505`），随后还会观察到 unmatched 计数加 1、applied=0；这正是「事件在注册前发出、之后无法归因」的直接表现。

→ 作者声称「把 register 挪到 control() 之后测试必失败」成立，不是不可证伪的叙事。

---

## 四、非阻断建议

1. **`_manifest.json` 不完整（证据记账缺陷，不影响结论）**：作者称「16 个宿主源文件 + 清单」，实测目录内 16 个文件，但 `_manifest.json.files` 只有 1 条（仅 `dsh-session/lib/index.js`，疑似多次抽取覆盖了清单）。复审已用 app.asar 重新抽取并逐文件哈希比对（16/16 相等），因此不影响 API 事实；建议重新生成清单以免后续审计误判。
2. **`resolved:null` 与文档的 `not-registered` 行不完全一致**：账本里有命令、但 `outcomes.json` 无记录时，端点返回 `resolved:null`；而实现文档 §3.1 的「（无记录）→ unknown / not-registered」是 `deriveOutcome(null)` 的语义，`describe()` 实际先返回 null。二者都不会被判成功，但 V07-CMD-002 前端必须把 null 当 unknown 处理；建议端点统一返回 `{outcome:'unknown',reason:'not-registered'}` 或在文档里写明 null 语义。
3. **部分订阅失败残留监听器**：若第一次 `ctx.on` 成功、第二次抛错，`available` 记为 false，但第一个监听器仍在。当前 cordis 只会在 fiber 失效时抛错（两次都会抛），实际触发概率极低；如要严谨，可在 catch 中 dispose 已注册的监听器。
4. **根级监听器收全 App 事件**：无 scope tag 的插件会收到全宿主 `session/event`；每次 spliced/turn-end 都会遍历最多 200 条记录，命中即整文件重写。当前规模可接受，但建议在 reducer 入口按已知 `childSessionId` 集合做早过滤，并对同批事件合并落盘。
5. **`commandOutcome` 对账本读取失败不降级**：`management.json` 损坏时 `metadata.commands()` 抛错，整个命令结局端点 500，尽管 `outcomes.json` 仍可读；可考虑把账本读取错误降级为 `errors[]` 并继续返回 `records`。
6. **`stats.registered` 形状**：`emptyState()` 不含 `registered`，首个 register 之后才有该字段；若前端依赖固定字段，建议初始化补 0。
7. **`subagent/end` 只计数、不留 epoch 身份**：符合「不产生单条命令结局」和复审清单的「被忽略」要求，但不满足「只记 epoch」的字面（没有保存任何 epoch 值）。若后续要展示 epoch，需要新增显式计数/标识。

---

## 五、未核实项与已知边界

1. **真实宿主未点火**（任务禁止重启/装插件/向真实会话发指令）：无 tag 根级插件在真实 DSH 进程内是否真的收到 `session/event` 与 `agent/inbox/claimed`，仍是「静态路径 + 宿主同形先例」。作者已如实标注，未写成已验证；本复审同样只能给出静态可达 + 运行时 `subscription/stats` 可观测。**真机可达性记为 unknown。**
2. **`createUserMessage` 实现不在 16 个抽取文件内**：`source.rpcId` 能进入消息对象属于间接证据——`dsh-api-session-controller/lib/index.js:1198–1208` 的 `hasPromptRequest` 会在 inbox 消息与持久化 `user/message` 事件上读 `source.rpcId`，说明该字段在宿主内确实保留；但生成函数本身未读到。
3. **真实 queue/steer 时序未点火**：测试用「prompt 返回前同步触发三条边」的强假设；真实宿主中 `claimed` 可能发生在 prompt 返回之后（只影响响应里的即时 `state`，不影响「register 早于投递」）。跨 turn 的排队领取未在真机复现。
4. **前端消费未验证**：`command-outcome` 目前只暴露 HTTP，控制台 UI 未接（V07-CMD-002 范围）。
5. **其它 DSH 版本**：只覆盖当前安装的 app.asar（字节与 mtime 已记录）；换版本后事件形状需重核。
6. **既有 `getAgents` 字段语义**：以代码 diff + 既有测试（115 条全绿）交叉确认，未逐字段人工回归每个客户端渲染路径。

---

## 六、判定

**APPROVE。**

- 未发现判定清单中的任何 REJECT 条件：事件形状/参数顺序一致；时序证明可证伪且实测失败；未把未验证写成已验证；范围无越界；既有断言未改；写入未越出工作区。
- 唯一确凿的作者产物缺陷是 `_manifest.json` 仅列 1/16（证据记账），但 16 个文件已由复审独立哈希校验为真，不改变任何结论，列为非阻断。
- 「真实进程内未点火」属已知边界，作者如实标注且降级路径为显式 unknown，按复审规则不记缺陷。
