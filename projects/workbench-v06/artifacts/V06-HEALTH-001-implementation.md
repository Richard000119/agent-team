# V06-HEALTH-001 交付健康接入产物证据索引 — 实现说明

- 任务：V06-HEALTH-001「交付健康接入产物证据索引」
- 团队/角色：engineering / developer
- assignee 标签：`V06-HEALTH-001-developer-lane4`
- 改动文件（仅这三个）：
  - `src/management.js`
  - `src/overview.js`
  - `test/health-evidence.test.js`（新增）
- 未触碰：`src/index.js`、`src/client.js`、`src/evidence-index.js`、`lib/`、`package.json`、`scripts/build.mjs`；未执行 `scripts/build.mjs`；未 `npm install`；未新增依赖。

## 1. 依赖契约（先从代码确认，不照抄任务描述）

`src/evidence-index.js` 实际导出 `buildEvidenceIndex({projectDir, tasks, observedAt})` 与
`readEvidenceIndex({workspacePath, slug, observedAt})`，后者返回：

```
{ ok: true, slug, observedAt,
  tasks: [{ id, title, assignee, ledgerStatus, declared, evidenceStatus, reason,
            counts: {ok, missing, invalidPath, unreadable, tooLarge}, artifacts: [...] }],
  summary: { total, ok, missing, invalidPath, unreadable, tooLarge,
             tasks: { total, declared, covered, complete, noDeclared, invalidDeclaration },
             coverage, artifactCoverage } }
```

产物条目 `artifacts[]` 的 `status` 取值（`ARTIFACT_STATUS`）：`ok` / `missing` / `invalid-path` /
`unreadable` / `too-large`。重要：**未声明产物的任务不进 `summary.total`**，它以
`summary.tasks.noDeclared` 单独计数，`summary.tasks.declared` 只统计至少声明 1 个产物的任务。
`too-large` 表示文件存在且是普通文件、只因超过 `MAX_SHA_BYTES`（8 MiB）未做哈希，`size`/`mtime` 仍然可信。

`src/index.js` 第 49 行调用 `managementOverview({workspaces, observe, readLedger, items, version})`，
本车道不改该调用点，新增参数带默认值，因此保持向后兼容。

## 2. 改了什么

### 2.1 `src/management.js`

1. `projectHealth(project, ledger, evidence)` 增加第三个**可选**参数 `evidence`。
   前 5 个维度（task / execution / collaboration / data / delivery）的位置、键名、其余 4 维的
   判定与 reason 文本一字未改。
2. 新增内部函数：
   - `evidenceFacts(evidence)`：把证据索引规整为 delivery 需要的计数（`ok/missing/invalidPath/
     unreadable/tooLarge/total/declared/taskTotal/invalidDeclaration`），并派生
     `defects = missing + invalidPath + unreadable`、`verified = ok + tooLarge`、
     `available = evidence.ok !== false`、`unavailable[]`。结构无法解析时返回 `null`。
   - `deliveryDimension(reviews, rejected, evidence)`：delivery 维度唯一判定入口。
   - `evidenceCountsText` / `unavailableText`：统一 reason 计数文案，保证可回溯。
3. 从 `./evidence-index.js` 引入 `MAX_SHA_BYTES` 用于 reason 中披露体积阈值，避免魔法数字；
   `evidence-index.js` 只依赖 node 内置模块，不构成循环依赖，也未改动其代码。

### 2.2 `src/overview.js`

1. `managementOverview` 新增可选参数 `readEvidence = readEvidenceIndex`（默认即复用
   `readEvidenceIndex`，测试可注入桩；生产路径永远走真实实现）。
2. 新增 `collectEvidence({workspace, ledger, readEvidence})`：
   - slug 取自账本行 `ledger.projects[].slug`（去重、非字符串/空值跳过，避免重复 IO）；
   - 逐 slug 调 `readEvidenceIndex({workspacePath: workspace.path, slug})`；
   - 成功：`projects.push({slug, evidence: index})`，把 `index.tasks` 打上 `slug` 合并，
     `index.summary` 的各计数与 `summary.tasks` 各计数累加，最后按合并后的
     `declared/covered/total/ok` 重算 `coverage`/`artifactCoverage`（不平均、不照搬单个项目比值）；
   - 失败：`projects.push({slug, evidence: null, error})` + `unavailable.push({slug, error})`，
     并置 `ok:false`（**不会**把失败项目当 0 覆盖）；
   - 账本不完整（`ledger` 缺失 / `ledger.error` / `errors[]` / 无 `projects` 数组）：
     没有 slug 可读，直接 `ok:false` + `unavailable` 标记「账本不完整」，**零额外 IO**。
3. 只有在 `workspace.tracker` 为真时才收集证据；非 tracker 工作区 `evidence` 保持
   `undefined`，`projectHealth` 走 v0.5 原路径，**不产生任何额外 IO**。
