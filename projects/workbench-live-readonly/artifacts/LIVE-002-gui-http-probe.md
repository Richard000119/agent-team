# LIVE-002 GUI 与 HTTP 入口只读可观测性探测

- **任务**：LIVE-002 — 只读探测 GUI 与 HTTP 入口可观测性（项目 `workbench-live-readonly`）
- **角色 / assignee**：`test_engineer` / `LIVE-002-test-engineer-594369d5-bb8d-4ea6-9fb8-84a6fbac7a88`
- **真实 DSH_SESSION_ID（环境变量实读）**：`594369d5-bb8d-4ea6-9fb8-84a6fbac7a88`
- **cwd**：`D:\技术研发部\agent-team`
- **时区**：China Standard Time（UTC+08:00）；本文所有时间均为 +08:00 本地时间，日志原文 UTC 已换算并标注
- **版本**：**rev.2**（2026-11-20 窄修；rev.1 被独立 Reviewer `f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` 裁决 REJECT，按其 `reports/live-002-review.md` 只改两处实质问题 + 三项表述/卫生项，未重做探测。修订明细见 §13）
- **执行窗口**：① 首次 `task.started` = 2026-11-20T18:02:30+08:00 → rev.1 落盘 2026-11-20T18:07:58+08:00；② 独审 REJECT = 2026-11-20T18:13:29+08:00；③ rev.2 重启 = 2026-11-20T18:14:36+08:00 → rev.2 落盘 2026-11-20T18:18:17+08:00
- **性质**：纯只读。未启动/重启 DSH、未启动任何替代 server、未安装/卸载插件、未写任何宿主配置文件、未打开或修改 `app.asar`、未刷新或点击浏览器界面、未发 POST/PUT、未请求任何非 127.0.0.1 地址。
- **唯一写入位置**：`projects/workbench-live-readonly/artifacts/`（本文件、`LIVE-002-evidence.json`、5 个探测/生成/自检脚本、3 个机器写入的中间 JSON）

> **证据分层约定**：本文严格区分三层 —— 【代码事实】= 插件源码/包内容；【配置事实】= 宿主配置文件与注册状态文件；【运行时可观测事实】= 进程监听、HTTP 应答、日志。**不得用上一层推断下一层。**

---

## 0. 一句话结论

既有 GUI URI `http://127.0.0.1:43129` **在 TCP/HTTP 层可达**：18:02:52.514 建连成功（285.591 ms），监听者为本机 PID 345128 `DSH Desktop.exe`（启动于 2026-11-20T09:22:17.118），匿名 `GET /` 于 18:03:07.075 得到 **HTTP 401**。因此**只能说“进程在监听、HTTP 栈在应答”**，**不能**说页面已渲染、更不能说加载了候选包。

工作台注册文件仍把 `local-dev/dsh-agent-team` 记在 `added` 与 `pinned` 中，但该文件**只有 id 级信息，没有 version / hash / 内容指纹字段**，`profile/package.json` 也只记 `file:` 路径（文件名里的 `0.5.1` 新旧两包相同）——**无法区分**当前注册的是旧包还是候选包。

`harness.log` 中 `dsh-agent-team` 相关行共 28 条，**全部早于本次宿主进程启动（09:22:17）**，其中 18 条是旧版运行期的 `team request failed: 不支持的操作`；候选特有 token（`model-dispatch` / `modelDispatch` / `p0-contract` / `p0-adapter` / `p0-store` / `p0-read` / `DISPATCH_DISABLED` / `CHOICE_REQUIRED` / `MODEL_SERVICES_UNAVAILABLE`）在 34543 行内**0 命中**。→ **未观察到**候选能力被加载的证据（不等于“不存在”）。

---

## 1. 结论速览（按问题编号）

| # | 问题 | 结论 | 证据等级 |
|---|---|---|---|
| Q1 | GUI URI 是否可达 | **可达**：TCP 18:02:52.514 成功；HTTP `GET /` 18:03:07.075 → 401。可达**只**证明进程在监听，**不**证明加载候选 | 运行时可观测事实（已证实） |
| Q2 | 工作台注册状态 | 仍注册：`added` 与 `pinned` 均含 `local-dev/dsh-agent-team`；`active=null`；**无 version/hash 字段 → 无法区分新旧包** | 配置事实（已证实） |
| Q3 | harness.log 相关事件 | 28 条，全部早于本次进程启动；当前进程运行内 **0 条**；候选能力 token **0 命中** → **未观察到** | 运行时可观测事实（部分证实 / 部分未观察到） |
| Q4 | 匿名 HTTP 探测 | 10 个端点各 1 次：**9×401、1×404**；401 **仅**证明匿名请求未被接受 | 运行时可观测事实（已证实） |
| Q5 | 可证实 / 必然无法证实 | 见 §7 | 结论 |

---

## 2. Q1 — 既有 GUI URI 的可达性

### 2.1 TCP 连接（时点 2026-11-20T18:02:52.514+08:00）

```text
TCP_CONNECT=ok
TCP_CONNECT_MS=285.591
TCP_REMOTE=127.0.0.1:43129
TCP_LOCAL=127.0.0.1:62870
AT=2026-11-20T18:02:52.514+08:00
```

### 2.2 监听者身份（同一时点）

```text
LocalAddress  : 127.0.0.1
LocalPort     : 43129
State         : Listen
OwningProcess : 345128
PID=345128
PROC_NAME=DSH Desktop
PROC_PATH=C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\DSH Desktop.exe
PROC_START=2026-11-20T09:22:17.118+08:00
```

- 绑定地址为 **127.0.0.1**（仅回环），不是 `0.0.0.0`。
- 该进程启动于 **09:22:17**，早于本任务与 LIVE-001；**本任务未启动、未重启任何进程**（`harness.log` L20150 的最后一次 `[desktop] starting` = `2026-11-20T01:22:17.109Z` = 本地 09:22:17.109，与 `PROC_START` 一致）。

### 2.3 HTTP 状态码（时点 2026-11-20T18:03:07.075+08:00）

```text
GET http://127.0.0.1:43129/  →  HTTP 401
body(68 B) = dsh web authentication required; reopen the URL printed by dsh web.
headers = cache-control: no-store; content-type: text/plain; charset=utf-8
```

### 2.4 解释边界（必须连同结论一起读）

