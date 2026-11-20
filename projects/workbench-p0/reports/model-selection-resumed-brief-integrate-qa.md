# INTEGRATE-001 与 QA-001 串行门简报（冻结，待启动）

冻结/修订：2026-11-20（Asia/Shanghai；精确写入时刻以文件 mtime 为准，不编造未观测的采样分钟）。**v1.3（R3 APPROVE 后）**：§A0 冻结锚改为 R3 交付态（`model-dispatch-frontend-r3-hashes.json`），明确**不得**用作者重建的 R2 hash 作锚。**v1.2（R1 后补充）**：新增 §A0「最终态冻结与包内容排除」；发布说明须写明模型分派 UI 为候选且默认禁用、explicit-only、runtime 未验；INTEGRATE 启动前必须核对最终 hash 文件，不得自行重建 bundle。**v1.1 更正（总指挥授权）**：所有 `npm pack`（**含 `--dry-run`**）必须统一加 `--ignore-scripts`；`--pack-destination` 必须是从 `plugin/dsh-agent-team` cwd 解析的**工作区绝对路径**；Python 语法检查改用内存 `compile()`，不用 `-m py_compile`（`PYTHONDONTWRITEBYTECODE=1` 不能阻止 `py_compile` 写 `.pyc`）。详见 §E。仅供总指挥在门满足后创建成员；本文不是任务启动、打包结果或验收结论。**顺序不可并行**：MODEL-003 独立通过 → INTEGRATE-001 → 其独立审核通过 → QA-001。INTEGRATE 早于 MODEL-003 会漏最终 bundle/前端改动；QA 早于 INTEGRATE 违反 G-QA0。

## A0. 最终交付态冻结（v1.3：R3 APPROVE 后，INTEGRATE 第一步）

1. **门**：MODEL-003 必须 `completed` 且 `review.approved=true`（R3 APPROVE @15:54:33，报告前缀 `reports/model-003-r3-review*`；v1/R1/R2 三次 REJECT 保留）。未通过不得启动。
2. **冻结来源**：以 `projects/workbench-p0/artifacts/model-dispatch-frontend-r3-hashes.json`（R3 交付态）为前端最终态权威；Reviewer 独立核过的最终值：`src/client.js=4903FB25…`、`lib/client.js=B3651A08…`、`test/model-client.test.js=8AC41705…`（完整 hash 以文件与 `reports/model-003-r3-review*` 为准）。Worker **不重算、不猜、不重建**，读取文件三项 hash 与当前文件逐字节核对：
   - 全等 → 继续打包；任一不等 → `block-task` 上报，**绝不运行 `node scripts/build.mjs` 自行修复**（bundle 属 MODEL-003 写域）。
   - **不得**以作者重建的 `model-dispatch-frontend-r2-hashes.json` 作锚：该文件是按 Reviewer R2 日志重建的，非原始字节（Reviewer §4 已明示「重建件非原件保全」）。
3. **包内容排除**：tarball 只含包运行所需文件；不得包含 `projects/`、`artifacts/`、`reports/`、作者/Reviewer 探针（`*.mjs`）、诊断脚本、`*.tgz`、`node_modules`、`test/`、`__pycache__`、`.pyc`。作者 R3 产物位于 `projects/` 下，正常不应入包；须在 manifest 中显式确认。
4. **版本**：默认仍 `0.5.1`（`package.json` 与 `src/index.js:27` 一致）；未获总指挥显式授权不得改版本号，发布说明写「下一版本号待定」。

## A. INTEGRATE-001 Worker brief

- 任务：`INTEGRATE-001` 集成发布清单与候选构建核验；team engineering，role developer；账本依赖 `BACK-002,FRONT-001`，人工前置为 MODEL-003 已通过（否则 tarball 非最终候选）。模型按编码类：`localhost/MiniMax-M3`（无 advertised effort，不附 effort）。
- 领取：`.\team.cmd prompt worker workbench-p0 --task INTEGRATE-001`，再 `start-task workbench-p0 INTEGRATE-001 --assignee INTEGRATE-001-release-worker`；`complete-task --needs-review`。
- 唯一写路径：`plugin/dsh-agent-team/package.json`（仅 `files` 数组；版本号见下）、`plugin/dsh-agent-team/README.md`（发布/版本说明）、`projects/workbench-p0/artifacts/integration-*`、`projects/workbench-p0/artifacts/release/**`。
- 禁止：改任何 `src/**`、`lib/**`、`test/**`、`cordis.patch.yml`、fixture/manifest、账本；`npm install`/`npm ci`；任何未加 `--ignore-scripts` 的 `npm pack`（含 `--dry-run`，会触发 `prepack` 重写 `lib/client.js`）；部署/安装/起 server/碰 DSH archive；声称 GUI 或真实 Host 已验证。

