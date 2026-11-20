# V06-HEALTH-001 独立复审报告

- 任务：V06-HEALTH-001「交付健康接入产物证据索引」
- 复审员标签：`V06-HEALTH-001-reviewer-lane4r`（独立复审，未参与实现）
- 复审时点：2026-11-20 18:47–18:58（Asia/Shanghai）
- 基线提交：`37e57be`（复审期间其他车道另行提交了 `1b09bda`、`db8d35e` 两份文档，仅新增 `projects/workbench-v06/artifacts` 与 reports，不涉及本任务代码；`git diff 37e57be -- plugin/dsh-agent-team` 结果不变）
- 结论：**APPROVE**（功能、兼容性、判定矩阵、计数、IO 边界、测试数字均独立复算成立；无阻断项）
- 但有两处证据标注必须更正（不改变功能验收结论）：① `V06-HEALTH-001-tests-utf8.txt` 头部“采集时间 19:02”不可能成立（文件 mtime 18:46:40，且在复审开始时仍属未来）；② 作者口头给出的真实账本 “6 个声明 / 6 个 ok” 只是提交前快照，提交后账本为 8/8。

> 只读声明：本次复审未修改 `src/`、`test/`、`lib/`、`package.json`、`scripts/build.mjs`、账本或作者产物；未跑 build、未装插件、未改宿主、未重启；未读写 `projects/workbench-live-readonly` 中任何文件；git 仅使用 `diff/status/log/show/rev-parse`，未执行 add/commit/clean/checkout；未创建子代理。新增文件仅为复审产物（本报告、探针、原始输出）。

---

## 1. 复核方法

| 手段 | 说明 |
| --- | --- |
| 真旧实现对照 | `git show 37e57be:plugin/dsh-agent-team/src/management.js` 写入系统临时目录后 `import()`，与新实现跑同一组输入，比较完整 health 对象的 `JSON.stringify`（含键顺序），而不是只信作者测试 |
| 组合回归 | 8 种 project 形状 × 14 种 ledger 形状 × {2 参, 第三参 undefined, 第三参 null} = **336 次**逐字节比较；另用真实 `workbench-v06/tasks.json` 账本再比一次 |
| 判定矩阵 | 用真实 `readEvidenceIndex` 构造 all-ok / missing / invalid-path / too-large / 未声明 / 无效声明 / 越界 slug；unreadable 用**显式标注为合成**的索引（Windows 无法稳定制造 EACCES）；再用 overview 聚合形状验证不可得与部分失败 |
| 计数与聚合 | 两 slug（good=1 ok，bad=1 ok+1 missing）实测聚合；重复 slug 用计数桩；两个项目声明同名相对路径；逐项把 reason 里 `声明产物 …：ok …、missing …` 与 evidence summary 对照 |
| IO 边界 | 注入 `readLedger` / `readEvidence` 桩计数，覆盖非 tracker、账本读失败、空 projects、仅 errors、部分 errors+projects、单项目读取失败 |
| 测试复跑 | 独立运行 `node --test test\health-evidence.test.js`、`node --test test\*.test.js`（`TEAM_TEST_PYTHON` 指随包 Python），并把作者 artifact 与本次输出的 11/115 个用例名逐名对比 |
| 真实 smoke | 只读 `readEvidenceIndex` 真实读取 `projects/workbench-v06`，配真实 `tasks.json` 账本调用 `projectHealth`；另用 `buildEvidenceIndex` 以“HEALTH artifacts=[]”模拟提交前快照，核对 6/6 来源 |
| 只读佐证 | 探针前后对 src/lib/package/build/账本/作者产物做 size+mtime 快照；`git status` 前后一致；`app.asar` mtime 仍 2026-10-20 19:15:50；`~/.dsh` 下无 `dsh-agent-team` 安装副本 |

产物：
- 探针脚本：`projects/workbench-v06/artifacts/v06-health-001-review-probe.mjs`
- 原始输出（UTF-8，无 BOM，281 行）：`projects/workbench-v06/artifacts/v06-health-001-review-utf8.txt`
- 本报告：`projects/workbench-v06/reports/v06-health-001-review.md`