- TCP 成功 + HTTP 有应答 = **端口在监听、HTTP 栈在跑**。这**只**证明进程存活与监听。
- **可达不证明加载了候选**：候选包从未安装（§6 已装目录仍是 14 文件，9 个候选独有文件全部缺失），进程自 09:22:17 起未重启，因此即使页面可用，其提供的也只可能是旧版 `lib/client.js`（99271 B）而非候选 `lib/client.js`（182440 B）。
- `GET /` 返回 401 而不是 HTML：**连 GUI 外壳页面本身都不对匿名请求开放**，故无浏览器自动化、无凭据时无法读取任何页面内容。

---

## 3. Q2 — 工作台注册状态文件的实际内容

**文件**：`C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\desktop-workbenches\state.json`
**读取时点**：2026-11-20T18:03:12.248+08:00；**字节数**：1506 B；**mtime**：2026-11-20T17:47:54.367+08:00；**SHA256**：`5d8a961f51679b3c5444ffca2230994821dcc9eb577df896733641ea964da916`

```json
{"revision":150,"state":{"favorites":[],"hiddenWorkspaces":{},"version":1,"added":["local-dev/dsh-dev-workbench","local-dev/dsh-agent-team"],"pinned":["local-dev/dsh-dev-workbench","local-dev/dsh-agent-team"],"active":null,"sessionBindings":{"session-f39f7c5c-0c39-4dfd-a80c-e3306775d1ab":"local-dev/dsh-dev-workbench","session-e3353cb8-6fcf-44e3-ad84-b3070b6e1acb":"local-dev/dsh-dev-workbench","session-96a9276a-808a-4edb-ba82-3afda44f8112":"local-dev/dsh-dev-workbench","session-63843fc2-825a-4690-bb00-3dadd1356cf8":"local-dev/dsh-dev-workbench","session-a420428b-b5ea-43b2-9a29-b3a7f575aebd":"local-dev/dsh-dev-workbench","session-85a9d1e8-dd05-494a-95e9-823e0661b69d":"local-dev/dsh-dev-workbench","session-f49391a2-3cfe-4c73-a3e3-63070b2d4f7e":"local-dev/dsh-dev-workbench","session-535dfd1a-ec50-4698-90f1-d98bb6eeb2c3":"local-dev/dsh-dev-workbench","session-555c8276-d1a1-4976-a096-a56aa947342c":"local-dev/dsh-dev-workbench","session-c9b1bd89-3bdb-4a3c-a3c5-77ee29473d9a":"local-dev/dsh-dev-workbench","session-01b182ce-54df-417a-b294-956af007a1a3":"local-dev/dsh-dev-workbench","session-eca11d14-70d7-40d7-8b4d-68dcbd76b94f":"local-dev/dsh-dev-workbench","session-fca79990-dbec-4982-8101-281ea0004d1e":"local-dev/dsh-dev-workbench","session-68d71656-a176-428f-acac-b982bf57a647":"local-dev/dsh-dev-workbench","session-cc4d1b44-ad73-4acd-9019-875846966764":"local-dev/dsh-dev-workbench"},"recentSessions":{"local-dev/dsh-dev-workbench":"session-cc4d1b44-ad73-4acd-9019-875846966764"},"notes":{}}}
```

### 3.1 字段级判定

| 判定项 | 实测 |
|---|---|
| `local-dev/dsh-agent-team` 是否仍注册 | **是**：出现在 `state.added` 与 `state.pinned` 两个数组中 |
| pinned 状态 | **是**：`pinned` 数组第 2 项即 `local-dev/dsh-agent-team` |
| added 状态 | **是**：`added` 数组第 2 项 |
| 当前是否有活动工作台 | `active` = **null** |
| 是否有 GUI 会话绑定到该工作台 | **否**：`sessionBindings` 共 15 条，取值集合 = `["local-dev/dsh-dev-workbench"]`，**无一指向** `local-dev/dsh-agent-team` |
| 是否有 `version` 字段 | **没有**：`state` 的键仅 `favorites` / `hiddenWorkspaces` / `version` / `added` / `pinned` / `active` / `sessionBindings` / `recentSessions` / `notes`；其中 `version` 恒为 `1`，是**该状态文件的 schema 版本**，不是插件版本 |
| 是否有 `hash` / 内容指纹字段 | **没有**：`added` / `pinned` 是纯字符串数组，元素形如 `local-dev/dsh-agent-team`，未附带任何摘要 |
| 是否有其它可区分新旧包的字段 | **没有**。`revision`=150 是文件自增修订号；`notes` 为空对象 |

### 3.2 跨文件核对：其它登记位置也不带指纹

| 位置 | 实测内容 | 能否区分旧包/候选 |
|---|---|---|
| `profile/package.json` → `dependencies.dsh-agent-team` | `file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz` | **不能**：只有 `file:` 路径；文件名版本段 `0.5.1` 两包相同，且未记录 hash/integrity |
| 同上 → `dsh.profile.bundles` | 含 `dsh-agent-team`（共 15 项） | **不能**：仅包名 |
| `desktop-storage.json` → `dsh-desktop-workbenches.known-providers.v1`（`local-dev/dsh-agent-team` 条目） | 字段 = `id`、`sourcePackage`、`title`、`description`、`category`、`repository`、`screenshot`；title=`团队指挥台`，category=`其他`，sourcePackage=`dsh-agent-team` | **不能**：只有展示元数据（标题/描述/分类/仓库/截图），无 version/hash（指纹类字段命中数 = 0） |
| 同上 → `dsh-desktop-workbenches.introduced-local.v1` | `["local-dev/dsh-dev-workbench", "local-dev/dsh-agent-team"]` | **不能**：仅 id 列表 |
| 同上 → `dsh-desktop-workbenches.native-location.v1` | `{"sessionId": "session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9", "workspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5"}` | **不能**：仅 sessionId / workspaceId 定位；且该值随宿主活动改写（此为生成时快照） |
| 同上 → `dsh-agent-team.manager.v1` | `{"mode": "project", "workspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5"}` | **不能**：仅 mode / workspaceId |
| `.dsh-market/state.json` | `disabled` = ["dsh-dev-workbench"] | **不能**：只表达启用/禁用，未禁用 `dsh-agent-team` |

**登记面完整性（rev.2 补齐）**：`desktop-storage.json`（99061 B，产物生成时重读于 2026-11-20T18:18:17.949+08:00，文件 mtime 2026-11-20T18:18:16.471+08:00）中 `dsh-desktop-workbenches.*` 键共 **3** 个，另有 **`dsh-agent-team.manager.v1`**，合计 **4 处**工作台登记面，全部列于上表；其中 `known-providers` 含 `local-dev/dsh-agent-team` 的展示元数据，但**不含 version/hash/摘要**。

