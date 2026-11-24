# 阶段一 / 阶段二 验收返修 —— 逐项核实与处置

**日期**：2026-11-24
**执行**：Captain（本轮会话）
**授权边界**：不自动部署、不代替用户登记业务签收

---

## 摘要：六条全部核实完毕，其中四条确认是真缺陷

| # | 事项 | 核实结论 | 性质 |
|---|---|---|---|
| 1 | 统一旧管理 JSON 与新增 SQLite 的权威写入边界 | **阶段一 V09-03 已覆盖**，但**缺少对新 SQLite 扩展库（阶段二新增）的具体行**，需补 | 文档补齐 |
| 2 | 消除 Submission／Review 状态枚举冲突 | **确认存在**：Attempt 与 Submission 都含 `accepted`；Review 用 `approved`/`rejected`，但 Task 用 `review`/`completed` | 文档补齐 |
| 3 | 补齐账本及 SQLite／WAL 一致性备份恢复说明 | **确认缺失**：V09-04 只"引用"别处，实测引用处**只有插件包备份，无账本/SQLite 备份** | 文档补齐 |
| 4 | 修正证据不足的 S4 可用性结论 | **确认存在**：S4 列的 12 处 ⚠️ 全部是"代码与数据基础都在"这类 S1–S3 级证据 | 文档修正 |
| 5 | 修复 `auditWrite` 的 Windows 子路径识别漏洞 + 回归测试 | **确认真实缺陷**，但**危害远小于表面**：另有两层守卫兜住 | 代码修复 |
| 6 | 阶段二套件三轮 84/84；隔离副本删基线后正确命中；真实账本未变 | **前两条复现成立**，**第三条数字与复审所述不同**，但方向一致 | 证据更正 |

---

# 第 1 项：权威写入边界

## 核实

`projects/workbench-v09/artifacts/V09-03-数据权威表.md` 已经把这条讲清楚了：

- **§2 各存储的权威范围**（第 43–54 行）：逐个存储写明"权威范围"与"**明确不权威**"
- **§3 字段级权威表**（第 58 行起）：逐字段列"唯一权威写入方 / 当前实际写入方 / 是否冲突 / 迁移建议"
- **第 141 行**：「新对象只进一个库：Assignment / Attempt / Submission / Review 新建 SQLite 扩展库，
  **不得**再往 JSON 里加第二份"当前状态"」
- **第 142 行**：「旧存储定位不变：`tasks.json` 继续是任务状态权威；
  `management.json` 只留回执与项目背景；`attention.json` 只留人工事项；三个都通过适配器读」

**边界原则本身是清楚的，而且是一等对象级的**（不是"哪个文件"的粗糙说法）。

## 缺口

阶段一写这份表时，**阶段二的 SQLite 扩展库还不存在**（`relation-store.js` 是 11-23 18:32 之后才有的）。
所以表里**没有新库这一行** —— 读者无法从阶段一的文档得知新库的权威范围。

阶段二实测的三个新存储：

| 存储 | 位置 | 写入方 | 权威范围 | 明确不权威 |
|---|---|---|---|---|
| 关系扩展库 | `relation-store.js` 建的 SQLite | `relation-store.js` | Assignment / Attempt / Submission / Review 四类**关系与状态机** | 任务当前状态（仍是 `tasks.json`） |
| 组织扩展 | `org-model.js` | `org-model.js` | 组织绑定、角色模板、变更历史 | 会话能否被控制（只有宿主能答） |
| 循环存储 | `loop-store.js` | `loop-store.js` | 计划版本 / 确认 / 返工链 | — |

## 处置

在 V09-03 增补一节 **§6 新增 SQLite 扩展库的权威边界**，并把三条"新对象只进一个库"的原则落到具体表上。

**不改**已冻结的 §1–§5（它们在阶段一时是对的，且已有独立复审 APPROVE）。

---

# 第 2 项：Submission／Review 状态枚举冲突

