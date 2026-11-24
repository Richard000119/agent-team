# P4-008 · 宿主 HTTP 层新路由可用性 —— 定案（2026-11-24 21:22）

> **结论一句话**：**运行中的宿主没有 `relation-read` / `loop-read`；本批新路由未上线。**
> 根因是**宿主进程未重启**（静态 ESM、无热重载），**不是接线错**。
> 证据由 **Captain 与 eng-dev 两条互相独立的探针链**分别取得，结论一致。

---

## 0. 为什么需要这份定案

本批曾出现一个**互相矛盾的事实**，双方各执一词：

- Captain 的判读（依据 P4-000a）：宿主进程启动早于 20:49:21 的接线改动 ⇒ 内存里是**旧** `index.js`；
- eng-dev 的初步观察：21:09:55 / 21:10:20 出现了**新的 `DSH Desktop.exe` 进程**（创建时间晚于 20:49:21）⇒ 宿主**似乎重启过**。

⇒ 双方都需要**能把「谁在跑宿主」定死的证据**，而不是靠进程列表猜测。

---

## 1. 决定性证据 A：**端口归属**（Captain 独立实测）

宿主 = **持有 43129 监听端口的那个进程**。而**进程列表里任何一个 `DSH Desktop.exe` 都不一定是宿主** ——
Electron 会拉起多个同名子进程。

```
LocalPort 43129  OwningProcess 909248
created=11/24/2026 13:44:29
cmd="…\DSH Desktop.exe" --expose-internals
    "…\resources\harness-node-entry.mjs"
    "…\app.asar\node_modules\@deepseek-ai\dsh\lib\bin.js" web
    --patch …\desktop-host-sources.patch.yml
    --patch …\dsh-desktop-market.patch.yml
    --no-open --host 127.0.0.1 --port 43129
```

⇒ **宿主 = PID 909248，启动于 13:44:29**。
⇒ 13:44:29 **早于** 20:49:21 的接线改动 ⇒ **宿主内存里加载的是改动前的旧 `index.js`**。

**旁证**：`harness.log` 的 uptime 计数器（`+27172809ms` ≈ 7h32m）自 13:44 起**单调递增、未归零**
⇒ 同一进程连续运行，**从未重启**。

---

## 2. 决定性证据 B：**控制 action 对照**（Captain + eng-dev 各自实测）

### 2.1 先排除传输层假象

eng-dev 第一次用 `curl -b <jar>` 探测，**所有** action 都返回 400 `INVALID_JSON`（连 `overview` 也失败）
⇒ 那是**探针自己的 cookie 解析缺陷**（cookie 没真正带上 ⇒ 宿主 `readBody` 拿不到 body），
**与宿主无关**。改用 node `fetch`（t3/t4 已验证可用的传输）后一切正常。

> **教训**：`INVALID_JSON` + `所有 action 一律失败` = **传输层坏了**，不是业务问题。
> **任何探测必须先带一个已知可用的控制 action**，否则会把探针故障误读成服务端故障。

### 2.2 正确的对照实验（Captain 独立复跑，`%TEMP%\p4-captain-live-route-probe2.mjs`）

```
auth ok (cookie parts=1); token value never printed
tracker workspaceId = 24730db3-5382-4239-b570-8ab946ad1bd5   (title=agent-team)

=== CONTROL: bogus action ===
  action=definitely-not-an-action
      -> HTTP 400  {"ok":false,"error":"不支持的操作"}

=== NEW actions ===
  action=relation-read
      -> HTTP 400  {"ok":false,"error":"不支持的操作"}
  action=loop-read
      -> HTTP 400  {"ok":false,"error":"不支持的操作"}

=== EXISTING actions (known-good baseline from t3) ===
  action=overview  -> HTTP 200  {"ok":true,"version":"0.5.7","observedAt":…,"projects":[…]}
  action=context   -> HTTP 200  {"ok":true,"context":{…}}
  action=p0-read   -> HTTP 400  {"ok":false,"contractVersion":1,"action":"p0-read",
                                "error":{"code":"INVALID_FIELD","fields":[{"path":"/workspaceKey",…}]}}
```

**判别逻辑**：
- `overview` / `context` ⇒ **200** ⇒ 传输正确、认证正确、工作区正确；
- `relation-read` / `loop-read` ⇒ **400「不支持的操作」**，与**伪造的 action 名**返回**逐字节相同**；
- ⇒ **运行中宿主的 dispatch 表里没有这两个 action**，请求落到了「不支持的操作」闸门。

### 2.3 附带证据：`workspaceId` 用错会让判别失效（Captain 首次探测踩到）

首次探测用 `workspaceId: 'agent-team'`（**标题**而非 **id**）⇒ **所有** action（含控制组）一律返回
`403 {"ok":false,"error":"未知工作区"}` ⇒ **403 会掩盖 action 是否已注册**。
⇒ **必须用 `GET /api/agent-team` 返回的 `workspaces[].id`（`24730db3-…`）**。

---

## 3. 决定性证据 C：**磁盘代码 vs 内存代码**

**实装包位置**（Captain 于 21:36 复核确认，此前记录中的路径有误，已更正）：
```
C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team\src\
```
（注意是 `harness\profiles\web\…`，**不是** `profiles\web\…`）

**工作区 vs 实装包 —— 5/5 逐字节相同**（Captain 21:36 复核）：