已核事实（据源码，非猜测）：
1. `files=["src/*.js","src/bridge.py","lib/client.js","cordis.patch.yml","README.md","LICENSE"]` 漏 `src/p0-read.py`、`src/p0-store.py`；`src/p0-store.py:228` 用 `Path(__file__).with_name('p0-read.py')` 加载，**两文件必须同包同目录**。
2. `src/p0-store.js:10` 以 `fileURLToPath(new URL(script, import.meta.url))` 执行 `./p0-read.py`、`./p0-store.py`，故 Python 资源必须随包。
3. 模型 resolver 是 `src/model-dispatch-adapter.js:22-57` 的内联 `python -c` 程序：只用 stdlib + 工作区 `agent_team.py`，**无随包 .py 依赖**；工作区 `agent_team.py` 与 `.agent-team-workbench-p0/p0.sqlite3` 是运行工作区资源，发布说明须写明「非包内文件、由工作区提供」。
4. `scripts/build.mjs` 由 `prepack` 自动触发并重写 `lib/client.js`；**`--dry-run` 同样会执行 `prepack`**（npm 的 lifecycle 在 dry-run 下也可能触发），因此**每一次** `npm pack`（dry-run 或正式、含 Reviewer 自查）都必须加 `--ignore-scripts`；`npm.ps1` 被执行策略禁（exit 1），用 `npm.cmd`（11.6.2 可用）。
5. `--pack-destination` 相对路径按**当前 cwd**（`plugin/dsh-agent-team`）解析，直接写 `projects/...` 会落到插件目录内；必须传从插件 cwd 解析的**工作区绝对路径**：`D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release`。
6. `python -m py_compile` 会在 `__pycache__` 写 `.pyc`，`PYTHONDONTWRITEBYTECODE=1` **不能**阻止它（该变量只影响 import 缓存写入）；改用内存 `compile(source, path, 'exec')` 做语法检查，不产生任何文件；如确需 pyc，只在隔离副本内生成并确保不入 tarball。
7. `src/index.js:27` 硬编码 `version='0.5.1'`，与 `package.json` 一致；**未获总指挥显式授权不得改版本号**。若授权，须同时对齐两处并记入清单；否则以 0.5.1 交付并写「下一版本号待定」。

执行步骤（全部留证，UTF-8）：
1. 静态依赖核对：枚举 `src/*.js` 的 import、`new URL('./*.py')`、`fileURLToPath`，形成「运行必需文件表」，与 `files` 逐项对照。
2. 更新 `files` 为 `["src/*.js","src/*.py","lib/client.js","cordis.patch.yml","README.md","LICENSE"]`；确认 `src/*.py` 覆盖三脚本且不含 `__pycache__`/test。
3. `npm.cmd pack --dry-run --json --ignore-scripts` → 解析文件列表（dry-run 也不会重建 bundle）；断言含三 Python、全部 `src/*.js`、`lib/client.js`、patch、README、LICENSE、package.json；输出 `artifacts/integration-manifest.json`（path/bytes/sha256）。
4. 打包前记录 `lib/client.js`、`src/client.js` hash；正式打包用绝对目标：`npm.cmd pack --ignore-scripts --pack-destination "D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release"`（cwd 为 `plugin/dsh-agent-team`；先确认该绝对目录存在且解析正确，禁止写相对 `projects/...`）；记录 tarball 名/大小/sha512 integrity；打包后复核 `src/client.js`、`lib/client.js` hash 未变（证明 `prepack` 未执行）。
5. 解包隔离副本到 `artifacts/release/unpacked-<version>/`（`tar -xzf`）；逐文件与工作区副本比对 SHA256/字节（Python、js、patch、README、LICENSE、package.json）。
6. 在解包副本内做只读烟测：`node --check` 每个 `src/*.js`；从解包副本 import `src/model-dispatch-adapter.js`（仅依赖 `p0-contract.js`，无外部依赖）调用 `makePrompt` 与 `canonical` 断言固定模板五段与 payload 规则；Python 语法用**内存编译**逐文件检查，不写 `.pyc`：
   ```
   python -X utf8 -c "import sys; p=sys.argv[1]; compile(open(p,encoding='utf-8').read(), p, 'exec'); print('OK', p)" "<解包副本绝对路径>\src\p0-read.py"
   ```
   对 `p0-store.py`、`bridge.py` 重复；检查后确认解包副本内无 `__pycache__`、工作区 `src` 无新 `.pyc`。