4. `project.health = projectHealth(project, ledger, evidence)`；overview 的其它字段
   （attention / resolved / errors / projects 排序）未改。证据读取失败**不**让 overview 失败，
   也不写入 `errors`（`errors` 仍只表示观察失败），因此既有 `errors.length` 断言不受影响。

### 2.3 `test/health-evidence.test.js`（新增，11 个用例）

覆盖：v0.5 回归锁（含字面 reason 锁）、全部 ok → observed、缺失+ok → attention、
全无声明 → unknown、声明格式无效、too-large、unreadable、invalid-path 越界、
overview 端到端接入、证据不可得（项目不存在 / 账本读失败）、非 tracker 不读证据 + 部分失败。

## 3. delivery 判定矩阵（evidence 提供时）

| 条件（自上而下，先命中先返回） | status | source |
| --- | --- | --- |
| `missing + invalidPath + unreadable > 0` | `attention` | `evidence-index`（有项目读取失败时 `evidence-index:partial`） |
| `evidence.ok === false` 且无上述缺陷 | `unknown` | `evidence-index:partial` |
| `declared === 0`（无任何产物声明） | `unknown` | `evidence-index` |
| 有 `rejected` 审核记录（`review.approved === false`） | `attention` | `evidence-index` |
| 其余（有声明、无缺陷、无退回） | `observed` | `evidence-index` |

- `observed` 的附加条件：`verified (ok + tooLarge) === total`（即无 `missing`/`invalid-path`/
  `unreadable`），因此「全部 ok 且有声明」等价成立；`too-large` 计入 `verified` 但按
  ok-but-unverified 披露。
- `attention` 的 reason 固定形如：
  `产物证据异常（evidence-index）：{missing} 个缺失、{invalidPath} 个路径越界、{unreadable} 个不可读；声明产物 N 个：ok …；M 个任务中 K 个声明了产物[；J 个项目证据不可得（slug…）]；账本中 … 条审核记录…`
- 每条证据分支的 reason 都含字面量 `evidence-index` 与关键计数（ok / missing / invalid-path /
  unreadable / too-large / declared / taskTotal），可直接回溯到证据索引字段名。
- `invalid-declaration`（任务的 `artifacts` 不是数组）：**不计缺失、不判 attention**，
  只在 reason 披露「N 个任务的产物声明格式无效，未计入缺失」。理由：格式错误是账本问题，
  不是「文件不存在」；把它并入 missing 会伪造缺失计数。

## 4. evidence 缺席时的兼容策略（硬要求）

- `projectHealth(project, ledger)`（第三参 `undefined`）：**完全走 v0.5 原路径**，5 维判定、
  状态、source、reason 文本逐字不变。delivery 仍只看账本 `task.review`（有审核人 + 时间），
  source 仍为 `ledger:task.review` / `unknown`。
- `projectHealth(project, ledger, null)`：与 `undefined` **完全等价**（deepEqual 级一致），
  这是显式的「本次不提供证据」语义，也是回归锁测试的断言点。
- 因此「证据不可得」不能用第三参 `null` 表达，否则会和回归锁冲突。overview 改为传一个
  `ok:false` 的聚合对象：`{ok:false, tasks:[], summary:<全 0>, projects:[{slug, evidence:null, error}], unavailable:[{slug, error}]}`，
  即**每个失败项目的 evidence 字面记为 `null`**（`projects[].evidence === null`），
  聚合对象本身表达「证据不可得」。这样同时满足：
  1. 第三参 `null` 保持 v0.5 语义（回归锁）；
  2. 读取失败 / 项目不存在 / 账本不完整时，delivery reason 明确写「产物证据不可得（evidence-index）」
     并列出失败 slug，status 为 `unknown`（绝不 observed）；
  3. 不伪造 0：全 0 的 summary 仅作为占位，reason 明确「不用 0 覆盖缺失部分」，
     且只有具体缺陷（missing/invalid-path/unreadable）才允许 attention。
- 部分项目成功、部分失败：若有具体缺陷仍 `attention`（真实发现不因部分不可得而丢弃），
  否则 `unknown`（不能凭不完整证据认证交付），reason 同时披露缺陷计数与不可得项目。

## 5. tooLarge / unreadable 语义（明确写入测试）

- **tooLarge**：文件存在、是普通文件、`size > 8 MiB` 故未做 sha256。语义 = **ok-but-unverified**：
  计入 `verified` 与 `observed`，**不等同 missing、不触发 attention**；reason 中披露
  「N 个产物超过 8 MiB，仅按存在性计入、未做哈希校验」，并同时给出 `too-large N` 计数。
  （测试：`too-large 按 ok-but-unverified 计入 observed…`）
- **unreadable**（realpath/stat/readFile 失败，如 EACCES/ENOENT 竞态/IO 错误）：语义 = **无法确认**，
  与 missing / invalid-path 一样按缺陷触发 `attention`，但**在 reason 中单独列计数**，
  不与 missing 混同（测试断言 `0 个缺失、0 个路径越界、2 个不可读` 且 `missing 0`）。
