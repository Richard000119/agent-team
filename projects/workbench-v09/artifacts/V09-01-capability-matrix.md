# V09-01 能力矩阵（四态核验）

- 任务：`workbench-v09 / V09-AUDIT-001`（阶段一：现状核验与契约冻结）
- 依据：桌面方案 `C:\Users\Administrator\Desktop\新建 文本文档.md`（下称「方案」）
- 核验时间：2026-11-23T16:48 ~ 17:1x（Asia/Shanghai），环境为当前运行中的 DSH Desktop / profile=`web`
- 性质：**只读**。未改源码、未改配置、未改账本、未安装、未重启、未投递、未 `npm install`。
- 通过条件（方案 §八 阶段一）：**不再混淆「源码存在、包已构建、宿主已加载、真实场景可用」**——本文件即该判据的逐项落地。

---

## 0. 一句话结论

**当前真实运行的是 `dsh-agent-team 0.5.6`（已构建、已安装、已于 14:42:51 重启加载），但它只包含 0.5.6 包内的 20 个后端模块；`org-model.js` / `org-dispatch` 只存在于源码工作树，任何包与宿主里都没有。** 因此「组织模型」是纯源码状态；而「账本 / 产物证据 / 交付健康 / 五维健康 / 优先级 / 决策中心 / P0 / 模型分派 / 命令下发」属于「已加载」但**真实场景只被点亮过极少数几条**；「处理记录 / 组织绑定 / 真实命令下发 / 真实模型分派 / 结构化计划草稿」在本工作区的落盘数据量为 **0**，真实可用性一律为 **unknown**。

> ⚠️ 本文件同时更正 `V09-00-route-decision.md:35-36` 的一处过期表述：「0.5.6（未重启验收）」已不成立——见 §2.3 的重启证据。

---

## 1. 四态定义与判据（本文件专用）