探针运行：`2026-11-20T18:56:50+08:00`，node v24.17.0，`pass=51 fail=0`，exit 0。
测试复跑：命令批次结束时点 `2026-11-20T18:57:35+08:00`（专项 duration 413.2 ms、全量 duration 33 618.6 ms），均 exit 0。

---

## 2. 逐条核对表（对应复审要求 1–9）

| # | 核查点 | 结论 | 独立证据 |
| --- | --- | --- | --- |
| 1 | 范围只改 management.js / overview.js + 新增 health-evidence.test.js；受保护文件零改动；未跑 build | **通过** | `git diff --name-status 37e57be -- plugin/dsh-agent-team` 仅 `M src/management.js`、`M src/overview.js`；`git status` 未跟踪仅新测试；index/client/evidence-index/lib/package/build/cordis 7 项 `git diff` 全空；`lib/client.js` mtime 15:40:04 早于开工 18:41 |
| 2 | 两参 / 第三参 undefined / null 与 37e57be 逐字一致（5 维 key/顺序/status/source/reason） | **通过（最强项）** | 336 次完整对象 JSON 比较 **0 mismatch**；真实 v06 账本同样逐字一致；2 参与 null 互相逐字一致；加证据时前 4 维与基线逐字一致、只有 delivery 变化 |
| 3 | 判定矩阵：missing/invalid-path/unreadable→attention；全 ok 有声明→observed；declared=0→unknown；不可得→unknown；rejected 仍 attention | **通过** | 10 组实测全部命中预期；unreadable 单独计数且 `missing 0`；不可得明确“证据不可得”、绝不出现“已核验”；rejected+全 ok=attention |
| 4 | 不伪造数字：reason 计数 = summary；多 slug 不重复累加/不漏计；coverage 重算 | **通过** | 每组 reason 的 `声明产物 N…ok/missing/invalid-path/unreadable/too-large` 与 summary 逐项相等；两 slug 合计 3/2/1 与逐个索引之和一致；重复 slug 只读 1 次只计 1 次；同名相对路径在两个项目按 2 个真实文件计 |
| 5 | IO 边界：非 tracker 零额外 IO；账本不完整不发证据读；单项目失败只影响该项目 | **通过** | 非 tracker `ledgerCalls=0 evidenceCalls=0`；账本读失败 `evidenceCalls=0`、`errors=[]`、overview 不抛；空 projects/仅 errors 均 0；单 slug 失败只记 unavailable，另一 slug 计数照常；**文档“errors[] 必零 IO”对部分账本不成立（实测 1 次），代码行为合理、属文档表述过强** |
| 6 | index.js 5 参调用在新增默认参后行为不变 | **通过** | `index.js:49` 仍 5 个属性；探针用完全相同 5 参调用 tracker 夹具，默认 `readEvidenceIndex` 生效并 observed；非 tracker 的 5 参调用不进入证据分支 |
| 7 | 测试真实性：11 与 115 可复跑；既有断言未被改 | **通过** | 专项 11/11、全量 115/115、0 fail/0 skip、exit 0；作者 artifact 与本次输出用例名逐名比较 **diff=0**；`git diff 37e57be -- test` 为空（新文件未跟踪）；既有测试文件 mtime 均早于 18:41 |
| 8 | 真实 smoke：observed、6 个声明 6 个 ok | **部分口径需更正** | 提交后真实账本为 **8 声明 / 8 ok / 4 任务 / 3 条审核 / observed**；6/6 只有把 HEALTH 自身 artifacts 置空（提交前状态）才成立，属**提交前快照**，不是最终态 |
| 9 | 诚实性：未覆盖边界如实、合成测试标明 | **基本通过** | unreadable 合成索引在测试注释与 impl §7.1 明确标注；§7 的 7 条限制与实测一致；唯一硬伤是 tests artifact 头部时点写错（见 §5.1），不是测试数字造假 |

---

## 3. 范围与只读边界

时点：18:56:50。探针输出（原始文件第 7–33 行）：

```
$ git diff --name-status 37e57be -- plugin/dsh-agent-team
M	plugin/dsh-agent-team/src/management.js
M	plugin/dsh-agent-team/src/overview.js

$ git status --short -- plugin/dsh-agent-team
 M plugin/dsh-agent-team/src/management.js
 M plugin/dsh-agent-team/src/overview.js
?? plugin/dsh-agent-team/test/health-evidence.test.js
```

