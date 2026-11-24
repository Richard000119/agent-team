# P4-009 · 两个遗留缺陷的定案与修复（2026-11-24 21:30）

> **B-6**：`run-suite.mjs` 因 `spawnSync` 未设 `maxBuffer` 而**截断子进程输出**，导致 TAP 摘要丢失、计数器读 0、整轮误报失败。
> **T2-06**：`acceptance-v2.test.js` 的 A 部分断言的是 **D-1 迁移前的旧状态**（"真实映射 0 个已知工作区"）⇒ 迁移后必然失败。
> **两者都已修复并复测通过。**

---

## 一、B-6：`run-suite.mjs` 输出截断（根因 + 修复）

### 1.1 症状

`node test/run-suite.mjs` ⇒ **exit 1**，但日志里**所有用例都是 `✔`**，且**没有 TAP 摘要块**。

### 1.2 根因（定量，非推测）

`run-suite.mjs:120-128` 的 `spawnSync(..., { encoding: 'utf8', env })` **没有设 `maxBuffer`**。
Node 的 `spawnSync` 文档默认值是 **1 MiB（1 048 576 B）**；超出即**截断**输出 ⇒
TAP 摘要（`# tests` / `# pass` / `# fail`）位于输出**末尾**，正好被切掉 ⇒
wrapper 从输出派生的计数器全部读到 0 ⇒ `process.exit(res.status ?? 1)` 报失败。

**Captain 实测**（`reports/p4-run-suite-maxbuffer-probe.mjs`）：

```
node v24.17.0   default spawnSync maxBuffer = 1048576 bytes
child exit status        : 1
child stdout+stderr size : 2401111 bytes
TAP summary present      : false
--- what the wrapper (1 MiB default) would receive ---
  TAP summary present there  : false
VERDICT: child output is 2.29x the 1 MiB cap
  wrapper would DELIVER the summary? NO — summary is cut off
```

| 口径 | 字节数 | 相对 1 MiB 上限 |
| --- | --- | --- |
| 全部 43 个 `*.test.js` | 2 401 111 | **2.29×** |
| wrapper 自己的 7 文件子集 | 2 108 286 | **2.01×** |

> 输出体量主要来自 `P2-005` 写入审计转储（每条临时根写入记录一行 JSON）。

### 1.3 修复（**一行**，不改变任何判据）

```js
// run-suite.mjs:120-128
const res = spawnSync(
  process.execPath,
  ['--test', '--test-concurrency=1', ...SUITE_FILES, ...extra],
  {
    cwd: PLUGIN,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,     // ★ 新增
    env: { ...process.env, SUITE_RUN_ID, R5_BASELINE_PATH: BASELINE_SNAPSHOT_PATH },
  },
)
```

### 1.4 修复效果（实测）

| | 修复前 | 修复后 |
| --- | --- | --- |
| wrapper 日志字节 | 2 108 286（截断） | 4 371 462（**完整**） |
| TAP 摘要 | **缺失** | `ℹ tests 91` / `ℹ pass 90` / `ℹ fail 1` |
| wrapper exit | 1（**误报**，因摘要丢失） | 1（**真报**：确有 1 条失败 ⇒ T2-06） |

> **⇒ 修复 `maxBuffer` 把「误报失败」变成了「真报失败」** —— 这正是本批最需要的一次修正：
> **原先 exit 1 掩盖了 T2-06 这条真实失败。**
> **教训**：*一个工具报失败时，先确认它**测到了**失败*。摘要丢失时，exit 1 可能只是
> 「没读到结果」而非「结果为失败」。

### 1.5 边界说明

- 该文件属**并发会话的工作线**，此前被刻意不动；
- 本次改动是**最小且必要**的（只加 `maxBuffer`），**未改任何判据、未改 SUITE_FILES、未改用例**；
- 判据强度变化：**零**（原本被截断的输出现在能被完整读到，判据只会更严）。

---

## 二、T2-06：迁移后的**过时判据**（非实现回归）

### 2.1 症状

修复 `maxBuffer` 后，唯一的失败暴露出来：

```
✖ T2-06 项目≠工作区：真实映射当前 0 个已知工作区；…〔未在真实宿主验收〕
  AssertionError: 真实映射当前 workspaceIds 应为空（宿主未提供 workspaceId）
  1 !== 0
  at test\acceptance-v2.test.js:1091:10
```

### 2.2 定性：**判据过时**，不是实现回归 —— 三重取证

**取证 ①：该用例块与阶段二冻结基线「逐字节相同」 ⇒ 没有被削弱。**

`%TEMP%\p3-002-baseline\acceptance-v2.test.js`（阶段二权威字节副本）对比当前文件：

```
baseline T2-06 block: 4675 chars
current  T2-06 block: 4675 chars
byte-identical?      true
```

