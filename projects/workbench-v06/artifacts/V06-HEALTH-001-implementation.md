# V06-HEALTH-001 交付健康接入产物证据索引 — 实现说明（V06-HEALTH-002 修订版）

- 任务：V06-HEALTH-001（实现，已 APPROVE，commit `ad5be47`）+ V06-HEALTH-002（产物与文案收尾）
- 团队/角色：engineering / developer
- assignee：`V06-HEALTH-001-developer-lane4` → `V06-HEALTH-002-developer-lane4`
- 文档生成时点：**2026-11-20T19:05:53.330+08:00**（本文件在其后落盘，mtime 见 §8.3 自检）
- 关联产物：`artifacts/V06-HEALTH-001-tests-utf8.txt`（采集开始 2026-11-20T19:03:53.459+08:00，结束 2026-11-20T19:04:29.036+08:00，落盘 mtime 19:04:29.046）

## 0. V06-HEALTH-002 修订摘要（本轮只做这些）

复审指出的 5 项准确性/文案问题，逐项处理如下：

| # | 问题 | 处理 |
| --- | --- | --- |
| 1 | `V06-HEALTH-001-tests-utf8.txt` 旧版本第 2 行的“采集时间”比该文件 mtime 晚约 15 分钟（未来时点，不可能成立） | **重新跑全部命令、用真实时点重写该文件**（未手改字符串）：采集开始 19:03:53.459 / 结束 19:04:29.036，落盘 mtime 19:04:29.046，晚于两者 |
| 2 | 报告里的 smoke 数字是**提交前快照**，与当前账本不符 | 本文 §8.2 明确区分“历史快照（提交前 / 复审时）”与“当前实测”，并给出采集时点 |
| 3 | §2.2/§6 写“账本不完整 → 零 IO”过强（`{projects:[demo],errors:[other]}` 实测会读 demo 一次） | 改为：「无 `projects` 数组 → 零 IO；存在可读 `projects` 时只读其中可读的 slug，`errors` 不额外产生 IO」 |
| 4 | 账本不完整时 reason 写成「1 个项目读取失败（未知项目）」 | 改为「账本不完整（缺少 projects 数组）」；真实 slug 读取失败仍写「N 个项目读取失败（slug…）」，不再出现「未知项目」 |
| 5 | `facts.verified` 未被消费 | 已确认无人读取并**删除**该赋值（`ok + tooLarge` 不再预计算） |

关于边界的说明（透明记录）：第 3 项只需改文档；第 4、5 项落在 `src/management.js`（+`src/overview.js` 一处标志位），
无法只靠产物文本修正，因此做了**最小源码改动**（19 insertions / 9 deletions，逐处摘要、理由与影响声明见 §2.4；
Commander 已裁决保留该改动、不回退）。
未触碰禁止清单：`src/index.js`、`src/client.js`、`src/evidence-index.js`、`lib/`、`package.json`、`scripts/build.mjs`；
未改 `test/`；未运行 build。

## 1. 依赖契约（从代码确认，不照抄任务描述）

`src/evidence-index.js` 导出 `buildEvidenceIndex({projectDir, tasks, observedAt})` 与
`readEvidenceIndex({workspacePath, slug, observedAt})`，后者返回：

```
{ ok: true, slug, observedAt,
  tasks: [{ id, title, assignee, ledgerStatus, declared, evidenceStatus, reason,
            counts: {ok, missing, invalidPath, unreadable, tooLarge}, artifacts: [...] }],
  summary: { total, ok, missing, invalidPath, unreadable, tooLarge,
             tasks: { total, declared, covered, complete, noDeclared, invalidDeclaration },
             coverage, artifactCoverage } }
```

产物条目 `status` 取值（`ARTIFACT_STATUS`）：`ok` / `missing` / `invalid-path` / `unreadable` / `too-large`。
要点：**未声明产物的任务不进 `summary.total`**（单独记在 `summary.tasks.noDeclared`），
`summary.tasks.declared` 只统计至少声明 1 个产物的任务；`too-large` 表示文件存在且为普通文件、
仅因超过 `MAX_SHA_BYTES`（8 MiB）未做哈希，`size`/`mtime` 仍可信。

`src/index.js` 调用点 `managementOverview({workspaces, observe, readLedger, items, version})` 未改，
新增参数带默认值，保持向后兼容。

