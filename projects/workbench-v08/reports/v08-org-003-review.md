# V08-ORG-003「层级命令寻址：总指挥 → 项目指挥官」窄幅独立复审报告

- 复审人标签：`V08-ORG-003-reviewer-org`
- 复审角色：独立复审员（窄幅：宿主投递能力取证、目标安全、时序、幂等、失败语义、测试与边界；不重审组织模型主体）
- 复审时间：2026-11-23 16:57–17:15（Asia/Shanghai）
- 基线：git 提交 `5ed754d`（V08-ORG-002 已批准版本）
- 复审对象：`projects/workbench-v08/tasks.json` V08-ORG-003（`status=review`，`review=null`；16:43:35 创建，16:44:08 开始，16:57:14 提交）
  - 作者产物：`artifacts/V08-ORG-003-dispatch.md`、`artifacts/V08-ORG-003-tests-utf8.txt`
  - 代码：`src/org-model.js`（+274/−7）、`src/index.js`（+12/−10，接线与注释）、新增 `test/org-dispatch.test.js`（430 行 / 14 条）
- 独立证据：
  - 探针 `artifacts/v08-org-003-review-probe.mjs`（88 条断言，自建上下文，不 import 作者测试）
  - 原始输出 `artifacts/v08-org-003-review-utf8.txt`（`started_at 2026-11-23T09:05:35.289Z` = 17:05:35 +08:00，`cases=88 pass=88 fail=0`）
  - 宿主证据：我自己只读解析 `C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar` 的 asar 头，把相关 `lib/**` 解到 `%TEMP%\asar003` 后阅读（未执行归档内代码、未改归档）
- 判定：**APPROVE**（无阻断项。1 条需要书面记录的验收口径差异 + 5 条非阻断发现，见第六、七节）

## 一、结论与关键判定

| 必核项 | 判定 | 独立证据 |
| --- | --- | --- |
| 宿主能否向非子会话（主会话）投递 | **能**（`sessionController.prompt` 真实存在且具备所述约束） | 第二节（app.asar 只读取证） |
| `subagents.prompt` lineage 限制 | **属实**（父必须活 + `parentSession === parent.id`） | 第二节 |
| 目标是否只来自组织绑定、不可被调用方劫持 | **是**（塞入 `sessionId/targetSessionId/childSessionId` 全部被忽略；`target` 只能是枚举或模板角色 key） | A1–A5d、H3 |
| `confirmed`/`requestId` 是否强制 | **是**（缺/假 400，超长 400） | A6–A6d |
| 未绑定/不可投递是否 409 | **是**（指挥官未绑、项目未落盘、非主会话、无 header、宿主缺服务、角色未绑、角色非直系子会话均 409） | A7b、B1–B6b |
| 宿主拒绝是否 503 且不写成功回执 | **是**（503、`dispatches` 为空、org.json 字节不变、可安全重试） | D1–D7b |
| `outcomes.register` 是否严格早于投递 | **是**（调用顺序、且 prompt 执行时记录已 `registered`；register 失败即 503 不投递） | C1–C4c |
| 幂等（同载荷重放含重启、异载荷 409、失败不写回执） | **是** | D1–D6、E1–E6 |
| "可投递"口径与验收"存活"字面的差异 | **差异存在，判定非阻断**（详见第四节）：`available=true` 表示"可寻址"，宿主会 resume；真正失败为 503 且可区分 | F1–F3c |
| 测试 | **36/36 定向、187/187 全量（0 skip）** | 第五节 |
| 范围 | 源码仅 2 文件 + 新测试；其它插件文件零 diff；既有测试未改 | 第六节 |
| 边界 | 未装插件、未重启、未 npm install、未改宿主配置；只写临时目录 | 第六节 |

## 二、宿主投递接口独立核实（不采信作者行号）

### 2.1 取证方法

用 Python 只读解析 app.asar 的 16 字节前缀 + JSON 头，按路径把下列文件解到临时目录后逐行阅读（脚本在 `%TEMP%`，未写入仓库）：

