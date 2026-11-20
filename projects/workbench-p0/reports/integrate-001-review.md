# INTEGRATE-001 独立审查报告（集成发布清单与候选构建核验）

- 审查人：独立 Reviewer 会话 `7956bf62-5d1b-49dd-a8bc-9c15a2b4428f`
  （账本标签 `INTEGRATE-001-reviewer-7956bf62-5d1b-49dd-a8bc-9c15a2b4428f`；取自本会话 `DSH_SESSION_ID`，与作者、与 assignee 标签均不同）。
- 路由：按根指令声明 `qwen-token-plan-cn/deepseek-v4.1-flash`、effort=high；**未回读 request/header**，这是请求值声明而非回读事实。未切模型、无 fallback、未创建子 Agent。
- 审查对象：`workbench-p0` / `INTEGRATE-001` 提交（作者真实 session `debe2859-941e-4f8c-954b-3043a67501b5`；账本 assignee 是根预置的角色标签 `INTEGRATE-001-release-worker-session-a69e4ca1-…`，**标签≠身份**，未手改、未重复领取）。
- 最终锚：`MODEL-003` R3 APPROVE（15:54:33）+ `artifacts/model-dispatch-frontend-r3-hashes.json`。**未**使用按 Reviewer 日志重建的 `model-dispatch-frontend-r2-hashes.json`（11975 B / `6E6C1519…`）作锚；v1/R1/R2 三次 REJECT 历史原样。
- 裁决时间：2026-11-20（Asia/Shanghai；精确时刻以本文件 mtime 为准）。**裁决：APPROVE（仅限候选包与本次证据；不等于安装/GUI/HTTP/Schema/runtime 验收）**。

## 0. 结论摘要

| 项 | 独立结果 |
|---|---|
| 冻结锚（R3 37 行） | **PASS**：当前树 35/37 逐字节一致；仅 README.md、package.json 两处变化，正好是本任务写域；三个关键文件全等；其余 34 个 R3 文件全等 |
| 写域/保护 | **PASS**：57 个保护文件 before/after 全对；changed=2（README.md、package.json，均 writable）；unauthorized=0、added=0、removed=0；磁盘 57 文件与快照一一对应 |
| 产品差异 | **PASS**：package.json 仅 `files` 一行变化（`src/bridge.py`→`src/*.py`），version 仍 0.5.1 且与 `src/index.js:27` 一致；README 为 2615 B 精确字节前缀 + 追加 84 行（2615→9657） |
| 候选包身份 | **PASS**：150043 B、sha256 `7BA63D57…BC4`、shasum `f89c1666…`、integrity `sha512-prQ6lw…==`，与作者自报逐位相同 |
| 包内容 | **PASS**：`tar -tzf` 23 项全部 `package/` 下；test/node_modules/projects/reports/artifacts/探针mjs/scripts/__pycache__/pyc/tgz 全 0 命中；三 Python 同目录 |
| 独立解包比对 | **PASS**：我自己的独占解包目录 23/23 与插件源逐字节相同；README/package.json 与当前产品文件相同；作者解包副本与我的副本 23/23 相同 |
| 可复现 | **PASS**：我独立 `npm.cmd pack --dry-run --json --ignore-scripts` 得到 **同 size/shasum/integrity/entryCount=23**，23 个成员路径与大小逐一相同；src/lib 前后 hash 未变；无 tarball 落盘 |
| 隔离包烟测 | **PASS**：我自写 17/17（含独立 canonical 复现、模板五段、promptHash/taskVersionToken/templateHash 独立重算、explicit-only 6 类拒绝、disabled/DISABLED、空 allowlist、ROUTE_NOT_ALLOWED、bundle 内存复算） |
| 语法/字节码 | **PASS**：`node --check` 15/15；bundled Python 3.12.14 内存 compile 3/3，零 .pyc；两枚既有 .pyc 早于本会话且不在包内 |
| README 事实性 | **PASS**：24/24 必需披露项齐全；"已上线/已生效/已证明"仅以否定句出现 |
| 证据日志 | **PASS（附瑕疵）**：34 步、33 个 exit 0 + 1 个 exit 1（首次解包目标目录不存在，原文保留并重试 exit 0）；4 条 pack 命令全部带 `--ignore-scripts`；未执行 py_compile/compileall/npm install/build |

**结论**：候选 tarball 与发布边界满足验收标准，未见包合同缺陷；附 4 项**非阻断**文档/证据修正建议（§7），不构成本次候选包的拒审理由。

## 1. 独立实算：R3 冻结与写域

我实读并逐字节重算，不采信作者或 R3 Reviewer 的结论：