- `src/index.js`、`src/client.js`、`src/evidence-index.js`、`lib/`、`package.json`、`scripts/build.mjs`、`cordis.patch.yml` 七项与 `37e57be` **零 diff**（探针逐项 PASS）。
- 关键 mtime（UTC 输出，+08 即 18:xx）：management.js 18:45:46、overview.js 18:43:31、health-evidence.test.js 18:45:53；`src/index.js` 18:19:08、`src/evidence-index.js` 18:19:04、`src/client.js` 15:38:57、`lib/client.js` **15:40:04**、`package.json` 15:58:22、`scripts/build.mjs` 2026-11-19 15:14:40。`lib/client.js` 早于本任务开工（18:41），**未跑 build**。
- 18:42–18:48 窗口内被写的文件只有 3 个本任务文件 + 其他车道 RUN-001 rev.2 产物；没有发现作者越界写。
- `app.asar` mtime 仍 `2026-10-20 19:15:50`；`~/.dsh` 下无 `dsh-agent-team` 安装副本。可作“未装插件/未改宿主”的强佐证（非绝对证明）。
- 探针 S8 前后对 11 个受保护文件做 size+mtime 快照，完全一致；`git status` 前后一致。

---

## 4. 兼容回归（336 次逐字节对照）

做法：旧模块 `git show 37e57be:.../management.js` 写入临时目录并 import；新模块从工作区 import；同一输入分别调用 `old(project, ledger)`、`new(project, ledger)`、`new(project, ledger, undefined)`、`new(project, ledger, null)`，比较 `JSON.stringify` 全对象（键顺序也参与比较）。

输入覆盖：project 8 种（空、summary、error、partial、coverage=partial、sessions loaded、sessions 未载入+工具错误、errors+工具错误）；ledger 14 种（undefined、null、{}、空 projects、空 tasks、blocked/review/completed、approved、rejected、reviewer 空白、缺 at、approved=null、ledger.error、errors+projects、ok:false）。

输出（原始文件第 35–41 行）：

```
PASS  baseline field-for-field equality across 336 calls (2-arg / undefined / null)
PASS  2-arg and null third argument are byte-identical to each other
compatibility comparisons=336 mismatches=0
PASS  real workbench-v06 ledger: 2-arg and null are byte-identical to baseline
PASS  real ledger + evidence: task/execution/collaboration/data identical, only delivery changes
```

另逐维校验 `Object.keys(dimension).join(',') === 'key,label,status,reason,source'`、维度顺序 `task,execution,collaboration,data,delivery`，全部 336 次一致。结论：**两参行为没有任何变化；第三参 undefined/null 与 v0.5 完全等价**，回归锁成立。

---

## 5. 判定矩阵与计数（实测）

证据均来自真实 `readEvidenceIndex`，除 unreadable 明确标注 synthetic（测试文件 `:38-40`、`:165` 与 impl §7.1 均已声明）。

| 场景 | status / source | 关键 reason 摘录（原始文件行号） |
| --- | --- | --- |
| 全部 ok + 有声明 | observed / evidence-index | “声明产物 1 个：ok 1、missing 0…；1 个任务中 1 个声明了产物” (L44) |
| 1 ok + 1 missing | attention / evidence-index | “1 个缺失、0 个路径越界、0 个不可读；声明产物 2 个：ok 1、missing 1…” (L46) |
| 3 种越界（`../`、绝对路径、`C:relative`） | attention / evidence-index | “0 个缺失、3 个路径越界…ok 0、missing 0、invalid-path 3” (L48) |
| **合成** unreadable×2 | attention / evidence-index | “0 个缺失、0 个路径越界、2 个不可读…unreadable 2…missing 0” (L50) |
| 全部任务未声明 | unknown / evidence-index | “未声明产物不等于产物缺失…2 个任务中 0 个声明了产物” (L52) |
| 证据不可得（聚合形状） | unknown / evidence-index:partial | “产物证据不可得…1 个项目读取失败（gone），不用 0 覆盖缺失部分” (L54) |
| 不可得 + approved 审核 | unknown / partial | 绝不出现“产物证据已核验” (L57) |
| 索引结构无法解析 | unknown / evidence-index:unavailable | “无法解析的索引” (L56) |
| rejected + 全部 ok | attention / evidence-index | “产物证据可核验…但账本有 1 条退回审核记录” (L63) |
| too-large（8 MiB+1） | observed / evidence-index | “too-large 1；1 个产物超过 8 MiB，仅按存在性计入、未做哈希校验” (L65) |
| artifacts 非数组 | unknown / evidence-index | “1 个任务的产物声明格式无效，未计入缺失”，无“个缺失” (L67) |
| 非法 slug（bad.slug） | unknown / partial | “1 个项目读取失败（bad.slug）”，overview 不抛 (L90) |
| 部分项目失败 + 1 缺失 | attention / partial | 同时列 “1 个缺失” 与 “1 个项目证据不可得（bad）” (L96) |

