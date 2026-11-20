# INTEGRATE-001 集成发布清单与候选构建核验

**任务**：INTEGRATE-001 · 集成发布清单与候选构建核验
**执行角色**：developer（Worker）
**账本 assignee 标签**：`INTEGRATE-001-release-worker-session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9`
**作者真实 session**：`debe2859-941e-4f8c-954b-3043a67501b5`
**模型路由**：`localhost/MiniMax-M3`（根显式指定；无 advertised effort，未附 effort；无 fallback 路由）

> **身份说明（重要）**
> 账本中的 assignee 标签由根以根的完整 session id 预置。本任务**领取后保持该标签稳定**：未手改账本、未重复 `start-task`、未重复领取。
> 上述标签**不等于**本工作的作者 session；本工作的作者是 `debe2859-941e-4f8c-954b-3043a67501b5`。
> **作者 ≠ 后续 Reviewer**：本任务的独立 Reviewer 必须是另一个会话，由根在本任务正式提交后创建。

---

## 0. 结论摘要

| 项 | 结果 |
|---|---|
| R3 冻结态逐字节核对 | **PASS**（37/37 跟踪文件一致；三个关键文件全等） |
| 发布白名单（两 Python 资源） | **PASS**（`src/bridge.py`、`src/p0-read.py`、`src/p0-store.py` 同目录在包内） |
| 版本说明完整性 | **PASS**（README 新增《发布说明（候选包 v0.5.1）》；版本仍 `0.5.1`，下一版本号待定） |
| 候选 bundle 可复现 | **PASS**（内存复算 `lib/client.js == wrapper(src/client.js)` 逐字节相等，build 未运行） |
| 未冒称已安装 / GUI 验证 | **PASS**（README 与本清单显式声明候选状态；manifest `status` 字段标注 not-installed / not-GUI-verified） |
| 受保护路径零漂移 | **PASS**（仅 `package.json`、`README.md` 两个写域文件变化；0 越权变化、0 增删文件） |

**状态声明**：本包是**候选包**。**尚未安装、尚未部署、尚未真实 GUI/HTTP/Schema 验证，未做任何真实付费或业务模型探针。**

---

## 1. 前置门与源冻结

### 1.1 门序

- MODEL-003 状态 `completed`，`review.approved=true`，`at=2026-11-20T15:54:33+08:00`（R3 APPROVE）。
- `reports/model-003-r3-review.md` 与 `artifacts/model-dispatch-frontend-r3-hashes.json` 为冻结锚。
- v1/R1/R2 三次 REJECT 历史**未被本任务改动**（本任务只读这两个文件，未写入）。
- **未**使用 `model-dispatch-frontend-r2-hashes.json` 作锚（该文件是按 Reviewer R2 日志重建的件，非原始字节，Reviewer §4 已明示）。

### 1.2 独立逐字节核对（`integration-r3-freeze-check.mjs`）

以 `artifacts/model-dispatch-frontend-r3-hashes.json` 的 37 行为基准，对当前工作树 37 个跟踪文件逐字节比对：

| 文件 | 期望 sha256 | 实测 sha256 | 字节数 | 结果 |
|---|---|---|---|---|
| `src/client.js` | `4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF` | 同左 | 182334 | ✅ 全等 |
| `lib/client.js` | `B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B` | 同左 | 182440 | ✅ 全等 |
| `test/model-client.test.js` | `8AC4170564B772D81F277C5D038B26B0942841B14D061E0547D14CCA8FCB790C` | 同左 | 48761 | ✅ 全等 |

- `exact_match_count = 37`，`mismatches = []`。
- **未运行 `node scripts/build.mjs`**（bundle 属 MODEL-003 写域）。
- 冻结态检查通过 → 允许进入打包。

### 1.3 受保护基线与可恢复副本

- 打包前全量保护 hash：`artifacts/integration-protection-before.json`（57 个文件：`src/**`、`lib/**`、`test/**`、`scripts/**`、`cordis.patch.yml`、`LICENSE`、`package.json`、`README.md`）。
- 打包后：`artifacts/integration-protection-after.json`。
- 两个可恢复副本：`artifacts/integration-recoverable-package.json.before`、`artifacts/integration-recoverable-README.md.before`。
- 差异：`artifacts/integration-protection-diff.json` → **changed = 2**（`package.json`、`README.md`），`unauthorized_changed = []`，`added = []`，`removed = []`。

---

## 2. 写域与禁止项