- `artifacts/model-dispatch-frontend-r3-hashes.json` 的 37 行与当前工作树：**35/37 精确相等**。
- 仅有的 2 个不相等项，正好是本任务授权的写域文件：
  - `README.md`：9657 B / `81EE111FC477144A6DA9D43DAFC84EEF8E46544EBDCAA146EFD417815BD8A55F`（R3 锚为 2615 B / `22C519EC…`）。
  - `package.json`：957 B / `34F9786EAE18B0AFBFBE6988E677FB17E892D8C6D6C64F1FB754907752672C08`（R3 锚为 962 B / `1C77D3D3…`）。
- 三个关键文件全等（182334 / 182440 / 48761 B）：
  - `src/client.js` = `4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF`
  - `lib/client.js` = `B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B`
  - `test/model-client.test.js` = `8AC4170564B772D81F277C5D038B26B0942841B14D061E0547D14CCA8FCB790C`
- 另外 34 个 R3 文件（其余 src/lib/test/Python/patch/fixture/build）全部与锚相等。
- **"37/37" 的可复现含义**：用 `integration-protection-before.json`（15:57:25，早于 15:58:22 的 package.json 编辑与 16:03:20 的 README 写入）对 R3 37 行重算 = **37/37 全等**。所以作者的 37/37 是**写入前冻结核对**为真；**最终树不可能再是 37/37**（2 个写域文件按设计已变）。作者证据里未把这个时态差异写明（§7 F1/F2）。

## 2. 保护面与产品差异（我自己重算）

- 保护快照 57 行（protected_dirs=`src,lib,test,scripts`；protected_files=`cordis.patch.yml,LICENSE,package.json,README.md`）：after 57/57 与当前磁盘相同；before→after **changed=2**，两条均 `writable=true`（README.md、package.json）；`unauthorized_changed=0`、`added=0`、`removed=0`。
- 磁盘当前 57 个文件（排除 `.tgz`）与 after 行**一一对应**：无新增、无缺失。即"未授权文件"不是只靠两份快照自证。
- `package.json`：结构化比较只有 `files` 一个键不同；文本行比较只有第 10 行不同；`files` 从 `["src/*.js","src/bridge.py","lib/client.js","cordis.patch.yml","README.md","LICENSE"]` 变为 `["src/*.js","src/*.py","lib/client.js","cordis.patch.yml","README.md","LICENSE"]`；version 前后均 `0.5.1`，`src/index.js:27` 也是 `0.5.1`。
- `README.md`：当前文件前 2615 字节与 `integration-recoverable-README.md.before` **逐字节相等**（同时逐行相等），总长 9657 B，行数 17→101，追加 84 行。

## 3. 候选 tarball：身份、内容、解包

- 最终候选：`artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz`
  - 150043 B；sha256 `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`；
  - npm shasum（sha1）`f89c166601aa193c6abc6f93eafbc46e7f4c25ad`；
  - npm integrity `sha512-prQ6lwD2Y1IdGOuql8AzykZiuh0Bd7ChEaIsN7pxTXKe6YcEMaeFj/Knemg86FoPg3VtigD6dpKbgl55ipPn5A==`；
  - mtime 16:03:45（晚于 README 16:03:20 写入）。
- 作废首包：`artifacts/release/dsh-agent-team-0.5.1.tgz` 146792 B / `F04EA697…CE683`，**未被覆盖**（mtime 16:00:58，早于 README 写入）；我按字节取出其 `package/README.md` = **2615 B / `22C519EC…`**，证实其"旧 README 作废"的理由。两包互不相同，未混作最终。
- `tar -tzf` = **23 项，全部在 `package/` 下**：
  `LICENSE`、`README.md`、`cordis.patch.yml`、`lib/client.js`、`package.json`、`src/*.js`(15)、`src/bridge.py`、`src/p0-read.py`、`src/p0-store.py`。
- 排除扫描 0 命中：`test/`、`node_modules/`、`projects/`、`reports/`、`artifacts/`、`*.mjs`、`scripts/`、`__pycache__/`、`*.pyc`、`*.tgz`、`*.map`。
- 我在**自己的** `artifacts/integrate-001-review-unpacked/` 解包（未触碰作者解包目录）后：23/23 与 `plugin/dsh-agent-team` 对应文件**字节相同**；`package/package.json`、`package/README.md` 与当前产品文件相同；作者最终解包副本与我的副本 23/23 hash 相同。
- 包内 `unpackedSize` 532102 = 我实算 23 文件字节和。

## 4. 可复现性（我独立 pack dry-run，带 --ignore-scripts）

从 `plugin/dsh-agent-team` 执行（目的目录为我的独占空目录，未写入源码）：