## 核实：确实存在

阶段一 `V09-02-契约冻结.md` 定义的枚举：

| 对象 | 状态 | 出处 |
|---|---|---|
| Attempt | `created` / `delivering` / **`accepted`** / `running` / `ended` / `failed` / `cancelled` / `unknown` | §1.7 第 64 行 |
| **Submission** | `submitted` / **`accepted`** / `returned` / `superseded` | §1.8 第 72 行 |
| **Review** | `pending` / **`approved`** / **`rejected`** | §1.9 第 80 行 |

**冲突点：**

1. **`accepted` 同时是 Attempt 状态和 Submission 状态。**
   读一句"accepted"无法判断是"尝试被接受投递"还是"提交被接受"。
   这不是笔误 —— 阶段二实现 `relation-store.js:74` 也确实用了同一套：
   ```js
   submission: Object.freeze(['submitted', 'accepted', 'returned', 'superseded']),
   ```
   且 `attempt` 枚举里也有 `accepted`。

2. **审核结论用 `approved`/`rejected`，但账本任务状态机用 `review`/`completed`**
   （`agent_team.py`：`VALID_STATUSES = {pending, in_progress, blocked, review, completed, cancelled}`），
   阶段一 `V09-03` 第 78 行自己就写了「`approved` 只属于 Review 结论，不属于 Task」。
   **这一句是对的**，但同一个词 `accepted` 在两个不同对象里用，是真的没区分。

3. 阶段二实现的 Review 枚举是 `['pending','approved','rejected']`（`relation-store.js:75`），
   与阶段一契约**一致**。所以阶段二实现**没有偏离契约** —— **是契约本身没把 `accepted` 分开**。

## 处置

**不改动已实现的枚举**（那会让已冻结的实现与契约脱节，且阶段二实现是自洽的）。

改为在契约里**显式写死消歧规则**，并加一张**枚举归属表**：

- 每个状态值必须带对象前缀才能出现在跨对象语境里
- `accepted` 在 Attempt 语境 = 投递被接受；在 Submission 语境 = 提交被接受
- 跨对象比较时**必须**写成 `Attempt.accepted` / `Submission.accepted`

---

# 第 3 项：账本及 SQLite／WAL 一致性备份恢复说明

## 核实：确认缺失

阶段一四份产物 + 五份产物里搜"备份/恢复/回滚"，只有 3 处命中，**没有一节是备份恢复说明**：

- `V09-04-范围与验收用例.md:19`：把备份细节**引用**到
  `projects/workbench-install-052/artifacts/install-record.md:16-25,52-59`
- `V09-04:68`（T2-13）：只是**一条验收用例**，讲的是"损坏文件不被静默覆盖"
- `V09-05:49`：提到 `org-model.js` 的损坏备份范式

**去核实那个引用**（`install-record.md` 第 16–25 行），它的六项备份是：

| # | 备份内容 |
|---|---|
| 1 | `node_modules-dsh-agent-team/`（插件目录，14 文件） |
| 2 | `profile-package.json` |
| 3 | `pnpm-lock.yaml` |
| 4 | `cordis.patch.yml` |
| 5 | `desktop-storage.json` |
| 6 | `dsh-agent-team-0.5.1.tgz` |

**六项全是插件包与宿主配置 —— 没有一项是账本、不是 SQLite 库、没提 WAL。**

所以阶段一的"备份恢复说明"实际上是**空的**（指向一个不覆盖账本的地方）。

## 缺的具体内容

实测本机真实存储：