计数核验：每个真实索引场景都把 reason 中的 `声明产物 ${total} 个：ok …、missing …、invalid-path …、unreadable …、too-large …` 与 `summary` 逐字段比较，全部相等；没有发现 reason 数字与索引不一致。

### 5.1 聚合（多 slug）

两项目夹具：good=1 ok；bad=1 ok+1 missing。逐 slug 索引之和 `{total:3, ok:2, missing:1}`，聚合 reason 正是 “声明产物 3 个：ok 2、missing 1…；2 个任务中 2 个声明了产物”（L71）。加权 coverage=2/2=1、artifactCoverage=2/3=0.6667；代码 `overview.js:15-20` 的公式为 `covered/declared` 与 `ok/total`，与 evidence-index 定义一致。

- 重复 slug 两行：计数桩显示只调用 1 次、只计 1 个 ok（L75）。
- 两个不同项目声明同名 `artifacts/same.md`：按 2 个真实文件计 2 ok（L77），没有按路径去重造成的漏计。
- 单项目失败：只把失败 slug 记 unavailable，另一项目 1 ok 仍进入 reason；overview `ok:true`、`errors:[]`（L94）。
- 说明：聚合后的 `coverage/artifactCoverage` 没有进入响应体（`projects[]` 无 evidence 字段，L73），因此只能“源码检查 + 按单个索引重算”验证，不能从响应直接读数。

---

## 6. IO 边界（计数桩）

时点 18:56:50：

| 场景 | ledger 调用 | evidence 调用 | 结果 |
| --- | --- | --- | --- |
| 非 tracker（2 个工作区，含不存在路径） | 0 | 0 | delivery 保持 v0.5 文本，unknown (L81–83) |
| tracker + readLedger 抛错 | 1（抛） | **0** | unknown + 证据不可得，errors=[] (L84) |
| tracker + `{projects:[]}` | 1 | **0** | 未声明→unknown (L86) |
| tracker + `{errors:[...]}` 无 projects | 1 | **0** | 不可得→unknown (L88) |
| tracker + `{projects:[demo], errors:[other]}`（部分账本） | 1 | **1** | 可读 slug 照常读；文档“errors[] 必零 IO”不成立 (L92) |
| 部分 slug 读取失败 | 2 | 2 | 只有 bad unavailable；good 计数保留；不是 observed (L94) |
| 部分失败 + 真实缺失 | 2 | 2 | attention，同时披露缺陷与不可得 (L96) |

结论：非 tracker 确实零额外 IO；账本整体读失败/无 projects 时确实不发证据读；单项目失败不会让 overview 抛错或污染 `errors`。唯一偏差是作者文档把“`errors[]`”笼统写成零 IO——**代码行为本身合理**（有可读 projects 就该读），只是文档表述过强，列为非阻断修订。

---

## 7. 调用点兼容（index.js）

- `src/index.js:49` 仍为：
  `managementOverview({workspaces:await workspacesList(),observe:w=>observeWorkspace(ctx,w),readLedger:w=>runBridge(...),items,version})` —— 正好 5 个属性，零 diff。