`npm.cmd pack --dry-run --json --ignore-scripts --pack-destination <我的独占目录>`

- exit 0；**size=150043、shasum=`f89c1666…`、integrity=`sha512-prQ6lw…==`、entryCount=23**，与已交付候选包完全一致 → 该 dry-run 生成的归档与候选包**同一 shasum/integrity**（即字节一致）。
- 23 个成员路径与 tar 成员**集合相同**、逐项大小相同；目的目录 0 条目（未落 tarball）。
- dry-run 前后 `src/client.js`、`lib/client.js` 的 sha256 **未变**（`4903FB25…` / `B3651A08…`），证明 `prepack` 未执行；插件目录既有 9 个 `.tgz` 未被触碰。

## 5. 隔离候选包烟测（我自写，不复用作者脚本）

在解包副本上：`node --check` 15 个 `src/*.js` 全部 exit 0；`src/model-dispatch-adapter.js` 与 `src/p0-contract.js` 可独立 import（无 React/schemastery 依赖）。

我自写 17 项断言全部 PASS（`reports/integrate-001-review-smoke.json`）：

1. 独立实现的 canonical 与包内实现对含嵌套/中文/引号快照逐字节相等；键序按码点（A<Z<a<ä）验证；非安全整数/undefined/类实例被拒。
2. `adapter.canonical === p0-contract.canonicalize`。
3. 模板恰 5 行 + 结尾 LF；`PROMPT_PAYLOAD_RULE` 与独立副本一致。
4. `makePrompt` 的 `promptText` 与"独立 canonical + 独立模板"重建结果**逐字节相同**（无 `{{taskSource}}` 残留）。
5. `promptHash`、`taskVersionToken`、`templateHash` 三者由我独立 sha256 重算一致。
6. 未知任务 → `TASK_BINDING_UNAVAILABLE` 409；未知模板版本 → `SOURCE_OR_TEMPLATE_CHANGED` 409。
7. `validateChoice` 对 `inherit`/空 choice/未知键/缺 model/非法 effort/空 provider 六类一律 `400 CHOICE_REQUIRED`；explicit+provider+model 通过。
8. `enabled=false` → `catalog()` 返回 `unavailable`/`DISABLED`；`resolveSelection` → `DISPATCH_DISABLED` 503；选择形状非 explicit → 400。
9. `enabled=true` 但 allowlist 空 → 交集 0；允许路由交集 1；未允许路由 → `ROUTE_NOT_ALLOWED` 403。
10. bundle 内存复算：`lib/client.js === wrapper(src/client.js)`，工作树与解包副本均逐字节相等，`factory:` 出现 1 次，未运行 build。

另：bundled Python 3.12.14 对包内三脚本做 `compile(src, path, 'exec')` **3/3 exit 0**（字符数 8937/7911/47905），解包副本 `.pyc/__pycache__` = 0；工作区 `src/__pycache__` 仅两枚既有 `bridge.cpython-312.pyc`（2026-11-19T07:12:27Z）与 `p0-store.cpython-312.pyc`（2026-11-20T04:06:30Z），均早于本会话（15:56+08 起）且不在包内；我未删除历史文件。

## 6. README/版本/证据账本核对

- README 发布说明（行 21–101）24/24 必需项齐全：候选包、未安装/未部署/未真实 GUI/HTTP/Schema、默认 `enabled=false` 且 allowlist 空、默认配置≠宿主当前配置、explicit-only 无继承/无回落、schema 1 只读拒迁、`accepted` 持续占用、`agent_team.py`/`p0.sqlite3`/`projects/<slug>` 非包内、Node/bundled Python/schemastery/peerDeps/React 依赖、`runtimeDispatchAccepted` 未验、`hostRequestModel=null`、`verificationStatus=unavailable`、`supplierExecution=unknown`、下一版本号待定、三 Python 必须同目录。
- "已上线/已生效/已证明" 仅出现在 L29、L92、L95 的否定/警示句；无肯定生效声明。
- 版本：`package.json` 0.5.1 = `src/index.js:27` 0.5.1 = README 0.5.1。
- manifest 的 23 行 path/bytes/sha256 与我独立解包**全部一致**；tarball 身份字段与我的实算**全部一致**；`exclusion_violations=[]`；`not_performed` 11 项。
- 证据日志 `integration-utf8.txt`：UTF-8 无 BOM；34 个 STEP，exit 计数 = 33×0 + 1×1；唯一非零是第 11 步 `tar -xzf` 因目标目录不存在 `could not chdir`（原文保留），第 12 步建目录后重试 exit 0。4 条 `npm.cmd pack`（2 dry-run + 2 正式）**全部**含 `--ignore-scripts`；日志中无 `py_compile`/`compileall`、无 `npm install|ci`、无 `node scripts/build.mjs` 执行。
- 历史：MODEL-003 `completed`、`approved=true`、15:54:33、history 长度 4；v1/R1/R2 报告实算 `3203C06D…`/`24AA8DFD…`/`65C939C7…`，与 R3 复审记载一致（未被改动）；R2 重建 hash 文件为 11975 B / `6E6C1519…`，未被本任务用作锚。

