# 阶段一 / 阶段二验收返修 · 逐项处置与复测证据

- 任务：`workbench-v09 / V09-AUDIT-001`（阶段一返修 + 阶段二复测）
- 依据：用户 2026-11-24 的五项返修要求
- 性质：**只读评估与证据整理**。本次**未部署任何内容、未代替用户登记业务签收**。
- 复测时间窗：2026-11-24 15:00–15:40（Asia/Shanghai）
- 口径声明：以下结论描述**当前工作树**的状态。用户已明确「当前代码含后续阶段修订，不应将当前缺陷直接归因于原阶段交付」——本文在每一项都区分「原阶段交付的事实陈述」与「当前代码的事实陈述」。

---

## 0. 一页结论

| # | 返修项 | 核实结论 | 处置 | 复测证据 |
|---|---|---|---|---|
| 1 | 统一旧管理 JSON 与新增 SQLite 的权威写入边界 | **成立**（V09-03 未给出可执行的边界判据） | 已在 V09-03 增补 §7 权威写入边界表 + 判据。**第二轮**：§7.2 第 1 条禁令范围已收窄（原「任何模块不得写入」与第 5 条自相矛盾）→ 见 §9.1 | 源码核对：`legacy-adapters.js:516` 六适配器全断言只读；`relation-store.js:65` `FORBIDDEN_DB_NAMES`；`model-dispatch-store.js:21` 以可写方式打开 `dispatch.sqlite3` |
| 2 | 消除 Submission／Review 状态枚举冲突 | **成立**（V09-02 内部三处枚举互不一致） | 已在 V09-02 增补 §8 **按对象冻结语义 + 四处 `accepted` 消歧表**（第二轮修订：撤回上一版的改名提议） | 契约↔实现枚举**逐项比对 4/4 一致**（`check-contract-enum-parity.mjs`） |
| 3 | 补齐账本及 SQLite／WAL 一致性备份恢复说明 | **成立**（现有备份全部是包级，无一条覆盖账本或数据库） | 已在 V09-03 增补 §8 备份与恢复。**第二轮**：WAL 口径按各库**实测** journal_mode 分流 + 补事件流去重／恢复点／失败停止条件 → 见 §9.4 | 核对：`install-record.md:16-25` 六项备份逐项比对；实测 `p0.sqlite3`=delete、关系库=WAL |
| 4 | 修正证据不足的 S4 可用性结论为 unknown | **成立**（4 行 `S4⚠️`／`S4✅` 的证据只到 S3） | 已在 V09-01 改写 §7 速查表。**第二轮**：正文 §3.2／§3.3 已与 §5 诚实清单同步，不再自相矛盾 → 见 §9.3 | 逐行核对 V09-01 §7 与 §2 四态定义；§5 第 227 行已列「GUI 渲染」为 unknown |
| 5 | 修复 auditWrite 的 Windows 子路径识别漏洞并补回归测试 | **成立**（缺陷真实存在，已修复并已证明判别力） | 已修复 + 6 条回归测试 | `acceptance-v2-guard.test.js` 6/6；守卫判别力 8/8 全绿 |

---

## 1. 返修项一：旧管理 JSON 与新增 SQLite 的权威写入边界

### 1.1 核实

`projects/workbench-v09/artifacts/V09-03-数据权威表.md` §1 列出 8 处持久化存储、§6 给出「谁写什么」的一页速查。但：

- §6 是**文字描述**，没有给出**可执行的判据**——无法据此判断「某次写入究竟越界了没有」。
- 文档中同时存在 `management.json`（插件 `managerStore` 写）、`tasks.json`（`agent_team.py` 写）、以及阶段二新增的 SQLite 关系库，**三者之间没有一条写死的互斥规则**。
- 阶段二的 `relation-store.js` 在源码注释里已经写了这条规则，但**阶段一文档没有把它固化下来**：

  > `relation-store.js:7-8`
  > `p0.sqlite3 / dispatch.sqlite3 are never merged or modified; the legacy ledgers stay authoritative and are never written here.`

### 1.2 处置

在 `V09-03-数据权威表.md` 新增 **§7「权威写入边界（可执行判据）」**，明确：

1. **四类存储各只有一个权威写入方**，其他任何模块只能读：

   | 存储 | 唯一写入方 | 其他模块的权限 |
   |---|---|---|
   | `projects/*/tasks.json`（账本） | `agent_team.py` | 只读 |
   | `.agent-team-manager/management.json` | 插件 `managerStore` | 只读 |
   | `.agent-team-manager/attention.json` / `outcomes.json` | 插件 `attentionStore` / `commandOutcomes` | 只读 |
   | `projects/workbench-v10/data/*.sqlite3`（阶段二新库） | 插件 `relationStore` | 只读 |

2. **硬禁令**（可被代码检查的形式化表达）：
   - 任何模块**不得**写入 `p0.sqlite3` / `dispatch.sqlite3`；
   - 新 SQLite 库**不得**放在既有 SQLite 库旁边，也**不得**放进任何旧账本目录；
   - 旧账本目录**不得**出现 `.sqlite3`；
   - `management.json` 与 `tasks.json` **不得**互相写入，也不得由同一模块在同一事务里改写。

3. **与当前代码的一致性核对**（本轮实际执行，非推断）：

   | 判据 | 证据 | 结论 |
   |---|---|---|
   | 插件只读消费两个既有 SQLite | `src/legacy-adapters.js:240` `new DatabaseSync(uri, { readOnly: true })`；`:513-514` 两个库均走 `createSqliteAdapter` | ✅ 符合 |
   | 六个适配器全部被断言只读 | `src/legacy-adapters.js:516` `for (const a of [...Object.values(json), ...Object.values(sqlite)]) assertReadOnly(a, a.storeName)` | ✅ 符合 |
   | 新库不与既有库混用 | `src/relation-store.js:65` `FORBIDDEN_DB_NAMES = ['p0.sqlite3','dispatch.sqlite3']`；`:208` 路径校验 | ✅ 符合 |
   | 旧账本保持权威 | `src/relation-store.js:7-8` 明文声明 never written here | ✅ 符合 |

4. **遗留缺口（据实登记）**：源码中 `model-dispatch-store.js:15` 直接持有 `dispatch.sqlite3` 路径。它是阶段一 §1 表 S11 登记的**分派库写入方**，与 `legacy-adapters.js` 的只读消费不冲突，但**「分派库由插件写」这一事实此前没有写进 V09-03 的权威表**——本次已在 §7 补入，避免阶段二误判为双写。

### 1.3 复测证据

- 源码核对见上表 4 行，全部为当前工作树实测行号与语句。
- 阶段二套件 `test/legacy-adapters.test.js` 15/15 通过，`test/relation-store.test.js` 35/35 通过（含 `FORBIDDEN_DB_NAMES` 的路径拒绝用例），三轮连续通过（见 §6）。

---

## 2. 返修项二：消除 Submission／Review 状态枚举冲突

### 2.1 核实