## 2. 改了什么

### 2.1 `src/management.js`

1. `projectHealth(project, ledger, evidence)` 增加第三个**可选**参数；前 5 维位置、键名、
   其余 4 维的判定与 reason 文本一字未改（delivery 唯一入口是 `deliveryDimension`）。
2. `evidenceFacts(evidence)` 把证据索引规整为 delivery 所需计数，并派生
   `defects = missing + invalidPath + unreadable`、`available = evidence.ok !== false`、
   `ledgerIncomplete = evidence.ledgerIncomplete === true`、`unavailable[]`（只收真实 slug）。
3. reason 文案：任何“证据不可得”都写成可回溯的具体原因——
   `账本不完整（缺少 projects 数组）` 或 `N 个项目读取失败（slug…）`，不再有「未知项目」这种占位标签。
4. 从 `./evidence-index.js` 引入 `MAX_SHA_BYTES` 用于披露 8 MiB 阈值（避免魔法数字）；
   该模块只依赖 node 内置模块，无循环依赖，且本车道未修改它。

### 2.2 `src/overview.js`

1. `managementOverview` 新增可选参数 `readEvidence = readEvidenceIndex`（默认即复用
   `readEvidenceIndex`，测试可注入桩；生产路径永远走真实实现）。
2. `collectEvidence({workspace, ledger, readEvidence})`：
   - slug 取自账本行 `ledger.projects[].slug`（去重、非字符串/空值跳过）；
   - 逐 slug 调 `readEvidenceIndex({workspacePath: workspace.path, slug})`；
   - 成功：`projects.push({slug, evidence: index})`，合并 `index.tasks`（打上 `slug`），
     累加 `index.summary` 各计数与 `summary.tasks` 各计数，最后按合并值**重算**
     `coverage`/`artifactCoverage`（不平均、不照搬单项目比值）；
   - 失败：`projects.push({slug, evidence: null, error})` + `unavailable.push({slug, error})`，
     并置 `ok:false`（**不把失败项目当 0 覆盖**）。
3. **IO 边界（修订，原说法过强）**：`ledger.projects` 不是数组（账本不完整）时，
   `collectEvidence` 立即返回 `{ok:false, ledgerIncomplete:true}`，**不发起任何证据读取（零 IO）**；
   当存在可读的 `projects` 数组时，只对其中可读的 slug 逐个读取，账本里的 `errors[]`
   **不会额外产生 IO**——它既不阻止可读 slug 的读取，也不会触发对失败 slug 的额外重试。
   反例（原文档错处）：`{projects:[demo], errors:[other]}` 会读 `demo` 一次，因此不能笼统说
   “账本不完整就零 IO”。
4. 仅在 `workspace.tracker` 为真时收集证据；非 tracker 工作区 `evidence` 保持 `undefined`，
   `projectHealth` 走 v0.5 原路径，**零额外 IO**。
5. `project.health = projectHealth(project, ledger, evidence)`；overview 其余字段与排序未改。
   证据读取失败**不会**让 overview 失败，也不写入 `errors`（`errors` 仍只表示观察失败），
   因此既有 `errors.length` 断言不受影响。

### 2.3 `test/health-evidence.test.js`（新增，11 例）

v0.5 回归锁（含字面 reason 锁）、全部 ok → observed、缺失+ok → attention、全无声明 → unknown、
声明格式无效、too-large、unreadable、invalid-path 越界、overview 端到端接入、
证据不可得（项目不存在 / 账本读失败）、非 tracker 不读证据 + 部分失败。

### 2.4 HEALTH-002 源码最小改动（diff 摘要、理由与影响声明）

**规模**：`git diff --stat` = 2 files changed，**19 insertions(+), 9 deletions(-)**
（`src/management.js` 14+/6−；`src/overview.js` 5+/3−）。Commander 裁决：保留该改动、不回退。

**逐处 diff 摘要**

