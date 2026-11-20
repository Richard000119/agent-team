# QA-001 独立集成与 P0 回归验证报告

- 任务：`workbench-p0 / QA-001`「独立集成与 P0 回归验证」，team `qa`，role `test_engineer`。
- 执行者真实会话：`DSH_SESSION_ID=21c9d69a-05d4-45e1-a765-350a1ac1ed81`（本会话实读，**非**根 `session-a69e4ca1-…`）。
- 账本 assignee（本人 `start-task` 写入）：`QA-001-test-engineer-21c9d69a-05d4-45e1-a765-350a1ac1ed81`。
- 模型路由：按会话指令声明 `qwen-token-plan-cn/deepseek-v4.1-flash`、effort=high；**未回读 request/header**，这是请求值声明而非供应方执行证据；未切换模型、无 fallback、未创建子 Agent。
- 时间/时区：2026-11-20，`Asia/Shanghai`（本机 `Intl` 实读；证据时间戳为 UTC ISO 串或本地 mtime）。
- 工作目录（所有命令）：`D:\技术研发部\agent-team`；测试 cwd：`D:\技术研发部\agent-team\plugin\dsh-agent-team`。
- 解释器：Node `v24.17.0`；bundled Python `C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe`（3.12.14 / SQLite 3.53.1）。未使用系统 `python` 别名，未 `npm install/ci`，未 build/pack/prepack/部署/起 server。
- 裁决范围：**候选源码与打包产物层**（含并发/崩溃/权威/零控制回归）；**不含**真实 GUI/HTTP/Host Schema/安装/部署/真实模型执行验收。

## 0. 结论摘要

| 项 | 结果 |
|---|---|
| QA 独立断言（Q01–Q12 + 模型证据） | **232 / 232 PASS，0 FAIL**（7 个独立探针套件） |
| 产品候选测试复跑 | p0 五文件 **16/16**、model 四文件 **51/51**、全量 `test/*.test.js` **97/97**；均 exit 0、fail 0、skipped 0 |
| 候选包身份 | `artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz`，**150043 B / sha256 `7BA63D57…BC4`**，23 文件；作废包 146792 B / `F04EA697…` 未被混用 |
| 产物层 | 23/23 与 manifest/工作区源码逐字节一致；三 Python 同目录；解包副本直接跑只读/草稿 SQLite 成功；bundle 与源变换逐字节一致 |
| 数据/一致性 | 业务原字节前后全等；真跨进程 CAS 恰 1 成功 1 个 409；BEGIN/未提交/提交后真实 kill 后 integrity/FK 均 ok；Connection.backup 重开核 counts/revision/确认 hash 一致 |
| 控制面 | P0 全动作经真实 index 路由，控制调用 **0**；生产无 authority 时 freeze/confirm 恒 503，伪造/注入 authority 无效 |
| 明确未执行 | 真实 GUI、真实 HTTP、Host Schema、安装/部署、真实 owner/子会话、真实付费/业务模型探针、真实磁盘满与管理员 ACL 拒绝——全部 `not-run`，模拟项已单独标注 |
| 建议 | **有限交付可批准**：候选源码 + 候选包 + 本次 Q01–Q12 证据；**不得**表述为「完整 P0 验收 / 已上线 / GUI 全绿」。由根另建独立 Reviewer 依 `reports/qa-001-review.md` 独审。 |

## 1. 输入与门禁核对（执行时实读）

- 账本：QA-001 为唯一 `in_progress`，其余 8 项 `completed` 且 `review.approved=true`（ARCH-001、BACK-001、BACK-002、FRONT-001、INTEGRATE-001、MODEL-001、MODEL-002、MODEL-003）。
- INTEGRATE-001 独立 APPROVE @`2026-11-20T16:24:07+08:00`，Reviewer `7956bf62-…`，报告 [integrate-001-review.md](integrate-001-review.md)；R3 APPROVE @15:54:33（[model-003-r3-review.md](model-003-r3-review.md)）。
- 冻结锚：`src/client.js=4903FB25…`、`lib/client.js=B3651A08…`、`test/model-client.test.js=8AC41705…`；`R3 37 行`对当前树为 35 匹配 + README/package.json 两处**授权写域**差异（与 INTEGRATE 报告一致）。
- 候选包/清单：[integration-manifest.json](../artifacts/integration-manifest.json) 的 23 行 path/bytes/sha256 与本次实算全等；最终包唯一。
- 上游 F1–F4（清单引用不存在 freeze json、37/37 为写入前时点、日志 `undefined` cosmetic、README「只读打开」措辞与 `mode=rw` 差异）**按要求不返修重包**，作为 QA 风险携带（§8）。
- 本人写域仅：`reports/qa-001-integration-report.md`、`artifacts/qa-001-*`、`qa-fixtures/**`；未改产品源码/lib/test/package/README/patch/fixtures 原件/上游报告/账本原始文件（仅 CLI `start-task` 合法写账本）。产品侧零改由 [qa-001-env.json](../artifacts/qa-001-env.json) 的 23 锚 + 全产品文件 mtime 证明。