## 7. 非阻断发现（不影响候选包合同；建议在下一次文档修订/QA 前处理）

**F1（证据产物缺失）**：`integration-release-checklist.md` §8（行 299）把 `artifacts/integration-r3-freeze-check.json` 列为产物，但该文件**不存在**（全项目仅存在 `integration-r3-freeze-check.mjs`；证据日志也没有该步）。我按其脚本语义用 `integration-protection-before.json` 对 R3 37 行复算 = **37/37**，所以**结论可复现**，但"已保存的核对结果"这一行是空的。最小修：补存该 JSON，或把 §8 该行改为 `.mjs`/删除。

**F2（37/37 的时态易误读）**：`integration-r3-freeze-check.mjs` 实际比较的是 `integration-protection-before.json`（写入前快照，非活树），但 verdict 写"current tree is byte-identical"；清单 §1.2 与日志 SUMMARY 的"37/37"若被读成**最终树**会与同文的 changed=2 冲突。事实是：写入前 37/37；最终树 35/37，差异**恰为**授权的 README/package。最小修：清单/摘要注明"冻结时点"或改为"35 个未授权 + 2 个写域"。

**F3（日志 cosmetic）**：证据日志行 1356 stdout 打印 `unauthorized_changed=undefined`（脚本打印变量名问题）；权威 JSON 为 `[]`，我独立重算也是 0。不影响结论，建议修打印。

**F4（README 用词不精确）**：README 行 64 称 `.agent-team-workbench-p0/p0.sqlite3` "只读打开"，但 `src/p0-store.py` 的 `connect(db, write=False)` 实际以 `mode=rw`（读写、不创建）打开（行 198）；SQLite 库也是草稿写入目标。建议下一版把措辞改为"以读写（不创建）模式打开；读路径只执行 SELECT"，并在需要改包时按 `--ignore-scripts` 重打。

以上 4 项均不改变：包内 23 文件、三 Python 同目录、R3 关键三文件、bundle 一致、explicit-only 行为、版本与"未安装/未 GUI"边界。按 Reviewer brief §B 的拒审条件（缺必需文件、R3 漂移、pack 触发 build、版本被改、发布说明出现已生效声明等）均**不成立**。

## 8. 验收标准对照

| 验收标准 | 判定 | 独立依据 |
|---|---|---|
| 两/三 Python 资源发布白名单完整 | ✅ | `files` 含 `src/*.py`；包内三 Python 同目录；`p0-store.py` 的 `with_name('p0-read.py')` 成立；相对 import/URL 扫描 0 缺失 |
| 版本说明完整 | ✅ | README 24/24 必需披露；版本 0.5.1 三处一致；下一版本号待定 |
| 候选 bundle 可复现 | ✅ | 我独立 dry-run 得到同 shasum/integrity/size/23 成员；`lib===wrapper(src)` 两处逐字节；prepack 未运行 |
| 不得冒称已安装或 GUI 验证 | ✅ | README/manifest 均标 CANDIDATE 并逐项列未安装/未部署/未 GUI/HTTP/Schema/无付费探针；无肯定"已生效" |

## 9. 未执行 / 边界（not-run，不得升级）

- 未安装 tarball、未部署、未调用 Plugin Manager installBundle、未起 server、未改 DSH archive。
- 未做真实 GUI、真实 HTTP、真实 Host Schema 验证；未验证真实 owner/非 owner。
- 未验证 `runtimeDispatchAccepted`、真实子会话创建、供应商实际执行、真实计费；`hostRequestModel=null`、`verificationStatus=unavailable`、`supplierExecution=unknown` 未变。
- 未跑 `npm install/ci`、未跑 build、未发真实付费/业务探针、未读凭证。
- 我未修改产品源/作者证据/历史报告/账本；仅写本报告与 `reports/integrate-001-review-*`、`artifacts/integrate-001-review-unpacked/`（我自己的独占解包副本），未覆盖作者解包目录。

## 10. 正式记录与回读

执行（唯一一次）：