```
MATCH   index.js                ws=f1d8a098c7b4  inst=f1d8a098c7b4
MATCH   host-readonly-store.js  ws=a76de560ff1c  inst=a76de560ff1c
MATCH   relation-store.js       ws=dffba2a3f4b4  inst=dffba2a3f4b4
MATCH   loop-store.js           ws=d9c5054b253a  inst=d9c5054b253a
MATCH   project-identity.js     ws=b500f15711c8  inst=b500f15711c8
ALL 5 MATCH = True
```

⇒ **磁盘上的实装代码是正确且完整的**（含本批新增的 `host-readonly-store.js`）。

`磁盘上的实装 index.js`（20:49:21，sha `F1D8A098…`）：
```
L28 : import { createReadOnlyStore } from './host-readonly-store.js'
L461: if (body.action === 'relation-read' || body.action === 'loop-read') { … }
L543: if (!['snapshot','command','artifact'].includes(body.action)) throw fail('不支持的操作')
```
⇒ **新 action 的注册（L461）早于抛 400 的闸门（L543）** ⇒ **磁盘上的代码是对的**。

`git HEAD`（改动前）的 `index.js`：**不含** `relation-read`。

⇒ **因果链闭合**：

```
磁盘实装 index.js (20:49:21, sha F1D8A098…)  = 含 relation-read @L461   ✔ 正确
git HEAD index.js (改动前)                    = 不含 relation-read       ✘ 旧
宿主 PID 909248 @13:44:29                      = 内存里加载的是「旧」      ✘
⇒ 运行中宿主的 dispatch 表没有 'relation-read'
⇒ 落到 L543 的「不支持的操作」闸门 → 400
```

---

## 4. 定案与归属

| 项 | 定案 |
| --- | --- |
| 运行中宿主是否含新路由 | **否** |
| 根因 | **宿主进程未重启**（PID 909248 @ 13:44:29），宿主以**静态 ESM `import`** 加载插件、**无热重载** |
| 是接线错吗 | **不是**。磁盘实装代码经 5/5 逐字节校验，且 4 个 harness 全 exit 0、变异体 6/6 被捕获 |
| 是本批引入 / 回归吗 | **都不是**。本批**未重启宿主**是**用户 20:33 的裁定**，不是缺陷 |
| 21:09 / 21:18 的新进程是什么 | **Electron 子进程** + **并发会话的测试进程**（命令行可见 `--test …` / `app.asar\…`），**不是宿主** |

### 对既有结论的影响

| 文档 | 原结论 | 是否需改 |
| --- | --- | --- |
| `P4-002` §5② | 宿主 HTTP 层新路由 ⛔ 待重启后验收 | ✅ **成立，无需改** |
| `P4-003` §3.2「不支持的操作」= 旧宿主返回 | 旧宿主返回 | ✅ **成立**，且本定案补上了「怎么证明是旧宿主」 |
| `P4-003` §3.5 的 D-1 观测 | 「D-1 迁移尚未落盘」 | ✅ **已加时效标注**（Captain 21:45 补）—— 观测本身正确，但「尚未落盘」已过时（当前 sha `673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5`、26 424 B、mtime 20:53:18.827、12/12 mission 在 `55ead5e5`） |
| `P4-003` §6 表 | D-1 尚未落盘 | ✅ **成立**（§6 时效标注块已覆盖整表） |
| `P4-003` §7 既有 action 回归 | 待重启后验收 | ✅ **成立**（`overview`/`context` 实测仍 200，说明旧宿主未坏） |
| `P4-004` t4 复审 verdict = `pass` | T4-02 模块层通过、HTTP 层未验证 | ✅ **成立**（复审本就未越界） |

> **⚠️ 不受影响、仍成立的纪律**：**不得**因本批通过而把 T2-07 / T2-12 视为已在真实宿主验收；
> **不得**把「模块层验证通过」表述为「宿主已接线完成」。

---

## 5. 「宿主重启后」的验收清单（只列，不执行）

用户 20:33 裁定本批**不重启**；以下留待授权后执行：

1. 宿主进程加载**含新代码**的 `src/index.js`（静态 ESM 导入图在启动时固化 ⇒ **必须重启**）；
2. `POST /api/agent-team {action:"relation-read"}` 端到端响应（**控制组必须同时 200**，否则是传输问题）；
3. 同上 `{action:"loop-read"}`；
4. **真实仓库路径**下的行为：库当前不存在 ⇒ 应返回 §3.4 的显式标记，且**不得**在仓库内生成任何文件
   （当前 `projects/workbench-v10/data/relations.sqlite3` mtime 停在 `20:45:05`、sha `b71a8926…`，**不得**变化）；
5. 既有 action 回归：`overview` / `org*` / `context*` / `p0-*` / `model-dispatch`；
6. 宿主的 p0 路径复核：`p0.capabilities.confirm` 是否仍为 `false`（`ACTOR_AUTHORITY_UNCONNECTED`）、
   12 个 mission 的 `identityStatus` 是否仍全为 `unregistered`（宿主侧 `registry_id` 守卫，**本批未修**）。

---

## 6. 证据文件

| 文件 | 用途 |
| --- | --- |
| `%TEMP%\p4-captain-live-route-probe2.mjs` | Captain 的控制组对照探针（§2.2） |
| `tools/p4/p4-t5-probe.mjs` / `p4-t5-probe2.mjs` | eng-dev 的探针（传输层修正前后对照） |
| `projects/workbench-v11/reports/p4-run-suite-maxbuffer-probe.mjs` | B-6 输出截断的定量测量 |

> **探针纪律**：token 只在内存中，**不打印、不落盘、不提交**；cookie jar 只在 `%TEMP%` 且用后即删。
