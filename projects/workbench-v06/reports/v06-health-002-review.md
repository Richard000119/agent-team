# V06-HEALTH-002 窄幅复审报告

- 任务：V06-HEALTH-002「更正 HEALTH-001 证据时点与 IO 表述」（收尾修正）
- 复审员标签：`V06-HEALTH-002-reviewer-lane4r`（独立复审，未参与实现）
- 复审时点：2026-11-20 19:06–19:12（Asia/Shanghai）
- 基线：`ad5be47`（V06-HEALTH-001 已提交版本）；工作树相对该提交只有 `src/management.js`、`src/overview.js` 与两个 HEALTH-001 产物有改动
- 结论：**APPROVE**（5 条必须更正项全部落实；源码只改不可得 reason 文案/事实标志与死字段清理，判定矩阵、status/source、5 维结构均未变；测试 11/115 复现）
- 非阻断流程项：最终 `implementation.md` 的写入时点（19:06:14，文内生成时点 19:05:53）晚于任务提交（tasks.json 19:05:12 / 事件 19:05:13），`tasks.json` 的提交摘要仍写 19:04:35 / “management.js 15+/4-”；与最终产物的 19:05:53 / 14+/6− 不一致。建议更新 summary 或补一次提交说明，不影响五项内容验收。

> 只读声明：本次复审未修改 `src/`、`test/`、`lib/`、`package.json`、`scripts/build.mjs`、账本或作者产物；未跑 build、未装插件、未改宿主、未重启；未读写 `projects/workbench-live-readonly`；git 仅使用 `diff/status/log/show/grep/rev-parse`，未 add/commit/clean/checkout；未创建子代理。新增文件仅为复审产物（本报告、探针、原始输出）。

---

## 1. 复核方法

| 手段 | 说明 |
| --- | --- |
| 旧实现对照 | `git show ad5be47:.../management.js` 写入临时目录，并把未改动的 `evidence-index.js` 复制到旁边（否则 `./evidence-index.js` 解析失败），与新实现跑同一输入 |
| 336 组合 | 8 种 project × 14 种 ledger × {2 参 / undefined / null} = **336 次**完整 health 对象 `JSON.stringify` 比较 |
| 证据输入不变性 | 12 种 evidence（真实 all-ok / missing / invalid-path / too-large / declared=0 / invalid-declaration、合成 unreadable、真实 slug 不可得、账本不完整、旧 null-slug 聚合、部分缺陷+不可得、畸形索引）× 3 种审核（无 / approved / rejected）= **36 组**：比较前 4 维、delivery status/source，并枚举 reason diff |
| 时点审计 | `Get-Item.LastWriteTime` 对两个产物；正则提取文件内所有 `YYYY-MM-DDTHH:mm:ss(.SSS)+08:00` 和所有 `HH:mm:ss(.SSS)`，逐项与 mtime 比较；检查 `19:02` 残留 |
| smoke 复算 | 只读 `readEvidenceIndex` 读真实 v06；用 `buildEvidenceIndex` 重建“提交前 / 复审时 / 19:01:30 当前”三行，逐项核对作者的 6/6、8/8、8/8 与任务/声明/审核数 |
| 源码语义 | `git diff ad5be47` 逐行 + 36 组证据输入；检查 `facts.verified` 与 `未知项目` 残留（`git grep` 全插件） |
| 测试复跑 | 独立运行 `node --test test\health-evidence.test.js` 与 `node --test test\*.test.js`（`TEAM_TEST_PYTHON` 指随包 Python），与更新后的作者 artifact 逐用例名比较 |

产物：
- 探针：`projects/workbench-v06/artifacts/v06-health-002-review-probe.mjs`
- 原始输出（UTF-8，无 BOM，探针 133 行 + 复跑/交叉核对）：`projects/workbench-v06/artifacts/v06-health-002-review-utf8.txt`
- 本报告：`projects/workbench-v06/reports/v06-health-002-review.md`

探针时点：`2026-11-20T19:09:08+08:00`，node v24.17.0，`pass=40 fail=0`，exit 0。测试复跑：19:10 前后，专项 11/11、全量 115/115，exit 0。

---

## 2. 5 条必须更正项逐条核对