## 2. 方法、隔离与证据分层

- 独立探针位于 [qa-fixtures/](../qa-fixtures/)（QA 脚本，不是产品实现）：`qa-support.mjs`、`qa-p0-python.py`、`qa-cas-child.py`、`qa-01-10-index.mjs`、`qa-02-07-09-modules.mjs`、`qa-03-06-tx.mjs`、`qa-08-canonical-confirm.mjs`、`qa-11-package.mjs`、`qa-12-backup.mjs`、`qa-13-model.mjs`、`qa-99-summary.mjs`、`schema-stub.mjs`。
- 所有 fixture 写入 `qa-fixtures/tmp/**` 隔离命名空间；故障注入只对隔离副本（Python 导入候选模块后 monkeypatch，或直接改副本文件），产品源未加任何故障 API。
- 每个进程/子进程记录真实 PID、退出码/信号、时间戳；Q03 为 **Python→Python 两进程 + 第三进程**（不是 Node Promise 并发）；Q05 为外部 `TerminateProcess` 真 kill（`signal=SIGKILL`），不是进程内抛错。
- 证据分层（低层不得升级为高层）：
  - **L1** workspace 纯 JS/SQLite 候选进程（Q03–Q08、Q12）
  - **L2** workspace `src/index.js` + **仅 `@deepseek-ai/schemastery` 的 QA test stub**（Q01/Q10、Q12 R0 基线导入）；stub 路径/hash 已记录，入口 URL/hash 为 workspace 候选，未静默 skip。
  - **L3** 打包产物直接 import/执行 + 包内 Python/SQLite（Q11）
  - **L4** 既有 profile 宿主 smoke（仅全量套件中的 1 项旧 profile 测试，单列，不当作候选证据）
  - **GUI/真实 HTTP/真实浏览器：未执行**。

## 3. Q01–Q12 独立结果

完整断言与原始输出见各套件 JSON/stdout（§11）。下表的“关键证据”均为本次实跑。