| 状态 | 判据（可复算） | 反例（不算） |
|---|---|---|
| **S1 源码存在** | `D:\技术研发部\agent-team\plugin\dsh-agent-team\src\` 内有该实现文件且被 `src/index.js` 引用 | 只有设计文档、只有测试、只有注释 |
| **S2 包已构建** | 该文件出现在某个 `dsh-agent-team-*.tgz` 的 25 个条目内，且能给出 tgz 的 size/sha256 | 源码改了但未重新 `npm pack` |
| **S3 宿主已加载** | 安装目录 `%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team` 内存在该文件，**且**文件 mtime 早于最近一次 `Harness process started`（否则仍在旧代码上） | 文件已落盘但进程启动时间更早 |
| **S4 真实场景已验证** | 有该能力在真实宿主/真实数据上跑过的证据：日志行、SQLite 行数、磁盘文件、账本记录 | 只有单元测试、只有 fixture、只有「设计上支持」 |

**unknown 的写法**：写「unknown + 为什么拿不到」，绝不把 S1/S2/S3 说成 S4。

---

## 2. 版本与安装事实（时间线）

### 2.1 三个物件的身份

| 物件 | 位置 / 标识 | 关键度量 |
|---|---|---|
| 源码工作树 | `plugin/dsh-agent-team/src/`（`git status`：`M src/index.js`、`M src/org-model.js`，未提交） | `src/index.js` 21489→**22375 B**，sha256 前 16 位 `6E803C3C941D3AFA`；共 **21** 个 src 文件（含 `org-model.js` 38147 B / `3674DB9FB3F0C000`） |
| 已构建包（最新） | `plugin/dsh-agent-team/dsh-agent-team-0.5.6.tgz` | **176074 B**，sha256 `79807F836285B2981097948FEDEA19DCE74C58FBB51D1EA0ADAD9506D6BCCC3E`，**25** 条目；包内 `src/index.js` 21489 B / `704E91ACEFD393E6`；**无 `org-model.js`** |
| 宿主已安装 | `%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team` | `package.json.version=0.5.6`；25 文件；逐文件与 0.5.6 tgz 解包**完全一致**（`src/index.js` 21489 B `704E91ACEFD393E6`、`lib/client.js` 196861 B `A77DD95DED9EC2B0`） |

### 2.2 0.5.5 → 0.5.6 的真实差异（3 个文件）

逐文件哈希比对 `0.5.5.tgz` 与 `0.5.6.tgz`：进入包内的 20 个 src 文件中只有 **`core.js`（4418→5025 B）、`index.js`（21159→21489 B）、`model-dispatch-adapter.js`（14278→14700 B）** 不同；`0.5.5` 内 `resolveAnyWorkspace` 出现 **0** 次，`0.5.6` 内出现 **3** 次。

安装目录中这 3 个文件 + `package.json` 的 mtime 均为 **2026-11-23 13:38:17**，其余文件更早（`client.js` 12:40:58，多数 08:59:37）——与「0.5.6 = 只替换这 3 个文件」完全吻合。

### 2.3 宿主加载判定（关键，且推翻旧记录）

| 证据 | 值 |
|---|---|
| 最近一次重启（`%APPDATA%\dsh-desktop\logs\harness.log` 第 39994 / 40019 行） | `[2026-11-23T06:42:50.721Z] launch requested (web profile)` / `[2026-11-23T06:42:51.385Z] Harness process started` = **本地 14:42:51** |
| 此后是否还有重启 | 全量检索 `Harness process started`：**06:42:51Z 之后无任何一条**（最后一条即 40019 行） |
| 进程佐证 | `DSH Desktop` PID **116204** `StartTime=2026/11/23 14:42:51`（本会话所有 bash 子进程都挂在它下面） |
| 0.5.6 文件写入时刻 | 13:38:17（**早于** 14:42:51） |

**结论：0.5.6 已在宿主内存中生效。** `V09-00-route-decision.md:35`「0.5.6 已安装（未重启验收）」与 `projects/workbench-install-052/artifacts/multi-workspace-control-plane.md:62`「重启后才会生效」在 14:42:51 之后都已过期，**阶段一必须按「已加载」记账**。

`org-model.js` 不在任何 tgz、不在安装目录 → 无论重启多少次都不会加载，属于 **S1 only**。

### 2.4 真实运行痕迹（唯一一条可引用的真实请求）

`harness.log` 第 41457 行：

```
[2026-11-23T08:29:15.550Z] ... warn dsh-agent-team: team request failed: 请选择主会话，而不是成员会话
```

该文案来自 `src/index.js:86`（`authorizeRoot`），说明：真实 GUI 在 16:29 调用了 `/api/agent-team` 的 `agents` 动作，插件已加载并正常执行鉴权分支。这是本工作区**唯一**一条插件真实请求日志。

另：检索 `command outcome subscription unavailable` **0 命中** → `src/index.js:59` 的 catch 分支从未触发，说明 `ctx.on` 可用（`installSubscription` 未抛错）。但 `subscription.available` 的**运行时值**仍在 owner 鉴权之后（`workbench-install-052/artifacts/post-restart-verification.md:34` 已记录匿名 401），故该字段本身仍为 **unknown**。

---

## 3. 四态能力矩阵（主表）

> 路径均相对工作区 `D:\技术研发部\agent-team`；`INST` = `%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team`。

### 3.1 账本（项目 / 任务 / 状态 / 审核 / 依赖）

| # | 能力 | S1 源码 | S2 包 | S3 加载 | S4 真实场景 | 证据 |
|---|---|---|---|---|---|---|
| A1 | 创建项目（slug/goal/project.json/goal.md） | ✅ | ✅ | ✅ | ✅ 已用：本工作区 10 个项目 | `agent_team.py:164-180`；`INST/src/index.js:300`；`bridge.py:24`；10 个 `projects/*/project.json` 全部 slug=目录名 |
| A2 | 新建任务（id/title/team/role/描述/验收/依赖） | ✅ | ✅ | ✅ | ✅ 已用：`workbench-v09/tasks.json` 1 条 | `agent_team.py:183-202`；GUI argv 见 `client.js:1490`；bridge 放行 `add-task`（`bridge.py:24`） |
| A3 | 任务状态机（pending/in_progress/blocked/review/completed/cancelled） | ✅ | ✅ | ✅ | ⚠️ 部分：状态字段真实存在，但 **GUI 无推进路径** | `agent_team.py:20`、`246-298`；`bridge.py:24` 的白名单**不含** `start-task`/`complete-task`；`client.js` 全文无这两个 argv |
| A4 | 启动任务（写 assignee / in_progress，校验依赖已完成） | ✅ | ✅ | ✅（仅 CLI） | ✅ 已用：`workbench-v08/tasks.json` 有 assignee + `events.jsonl` `task.started` | `agent_team.py:246-257`；`projects/workbench-v08/events.jsonl` 可见 `task.started` |
| A5 | 提交完成（summary + artifacts，置 review） | ✅ | ✅ | ✅（仅 CLI） | ✅ 已用：`workbench-v09` 本次即为该路径 | `agent_team.py:260-270`（产物必须已存在于项目内） |
| A6 | 独立审核（approve/reject，禁止自审） | ✅ | ✅ | ✅（仅 CLI） | ✅ 已用：v08 两条 `review.approved=true` | `agent_team.py:273-287`，自审阻断在 `:279`；GUI 无 `--approve/--reviewer` argv（`client.js` 检索 0 命中） |
| A7 | 依赖与就绪（`depends_on` + `ready`） | ✅ | ✅ | ✅（仅 CLI/读取） | ✅ 已用：v08 任务依赖图 | `agent_team.py:301-305`、`:135-136`（依赖必须存在） |
| A8 | 结项（全部 completed + 审核通过 + 产物存在） | ✅ | ✅ | ✅ | ✅ 已用：6 个项目 status=completed | `agent_team.py:325-339` |
| A9 | 事件流 `events.jsonl`（append-only） | ✅ | ✅ | ✅ | ✅ 已用：每项目均有 | `agent_team.py:90-92`；`bridge.py:99-102` 只读尾部 100 条 |
| A10 | 并发安全（项目锁 + 原子写） | ✅ | ✅ | ✅ | ✅ 已用（多 Agent 同时写未损坏） | `agent_team.py:41-52`（temp+`os.replace`）、`55-87`（`msvcrt` 文件锁）；`bridge.py:93` 复用同一把锁 |

**边界（阶段二必须写进契约）**：账本写入口只有两个——`team.cmd`/`agent_team.py` CLI，以及插件经 `bridge.py:109-146` 的 **5 条命令白名单**（`create-project` / `add-task` / `block-task` / `review-task` / `finish-project`）。**GUI 无法「启动任务」和「提交完成」**，这两步今天只能由 Agent 用 CLI 做。

### 3.2 产物与证据索引

| # | 能力 | S1 | S2 | S3 | S4 | 证据 |
|---|---|---|---|---|---|---|
| B1 | 产物存在性索引（ok/missing/invalid-path/unreadable/too-large） | ✅ | ✅ | ✅ | **unknown**：现有引用未包含可追溯的真实宿主成功索引调用结果，不能从「有声明产物」推导已验证 | `src/evidence-index.js:1-7`（明示只读）、`:14`（8 MiB 上限）、`:16-30`（状态枚举）；入口 `INST/src/index.js:279-291`。**取到 S4 需**记录实际宿主加载版本、请求时间、项目/任务标识、成功响应和对应产物状态；源码测试或本地函数调用只能作为源码层证据，GUI 渲染另行验收。此处不推翻历史能力存在，只撤回证据不足的已用断言 |
| B2 | 产物内容只读读取（≤256 KiB、UTF-8） | ✅ | ✅ | ✅ | ⚠️ 部分：读取路径有源码与桥接实现，但**「GUI 产物查看」这一交互本身未被观测** | `bridge.py:149-164`、`:23`。**取到 S4 需**一次真实的 GUI 产物查看操作并留存痕迹 |
| B3 | 任务级证据覆盖统计（declared/covered/complete） | ✅ | ✅ | ✅ | ⚠️ 部分：统计逻辑有源码，且**账本侧有真实声明产物**可统计；但**总览「交付」维度的 GUI 渲染未被观测** | `src/overview.js:26-59`、`management.js:34-62`。**取到 S4 需**一次真实的总览渲染观测 |

### 3.3 交付健康 / 五维健康

| # | 能力 | S1 | S2 | S3 | S4 | 证据 |
|---|---|---|---|---|---|---|
| C1 | 交付健康（账本审核记录 + 产物证据联合判定） | ✅ | ✅ | ✅ | ⚠️ 已加载且有数据基础，但**GUI 是否真渲染未观测** | `src/management.js:85-142`（v0.5 兼容锁在 `:90-92`） |
| C2 | 五维健康（任务/执行/协作/数据/交付） | ✅ | ✅ | ✅ | ⚠️ 同上；且其中**「协作健康」被硬编码 unknown**，是占位不是能力 | `src/management.js:144-163`，`:159` 固定 `status:'unknown'` |
| C3 | 管理总览聚合（overview） | ✅ | ✅ | ✅ | **unknown** | `src/overview.js:61-100`；`INST/src/index.js:259`。**为什么拿不到**：原文以「GET 元数据在真实 GUI 被调用（§2.4）」作为 S4 证据，但 §2.4 全篇只提供**唯一一条**可引用的真实请求，而它是**失败**的（`harness.log:41457` `team request failed: 请选择主会话`）——**失败的请求不能证明总览聚合成功**。**取到 S4 需**一次成功的总览请求并留存其返回 |

> **本表与 §5 的关系（本轮修订）**：本表 S4 栏的判定标准**以 §5「真实场景已验证」的诚实清单为准**。§5 第 227 行已把「五维健康与交付健康在 GUI 的实际渲染」列入「不能断言已验证 → 全部标 unknown」，因此本表 C1／C2／C3 及 B2／B3 的 S4 结论与之一致。**§7 速查表是本表的摘要，两处结论必须相同**；若不一致，以 §5 与本表为准。

### 3.4 优先级与决策中心 / 处理记录

| # | 能力 | S1 | S2 | S3 | S4 | 证据 |
|---|---|---|---|---|---|---|
| D1 | 事项（decision/review/blocked/data）与优先级 P0–P3 | ✅ | ✅ | ✅ | ❌ **未知**：`attention.json` 从未被创建 | `src/attention.js:8`（kind/status 校验）、`:16-17`（P0–P3）；`.agent-team-manager\` 目录**不存在** |
| D2 | 优先级默认规则 + 人工覆盖 | ✅ | ✅ | ✅ | ⚠️ 规则是投影计算（有代码），人工覆盖需 D1 落盘 → 未发生 | `src/management.js:3-9`、`:11-22`（manual 才用存储值） |
| D3 | 决策中心 / 项目组合 / 执行观察 / 处理记录页 | ✅ | ✅ | ✅ | ❌ 未知：见 D1，且属 GUI 视觉未验收 | `client.js:386`（五个管理内页）、`1644`（四个工作台视图） |
| D4 | 账本派生待验收/阻塞事项 | ✅ | ✅ | ✅ | ✅ 已用（v08/v09 的 review、blocked 任务会被投影出来） | `src/overview.js:74-77` |
| D5 | 处理记录（已解决事项 + 命令结局并列） | ✅ | ✅ | ✅ | ❌ 未知：无已解决事项、无命令记录 | `client.js:555-564`；`INST/src/index.js:182-208` |

### 3.5 命令下发与结局归因（含 `subscription.available`）

| # | 能力 | S1 | S2 | S3 | S4 | 证据 |
|---|---|---|---|---|---|---|
| E1 | 管理命令下发（显式确认 + requestId 幂等 + 指纹冲突 409） | ✅ | ✅ | ✅ | ❌ 未知：`management.json` 不存在 → 0 条命令 | `INST/src/index.js:142-178`（`:143` 强制 `confirmed:true`、`:153-155` 指纹/幂等、`:171` 调 control）；`src/manager-store.js:17` |
| E2 | 投递（continuable 子会话 prompt / 中断） | ✅ | ✅ | ✅ | ❌ 未知：无真实投递记录 | `INST/src/index.js:120-141`（`:126` 仅 continuable、`:134-139` 幂等窗口） |
| E3 | 结局归因归约器（spliced→claimed→turn/end，七类 reason） | ✅ | ✅ | ✅ | ❌ 未知：`outcomes.json` 不存在 → 0 条记录 | `src/command-outcome.js:11-13`、`:62-70`、`:304-329`、`:369`（`root/.agent-team-manager/outcomes.json`） |
| E4 | `subscription.available` 可观测 | ✅ | ✅ | ✅ | ❌ **unknown**：值在 owner 鉴权之后（匿名 401），本会话无 owner 凭据 | `src/command-outcome.js:438-483`、`:620`；`INST/src/index.js:196` 暴露该字段；历史边界见 `projects/workbench-install-052/artifacts/post-restart-verification.md:32-36` |
| E5 | 订阅注册本身 | ✅ | ✅ | ✅（推断：日志无失败告警） | ❌ 未点火 | `INST/src/index.js:58-59`；`harness.log` 检索 `command outcome subscription unavailable` = 0 命中 |
| E6 | 未验证≠成功（账本 `unverified` 与运行时 verdict 并列） | ✅ | ✅ | ✅ | ⚠️ 代码成立，无真实样例 | `INST/src/index.js:179-208`（`:202` 显式保留 `unverified`） |

> **方案 §六.2「不要用一个成功同时描述投递成功/运行结束/验收通过」在代码层已成立**，但**没有任何真实命令跑过**，因此「结局归因在真实宿主可达」仍是 unknown——与 `V07`/`V08-INSTALL-002` 的历史结论一致。

### 3.6 模型分派

| # | 能力 | S1 | S2 | S3 | S4 | 证据 |
|---|---|---|---|---|---|---|
| F1 | 分派配置（enabled + allowedRoutes 白名单） | ✅ | ✅ | ✅ | ✅ 已生效：profile 内有 `modelDispatch.enabled:true` 与 2 条 route | `%APPDATA%\dsh-desktop\harness\profiles\web\cordis.patch.yml` → `id: dsh-agent-team` 段；`INST/src/index.js:213-240` |
| F2 | 路由交集与显式选择（禁止隐式继承） | ✅ | ✅ | ✅ | ⚠️ 有测试，无真实分派 | `src/model-dispatch-adapter.js:19-23`；测试 `test/model-dispatch.test.js` |
| F3 | owner 闸门（主会话 + 工作区归属 + 非子会话） | ✅ | ✅ | ✅ | ❌ 未知：无真实分派请求 | `src/model-dispatch-adapter.js:91-102`（`createHostReadAuth`）、`:103-105`（`createHostDispatchContext`，含 live parent/backend/depth/policy） |
| F4 | 两阶段冻结（prepare → confirm，previewHash/超时） | ✅ | ✅ | ✅ | ❌ 未知 | `src/model-dispatch-api.js:23-56` |
| F5 | 真实执行证据 `hostRequestModel` | — | — | — | ❌ **恒 null（设计如此）** | `src/model-dispatch-api.js:62` 硬编码 `hostRequestModel:null, verificationStatus:'unavailable'`；`src/model-dispatch-store.js:51` 落盘亦为 null；GUI 直接显示「hostRequestModel=null」（`src/client.js:1208`、`:1316`） |
| F6 | 分派持久化 | ✅ | ✅ | ✅ | ❌ 未知：`dispatch.sqlite3` 的 occupancy/records/requests **均为 0 行** | `.agent-team-model-dispatch\dispatch.sqlite3`（32 KiB，0 行） |

**结论**：模型分派是「配置已生效 + 闸门代码已加载 + 真实执行**从未发生**」。**方案 §七.2 把模型选择收进「执行配置」之前，必须先承认它今天没有产出任何真实执行证据。**

### 3.7 组织模型（org.json v2 / 角色模板 / 绑定校验）——**未安装**

| # | 能力 | S1 | S2 | S3 | S4 | 证据 |
|---|---|---|---|---|---|---|
| G1 | org.json v2 文档模型（overallCommander/projects/history/requests/dispatches） | ✅ | ❌ | ❌ | ❌ 未知：全盘无 `org.json` | `src/org-model.js:104-108`、`:330-395`（路径 `root/.agent-team-manager/org.json`、损坏自动备份） |
| G2 | 角色模板（dev / marketing / business-analysis / custom） | ✅ | ❌ | ❌ | ❌ | `src/org-model.js:10-48`、`:49`、`:111-140` |
| G3 | 绑定校验（同工作区 / 主会话 / 角色=指挥官直接子会话 / 一会话一角色） | ✅ | ❌ | ❌ | ❌ | `src/org-model.js:444-449`、`:740-781`、`:785-787`、`:791-793`、`:794-798` |
| G4 | 幂等与回执版本（requestId replay、`receiptVersion:2`、v1 拒绝重放） | ✅ | ❌ | ❌ | ❌ | `src/org-model.js:65`、`:242-250`、`:598`、`:613` |
| G5 | v1→v2 迁移（只写一次、形状优先判定） | ✅ | ❌ | ❌ | ❌ | `src/org-model.js:280-290` |
| G6 | 组织指令下发 `org-dispatch`（双通道：sessionController / subagents） | ✅ | ❌ | ❌ | ❌ | `src/org-model.js:968-1101`（`:1010-1024` 计算 deliverable、`:1029-1041` 先注册归因再投递、`:1056-1072` 两条通道）；`src/index.js:41`、`:268` |

> **S2 也标 ❌**：`grep org-model 0.5.6.tgz` 条目列表里没有该文件；`INST/src/` 也没有。所以它连「包已构建」都不是。

### 3.8 P0 只读兼容层与结构化计划草稿

| # | 能力 | S1 | S2 | S3 | S4 | 证据 |
|---|---|---|---|---|---|---|
| H1 | P0 契约（11 个动作、严格字段/大小/路径白名单） | ✅ | ✅ | ✅ | ⚠️ 有真实存储绑定，但见 H3 的边界 | `src/p0-api.js:4-9`、`:17`（locator 白名单）、`:53-69`（校验）；`src/p0-contract.js:3-4` |
| H2 | P0 身份登记（bindings / identities） | ✅ | ✅ | ✅ | ✅ 已用：`bindings=1`、`identities=41` | `.agent-team-workbench-p0\p0.sqlite3` 只读计数；`src/p0-store.py:176-177` |
| H3 | 结构化计划草稿（drafts / draft_versions / plan_revision） | ✅ | ✅ | ✅ | ❌ **未知：`drafts=0`、`draft_versions=0`** | 表结构 `src/p0-store.py:180-181`；`p0-draft-save` 属 WRITES（`:429`）但从未被调用 |
| H4 | 计划校验 / 确认 / 取消（确认需注入 authority） | ✅ | ✅ | ✅ | ❌ **在设计上被禁用**：`capabilities.confirm:false, execute:false` | `src/p0-api.js:70-71`；`index.js` 构造时不传 `confirmAuthority` → `p0-api.js:79` 一律 `CONFIRM_AUTHORITY_UNAVAILABLE` |
| H5 | 导出/只读快照 | ✅ | ✅ | ✅ | ⚠️ `requests=1`（仅有 bootstrap 读或绑定请求） | `src/p0-store.py:183`、`:531` |

> **纠正任务书里的一处预期**：任务书把 P0 描述为「在候选包/源码里，宿主未加载」。实测**P0 已在 0.5.6 包内、已加载、且已有真实绑定（bindings=1 / identities=41）**；真正「未加载」的是 **组织模型**，真正「未使用」的是 **结构化计划草稿与确权**。二者的四态不同，不能合并叙述。

### 3.9 多工作区控制面（0.5.6）

| # | 能力 | S1 | S2 | S3 | S4 | 证据 |
|---|---|---|---|---|---|---|
| I1 | 任意已注册工作区的控制面（message/interrupt/command-outcome） | ✅ | ✅ | ✅ 已加载（文件 13:38 < 重启 14:42） | ❌ 未知：无跨工作区下发记录 | `src/core.js:24-28`；`INST/src/index.js:295-299` |
| I2 | 模型分派放开到任意工作区（空清单=不额外限制） | ✅ | ✅ | ✅ | ❌ 未知：0 条分派 | `src/model-dispatch-adapter.js:19`；profile 配置 `allowedWorkspaceIds: []` |
| I3 | 账本类动作仍严格限定 tracker 根 | ✅ | ✅ | ✅ | ✅ 已用（对非 tracker 工作区返回 `tracker:false`） | `src/core.js:14-19`；`INST/src/index.js:277-278`、`:300` |
| I4 | 「重启后生效」的验收 | — | — | ✅ 已满足（14:42:51 重启） | ❌ 未做重启后复核（对照 `post-restart-verification.md` 的 25/25 判据尚未重跑） | `harness.log:39994/40019` |

### 3.10 观测与会话视图

| # | 能力 | S1 | S2 | S3 | S4 | 证据 |
|---|---|---|---|---|---|---|
| J1 | 工作区会话观测（活动/消息数/工具调用/最近 12 事件） | ✅ | ✅ | ✅ | ✅ 已用 | `src/observe.js:58-85`；返回结构在 `INST/src/index.js:276` |
| J2 | 执行阶段推断（idle/working/tool_calling/unknown + limitations） | ✅ | ✅ | ✅ | ⚠️ 有代码，未逐项核对 | `src/observe.js:10-56`（`:11` 明示「没有任务/Run 绑定，不从文本推断」） |
| J3 | 成员模型路线（每人自己的 provider/model） | ✅ | ✅ | ✅ | ❌ 未知（需真实子会话） | `INST/src/index.js:93-107`、`:116` |

---

## 4. 只属「源码存在」的清单（本轮最重要的一节）

以下能力**只在 `plugin/dsh-agent-team/src/` 的工作树里**，包与宿主都没有，用户界面上完全不存在：

1. **`org-model.js` 全文件（38147 B）**——org.json v2、四类角色模板、绑定校验、v1→v2 迁移、`org`/`org-bind`/`org-unbind`/`org-profile` 四个动作。
2. **`org-dispatch`（组织指令下发）**——`org-model.js:968-1101` + `index.js:268` 的路由 + `index.js:41` 的 capability。它依赖 `createOrgModel({..., outcomes})` 注入结局归因（`index.js:53-54` 注释），是 V08-ORG-003 的在制品。
3. **`index.js` 的 4+1 处差异**（相对 0.5.6 包）：`import createOrgModel`、capability 数组多 `org-model`/`org-dispatch`、`createOrgModel` 实例化、`org*` 路由分支。

这四项的 S2 也是 ❌，**不是「装了没重启」，而是「根本没打包」**。

---

## 5. 「真实场景已验证」的诚实清单

**可以断言已验证（有磁盘/日志/账本证据）**：

| 能力 | 证据类型 |
|---|---|
| 账本 CRUD（建项目、建任务、启动、提交、审核、结项、依赖门禁） | 10 个项目的 `project.json`/`tasks.json`/`events.jsonl` 实体；6 个 completed；v08 两条 `review.approved=true` |
| 项目锁与原子写 | 多 Agent 并发写入未损坏（`events.jsonl` 连续、`tasks.json` 可解析） |
| 产物证据索引 | 任务 `artifacts` 声明 + `evidence-index` 只读读取（GUI 交付维度依据） |
| P0 身份登记 | `bindings=1`、`identities=41`、`requests=1` |
| 插件在真实宿主中被调用 | `harness.log:41457` 一条真实 `team request failed: 请选择主会话` |
| 模型分派配置生效 | profile `cordis.patch.yml` 内 `enabled:true` + 2 条 allowedRoutes |
| 未验证≠成功 的账本语义 | `index.js:202` 保留 `unverified`；`client.js` 六类结局徽章 |

**不能断言已验证 → 全部标 unknown**：

- 结局归因在真实宿主可达（`subscription.available` 值不可读 + 0 条记录）
- 真实命令下发 / 中断 / 投递回执（0 条命令）
- 真实模型分派执行（0 条分派记录，`hostRequestModel` 恒 null）
- 处理记录页 / 决策中心 / 优先级人工覆盖（无 `attention.json`）
- 组织模型与组织指令下发（未打包、未安装）
- 结构化计划草稿的保存/校验/确认（`drafts=0`；确认在设计上禁用）
- 跨工作区下发（0.5.6 新能力，无真实使用记录）
- 五维健康与交付健康在 GUI 的实际渲染（本会话无法观测浏览器）

---

## 6. 回归基线（本轮实测，供后续对比）

在 `plugin/dsh-agent-team` 下、**只读**执行（仅写 `%TEMP%`）：

```
node --test test/*.test.js        # 26 个测试文件
环境：TEAM_TEST_PYTHON=<随包 python>，DSH_PROFILE_DIR=<profile web>
结果：tests 187 / pass 186 / fail 0 / skipped 1 / exit 0
跳过项：p0-read reaches the real store and reports the registered binding
        # SKIP set WORKBENCH_WORKSPACE_ID to run against this installation
```

**说明两点，避免误记**：

1. `V09-00-route-decision.md:35` 的「173 个测试全绿」已过期——源码工作树新增 `org-model.test.js`（含 org-dispatch 用例）后基线是 **187**。
2. 用 `node --test test/`（目录自动发现）会多出 2 个假失败：`test/helpers/p0-process.js` 被当作测试执行、`host.test.js` 因缺 `TEAM_TEST_PYTHON` 导致 bridge 500。**这两个都不属于源码缺陷**，是本轮调用方式造成的，已复现并排除。

---

## 7. 一页速查（给决策用）

| 能力域 | 四态定位 | 一句话 |
|---|---|---|
| 账本（项目/任务/审核/依赖） | S1✅ S2✅ S3✅ **S4 unknown**（GUI 推进路径）／**有真实场景证据**：CLI 与插件写入路径 | 真在用；但 GUI 只能建项目和建任务，推进状态必须走 CLI。**取到 S4 需**在 GUI 中完成一次 `start → complete → review` 全链并留存账本记录 |
| 产物证据 / 交付健康 / 五维 | S1✅ S2✅ S3✅ **S4 unknown** | 「代码与数据基础都在」只到 S1/S2；GUI 渲染未验收；「协作健康」是固定 unknown 占位。**取到 S4 需**一次真实的产物证据落盘 + GUI 渲染验收记录 |
| 优先级 / 决策中心 / 处理记录 | S1✅ S2✅ S3✅ S4❌ | 无任何落盘事项与已解决记录 → 页面存在但无真实数据 |
| 命令下发 / 结局归因 | S1✅ S2✅ S3✅ S4❌ | 幂等、指纹、先注册后投递都写了；0 条真实命令；`subscription` 值不可读 |
| 模型分派 | S1✅ S2✅ S3✅ S4❌ | 配置真生效、闸门真存在、**真实执行 0 次**，`hostRequestModel` 恒 null |
| 组织模型 / org-dispatch | **S1 only** | 源码完成两轮复审，**未打包、未安装、无 UI** |
| P0 只读兼容层 | S1✅ S2✅ S3✅ **S4 unknown** | 绑定/身份已有真实行数（S3）；但**草稿 0 条、确认路径被设计禁用**，草稿与确认分支**从未在真实场景执行过**。**取到 S4 需**一次真实草稿保存 + 一次真实确认 |
| 多工作区控制面 | S1✅ S2✅ S3✅ **S4 unknown** | 已随 14:42:51 重启**生效**（S3），但跨工作区真实使用**从未发生、也无观测记录**。**取到 S4 需**一次跨工作区操作并留存其宿主事件 |
| 回归基线 | — | 187 测试 / 186 pass / 0 fail / 1 skip（只读执行） |