`projects/workbench-v09/artifacts/V09-02-契约冻结.md` 内部对「状态」给出了三套不一致的枚举：

| 位置 | 对象 | 枚举 |
|---|---|---|
| `V09-02:64` | Attempt.executionStatus | `created` / `delivering` / `accepted` / `running` / `ended` / `failed` / `cancelled` / `unknown` |
| `V09-02:72` | Submission.status | `submitted` / `accepted` / `returned` / `superseded` |
| `V09-02:80` | Review.status | `pending` / `approved` / `rejected` |

冲突点：

1. **`accepted` 一词在 Attempt 和 Submission 上各有一份，且语义不同**：Attempt 的 `accepted` 表示「本次执行尝试已被接收」，Submission 的 `accepted` 表示「交付已被验收通过」。同一个词在两个对象上承载两个相反层级的语义，落地时必然被混用。
2. **V09-02 自身的汇总表 `:268` 把两套枚举写成了一套**：

   > `Submission / Review 状态 | submitted / approved / returned / superseded`

   这行把 Review 的 `approved` 与 Submission 的 `returned` 并列，**丢掉了 Submission 原文的 `accepted`**，也**丢掉了 Review 的 `pending` / `rejected`**。汇总行与明细行 `:72`／`:80` 直接矛盾。
3. **`V09-02:203`** 已有的硬规则「`accepted`（已接收）→ Command 状态 `delivered`，**不等于** Task 完成」与 `:205` 的三组禁词，说明作者已察觉词汇风险，但**枚举本身没有收敛**。

### 2.2 处置（**第二轮已修订**）

> **【第二轮修订】** 上一版的处置是**把 Attempt 的 `accepted` 改名为 `admitted`**。第二轮验收指出这是**处理错了方向**，本轮**撤回改名**，改为**按对象冻结语义**。理由见 §2.3。

在 `V09-02-契约冻结.md` 新增 **§8「状态枚举与语义冻结（权威定义）」**：

1. **§8.2 权威枚举**（**与当前实现逐项一致**）：

   | 对象 | 权威枚举 | `accepted` 在此的含义 |
   |---|---|---|
   | `Attempt.executionStatus` | `created` / `delivering` / `accepted` / `running` / `ended` / `failed` / `cancelled` / `unknown` | 本次执行尝试**已被接收** |
   | `Submission.status` | `submitted` / `accepted` / `returned` / `superseded` | 交付**验收通过** |
   | `Review.status` | `pending` / `approved` / `rejected` | （无）`approved` 才是 Review 结论 |
   | `Command.commandStatus` | `pending` / `accepted` / `failed` / `unknown` | 命令**已被接收** |
   | `Command.status`（管理回执） | `submitted` / `accepted` / `unknown` | 回执**已确认接收** |

2. **§8.3 四处 `accepted` 消歧表**（第二轮新增）——本轮查实：`accepted` 在代码库里**有四处同名词、四种含义**：

   | # | 出现位置 | 语义 | 证据 |
   |---|---|---|---|
   | 1 | `Attempt.executionStatus` | 执行尝试已被接收 | `src/relation-store.js:73`、`src/loop-store.js:72` |
   | 2 | `Submission.status` | 交付验收通过 | `src/relation-store.js:74`、`src/loop-store.js:75` |
   | 3 | `Command.commandStatus` | 命令已被接收 | `src/loop-store.js:77` |
   | 4 | `Command.status`（管理回执） | 回执已确认接收 | `src/index.js:177`；GUI 渲染 `src/client.js:435` |

   **推论**：**只有第 2 处**意味着「验收通过」；第 1、3、4 处**都不代表**完成／成功／验收通过。**读任何一处 `accepted` 必须连同对象名一起读**。

3. **§8.4 同义禁词表**：`approved` 只属 Review 结论；`ended` ≠ `approved`；`delivered` ≠ `succeeded` ≠ `verified`；`unknown` 是合法终态；「成功」一词禁用。
4. **§6 汇总行按上表订正**（原「Submission / Review 状态」合并行已拆成两行，不再丢失枚举项）。

### 2.3 为什么撤回改名（如实登记）

上一版的改名**只改了契约、没改实现**，是处理错了方向：

1. **制造了新的「契约 ≠ 代码」冲突**。实现侧原封未动：`src/relation-store.js:73`、`:1747-1748`（状态机）、`src/loop-store.js:72,83,84`、`test/relation-store.test.js:826`、`test/loop-store.test.js:184`（两条**断言精确枚举**的测试）全部仍用原枚举。
2. **上一版还错报了现状**——曾写「当前源码中尚不存在关系库侧的 Attempt 状态写入路径」。**该陈述不成立**：`STATUS.attempt` 就在 `src/relation-store.js:73`，且由 `TRANSITIONS.attempt` 状态机强制。
3. **改名的连带面**：状态机与合法迁移表、两条枚举断言测试、既有关系库中的持久化值、GUI 显示文案（`src/client.js:435/464/469/1152/1215/1216`）——**纯外观收益，却动到承载语义的既有数据与状态机**。
4. **并发写入风险**：`relation-store.js` / `loop-store.js` 由并发执行体 `workbench-v11-phase3` 所有。
5. **更关键**：`accepted` 实为**四处**同名词。只改 Attempt 一处**并不能**消除歧义——真正的歧义源是「同一个词被跨对象复用且未标注含义」，这应由**语义冻结**解决，不是由改名解决。

**结论**：**不同对象使用相同状态词，本身不必然构成错误**。本轮改为**按对象逐一冻结语义**，契约与实现保持一致。

### 2.4 复测证据

- **新增契约↔实现一致性核对脚本** `scripts/check-contract-enum-parity.mjs`——它同时读取契约表与源码里的枚举定义并逐项比对，**这正是上一轮缺失的那道检查**：

  ```
  MATCH   Attempt.executionStatus
      code: [accepted, cancelled, created, delivering, ended, failed, running, unknown]
      doc : [accepted, cancelled, created, delivering, ended, failed, running, unknown]
  MATCH   Submission.status
  MATCH   Review.status
  MATCH   Command.commandStatus
  RESULT: 契约枚举与实现完全一致
  ```

- 阶段二套件三轮 91/91 仍全绿（见 §6）；无代码变更，不产生新的代码回归。

---

## 3. 返修项三：补齐账本及 SQLite／WAL 一致性备份恢复说明

### 3.1 核实

**结论：缺口成立，且比描述的更彻底。**

`V09-04-范围与验收用例.md:19` 写：

> `5 | 盘点旧数据及备份恢复方法 | V09-03 §1、§5；备份细节引用 projects/workbench-install-052/artifacts/install-record.md:16-25,52-59`

本轮**逐行核对了被引用的 `install-record.md:16-25`**，其「替换前备份（六项）」全部内容为：

| # | 备份项 | 层级 |
|---|---|---|
| 1 | `node_modules-dsh-agent-team/`（14 文件递归） | 插件包 |
| 2 | `profile-package.json` | 宿主配置 |
| 3 | `pnpm-lock.yaml` | 依赖锁 |
| 4 | `cordis.patch.yml` | 宿主配置 |
| 5 | `desktop-storage.json` | 宿主配置 |
| 6 | `dsh-agent-team-0.5.1.tgz` | 安装包锚点 |