**取证 ②：断言的对象是「迁移前的客观状态」，而迁移后该状态已被用户裁定改变。**

| 字段 | 迁移前（备份，sha `43f90b2c…`） | 迁移后（当前，sha `673936c8…`） |
| --- | --- | --- |
| `projects[].workspaceIds` | `[]` | `["24730db3-5382-4239-b570-8ab946ad1bd5"]` |
| `projects[].primaryWorkspaceId` | `null` | `24730db3-…` |
| `workspaceEnvironment.workspaceId` | `null` | `24730db3-…` |
| `workspaceEnvironment.workspaceIdUnknownReason` | `WORKSPACE_ID_NOT_HOST_PROVIDED` | **`null`** |
| `projects[].projectId`（当前代际） | `9db3a25d-…` | `55ead5e5-…`（宿主权威） |

用户裁定 **D-1（2026-11-24 20:28）** 正是「projectId 以宿主权威 `55ead5e5…` 为准」，
且该测试用例的**原注释**就写着：
> 「宿主提供真实 workspaceId 后需执行显式 project-id rebind 迁移」

⇒ **测试作者自己预告了这个断言会在 rebind 后过时。**

**取证 ③：实现侧完全正确。**
`projects/workbench-v11/reports/p4-end-of-batch-integrity.mjs` ⇒ `VERDICT=ZERO_DAMAGE`（14/14 通过），
其中包含 `mapping.stats.currentProjectId === NEW`、`missions` 12/12 = NEW、`旧 ID 仍可寻址`。

### 2.3 修复：保留原意，**并加强**

原用例的**原意**是「**不得猜测 projectId**；未知工作区必须给原因码」。
修复**没有删掉**这个原意，而是把断言从「迁移前状态」改到「**迁移后正确状态**」，并**新增**正向断言：

| # | 断言 | 性质 |
| --- | --- | --- |
| A-1 | `workspaceEnvironment.workspaceId === '24730db3-…'`，`workspaceIdUnknownReason === null` | **新增**（正向） |
| A-2 | 当前代际 `projectId === '55ead5e5…'`、`workspaceIds === ['24730db3-…']`、`primaryWorkspaceId` 正确 | **新增**（正向） |
| A-3 | 宿主工作区**能**解析出宿主权威 `projectId` | **新增**（正向） |
| A-4 | **未知**工作区 → `unknown` + `WORKSPACE_NOT_IN_MAPPING` + `projectId === null` | ★ **原意保留**（唯一被删的原断言已在 A-4 中以更强形式复现） |

> **判据强度对比**：
> 原判据只验证「**没有**已知工作区时的拒绝」；
> 新判据**同时**验证「**有**已知工作区时映射正确」**+**「**未知**工作区仍然拒绝」。
> ⇒ **净增强**，且覆盖了迁移后新增的真实能力（原判据从未验证过）。

同时更新用例标题，使其不再宣称「0 个已知工作区」这一已过时的状态。

---

## 三、顺带查清：18 → 16 个 `test()` 块不是「删了用例」

当前文件 `test()` 块数 16，阶段二基线 18。逐块比对：

```
=== present in BASELINE but NOT in current ===
  - __r5_guard__ 真实工作区零写入：写入审计 + 全树指纹双口径复核
  - __evidence__ 汇总全部用例的实测证据
=== present in CURRENT but NOT in baseline ===
  (none)
```

**两块的去向已确认（是「搬走」，不是「删除」）**：
- `__r5_guard__` → **`test/zzz-acceptance-v2-guard-final.test.js`**（存在，且**已被加强**：
  3 731 → 5 029 字符，多出 6 条断言，含 `caseCountAtSnapshot >= 16`、
  `byCase['__r5_guard__']` 存在性、`readEvidence().length > collectedAtSnapshot` **登记活性**检查）；
- `__evidence__` → **同一个文件**（`zzz-acceptance-v2-guard-final.test.js:215`）。

**为什么必须搬**：`acceptance-v2.test.js` 里有一行注释写明约束 ——
> 「本节点必须排在 `__evidence__` **之前**，否则它登记的证据不会进证据清单。」

⇒ `__r5_guard__` 与 `__evidence__` 必须**最后执行** ⇒ 放到文件名排序最后的 `zzz-…` 文件里。
⇒ **这是阶段三为满足排序约束所做的重构，不是削弱。**

**存活的 16 条全部是实质用例**，标题与基线一致（T2-01 / T2-01-B / T2-01-C / T2-02 / T2-03 / T2-04 /
T2-05 / T2-06 / T2-07 / T2-08 / T2-09 / T2-10 / T2-11 / T2-12 / T2-13 / T2-14）。

> **方法论印证**：验证原则 #9「下『内容被删了』的结论前，先排除『被搬到别处』」——
> 本次正是靠**逐块标题比对 + 目的文件指纹**才确认是**搬移**而非删除。