- **invalid-path**（越界/遍历/符号链接逃逸/非普通文件）：触发 `attention`，计入 `invalidPath`。
- **missing**（声明路径不存在）：触发 `attention`，计入 `missing`。
- 「未声明」永远不等于「缺失」：`declared === 0` → `unknown`。

## 6. 性能考量

- 证据收集**只**发生在 `workspace.tracker === true` 的工作区；非 tracker 工作区零额外 IO
  （测试用注入 `readEvidence` 桩验证调用次数为 0）。
- slug 先去重再读，避免账本重复行导致重复解析 `tasks.json`。
- slug 为空/非字符串直接跳过，`readEvidenceIndex` 的路径校验失败也只会变成一条 unavailable 记录，
  不会抛出到 overview。
- 直接复用 `readEvidenceIndex`，没有在 overview 里重复实现 stat/realpath/越界判定逻辑，
  避免语义分叉；单个 slug 一次 `tasks.json` 读取 + 每个已声明产物一次 stat/read（8 MiB 以上跳过哈希）。
- 循环内**串行** await（沿用原 overview 的逐工作区串行风格）；未加缓存——
  evidence 随产物变化，跨请求缓存会给出陈旧结论，本任务不做（见 §7）。
- 失败路径不加 IO：账本不完整时根本不调用 `readEvidenceIndex`。

## 7. 未覆盖边界 / 已知限制

1. **unreadable 的真实端到端**：Windows 上无法在不提权的情况下稳定制造 EACCES，
   测试使用与 `readEvidenceIndex` 输出同构（同字段名、同 counts/summary 形状）的合成索引
   只驱动 delivery 判定分支；`evidence-index.js` 自身的 unreadable 生成路径由该模块既有测试负责，
   本车道未改动它，也未新增真实权限失败用例。
2. **invalid-declaration 不判 attention**（§3 理由），只披露；若后续产品要求「账本声明格式错误也算
   交付风险」，需要单独决策并改 reason/status 契约。
3. **多项目（多 slug）聚合**：summary 采用计数累加、覆盖率重算；这是工作区级 delivery 的需要，
   不表示每个 slug 各自都健康（单项目明细仍在 `evidence.projects[]`，但本任务未把它写进
   overview 响应体，避免改动 `client.js` 消费契约）。
4. **无缓存/无并发控制**：一次 overview 会对每个 tracker 工作区的每个 slug 重新读索引；
   产物特别多时延迟线性增长。未做增量或 mtime 级缓存（跨车道可能由后续任务处理）。
5. **未改 index.js 的 evidence 路由**（EVID-001 刚获批），overview 侧只读复用模块函数；
   HTTP 层与 GUI 层未做端到端联调（不改 client.js，按任务要求不 build）。
6. **review 与证据的优先级**：当证据全部可核验但账本存在 `rejected` 审核记录时判 `attention`
   （保留 v0.5 的退回信号，不因产物存在而掩盖退回）。该规则在文档与测试中显式化，
   但任务原文只要求「全部 ok 且有声明 → observed」，此处按「证据加入判定而非替代判定」实现，
   如需严格按字面只由产物决定，应视为契约变更。
7. **未覆盖**：账本里 `review` 语义扩展、协作/执行维度的证据化、事件流写入、GUI 文案。

## 8. 验证结果（原文见 `artifacts/V06-HEALTH-001-tests-utf8.txt`）

| 命令 | 结果 |
| --- | --- |
| `node --check src\overview.js` | exit 0 |
| `node --check src\management.js` | exit 0 |
| `node --test test\health-evidence.test.js` | tests 11 / pass 11 / fail 0 / skipped 0，exit 0 |
| `node --test test\*.test.js` | tests 115 / pass 115 / fail 0 / skipped 0，exit 0 |

全量运行环境：node v24.17.0，`TEAM_TEST_PYTHON` 指向随包 Python
（`%LOCALAPPDATA%\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe`），
`host.test.js` 无失败。既有测试文件一行未改。

## 9. 明确没做的事

- 没有改 `src/index.js` / `src/client.js` / `src/evidence-index.js` / `lib/` / `package.json` /
  `scripts/build.mjs`，也没有跑 `scripts/build.mjs`。
- 没有 `npm install`、没有新增依赖、没有装插件、没有改宿主配置、没有重启 DSH。
- 没有触碰 `projects/workbench-live-readonly`，git 只读使用（未 add/commit/checkout/clean）。
- 没有创建子代理。
- 没有修改任何既有测试断言；没有把「未声明」当「缺失」；没有在证据不可得时伪造 0 计数。
- 没有扩展 overview 响应体的新字段（保持 client 契约不变）。

## 10. 回滚

三个文件独立可回滚：`git checkout -- src/management.js src/overview.js` 并删除
`test/health-evidence.test.js`。`management.js` 成为对 `evidence-index.js` 的单向依赖
（仅取 `MAX_SHA_BYTES` 常量），回滚该 import 不影响其余逻辑。