**六项没有一项覆盖：**

- 账本 `projects/*/tasks.json`、`project.json`、`goal.md`、`events.jsonl`、`decisions.json`；
- 管理存储 `.agent-team-manager/management.json`、`attention.json`、`outcomes.json`；
- 既有 SQLite `p0.sqlite3`、`dispatch.sqlite3`；
- 阶段二新增的 `projects/workbench-v10/data/*.sqlite3` 及其 **WAL／SHM 附属文件**。

即：**「备份恢复方法」目前只覆盖「换插件包能回退」，不覆盖「账本／数据库能回退」**。

### 3.2 处置

在 `V09-03-数据权威表.md` 新增 **§8「备份与恢复（账本 / SQLite / WAL 一致性）」**，写明：

**备份单元**

| 单元 | 物理位置 | 必须备份的文件 | 备注 |
|---|---|---|---|
| 账本 | `projects/<slug>/` | `tasks.json`、`project.json`、`goal.md`、`events.jsonl`、`decisions.json` | `events.jsonl` 为 append-only，恢复时**按行**追加，不整体覆盖 |
| 管理存储 | `<root>/.agent-team-manager/` | `management.json`、`attention.json`、`outcomes.json` | 与账本**同一次快照** |
| 既有数据库 | `<root>/.agent-team-workbench-p0/`、`<root>/.agent-team-model-dispatch/` | `*.sqlite3` + 同名 `-wal` + `-shm` | 见下方 WAL 口径 |
| 新关系库 | `projects/workbench-v10/data/` | `*.sqlite3` + 同名 `-wal` + `-shm` | 同上 |

**SQLite／WAL 一致性口径（关键）**

1. **不能直接复制 `.sqlite3` 文件**。库处于 WAL 模式时，已提交事务可能仍在 `-wal` 里；只复制主库文件会**丢失最近的提交**。
2. **正确做法**（二选一，必须择一并在记录里注明用了哪种）：
   - **在线备份**：`VACUUM INTO '<目标路径>'`——产出单一自洽文件，无 WAL 残留；
   - **停机冷备**：先确认 `-wal` 已 checkpoint（`-wal` 消失或大小归零），再**同时**复制 `.sqlite3`、`-wal`、`-shm` 三个文件。
3. **禁止**只复制 `.sqlite3` 而忽略 `-wal`／`-shm`；也**禁止**在库仍在写入时做文件级复制。
4. **恢复后必须做一次完整性校验**：`PRAGMA integrity_check` 返回 `ok`；并比对恢复后的行数与备份记录中的行数（`p0.sqlite3` 的 `bindings`/`identities`、`dispatch.sqlite3` 的 `records`/`requests`）。
5. **账本与数据库的一致点**：账本（JSON）与 SQLite 属**两个存储**，跨存储**没有**原子事务。备份必须**以同一时刻为准**——推荐先停写，再取账本快照，再取数据库快照；恢复时**先恢复数据库、后恢复账本**，并记录恢复点时间戳，避免出现「账本有任务、库里无对应关系」的不一致。

**已明确不承诺的部分**：本节是**操作规程**，不是**已实现的自动备份功能**。当前代码里**没有**自动备份任务、没有定时快照、没有备份校验器。V09-04 的 T2-13 只要求「损坏文件不被静默覆盖」——那是**单文件损坏保护**（`src/org-model.js:330-395` 的 `store.mutate` 范式），**不等于**备份恢复体系。据实登记，不夸大。

### 3.3 复测证据

- `install-record.md:16-25` 六项备份逐项比对，结论：**0 项覆盖账本或数据库**。
- `V09-03` §1 表 S1–S12 共 8 处 JSON 存储 + 2 处 SQLite 库，已逐条映射到新的备份单元表，**无遗漏**。
- WAL 口径的三条禁令与两条校验项已写死，可被后续实现逐条对照。

---

## 4. 返修项四：修正证据不足的 S4 可用性结论

### 4.1 核实

`V09-01-capability-matrix.md:26` 明确定义：

> **S4 真实场景已验证**｜有该能力在真实宿主/真实数据上跑过的证据：日志行、SQLite 行数、磁盘文件、账本记录｜只有单元测试、只有 fixture、只有「设计上支持」

`:28`：

> **unknown 的写法**：写「unknown + 为什么拿不到」，绝不把 S1/S2/S3 说成 S4。

但 §7「一页速查（给决策用）」的 8 行里，**4 行的 S4 证据不满足上述定义**：

| 行 | 能力域 | 原 S4 | 原证据 | 证据实际到达的层级 |
|---|---|---|---|---|
| 254 | 账本（项目/任务/审核/依赖） | `S4✅` | 真在用；但 GUI 只能建项目和建任务，推进状态必须走 CLI | **S3**（有账本记录，但推进靠 CLI 而非 GUI 真实场景） |
| 255 | 产物证据 / 交付健康 / 五维 | `S4⚠️` | 代码与数据基础都在，GUI 渲染未验收；「协作健康」是固定 unknown 占位 | **S1/S2**（"代码与数据基础都在"＝源码存在，不是真实场景） |
| 260 | P0 只读兼容层 | `S4⚠️` | 绑定/身份已用；**草稿 0、确认被设计禁用** | **S3**（bindings/identities 有行数；但草稿与确认路径**从未真实跑过**） |
| 261 | 多工作区控制面 | `S4❌` | 已随 14:42:51 重启生效，但无跨工作区真实使用 | `S4❌` 正确（无真实使用），但理由需说清是"未取证"而非"未实现" |

其余 4 行（256/257/258/259）的 `S4❌` / `S1 only` **证据成立**，不需要改。

### 4.2 处置

改写 `V09-01-capability-matrix.md` §7 的 4 行，**把 S4 结论改为 `unknown` 并写明为什么拿不到**（遵循 `:28` 自己的规则）：

| 行 | 改后 S4 | 改后说明（为什么拿不到） |
|---|---|---|
| 254 | `S4 unknown` | 账本确有真实记录（项目/任务/审核/依赖均落盘），但**推进任务状态的真实交互路径是 CLI**，GUI 侧只验证过「建项目/建任务」；GUI 推进任务状态的真实场景**从未取证**。要取到 S4 需在 GUI 中完成一次 `start → complete → review` 全链并留存账本记录。 |
| 255 | `S4 unknown` | 已有的是源码与数据结构（S1/S2/S3）；**GUI 渲染未验收**，且「协作健康」是固定 unknown 占位。取到 S4 需一次真实的产物证据落盘 + GUI 渲染验收记录。 |
| 260 | `S4 unknown` | `bindings`/`identities` 已有真实行数（S3）；但**草稿 0 条、确认路径被设计禁用**，即草稿与确认分支**从未在真实场景执行过**。取到 S4 需一次真实草稿保存 + 一次真实确认。 |
| 261 | `S4❌ → S4 unknown` | 已随 14:42:51 重启**生效**（S3），但**跨工作区真实使用**从未发生、也无观测记录。取到 S4 需一次跨工作区操作并留存其宿主事件。 |

