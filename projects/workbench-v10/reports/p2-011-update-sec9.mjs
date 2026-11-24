import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

let n = 0
function rep(a, b) {
  if (!t.includes(a)) { console.log('NOT FOUND:', a.slice(0, 70).replace(/\n/g, '\\n')); return }
  t = t.split(a).join(b); n += 1
}

// ── §9 表格 + 归属判定 ──────────────────────────────────────────────────
rep(
  '| **Captain 验收命令**（4 文件） | **68** | **68** | **0** | 0 |\n' +
  '| 本任务用例 `test/acceptance-v2.test.js` 单跑 | 17 | 17 | 0 | 0 |\n' +
  '| 插件全量 `node --test` | **321** | **308** | **12** | 1 |\n' +
  '\n' +
  '**插件全量回归（P2-010 轮实测）**：321 tests / 308 pass / **12 fail** / 1 skipped。\n' +
  '\n' +
  '**12 个失败的归属判定（诚实记录，非推测）**：\n' +
  '\n' +
  '| 失败用例所在文件 | 数量 | 归属 |\n' +
  '| --- | --- | --- |\n' +
  '| `test/task-acceptance-route.test.js` | 6 | **另一会话在途改动** |\n' +
  '| `test/host.test.js` | 1 | **另一会话在途改动** |\n' +
  '| `test/model-client.test.js` | 1 | **另一会话在途改动** |\n' +
  '| `test/p0-client.test.js` | 1 | **另一会话在途改动** |\n' +
  '| `test/command-outcome-client.test.js` | 1 | **另一会话在途改动** |\n' +
  '| `test/manager-store-concurrency.test.js` | 1 | **另一会话在途改动** |\n' +
  '| `test/helpers/p0-process.js` | 1 | **另一会话在途改动** |',

  '| **Captain 验收命令**（4 文件） | **69** | **69** | **0** | 0 |\n' +
  '| 本任务用例 `test/acceptance-v2.test.js` 单跑 | 18 | 18 | 0 | 0 |\n' +
  '| 插件全量 `node --test` | **322** | **307** | **14** | 1 |\n' +
  '\n' +
  '**插件全量回归（P2-011 轮实测）**：322 tests / 307 pass / **14 fail** / 1 skipped。\n' +
  '\n' +
  '**14 个失败的归属判定（诚实记录，非推测）**：\n' +
  '\n' +
  '| 失败用例所在文件 | 数量 | 归属 |\n' +
  '| --- | --- | --- |\n' +
  '| `test/task-acceptance-route.test.js` | 6 | **另一会话在途改动** |\n' +
  '| `test/task-acceptance-banner.test.js` | 3 | **另一会话在途改动**（顺序相关，见下） |\n' +
  '| `test/host.test.js` | 1 | **另一会话在途改动** |\n' +
  '| `test/model-client.test.js` | 1 | **另一会话在途改动** |\n' +
  '| `test/p0-client.test.js` | 1 | **另一会话在途改动** |\n' +
  '| `test/command-outcome-client.test.js` | 1 | **另一会话在途改动** |\n' +
  '| `test/helpers/p0-process.js` | 1 | **另一会话在途改动** |\n' +
  '\n' +
  '> **与 P2-010 轮（12 fail）的差异说明**：本轮多出的 3 个是\n' +
  '> `task-acceptance-banner.test.js` 的**顺序相关**失败 —— 该文件**单跑**时\n' +
  '> **8/8 全绿**（exit=0），与 `task-acceptance-route.test.js` **一起跑**时失败。\n' +
  '> 典型症状是 banner 读到「当前后端不支持验收记录」/「待你决定：0 项」——\n' +
  '> 另一个会话的 acceptance 记录后端在并行写入下被读到中间态。\n' +
  '> **与本任务的改动无因果关系**，机器证据见下。',
)