```
node_modules/@deepseek-ai/dsh-api-session-controller/lib/types/index.js
node_modules/@deepseek-ai/dsh-api-session-controller/lib/types/commands.js
node_modules/@deepseek-ai/dsh-api-session-controller/lib/types/agent.js
node_modules/@deepseek-ai/dsh-subagent/lib/types/index.js
node_modules/@deepseek-ai/dsh-subagent/lib/types/manager.js
node_modules/@deepseek-ai/dsh-subagent/lib/types/control.js
node_modules/@deepseek-ai/dsh-agent-loop/lib/index.js
node_modules/@deepseek-ai/dsh-session/lib/types/index.js
```

### 2.2 `sessionController.prompt` 确实存在（服务名、签名、校验）

`@deepseek-ai/dsh-api-session-controller/lib/types/index.js`（归档内路径，下同）：

- `super(ctx, 'sessionController', { namespace: 'session' })` —— 服务名 **sessionController**（L224）。
- `_prompt_decorators = [Remote('prompt')]`（L159）—— `prompt` 是 Remote 暴露的方法。
- `async prompt(request, signal)`（L511）：
  - `signal.throwIfAborted()`；
  - `hasPromptContent(request.content)` 校验（必须含非空白文本或附件，否则 `gateway/bad-request`）；
  - `clientTimeZone` 规范化；
  - `source = { kind:'user', rpcId: request.requestId, ... }`（**requestId 会写进消息 source 的 rpcId**）；
  - `return this.commands.prompt(request, source)`。

### 2.3 `commands.prompt`：冷恢复、requestId 去重、followup/steer、只返回 accepted:true

`.../lib/types/commands.js`：

- `async prompt(request, source)`（L344）→ `const agent = await this.resolveAgent(request.sessionId)`（L345，**按 sessionId 解析/恢复会话**）。
- `if (hasPromptRequest(agent, request.requestId)) return { accepted: true }`（L346–347）—— **宿主级按 requestId 幂等**。
- `mode === 'steer' ? agent.steer(message) : agent.followup(message)`（L367–370）；`queue` 走 followup。
- 成功统一 `return { accepted: true }`（L389）；失败全部 `throw new RemoteError(...)`（如 `session/agent-busy`、`session/attachment-invalid`）——**没有"非抛错的失败返回"**。
- `hasPromptRequest`（L583）：扫描 `agent.inbox.nextTurn/nextStep` 与 `agent.session.snapshotEvents()` 中 `message.source.rpcId === requestId` —— 去重依据是会话事件。

`agent.js`：

- `hasApiSessionSubagentOwner(ctx, session, agent)`（L107）：`session.header.origin === 'subagent'` 即判为子代理所有；
- 拒绝错误 `session/agent-busy`，reason `'use subagent delivery for this child session'`（≈L122）；
- `resolve(sessionId)`（L228）：先 live agent；否则 `ctx.sessions.get` 并做子代理归属拒绝；否则 `resume(sessionId, observation)`（**冷会话恢复**）；恢复异常映射为 `session/not-found` / `session/writer-held` / `gateway/internal`；恢复后再检查一次子代理归属。

### 2.4 `subagents.prompt` 确实只允许"活父 → 直系可继续子会话"

`@deepseek-ai/dsh-subagent/lib/types/index.js`：

- `async prompt(request, signal)`（L296）：`validateControlRequest('subagent.prompt', request)`；
- `const parent = this.ctx.get('agents')?.get(parentSessionId)`；取不到 → `RemoteError('subagent/parent-unavailable', ...)`（L305–308）——**父 Agent 必须活着**；
- `control.js` 的 schema：`{parentSessionId, childSessionId, mode: 'continuable', delivery: 'queue'|'steer'}`。

`.../lib/types/manager.js`：

- `authorizeLineage(parent, childId, parentSession)`（≈L613）：`assertLiveParent` + **`parentSession !== parent.id` → `SubagentError('UNAUTHORIZED')`**。
- `assertLiveParent`：`this.ctx.agents.get(parent.id) !== parent` → UNAUTHORIZED。