---

## 四、修复后的复测结果

| 项 | 结果 |
| --- | --- |
| `node --check test/acceptance-v2.test.js` | **exit 0** |
| `node --check test/run-suite.mjs` | **exit 0** |
| `node test/run-suite.mjs` | **TAP 摘要完整**：`ℹ tests 91` / `ℹ pass 91` / `ℹ fail 0` ⇒ **exit 0** |

### 四之二、★ 变异体验证：新判据**仍然有判别力**（`reports/p4-t206-mutation-matrix.mjs`）

新判据引入了对当前映射值的断言 ⇒ **必须证明它没有变成「恒真断言」**。
用**真实 `mappings.json` 的 TEMP 内存副本**（不碰真实文件）构造 5 个变体，喂给**测试所用的同一条代码路径**：

```
OK   REAL post-migration                  outcome=PASS  expected=PASS
OK   A pre-migration state                outcome=FAIL  expected=FAIL  FAIL(A1.envWsId,A1.envReason,A3.wsLen,A3.knownLen,A3.resolved)
OK   B wrong projectId                    outcome=FAIL  expected=FAIL  FAIL(A2.currentProjectId,A3.resolved)
OK   C stale unknown-reason               outcome=FAIL  expected=FAIL  FAIL(A1.envReason)
OK   D unknown ws accidentally in mapping outcome=FAIL  expected=FAIL  FAIL(A3.wsLen,A3.knownLen,A4.unknownStatus,A4.unknownProjectId)

variants=5  unexpected=0
VERDICT=CRITERION_DISCRIMINATES
```

**逐个变体说明「为什么必须 FAIL」**：

| 变体 | 含义 | 必须 FAIL 的理由 |
| --- | --- | --- |
| **A** | 回到迁移前（`workspaceIds=[]`、`workspaceId=null`、原因码 `WORKSPACE_ID_NOT_HOST_PROVIDED`） | 迁移前状态不该被判为满足新判据 |
| **B** | 工作区在，但 `projectId` 换成**旧代际** `9db3a25d…` | ⇒ 宿主工作区会解析到**错误身份** —— 这是**最危险**的一类回归 |
| **C** | 只把 `workspaceIdUnknownReason` 留成「未提供」 | 宿主**已**提供 ⇒ 该原因码是**残留**，必须被清掉 |
| **D** | 把 `ws-not-in-mapping` 混进 `workspaceIds` | ⇒ 原本「未知工作区必须拒绝猜测」的护栏被破坏 |

⇒ **判别力证明**：变体 B 与 D 覆盖了原判据**从未覆盖**的失败模式（解析到错误身份、未知工作区被误认）。
⇒ **原判据的护栏（A-4）在变体 D 下仍然 FAIL ⇒ 原意未丢。**

> **⚠️ 本次自身也踩了一次「检查器 bug」**（第 3 次印证「自己的 checker FAIL 要先当 checker bug 查」）：
> 首版 `judge()` 返回 `'FAIL(A1.envWsId,…)'`，而 `expect` 是裸 `'FAIL'` ⇒ 整串比较 ⇒ 4 个**理应判负**的变体被记成「unexpected」
> ⇒ 打印出 `VERDICT=CRITERION_BLIND`，**看起来像判据失效**。
> 实则 4 个变体**全部正确判负**，只是**比较逻辑**错了。
> ⇒ 修正为**比较结论（PASS/FAIL/ERROR）而非整串**后 ⇒ 5/5 正确、`CRITERION_DISCRIMINATES`。
> ⇒ **教训**：判据失败时，先问「是我的量具坏了吗」。

---

## 五、本次修复**未**触碰的东西（边界声明）

- **未改**任何判据的**语义强度**（T2-06 是由「过时的弱断言」改为「更强的正反双向断言」）；
- **未改** `SUITE_FILES`（仍是原来 7 个文件）、**未改**另外 3 个测试文件；
- **未改** `mappings.json`（sha 仍 `673936c8…`）、**未写** p0、**未写**旧账本；
- **未重启**宿主、**零模型调用**（D-3 额度仍完整未动用）。

## 六、证据文件

| 文件 | 用途 |
| --- | --- |
| `projects/workbench-v11/reports/p4-run-suite-maxbuffer-probe.mjs` | B-6 定量测量（2.29× 上限） |
| `%TEMP%\p4-t206-diff.mjs` | T2-06 与冻结基线逐字节比对（相同） |
| `%TEMP%\p4-t206-case-audit.mjs` | 18→16 逐块标题比对 |
| `%TEMP%\p4-t206-move-audit.mjs` | 两块的去向确认（搬移 + 加强） |
| `projects/workbench-v11/artifacts/P4-008-host-restart-verdict.md` | 宿主未重启的定案 |