| Q | 判定 | 关键证据（摘要） |
|---|---|---|
| **Q01 候选身份** | PASS | 直导 `D:\…\plugin\dsh-agent-team\src\index.js`，sha256 `5970ed50…a842a`（= manifest）；`DSH_PROFILE_DIR` 虽被 DSH 进程设置，但入口 URL 明确为 workspace，非 profile；仅 Schemastery 被 QA stub（`schema-stub.mjs`，sha256 `2e0bb063…`）替换；新入口真实执行、无 skip |
| **Q02 只读/身份** | PASS | qa-raw/qa-conflict 双组；未知字段/null/缺失/中文/CRLF/管道/空白原值逐项保留；review_history 重复顺序、depends_on/acceptance 数组序、events tail 100/total null、manual 7 值、goal 双源（equivalent 与 GOAL_CONFLICT 两种）均直接断言；坏邻组只报 `projects/broken-group` 且不清空健康组；save/preview/freeze/validate/confirm/cancel/export/request-get 全套后 **9 个业务文件 SHA256 前后全等**（锁文件除外，按合同不算业务写）；复制库被识别为 `identity_conflict`，restore/move 均 409 需人工；未从 assignee 造宿主 ID |
| **Q03 真跨进程 CAS** | PASS | 两独立 Python PID `568808`/`593256`，时钟 barrier 同一 ms 起跑（t0 相同）；同 expectedRevision、不同 requestId 保存：**恰 1 成功、1 个 409 REVISION_CONFLICT**；revision 只 +1、draft_versions 只 +1、requests 只 +1；第三 Python 进程（独立 sqlite 连接）回读 revision=2、payload/hash 一致；integrity ok、FK 空 |
| **Q04 幂等/旧修订** | PASS | 同 ID 同体 → `replayed=true`、revision 不变；同 ID 异体 → 409 `REQUEST_ID_CONFLICT` 且不落盘；旧 revision → 409 且返回 currentRevision、原输入保留；COMMIT 后响应丢失（外部 kill）→ `p0-request-get` 原 ID 取回 rev=4，重试同 ID 仍 replay；新 ID 旧 revision 409。确认：同 ID 重试 replay，新 ID 同 revision/hash 仅 1 条 confirmation（before=after=1），同 ID 不同意图 409 |
| **Q05 崩溃恢复** | PASS | BEGIN 后 / 写未 COMMIT / COMMIT 后三处外部 kill（PID 595020/595096/579860，signal SIGKILL）；三处重开 integrity=ok、FK=[]；前两处 request 404、revision 不变、版本/requests 行数不变；COMMIT 后原 ID 查得恰一次结果且只 +1 版本；三处之后正常写均成功（OS/SQLite 释放锁），未手删 journal、未重建库 |
| **Q06 损坏/写失败** | PASS | 坏库 → 503 `STORAGE_CORRUPT` 且文件字节不变、不自动重建；`user_version=2` → 503 `SCHEMA_UNSUPPORTED` 且版本/数据保留；跨进程持 `BEGIN IMMEDIATE` → 写方等 ~5.6s 后 503 `STORAGE_BUSY`（retryable），无部分写，释放后原 requestId 重试成功；注入 FULL/IOERR → 503 `STORAGE_UNAVAILABLE`、revision/版本/requests 均不变；提交后回读失败 → 503 `STORAGE_RESULT_UNKNOWN`，原 requestId 可恢复且数据已提交；**真实磁盘满/真实 ACL：not-run**（只读文件属性实验返回 503 且数据完整，标注为模拟 IO 拒绝，不冒称磁盘满/ACL） |
| **Q07 14 入口/完整任务数组** | PASS | 14 入口分别取不同值（slug/goal/scope/exclusions/priority/knowledgeVersionIds/expectedDeliverables/acceptance/constraints/teamVersionIds/Task title/dependency/candidate/Task acceptance）逐值相等；4 任务 DAG（row-d 汇聚 row-a/b/c）顺序与依赖数组原序保留；description/roleKey/teamRefId/requiredDeliverables/reviewer/expectedModel/baselineBackgroundRefIds/背景 gaps 全存；服务端 PreviewPayload 与 payload 深度相等、canonicalJson 跨实现一致、payloadHash 可复算、resolvedReferences 按 refId 排序、sourceGuards 6 键完整；**新 store 实例重启**后 draft/export/preview 全字段复原；确认快照 = 完整 preview |
| **Q08 快照/校验** | PASS | JS 独立实现 / 候选 `canonicalize` / Python 候选 `canonical` 对 9 组金样（emoji/CRLF/管道/引号/反斜杠/空白/嵌套/astral 键）**逐字节相等**且 digest 一致；float/超安全整数/undefined/类实例被拒（Python 也拒 float）；确认后 `confirmation.payloadHash=sha256(canonicalJson)`、canonicalJson 与 previewPayload 逐字节可复算、referenceSummaries 2 条含 contentHash/sourceHash；同 payload 重存 revision+1、planRevision 不变、确认保留；5 类关键字段变更均 planRevision+1、撤效但历史保留旧 confirmation 全对象与 invalidated 事件；旧 hash/旧 planRevision 409 `CONFIRMATION_STALE`、旧 revision 409 `REVISION_CONFLICT`（带 currentRevision）；空交付/空标准/自环/悬空/同人兼任审核均 validate false + confirm 400；非法 priority 在 save 即 400；源 guard 变化 validate/confirm 均 409 `SOURCE_CHANGED`、draft stale |
| **Q09 实际 actor 门** | PASS | 生产 index/`createP0Api` 无 confirmAuthority：capabilities `confirm=false/execute=false/modelActual=unknown`，freeze 与 plan-confirm 均 **503 CONFIRM_AUTHORITY_UNAVAILABLE**（含重试）；客户端伪造 `_authority` 被 400 UNKNOWN_FIELD，直接注入 store 也被剥离后 503；authority 返回非法 actor（kind=unknown）→ 503；p0-read 声明 `confirmCapability.available=false`。**fixture authority 成功是独立测试层**：freeze/confirm 200、`confirmationScope=local-plan-only`、`executionState=not-executed`、actor=qa-fixture-human；随后生产实例仍 503，fixture 未替换生产 resolver |
| **Q10 零控制** | PASS | 经真实 workspace index 路由驱动 read/bind/draft-save/get/reference-preview/freeze(失败+重试)/validate/confirm(失败+重试)/cancel/request-get(404+成功)/export + 未知 p0 动作 + 坏 JSON；共 26 项断言；对 `sessions.get/ensureSession/selectModel/create`、`subagents.prompt/startActivation/interrupt/interruptByParent/send/listDescendants`、`agents.get`、`llm.resolveCallConfig`、`sessionController.modelCatalog`、`sessionProjections.stateOf` 全部 throw+计数陷阱：**控制调用 = 0**；upstream 业务源字节由 Q02 证明，不误伤显式 MODEL 模拟 |
| **Q11 包/三 Python/bundle** | PASS | 最终包 150043 B/sha256 `7BA63D57…`；`tar -tzf` 23 项全在 `package/`，排除项 0 命中；隔离解包 23/23 与 manifest **及插件工作树逐字节相同**；三 Python 同目录、静态 import/`new URL('./*.py')` 全可解析（外部仅 schemastery；react 由 bundle wrapper 注入）；`node --check` 15/15；包内 Python 内存 compile 3/3 且解包/源树均无新 `.pyc`；`lib/client.js` 与 `src/client.js` 按 build 规则**逐字节重建相等**（182440 B，factory 1 次，未运行 build）；包内 adapter 独立 import 出正确五段 prompt/canonical；**直接调用包内 p0-store.py 完成 read → SQLite 草稿写读**；无 DB 时只读烟测通过且不创建库目录 |
| **Q12 基线/回退** | PASS | baseline-plugin **34 文件**全清单/hash；`lib/client.js == wrapper(src/client.js)`；其 `dsh-agent-team-0.5.1.tgz` 解包 14/14 与基线树逐字节相同（证明基线是既有 0.5.1 包而非拼装目录）；隔离副本恢复 34/34 与基线相同；用恢复后的基线 index（QA stub）实测 capabilities **无 `p0-contract-v1`**、`p0` 字段不存在、`p0-read` 落旧“不支持的操作” 400、控制 0 调用 → R0 关闭入口生效；R0 演练期间活动新库 SHA256、业务原字节、导出业务字段/payloadHash/确认历史/确认 canonicalJson 全不变；`Connection.backup` 备份 176128 B，重开 integrity ok/FK 空/user_version=1，counts（bindings1/identities5/refs2/drafts1/versions5/confirmations1/events1/requests6）、revision/hash、confirmation canonical sha 与源一致；备份覆盖到隔离副本后 raw 重开一致；未用裸拷贝冒充一致备份，未覆盖活动旧账本 |
| **MODEL 证据** | PASS | 见 §5：26/26 独立断言 + 4 文件 51/51；explicit-only 六类拒绝、默认 disabled、allowlist 交集、route/effort 不可绕过、prompt 五段与独立 canonical 字节一致、`hostRequestModel=null`/`verificationStatus=unavailable`/`supplierExecution=unknown`、unknown 同 ID 恢复不重建不重投、前端 modelApi 仅走 `/api/agent-team/model-dispatch`（legacy 管理面仍在但不在 model 路径）、`lib==wrapper(src)` |