主会话的持久化 `parentSession` 是 `undefined`，永远不等于某个 Agent 的 id，因此 **`subagents.prompt` 无法投递给主会话**。

### 2.5 结论

作者的关键结论成立：宿主同时存在两条通道，主会话可经 `sessionController.prompt` 投递（冷会话由宿主 resume、requestId 去重、拒绝 `origin:'subagent'`），角色子会话走 `subagents.prompt`（父必须活、lineage 必须直系）。我核对的函数名/行为与作者文档一致；其文档行号（511/344/305/613 等）在我独立阅读中基本吻合，但本报告结论只依赖行为，不依赖行号。

## 三、实现与安全核实

### 3.1 目标只来自组织绑定（不可被调用方劫持）

探针 A 段在已绑定 `commander-1` 的工作区里，`org-dispatch` 请求体额外塞入 `sessionId/targetSessionId/childSessionId/parentSessionId/targetSession` 全部指向 `evil-1`：

- 宿主实际收到 `sessionId: 'commander-1'`（A1）；
- 响应 `command.targetSessionId === 'commander-1'`，`delivery.childSessionId === 'commander-1'`（A1/A2）；
- `target` 只接受 `commander` 或当前 profile 的角色 key；传会话 id / `overall-commander` / `evil-1` 一律 400 且零宿主调用（A5–A5d）；
- 角色目标时 `childSessionId` 来自 `project.roles[target].sessionId`（绑定），且再经 `roleDelivery` 校验 `header.parentSession === 指挥官`（B5/B2c）。

**判定：目标不可被调用方指定/劫持。** 调用方能选择的只有 `workspaceId`（与所有 org 动作一致的注册工作区范围）与 `target` 枚举。

### 3.2 校验与状态码

实测（摘要）：

- 非对象 / 缺 confirmed / false / 缺 requestId / requestId 超 200 / 缺 text / 全空白 / 超 30000 / target 非字符串 → **400**（A6–A6i）；
- 未注册工作区 → **403**（A7）；项目未落盘 → **409**（A7b，且不写 org.json、零宿主调用）；
- 指挥官未绑定 → **409**（B1）；角色未绑定 → **409**（B2）；角色非直系子会话 → **409**（B2c）；指挥官被写成子会话（手工/迁移文件）→ **409 + 方案 B 提示**（B3b）；无 header → **409**（B4b）；宿主无 `sessionController.prompt` → **409**（B6b）；
- 同 requestId 不同载荷 → **409**（E2–E2c）；
- 宿主拒绝 → **503**（D1/D7）；register 失败 → **503**（C4）。

失败路径全部不写 `dispatches` 回执（D2/D7b/C4c），且 org.json 字节不变。

### 3.3 时序：register 严格早于投递

- 代码：`outcomes?.register?.({...})` 在 `await prompt(...)` 之前；register 抛错直接 503，不再投递。
- 探针：调用顺序 = `['outcomes.register', 'sessionController.prompt']`（C1）；**在宿主 prompt 回调内部**读 `command-outcome` 记录，已存在且 `state:'registered'`（C1b）——证明不是"先投递后补登记"。
- `command-outcome.register` 是同步函数（内部 `persist()` 是异步链），所以内存登记先于投递；其异步落盘窗口与既有 `management-dispatch` 一致（非本任务引入）。

### 3.4 幂等

- 同 requestId 同载荷：第二次返回**深等**首次响应，宿主不重复投递、不重复 register（E1/E1b）；响应先做 JSON 往返归一化，保证"首次返回值 = 从文件重放值"。
- 新建模型实例（模拟重启）从 `org.json.dispatches` 重放深等（E3）；其它 org 写操作后仍可重放（E3b）。
- 异文本/异 target/异 declaredBy 同 requestId → 409（E2–E2c）。
- 并发 5 次同 requestId：全部深等，只投递一次、只登记一次（E4/E4b）；并发不同 requestId：各投递一次、各一条回执（E5）。
- 失败后同 requestId 可再投递（D5/D6）；失败本身不占用 requestId（D2）。