### 2.1 本任务写入的唯一产品文件

| 文件 | 写入内容 | 核验 |
|---|---|---|
| `plugin/dsh-agent-team/package.json` | **仅 `files` 数组**：`src/bridge.py` → `src/*.py` | `integration-product-diff.json`：`only_files_array_changed=true`，`version` 前后均 `0.5.1` |
| `plugin/dsh-agent-team/README.md` | **仅追加**《发布说明（候选包 v0.5.1）》一节 | 原 17 行是新版文件的**精确前缀**（`original_content_is_exact_prefix=true`），追加 84 行 |

### 2.2 保护未改（逐字节证明）

`src/**`、`lib/**`、`test/**`、三个 Python 源、`cordis.patch.yml`、`scripts/build.mjs`、`LICENSE`、fixture/manifest **全部未改**。差异工具输出 `changed_count=2` 且两条都在写域内。

### 2.3 本任务未做的事（逐条）

- 未 `npm install` / `npm ci`
- 未执行任何**不带** `--ignore-scripts` 的 `npm pack`（含 dry-run）
- 未运行 `node scripts/build.mjs`（bundle 只做**内存复算**）
- 未安装 tarball、未部署、未调用 Plugin Manager `installBundle`
- 未起任何 server
- 未改动 DSH 应用 archive
- 未读取任何凭证
- 未发真实付费 / 业务模型探针
- 未做真实 GUI / HTTP / Host Schema 验证
- 未改账本、未改任务状态（除 `start-task` 领取与 `complete-task --needs-review` 提交）

---

## 3. 静态核：运行引用（先核真实实现，未照抄简报）

### 3.1 运行必需文件表（`integration-static-scan.json`）

扫描方法：相对 `import` 说明符、`new URL(..., import.meta.url)`、`Path(__file__).with_name(...)`、`package.json` 的 `main`/`exports`/`dsh`、`cordis.patch.yml`。

**无缺失引用**（`missing: []`）。

### 3.2 三个 Python 资源为何必须在同一 `src/` 目录

| 消费者 | 定位表达式 |
|---|---|
| `src/index.js:21` | `new URL('./bridge.py', import.meta.url)` |
| `src/p0-store.js:28` | `new URL('./p0-store.py', import.meta.url)` |
| `src/p0-adapter.js:6` | `new URL('./p0-read.py', import.meta.url)` |
| `src/p0-store.py:228` | `Path(__file__).with_name('p0-read.py')` ← **同目录兄弟加载** |

因此 `files` 必须含**全部三个** Python 文件，且同在一个 `src/` 目录。原白名单只列 `src/bridge.py`，**漏掉** `src/p0-read.py` 与 `src/p0-store.py` → 已改为 `src/*.py`。

### 3.3 外部依赖

唯一外部包引用：`@deepseek-ai/schemastery`（`dependencies`）。`cordis` 与 `dsh-client-connection` 为 peerDependencies（宿主提供）。React 由宿主提供。

---

## 4. 打包（每一次 `npm pack` 都带 `--ignore-scripts`）

### 4.1 关键前提

`package.json` 的 `prepack` 是 `node scripts/build.mjs`，会**重写** `lib/client.js`。因此 dry-run 与正式打包**都**必须加 `--ignore-scripts`。已通过 pack 前后 `src/client.js`/`lib/client.js` 的 sha256 相同来证明 `prepack` **确实没有运行**。

### 4.2 第一次打包（已作废，未被覆盖）

- cwd：`D:\技术研发部\agent-team\plugin\dsh-agent-team`
- 命令：`npm.cmd pack --ignore-scripts --pack-destination D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release`
- exit 0；tarball：`<release>\dsh-agent-team-0.5.1.tgz`，146792 B
- sha256 `F04EA69778841C71B8BDB6312DAA08848E293AE194DF20535424A859814CE683`
- npm shasum `7f61f5282b43134428a09684e72f6faf47a9a717`
- npm integrity `sha512-HZzjjfUybQ6YSXpeDB66Mpm+ViOpNDfFWf5OADq1JnCCWauq/1U/pLi8dRdqvT9p5Dy0MhTlM9tgaiYmsYw99A==`
- **作废原因**：打包在 README 发布说明写入**之前**完成，tarball 内是旧 README（2615 B）。
- **未被覆盖**：该 tarball 至今保持 146792 B / 同一 sha256 / 同一 mtime。

### 4.3 第二次打包（**最终候选**）