## 4. 候选测试执行（产品套件只作为一层，不等同独立探针）

| 命令（cwd=`plugin/dsh-agent-team`） | exit | tests | pass | fail | skip | 日志 |
|---|---|---|---|---|---|---|
| `node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js test/p0-api.test.js test/p0-host.test.js` | 0 | 16 | 16 | 0 | 0 | [qa-001-tests-p0-5files-utf8.txt](../artifacts/qa-001-tests-p0-5files-utf8.txt) |
| `node --test test/model-dispatch.test.js test/model-dispatch-store.test.js test/model-dispatch-api.test.js test/model-client.test.js` | 0 | 51 | 51 | 0 | 0 | [qa-001-tests-model-4files-utf8.txt](../artifacts/qa-001-tests-model-4files-utf8.txt) |
| `node --test test/*.test.js` | 0 | 97 | 97 | 0 | 0 | [qa-001-tests-full-suite-utf8.txt](../artifacts/qa-001-tests-full-suite-utf8.txt) |

- 环境变量 `TEAM_TEST_PYTHON` 指向 bundled Python；`PYTHONDONTWRITEBYTECODE=1`。
- **skip 归因**：本机 `DSH_PROFILE_DIR` 已被 DSH 进程设置，因此 `test/host.test.js` 走的是 **profile 旧入口**分支（导入 `…\profiles\web\node_modules\dsh-agent-team\src\index.js`），其 4 项“installed host”测试通过；该文件在无变量时才注册 skip 占位，故全量统计 skipped=0。**这 1 个文件属旧 profile smoke（L4），不是候选入口证据**，候选入口仅由 Q01/Q10 与 p0 五文件（含 p0-host）证明。全量 97 = 96 候选/workspace 类 + 1 旧 profile 测试。
- p0 五文件、model 四文件、全量套件均未出现 fail/cancel/skip；未用测试总数替代覆盖结论。