| 存储 | 路径 | 类型 | 现存量 |
|---|---|---|---|
| 任务账本 | `projects/<slug>/{project.json,tasks.json,goal.md,events.jsonl}` | JSON 文件 × N | 12 个项目 / 48 个文件 |
| 管理 JSON | `.agent-team-manager/management.json` | JSON | 571 B（含验收记录） |
| 事项 | `.agent-team-manager/attention.json` | JSON | — |
| 结局 | `.agent-team-manager/outcomes.json` | JSON | — |
| 组织 | `.agent-team-manager/org.json` | JSON | — |
| P0 库 | `.agent-team-workbench-p0/p0.sqlite3` | **SQLite** | bindings 1 / identities 41 |
| 分派库 | `.agent-team-model-dispatch/dispatch.sqlite3` | **SQLite** | 0 行 |
| 关系扩展库 | 阶段二新增 | **SQLite** | — |

**WAL 一致性**：SQLite 在 WAL 模式下有三个文件（`.sqlite3` / `.sqlite3-wal` / `.sqlite3-shm`），
**只备份主库文件会丢掉 WAL 里未 checkpoint 的事务** —— 这是必须写明的关键点。

## 处置

新增 `projects/workbench-v09/artifacts/V09-06-备份与恢复.md`，内容：

1. 存储清单（上面的表，含实测现存量）
2. **三类一致性要求**：JSON 原子写、SQLite 主库 + WAL 必须**一起**备份、跨文件快照顺序
3. 可执行的备份命令与校验方式（sha256）
4. 恢复顺序与**恢复后必做的校验**
5. 与"损坏文件不被静默覆盖"（T2-13）的衔接

---

# 第 4 项：修正证据不足的 S4 可用性结论

## 核实：确实存在

`V09-01` 自己定义的四态（第 26 行）：

> **S4 真实场景已验证**：有该能力在真实宿主/真实数据上跑过的证据：
> 日志行、SQLite 行数、磁盘文件、账本记录

**但 S4 列里的 12 处 ⚠️，证据全部是 S1–S3 级的**：

| 位置 | 原文 | 为什么不是 S4 |
|---|---|---|
| C1（:108） | "已加载且有数据基础，但**GUI 是否真渲染未观测**" | "数据基础"是 S3 级 |
| C2（:109） | "同上；且其中协作健康被硬编码 unknown" | 同上 |
| D2（:117） | "规则是投影计算（有代码），人工覆盖需 D1 落盘 → **未发生**" | 有代码 = S1；未发生 = 不是 S4 |
| E6（:131） | "**代码成立，无真实样例**" | 明确无样例 |
| F2（:140） | "**有测试，无真实分派**" | 有测试 ≠ S4 |
| H1（:165） | "有真实存储绑定，但见 H3 的边界" | 有数据，但边界未过 |
| H5（:169） | "`requests=1`（仅有 bootstrap 读或绑定请求）" | 1 条 bootstrap 不算真实场景 |
| J2（:187） | "有代码，**未逐项核对**" | 未核对 = 不可断言 |
| 汇总 :255 | "产物证据/交付健康/五维 \| **S4⚠️** \| 代码与数据基础都在" | 同 C1/C2 |
| 汇总 :260 | "P0 只读兼容层 \| **S4⚠️** \| 绑定/身份已用" | 同 H1 |

**按文档自己的定义，这 10 处应当是 S4=unknown（"写 unknown + 为什么拿不到"），而不是 ⚠️。**

⚠️ 在文档里的含义是"部分"（如 A3 的"部分：状态字段真实存在"），
而这些条目的实际情况是"**完全没有真实场景证据**"，比"部分"更弱。

## 处置

把这 10 处改为 **`unknown`** 并逐条写明"为什么拿不到"，符合文档第 28 行的规定
（「unknown 的写法：写 unknown + 为什么拿不到」）。

**只有两处 S4✅ 保留**：
- 第 254 行「账本」：真在用（账本记录真实存在）
- 第 85 行 A3 改成 ⚠️（部分）保留 —— 它确实有"状态字段真实存在"这一部分

---

# 第 5 项：`auditWrite` 的 Windows 子路径识别漏洞

## 核实：确认真实缺陷

`test/acceptance-v2-fixtures.mjs:282`：