7. 内存复算 bundle 一致性：`lib/client.js === wrapper(src/client.js)`（同 `test/p0-client.test.js:144-145`），**不运行 build**。
8. `README.md`/发布说明：版本、文件清单、运行依赖（Node、bundled Python 路径配置、schemastery peer/dependency）、默认配置（`modelDispatch.enabled=false`、空 allowlist）、已知限制（schema1 拒迁、accepted 持续占用、`hostRequestModel:null`、供应商 unknown、无真实探针）、**未安装/未部署/未 GUI 验证**的明确声明；并新增模型分派小节，固定写明：**本版含候选模型分派前端（仅 explicit、无 inherit/无 fallback）；默认 `enabled=false` 且空 allowlist，真实运行创建未验收（runtimeDispatchAccepted 未验）；`hostRequestModel=null`、供应商执行 unknown；未做真实 GUI/HTTP/Schema 验证**；不得写「模型分派已上线/已生效/已证明」。
9. 产物：`artifacts/integration-manifest.json`、`artifacts/integration-release-checklist.md`、`artifacts/integration-utf8.txt`（命令+exit code+输出，须含 dry-run 与正式 pack 的完整命令）、tarball 与解包副本。提交摘要写明未安装/未部署/未 GUI、包内不含测试与 `node_modules`、**所有 pack 均 `--ignore-scripts`、目标为绝对路径、`lib/client.js` hash 全程未变、无 `.pyc` 残留**。
10. 排除核验：manifest 显式列出「未包含」项（`projects/`、`artifacts/`、`reports/`、`*.mjs`、`test/`、`node_modules`、`__pycache__`、`*.pyc`、`*.tgz`），并给出 `tar -tzf` 实际列表片段作证；若发现任一进入包内，修复 `files` 后重打，不得手工剔除 tarball 内容。

失败处理：`pack` 或解包失败保留原始输出并调查，不用「环境限制」掩盖白名单缺失；发现必需文件未入包即修复 `files` 后重跑；不得以复制散文件替代打包验证。

## B. INTEGRATE-001 Reviewer brief

独立新成员，报告 `projects/workbench-p0/reports/integrate-001-review.md`；先 `prompt reviewer workbench-p0 --task INTEGRATE-001` 再正式 `review-task`；身份与 Worker 不同。

必核：
1. `files` 白名单与实际运行引用一致（三 Python 同目录、`lib/client.js` 导出、patch 路径、README/LICENSE）；缺一即拒。
2. **R1 冻结**：核对 `artifacts/model-dispatch-frontend-r1-hashes.json` 与当前 `src/client.js`/`lib/client.js`/`test/model-client.test.js` 一致；不一致即拒（说明候选非 R1 最终态）。INTEGRATE 不得自行 build 修复。
3. 独立 `npm.cmd pack --dry-run --json --ignore-scripts`（**自己也必须带 `--ignore-scripts`**）与独立解包（自己的隔离目录，绝对路径），逐文件 hash/字节核对；确认包内无 `test/`、`node_modules`、`__pycache__`/`.pyc`、`*.tgz`、`projects/`、`reports/`、`artifacts/`、`*.mjs`。
4. 独立验证打包前后 `src/client.js` 与 `lib/client.js` hash 未变（证明 `prepack` 未执行）、`lib/client.js` 与 src 变换一致；若发现 dry-run 或正式 pack 触发了 build、bundle 漂移、或 tarball 落在插件目录内，拒审并给出最小修法。
5. 独立静态依赖扫描：`src/*.js` 的 import 与 `new URL('./x.py')` 全部覆盖；`p0-store.py` 相对加载 `p0-read.py` 已在包内；Python 语法检查须为内存 `compile()`，不得在源树或解包副本留下 `.pyc`。
6. 版本一致性：`package.json` 与 `src/index.js` 常量、README；未授权改动版本即拒。
7. 发布说明事实性：必须含「候选、默认 enabled=false、空 allowlist、explicit-only、runtimeDispatchAccepted 未验、hostRequestModel=null、供应商 unknown、未 GUI/HTTP 验证」；出现「已上线/已生效/已证明」即拒。
8. 边界：不改任何文件（除自己报告）、不安装、不部署、不跑真实 Host/GUI；报告明确 `implementationReviewPassed` 与 `runtimeDispatchAccepted` 分离，且后者未验。

## E. 集成人必告（硬项，违反即拒审）