> **该文件是活的**：18:14:16.636 首次读取与 2026-11-20T18:18:17.949+08:00 生成时重读之间，宿主改写了它（mtime 与 `native-location` 的 `sessionId` 均变化）；本表取值以生成时那次读取为准。

> **明确结论**：就本机可读的注册/状态文件而言，`local-dev/dsh-agent-team` 的注册身份**只到 id 级**。**同版本号（0.5.1）且无 hash 字段，故无法区分该注册指向的是已装旧包还是候选包**；任何“GUI 已加载候选”的推断都无法从这些文件得到支持。

---

## 4. Q3 — harness.log 中与 dsh-agent-team 相关的最近事件

### 4.1 文件位置（rev.2 更正：LIVE-001 的记录无误，是我的路径试探）

- **LIVE-001 记录的路径是正确的**：其 rev.3 的 D-8（md L203）与 evidence `runtimeObservability.harnessLog.path`（L654）都是 `C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log`；对其两份产物检索 `harness\logs`、`$DSH_HOME\logs` 均 **0 命中**。
- LIVE-001 的命令索引 **C-23/C-24**（md L387–L388）只写了裸文件名 `harness.log`（简写未带目录）——**这是命令简写，不是它记录的路径**。
- 我（rev.1）把这条简写误读成“LIVE-001 记录了 `…\harness\logs\…`”，随后按 `$DSH_HOME\logs` 这个**我自己假设的**路径去试探：该路径确实不存在（18:03:31.081，`Test-Path` = False），`$DSH_HOME\logs` 下仅有 1 个 2026-11-11 的 26360 B startup 日志。
- **结论**：本次只是一次“按假设路径试探”的路径自证，**不是 LIVE-001 的记录错误，也不是环境变化**；错误归属为**本产物的误判**（详见 §8.1 更正 M-1）。实际日志位置就是 LIVE-001 记录的 `dsh-desktop\logs\harness.log`。

**文件快照**（读取时点 2026-11-20T18:04:09.371+08:00）：

- 字节数：**5793185 B**（扫描时点实读；产物生成时再次 `Get-Item` 已增至 5848017 B —— 该文件在宿主运行中持续增长）
- 行数：**34543 行**
- 首行时间：`2026-09-07T03:41:29.602Z`（日志首行为 `[desktop] starting ...`，无统一 `[时间戳]` 前缀）；末行时间：**2026-11-20T18:01:55.309+08:00**（原文 `2026-11-20T10:01:55.309Z`）
- **未计算 SHA256**：宿主进程持有该文件，`Get-FileHash` 于 18:03:51.821 报“正由另一进程使用”。本任务**未**复制、未解锁、未轮转该文件，故此处不给 hash，只给字节数/行数/末行时间。

### 4.2 分组计数（只读全文扫描，机器写入 `LIVE-002-harness-log-scan.json`）

| 分组 | 命中行数 | 首次行号 | 末次行号 | 末次时间 | 说明 |
|---|---|---|---|---|---|
| `dsh-agent-team` | 28 | 177 | 19364 | 2026-11-19T18:04:05.916+08:00 |  |
| 候选：`model-dispatch` / `modelDispatch` | 0 | — | — | — | **0 命中** |
| 候选：`p0-contract` / `p0-adapter` / `p0-store` / `p0-read` / `p0-api` | 0 | — | — | — | **0 命中** |
| 候选：`DISPATCH_DISABLED` | 0 | — | — | — | **0 命中** |
| 候选：`CHOICE_REQUIRED` | 0 | — | — | — | **0 命中** |
| 候选：`MODEL_SERVICES_UNAVAILABLE` | 0 | — | — | — | **0 命中** |
| `workbench`（不限插件） | 203 | 3841 | 34195 | 2026-11-20T17:41:17.741+08:00 |  |

### 4.3 `dsh-agent-team` 的 28 条命中逐类拆解

| 类别 | 条数 | 末条时点 | 原文（摘录） |
|---|---|---|---|
| 旧版运行期业务告警 | 18 | 2026-11-19T18:04:05.916+08:00（L19364，原文 `2026-11-19T10:04:05.916Z`） | `warn dsh-agent-team: team request failed: 不支持的操作` |
| **另一个包** `@nanmicoder/dsh-agent-teams` 的装载失败/移除链（2026-09-11） | 10 | 2026-09-11（插件恢复流程） | `DSH entry failed: ... failed to apply loader entry agent-teams (@nanmicoder/dsh-agent-teams)` / `[plugin-recovery] removing @nanmicoder/dsh-agent-teams` 等 |

> 上述 10 条属于**包名不同**的旧插件（`dsh-agent-teams`），**不得**计入 `dsh-agent-team` 的运行证据。

### 4.4 与“候选特有能力的加载”直接相关的判定

- 本次宿主进程（最后 boot = L20150，`2026-11-20T01:22:17.109Z` = 本地 **09:22:17.109**）**启动之后**，日志中 `dsh-agent-team` 命中行数 = **0**。
- 全日志 34543 行内，候选特有的 `model-dispatch` / `p0-contract-v1` / `DISPATCH_DISABLED` / `CHOICE_REQUIRED` / `MODEL_SERVICES_UNAVAILABLE` **0 命中**。
- 相邻事实（**不用于推断候选**）：当前进程运行期反复出现 `warn root: patch: entry "dsh-dev-workbench" not found`（末条 2026-11-20T17:41:17.741+08:00），是对 **`dsh-dev-workbench`** 的 patch 条目缺失告警；**没有**出现针对 `dsh-agent-team` 的同形告警。—— 这**不能**证明 `dsh-agent-team` 的 bundle patch 已生效，只说明“没有同形的报错”。

> **结论（措辞受限）**：在可读日志范围内，**未观察到**候选特有 `model-dispatch` / `p0-contract-v1` 能力被加载的任何迹象。这是**未观察到**，**不是**“不存在”的证明：候选从未安装，本就不会出现其运行期日志；而插件装载成功也不一定写日志。

### 4.5 凭据纪律说明

- 日志中存在包含 Web 入口 `?token=` 查询参数的启动行。本任务**未抄录、未提取、未使用**该值，产物中不出现其任何片段；匿名探测全程不带凭证。