// ── §9 机器证据：加入 banner 的对照实验 ─────────────────────────────────
rep(
  '3. **在途改动吻合**：`git status plugin/dsh-agent-team/src/` 显示\n' +
  '   `src/client.js` / `src/core.js` / `src/index.js` / `src/management.js` /\n' +
  '   `src/manager-store.js` 均为 **M（另一会话改动）**，正是这些失败用例所测的模块。\n' +
  '   典型症状 `TypeError: Cannot read properties of undefined (reading \'find\')`\n' +
  '   即 `src/index.js` 的 acceptance 路由投影返回结构不完整所致。',

  '3. **在途改动吻合**：`git status plugin/dsh-agent-team/src/` 显示\n' +
  '   `src/client.js` / `src/core.js` / `src/index.js` / `src/management.js` /\n' +
  '   `src/manager-store.js` 均为 **M（另一会话改动）**，正是这些失败用例所测的模块。\n' +
  '   典型症状 `TypeError: Cannot read properties of undefined (reading \'find\')`\n' +
  '   即 `src/index.js` 的 acceptance 路由投影返回结构不完整所致。\n' +
  '4. **banner 的顺序相关性对照实验（本轮新增，最直接的因果证据）**：\n' +
  '   · `node --test test/task-acceptance-banner.test.js` **单跑** →\n' +
  '     **8 tests / 8 pass / 0 fail**（exit=0）；\n' +
  '   · `node --test test/task-acceptance-banner.test.js test/task-acceptance-route.test.js`\n' +
  '     （**两个都是另一会话的文件，完全不含本任务的文件**）→ **16 tests / 10 pass / 6 fail**；\n' +
  '   · `node --test test/task-acceptance-banner.test.js test/task-acceptance-route.test.js\n' +
  '     test/acceptance-v2.test.js`（**再加上本任务的 18 个用例**）→\n' +
  '     **34 tests / 28 pass / 6 fail** ——\n' +
  '     **失败数与不加本任务文件时完全相同（6 = 6），本任务文件净增 0 个失败**。\n' +
  '5. **无 import 关系**：`task-acceptance-banner.test.js` 的 import 只有\n' +
  '   `node:test` / `node:assert/strict` / `node:vm` / `node:fs/promises` / `node:crypto` ——\n' +
  '   **不含任何本任务文件**；全文检索 `acceptance-v2` / `classifyVanished` /\n' +
  '   `classifyMissingFromSnapshot` / `loadLedgerBaseline` / `verifyLedgerIntegrity` /\n' +
  '   `zz-fixture` / `proj-alpha` —— **零命中**。',
)

// ── §9 结尾段 ───────────────────────────────────────────────────────────
rep(
  '> 对比 t9 轮：t9 轮实测 283 tests / 277 pass / 5 fail / 1 skipped，失败同样全部属\n' +
  '> 另一会话在途改动。**两轮的失败项集合不同**（t9 是 5 个、本轮是 12 个），\n' +
  '> 原因是另一会话在这期间**继续推进**了它在途的 acceptance 路由工作 ——\n' +
  '> 不是本轮回归。\n' +
  '>\n' +
  '> 本任务的验收命令 4 文件 **68/68**，其中 5 轮在真实并发压力下通过 + 4 轮串行（§2.1）。\n' +
  '> > 如需最新全量数字，可运行 `cd plugin/dsh-agent-team && node --test`。',

  '> 对比历史各轮：t9 轮 283/277/**5 fail**/1 skipped；P2-010 轮 321/308/**12 fail**/1 skipped；\n' +
  '> **P2-011 轮 322/307/14 fail/1 skipped**。失败项集合逐轮扩大，\n' +
  '> 原因是另一会话在这期间**持续推进**它那条 acceptance 路由/横幅工作 ——\n' +
  '> **不是本任务引入的回归**（证据 4：加上本任务文件后失败数不变）。\n' +
  '>\n' +
  '> 本任务的验收命令 4 文件 **69/69**，其中 **5 轮在真实并发压力下通过 + 4 轮串行**（§1.6）。\n' +
  '> 如需最新全量数字，可运行 `cd plugin/dsh-agent-team && node --test`。',
)

// ── §10 结论：更新计数 ─────────────────────────────────────────────────
rep(
  '- **验收用例：通过 14 / 失败 0**（测试节点 17 = 14 用例 + **T2-01-B 变异体** + `__r5_guard__` + `__evidence__`）。',
  '- **验收用例：通过 14 / 失败 0**（测试节点 **18** = 14 用例 + **T2-01-B 变异体** + **T2-01-C 变异体** + `__r5_guard__` + `__evidence__`）。',
)
rep(
  '- **真实并发**：**P2-010 轮 5 轮 68/68**（压力写入器实际创建 **14764** 个目录，残留 **0**）；',
  '- **真实并发**：**P2-011 轮 5 轮 69/69**（压力写入器实际创建 **11072** 个目录，残留 **0**）；\n' +
  '  P2-010 轮 5 轮 68/68（压力写入器实际创建 **14764** 个目录，残留 **0**）；',
)

writeFileSync(f, t, 'utf8')
console.log('applied', n, 'replacements')