| # | 复审要求 | 结论 | 独立证据 |
| --- | --- | --- | --- |
| 1 | tests-utf8 已重跑重写；文件内所有时点 ≤ mtime；无 19:02；implementation.md 同理 | **通过** | tests：mtime `19:04:29.046`，文内仅 `19:03:53.459`（开始）与 `19:04:29.036`（结束），均 ≤ mtime；`has19:02=False`。impl：mtime `19:06:14.201`，文内 8 个短时点最大 `19:05:53.330`，全部 ≤ mtime；`has19:02=False`。探针 S6 全 PASS |
| 2 | implementation.md 给出“提交前 / 复审时 / 当前”三行对照，注明提交会新增产物声明；当前数字与复算一致 | **通过** | impl §8.2（L215–232）三行齐全，且 L230–232 明确“本任务提交会新增产物声明，复核按当次采集”。三行复算：6/6/4任务/3声明/1审核；8/8/4/4/3；8/8/5/4/4，全部 observed（原始输出 S7） |
| 3 | §2.2/§6 改为“无 projects → 零 IO；有可读 projects 只读可读 slug，errors 不额外 IO”，并写反例 | **通过** | impl L74–80 与 L178–180 逐字符合；L78–79 明确反例 `{projects:[demo], errors:[other]}` 会读 demo 一次 |
| 4 | 账本不完整写「缺少 projects 数组」；真实 slug 失败写具体 slug；不再出现「未知项目」 | **通过** | 新 reason：`产物证据不可得（evidence-index）：账本不完整（缺少 projects 数组）…`；真实失败：`1 个项目读取失败（bad）…`；36 组证据 reason 均无「未知项目」。全插件 `git grep 未知项目` 只剩既有测试名 `test/evidence-index.test.js:186`，不是 reason/占位标签 |
| 5 | `facts.verified` 已删除且全仓无读取残留 | **通过** | `git grep facts.verified` exit 1；`git grep \.verified` exit 1；`management.js` 无该赋值；探针 S5 PASS |

补充说明（非阻断）：第 4 项若按“全仓字面量”理解，`test/evidence-index.test.js:186` 的既有测试标题仍含“未知项目”，但该文件未改、含义是“拒绝未知项目”，不是 reason 占位标签。建议把表述限定为“reason 中不再出现”。

---

## 3. 证据时点复算（Get-Item vs 文件内时点）

时点：19:09:08。

```
V06-HEALTH-001-tests-utf8.txt
  mtime = 2026-11-20T19:04:29.046+08:00  size=13761
  times = 19:03:53.459, 19:04:29.036   （全部 <= mtime）
  has19:02 = false

V06-HEALTH-001-implementation.md
  mtime = 2026-11-20T19:06:14.201+08:00  size=19476
  times = 19:01:30.593, 19:01:30.966, 19:01:42.862, 19:03:47.402,
          19:03:53.459, 19:04:29.036, 19:04:29.046, 19:05:53.330
          （全部 <= mtime）
  has19:02 = false
```

- tests 的 4 条命令都在 `19:03:53.459 → 19:04:29.036` 内完成，文件在 `19:04:29.046` 落盘（结束 +10ms）；专项 duration 352.7 ms、全量 33 726.5 ms。
- impl 的生成时点 `19:05:53.330`，mtime `19:06:14.201`；§8.3 自检与实测一致。
- 两个文件内均无 `19:02` 残留；旧的“未来时点”问题已消失。
- **流程提示**：impl 的 mtime 19:06:14 晚于 `tasks.json` 的提交时点 19:05:12（事件 19:05:13），提交摘要仍写“生成 19:04:35.186 / mtime 19:04:5x / management.js 15+/4-”。最终 artifact 写的是 19:05:53 / 19 insertions 9 deletions（14+/6−、5+/3−），与实际 `git diff --numstat` 一致。结论：最终产物自洽且五项通过；只是账本 summary 是旧版本描述，建议更新 summary 或补一次提交说明。

---

## 4. smoke 三行复算

时点 19:09:08，真实 `readEvidenceIndex` + `buildEvidenceIndex`（只读）：

| 作者表格行 | 复算结果 | 结论 |
| --- | --- | --- |
| 提交前快照 | 4 任务 / 6 声明 / 6 ok / 3 声明任务 / 1 审核 / observed | 一致 |
| 复审时快照 | 4 任务 / 8 声明 / 8 ok / 4 声明任务 / 3 审核 / observed | 一致 |
| 当前实测 19:01:30 | 5 任务 / 8 声明 / 8 ok / 4 声明任务 / 4 审核 / observed | 一致 |
| **本次复算时点（提交后）** | **5 任务 / 10 声明 / 10 ok / 5 声明任务 / 4 审核 / observed** | 与作者注一致：HEALTH-002 提交会把两个产物登记为新的声明 |

当前 reason（19:09:08）：

```
产物证据已核验（evidence-index）：声明产物 10 个：ok 10、missing 0、invalid-path 0、
unreadable 0、too-large 0；5 个任务中 5 个声明了产物；账本中 4 条带审核人和时间的审核记录，
0 条退回；不推断测试结果
```