---

## 5. Q4 — 匿名只读 HTTP 探测

**策略**：每端点 **1 次** GET；不携带 Authorization/Cookie/任何 token；不跟随重定向；不重试；只请求 `127.0.0.1`。rev.1 执行时已核验环境无代理（C-22：`getproxies()={}`）；rev.2 起在脚本内显式 `ProxyHandler({})` 固化无代理（属加固，**未重发任何请求**，下表数据仍来自 rev.1 的那一次执行）。

| # | 端点 | 方法 | 状态码 | 响应体字节 | 耗时 ms | 请求时点 (+08:00) | 响应体前缀（≤240 字符） |
|---|---|---|---|---|---|---|---|
| E-01 | `/` | GET | **401** | 68 | 10.98 | 2026-11-20T18:03:07.075+08:00 | dsh web authentication required; reopen the URL printed by dsh web. |
| E-02 | `/api` | GET | **401** | 12 | 11.018 | 2026-11-20T18:03:07.101+08:00 | unauthorized |
| E-03 | `/api/health` | GET | **401** | 12 | 1.196 | 2026-11-20T18:03:07.124+08:00 | unauthorized |
| E-04 | `/api/version` | GET | **401** | 12 | 13.408 | 2026-11-20T18:03:07.137+08:00 | unauthorized |
| E-05 | `/api/plugins` | GET | **401** | 12 | 16.128 | 2026-11-20T18:03:07.164+08:00 | unauthorized |
| E-06 | `/api/workbenches` | GET | **401** | 12 | 11.505 | 2026-11-20T18:03:07.197+08:00 | unauthorized |
| E-07 | `/api/sessions` | GET | **401** | 12 | 16.208 | 2026-11-20T18:03:07.222+08:00 | unauthorized |
| E-08 | `/api/status` | GET | **401** | 12 | 16.471 | 2026-11-20T18:03:07.251+08:00 | unauthorized |
| E-09 | `/index.html` | GET | **401** | 68 | 16.112 | 2026-11-20T18:04:57.483+08:00 | dsh web authentication required; reopen the URL printed by dsh web. |
| E-10 | `/favicon.ico` | GET | **404** | 0 | 15.616 | 2026-11-20T18:04:57.513+08:00 | — |

**状态码分布**：HTTP 401 × 9、HTTP 404 × 1。

### 5.1 401 的解释边界（必须原样理解）

> **401 仅证明匿名请求未被接受，不排除路由未注册、来源限制或其他鉴权策略。** 它**不能**作为“插件已安装 / 未安装 / 已加载 / 未加载”的证据，**也不能**作为“端点存在 / 不存在”的证据。

具体到本轮观察：

- `GET /` 与 `GET /index.html` 返回 **401**，响应体 68 B、文案为 `dsh web authentication required; reopen the URL printed by dsh web.`，带 `cache-control: no-store`。→ 说明存在**面向页面/外壳**的鉴权闸门。
- `GET /api` 与 7 个 `GET /api/*` 子路径返回 **401**（共 8 条），响应体 12 B、文案 `unauthorized`，未记录到上述响应头。→ 只能说明 `/api` 前缀下匿名请求被拒。
- `GET /favicon.ico` 返回 **404**、0 B。→ 说明**至少有一条路径对匿名请求返回 404**，因此“所有路径都统一前置 401”不成立；但**其内部路由/中间件顺序不可观测**，本报告不对顺序下结论。由此更**不能**用 401 反推端点是否存在。
- 由此**无法**区分“`/api/plugins` 路由存在但需鉴权”与“该路由未注册、被网关统一拒绝”。

### 5.2 探测未获得的信息

- 未获得插件清单、版本、能力列表；未获得任何工作台/会话数据；未获得页面 HTML 或 JS bundle。
- 因不跟随重定向，未发生任何隐式二次请求；若未来需要跟随，须先确认 `Location` 仍在本机回环。

---

## 6. 已装插件目录快照（用于判断“GUI 可能提供的是哪一版”）

**读取时点**：2026-11-20T18:04:51.294+08:00。**目录**：`C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team`；**mtime**：2026-11-20T09:16:37.137+08:00。

| 文件 | 字节 |
|---|---|
| `cordis.patch.yml` | 279 |
| `lib/client.js` | 99271 |
| `LICENSE` | 1062 |
| `package.json` | 962 |
| `README.md` | 2615 |
| `src/attention.js` | 2187 |
| `src/bridge.py` | 8937 |
| `src/client.js` | 99165 |
| `src/core.js` | 4418 |
| `src/index.js` | 10284 |
| `src/management.js` | 3955 |
| `src/manager-store.js` | 3272 |
| `src/observe.js` | 5993 |
| `src/overview.js` | 3604 |

**合计：14 个文件。** 两个关键 hash（实算）：

```text
SHA256 node_modules\dsh-agent-team\src\index.js = 126d4d82feaa6963971b01d42217a8d82c8a385691fe1917226edcf59fe434bf
SHA256 node_modules\dsh-agent-team\package.json     = 1c77d3d302d2496d88bdcefea6e71472c5782bf7a3b490e7f2374890a38a8782
```

**候选独有的 9 个文件是否存在**：

| 候选独有文件 | 已装目录中存在？ |
|---|---|
| `src/model-dispatch-adapter.js` | **否** |
| `src/model-dispatch-api.js` | **否** |
| `src/model-dispatch-store.js` | **否** |
| `src/p0-adapter.js` | **否** |
| `src/p0-api.js` | **否** |
| `src/p0-contract.js` | **否** |
| `src/p0-read.py` | **否** |
| `src/p0-store.js` | **否** |
| `src/p0-store.py` | **否** |

说明：`src/index.js` 的实算值与 LIVE-001 记录的**已装**值一致（`126d4d82feaa6963…`），`package.json` 亦一致（`1c77d3d302d2496d…`），且体积仍是 10284 B / 962 B（候选对应为 15123 B / 不同 hash）。→ 截至本时点，**已装目录仍是旧版 14 文件内容，候选的 9 个独有文件一个都没有**。这属【代码/文件事实】，不依赖 GUI 观测。

---

## 7. Q5 — 在“无浏览器自动化、无凭据授权”前提下能证实什么、必然无法证实什么

### 7.1 能被证实（本任务已实测）