| # | 文件 / 位置 | diff | 理由 |
| --- | --- | --- | --- |
| 1 | `management.js` `evidenceFacts()` 的 unavailable 映射 | `'未知项目'` → `null` 并 `.filter(Boolean)` | 占位标签会污染 reason（复审第 4 项）；只有真实 slug 才可回溯 |
| 2 | `management.js` `evidenceFacts()` 事实集 | 新增 `ledgerIncomplete: evidence.ledgerIncomplete === true` | 让「账本不完整」与「slug 读取失败」在 reason 里可区分 |
| 3 | `management.js` `evidenceFacts()` 末尾 | 删除 `facts.verified = facts.ok + facts.tooLarge` | 全仓确认只赋值无读取（复审第 5 项） |
| 4 | `management.js` `unavailableText()` | 增加 `账本不完整（缺少 projects 数组）` 项，多原因用「；」拼接 | 不可得原因必须写进 reason |
| 5 | `management.js` `deliveryDimension()` 的 `!facts.available` 分支 | 抽出 `why` 三选一：账本不完整 / `N 个项目读取失败（slug…）` / 索引不完整 | 消除「1 个项目读取失败（未知项目）」 |
| 6 | `overview.js` `collectEvidence()` 无 projects 分支 | `+ result.ledgerIncomplete = true` | 为 #2 提供事实来源（仍 `ok:false`、零 IO） |
| 7 | `overview.js` 调用处注释 | 修正「账本不完整 ⇒ 零 IO」的过强表述 | 与实测一致（复审第 3 项） |

**影响声明（请复审重点核对此点）**：**交付健康判定矩阵与 5 维结构未变，本改动只影响不可得分支的
reason 文案与未使用字段。** 具体地：

- `attention` / `unknown` / `observed` 的触发条件与优先级未变（§3 矩阵逐条不变）；
- `source` 取值规则未变（`evidence-index` / `evidence-index:partial` / `evidence-index:unavailable`）；
- 其余 4 维（task / execution / collaboration / data）的判定与文案、dimensions 的顺序与长度未变；
- v0.5 回归锁分支 `evidence === undefined || evidence === null` **一行未动**；
- 改动只出现在「证据不可得」分支的字符串、一个未使用的 `facts.verified` 赋值，
  以及该分支所需的 `ledgerIncomplete` 布尔事实（由 overview 新增一个标志位提供）。

**测试时点证据（11/115 是在源码改动之后跑的）**

| 对象 | 时点 | 相对关系 |
| --- | --- | --- |
| `src/management.js` | mtime 2026-11-20T19:01:42.862 | 早于测试开始 19:03:53.459 ✅ |
| `src/overview.js` | mtime 2026-11-20T19:03:47.402 | 早于测试开始 19:03:53.459 ✅ |
| `tests-utf8` 采集 | 开始 19:03:53.459 / 结束 19:04:29.036 | 晚于两个源文件 mtime ✅ |
| `tests-utf8` 落盘 | mtime 2026-11-20T19:04:29.046 | 晚于采集结束 ✅ |

即 `tests-utf8` 中的 11/115 全部在**最终源码状态**下产生；此后未再修改 `src/` 与 `test/`。
`node --check` 两文件 exit 0，既有测试一行未改。

## 3. delivery 判定矩阵（evidence 提供时）

| 条件（自上而下，先命中先返回） | status | source |
| --- | --- | --- |
| `missing + invalidPath + unreadable > 0` | `attention` | `evidence-index`（有不可得项目时 `evidence-index:partial`） |
| `evidence.ok === false` 且无上述缺陷 | `unknown` | `evidence-index:partial` |
| `declared === 0`（无任何产物声明） | `unknown` | `evidence-index` |
| 有 `rejected` 审核记录（`review.approved === false`） | `attention` | `evidence-index` |
| 其余（有声明、无缺陷、无退回） | `observed` | `evidence-index` |

- `observed` 的隐含条件：无 `missing`/`invalid-path`/`unreadable`，因此「全部 ok 且有声明」等价成立；
  `too-large` 计入“可核验”但按 ok-but-unverified 披露。
- 证据不可得时 reason 现在写具体原因：
  - 账本不完整 → `产物证据不可得（evidence-index）：账本不完整（缺少 projects 数组），不用 0 覆盖缺失部分；…`
  - 项目不存在/读取失败 → `产物证据不可得（evidence-index）：N 个项目读取失败（slug…），…`
- 每条证据分支 reason 均含字面量 `evidence-index` 与全量计数
  （ok / missing / invalid-path / unreadable / too-large / declared / taskTotal），可直接回溯字段名。
- `invalid-declaration`（任务的 `artifacts` 不是数组）：**不计缺失、不判 attention**，
  只披露「N 个任务的产物声明格式无效，未计入缺失」——格式错误是账本问题，不是文件不存在。