### 3.5 结局归因可用性

- `register` 入参正确：`parentSessionId=null`（指挥官）/`=指挥官`（角色）、`childSessionId=收件会话`、`textHash=sha256(text)`（C2）。
- 宿主 `sessionController.prompt` 把客户端 `requestId` 写入消息 `source.rpcId`；`command-outcome` 的 `reduceSpliced`/`reduceClaimed` 正是按 `record.requestId === message.source.rpcId` 或 `childSessionId` 匹配（`src/command-outcome.js` 的 `candidateKeys/reduceSpliced/reduceClaimed`）。因此"方案 A 主会话"的投递在归因链路上与既有命令同构；最终 `claimed/settled` 依赖宿主在目标会话触发 `agent/inbox/*`（未在真实宿主端到端验证，见第八节）。

## 四、"可投递"口径与验收"存活"字面的差异（需书面记录）

- 任务验收原文："只投递给该工作区已绑定且**存活**的项目指挥官，未绑定或**非存活** 409/409"。
- 实现口径：`delivery.available` = **可寻址**（绑定 + 主会话 + header + 宿主有 `sessionController.prompt`），**不要求 Agent 已活**；`live` 字段单独如实报告是否活着。
- 实测：冷指挥官（从实时集合移除、header 仍在）→ `live:false` 但 `delivery.available:true`（F1）；宿主接受（mock 返回 accepted）时投递 200（F1b）；宿主 resume 失败（mock 抛 `session/not-found`）→ **503** 且无回执（F2/F2b）。
- 角色目标：指挥官 Agent 不活时 `delivery.available` 仍为 true（F3），但宿主 `subagents.prompt` 会抛 `subagent/parent-unavailable` → **503** 且无回执（F3b/F3c）。
- 判定：**非阻断**（按本次复审指令：口径合理且失败可区分即可）。理由：宿主会为冷主会话 resume，若坚持"必须已活否则 409"，重启后指挥官一冷就无法下命令；且失败不是假成功——409（不可寻址）与 503（宿主拒绝）可区分、失败不写成功回执。**报告明确记录差异：`delivery.available=true` 表示"可寻址、将尝试投递"，不等于"Agent 已活"；调用方应以 `live` 判断存活、以 503 判断投递失败。**

## 五、测试独立复跑

独立执行（2026-11-23 17:07:37–17:08:14，工作目录 `plugin/dsh-agent-team`，node v24.17.0，`TEAM_TEST_PYTHON`/`DSH_PROFILE_DIR`/`WORKBENCH_WORKSPACE_ID=b97b1daf-a1ab-43a4-a607-0c9572b4a241`）：

```text
started 17:07:37.898
node --check src/org-model.js      → exit 0
node --check src/index.js          → exit 0
node --check test/org-dispatch.test.js → exit 0

started 17:07:38.735  exit=0  finished 17:07:40.135
node --test test/org-dispatch.test.js test/org-model.test.js
ℹ tests 36  ℹ pass 36  ℹ fail 0  ℹ skipped 0  ℹ todo 0

started 17:07:46.008  exit=0  finished 17:08:14.590
node --test "test/*.test.js"
ℹ tests 187 ℹ pass 187 ℹ fail 0 ℹ skipped 0 ℹ todo 0
fixtures_changed_by_suite=False
```

与作者声明（36/36、187/187）一致；全量为基线 173 + 新增 14。**全量测试不会改写 `test/fixtures/p0-contract/*`（哈希前后一致）**。

## 六、范围与边界

**范围**（2026-11-23 17:08:33 复算）：