1. **任何** `npm pack`——dry-run、正式、Reviewer 自查——一律 `--ignore-scripts`；dry-run 也可能触发 `prepack` 并重写 `lib/client.js`。
2. `--pack-destination` 用工作区绝对路径 `D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release`；从 `plugin/dsh-agent-team` 传相对 `projects/...` 会落错目录。打包后必须回读 tarball 实际所在目录并写进证据。
3. 不用 `python -m py_compile`/`compileall`；用 `compile(source, path, 'exec')` 内存检查。若任何步骤产生 `.pyc`/`__pycache__`，删除并在证据中说明，且确认未入 tarball、未污染工作区 `src`。
4. 全程不跑 `node scripts/build.mjs`（bundle 由 MODEL-003 一次产出）；若发现必须重建，先 `block-task` 上报，不自行 build。
5. 证据须含：两条完整 pack 命令（dry-run/正式）、exit code、tarball 绝对路径、打包前后两个 hash、解包逐文件比对表、无 pyc 检查结果。

## C. QA-001 Worker brief（G-QA0 齐备后启动）

- 任务：`QA-001` 独立集成与 P0 回归验证；team qa，role test_engineer；账本依赖 `BACK-002,FRONT-001`，**人工门**：ARCH/BACK-001/BACK-002/FRONT-001/MODEL-001/MODEL-002/MODEL-003/INTEGRATE-001 均独立通过且 completed。账本未列 INTEGRATE 依赖，不得手改 `tasks.json`；由总指挥记录决策并按 G-QA0 执行。模型按验收类：`qwen-token-plan-cn/deepseek-v4.1-flash`，effort=high（总指挥最终确认）。
- 领取：`.\team.cmd prompt worker workbench-p0 --task QA-001` 后 `start-task ... --assignee QA-001-test-engineer`；产物只写 `projects/workbench-p0/reports/qa-001-*` 与 `artifacts/qa-001-*`，不覆盖历史。
- 输入：全部独立审核报告与 hash（ARCH/BACK-001 v2/BACK-002 R1/FRONT-001 v2/MODEL-001 v2/MODEL-002 M2-R1/MODEL-003 含 v1 REJECT 与 R1 复审 `model-003-r1-review*`/INTEGRATE-001）、`artifacts/model-dispatch-frontend-r1-hashes.json`、`artifacts/release/**`、`package.json`、`src/**`、`test/**`、`reports/qa-delegation.md` 第 3 节 Q01–Q12、`reports/model-ui-qa-gates.md`。
- 必做（独立，不复用他人 probe）：按 `reports/qa-delegation.md` Q01–Q12 逐项执行并留证；至少覆盖：候选入口直导与 SHA256（Q01）、真跨进程 CAS（Q03）、幂等旧修订（Q04）、崩溃/恢复（Q05）、snapshot 完整性（Q08）、生产 confirm authority unknown 时 503（Q09）、零控制陷阱（Q10）、包/两 Python（今为三 Python）/bundle（Q11，用 INTEGRATE tarball 与隔离副本，只读）、基线备份恢复（Q12，隔离副本 + SQLite backup，不覆盖活动账本）。
- 必加（本轮新范围）：MODEL 三套件与 `test/model-client.test.js` 独立复跑；核 MODEL-003 的 explicit-only（无 inherit/fallback）、`hostRequestModel=null`、`verificationStatus=unavailable`、供应商 unknown 文案；核 unknown 同 ID 恢复不重建；核前端未接旧 command/agent-message/selectModel/create；核 `lib/client.js` 与 src 一致。
- 四层证据分列：候选实现独审 / 真实运行创建接收 / 本次请求模型证据 / 供应商执行。未执行一律 `not-run`/`unknown`；**当前无浏览器工具，真实 GUI/HTTP/Schema/部署必须列 not-run**，不得称「完整 P0 验收」；不得发真实付费/业务模型探针，不得安装依赖、改 archive、起 server、做破坏性注入。
- 产物：`reports/qa-001-integration-report.md`（含门表、Q 项结果、命令/exit、not-run 清单、残余风险）、`artifacts/qa-001-*.json|txt` 证据；提交 `complete-task --needs-review`，由独立 Reviewer 出 `reports/qa-001-review.md`。
- 禁止：改产品源/测试/fixture/账本；以 VM/mock/旧安装包冒充候选；以本任务通过反推 runtimeDispatchAccepted。

## D. 门序自检（总指挥用）

1. `bfabdcc5` M2-R1 通过 + 账本 MODEL-002 completed → 可创建 MODEL-003。
2. MODEL-003 独立通过 + 总指挥显式移交 client/lib 已记录 → 可创建 INTEGRATE-001。
3. INTEGRATE-001 独立通过 → 可创建 QA-001。
4. 任一未通过：不启动后继，按拒审意见窄修后重提；不并行、不抢跑、不手改账本依赖。