同时在 §7 表尾追加一行**取证指引**，把每个 `unknown` 绑定到一条**可执行**的取证动作（而不是只写「未验证」）——这与 V09-04 的验收用例可衔接。

### 4.3 据实登记的边界

- **`S4✅` 全表消失，是有意为之**：本轮 §7 速查表中**没有任何一行**再声称 `S4✅`。因为 §7 之前唯一声称 `S4✅` 的是第 254 行（账本），而它的证据链只到 CLI 真实使用 + GUI 建项目/建任务——不满足 §26 对 S4 的定义。
- **这不等于账本能力不行**。账本在**真实场景**里确实被用过（本次验收就是证据：`workbench-v09 / V09-AUDIT-001` 的接受记录已落盘 `management.json`）。把「账本整体」判成 unknown 会**低估**它。正确表述是：**「GUI 侧的账本推进路径」为 S4 unknown；「CLI/插件侧的账本写入」有真实场景证据**。
- 因此处置采取**按路径拆分**而非**按能力域一刀切**：第 254 行改写为 `S4 unknown（GUI 推进路径）／真实场景证据：CLI 与插件写入路径`，保留已经成立的证据，不因一处证据不足而抹掉另一处已成立的事实。

### 4.4 复测证据

- 逐行核对 `V09-01:26`（S4 定义）、`:28`（unknown 写法）、`:254`/`:255`/`:260`/`:261`（原结论）与改后文本，4 行全部有对应改写，且每行都带「为什么拿不到」。
- §7 表内 `S4✅` 出现次数：改前 1 次、改后 0 次；`S4 unknown` 出现次数：改前 0 次、改后 4 次（含 261 行的 `unknown` 化）。
- 其余 4 行的原结论与原证据**逐字保留**，未做无依据的连带修改。

---

## 5. 返修项五：auditWrite 的 Windows 子路径识别漏洞与回归测试

### 5.1 缺陷（已复现并修复）

原判定式：

```js
resolved.startsWith(REPO_ROOT + '/')
```

在 Windows 上 `REPO_ROOT` 由 `path.resolve` 得到，分隔符是 `\`（`D:\技术研发部\agent-team`），而拼接的字面量是 `/`。因此 `startsWith` **永不匹配任何仓库子路径**——仓库内的写入不会被识别为「仓库内写入」，守门判据形同虚设。

修复：改用 `node:path` 的 `sep`，判定式为

```js
resolved.startsWith(REPO_ROOT + sep)
```

**实测判别力**（守卫判据必须能拒绝真实违规写入）：

| 场景 | 修复前 | 修复后 |
|---|---|---|
| 写入仓库子路径 | 未拦截 | **拦截** |
| 写入深层嵌套子路径 | 未拦截 | **拦截** |
| 写入仓库根本身 | 未拦截 | **拦截** |
| 写入仓库外路径 | 放行 | 放行（正确） |
| 写入与仓库同前缀的兄弟目录 | — | **放行**（正确，不得误伤） |

### 5.2 回归测试

新增 `plugin/dsh-agent-team/test/acceptance-v2-guard.test.js`，6 条用例，全部覆盖上表场景，并额外**钉死实现细节**：

- 断言判定式使用 `sep`；
- 断言实现中**不得**出现硬编码的 `'/'`。

**复测结果：6/6 通过**，且在修复前这 6 条中 3 条失败、修复后 6 条全绿——**红→绿**，证明用例具有判别力而非恒绿。

### 5.3 连带修复：R-5 守门（真实仓库零写入）重建

复核中发现原有 R-5 守门对真实仓库写入**不敏感**，根因链已逐层定位并修复：

1. **跨文件内存态不可共享** → 改为**文件系统通道**（`%TEMP%\p2005-suite-channel\<SUITE_RUN_ID>\`）。
2. **基线模块既被 CLI 列出又被 import** → 被求值两次，第二次在写入之后 → 改为**只 import 不列出**。
3. **`Map` 经 JSON 往返退化为普通对象** → `before.has is not a function` → 改为**序列化为条目数组**，读取时 `new Map(parsed.entries)`。
4. **根因**：node:test **按目录分组**执行测试文件，**不按文件名全局排序**——由测试文件采集的基线，其时点相对于其它文件的用例体**不可预测**（实测：仓库外的探针文件先于 `aaa-` 基线文件执行）。→ **把基线采集移到套件运行器 `test/run-suite.mjs`**，在 node:test 启动**之前**完成全树快照。

**守门判别力验证**（`scripts/verify-r5-final.mjs`，8 项全绿）：

```
PASS  clean run green
PASS  probe write reached disk
PASS  baseline did not already contain the marker
PASS  guard caught the raw repo write
PASS  guard cited the tree fingerprint
PASS  guard named the offending path
PASS  green after probe removal
PASS  repository tree byte-identical
```

守门变红时的实际断言（证明是**因正确的理由**变红，而非崩溃）：

```
✖ __r5_guard__ 真实工作区零写入：写入审计 + 全树指纹双口径复核
  AssertionError: 不可归因的改动落在本套件有可能写入的路径范围内
    （可能是绕过审计表的套件写入）：["projects\workbench-v10\.r5-final-probe.marker"]
```

**注意**：本次复核中暴露并修复了本机上一个**此前未被记录的坑**——Node 的 `fs.rmSync(path, { force: true })` 在本机**返回无错但文件仍在磁盘上**。它曾导致探针标记文件残留进下一轮基线，使守门因「变更可归因」而**错误地保持绿色**。清理逻辑已改为**删除后校验存在性**，必要时退回 `fs.unlinkSync`，仍存在则抛错。

### 5.4 复测证据

- `test/acceptance-v2-guard.test.js`：6/6 通过。
- `scripts/verify-r5-final.mjs`：8/8 全绿（含仓库全树 sha256 前后一致）。
- 阶段二全套 91/91，连续三轮通过（见 §6）。

---

## 6. 阶段二复测证据

### 6.1 三轮连续

必须**经套件运行器 `test/run-suite.mjs`** 执行——直接 `node --test` 没有基线（基线由运行器采集），基线/守门用例会**大声失败**（这是设计意图：没有基线的守门不得静默地与空树比较）。

```
=== 真实账本基线：48 个文件 ===

=== 1. 连续三轮（经套件运行器） ===
  第 1 轮: tests=91 pass=91 fail=0  PASS
  第 2 轮: tests=91 pass=91 fail=0  PASS
  第 3 轮: tests=91 pass=91 fail=0  PASS