1. **`127.0.0.1:43129` 在监听且可建连**：TCP 成功（18:02:52.514，285.591 ms），监听 PID 345128 `DSH Desktop.exe`。
2. **HTTP 栈在应答，且页面/接口对匿名请求返回 401**：/ 与 /index.html 401（68 B，指定文案）、`/api` 与 7 个 `/api/*` 子路径共 8 条 401（12 B）、/favicon.ico 404。
3. **工作台注册仍存在**：`desktop-workbenches/state.json` 的 `added` 与 `pinned` 均含 `local-dev/dsh-agent-team`（读取时点 18:03:12.248，文件 SHA256 `5d8a961f51679b3c5444ffca2230994821dcc9eb577df896733641ea964da916`）。
4. **注册标识只到 id 级、无 version/hash**：`state.json` schema 无版本/摘要字段；`profile/package.json` 仅 `file:` 路径；`desktop-storage.json` 的 4 处工作台登记面（3 个 `dsh-desktop-workbenches.*` 键 + `manager.v1`）也都只有展示元数据或 id/定位信息。→ **无法区分**旧包与候选包。
5. **已装插件内容仍是旧版**：14 文件、9 个候选独有文件全部缺失、`src/index.js` hash `126d4d82feaa6963…`。
6. **配置层仍无 `modelDispatch`**：`profile/cordis.patch.yml`（1026 行 / 55534 B，SHA256 `d6a9115c355390bd0500d2c5d47c821afa87945a5513e1f7b44a0e22588a8bc1`，读取时点 18:05:19.266）中 `dsh-agent-team`、`modelDispatch`、`model-dispatch`、`p0-` 各 **0 命中**。
7. **日志中无候选能力迹象**：候选 token 全日志 0 命中；`dsh-agent-team` 28 条全部早于本次进程启动；本次进程启动后 0 条。
8. **探测未越界**：10 次 GET 全部单次、无凭证、无重定向、无代理、仅回环地址。

### 7.2 必然无法证实（在给定约束下）