说明：本次复算时 HEALTH-001 与 HEALTH-002 都声明同一对产物文件，因此 10 个“声明产物”不是重复 IO 或重复哈希错误，而是 5 个任务各 2 条声明；之前 8/8 与现在 10/10 的差异正是本任务提交新增的两条声明，作者 L230–232 已预告。**不判为造假。**

---

## 5. §2.2/§6 与 reason 文案

- impl L74–80：`ledger.projects` 非数组 → `collectEvidence` 立即返回 `{ok:false, ledgerIncomplete:true}`，零 IO；有可读 `projects` 时只读可读 slug，`errors[]` 不额外产生 IO；反例明确写 `{projects:[demo], errors:[other]}` 会读 demo 一次。
- impl L178–180（§6）：同一表述复述，且“不会重试失败 slug，也不阻止可读 slug”。
- 源码 `overview.js:28-35` 与此一致；探针 S4 实测：
  - 账本读失败：`evidenceCalls=0`，reason `账本不完整（缺少 projects 数组）`，`errors=[]`；
  - 部分账本 `{projects:[demo], errors:[other]}`：`evidenceCalls=1`；
  - 单 slug 失败：reason `1 个项目读取失败（bad）`，另一 slug 的 `声明产物 1 个：ok 1` 保留。
- 36 组证据输入中新的 reason 均不含“未知项目”；`ledger-incomplete` 与 `legacy-null-slug-no-flag` 两类的 reason 差异见 §6。

---

## 6. 源码 diff 判定（相对 ad5be47）

### 6.1 规模与逐处

`git diff --numstat ad5be47`：

```
14  6  plugin/dsh-agent-team/src/management.js
5   3  plugin/dsh-agent-team/src/overview.js
（合计 19 insertions / 9 deletions）
```

| # | 位置 | 改动 | 语义影响 |
| --- | --- | --- | --- |
| 1 | `management.js:39-44` | `unavailable` 只保留真实字符串 slug，非字符串/空值映射为 null 并过滤 | 只影响 reason 里的项目名列表；不参与 status/source |
| 2 | `management.js:56-57` | 新增 `ledgerIncomplete = evidence.ledgerIncomplete === true` | 只作为 reason 的事实来源；不参与 status |
| 3 | `management.js:60-61` | 删除 `facts.verified = facts.ok + facts.tooLarge` | 无读取点，纯清理 |
| 4 | `management.js:68-73` | `unavailableText` 增加“账本不完整（缺少 projects 数组）”，多原因用“；”拼接 | 只影响 reason |
| 5 | `management.js:111-121` | `!facts.available` 分支抽 `why` 三选一：账本不完整 / N 个项目读取失败（slug）/ 索引不完整 | 只影响 reason；status 仍 unknown、source 仍 partial |
| 6 | `overview.js:28-35` | 无 projects 分支新增 `result.ledgerIncomplete = true` | 只新增标志位；仍 `ok:false`、零 IO |
| 7 | `overview.js:84-90` | 注释修正为“无 projects → 零 IO；errors 不额外 IO” | 纯注释 |

### 6.2 336 组合对比（新实现 vs ad5be47）

```
PASS  336-call full-object equality vs ad5be47 (336 comparisons)
comparisons=336 mismatches=0
```

- 8 种 project × 14 种 ledger × {2 参 / undefined / null}，完整 health 对象（含键顺序、5 维 status/reason/source）逐字相等。
- 真实 v06 账本的 2 参与 null 也与 ad5be47 逐字相等。
- 结论：v0.5 回归锁、5 维结构、key 顺序均未受影响。

### 6.3 36 组证据输入（status/source 不变性）

```
evidence comparisons=36 reasonDiffs=6
PASS  all evidence cases keep status/source identical to ad5be47
PASS  first four dimensions identical for every evidence case
PASS  reason changes are confined to the two unavailable wording cases
PASS  no new reason contains 未知项目
```

- 12 种 evidence × 3 种审核 = 36 组；delivery 的 **status/source 全部与 ad5be47 相同**；前 4 维逐字相同；判定矩阵 spot table（all-ok→observed、missing/invalid-path/unreadable→attention、declared=0→unknown、不可得→unknown、rejected→attention）全部通过。
- 6 条 reason diff 全部在 **`!facts.available` 不可得分支**：
  - `ledger-incomplete` × 3 审核：旧 `1 个项目读取失败（未知项目）` → 新 `账本不完整（缺少 projects 数组）`；
  - `legacy-null-slug-no-flag` × 3 审核：旧 `1 个项目读取失败（未知项目）` → 新 `索引不完整`（旧聚合形状里 null slug 没有新标志，过滤后只剩通用文案）。
- 这两类都是 **reason 文案**变化，status 仍 unknown、source 仍 `evidence-index:partial`；没有 attention/observed 分支的意外 diff。`legacy-null-slug-no-flag` 是旧聚合对象形状（当前 `collectEvidence` 已改为带 `ledgerIncomplete`），不来自当前生产路径。