- 新独立 release 子目录（打包前为空，0 条目）：`D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release\r2-readme-repack`
- cwd：`D:\技术研发部\agent-team\plugin\dsh-agent-team`
- 命令：`npm.cmd pack --ignore-scripts --pack-destination D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release\r2-readme-repack`
- **绝对目的路径**：`D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release\r2-readme-repack`（已 `Test-Path` 确认为目录并 `Resolve-Path` 核对）
- exit 0；stdout `dsh-agent-team-0.5.1.tgz`
- **tarball 绝对路径**：`D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release\r2-readme-repack\dsh-agent-team-0.5.1.tgz`
- 150043 B；sha256 `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`
- npm shasum `f89c166601aa193c6abc6f93eafbc46e7f4c25ad`
- npm integrity `sha512-prQ6lwD2Y1IdGOuql8AzykZiuh0Bd7ChEaIsN7pxTXKe6YcEMaeFj/Knemg86FoPg3VtigD6dpKbgl55ipPn5A==`
- npm size 150043 / unpackedSize 532102 / entryCount 23
- `--dry-run --json --ignore-scripts` 也单独执行过（exit 0），文件清单与正式打包一致。

### 4.4 `prepack` 未运行的证明

`src/client.js` 与 `lib/client.js` 的 sha256 在 **pack 前后完全相同**：

```
src/client.js 182334 4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF
lib/client.js 182440 B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B
```

（dry-run 后、正式 pack 后各测一次，两次均相同。）

---

## 5. 包内容与排除核验

### 5.1 tarball 成员（`tar -tzf`，exit 0，23 项，全部在 `package/` 下）

```
package/LICENSE
package/README.md
package/cordis.patch.yml
package/lib/client.js
package/package.json
package/src/attention.js
package/src/bridge.py
package/src/client.js
package/src/core.js
package/src/index.js
package/src/management.js
package/src/manager-store.js
package/src/model-dispatch-adapter.js
package/src/model-dispatch-api.js
package/src/model-dispatch-store.js
package/src/observe.js
package/src/overview.js
package/src/p0-adapter.js
package/src/p0-api.js
package/src/p0-contract.js
package/src/p0-read.py
package/src/p0-store.js
package/src/p0-store.py
```

### 5.2 明确排除项（全部实测**不存在**于 tarball）

| 排除类别 | 存在? |
|---|---|
| `test/` 目录及测试文件 | ❌ 不存在 |
| `node_modules/` | ❌ 不存在 |
| `projects/` | ❌ 不存在 |
| `reports/` | ❌ 不存在 |
| `artifacts/` | ❌ 不存在 |
| 探针 / 诊断 `*.mjs` | ❌ 不存在 |
| `__pycache__/` | ❌ 不存在 |
| `*.pyc` | ❌ 不存在 |
| `*.tgz` | ❌ 不存在 |
| `scripts/`（构建工具） | ❌ 不存在 |

`exclusion_violations = 0`。

### 5.3 解包逐文件比对

- 解包目录：`...\release\r2-readme-repack\unpacked-0.5.1\package`（独立目录，`tar -xzf -C`，exit 0）
- 23/23 文件与插件源**逐字节相同**（sha256 + bytes 双对）
- 逐文件明细见 `artifacts/integration-unpacked-compare-final.json`

---

## 6. 候选核验（在隔离解包副本上跑，不碰工作区）

### 6.1 `node --check` 全部 `src/*.js` — 15/15 PASS

`attention.js`、`client.js`、`core.js`、`index.js`、`management.js`、`manager-store.js`、`model-dispatch-adapter.js`、`model-dispatch-api.js`、`model-dispatch-store.js`、`observe.js`、`overview.js`、`p0-adapter.js`、`p0-api.js`、`p0-contract.js`、`p0-store.js`

### 6.2 隔离包 adapter 模板 / canonical 烟测 — 40/40 PASS

`artifacts/integration-smoke-unpacked-final.json`，要点：