1. **GUI 页面是否渲染、是否真的显示 `dsh-agent-team` 工作台** —— 页面被 401 闸门挡住，且禁止浏览器自动化/刷新/点击。
2. **浏览器实际加载的是哪一版 `client.js`（旧 99271 B 还是候选 182440 B）** —— 静态资源同样在闸门后，无法匿名取到；进程内模块缓存也无只读接口。
3. **候选是否已被 GUI/宿主“加载”** —— 候选从未安装（代码事实），且“装载状态”不落盘、无可读状态接口；日志当前运行期 0 条相关记录。
4. **插件 HTTP 端点是否可用（含 `model-dispatch` / `p0`）** —— 未装候选 + 全部 /api/* 匿名 401；401 不能区分“需鉴权”与“未注册”。
5. **`modelDispatch` 的运行时取值** —— 配置层 0 命中只说明“未显式配置”，不等于“已禁用”；运行时值需安装+启用+鉴权后才能观测。
6. **`p0-contract-v1` 能力是否注册** —— 同上，且 P0 SQLite 基线库本身缺失（LIVE-001 已证）。
7. **401 之后的真实行为**（插件清单、工作台列表、分派接口） —— 需宿主会话令牌，属“读凭证”，本任务禁止。
8. **GUI 当前打开/绑定的是哪个工作台的新旧内容** —— 状态文件只有 id；`active=null` 且无会话绑定到该 id，只能说明“此刻无绑定”，不能说明历史加载。

---

## 8. 发现的、无法归因的变化（rev.2 已移除原 I-1 误判，见 §8.1）

| # | 观察 | 证据 | 归因 |
|---|---|---|---|
| I-2 | **日志行数增长**：LIVE-001 快照 33916 行（17:16）→ 本轮 34543 行（18:04:09）；字节 5793185 B | C-14/C-16 | **宿主运行期自然增长**（进程自 09:22:17 未重启）。增长的具体条目（skill-registry 告警、会话标题失败、patch 告警等）**未逐条归因**，也未见与候选相关的条目 |
| I-3 | **workbench 状态文件 mtime = 2026-11-20T17:47:54.367+08:00**，晚于 LIVE-001 的读取窗口（约 17:16–17:20）、早于本任务（18:02:30） | §3 | **无法归因**：LIVE-001 未记录该文件的 hash/mtime，无法比对内容是否变化；`revision=150` 只能说明宿主写过该文件 |
| I-4 | **profile patch 为 1026 行 / 55534 B / mtime 17:41:17**，与 LIVE-001 rev.3 正文写的 1025 行差 1 行 | C-21 | **已有第三方记录**：LIVE-001 的 r3 Reviewer 已披露 17:41:17 的变更块为 `agent-default-model`（与 modelDispatch 无关）。本任务复核：`modelDispatch` 等仍 0 命中，**不重复归因** |
| I-5 | **desktop-storage.json 为 99061 B**；本轮 18:14:16 首次读取时 mtime 为 2026-11-20T18:14:15.200，生成时已变为 2026-11-20T18:18:16.471+08:00，且 `native-location.sessionId` 也发生变化；LIVE-001 记录 97398 B（初读）/ 98104 B（复审） | C-19 / C-23 | **宿主运行期持续写入**，无法逐条归因；4 处工作台登记面均无版本或指纹字段 |
| I-6 | `$DSH_HOME\logs` 目录 mtime 停在 2026-11-11，仅含 1 个 startup 日志 | C-12 | **未归因**；说明该目录不是当前日志的落点（当前日志在上一级 `logs`） |

### 8.1 更正记录：原 I-1 撤回（LIVE-001 的日志路径无误）

- **原表述（rev.1，已删除）**：称“LIVE-001 记录 `…\harness\logs\harness.log`，与实测不一致”，并把它列为“无法归因变化 I-1”，还猜测“可能是 LIVE-001 路径转录偏差或环境变化”。**该表述与两种猜测均已撤回。**
- **实测复核（rev.2）**：LIVE-001 rev.3 的 D-8（md **L203**）与 evidence `runtimeObservability.harnessLog.path`（**L654**）记录的**都是正确路径** `C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log`；对其两份产物检索 `harness\logs` 与 `$DSH_HOME\logs` 均 **0 命中**；只有其命令索引 **C-23/C-24**（md L387–L388）使用裸文件名 `harness.log` 的简写。
- **真实成因**：rev.1 把“命令简写未带目录”误读为“LIVE-001 记录了错误路径”，随后按 `$DSH_HOME\logs` 这个**我自己假设的**路径试探，得到“不存在”——这是一次路径自证，**不是 LIVE-001 的不一致，也不是环境变化**。
- **错误归属**：**本产物的判断错误（作者误判）**；LIVE-001 记录正确，环境未发生与日志路径相关的变化。
- **保留的正确事实**：`$DSH_HOME\logs` 下确无 `harness.log`（仅有 2026-11-11 的 startup 日志，见 I-6），实际日志在 `dsh-desktop\logs\harness.log`——这只是目录结构事实，不构成任何一方的错误。

---

## 9. 命令与证据索引

> 除特别标注外，cwd 均为 `D:\技术研发部\agent-team`；`exit code` 为实际返回值。PowerShell **cmdlet 不设置 `$LASTEXITCODE`**，故纯 cmdlet 命令记为 `n/a(0)`（无错误）；出错且无退出码者如实记为 `n/a（报错）`。

| # | 命令（简写） | cwd | exit code | 时点 (+08:00) | 关键输出摘录 |
|---|---|---|---|---|---|
| C-00 | `ls -la` | 工作区根 | 1 | 未单独打点（会话开始阶段） | PowerShell 报“找不到与参数名称 la 匹配的参数”；无副作用，改用 Get-ChildItem。 |
| C-01 | `Get-ChildItem -Force（工作区根）` | 工作区根 | n/a(0) | 未单独打点（会话开始阶段） | 列出 README.md、agent_team.py、projects/、protocols/ 等 20 项。 |
| C-02 | `agent_team.py prompt worker workbench-live-readonly --task LIVE-002` | 工作区根 | 0 | 早于 C-04（未单独打点） | 输出 test_engineer 角色提示词，含验收标准 3 条与产物目录。 |
| C-03 | `agent_team.py --help` | 工作区根 | 0 | 早于 C-04（未单独打点） | usage: {init,create-project,...,prompt} |
| C-04 | `agent_team.py start-task workbench-live-readonly LIVE-002 --assignee LIVE-002-test-engineer-<session>` | 工作区根 | 0 | 2026-11-20T18:02:30+08:00 | 已启动 LIVE-002；账本 events.jsonl 记 task.started @ 2026-11-20T18:02:30+08:00。argv 数组传参，未走 team.cmd。 |
| C-05 | `Get-Date + env DSH_*（身份/时区快照）` | 工作区根 | 0 | 2026-11-20T18:02:49.929+08:00 | TZ=China Standard Time；PWD=D:\技术研发部\agent-team；SESSION_ID=594369d5-bb8d-4ea6-9fb8-84a6fbac7a88；WEB_URL=http://127.0.0.1:43129 |
| C-06 | `TcpClient.Connect('127.0.0.1',43129) + Get-NetTCPConnection + Get-Process` | 工作区根 | n/a(0) | 2026-11-20T18:02:52.514+08:00 | TCP_CONNECT=ok / 285.591 ms；监听 127.0.0.1:43129，PID 345128，DSH Desktop.exe，启动于 2026-11-20T09:22:17.118+08:00 |
| C-07 | `LIVE-002-http-probe.py（8 个端点各 1 次匿名 GET）` | 工作区根 | 0 | 2026-11-20T18:03:06.713+08:00 启动 / 18:03:07.290 结束 | 8/8 均 HTTP 401；/ 的响应体 68 B 文案为 “dsh web authentication required; reopen the URL printed by dsh web.”，/api/* 均为 12 B “unauthorized”。 |
| C-08 | `读 desktop-workbenches\state.json（Size/LastWriteTime/SHA256/原文）` | 工作区根 | n/a(0) | 2026-11-20T18:03:12.248+08:00 | 1506 B；added 与 pinned 均含 local-dev/dsh-agent-team；active=null；15 条 sessionBindings 全部指向 local-dev/dsh-dev-workbench。 |
| C-09 | `读 workbench-catalog-cache.json 元数据 + Python 读顶层键` | 工作区根 | 0 | 2026-11-20T18:03:19.415+08:00 | 60617 B；顶层键 [schemaVersion,url,fetchedAt,catalog]；url 为远端市场 index.json；与 local-dev 工作台注册无关。 |
| C-10 | `Python 读 profile package.json 的 dependencies / bundles / patchReload` | 工作区根 | 0 | 2026-11-20T18:03:22.383+08:00 | dependencies.dsh-agent-team = file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz；bundles 含 dsh-agent-team；patchReload=live。 |
| C-11 | `读 $DSH_HOME\logs\harness.log（按作者假设路径试探）` | 工作区根 | n/a（cmdlet 报错） | 2026-11-20T18:03:31.081+08:00 | EXISTS=False；Get-Item/Get-Content 均报“找不到路径”。→ 只说明 $DSH_HOME\logs 下无该文件；LIVE-001 的 D-8 与证据路径本身正确（见 §8.1 更正 M-1）。 |
| C-12 | `枚举 $DSH_HOME\logs 与 $DSH_HOME 递归 harness*.log / *.log` | 工作区根 | n/a(0) | 2026-11-20T18:03:38.384+08:00 | $DSH_HOME\logs 仅有 startup-2026-11-11...log（26360 B）；$DSH_HOME 下无 harness.log。 |
| C-13 | `枚举 C:\Users\Administrator\AppData\Roaming\dsh-desktop 递归 *.log / harness*` | 工作区根 | n/a(0) | 2026-11-20T18:03:44.671+08:00 | 找到 C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log（即 $DSH_HOME 的上一级 logs 目录）。 |
| C-14 | `读实际 harness.log 的 Size/LastWriteTime/尾 12 行 + Get-FileHash` | 工作区根 | n/a（Get-FileHash 报错） | 2026-11-20T18:03:51.821+08:00 | SIZE=5793185；MTIME=2026-11-20T18:01:55.310+08:00；Get-FileHash 报“正由另一进程使用”→ 未计算 hash（不强行复制/解锁）。 |
| C-15 | `列出 $DSH_HOME\logs 与 dsh-desktop\logs` | 工作区根 | n/a(0) | 2026-11-20T18:04:02.817+08:00 | dsh-desktop\logs 仅 harness.log 一个文件（无轮转文件）。 |
| C-16 | `LIVE-002-log-scan.py（只读扫描 harness.log 分组计数）` | 工作区根 | 0 | 2026-11-20T18:04:09.371+08:00 | LOG 5793185 B / 34543 行；dsh-agent-team 28 条（首 L177、末 L19364）；model-dispatch/modelDispatch/p0-*/DISPATCH_DISABLED/CHOICE_REQUIRED/MODEL_SERVICES_UNAVAILABLE 全部 0 命中。 |
| C-17 | `枚举已装 node_modules\dsh-agent-team 全量文件 + 9 个候选独有文件 Test-Path + 2 个 hash` | 工作区根 | n/a(0) | 2026-11-20T18:04:51.294+08:00 | 14 文件；9 个候选独有文件全部 False；src/index.js 10284 B、package.json 962 B（hash 见 §6）。 |
| C-18 | `LIVE-002-http-probe-static.py（/index.html、/favicon.ico 各 1 次）` | 工作区根 | 0 | 2026-11-20T18:04:57.236+08:00 | /index.html → 401（68 B，同页面闸门文案）；/favicon.ico → 404（0 B）。 |
| C-19 | `读 .dsh-market\state.json + desktop-storage.json 元数据 + agent-team 相关键` | 工作区根 | 0 | 2026-11-20T18:05:00.034+08:00 | market.disabled=[dsh-dev-workbench]；storage 98917 B；dsh-agent-team.manager.v1={"mode":"project","workspaceId":"..."}。此条当时只检索了 agent-team 键，漏了 workbench 三键 → rev.2 补 C-23。 |
| C-20 | `统计 dsh-agent-team 各行消息类型 + 最后一次 boot 后的 workbench 行` | 工作区根 | 0 | 未单独打点（介于 18:05:00 与 18:05:19 之间） | 28 条 = 18 条 “team request failed: 不支持的操作” + 10 条 2026-09-11 的 @nanmicoder/dsh-agent-teams 装载失败/移除链；最后 boot L20150 @09:22:17，其后 dsh-agent-team 行数 = 0。 |
| C-21 | `profile cordis.patch.yml 的 Size/行数/SHA256 + 关键词计数` | 工作区根 | 0 | 2026-11-20T18:05:19.266+08:00 | 55534 B / 1026 行 / mtime 17:41:17；dsh-agent-team、modelDispatch、model-dispatch、p0- 各 0 命中；subagent-model-selection-settings 仅 L1018 一处。 |
| C-22 | `校验探测是否经代理（proxy 环境变量 + urllib.getproxies）` | 工作区根 | 0 | 2026-11-20T18:05:39.796+08:00 | HTTP(S)_PROXY/ALL_PROXY/NO_PROXY 全部 <unset>；getproxies()={}；proxy_bypass('127.0.0.1')=False → 10 次 GET 均为直连 127.0.0.1，无外部地址请求。 |
| C-23 | `读 desktop-storage.json 全部 workbench 相关键并解析 known-providers` | 工作区根 | 0 | 2026-11-20T18:14:16.636+08:00 | 首次读取到 workbench 相关键 3 个 + dsh-agent-team.manager.v1；known-providers 的 local-dev/dsh-agent-team 条目字段 = id、sourcePackage、title、description、category、repository、screenshot；均无 version/hash。该文件在宿主运行中持续被改写，§3.2 的取值以产物生成时重读为准。 |
| C-24 | `agent_team.py start-task workbench-live-readonly LIVE-002 --assignee <原 assignee>（REJECT 后重启）` | 工作区根 | 0 | 2026-11-20T18:14:36+08:00 | 已启动 LIVE-002（第二次）；账本记 task.started @ 2026-11-20T18:14:36+08:00，上一轮 review 于 2026-11-20T18:13:29+08:00 为 REJECT。 |
| C-25 | `LIVE-002-build.py（rev.2 重新生成产物；PYTHONDONTWRITEBYTECODE=1）` | 工作区根 | 0 | 2026-11-20T18:18:17.949+08:00 | 重建 md + evidence；正文数字全部由脚本实算/实读；未重发任何 HTTP 请求。 |
| C-26 | `LIVE-002-verify.py（落盘后抽串断言；-B 禁用字节码缓存）` | 工作区根 | 0 | 构建后随即执行（时点见 evidence.selfCheck.checkedAt） | RESULT: PASS，42+ 项断言（摘要/端点表/语句/登记面/无 token/无 pycache）。 |