- 探针用完全相同 5 参形状调用 tracker 夹具：默认 `readEvidenceIndex` 生效，delivery=observed（L100）。
- 5 参非 tracker 调用：delivery 为 v0.5 unknown，reason 不含 `evidence-index`（L102）。
- `overview.js:60` 新增的 `readEvidence=readEvidenceIndex` 是尾随默认参数，旧调用不传也不会改变行为；`readEvidence: undefined` 同样走默认。

---

## 8. 测试真实性与数字

作者 artifact vs 本次独立复跑：

```
专项: tests 11 / pass 11 / fail 0 / skipped 0   exit 0   (duration 413.2 ms)
全量: tests 115 / pass 115 / fail 0 / skipped 0 exit 0   (duration 33 618.6 ms)
用例名逐名比较：health 11 个 diff=0；全量 115 个 diff=0
```

- 专项 11 个用例与全量 115 个用例的名称、顺序与作者 artifact 完全一致；计时不同，属正常。
- `test/health-evidence.test.js` 有 11 个 `test(`、0 个 `.skip/.todo`（探针 S1）。
- `git diff 37e57be -- test` 为空；既有测试文件一个未改（`git status` 也只有新测试未跟踪）。
- 全量 115 = 既有 104 + 新增 11，与 EVID-001 基线 104 口径一致。
- `node --check` 两个源文件 exit 0（原始文件第 279–281 行）。
- 作者测试并非“空跑”：all-ok/missing/invalid-path/too-large/overview 端到端都用真实 `readEvidenceIndex`；unreadable 为合成，但已明确标注，按判定规则不算造假。

---

## 9. 真实 workbench-v06 smoke

时点 18:56:50，只读 `readEvidenceIndex({workspacePath: D:\技术研发部\agent-team, slug:'workbench-v06'})`，配真实 `tasks.json`：

```
real-index.summary:
{"total":8,"ok":8,"missing":0,"invalidPath":0,"unreadable":0,"tooLarge":0,
 "tasks":{"total":4,"declared":4,"covered":4,"complete":4,"noDeclared":0,"invalidDeclaration":0},
 "coverage":1,"artifactCoverage":1}
real-delivery:
{"status":"observed","source":"evidence-index",
 "reason":"产物证据已核验（evidence-index）：声明产物 8 个：ok 8、missing 0、invalid-path 0、unreadable 0、too-large 0；
           4 个任务中 4 个声明了产物；账本中 3 条带审核人和时间的审核记录，0 条退回；不推断测试结果"}
real-task-statuses:
RUN-001 completed/2 artifacts/review true；CAP-001 completed/2/review true；
EVID-001 completed/2/review true；HEALTH-001 review/2/review null
```

**8/8、4 个任务全部声明、delivery=observed 成立**。

作者所称 “6 个声明 / 6 个 ok” 的复算：

```
pre-submission-index.summary: {"total":6,"ok":6,...,"tasks":{"total":4,"declared":3,...}}
pre-submission-delivery: status=observed,
  reason="…声明产物 6 个：ok 6…；4 个任务中 3 个声明了产物…"
```

即：把 `V06-HEALTH-001` 自身 `artifacts` 置空（模拟 `submit-task` 之前的账本）时正好 6/6。`agent_team.py:187` 创建任务时 `artifacts: []`，`:268` 提交时才写入产物列表；作者的 6/6 与这一“提交前快照”完全吻合。它不是造假，但**不是提交后的最终数字**，必须标明时点/状态；若作为“当前账本 smoke”引用则失实。

---

## 10. 发现与处理

### 10.1 证据时点标注错误（必须更正，非功能阻断）

`projects/workbench-v06/artifacts/V06-HEALTH-001-tests-utf8.txt` 第 2 行：

```
# 采集时间: 2026-11-20T19:02+08:00  node: v24.17.0
```

而该文件：

- CreationTime `2026-11-20 18:45:30`，LastWriteTime `2026-11-20 18:46:40.843`；
- 复审开始于 18:47:52，探针在 18:56:50 仍记录 `impossibleFutureClaim=true`。