- 从**隔离解包副本** `import` `src/model-dispatch-adapter.js` 与 `src/p0-contract.js` 成功。
- `adapter.canonical === p0-contract.canonicalize`。
- `PROMPT_TEMPLATE` 恰好 **5 段**。
- **独立复现** canonical 编码（码点序排序，与实现的 UTF-16 `sort` 无关）后重建模板，`makePrompt` 的 `promptText` 与重建结果**逐字节相同**。
- `promptHash`、`taskVersionToken`、`templateHash` 三者均由独立实现的 sha256 重算一致。
- `PROMPT_PAYLOAD_RULE` 文本含 `canonical({taskRef,rootSessionId,workspacePath:...,project:...,task:...,goalText:...})`。
- 提示正文含真实 canonical 载荷、不残留 `{{taskSource}}`、不含凭证样关键字。
- **explicit-only**：`validateChoice` 对 `mode=inherit` / 空 choice / 未知键 / 缺 model 一律 `400 CHOICE_REQUIRED`；`mode=explicit` + provider+model 通过。
- `createModelDispatchAdapter({enabled:false})` 的 `catalog()` 返回 `{status:'unavailable', reason:'DISABLED'}`。
- 三个 Python 资源在解包副本同目录存在；`p0-store.py` 的 `with_name('p0-read.py')` 断言成立；解包副本 `src/` **无 `__pycache__`、无 `*.pyc`**。

### 6.3 Python 语法检查（DSH bundled Python，内存 compile，零 `.pyc`）

解释器（取自 `team.cmd` 第 6 行的 bundled 路径）：`C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe`（已核存在，3.12.14）。

命令形态：`python -X utf8 -c "import sys;p=sys.argv[1];src=open(p,encoding='utf-8').read();compile(src,p,'exec');print('OK',p,'chars='+str(len(src)))" <path>`

| 文件 | exit | 结果 |
|---|---|---|
| `src/bridge.py` | 0 | OK（8937 chars） |
| `src/p0-read.py` | 0 | OK（7911 chars） |
| `src/p0-store.py` | 0 | OK（47905 chars） |

> chars 是**字符数**（UTF-8 解码后），与文件的**字节数**不同（8657/8023/48497 B 等含中文），二者不矛盾。

**`.pyc` 证据**：
- 最终解包副本：`pyc_count = 0`（23 文件中 0 个 `.pyc`）
- 整个 `artifacts/release/**`：`pyc_count = 0`
- 工作区 `plugin/dsh-agent-team/src/__pycache__/` 有 **2 个既有 `.pyc`**（`bridge.cpython-312.pyc` mtime `2026-11-19T07:12:27Z`、`p0-store.cpython-312.pyc` mtime `2026-11-20T04:06:30Z`）——**两者均早于本会话（15:56 起）**，是**既有残留**，**不是本任务产生**，且**不在 tarball 内**。

### 6.4 bundle 内存复算（**不跑 build**）

按 `scripts/build.mjs` 声明的 wrapper 变换在内存中重算 `lib/client.js`：

- 工作树：`recomputed_sha256 == packaged lib sha256 == B3651A08…`（182440 B）✅
- 解包副本：同上 ✅
- `factory_occurrences = 1`（期望 1）✅
- `export function buildClient` → `function buildClient` 的替换在复算结果中成立
- 工作树 `lib/client.js` 与解包副本 `lib/client.js` 逐字节相同
- **未运行 `node scripts/build.mjs`**

---

## 7. 发布说明要点（README 已写）

《发布说明（候选包 v0.5.1）》明确写入：

1. **候选包声明**：尚未安装、尚未部署、未真实 GUI/HTTP/Schema 验证、未做真实付费探针。
2. **包内容白名单**表 + **三个 Python 必须同目录**的原因。
3. **明确排除**清单。
4. **运行依赖**：Node（ESM、`node:sqlite` 等）、bundled Python（`cordis.patch.yml` 的 `config.python` 绝对路径）、`@deepseek-ai/schemastery`、peerDependencies、宿主提供 React。
5. **非包内资源**：`agent_team.py`、`.agent-team-workbench-p0/p0.sqlite3`、`projects/<slug>/*` 均**由工作区提供，不是包内文件**。
6. **默认配置**：`modelDispatch.enabled=false`，`allowedRoutes/allowedRootSessionIds/allowedWorkspaceIds` 全为空。
7. **「默认配置 ≠ 宿主当前已启用配置」** 的显式区分：本次**没有**读取也**没有**验证宿主运行时配置；即使宿主 `enabled=true`，空 allowlist 仍使路由交集为空。
8. **已知限制**：schema 1 只读拒迁、`accepted` 持续占用、`hostRequestModel=null` / `verificationStatus=unavailable` / `supplierExecution=unknown`、生产 confirm authority 未接入（503）、模型目录动态。
9. **模型分派（候选）**：explicit-only、无 inherit、无回落、无静默换模；默认关闭；**`runtimeDispatchAccepted` 未验**；未做真实 GUI/HTTP/Schema 验证；**不是已上线 / 已生效 / 已证明**。
10. **版本**：`0.5.1` 与 `src/index.js:27` 一致；**下一版本号待定**（未改版本号）。
11. **打包注意**：必须 `npm pack --ignore-scripts`（dry-run 同样）；`--pack-destination` 用工作区绝对路径；Python 语法检查用内存 `compile()`。