## 4. evidence 缺席时的兼容策略（硬要求）

- `projectHealth(project, ledger)`（第三参 `undefined`）：**完全走 v0.5 路径**，5 维判定、状态、
  source、reason 文本逐字不变；delivery 仍只看账本 `task.review`（有审核人 + 时间），
  source 为 `ledger:task.review` / `unknown`。
- `projectHealth(project, ledger, null)`：与 `undefined` **deepEqual 级完全一致**（回归锁断言点）。
- 因此“证据不可得”不能用第三参 `null` 表达（否则与回归锁冲突）。overview 传的是
  `{ok:false, ledgerIncomplete?, tasks:[], summary:<全 0>, projects:[{slug, evidence:null, error}], unavailable:[{slug, error}]}`
  ——**每个失败项目的 evidence 字面记为 `null`**（`projects[].evidence === null`），聚合对象表达“证据不可得”。
- 部分成功、部分失败：有具体缺陷仍 `attention`（真实发现不因部分不可得而丢弃），否则 `unknown`
  （不能凭不完整证据认证交付），reason 同时披露缺陷计数与不可得项目。

## 5. tooLarge / unreadable / 其它语义（均写入测试）

- **tooLarge** = ok-but-unverified：计入“可核验”与 `observed`，**不等同 missing、不触发 attention**；
  reason 披露「N 个产物超过 8 MiB，仅按存在性计入、未做哈希校验」并给出 `too-large N` 计数。
- **unreadable**（realpath/stat/readFile 失败）：语义 = 无法确认，与 missing/invalid-path 一样触发
  `attention`，但**单独计数**（测试断言 `0 个缺失、0 个路径越界、2 个不可读` 且 `missing 0`）。
- **invalid-path**（越界/遍历/符号链接逃逸/非普通文件）：`attention`，计入 `invalidPath`。
- **missing**（声明路径不存在）：`attention`，计入 `missing`。
- 「未声明」永不等同「缺失」：`declared === 0` → `unknown`。

## 6. 性能考量

- 证据收集只发生在 `workspace.tracker === true` 的工作区；非 tracker 工作区零额外 IO
  （测试注入 `readEvidence` 桩，断言调用次数为 0）。
- 无 `projects` 数组（账本不完整）→ 零 IO；有 `projects` 时只读其中可读的 slug，
  `errors[]` 不额外产生 IO（不会重试失败 slug，也不阻止可读 slug）。
- slug 先去重再读，避免重复解析同一 `tasks.json`；空/非字符串 slug 直接跳过。
- 复用 `readEvidenceIndex`，未在 overview 重复实现 stat/realpath/越界判定，避免语义分叉；
  每个 slug 一次 `tasks.json` 读取 + 每个已声明产物一次 stat/read（>8 MiB 跳过哈希）。
- 循环内串行 await（沿用 overview 原有逐工作区串行风格）；**未加缓存**——证据随产物变化，
  跨请求缓存会给出陈旧结论（见 §7）。

## 7. 未覆盖边界 / 已知限制

1. **unreadable 的真实端到端**：Windows 上无法不提权稳定制造 EACCES，测试用与
   `readEvidenceIndex` 输出同构（同字段名、同 counts/summary 形状）的合成索引只驱动 delivery 分支；
   `evidence-index.js` 自身的 unreadable 生成路径由其既有测试负责（本车道未改它）。
2. **invalid-declaration 不判 attention**，只披露；若产品要求“声明格式错误也算交付风险”，需改契约。
3. **多 slug 聚合**：summary 计数累加、覆盖率重算；单项目明细留在 `evidence.projects[]`，
   未写入 overview 响应体（保持 `client.js` 消费契约不变）。
4. **无缓存/无并发控制**：一次 overview 会对每个 tracker 工作区每个 slug 重新读索引，延迟线性增长。
5. **未改 index.js 的 evidence 路由**（EVID-001），HTTP/GUI 层未端到端联调（不 build）。
6. **review 与证据的优先级**：证据全部可核验但账本存在 `rejected` 时判 `attention`（保留 v0.5 退回信号）。
7. **`facts.verified` 已删除**（V06-HEALTH-002 §0 第 5 项）；如后续需要“可核验产物数”，
   应显式作为 reason 字段重新引入，而不是留死字段。