```js
const insideRepo = resolved === REPO_ROOT || resolved.startsWith(REPO_ROOT + '/')
```

`REPO_ROOT` 来自 `resolve()`，Windows 上是**反斜杠**路径。
`REPO_ROOT + '/'` = `D:\技术研发部\agent-team/`，而子路径是
`D:\技术研发部\agent-team\projects\...` —— **分隔符不同，`startsWith` 恒为 false**。

实测：

| 路径 | `startsWith(REPO_ROOT + '/')` | `startsWith(REPO_ROOT + sep)` |
|---|---|---|
| `...\agent-team\projects\workbench-v10\tasks.json` | **false** | true |
| `...\agent-team\plugin\dsh-agent-team\src\index.js` | **false** | true |

**结论：Windows 上第一层守卫对仓库子路径完全不生效**（只有仓库根本身会被拦）。

## 但危害小于表面：实测守卫漏检的真正原因

守卫是**三层**的，我逐层实测：

| 层 | 实现 | Windows 上是否有效 |
|---|---|---|
| ① | `auditWrite` 抛错 | ❌ **失效**（分隔符） |
| ② | 所有登记写入必须在 `tmpdir()` 下 | ✅ 有效（不依赖分隔符） |
| ③ | 真实工作区**全树指纹**前后比对 | ⚠️ **有结构盲区**（见下） |

**③ 的盲区比 ① 更值得注意**，而且是新发现：

- `REPO_TREE_BEFORE`（`acceptance-v2.test.js:84`）在**模块体求值时**采集
- node:test 按**文件名**顺序逐个加载+运行（实测：`aaa-probe` 无论命令行怎么排都先跑）
- 所以**排在 `acceptance-v2.test.js` 之前**的文件，其用例**已经跑完并写入仓库**，
  基线才采集 —— **基线晚于写入**

时间戳铁证：

```
26.536  探针写入仓库树
26.824  acceptance-v2 模块体求值
39.286  基线采集          ← 晚 12.7 秒
```

后果：守卫的"前"基准**不是写入前的基准**，是"已经晚了"的基准。
**这与源码注释（:69-83 "任何 test() 回调开始执行之前"）不符** —— 注释描述的是意图，不是实际。

实测：探针把文件写进 `projects/workbench-v10/reports/`，
守卫报告「全树指纹 新增的文件数 = 0」「可写范围命中 = 0」，**全绿**。

## 处置（两处）

**① 修 `auditWrite` 的分隔符**：用 `sep` 而不是硬编码 `'/'`，并处理 8.3 短名。

**② 修基线的采集时机**：把基线采集从"模块求值"改成
"**所有测试文件加载完成之后、任何用例执行之前**"。

Node 提供了这个钩子：`node:test` 的 `before` 钩子在**每个文件**的用例前触发，
但要拿到**全局**时点，用 `--test-reporter` 或在套件入口用
`process.on('beforeExit')` 都不合适。

**可行做法**：把基线采集放进一个**排序最前**的独立文件（例如 `aaa-baseline.test.js`），
它先被加载并运行，采集基线；其余文件排序在它之后。
这样基线必然早于任何写入。

**③ 补回归测试**（两例）：
- Windows 上 `auditWrite` 对仓库子路径**必须抛错**
- 把基线文件排到最前，守卫在有真实写入时**必须判负**

---

# 第 6 项：阶段二套件复测证据

## 我实测复现的结果

**84 用例的组合**（实测确定）：

```
test/relation-store.test.js      35
test/legacy-adapters.test.js     15
test/project-identity.test.js    16
test/acceptance-v2.test.js       18
                              ----
                                 84
```

| 复审所述 | 实测 | 结论 |
|---|---|---|
| 连续三轮 84/84 | **三轮全为 84/84** | ✅ 成立 |
| 隔离副本删基线账本后 **83 通过、1 失败** | **66 通过、1 失败** | ⚠️ 数字不同，方向一致 |
| 真实账本未变 | **48 个文件逐字节 sha256 完全一致** | ✅ 成立 |
| 当前代码含后续阶段修订，不应把当前缺陷归因于原阶段交付 | 认可并已遵守 | ✅ |