### 6.4 结论

源码改动**没有**改变 5 维 key/顺序、任何 status、source 规则或判定矩阵；变化限于不可得分支的 reason 文案、一个只被 reason 消费的布尔事实、一个只影响展示的 slug 过滤，以及删除死字段。**通过。**

---

## 7. 测试复跑

```
专项: tests 11 / pass 11 / fail 0 / skipped 0  exit 0  (duration 352–371 ms)
全量: tests 115 / pass 115 / fail 0 / skipped 0 exit 0  (duration 33.6 s)
用例名逐名比较：health 11 个 diff=0；全量 115 个 diff=0
git diff ad5be47 -- plugin/dsh-agent-team/test = 空
```

- 作者 artifact 的 11/115 与本次独立复跑逐用例名完全一致；不同运行计时不同属正常。
- 源码 mtime：management `19:01:42.862`、overview `19:03:47.403`；tests 采集开始 `19:03:53.459` → **测试确在源码改动之后运行**；此后 `src/` 与 `test/` 未再改（test mtime 仍 18:45:53）。
- `node --check` 两文件 exit 0。
- 注意：新增的 reason 文案本身没有仓库内断言（测试文件未改，仍 11 例）；本次由复审探针覆盖。属非阻断测试建议。

---

## 8. 范围与只读

- `git diff --name-status ad5be47 -- plugin/dsh-agent-team`：仅 `M src/management.js`、`M src/overview.js`。
- `git diff --name-status ad5be47 -- projects/workbench-v06/artifacts`：仅两个 HEALTH-001 产物。
- 受保护文件零 diff：`src/index.js`、`src/client.js`、`src/evidence-index.js`、`lib/`、`package.json`、`scripts/build.mjs`、`cordis.patch.yml`、`test/`。
- `lib/client.js` mtime 仍 `15:40:04`（早于开工），未 build；`app.asar` mtime 仍 `2026-10-20 19:15:50`；`~/.dsh` 下无 `dsh-agent-team` 安装副本。
- 探针 S8：前后 11 个受保护文件 size+mtime 快照一致，`git status` 前后一致；两个 artifact 的 SHA-256 前后一致（tests `8a944934…`，impl `8522fa3a…`）。
- 工作区其他改动（`projects/workbench-live-readonly`、v06 未跟踪的 tasks/events 等）来自其他会话/工作流；本次复审**未读写 live-readonly**，也未改任何账本/产物。

---

## 9. 非阻断建议

1. **更新账本 summary 或补提交说明**：tasks.json 仍写 impl 生成 19:04:35.186、mtime 19:04:5x、management 15+/4-；最终 artifact 为 19:05:53.330、mtime 19:06:14、14+/6- 与 5+/3-。最终 artifact 自洽，但账本记录落后。
2. **给新 reason 加一条仓库内回归断言**（可选）：当前 11 个用例不覆盖“账本不完整”“不再出现未知项目”的文案；本次由探针覆盖。若保持 11/115 数字不变，可不加；若要防回归，建议单独加一例并同步更新数字。
3. **`ledgerIncomplete` 的防御性**：该标志只由 `collectEvidence` 在 `ok:false` 时产生；若外部/旧聚合对象设置 `ledgerIncomplete:true` 但 `ok:true`，observed 分支的 `unavailableText` 会追加“账本不完整”而 status 仍 observed。当前生产路径不可达，可选在 facts 层把它与 `!available` 绑定。
4. **slug 过滤的边界**：非字符串/空 slug 的 unavailable 行会被静默丢弃；真实 `collectEvidence` 的失败 slug 必为有效字符串，当前无影响。若未来允许其他失败来源，建议保留原因而不是只过滤。
5. **“全仓无未知项目”表述**：建议限定为“reason 中不再出现”；既有测试标题 `test/evidence-index.test.js:186` 仍含该词，但与本改动无关且测试未改。
6. **未覆盖**：真实 EACCES unreadable 仍用合成索引；HTTP/GUI 未端到端；无法绝对证明未重启（仅 app.asar mtime/无安装副本佐证）。

---

## 10. 复审结论

- 5 条必须更正项**全部落实**；源码只改不可得 reason 文案/事实标志/死字段清理，判定语义未变。
- 336 组合 **0 mismatch**；36 组证据输入 **status/source 全同**、前 4 维全同，6 条 reason diff 全部限定在不可得分支且已解释。
- 测试 11/115、用例名 diff=0、test 零 diff；数字在源码改动之后产生。
- **APPROVE**。非阻断：建议更新提交 summary 的陈旧时点/规模数字，并考虑补新文案回归断言。