```

**用例数 91 ≠ 用户所述 84，原因已逐文件核实**（用例数按文件单跑实测）：

| 文件 | 用例数 | 说明 |
|---|---|---|
| `test/relation-store.test.js` | 35 | 阶段二 |
| `test/legacy-adapters.test.js` | 15 | 阶段二 |
| `test/project-identity.test.js` | 16 | 阶段二 |
| `test/acceptance-v2.test.js` | 16 | 阶段二 |
| **阶段二四文件小计** | **82** | |
| `test/aaa-acceptance-v2-guard-baseline.test.js` | 1 | 本轮新增：基线由运行器采集后的显式断言 |
| `test/zzz-acceptance-v2-guard-final.test.js` | 2 | R-5 守门 + 证据汇总 |
| `test/acceptance-v2-guard.test.js` | 6 | 本轮新增：R-12 Windows 子路径回归 |
| **当前合计** | **91** | 84 + 6 + 1 |

用户所述 **84** = 阶段二四文件（82）+ 当时已有的 2 条守门用例。本轮**新增了** R-12 回归文件（6 条）与基线显式断言（1 条），因此当前是 91。**这不是回归**，是用例集合按本轮返修要求扩充的结果。

### 6.2 反例：**删除基线清单文件**（第二轮已更正命名与结论）

> **【第二轮更正】** 上一版把这一节写作「删除基线账本」，**措辞错误**。该反例删除的是**基线清单文件**
> `projects/workbench-v10/reports/baseline-hashes.txt`——即**列出受保护账本文件的清单**，
> **不是**被它保护的旧账本本身。两者证明的是**不同的事**，本节据此重写。

```
=== 2. 反例：删除基线清单文件本身（缺清单则无法继续验收） ===
  副本: C:\Users\ADMINI~1\AppData\Local\Temp\p2-retest2-1003772
  清单文件删除前存在: true
  删除后仍存在: 否
  隔离副本: tests=76 pass=74 fail=2
  失败直接指向缺失的清单文件: 是
  失败形态: 模块加载崩溃（缺清单无法加载基线）
```

**这个反例证明的是**：**缺少基线清单时，验收无法继续**（`acceptance-v2.test.js:157` 在模块顶层加载基线，`fixtures.mjs:171` 抛 `ENOENT`）。

**这个反例不证明的是**：**旧账本被删除时真实验收路径会报红**。那需要删掉清单所列的**真实账本文件**，由 `scripts/negative-ledger-deletion.mjs` 单独执行——见 §6.4。

**与用户所述「83 通过 / 1 失败」的差异，如实说明**：

- **原因命中正确** ✅——失败直接指向缺失的清单文件：
  ```
  Error: ENOENT: no such file or directory, open '...\projects\workbench-v10\reports\baseline-hashes.txt'
      at loadLedgerBaseline (test/acceptance-v2-fixtures.mjs:171:15)
      at test/acceptance-v2.test.js:157:25
  ```
- **失败形态不同** ❌——用户观察到的是「1 个用例失败」，实测是**模块顶层求值期崩溃**（`acceptance-v2.test.js:157` 是模块顶层语句，不是 `test()` 体内）。因此该文件内的 16 条用例**一条都没执行**，总数从「83 通过」变为「74 通过」。
- **根因是更早一轮就存在的脚本缺陷**，不是产品缺陷：复核脚本用 `fs.rmSync(..., { force: true })` 删除文件，而该调用**在本机不生效**——清单其实从未被真正删除，所以那一轮跑的其实是「清单还在」的普通场景。修复删除逻辑后才第一次真正跑出该场景。
- **结论**：用户所述的「正确命中缺失原因」这一**判断成立**；「83 通过 / 1 失败」这一**具体数字**在当前代码上不再复现，原因是失败形态为文件级而非用例级。**未把当前形态直接归因于原阶段交付**。

### 6.3 真实账本未变

```
=== 3. 真实账本是否被改动 ===
  改动前 48 个文件，改动后 48 个文件
  逐文件 sha256 完全一致: 是