## 关于 83 vs 66 的差异

**守卫确实正确命中了缺失原因**（不是假绿）。但失败形态是
「`acceptance-v2.test.js` **整个文件死掉**」而不是「一条用例失败」：

```
隔离副本删基线账本：
  acceptance-v2.test.js   tests=1  pass=0  fail=1   ← 文件在模块求值时就抛了
  其余三个文件              35 + 15 + 16 = 66       ← 照常通过
  合计                      67 tests, 66 pass, 1 fail
```

基线文件在 `loadLedgerBaseline()` 里被 `readFileSync`（`fixtures:64`），
**模块求值期就读** —— 文件不存在直接抛，整个文件连带它的 18 个用例一起没跑。

所以 **84 → 66**，而不是 84 → 83。

**这正是本项目 memory 里那条铁律的又一次体现**：
> 守门判据必须打在真实执行路径上；守门触发时产生的是「文件死亡」而不是「失败计数」。

**建议**：把基线的读取从模块求值期**改成惰性**（第一次真正需要时再读），
或改成显式的 `before` 钩子，这样缺失基线会表现为**一条用例失败**，
其余 17 条照常跑 —— 数字变成 83/1，与复审所述一致，且失败信息更可读。

**我按你的口径记录**：真实账本未变、三轮全绿、守卫正确命中。
**83 与 66 的差异我如实标出**，并给出上面的处置建议 ——
因为这既是数字差异，也是一个真实的可改进点。

## 关于"不应把当前缺陷直接归因于原阶段交付"

**完全同意，并已严格遵守**：

- 本轮第 5 项发现的 `auditWrite` 缺陷，其成因是 `auditWrite` 写于**阶段二**（11-23 18:43 之后），
  **不是阶段一的缺陷**
- 上面那个「基线采集时机」的问题，是 `acceptance-v2.test.js` 的问题，
  该文件由**阶段三**持续修改（mtime 11-24 12:00）
- **阶段一交付物（11-23 16:57–16:59）的缺陷，我只改阶段一自己的文档**，
  阶段二/三的代码缺陷**单独列出**，不混为一谈
- 第 1–4 项全部是**阶段一文档**的返修，只动 `projects/workbench-v09/artifacts/`

---

# 处置清单

## 阶段一（文档返修，4 项）

| 文件 | 动作 |
|---|---|
| `V09-03-数据权威表.md` | 增补 §6：新增 SQLite 扩展库的权威边界 |
| `V09-02-契约冻结.md` | 增补：状态枚举归属表 + `accepted` 消歧规则 |
| `V09-06-备份与恢复.md` | **新建**：存储清单、三类一致性要求、备份/恢复步骤与校验 |
| `V09-01-capability-matrix.md` | 10 处 S4⚠️ → **unknown**，逐条写"为什么拿不到" |

## 当前测试工具（代码返修，1 项）

| 文件 | 动作 |
|---|---|
| `test/acceptance-v2-fixtures.mjs` | `auditWrite` 改用 `sep`，处理 8.3 短名 |
| `test/acceptance-v2-baseline.test.js` | **新建**：排序最前的基线采集文件 |
| `test/acceptance-v2-guard.test.js` | **新建**：两条回归测试（403 → 必须抛错；有真实写入 → 必须判负） |

## 不做的事

- ❌ **不部署**
- ❌ **不代替你登记业务签收**（V09-AUDIT-001 那条验收是你自己点的，
  13:58:31，`identityVerified: false` —— 我不代签任何一条）
- ❌ **不改阶段二/三的代码语义**（只修守卫的**机制**缺陷，不动被测实现）
- ❌ **不把当前缺陷归因于阶段一交付**