## 5. 模型证据（四层分开，未调用真实 Host）

| 层 | 结果 |
|---|---|
| ① 候选实现独审 | 26/26：默认 `enabled=false`→catalog unavailable/DISABLED、resolve 503；`validateChoice` 对 inherit/空 choice/未知键/缺 model/空 provider/非字符串 effort 六类一律 400 CHOICE_REQUIRED；allowlist 交集仅 1 条；未允许 route/effort → 403；`resolveCallConfig` 返回不一致 route → 403；dispatch 必须再经 resolveSelection 且 canonical 不得变 |
| ② 提示词/规范化 | 五段模板 + 结尾 LF；独立 canonical 重建的 `{{taskSource}}` 与实现 `promptText` 逐字节一致、无占位残留；`promptHash`/`taskVersionToken` 独立 sha256 复算一致；`templateVersion=cli-worker-v1` |
| ③ 真实运行创建接收 | `runtimeDispatchAccepted=not-run`。仅用隔离临时 store + 假 `startActivation` 记录 1 次模拟激活；unknown 后代关闭重开：同 previewId 用**新 requestId** 仍恢复**同一 dispatchId/childId**，无重建；API confirm 在 unknown 上恢复原 dispatch 且 **activationCalls 仍为 1**（不重投）；status 三态 `hostRequestModel=null, verificationStatus=unavailable, supplierExecution=unknown` |
| ④ 实际模型/供应商 | `actualModel=unknown`、`supplierExecution=unknown`；未创建真实宿主/子会话、未发付费或业务探针；路由 `qwen-token-plan-cn/deepseek-v4.1-flash high` 仅为按指令的请求声明，不作为供应方证据 |

补充：`src/client.js`/`lib/client.js` 的 hash 与 R3 锚一致（4903FB25/B3651A08），bundle 与源变换逐字节一致；前端模型请求仅经 `modelApi` → `/api/agent-team/model-dispatch`，该函数体内无 `agent-message/agent-interrupt/management-dispatch/selectModel/ensureSession/interruptByParent`（legacy 管理 UI 仍存在于文件其他位置，属保留面，不在模型路径）。

## 6. 候选包与产物层

- 最终候选：`artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz`，**150043 B / sha256 `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`**（与 INTEGRATE 一致）。
- 作废首包：`artifacts/release/dsh-agent-team-0.5.1.tgz`，146792 B / `F04EA697…`；两包不同，后者未参与任何解包/烟测。
- 23 成员：`LICENSE, README.md, cordis.patch.yml, lib/client.js, package.json, src/*.js(15), src/bridge.py, src/p0-read.py, src/p0-store.py`；test/node_modules/projects/reports/artifacts/mjs/scripts/**pycache**/pyc/tgz 全 0 命中。
- 解包副本由 QA 独占目录生成；未触碰作者解包目录；包内文件与工作树 23/23 字节相同；包内 Python 3/3 内存 compile。
- **未运行** `npm pack`/`build`/`prepack`；bundle 用 build.mjs 同规则在内存重建比对；未安装 tarball、未部署、未起 server、未改 DSH archive。