```
.\team.cmd review-task workbench-p0 INTEGRATE-001 --approve --reviewer INTEGRATE-001-reviewer-7956bf62-5d1b-49dd-a8bc-9c15a2b4428f --feedback "<§0/§7 摘要>"
```

→ 「审核结果: 通过」，exit 0。

只读回读（`tasks.json` + `events.jsonl`，16:24:07）：

- `status=completed`；`review={"approved": true, "reviewer": "INTEGRATE-001-reviewer-7956bf62-…", "at": "2026-11-20T16:24:07+08:00"}`。
- `review_history` 长度 1，`approved=true`，feedback 1378 字符（本次裁决及 4 项非阻断发现全文）。
- `assignee` 仍是根预置标签 `INTEGRATE-001-release-worker-session-a69e4ca1-…`（未手改）；`artifacts` 仍 6 项未变；`updated_at=2026-11-20T16:24:07+08:00`。
- `events.jsonl` 末条：`task.reviewed INTEGRATE-001 approved=true at=16:24:07`。
- 裁决后复查：候选 tarball sha256 仍 `7BA63D57…`、作废包仍 `F04EA697…`、`src/client.js`/`lib/client.js` 仍 `4903FB25…`/`B3651A08…`；我未修改产品源、作者证据或历史报告。

**本 approve 的含义与限制**：只覆盖 INTEGRATE-001 的候选包与发布边界；不表示已安装、已部署、真实 GUI/HTTP/Schema、真实 owner、`runtimeDispatchAccepted` 或供应商执行已验收。F1–F4 为文档/证据层的最小修正建议，不改变本次候选包合同，也不阻塞门序（是否在 QA 前处理由根决定）。未启动 QA-001、未 `finish-project`。

## 11. 证据文件（均 `integrate-001-review` 前缀，独占）

- `reports/integrate-001-review.md`（本文）
- `reports/integrate-001-review-freeze.mjs|.json|-utf8.txt`（R3 35/37 + 写域 2 + 保护 57/2 + 产品差异）
- `reports/integrate-001-review-tarball.mjs|.json|-utf8.txt|-tarlist.txt`（tarball 身份、23 成员、解包比对）
- `reports/integrate-001-review-smoke.mjs|.json|-utf8.txt`（17 项独立烟测）
- `reports/integrate-001-review-packdry.mjs|.json|-utf8.txt|-raw.txt`（独立 dry-run 可复现）
- `reports/integrate-001-review-claims.mjs|.json|-utf8.txt`（manifest/README/日志/产物缺失）
- `reports/integrate-001-review-tests-utf8.txt`（node --check 15/15、Python 3/3、pyc 扫描）
- `reports/integrate-001-review-old-tarball-readme.md`（作废首包内旧 README，2615 B）
- `artifacts/integrate-001-review-unpacked/package/**`（我的独立解包副本，23 文件）

## 12. 根复核点的确认（16:25 后回读）

1. **最终包**：本轮所有解包/比对/复现均使用 `artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz` —— 实读 **150043 B / sha256 `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4` / shasum `f89c1666…` / integrity `sha512-prQ6lw…==`**。旧包 `artifacts/release/dsh-agent-team-0.5.1.tgz`（146792 B / `F04EA697…`）只作为"作废首包、旧 README 2615 B"的对照，**从未**被当作最终候选或解包对象。
2. **写域/前缀**：我新建的文件全部为 `reports/integrate-001-review*` 与 `artifacts/integrate-001-review-unpacked/**`（另有一个空的 `artifacts/integrate-001-review-packdry/` 目的目录）。按 mtime ≥ 16:13 扫描，唯一非该前缀的文件是 `reports/model-selection-resumed-project-command.md`：其创建时间 14:24:01、作者为另一会话 `3fc3fe13-…`，**早于我的首个产物（16:17:04）**，非我所写。产品源、作者证据、历史报告、账本均未被本 Reviewer 修改（`README.md`=`81EE111F…`、`package.json`=`34F9786E…`、`src/client.js`=`4903FB25…` 与裁决前一致）。
3. **CLI 与回读**：`review-task` 已**实际执行一次**（16:24:07，exit 0，输出「审核结果: 通过」），并已回读 `tasks.json` / `events.jsonl`：`status=completed`、`review.approved=true`、`reviewer=INTEGRATE-001-reviewer-7956bf62-…`、`review_history` 长度 1、`events.jsonl` 末条 `task.reviewed approved=true`。**未重复执行** review-task（避免产生第二条审核记录/覆盖同一裁决）；如需第二份记录应由根另行指示。
4. **门序**：未启动 QA-001、未 `finish-project`；F1–F4 为文档/证据层建议，是否在 QA 前处理由根决定。