## 8. 验证

### 8.1 测试结果（原文见 `artifacts/V06-HEALTH-001-tests-utf8.txt`）

| 命令 | 结果 |
| --- | --- |
| `node --check src\overview.js` | exit 0 |
| `node --check src\management.js` | exit 0 |
| `node --test test\health-evidence.test.js` | tests 11 / pass 11 / fail 0 / skipped 0，exit 0 |
| `node --test test\*.test.js` | tests 115 / pass 115 / fail 0 / skipped 0，exit 0 |

环境：node v24.17.0；`TEAM_TEST_PYTHON` 指向随包 Python
（`%LOCALAPPDATA%\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe`），
`host.test.js` 无失败。

### 8.2 smoke 数字：历史快照 vs 当前实测（修正上一版混淆）

| 时点 | 账本任务 | 声明产物 | ok | 声明任务 | 审核记录 | delivery |
| --- | --- | --- | --- | --- | --- | --- |
| **提交前快照**（V06-HEALTH-001 提交前，HEALTH 自身 artifacts 为空） | 4 | 6 | 6 | 3 | 1 | observed |
| **复审时快照**（Commander 记录） | 4 | 8 | 8 | 4 | 3 | observed |
| **当前实测**（采集 2026-11-20T19:01:30.593 → 19:01:30.966） | 5 | 8 | 8 | 4 | 4 | observed |

上一版报告只写了“6 个声明 / 6 个 ok”，那是**提交前快照**；提交后 HEALTH 自己的两个产物进入账本，
数字变为 8/8；本轮又新增 V06-HEALTH-002 任务（未声明产物）及其审核记录，故当前为 5 个任务 / 4 条审核。

当前实测 reason 原文：
`产物证据已核验（evidence-index）：声明产物 8 个：ok 8、missing 0、invalid-path 0、unreadable 0、too-large 0；5 个任务中 4 个声明了产物；账本中 4 条带审核人和时间的审核记录，0 条退回；不推断测试结果`
（source `evidence-index`，dims=5）。

> 注意：上表每一行都是**带时点的快照**，账本会随任务提交持续变化。本任务（V06-HEALTH-002）提交时
> 会把这两个产物登记为新的产物声明，因此提交后的复核数值必然不同于“当前实测”一行。
> 复核时请按当次采集时点重新读取，不要把表中数字当作当前值。

### 8.3 证据文件时点自检（本轮新规矩：文件内时点必须 ≤ 落盘时间）

| 文件 | 文件内时点 | 落盘 mtime | 关系 |
| --- | --- | --- | --- |
| `V06-HEALTH-001-tests-utf8.txt` | 采集开始 2026-11-20T19:03:53.459 / 结束 19:04:29.036 | 2026-11-20T19:04:29.046 | mtime 晚于两者 ✅ |
| `V06-HEALTH-001-implementation.md` | 生成时点 2026-11-20T19:05:53.330 | 写入即落盘，mtime 必晚于生成时点 ✅ | 提交前用 `Get-Item` 复核 |

核对方法：`Get-Item <file> | Select LastWriteTime` 与文件内`采集/生成时点`直接比较；
本轮所有文件内时点都取自**测试开始前 / 写文件前**的真实系统时间，未手工回填字符串。

## 9. 明确没做的事

- 未重做实现；未改 `src/index.js` / `src/client.js` / `src/evidence-index.js` / `lib/` /
  `package.json` / `scripts/build.mjs`；未跑 `scripts/build.mjs`。
- 未改 `test/`（11 例与 115 全量结果不变）；未改账本结论；未改既有测试断言一行。
- 未 `npm install`、无新增依赖、未装插件、未改宿主配置、未重启 DSH。
- 未触碰 `projects/workbench-live-readonly`；git 只读（未 add/commit/checkout/clean）。
- 未创建子代理；未把“未声明”当“缺失”；未在证据不可得时伪造 0。

## 10. 回滚

`src/management.js`、`src/overview.js`、`test/health-evidence.test.js` 三处独立可回滚
（`git checkout -- …` + 删除新测试文件）。`management.js` 对 `evidence-index.js` 只有
`MAX_SHA_BYTES` 常量依赖，回滚该 import 不影响其余逻辑。产物文本可单独回滚，不影响代码。