## 7. 失败调查与 QA 侧缺陷（无产品缺陷判定）

所有非零/失败均先调查、保留原输出再修探针；下列均为 **QA 探针自身缺陷**，不是产品失败，产品源码未因此变动：

1. `qa-support.mjs` 相对路径少一级 → `ERR_MODULE_NOT_FOUND`；修正为 `../../../plugin/...`。
2. fixture `tasks.json` 缺 `summary` 等 tracker 必填字段 → 产品按设计报 `SOURCE_INVALID`；补齐必填、把“缺失字段”实验改到可选字段（`created_at`）上，产品行为本身保留为 Q02 断言。
3. 坏邻组在 bind 前创建导致 `bind` 409 `SOURCE_CHANGED`；改为 bind 后再造坏组，并把“坏组阻断 bind/confirm（SOURCE_INVALID）”作为产品保守门的事实记录（Q02 中验证健康组不被清空）。
4. Q02 confirm 阶段坏组导致 `SOURCE_INVALID`；按真实语义把坏组隔离实验移出确认链，确认链在无错误来源下执行。
5. Q04/Q05 把 `replayed/currentRevision` 误读为 `data.*`；实际在响应顶层，修正断言（产品结构正确）。
6. `p0-request-get` 误带 `draftId` → 400 `UNKNOWN_FIELD`；改为按合同字段调用（产品严格字段校验正确）。
7. Q07 用 `JSON.stringify` 比较解析后对象，受键序影响 → 改 `isDeepStrictEqual`/canonical；Q07 改用独立无坏组 fixture。
8. Q08 先把方案“还原”为原始 plan 再测旧 hash，导致旧 hash 恰等于当前 hash（产品正确返回成功）；调整顺序在“变更后”再测 stale。
9. Q11/Q12 大小写/观测时间比较：sha 统一 `toUpperCase()`；export 含 `observedAt` 每次采样不同，改为比较业务字段/确认 hash 并验证 `sha256(content)`。
10. 更高 schema 用候选 `connect()` 会按设计拒绝 → 改用独立 raw sqlite 只读检查（不绕过产品，仅读取证）。

产品层观察（非缺陷，建议 Reviewer 知悉）：当配置 root 内存在**任一**坏项目组时，`p0-read` 返回 `partial=true` 但 `p0-bind` 与 `p0-confirm` 的 validation 会追加 `SOURCE_INVALID` 并阻断——这是“来源不完整即保守失败”的设计，健康组数据不被清空；Q02 已验证该语义。

## 8. 残余风险与非阻断项

- 上游 **F1–F4** 照原样携带（不返修、不重打）：
  - F1 `integration-release-checklist.md` 引用不存在的 `integration-r3-freeze-check.json`（结论可用 `.mjs` 复算，已由 INTEGRATE Reviewer 复现）；
  - F2 “37/37”是写入前快照；最终树 35/37 + 2 授权写域；
  - F3 证据日志 `unauthorized_changed=undefined` 打印瑕疵（权威 JSON 为 `[]`）；
  - F4 README 称 p0.sqlite3“只读打开”，真实 `connect(db, write=False)` 用 `mode=rw`（逻辑上只执行 SELECT，但非物理只读）。