```text
$ git diff 5ed754d --name-status -- plugin/dsh-agent-team
M	plugin/dsh-agent-team/src/index.js
M	plugin/dsh-agent-team/src/org-model.js
M	plugin/dsh-agent-team/test/fixtures/p0-contract/snapshot.json
M	plugin/dsh-agent-team/test/fixtures/p0-contract/valid-plan.json
（新增未跟踪）plugin/dsh-agent-team/test/org-dispatch.test.js  430 行 / 14 条 test()

$ git diff 5ed754d --numstat -- src + 新测试
12	10	plugin/dsh-agent-team/src/index.js
274	7	plugin/dsh-agent-team/src/org-model.js
```

- `src/index.js`：只增加 `capabilities: 'org-dispatch'`、动作白名单、把 `outcomes` 创建/注入移到 `createOrgModel` 之前并传参、注释；无其它逻辑改动（逐行读过 diff）。
- 其它所有插件文件（client.js、lib、package.json、scripts、README、evidence-index、command-outcome、management、overview、p0-*、model-dispatch-*、bridge.py、cordis.patch.yml）**零 diff**；既有测试文件（含 `test/org-model.test.js`）**零 diff**。
- `test/fixtures/p0-contract/{snapshot,valid-plan}.json` 是**工作树脏改动**，见 7.6：内容为手动生成器的随机 UUID/时间戳 churn，与 dispatch 无关；我独立验证全量测试不写这两个文件，`test/helpers/p0-generate-fixtures.js` 也无任何测试引用；建议提交前 `git checkout --` 回滚。

**边界**：

| 检查 | 证据 | 结论 |
| --- | --- | --- |
| 未装插件 | 已安装 `profiles/web/node_modules/dsh-agent-team/src/index.js` 的 git blob = `b6287b2e…`（仍是 ORG-001 之前的 0.5.6），已安装目录无 `org-model.js`；安装副本 mtime 13:38:17 | 未安装 |
| 未重启 | DSH Desktop 主进程 PID 82976 `StartTime=13:32:45`（早于任务 16:44）；16:35/17:00/17:06 均为其子进程 | 未见重启 |
| 未 npm install | 插件目录无 `node_modules`/`package-lock.json`；`pnpm-lock.yaml` 13:38:20、`package.json` 14:48:39 | 未装依赖 |
| 未改宿主配置 | `profiles/web/cordis.patch.yml` 16:31:24（早于 16:44）、`cordis.yml` 14:42:51、`package.json` 14:48:39 | 未改配置 |
| 只写工作区/临时目录 | 工作区无 `.agent-team-manager`；探针只写 `%TEMP%`（作者的临时工作区与我的探针目录均在此） | 符合 |

## 七、新发现与非阻断建议