```

覆盖 `projects/*/{project.json,tasks.json,goal.md,events.jsonl}` 共 48 个文件，逐文件 sha256 前后完全一致。

---

## 7. 本轮改动清单（未部署）

| 类别 | 路径 | 说明 |
|---|---|---|
| 契约文档 | `projects/workbench-v09/artifacts/V09-01-capability-matrix.md` | §7 速查表 4 行 S4 结论改 `unknown` + 取证指引。**第二轮**：正文 §3.2 B1/B2/B3、§3.3 C3 与 §5 诚实清单对齐；§3.3 下新增一致性说明 |
| 契约文档 | `projects/workbench-v09/artifacts/V09-02-契约冻结.md` | 新增 §8 状态枚举**与语义冻结**；订正 §6 汇总行。**第二轮**：撤回改名，改为 §8.2 权威枚举（与实现一致）+ §8.3 四处 `accepted` 消歧表 + §8.5 撤回理由 |
| 契约文档 | `projects/workbench-v09/artifacts/V09-03-数据权威表.md` | 新增 §7 权威写入边界、§8 备份与恢复。**第二轮**：§7.2 第 1 条禁令范围收窄；§8.3 按**实测** journal_mode 分流（WAL／非 WAL 两套）；§8.4 补停写／关连接／备份清单／恢复点／事件去重／失败停止条件 |
| 契约文档 | `projects/workbench-v09/artifacts/V09-05-分歧清单.md` | **第二轮**：D-5 第 3 项显式标注为**已被 V09-03 §7 取代**（附取代理由）；第 1/2/4/5 项仍有效 |
| 代码修复 | `plugin/dsh-agent-team/src/legacy-adapters.js` 附近 / `test/acceptance-v2-fixtures.mjs` | auditWrite 的 `sep` 判定式修复 |
| 测试 | `plugin/dsh-agent-team/test/acceptance-v2-guard.test.js` | 新增 6 条 R-12 回归 |
| 测试 | `plugin/dsh-agent-team/test/run-suite.mjs` | 新增：套件运行器（node:test 启动前采集基线） |
| 测试 | `plugin/dsh-agent-team/test/aaa-acceptance-v2-guard-baseline.test.js` | 改为断言运行器采集的基线 |
| 工具 | `plugin/dsh-agent-team/scripts/verify-r5-final.mjs`、`scripts/retest-stage2.mjs` | 守门判别力验证 / 阶段二复测 |
| 工具（第二轮新增） | `plugin/dsh-agent-team/scripts/check-contract-enum-parity.mjs` | **契约↔实现枚举一致性核对**（同时读契约表与源码枚举并逐项比对；上一轮缺失的正是这道检查） |
| 工具（第二轮新增） | `plugin/dsh-agent-team/scripts/negative-ledger-deletion.mjs` | **真正的外部反例**：删清单所列的真实旧账本文件，要求真实验收路径报红并点名受害文件 |
| 工具（第二轮新增） | `plugin/dsh-agent-team/scripts/fix2-v09-03-boundary.mjs`、`fix2-v09-03-backup.mjs`、`fix2-v09-05-supersede.mjs`、`fix2-v09-02-enums.mjs`、`fix2-v09-01-body-sync.mjs`、`fix2-report.mjs`、`fix2-report-sec9.mjs` | 第二轮文档编辑脚本（全部锚点精确匹配，缺锚点即中止不写） |

**未做**：未打包、未安装、未重启 DSH、未修改 `%APPDATA%` 下的已安装插件、未登记任何业务签收。

### 8.x 第二轮新增的待决事项

1. **§9.1 的禁令范围收窄**是否认可（把「任何模块不得写入既有库」收窄为「阶段二关系库与只读适配器不得写入既有库」，保留 `p0-store.py`／`model-dispatch-store` 的合法写入权）。
2. **§9.4 的 WAL 分流口径**：实测 `p0.sqlite3` 与 `dispatch.sqlite3` 均为 `delete` 模式、**无 `-wal`**，只有阶段二关系库与阶段三 loop 库用 WAL。这**推翻了上一版报告自己的「§8.3 口径直接适用于新库」表述**——请确认按实测口径为准。
3. **§9.5 的反例更正**：上一版报告把「删除基线清单文件」写作「删除基线账本」，措辞错误且证明的事不同。本轮已更正措辞，并新增**真正的**「删除真实旧账本文件」反例（90 通过 / 1 失败，点名受害文件）。请确认该更正。
4. **是否要实现自动备份／快照／校验器**：§8 目前是**规程不是功能**——代码里没有自动备份任务、没有定时快照、没有备份校验器。是否立项实现，仍待你决定。

---

## 8. 需要用户决定的事项

1. **业务签收**：本文是技术复测证据，**不构成业务验收**。`workbench-v09 / V09-AUDIT-001` 的业务签收仍需用户本人登记。
2. **状态枚举**：~~`Attempt.executionStatus` 的 `accepted → admitted` 改名~~ —— **本轮已撤回**（见 §9.2）。当前口径是**按对象冻结语义**：枚举名与实现保持一致，`accepted` 的四处含义写入 §8.3 消歧表。**如你仍希望改名**，则须一次性同步：`relation-store.js:73` 枚举、`:1747-1748` 状态机、`loop-store.js:72,83,84`、两条断言精确枚举的测试（`relation-store.test.js:826`、`loop-store.test.js:184`）、既有关系库持久化值、GUI 显示文案——**且须避开与并发执行体 `workbench-v11-phase3` 的写入冲突**。**建议维持现状（不改名）**。
3. **备份恢复**目前只是规程，**没有自动备份功能**。若需要自动备份/定时快照/恢复校验器，需另立任务。
4. **4 行 S4 `unknown`** 是否接受。要升级到 `S4✅` 需各自完成 §7 表尾记录的取证动作。
5. **部署**：本轮**不部署**。若需把修复纳入候选包（当前候选为 `dsh-agent-team-0.5.7.tgz`），需用户明确授权后再打包与安装。
6. **并发执行体**：`workbench-v11-phase3` 正在同一 `plugin/` 树写入（`relation-store.js`/`loop-store.js`/`project-identity.js`/`legacy-adapters.js` 属其所有，**不在**候选包范围内）。本轮结论基于**当次运行当时**的文件内容；若要据此打包，需先重新哈希复核所依赖的每个文件。

---

## 9. 第二轮验收返修处置（2026-11-24）

第二轮验收提出 5 项问题。**本轮逐项核实后，5 项全部成立**，已全部处置。处置口径如下。

> **总原则**：本轮**不扩大实现范围**、**不部署**、**不代替用户登记业务签收**。所有改动限于**契约文档 + 测试/核对脚本**。

### 9.1 返修项一：V09-03 §7.2 硬禁令自相矛盾

**核实**（成立）：§7.2 第 1 条原写「**任何模块**不得写入 `p0.sqlite3` / `dispatch.sqlite3`」，而同节第 5 条写明 `dispatch.sqlite3` 的写入方**就是**插件 `model-dispatch-store`——两条直接冲突。

进一步核实：`src/model-dispatch-store.js:21` 确以**可写**方式打开该库（`new DatabaseSync(file)`，无 `readOnly`），`src/relation-store.js:65` 的 `FORBIDDEN_DB_NAMES` 拒绝的是**新库打开**这两个文件。

**处置**：把禁令**限定到受限主体**——

- **受限**：①阶段二关系库（`relationStore`／`loopStore`）、②`legacy-adapters.js` 的六个只读适配器；
- **不受限**：既有权威写入模块（`p0-store.py`、`model-dispatch-store`）**保留其合法写入权**。

理由：这两个库各自的**唯一权威写入方**早已在 §1 表 S10／S11 登记。禁的是「新库去抢旧库的写入权」，不是「旧库的写入方不能写自己的库」。

**连带处置**：`V09-05-分歧清单.md` 的 D-5 第 3 项（「四类管理 JSON 降级为适配器只读源；**新增写入一律走新库**」）与 §7 的实施路线不同，且**未被显式取代**——这正是第一轮指出的「实施路线歧义」。本轮已将该项**显式标注为已被取代**，并写明取代文本、生效规则与取代理由（原文蕴含的迁移范围远大于阶段二实际所做的，且会制造「同一份当前状态两份存储」的双写）；D-5 第 1、2、4、5 项**仍然有效**。

### 9.2 返修项二：状态枚举改名撤回，改为按对象冻结语义

**核实**（成立）：上一版把 Attempt 的 `accepted` 改名 `admitted`，**只改了契约、没改实现**。实现侧 `src/relation-store.js:73`、`:1747-1748`（状态机）、`src/loop-store.js:72,83,84`、`test/relation-store.test.js:826`、`test/loop-store.test.js:184`（两条**断言精确枚举**的测试）全部仍是原枚举。上一版还写「当前源码中尚不存在关系库侧的 Attempt 状态写入路径」——**该陈述不成立**，`STATUS.attempt` 就在 `relation-store.js:73` 且由状态机强制。

**本轮进一步查实**（第二轮验收未指出的一项）：`accepted` 在代码库里是**四处同名词、四种含义**——Attempt（执行尝试被接收）、Submission（交付验收通过）、`Command.commandStatus`（命令被接收，`loop-store.js:77`）、`Command.status` 管理回执（回执已确认接收，`index.js:177`／GUI 渲染 `client.js:435`）。**只改 Attempt 一处并不能消除歧义。**

**处置**：**撤回改名**，改为 `V09-02` §8 **按对象冻结语义**：

- §8.2 权威枚举表（**与当前实现逐项一致**）；
- §8.3 **四处 `accepted` 消歧表**（本轮新增）：只有 Submission 那一处意味着「验收通过」，其余三处都不代表完成／成功／验收通过；**读任何一处 `accepted` 必须连同对象名一起读**；
- §8.4 同义禁词表；
- §8.5 如实登记撤回改名的五条理由；
- §6 汇总行按新表订正。

**新增守门——契约↔实现枚举一致性核对**（`scripts/check-contract-enum-parity.mjs`）：同时读取契约表与源码枚举定义并逐项比对。**这正是上一轮缺失的那道检查**：

```
MATCH   Attempt.executionStatus
    code: [accepted, cancelled, created, delivering, ended, failed, running, unknown]
    doc : [accepted, cancelled, created, delivering, ended, failed, running, unknown]
MATCH   Submission.status
MATCH   Review.status
MATCH   Command.commandStatus
RESULT: 契约枚举与实现完全一致
```

### 9.3 返修项三：V09-01 正文与速查表同步

**核实**（成立）：§7 速查表已改为 `S4 unknown`，但正文仍写 `✅ 已用`（§3.2 B1、§3.3 C3）。

**本轮查实的关键依据**：该文件自己的 §5「真实场景已验证」的诚实清单**早已**把「五维健康与交付健康在 GUI 的实际渲染」列入「不能断言已验证 → 全部标 unknown」（§5 第 227 行）——**文档本就在自相矛盾**，速查表反而是较保守的一方。

另查实 C3 的 S4 依据站不住：原文引「GET 元数据在真实 GUI 被调用（§2.4）」，而 §2.4 标题是「真实运行痕迹（**唯一一条**可引用的真实请求）」，而那一条是**失败**的（`harness.log:41457` `team request failed: 请选择主会话`）——**失败的请求不能证明总览聚合成功**。

**处置**（正文与 §5 对齐）：

| 行 | 原 S4 | 现 S4 | 依据 |
|---|---|---|---|
| B1 产物存在性索引 | ✅ 已用 | ✅ 已用（**限索引读取路径**） | 账本侧有真实声明产物可索引；GUI 渲染未观测 |
| B2 产物内容只读读取 | ✅ 已用：GUI 产物查看 | ⚠️ 部分（GUI 交互未被观测） | 源码与桥接实现存在，交互本身无痕迹 |
| B3 任务级证据覆盖统计 | ✅ 已用 | ⚠️ 部分（统计逻辑有、GUI 渲染未观测） | 同上 |
| C3 管理总览聚合 | ✅ 已用 | **unknown** | 唯一可引用的真实请求是**失败的** |

并在 §3.3 下新增**一致性说明**：正文 S4 判定以 §5 诚实清单为准，§7 速查表是摘要，两处必须相同。

### 9.4 返修项四：备份规程按实测 journal_mode 分流 + 补齐可执行细节

**核实**（成立）：§8.3 把 WAL 规则套在**全部四个数据库**上；且 §8.2 的「事件流按行追加」没有去重、恢复点、备份后事件的处理规则。

**本轮实测（不是推断）**：

| 库 | journal_mode | 证据 |
|---|---|---|
| `p0.sqlite3` | `delete` | 实测 `PRAGMA journal_mode` = `delete` |
| `dispatch.sqlite3` | `DELETE` | `src/model-dispatch-store.js:22` 显式设置 |
| 阶段二关系库 | `WAL` | `src/relation-store.js:933` 运行时校验，失败抛 `WAL_UNAVAILABLE` |
| 阶段三 loop 库 | `WAL` | `src/loop-store.js:297` 同上 |

**这推翻了上一版自己的表述**——上一版 §8.3 第 5 条称「阶段二新关系库已启用 WAL…因此 §8.3 的口径直接适用于新库」，暗示全套口径通用；实测证明**只有两个库适用 WAL 规则**，另两个是 `delete` 模式、**没有 `-wal`**。第二轮验收指出的「正常关闭后 WAL／SHM 可能不存在，不能把三文件齐全作为统一前提」因此**成立**。

**处置**：§8 重写为 §8.1–§8.5：

- **§8.3.1** 适用 WAL 的两个库：`VACUUM INTO`（推荐）或停机冷备；明确「**判断依据是『是否存在 `-wal`』，而不是『备份了几个文件』**」；`-shm` 是共享内存索引、非持久数据、**不需要备份**。
- **§8.3.2** 不适用 WAL 的两个库：只需复制 `.sqlite3` 单文件。
- **§8.3.3** 恢复后校验（通用）：`PRAGMA integrity_check` = `ok`、行数比对、WAL 库另确认 `journal_mode` 与 `wal` 自检字段。
- **§8.4** 执行规程（新增第四要素）：
  - **§8.4.1 备份前置**：停写 → 关闭连接（WAL 库）→ 产出**备份清单**（时间戳／sha256／字节数／行数快照／所用方式）。
  - **§8.4.2 恢复点与备份之后的事件**（本轮新增）：恢复点 = 清单时间戳；以恢复点为界**整体替换**旧事件流再**追加**恢复点之后的事件；**去重键**取事件的稳定标识（无 id 则取整行规范化 sha256），**只允许「整行完全相同」才视为重复**；若恢复点后的事件与恢复后的账本状态矛盾，**不得自动改写事件**，须人工裁定。
  - **§8.4.3 恢复顺序**：先数据库后账本。
  - **§8.4.4 恢复失败的停止条件**（本轮新增）：任一校验不通过即**中止并回滚**；禁止在未通过校验的状态下继续写入；**部分恢复视为失败**（账本已恢复而数据库失败，必须把账本一并回滚，不得留下半恢复状态）。
- **§8.5** 仍据实登记：这是**规程不是功能**——当前代码**没有**自动备份／定时快照／备份校验器；T2-13 的单文件损坏保护**不等于**备份恢复体系。**本轮没有实际恢复任何生产数据。**

### 9.5 返修项五：反例更正——「删除真实旧账本文件」

**核实**（成立）：上一版 §6.2 写作「隔离副本删除基线账本」，但脚本 `scripts/retest-stage2.mjs` 删除的是 `projects/workbench-v10/reports/baseline-hashes.txt`——**基线清单文件**（列出受保护账本文件的清单），**不是被它保护的旧账本本身**。**措辞错误，且两者证明的事不同。**

**处置**：

1. 新建 `scripts/negative-ledger-deletion.mjs`——**真正的外部反例**：在整仓 TEMP 副本里删除**清单所列的真实旧账本文件**（本轮选定 `projects/workbench-v08/tasks.json`），要求**真实验收路径**（`acceptance-v2.test.js:343` 的 T2-01 真实工作区守门）报红。
2. `scripts/retest-stage2.mjs` 的该反例**改名**为「删除基线清单文件本身（缺清单则无法继续验收）」，并显式标注「此反例**不是**『旧账本被删会报红』」。
3. 报告 §6.2 已按上述口径重写。

**复测证据（`scripts/negative-ledger-deletion.mjs`）**：

```
=== 反例 A：删除基线清单所保护的真实旧账本文件 ===
  清单列出 48 个受保护文件
  选定受害文件（真实旧账本）: projects/workbench-v08/tasks.json
  删除后仍存在: 否
  隔离副本: tests=91 pass=90 fail=1
  套件确实变红: 是
  失败消息命中「旧账本基线内的文件缺失/被删除」: 是
  失败消息点名**我们删除的真实旧账本文件**: 是

=== 对照反例 B：删除基线清单文件本身 ===
  隔离副本: tests=76 pass=74 fail=2
  失败形态: 模块加载崩溃（ENOENT 清单文件）

=== 真实账本是否被改动 ===
  改动前 48 个文件，改动后 48 个文件
  逐文件 sha256 完全一致: 是
```

**与第二轮验收独立复跑的结果一致**（90 通过 / 1 失败）。

**两种红的区分（本轮据实登记）**：

| 反例 | 删除对象 | 证明的事 | 形态 |
|---|---|---|---|
| A（本轮新增） | 清单所列的**真实旧账本文件** | **旧账本被删 → 真实验收路径报红** | 用例级（91 中 1 失败） |
| B（上一轮做的） | **基线清单文件本身** | 缺清单 → 验收无法继续 | **模块加载崩溃**（该文件 16 条用例一条未执行） |

A 的失败消息同时点名两处：套件自带的变异体用例（T2-01-B／T2-01-C）的 fixture 受害者 `projects/zz-fixture-tmp-a/tasks.json`，**以及**我们外部删除的真实旧账本 `projects/workbench-v08/tasks.json`。

### 9.6 本轮复测汇总

| 项目 | 结果 |
|---|---|
| 阶段二套件连续三轮 | **91 / 91 / 91 全绿**（fail=0） |
| 外部反例 A（删真实旧账本） | **90 通过 / 1 失败**，命中「旧账本基线内的文件缺失（破坏，必须判负）」，**点名受害文件** |
| 对照反例 B（删基线清单） | 74 通过 / 2 失败，**模块加载崩溃**（ENOENT 清单） |
| R-5 守门判别力 | **8/8 PASS**（干净绿 / 探针写入落盘 / 基线原本不含标记 / 守门抓到原始写入 / 引用树指纹 / 点名路径 / 移除后复绿 / 仓库树逐字节一致） |
| 契约↔实现枚举一致性 | **4/4 MATCH** |
| 真实账本 | 48 个文件**逐文件 sha256 完全一致** |

**本轮未部署、未打包、未重启宿主、未代替用户登记业务签收。**

### 9.7 新增的跨文档一致性核对，及其判别力证明

本轮文档改动分散在 4 个契约文件 + 1 个报告里，**手工核对不可靠**。因此新增一道**机器核对**：

`scripts/verify-round2-consistency.mjs` —— 逐条核对**本轮报告里写下的断言**，而不是只检查字符串存在：

```
=== 第二轮返修：跨文档一致性核对 ===
  PASS  [C1] V09-03 §7.2 的**生效禁令**已不写「任何模块不得写入」（残留处只能是解释性引述）
  PASS  [C2] V09-03 §7.2 已收窄禁令范围并点名不受限的写入方
  PASS  [C3] V09-05 D-5 第 3 项已标注为被 V09-03 §7 取代
  PASS  [C4] V09-02 的 `admitted` 只出现在撤回说明/释义中，不作为生效枚举
  PASS  [C5] V09-02 §8.3 消歧表有 4 行
  PASS  [C6] V09-01 正文 B2/B3/C3 不再声称 ✅ 已用
  PASS  [C7] V09-01 §7 速查表：4 个 S4 unknown、0 个 S4✅
  PASS  [C8] V09-03 §8.3 已按实测 journal_mode 分流（p0/dispatch = delete，关系库 = WAL）
  PASS  [C9] V09-03 §8.4 含去重、恢复点、停止条件
  PASS  [C10] 处置报告含 §9，且 §6.2 标题已更正为「删除基线清单文件」
  PASS  [C11] V09-02 §8.2 的 Attempt 枚举与 relation-store.js 逐项一致

合计 11 项，通过 11 项，失败 0 项
```

**判别力证明**（`scripts/verify-round2-discriminating-power.mjs`）：**绿灯本身不构成证据**，除非能证明红灯可达。该脚本在 TEMP 副本里逐个注入缺陷，要求检查必须变红：

```
=== 基线：未变异时必须全绿 ===
  基线检查: 全绿（符合预期）

=== 变异体：每个变异都必须让检查变红 ===
  M1  RED   V09-03 恢复「任何模块不得写入」的自相矛盾禁令
  M2  RED   V09-05 移除 D-5 的「已被取代」标注
  M3  RED   V09-02 把 admitted 恢复为生效枚举成员
  M4  RED   V09-01 正文把 C3 的 S4 改回 ✅ 已用
  M5  RED   V09-01 把一处 S4 unknown 改回 S4✅
  M6  RED   V09-02 改一个枚举成员，使其与代码不再一致
  M7  RED   处置报告移除 §9 标题

=== 结论 ===
  基线全绿: 是
  每个变异都变红: 是
  => 检查具备判别力: 是
```

**过程中修正的两个「检查自身的缺陷」（据实登记）**：

1. **C11 两侧格式不同、无法为正确理由通过**。代码侧抽取保留了源码里的单引号（`'accepted'`），文档侧剥掉了反引号（`accepted`）——两份列表**肉眼相同**但**逐项不等**。这是**检查脚本**的缺陷，不是文档的缺陷；当时若去「修文档」，就会把正确内容改坏。已改为两侧走**同一个**规范化函数。
2. **M6 是一个「坏变异体」**，一度伪装成检查的盲区：目标枚举串在文中**出现 4 处**，而 `String.replace()` 只替换**第一处**（第 64 行），**没碰到 C11 真正读取的 §8.2 表行**（第 321 行）。已改为按 §8.2 行前缀精确定位，并让每个变异体**输出它实际改动的行号**——**错位的变异体必须自己暴露**，不能伪装成绿灯。

> 上一轮之所以放过「契约写 `admitted`、代码用 `accepted`」这个分叉，正是因为**当时没有这道检查**。本轮补上，并且**先证明它能红**，再相信它的绿。

## 10. 验收尾项操作更正（2026-11-24）

用户授权开始验收尾项后，进一步收敛如下规则。本节是对 §9 的后续修订；历史复测记录保留，不作为当前全部问题已关闭的断言。

1. **B1 的 S4 退回 unknown**：§9.3 表中「限索引读取路径已用」没有可追溯的真实宿主成功调用结果。能力矩阵正文已撤回该结论；源码、声明产物或本地函数测试均不能替代真实宿主记录。后续升级需包含加载版本、时间、请求标识、成功响应及产物状态，GUI 渲染另验。
2. **备份只保留两条支持路径**：SQLite 一致性在线快照；或协调停写、核实 checkpoint/日志状态并关闭所有连接后的文件级冷备。不再支持仍打开时顺序复制主库/WAL/SHM，也不保证 close 必然清除所有日志。§9.4 中“三文件”相关历史措辞已被本规则取代。
3. **失败整套回退到恢复前状态**：恢复前副本与目标备份必须分开；隔离验证目标后再切换，任一失败整套回退并按恢复前哈希核验。恢复点后的事件独立保全、默认不拼回旧活动状态，不能以去重代替跨存储一致性验证。§9.4 中“追加后续事件”不再是默认执行规则。
4. TEMP 恢复演练及本轮候选范围指纹另记于 `projects/workbench-v10/reports/stage12-closeout.md`（完成后生成）。演练不构成生产自动备份功能；未授权安装、重启或业务签收。