---

## 8. 产物清单

| 产物 | 说明 |
|---|---|
| `artifacts/integration-manifest.json` | **主清单**：每个包内路径的 path/bytes/sha256 + 明确排除项 + tarball 身份 + not-performed 列表 |
| `artifacts/integration-release-checklist.md` | 本文件 |
| `artifacts/integration-utf8.txt` | **完整命令/exit/stdout/stderr 逐条留证**（含 pack 前后 hash、绝对路径、解包对比、`.pyc` 证据） |
| `artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz` | **最终候选 tarball**（150043 B，sha256 `7BA63D57…`） |
| `artifacts/release/r2-readme-repack/unpacked-0.5.1/package/**` | **解包副本**（23 文件，与源逐字节相同） |
| `artifacts/release/dsh-agent-team-0.5.1.tgz` | 第一次打包（作废，含旧 README；**未被覆盖**） |
| `artifacts/release/unpacked-0.5.1/package/**` | 第一次打包的解包副本 |
| `artifacts/integration-protection-before.json` / `-after.json` / `-diff.json` | 保护 hash 基线 / 事后 / 差异 |
| `artifacts/integration-recoverable-package.json.before` / `integration-recoverable-README.md.before` | 两个写域文件的**可恢复副本** |
| `artifacts/integration-r3-freeze-check.json` | R3 冻结态逐字节核对结果 |
| `artifacts/integration-static-scan.json` | 运行引用静态扫描（运行必需文件表） |
| `artifacts/integration-dryrun-analysis.json` | dry-run 文件清单断言结果 |
| `artifacts/integration-unpacked-compare-final.json` | 最终解包副本逐文件比对 |
| `artifacts/integration-smoke-unpacked-final.json` | 隔离包烟测 40 项 |
| `artifacts/integration-bundle-recompute-final.json` | bundle 内存复算 |
| `artifacts/integration-product-diff.json` | 两个写域文件的精确差异 |
| `artifacts/integration-*.mjs` | 本次使用的可复跑工具脚本（均在 `artifacts/`，**不在 tarball 内**） |

---

## 9. 验收标准对照

| 验收标准 | 判定 | 依据 |
|---|---|---|
| 两 Python 资源发布白名单完整 | ✅ | `files` 含 `src/*.py`；tarball 与解包副本内 `src/bridge.py`、`src/p0-read.py`、`src/p0-store.py` 同目录齐备；`p0-store.py:228` 的 `with_name('p0-read.py')` 断言成立 |
| 版本说明完整 | ✅ | README 新增发布说明节（候选声明、依赖、非包内资源、默认配置≠宿主配置、已知限制、模型分派候选边界、下一版本号待定）；版本仍 0.5.1 且与 `src/index.js` 一致 |
| 候选 bundle 可复现 | ✅ | 内存复算 `lib == wrapper(src)` 在工作树与解包副本均逐字节相等；`factory_occurrences=1`；build 未运行；pack 前后 `src/lib` hash 不变证明 `prepack` 未执行 |
| 不得冒称已安装或 GUI 验证 | ✅ | README 首段即声明「尚未安装、尚未部署、未真实 GUI/HTTP/Schema 验证、未做真实付费探针」；manifest `status` 字段同义标注；`not_performed` 列 11 项 |

---

## 10. 残余与移交

- **残余**：本任务只产出**候选包**，其**安装与真实运行验收不在本任务范围**；`runtimeDispatchAccepted`、真实 owner/非 owner、真实宿主 GUI/HTTP/Schema、供应商实际执行、真实计费，全部仍为 `unknown` / `not-run`。
- **移交**：本任务 `complete-task --needs-review` 提交后，由**根**创建**独立 Reviewer**（另一会话）核验本清单与证据。**本任务不自批、不自审、不自动启动 QA-001。**
- Reviewer 应重点复算：R3 三关键 hash、tarball sha256/integrity、23 文件逐字节比对、`.pyc` 零证据、写域差异（仅 2 文件）。