1. **失败后重试成功时 `commandId` 不一致（探针 D8）**：失败路径 `register` 已登记（commandId C1），重试时 `dispatch` 仍生成新的 `commandId` C2，而 `register` 返回既有记录（duplicate）；响应里 `command.commandId=C2` 与 `outcome.commandId=C1` 不一致，并写入回执。按 requestId 归因不受影响，但审计字段自相矛盾。最小修订：`const registered = outcomes?.register?.(...)`，`commandId = registered?.commandId ?? commandId`（约 2 行）。
2. **"存活"口径差异**（第四节）：建议在契约/UI 文案中写明 `delivery.available` 是"可寻址"而非"已活"，并保留 `live` 字段；若产品坚持"非存活 409"，改动点确实只在 `mainDelivery`（约 2 行），但要同步改文档与测试。
3. **宿主 requestId 去重 + 本地回执淘汰的残余风险**：`dispatches` 上限 200/条目淘汰后，若调用方用**同一 requestId 换不同正文**再次下发，本地无回执 → 会投递；宿主 `hasPromptRequest` 命中旧 rpcId → 返回 `{accepted:true}` 但不投递新正文，插件会写成功回执。属调用方违反"requestId 唯一"约定的极端场景（需 ≥200 次或回执损坏），建议文档明确"requestId 必须全局唯一、不可复用"，或给宿主 requestId 加内容哈希命名空间（会牵动归因 rpcId 匹配，需一并设计）。
4. **`outcomes` 可选注入**：`outcomes?.register?.(...)` 在未注入时静默跳过，dispatch 仍投递并返回 `outcome:null`。生产 `index.js` 已注入，但建议缺省时 fail-closed（503）或至少在响应中显式 `outcome:null` 语义；当前与文档"缺省时仍可投递"一致，非阻断。
5. **dispatch 持有 org 写链**：投递在 `store.mutate` 串行链内执行，冷会话 resume 可能较慢且无超时；同一时刻的 org-bind/org-profile 会等待。与既有命令投递的阻塞尺度相当，建议后续评估超时或把投递移出写链（先把回执置为 pending 再投递），非阻断。
6. **p0 fixture 脏改动（与任务无关，建议提交前回滚）**：`snapshot.json`/`valid-plan.json` 的 diff 全是随机 UUID、temp 路径、`verifiedAt/observedAt` 时间戳；所有 fixtures（含未变的 canonical-golden/errors/incomplete）mtime 均为 **16:53:29**，说明是**手动执行 `test/helpers/p0-generate-fixtures.js`**（该脚本无任何测试引用）的一次生成，而非测试/插件代码写入（我实测全量测试前后哈希一致）。无 dispatch/org 内容。当前工作树脏文件在 003 作者窗口内（16:44–16:57），但无法归因到具体主体；建议提交前回滚，避免把随机 churn 带入阶段三封存。
7. **回执快照语义**：重放返回首次投递时的 `outcome` 快照（后续 `command-outcome` 可能已推进到 claimed/settled）；与 002 的幂等快照一致，UI 不要把它当实时状态（建议文档一句话）。
8. **`normalizeDispatchReceipt` 丢弃残缺条目**：残缺回执被丢弃后 requestId 可被复用（可能重投）；属"文件被手改/损坏"的极端场景，非阻断。

## 八、未核实项

1. **真实宿主端到端未跑**：本轮未安装、未重启；宿主证据来自 app.asar 静态阅读，插件侧来自内存 mock 与本地 `apply()` 路由。安装后建议按第五节/第 2 节的参数做一次真实 `org-dispatch` 冒烟（主会话冷/热各一次）。
2. **`@Remote` 装饰器在进程内直调的语义**：我确认了服务与方法的实现，以及既有 model-dispatch 已用同一种直调方式（`sessionController.modelCatalog()`）；但未在真实宿主中执行 `sessionController.prompt`，无法排除 Remote 包装在直调路径上的差异（静态阅读未发现包装改变返回值/抛错语义）。
3. **主会话投递后的 outcome 推进**：归因匹配依赖 `agent/inbox/claimed` / `agent/inbox/spliced` 的 `rpcId`；`agent-loop` 对 claimed 消息会 emit（我读了 `dsh-agent-loop/lib/index.js` L106），但主会话 followup 后的事件链未端到端验证，故 `registered → claimed → settled` 的最终推进未实证。
4. **跨进程并发**：单进程串行链已验（E4/E5）；多进程同时写同一 org.json 无文件锁，与既有实现一致。
5. **fixture 生成器执行者**：16:53:29 的生成器运行无法归因（同期有其它车道在 `%TEMP%` 跑测试）；只能确认不是本任务代码/测试路径写入。

## 九、复跑方法

```powershell
cd D:\技术研发部\agent-team
$env:TEAM_TEST_PYTHON="$env:LOCALAPPDATA\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
node projects\workbench-v08\artifacts\v08-org-003-review-probe.mjs
# 原始输出：projects\workbench-v08\artifacts\v08-org-003-review-utf8.txt

cd plugin\dsh-agent-team
$env:DSH_PROFILE_DIR="C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web"
$env:WORKBENCH_WORKSPACE_ID="b97b1daf-a1ab-43a4-a607-0c9572b4a241"
node --test test/org-dispatch.test.js test/org-model.test.js   # 36/36
node --test "test/*.test.js"                                   # 187/187
```

探针只在系统临时目录建/删工作区，不修改 src/test/账本/作者产物。宿主取证脚本只写 `%TEMP%\asar003`，未修改 app.asar。