**读取类操作（非 shell，无 exit code）**：

- `read` 工具读取 `README.md`、`protocols/agent-rules.md`、`projects/workbench-live-readonly/goal.md`；`Get-Content tasks.json`。
- `read` 工具读取 LIVE-001 产物与三轮审阅：`artifacts/LIVE-001-host-inventory.md`（559 行）、`artifacts/LIVE-001-evidence.json`（1029 行，节选）、`reports/live-001-review.md`、`live-001-review-r2.md`、`live-001-review-r3.md`、`reports/root-directive-defects.md`。
- `Get-Content events.jsonl` 末 8 行（取得 `task.started` 精确时点 2026-11-20T18:02:30+08:00）。

---

## 10. 只读边界遵守声明

| 禁止项 | 是否执行 | 说明 |
|---|---|---|
| 启动/重启 DSH | ❌ 未执行 | 未调用 `dsh` CLI；进程 PID 345128 启动于 09:22:17，早于本任务 |
| 启动任何替代 server / 新实例 | ❌ 未执行 | 只对既有 43129 发 GET |
| 安装 / 卸载插件 | ❌ 未执行 | 仅 `Get-ChildItem` / `Get-FileHash` 读取 |
| 写宿主配置文件 | ❌ 未执行 | 全部宿主文件只读；写入仅限本项目 `artifacts/` |
| 修改 app.asar / unpacked | ❌ 未执行 | 未打开、未读取、未解压、未修改 |
| 读凭证值 / token | ❌ 未执行 | 未读 `.credentials.yaml`；日志中的 `?token=` 行未抄录未使用 |
| 刷新 / 点击浏览器界面 | ❌ 未执行 | 无浏览器自动化 |
| POST/PUT 等写请求 | ❌ 未执行 | 10 次全部为 GET |
| 请求非 127.0.0.1 地址 | ❌ 未执行 | 无代理（C-22），10 次均指向 127.0.0.1 |
| 重试轰炸 | ❌ 未执行 | 每端点恰好 1 次，失败不重试 |

---

## 11. 未观察到 / 未证实清单（与 evidence.json `notObserved` 一致）

