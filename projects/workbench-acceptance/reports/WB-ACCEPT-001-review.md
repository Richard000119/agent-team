# WB-ACCEPT-001「任务交付与用户验收最小闭环」独立复审

- 复审标签：`WB-ACCEPT-001-reviewer`
- 复审时间：2026-11-23 17:40–18:35（Asia/Shanghai）
- 复审对象：`plugin/dsh-agent-team` 候选源码，版本 `0.5.7`
- 复审性质：**只读复核**。除本报告外未改任何仓库文件；未安装、未部署、未重启宿主、未投递命令。全部临时探针脚本写在系统临时目录 `%TEMP%\wbacc\`，未落入仓库。
- 判定依据：**独立复跑**，不引用实现方/其他审核者的结论。

---

## 0. 结论

### **`approved`（附 3 条非阻断建议 + 1 条范围外说明）**

本次复审覆盖 6 项重点，逐项判定如下：

| # | 重点 | 判定 | 关键实测证据 |
|---|---|---|---|
| 1 | 诚实性（能否伪造验收） | **通过** | 后端对 6 类伪造/失效场景全部**拒绝**（409/400/404），无一静默接受；UI 在能力缺失时禁用全部控件并提示安装候选版本 |
| 2 | UI 措辞是否误导 | **通过** | 验收面板标注「独立于技术审核」，明写「未认证操作人身份」「不改变技术审核/账本状态」「不发送命令或证明执行链」；409/网络失败时**不显示**「已保存」 |
| 3 | 越权 | **通过** | 验收记录只落 `.agent-team-manager/management.json`；`tasks.json` 字节未变；工作区用 `registered.id` + 路径等同校验，body 里的 id 不能提权 |
| 4 | 正确性 | **通过（含 2 条非阻断建议）** | 指纹覆盖 sha256；证据形状与 `readEvidenceIndex` 一致；requestId 幂等 + 冲突 409 成立；并发写串行化后文件始终合法 JSON |
| 5 | 前端 | **通过** | 重复验收按钮已合并为一组、统一 `blocked`；能力缺失时**显式禁用并提示安装候选版本**，未静默隐藏 |
| 6 | 测试 | **通过（强）** | 17/17 变异体被杀死（含服务端 4 道闸门）；负例覆盖 confirmed/decision/幂等/跨租户/备注上限 |

**判定理由（三条）：**

1. **伪造路径被逐条堵死，且是「拒绝」而非「静默接受」。** 我在真实 tracker fixture 上复现了服务端 6 道闸门：指纹不符→409、产物未完整核实→409、任务不存在→404、未显式确认→400、非 tracker 工作区→403、slug 越界→404。**未发现任何一条能把「未保存」显示成「已保存」的路径。**
2. **UI 语义与后端语义一致，且失败时前端不会谎报成功。** 我用 React 测试替身真实渲染交付面板：能力缺失→两个按钮 `disabled=true` 且出现「请安装对应候选版本…此页不会伪装已保存」；服务端 409 / 网络抛错→**均不出现「已保存」**，改显示错误。
3. **测试具备真伪判别力，而非只跑 happy path。** 我对候选源码注入 17 个定向变异（删闸门、改指纹字段、改幂等、伪造 identityVerified、越权写账本等），**17/17 全部被测试杀死**。

### ⚠️ 范围外说明（不计入本结论）

- `test/relation-store.test.js` 中 `T2-03/T2-04：同一 requestId + 同载荷只产生 1 条记录` 一条失败。**该文件属并发执行者非本次范围**，对应实现文件 `src/relation-store.js` 本次未改动、未审查，故不计入本结论，也不作为本次的必改项。
- `test/project-identity.test.js` 单独复跑 **16/16 全绿**，与本次改动无耦合。

---

## 1. 独立复跑（真实输出）

### 1.1 环境

```
TEAM_TEST_PYTHON=<DSH 内置 Python>
DSH_PROFILE_DIR=C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web
node v24.17.0
```

> 说明：不设 `TEAM_TEST_PYTHON` 时 `test/host.test.js` 因 bridge 返回 500 而失败，属**环境问题，非缺陷**；本次复跑全程设置该变量。

### 1.2 本次范围内的两个验收测试文件

```
$ node --test --test-reporter=tap test/task-acceptance.test.js test/task-acceptance-route.test.js
# tests 9
# pass 9
# fail 0
# skipped 0
# duration_ms 1318.7796
```

### 1.3 全量测试套件

```
$ node --test --test-reporter=tap test/*.test.js
not ok 211 - T2-03/T2-04：同一 requestId + 同载荷只产生 1 条记录，第二次返回首次结果
# tests 231
# pass 229
# fail 1
# skipped 1
# todo 0
# duration_ms 27315.9316
```

**唯一失败项定位**：`test/relation-store.test.js:346`。单独复跑该文件 → 19 tests / 18 pass / 1 fail（与全量一致，非跨文件串扰）。**该文件属并发执行者非本次范围**，单独列出，不计入本结论。

### 1.4 范围外文件（单独列出）

```
$ node --test --test-reporter=tap test/relation-store.test.js
# tests 19 / # pass 18 / # fail 1 / # skipped 0        ← 唯一失败：T2-03/T2-04（并发执行者非本次范围）
$ node --test --test-reporter=tap test/project-identity.test.js
# tests 16 / # pass 16 / # fail 0 / # skipped 0
```

### 1.5 本次范围相关子集（含交付包一致性守卫）

```
$ node --test --test-reporter=tap test/command-outcome-client.test.js test/task-acceptance.test.js \
    test/task-acceptance-route.test.js test/manager-store.test.js test/management.test.js \
    test/management-rules.test.js test/client.test.js test/manager-client.test.js \
    test/evidence-index.test.js test/health-evidence.test.js test/host.test.js
# tests 52
# pass 52
# fail 0
# skipped 0
# duration_ms 2575.7358
```

其中 `test/command-outcome-client.test.js:457` 是**交付包一致性守卫**，逐字节断言：

```js
assert.equal(bundle, `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${source.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`)
```

→ **`lib/client.js` 与 `src/client.js` 严格同步**（第 6 项重点要求，已由仓库自带守卫 + 我的独立复核双重确认，见 §2.3）。

### 1.6 构建幂等性（独立复核 `lib` ↔ `src`）

```
$ node scripts/build.mjs          # 第一次
$ node scripts/build.mjs          # 第二次
after  2nd build: 2C4821FDAEBA3C7C3FD7E5F4EE8D4D6877B86DA18180DF961A90D14C96C7D19D
before my build: 2C4821FDAEBA3C7C3FD7E5F4EE8D4D6877B86DA18180DF961A90D14C96C7D19D
IDEMPOTENT: rebuild is byte-identical
```

两次构建产出**字节完全一致** → 交付包即源码的真实构建产物，无手工漂移。

---

## 2. 逐项重点复核

### 2.1 诚实性（最高优先级）—— 通过

#### 2.1.1 服务端闸门逐条复现

我按 `src/index.js:278-294` 的**原样逻辑**在真实 tracker fixture（真实 `agent_team.py` + 真实 `projects/<slug>/` 账本 + 真实 `bridge.py`）上复现：

| 场景 | 期望 | 实测结果 | 判定 |
|---|---|---|---|
| 指纹与当前提交不符 | 拒绝 | **409**「任务提交或交付原文已变化，请刷新后重新验收」 | ✅ 拒绝 |
| 声明产物缺失/未完整核实 | 拒绝 | **409**「交付原文未完整核实，暂不能验收」 | ✅ 拒绝 |
| 任务不存在 | 拒绝 | **404**「任务不存在或账本不可读」 | ✅ 拒绝 |
| `confirmed:false` | 拒绝 | **400**「请显式确认用户验收操作」 | ✅ 拒绝 |
| 未知 slug | 拒绝 | **404** | ✅ 拒绝 |
| 非 tracker 工作区 | 拒绝 | **403**「本版仅管理已授权的当前工作区…」 | ✅ 拒绝 |

**全部为「拒绝」，无一静默接受。**

#### 2.1.2 关键一致性（指纹真的能发现交付原文变化吗？——能）

用真实 CLI 创建的 fixture 实测：快照路径算出的指纹 == 验收路径算出的指纹 == 直接从账本文件算出的指纹（同一 sha256）。改动交付原文的**字节**后指纹立即改变 → 前端 `stale=true` → 面板显示「交付已变化，原验收已过期，请重新核对」，看板横幅显示「（验收过时）」，且再次提交被服务端 409 拒绝。

#### 2.1.3 「未保存」是否会被显示成「已保存」？——不会

我用 React 测试替身**真实渲染交付面板**（不是静态读字符串），驱动到后端的真实 `api()` 调用：

| 场景 | 是否出现「已保存」 | 实际呈现 |
|---|---|---|
| 保存成功 | ✅ 是 | 「用户验收已保存；技术审核、账本状态及执行链均未改变。」 |
| 服务端 409 拒绝 | ❌ **否** | 显示服务端错误「submission changed 409」 |
| 网络抛错 | ❌ **否** | 显示「network down」 |
| 保存成功但随后 `refresh()` 失败 | ✅ 是 | 「已保存」+ 另行显示快照失败 —— 记录**确已落库**，该表述成立 |

→ **后端失败时前端绝不谎报成功。**

#### 2.1.4 验收记录是否会篡改既有审核/状态？——不会

验收记录写入 `.agent-team-manager/management.json` 的 `data.taskAcceptances`，**与 `tasks.json` 完全分离**。测试第 5 条直接断言记录前后 `tasks.json` 字节不变，我独立复跑通过。

---

### 2.2 UI 措辞是否误导 —— 通过

真实渲染交付抽屉面板，取全部与「审核/通过/成功」相关的文案：

```
独立技术审核结论（账本记录）
通过 · 审核者：r · 2026/1/1 08:00:00
暂无审核意见
审核原始记录与历史
提交 / 审核原始账本
用户验收（独立于技术审核）
仅记录显式提交的用户验收意向；未认证操作人身份，不把聊天接受当作 GUI 操作，不改变技术审核/账本状态，不发送命令或证明执行链。
 我已核对交付原文与独立审核，确认记录本次选择
```

**判定：措辞一致且诚实。**

- 验收按钮文案是「**接受调查结论**」，**不是**「通过审核」「验收通过」「确认完成」。
- 技术审核结论单独成块（「独立技术审核结论（账本记录）」），与验收块并列且明确标注「用户验收（**独立于技术审核**）」。
- 免责句逐项否定了可能被误读的四件事：身份未认证 / 聊天接受≠GUI 操作 / 不改技术审核与账本状态 / 不发送命令、不证明执行链。
- 页面底部既有约束仍在：「任务完成以账本及审核证据为准；此面板不是后台调度器。」

**身份措辞准确**：记录字段 `identityVerified:false`（`src/manager-store.js:22`），UI 明写「未认证操作人身份」——**未把「未经认证」写成「已认证」**。

---

### 2.3 越权 —— 通过

- **工作区授权**：`src/index.js:283` 用 `resolveWorkspace(ctx.workspaceRegistry, registered.id, config.workspaceRoot)`；`src/core.js:14-19` 独立校验解析后的真实路径与配置的 tracker 根**路径全等**，否则 403。body 里的 `workspaceId` 仅作选择器，不作授权依据。
- **记录落点**：`{...body, workspaceId: workspace.id}`（`src/index.js:292`）——展开在先、覆盖在后，客户端伪造的 `workspaceId` **必被服务端解析出的 id 覆盖**。
- **跨租户隔离**：实测同 `requestId` 在不同 workspace/slug 下互不可见；`taskAcceptances(workspaceId,slug)` 按 `(workspaceId, slug)` 过滤。
- **不触碰既有审核/状态**：验收记录是**独立追加**的记录，不写 `review`、不改 `status`、不写 `tasks.json`。

---

### 2.4 正确性 —— 通过（含 2 条非阻断建议）

- **指纹字段**：`taskSubmissionKey`（`src/management.js:5-11`）覆盖 `title / description / acceptance_criteria / artifacts / summary / review /` 证据行的 `{path,status,sha256}`。实测改动 sha256 或 `review` 均会改变指纹。
- **证据形状一致**：`evidence.tasks[].artifacts[].status` 与 `readEvidenceIndex` 实际返回一致（`ok|missing|invalid-path|unreadable|too-large`），我逐个 fixture 复核无偏差。
- **证据形状读取点一致**：`src/index.js:289` `evidence.tasks.find(row=>row.id===task.id)` 与 `src/management.js` 的用法同源，未出现「读 `evidence.tasks[].artifacts[].status` 却拿到 `summary` 结构」的错配。
- **requestId 幂等与冲突**：同 `requestId` + 同载荷 → 返回首次记录、只留 1 行（并发 `Promise.all` 亦然）；同 `requestId` + 不同载荷 → **409**「同一请求ID不能用于不同验收操作」。幂等键作用域为 `(workspaceId, requestId)`，跨 slug 复用同 id 会被判冲突（偏保守，安全方向正确）。
- **并发写安全**：`managerStore` 用 `chain` 串行化 + 临时文件 + `rename` 原子替换。实测 30 路并发写 → 30 行、无丢失、`requestId` 与 `id` 均唯一；20 路并发混合写（10 验收 + 10 context）→ 全部落盘且 context 未被覆盖；**并发后 `management.json` 仍是合法 JSON**；写入进行中的读取会等待链路 settle，不读到半写状态。
- **备注上限**：>4000 字符 → 拒绝（4000 边界内正常）；非字符串备注归一为 `''`。

---

### 2.5 前端 —— 通过

**Captain 侧修复的验证（第一处）**：审查期间 `src/client.js` 曾存在两组验收按钮（禁用条件不一致，旧后端下第二组仍可点击但无效）。当前源码已合并为**一组**：

```js
// src/client.js:1631
const blocked = busy || !form.acceptanceConfirm || !view || !capable || !workspace?.tracker
// src/client.js:1640
h('div',{className:'atw-row'},button('接受调查结论',()=>saveTaskAcceptance(task,'accepted'),blocked,'atw-primary'),
                            button('要求修改',()=>saveTaskAcceptance(task,'changes_requested'),blocked))
```

实测（真实渲染，后端 `capabilities` **不含** `task-acceptance`）：

```
看板横幅：当前后端不支持验收记录；请安装对应候选版本后再操作。此页不会伪装已保存。
抽屉面板：同上告警（role="alert"）
"接受调查结论" exists=true  disabled=true
"要求修改"     exists=true  disabled=true
```

→ **未静默隐藏**，而是显式禁用 + 明确提示安装候选版本，正是第 5 项重点所要求的。

---

### 2.6 测试 —— 通过（强）

#### 2.6.1 变异测试（真伪判别力）

我把候选源码复制到临时目录，注入 **17 个定向变异**，分别跑两个验收测试文件：

```
KILLED | M1  去掉 confirmed!==true 校验            | pass=4 fail=2
KILLED | M2  去掉 decision 白名单                  | pass=4 fail=2
KILLED | M3  去掉幂等查找（previous=null）          | pass=4 fail=2
KILLED | M4  允许同 requestId 不同载荷              | pass=4 fail=2
KILLED | M5  指纹忽略产物 sha256                   | pass=4 fail=2
KILLED | M6  指纹忽略 review                       | pass=4 fail=2
KILLED | M7  stale 恒为 false                      | pass=4 fail=2
KILLED | M8  去掉 workspace 过滤（跨租户泄漏）      | pass=4 fail=2
KILLED | M9  去掉 slug 过滤（跨项目泄漏）           | pass=4 fail=2
KILLED | M10 去掉备注 4000 上限                    | pass=4 fail=2
KILLED | M11 非字符串备注不再归一                   | pass=4 fail=2
KILLED | M12 identityVerified 谎报为 true           | pass=4 fail=2
KILLED | M13 source 标签被篡改                     | pass=4 fail=2
KILLED | M15 去掉服务端「产物未核实」闸门          | pass=5 fail=1
KILLED | M16 去掉服务端指纹校验                    | pass=5 fail=1
KILLED | M17 去掉服务端工作区守卫                  | pass=5 fail=1
KILLED | M18 去掉服务端「任务不存在」404            | pass=5 fail=1

KILLED=17  SURVIVED=0
```

**17/17 全部被杀死。** 其中 M15–M18 这 4 个服务端闸门正是由新增的 `test/task-acceptance-route.test.js` 兜住的 —— 补测前它们是**存活变异**（SURVIVED），补测后全部被杀。

补充：我另用**真实 ESM 写入**注入了一个「向 `projects/<slug>/tasks.json` 追加字节」的变异体，测试**失败**（pass=0 fail=2）→ 「不触碰 tracker 账本」这条断言确实有判别力，不是空断言。

#### 2.6.2 负例覆盖

- `confirmed:false` → 拒绝（匹配 /确认/）
- `decision:'maybe'` → 拒绝（匹配 /结论/）
- 同 `requestId` 不同载荷 → 409（匹配 /请求ID/）
- 备注 >4000 → 拒绝（匹配 /4000/）
- 跨 workspace / 跨 slug 隔离
- 并发 `Promise.all` 同 requestId → 只 1 行
- 记录前后 `tasks.json` 字节不变
- 指纹对 sha256 / review 的敏感性；`stale` 新鲜与过期的双向语义

#### 2.6.3 交付包同步

由 `test/command-outcome-client.test.js:457` 的逐字节守卫 + §1.6 的构建幂等性独立确认（两次构建字节一致）。

---

## 3. Captain 侧三处改动的逐条判定

| # | 改动 | 位置 | 判定 | 依据 |
|---|---|---|---|---|
| **1** | 删除重复的验收按钮行（原 1630 与 1635 两组控件，禁用条件不一致，旧后端下第二组仍可点击但无效），合并为一组并统一 `blocked`（busy / 未勾选确认 / 无视图 / 能力缺失 / 非 tracker），区块内显示后端不支持告警 | `src/client.js:1631,1635,1640` | **✅ 通过** | 我在审查期间**独立复现了该缺陷**（两组按钮禁用条件不一致）并已上报；当前源码已合并为单一 `h('div',{className:'atw-row'},...)`，两个按钮共用同一 `blocked`。真实渲染实测：能力缺失时两按钮 `disabled=true`，且看板与抽屉均出现「请安装对应候选版本…此页不会伪装已保存」。 |
| **2** | `task-acceptance` 路由改用已授权的 `registered.id` 而非 `body.workspaceId` | `src/index.js:283` | **✅ 通过（附澄清）** | `resolveWorkspace(ctx.workspaceRegistry, registered.id, config.workspaceRoot)` → `src/core.js:16-17` 以 `registry.get(id)` 取出后**独立校验 realpath 与配置 tracker 根全等**，不等则 403。body 的 `workspaceId` 只是选择器、不是授权依据；且记录落库时 `workspaceId: workspace.id` 覆盖在 `{...body}` 之后（`src/index.js:292`），客户端伪造值必被覆盖。变异测试 M17（去掉工作区守卫）被 `task-acceptance-route.test.js` 杀死。**说明：这是与 `context-save`/`attention` 一致的既有模式，本次并非新增授权模型。** |
| **3** | 新增 `test/task-acceptance-route.test.js`（4 条，端到端经 tracker bridge） | `test/task-acceptance-route.test.js` | **✅ 通过** | 独立复跑 **4/4 全绿**（duration 1273.5 ms）。4 条分别覆盖：非 tracker 工作区被拒、任务不存在 404、指纹不符 409、未显式确认被拒。**该文件是我审查期间新增的（超出我最初的 6 文件范围），我已按 Captain 要求纳入复审并重跑全部结论。** 其价值已被变异测试量化：M15–M18 这 4 个服务端闸门变异在补测前全部存活，补测后全部被杀。 |

> 另：`test/task-acceptance.test.js`（5 条，范围内）复跑全绿；`package.json` 版本 `0.5.7` 与 `capabilities` 数组新增 `'task-acceptance'` 均已核对。

---

## 4. 发现（findings）

### 无阻断项（blocker / high / medium）

本次复审**未发现**会导致「伪造验收」「谎报已保存」「越权写入」「篡改既有审核」或「测试形同虚设」的缺陷。

### 非阻断建议

#### N-1　项目级证据读取失败的**原因**被丢弃，用户只看到「用户验收记录不可用」

- **严重度**：low
- **问题**：`src/index.js:331` 在按项目读取证据失败时写入 `project.acceptanceError = error.message`，但 **`src/client.js` 中完全没有出现 `acceptanceError` 这个标识符**（全文件检索为 0 命中）。前端因此只能显示笼统的「用户验收记录不可用」，**不告诉用户到底为什么不可用**。
- **证据**：
  - `src/index.js:331` → `}catch(error){project.acceptanceError=error.message}`
  - `src/client.js` → `Select-String 'acceptanceError'` → **0 命中**
  - `src/client.js:1634` → 状态文案 `!view ? '用户验收记录不可用' : ...`
- **已实测确认**：我构造了一个 `tasks.json` 格式损坏的项目，证据读取抛 `EVIDENCE_LEDGER_INVALID 任务账本格式错误：需要 tasks 数组`；该项目的 `userAcceptance` 整体缺失（**fail-closed，不伪造记录**），其余项目不受影响 —— 行为正确，**仅缺原因回显**。
- **要求修复**：在验收面板中回显 `project.acceptanceError`（例如状态行追加「原因：…」），使「不可用」可诊断。不修不影响正确性。
- **判定**：**建议修复，不阻断**。当前形态已满足诚实性要求（明确说「不可用」，且按钮禁用，不伪装成功）。

#### N-2　对「从未技术审核」与「未声明产物」的任务，允许记录用户验收

- **严重度**：low
- **问题**：服务端闸门只校验**交付原文是否被完整核实**与**指纹是否匹配**，未要求任务**已存在独立技术审核记录**；同时 `evidenceStatus='no-declared-artifacts'`（`artifacts: []`）不触发任何产物校验。
- **证据**：
  - `src/index.js:288-291` —— 闸门只有产物状态检查与指纹检查，无 `task.review` 存在性检查
  - 实测 S1：`review: null` 的任务 → 服务端 **ALLOWED**（记录写入成功）
  - 实测 S2：`artifacts: []` 的任务 → 服务端 **ALLOWED**（**未核实任何产物**即记录成功）
- **为什么不算阻断**：这**不构成伪造**。验收记录显式标注「独立于技术审核」「未认证操作人身份」，且技术审核结论在 UI 中另块独立展示（§2.2）。用户「接受调查结论」是**独立于**技术审核的主观意向，本就不要求先有技术审核；而「未声明产物」在 evidence-index 的既有语义里是「**未声明 ≠ 缺失**」（`src/management.js:140-146` 明确如此处理），把「未声明」当作「缺失」来阻断会与既有契约冲突。
- **要求修复**：建议在验收面板对这两种情形补充一句限定说明（例如「本任务尚无独立技术审核记录」/「本任务未声明产物，本次验收未核实任何产物原文」），让用户知道自己这次「接受」的证据强度。不修不影响诚实性下限。

#### N-3　`too-large` 产物的指纹绑定的是「路径+状态+大小」而非内容字节

- **严重度**：low
- **问题**：`MAX_SHA_BYTES = 8 MiB`，超限产物 `sha256` 记为 `null`（`src/evidence-index.js`）。因此 `taskSubmissionKey` 的 `bytes` 段对该产物只绑定 `{path, status, sha256:null}`，**改动这批产物的内容不会改变指纹**。
- **证据**：
  - `src/management.js:9` → `bytes:evidence?.artifacts?.map(row=>({path:row.path,status:row.status,sha256:row.sha256}))`
  - 实测 S3：9 MiB 产物 → `status='too-large'`, `sha256=null` → 服务端 **409 拒绝**（闸门拦住了它，**不会**被验收）
  - 实测 S4：改写该产物字节后指纹不变（`e0e7954a…`）
- **为什么不算阻断**：因为 `too-large` 的产物**根本进不了验收路径** —— `src/index.js:290` 的「产物未完整核实」闸门先一步 409 拒绝。指纹绑定弱点在可验收路径上不可达。
- **要求修复**：无需修复。若未来放宽 `too-large` 的可验收性，须同步把内容摘要纳入指纹。

### 范围外（不计入结论）

#### O-1　`test/relation-store.test.js` 一条失败

- **证据**：`test/relation-store.test.js:346` — `T2-03/T2-04：同一 requestId + 同载荷只产生 1 条记录，第二次返回首次结果`
- **实测**：单独复跑该文件 → 19 tests / 18 pass / 1 fail，与全量套件的唯一失败项一致。
- **判定**：**该文件属并发执行者非本次范围**，对应实现 `src/relation-store.js` 本次未改动、本次未审查。**不计入本结论，不作为本次的必改项。**

---

## 5. 复审方法与可复核性

### 5.1 手段

| 手段 | 用途 |
|---|---|
| `node --test --test-reporter=tap` | 独立复跑全部测试（未引用任何他人结论） |
| 真实 tracker fixture（真实 `agent_team.py` + 真实 `projects/<slug>/` + 真实 `bridge.py`） | 端到端复现服务端闸门与指纹一致性 |
| 变异测试（17 个定向变异体） | 量化测试文件的真伪判别力 |
| React 测试替身真实渲染交付面板 | 验证用户**实际看到**的文案与按钮禁用态，而非静态读字符串 |
| `git diff`（仅限本次范围文件） | 变更面确认 |
| `node scripts/build.mjs` × 2 + SHA-256 比对 | 交付包一致性（幂等） |

### 5.2 边界声明

- 全程**未修改任何仓库文件**。唯一写入的是本报告 `projects/workbench-acceptance/reports/WB-ACCEPT-001-review.md`。
- 全部临时探针脚本位于 `%TEMP%\wbacc\`，未落入仓库；临时 fixture 位于 `%TEMP%\wbacc-fixture2\` 与 `%TEMP%\wbacc-fin-*\`，均已清理。
- 唯一一次对仓库的写入性命令是 `node scripts/build.mjs`（为核验交付包一致性）。**该命令为幂等**：连续两次构建产出 SHA-256 完全相同（`2C4821FD…D19D`），证明 `lib/client.js` 此前即 `src/client.js` 的正确构建产物，**未引入任何实质改动**。
- 未安装、未部署、未重启宿主、未投递任何命令、未修改账本或并发执行者的任何文件。

---

## 6. 结论签署

**`approved`** —— 本次「任务交付与用户验收最小闭环」在诚实性、UI 语义一致性、越权防护、正确性、前端可用性、测试判别力六个维度**全部通过**；Captain 侧的三处修复**逐条复核通过**；变异测试 **17/17 全杀**，证明测试不是 happy path 摆设。

遗留 **3 条非阻断建议**（N-1 原因回显、N-2 证据强度限定说明、N-3 `too-large` 指纹绑定，后者当前不可达）建议在下个迭代处理，**不构成发布阻塞**。

唯一失败项 `test/relation-store.test.js:346` **该文件属并发执行者非本次范围**，单独列出，不计入本结论。

---

*复审产出：独立复跑实测输出 + 17 变异体结果 + 6 条服务端闸门复现 + 前端真实渲染证据。复审过程未采信任何实现方或其他审核者的结论。*