即“采集时间”比文件最后写入晚 **15 分 19 秒**，且在撰写复审时仍属未来，**不可能成立**。测试内容本身经独立复跑完全一致（11/115、用例名 diff=0），因此这不是测试结果造假，而是**证据头部时点写错**。在“产物证据索引”这个以证据链为主题的任务里，这类标注错误会直接损害 artifact 的可信度，**必须更正**（改为实际采集时间，或删除该行并注明确切运行时刻）。

### 10.2 “6/6” 是提交前快照（需标注）

见 §9。建议把作者 summary 改为：“提交后真实账本 8 声明/8 ok/4 任务/observed；提交前快照 6 声明/6 ok/3 声明任务/observed”。这不是兼容性或矩阵问题。

### 10.3 文档“errors[] → 零 IO”过强（非阻断）

impl.md §2.2/§6 称 `ledger` 缺失 / `ledger.error` / `errors[]` / 无 `projects` 一律零 IO。实测 `{projects:[demo], errors:[other]}` 会读取 demo 的证据（1 次）。代码行为合理（成功读出的项目应参与聚合），但文档应改为：“无 projects 数组（含整体读失败）→ 零 IO；部分 errors + 可读 projects → 只读可读 slug”。

### 10.4 账本不完整时 reason 误称“1 个项目读取失败（未知项目）”（非阻断）

`management.js:42` 把 `slug:null` 映射为 `'未知项目'`，于是账本不完整分支（`overview.js:29-34`）的 reason 变成“1 个项目读取失败（未知项目）”，而实际情况是“账本不完整，没有 slug 可读”。状态 unknown 与“不伪造 0”都正确，仅是文案误导。建议：`unavailable` 记录带 `error` 时，slug 为 null 的分支直接写“账本不完整（缺少 projects 数组）”，不计入“N 个项目”。

### 10.5 归类为“合同优先级”的边界（记录，不判错）

- 证据不可得 + 存在 rejected 审核 → **unknown**（退回信息在 reason 中披露），不是 attention。
- declared=0 + 存在 rejected 审核 → **unknown**（退回信息在 reason 中披露），不是 attention。

依据任务验收“未声明与读取失败判 unknown”，且作者 §7.6 也明确“只有证据全部可核验时才让 rejected 触发 attention”。若产品要求“任何 rejected 都必须 attention”，这两种组合需要改分支顺序；当前实现与文字验收一致。建议在契约里显式写清优先级。

### 10.6 小问题

- `facts.verified`（`management.js:58`）计算后从未使用；impl §3 却把 `verified === total` 写成 observed 的附加条件。实际 observed 依赖 `defects===0`，在正常索引下二者等价。建议删除该字段或显式使用。
- `evidenceFacts` 对“有 summary 但缺少数字段”的畸形对象用 0 补齐（`countOf(...) ?? 0`），可能把畸形索引当成全 0；真实 `readEvidenceIndex` 不会产生这种形状，属防御性边界。
- 测试 `assert.equal(evidence.summary.declared ?? evidence.summary.tasks.declared, 1)`（`:86`）的 `summary.declared` 恒 undefined，是个无效 fallback，建议直接断言 `summary.tasks.declared`。

---

## 11. 非阻断建议（性能/缓存/明细等，按任务要求不阻断）

1. **无缓存、线性增长**：每次 overview 对每个 tracker 工作区的每个 slug 重读 `tasks.json` 并对每个已声明产物 stat/read（8 MiB 以下哈希）。当前 v06 只有 4 任务/8 产物，实测很快；项目增多或产物变大时线性增长。作者 §7.4 已如实披露。若后续要加缓存，需处理产物 mtime/账本变化导致的陈旧结论，不建议本任务做。
2. **串行 await**：`overview.js:41-55` 串行读取 slug；多项目时可用有限并发，但会改变现有 overview 的串行风格，属优化而非本任务必需。
3. **单项目明细未透出**：聚合对象内部有 `projects[]`，但 overview 响应体没有 evidence 字段（保持 client 契约），因此单项目证据明细在 GUI 不可见。作者 §7.3 已披露；若产品需要，应另开任务并同步改 client.js/build。
4. **`coverage/artifactCoverage` 聚合值不可观测**：只存在于内部对象，未进入 reason/响应；目前只能靠源码检查。建议如未来使用，补一个 reason 或调试字段。
5. **reason 里的“0 个任务中 0 个声明了产物”**：在证据不可得分支同时出现 0 计数，虽有“不用 0 覆盖缺失部分”前缀，仍可能被误读。建议不可得分支省略 counts/shape，或写“计数不可用”。
6. **回归锁测试只锁 delivery**：作者测试 `:58-77` 只比较 delivery；本次复审已额外锁完整 5 维（336 次），建议把完整对象比较纳入测试，防未来改动波及 task/data 维度。
7. **MIB 取整**：`MIB = Math.round(MAX_SHA_BYTES/1048576)`；若阈值将来改成非整数 MiB，reason 文案会四舍五入失真。建议直接由字节数格式化。
8. **`readEvidence` 注入参数**：生产默认安全；若外部显式传 `null` 会逐个 slug 抛 TypeError 并被记为 unavailable（不崩，但原因失真），可加 `typeof readEvidence==='function'` 校验。