- MODEL-003 R1 的 P3 残余：accepted 后确认按钮仍可点（服务端幂等、零二次创建）；任务解析自动替换时横幅消失（记录保留）；横幅文案强于实现——均为非阻断，未在本轮扩大验证。
- schema1 只读拒迁、accepted 持续占用（同任务不可重派）、完整业务正文可能含用户原文，属已披露限制。
- 全量套件中的 **1 个旧 profile host 测试**只证明既有安装 profile smoke；不等于候选已加载或 GUI 通过。
- 证据环境继承 `DSH_PROFILE_DIR`：Q01 已显式证明候选入口未被 profile 替换；但 Reviewer 复跑 Q01 时应注意该变量存在属正常环境事实。
- **并发外部写**：`reports/model-selection-resumed-project-command.md` 在本次 QA 期间（16:31:19）被**另一会话（根）**修改；不在 QA 写域，QA 未写入；不影响候选源码/包/账本。
- 基线 provenance：`baseline-plugin/` 为 Commander 转交副本，非 QA 独立采集；本次以其 34 文件清单 + 内部 bundle 一致性 + 0.5.1 tgz 14/14 逐字节匹配作为一致性证据，未伪称“原始字节从未变”。
- Q03 barrier 为两子进程“同一 wall-clock ms + 文件 ready 汇合”；真实调度仍可能有微秒差，但两进程各自持有独立 SQLite 连接、CAS 结果由数据库串行化产生，不是同进程并发。
- Q05 kill 使用 `TerminateProcess`（Windows 硬终止）；未覆盖断电/内核崩溃/磁盘固件故障。
- Q06 真实磁盘满/管理员 ACL 拒绝未做：FULL/IOERR 为**进程内注入**、只读属性为**文件属性模拟**，均已在证据中标注模拟，不冒称真实磁盘/ACL。
- 未验证：真实 owner/非 owner、真实 Host Schema、真实 HTTP、子会话创建/接收、供应商实际执行、计费、安装/部署/回滚到安装目录、真实 GUI 浏览器（DOM/键盘/宽度/截图）。

## 9. not-run 清单（不得在总结中升级）

| 项 | 状态 |
|---|---|
| 真实 GUI / 浏览器 DOM / 键盘 / 320-680-950 宽度 | not-run（无浏览器自动化工具；未打开 `http://127.0.0.1:43129` 作验证） |
| 真实 HTTP 端到端（真实宿主 connection） | not-run（仅内存 Request + 真实 p0 路由/存储） |
| 真实 Host Schema / Schemastery 解析 | not-run（仅 test-only stub 标记） |
| 安装 tarball / Plugin Manager installBundle / 部署 / 起 server | not-run |
| 真实 owner/子会话创建、真实模型执行、付费/业务探针 | not-run；actualModel/supplierExecution = unknown |
| 真实磁盘满、真实 ACL 拒绝、断电/硬件崩溃 | not-run（模拟项已标注） |
| `npm install/ci`、`npm pack`、`node scripts/build.mjs`、prepack | 未运行 |

## 10. 批准范围建议

**建议：对“候选源码 + 候选包 + Q01–Q12 回归证据”作有限交付批准**，范围仅限：

1. workspace 候选源码的 P0 合同/存储/API/host 隔离/模型分派候选实现（L1–L2）；
2. `r2-readme-repack/dsh-agent-team-0.5.1.tgz` 作为**唯一候选包**（150043 B/`7BA63D57…`），可复现、内容与工作树一致、三 Python 随包；
3. 并发 CAS/幂等/崩溃/坏库/IO 失败/权威未知禁确认/零控制/基线副本 R0/Connection.backup 的本次证据。

**不批准/不表述为**：完整 P0 产品验收、GUI 全绿、已安装/已部署、真实 HTTP/Host Schema、真实模型执行或供应商能力已证明、生产人工确认闭环、真实磁盘/ACL 故障已覆盖。

下一步：由根创建**不同于本会话**的独立 Reviewer，独占 `reports/qa-001-review.md`，至少独立复跑 Q01、Q03、Q04、Q05、Q08、Q09、Q10、Q11、Q12 并逐字节核 Q02/Q07 清单与包 hash；本会话不自批、不 `finish-project`、不启动真实 GUI。

## 11. 证据索引

汇总（含每个文件的 bytes/sha256、套件 pass/fail、测试命令/exit/counts、探针脚本清单、环境与边界）：[qa-001-summary.json](../artifacts/qa-001-summary.json)。