| # | 未观察到或未证实项 | 原因 |
|---|---|---|
| N-1 | GUI 页面是否渲染、是否显示该工作台 | `GET /` 与 `/index.html` 均 401（页面闸门），且禁止浏览器自动化/刷新/点击 |
| N-2 | 浏览器加载的是旧版还是候选版 `client.js` | 静态资源在 401 闸门后；无只读接口可查进程内模块内容 |
| N-3 | 候选插件是否被 GUI/宿主加载 | 候选从未安装（已装目录 14 文件、候选独有 9 文件全缺失）；装载状态不落盘；当前进程运行期日志 0 条相关记录 |
| N-4 | 候选 HTTP 端点（model-dispatch / p0）是否可用 | 未装候选 + `/api` 与 7 个 `/api/*` 子路径匿名 401；401 无法区分“需鉴权”与“未注册” |
| N-5 | `modelDispatch` 运行时取值 | 配置层 0 命中 ≠ 已禁用；运行时需安装+启用+鉴权后观测 |
| N-6 | `p0-contract-v1` 能力是否注册 | 同上；且 P0 SQLite 基线库缺失（LIVE-001 已证） |
| N-7 | 401 之后的真实响应（插件清单/工作台/分派） | 需宿主会话令牌，属读凭证，本任务禁止 |
| N-8 | GUI 历史是否打开过候选内容 | 注册文件只有 id、无版本/指纹；`active=null`、无会话绑定只能说明此刻 |
| N-9 | 浏览器 Console / Network 证据 | 无浏览器自动化，禁止刷新/点击界面 |
| N-10 | 日志中是否存在候选插件装载成功记录 | 候选从未安装，本就不会产生；且“装载成功”不一定写日志 |

---

## 12. 产物自检

本文件与 `LIVE-002-evidence.json` 由 `artifacts/LIVE-002-build.py` 生成：正文中的字节数/行数/hash 全部由脚本从磁盘实算或从机器写入的探针 JSON 读取，**未手写任何十六进制串**。再由 `artifacts/LIVE-002-verify.py` **从落盘文件重新抽取并断言**（结果见其 stdout 与 evidence.json `selfCheck` 字段）。

**中间产物（机器写入，可复核）**：

- `artifacts/LIVE-002-http-probe.json` — 8 个端点的状态码/字节/耗时
- `artifacts/LIVE-002-http-probe-static.json` — /index.html、/favicon.ico
- `artifacts/LIVE-002-harness-log-scan.json` — 日志分组计数与样本

---

## 13. 修订说明（rev.2，回应独立审查 REJECT）

**修订背景**：rev.1 经独立 Reviewer `f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` 裁决 **REJECT**（2026-11-20T18:13:29+08:00，账本 `review_history` 1 条），完整意见见 `reports/live-002-review.md`。本次**只窄修**：**未重做任何探测**，10 个端点的状态码/字节/耗时全部沿用 rev.1 那次执行（每端点仍只 1 次）；Q1–Q5 的实质结论**原样保留**。

| # | 审查意见 | 本次改动 | 位置 | 错误归属 |
|---|---|---|---|---|
| **R-1** | **实质 1**：I-1 把不存在的日志路径归因给 LIVE-001（LIVE-001 实为正确记录） | **撤回 I-1** 及其两种猜测；§4.1 重写为“LIVE-001 记录无误 → C-23/C-24 是命令简写 → 我按 `$DSH_HOME\logs` 假设路径试探”；新增 §8.1 更正记录 M-1；C-11 标签改为“按作者假设路径试探” | §4.1、§8、§8.1、§9 C-11、evidence `Q3_harnessLog.pathClarification` | **本产物误判**（非 LIVE-001 错误、非环境变化） |
| **R-2** | **实质 2**：Q2 登记面漏列 `desktop-storage.json` 的 workbench 三键 | §3.2 由“仅 manager.v1”改为**逐键列出 4 处登记面**：`known-providers.v1`（含 agent-team 展示元数据，无指纹）、`introduced-local.v1`、`native-location.v1`、`manager.v1`；§7.1 第 4 条同步；evidence 在 `Q2.crossChecks.desktopStorage` 下增 `workbenchRelatedKeys` / `knownProviders` / `introducedLocal` / `nativeLocation` / `manager`，`configFacts.desktopStorage` 同步 | §3.2、§7.1、evidence `Q2.crossChecks.desktopStorage`、`configFacts.desktopStorage` | **本产物漏检**（结论“无法区分”不变） |
| **R-3** | 卫生：`artifacts/__pycache__/*.pyc` 不应留在交付目录 | 删除 `__pycache__`；两个探测脚本加 `sys.dont_write_bytecode = True`；本次所有脚本均以 `-B` + `PYTHONDONTWRITEBYTECODE=1` 运行 | 目录与 5 个脚本 | 本产物卫生缺陷 |
| **R-4** | 表述：原文“8 个 /api/*”不准 | 改为“`/api` 与 7 个 `/api/*` 子路径（共 8 条）” | §5.1、§7.1、§11 N-4、evidence | 本产物表述不准 |
| **R-5** | 表述：favicon 404 推断过强 | 改为“至少有一条路径匿名返回 404，因此‘所有路径统一前置 401’不成立；其内部路由/中间件顺序不可观测，本报告不对顺序下结论” | §5.1、evidence `favicon404Note` | 本产物表述过强 |
| **R-6** | 加固：探测脚本未显式 `ProxyHandler({})` | 脚本内改为 `build_opener(NoRedirect, ProxyHandler({}))`；因**不重做探测**，现行数据仍来自 rev.1 那次执行（环境已由 C-22 实证无代理） | `LIVE-002-http-probe.py`、§5 策略说明 | 加固项（不影响既有结论） |
| **R-7** | 证据自描述 | evidence `revision` 升为 `rev.2`，新增 `corrections`（M-1）与 `executedAt.rev1/rev2`；`changesNotAttributed` 删除 I-1 | evidence 顶层 | 记录性 |

**未改动**：Q1 的 TCP/监听/401 时点与数值、Q3 的 28=18+10 与 boot 后 0、Q4 的 10 条端点数据、Q5 的可证实/无法证实清单、§6 已装目录 14 文件与 hash、§10 边界声明。

**rev.2 的只读边界**：未启动/重启任何进程或 server、未安装/卸载、未写宿主配置、未碰 `app.asar`、未读凭证值、未刷新/点击界面、**未重发任何 HTTP 请求**（0 次新增探测）、仅写本项目 `artifacts/`。