---

## 12. 诚实性评估

- **合成测试标注**：unreadable 用例在测试文件注释（`:38-40`）与 impl §7.1 明确写“合成、同构索引”，没有说成实测；符合“标明是合成不算造假”。
- **未覆盖边界**：§7 的 7 条（unreadable 真 EACCES、invalid-declaration 不判 attention、单项目明细未进响应、无缓存、未做 HTTP/GUI 联调、rejected 张力、其他维度未证据化）与本次实测一致，没有发现夸大。
- **测试数字**：11/115、用例名、0 fail/0 skip 均独立复现。
- **真实 smoke**：8/8 与 6/6 的差异可由提交前/后状态解释；6/6 不是伪造，但作者未标时点，属表述不严谨。
- **唯一硬伤**：tests artifact 头部采集时间不可能成立（§10.1）。这是证据标注错误，不是测试结果造假；但必须更正后才能作为“原文输出”留存。

---

## 13. 未核实项

1. **unreadable 的真实端到端**：Windows 非提权下无法稳定造 EACCES；本次只用合成索引驱动 delivery 分支，未验真实权限失败（作者已披露）。
2. **HTTP/GUI 端到端**：未启动/重启宿主、未跑 build、未改 client.js；overview 只在 Node 层用桩 observe/readLedger 验证。
3. **“未重启/未装插件”绝对证明**：仅有 `app.asar` mtime 与无安装副本的佐证，无法证明进程从未重启。
4. **作者 git 使用记录**：只能看到当前工作树/历史；无法证明作者未执行过 add/commit（但插件改动仍未提交，与其自述一致）。
5. **聚合 coverage 的运行时值**：未进入响应，只做源码检查 + 单索引重算。
6. **真实多项目工作区性能**：只测 v06 单项目与临时夹具，未在全工作区（含其他项目/大产物）计时；且按边界未读 `workbench-live-readonly`。
7. **rejected 语义**：只看 `task.review.approved===false`（v0.5 既有语义），未把 `review_history` 的旧退回计入；这是既有行为，不是本任务新增，但“rejected 仍 attention”在仅 history 有退回、当前 review 为 null 时不成立。

---

## 14. 复审结论

- **功能与验收：通过。** 两参兼容逐字一致；证据矩阵与计数全部符合；非 tracker 零额外 IO；单项目失败隔离；5 参调用点不变；11/115 测试真实复现；真实账本 observed。
- **阻断项：无。**
- **必须更正的证据标注（不改变功能验收结论，但影响 artifact 可信度）**：
  1. `V06-HEALTH-001-tests-utf8.txt` 的“采集时间 19:02”改为真实时间（或删除该行并注明确切时点）。
  2. 把 6/6 标注为“提交前快照”，提交后为 8/8。
  3. impl.md §2.2/§6 的 “errors[] → 零 IO” 改为“无 projects → 零 IO；部分 errors + 可读 projects 只读可读 slug”。
- **建议**：`unknown` 分支在账本不完整时把 reason 写成“账本不完整（缺少 projects 数组）”，不要写“1 个项目读取失败（未知项目）”；删除未使用的 `facts.verified`。
- **非阻断**：缓存/并发/明细透出/coverage 可观测性/MIB 取整/注入校验等，见 §11。