| 文件 | 内容 |
|---|---|
| [qa-001-env.json](../artifacts/qa-001-env.json) / [-stdout](../artifacts/qa-001-env-stdout.txt) | 身份、解释器、时区、产品 66 文件 manifest、23 锚/mtime、账本快照、两包 hash |
| [qa-001-q01-q10.json](../artifacts/qa-001-q01-q10.json) / [-stdout](../artifacts/qa-001-q01-q10-stdout.txt) | Q01 入口直导 + Q10 全动作零控制（26 项） |
| [qa-001-q02-q07-q09.json](../artifacts/qa-001-q02-q07-q09.json) / [-stdout](../artifacts/qa-001-q02-q07-q09-stdout.txt) | Q02 原值/字节不变/身份；Q07 14 入口/4 任务/重启；Q09 权威门（61 项） |
| [qa-001-q03-q06.json](../artifacts/qa-001-q03-q06.json) / [-stdout](../artifacts/qa-001-q03-q06-stdout.txt) | Q03 跨进程 CAS、Q04 幂等、Q05 三处 kill、Q06 故障（43 项，含 PID/信号） |
| [qa-001-q08.json](../artifacts/qa-001-q08.json) / [-stdout](../artifacts/qa-001-q08-stdout.txt) | Q08 canonical 跨语言、确认快照/修订/失效/拒绝（31 项） |
| [qa-001-q11.json](../artifacts/qa-001-q11.json) / [-stdout](../artifacts/qa-001-q11-stdout.txt) | Q11 包身份/23 文件/解包/直跑包内 Python/SQLite/bundle（28 项） |
| [qa-001-q12.json](../artifacts/qa-001-q12.json) / [-stdout](../artifacts/qa-001-q12-stdout.txt) | Q12 基线 34/tgz 14/R0/Connection.backup（17 项） |
| [qa-001-model.json](../artifacts/qa-001-model.json) / [-stdout](../artifacts/qa-001-model-stdout.txt) | 模型候选/提示词/unknown 恢复/三态/前端隔离（26 项） |
| [qa-001-tests-p0-5files-utf8.txt](../artifacts/qa-001-tests-p0-5files-utf8.txt) | p0 五文件原始测试输出（16/16，exit 0） |
| [qa-001-tests-model-4files-utf8.txt](../artifacts/qa-001-tests-model-4files-utf8.txt) | model 四文件原始输出（51/51，exit 0） |
| [qa-001-tests-full-suite-utf8.txt](../artifacts/qa-001-tests-full-suite-utf8.txt) | 全量原始输出（97/97，exit 0，含旧 profile 1 项） |
| [qa-001-probe-syntax.txt](../artifacts/qa-001-probe-syntax.txt) | 全部 QA 脚本 `node --check`/Python 内存 compile（BAD=0） |
| [qa-001-summary-stdout.txt](../artifacts/qa-001-summary-stdout.txt) | 汇总生成命令与结果 |

## 12. CLI 提交与回读

提交（实际执行一次，exit 0）：

````text
.\team.cmd complete-task workbench-p0 QA-001 --summary "<§0 摘要>" --artifact reports/qa-001-integration-report.md --artifact artifacts/qa-001-summary.json --artifact artifacts/qa-001-env.json --artifact artifacts/qa-001-q01-q10.json --artifact artifacts/qa-001-q02-q07-q09.json --artifact artifacts/qa-001-q03-q06.json --artifact artifacts/qa-001-q08.json --artifact artifacts/qa-001-q11.json --artifact artifacts/qa-001-q12.json --artifact artifacts/qa-001-model.json --artifact artifacts/qa-001-tests-p0-5files-utf8.txt --artifact artifacts/qa-001-tests-model-4files-utf8.txt --artifact artifacts/qa-001-tests-full-suite-utf8.txt --needs-review
````

→ 输出「任务 QA-001 已提交，等待审核」，exit 0。

只读回读（tasks.json + events.jsonl + status，16:46:20）：

- QA-001.status=review；assignee=QA-001-test-engineer-21c9d69a-05d4-45e1-a765-350a1ac1ed81（真实会话，未手改账本）；review=null、review_history=[]（进入 review 而不是自批）。
- artifacts 13 项与本次实际存在文件一致（报告 + summary/env + 7 套件 JSON + 3 测试原始日志）；updated_at=2026-11-20T16:46:20+08:00。
- events.jsonl 末两条：task.started QA-001 @16:26:36（我的 start-task）、task.submitted QA-001 @16:46:20（本次提交）；未产生 review 事件。
- .\team.cmd status workbench-p0：89% (8/9)，completed:8 | review:1，QA-001 为唯一 review。
- reports/qa-001-review.md 不存在（Reviewer 独占路径未被本会话写入）。

**本提交的含义与限制**：仅提交候选源码/候选包/本次 Q01–Q12 证据供独立复核；不代表 P0 完整验收、GUI/HTTP/Schema/部署/真实模型已验收。未 finish-project、未自批、未启动真实 GUI。
