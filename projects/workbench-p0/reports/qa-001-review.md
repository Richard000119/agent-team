# QA-001 独立审查报告（独立集成与 P0 回归验证）

- 审查人真实会话：`DSH_SESSION_ID=12b8b8c9-89d7-47fa-abe1-92c338e81465`（本会话 env 实读）。
- 账本标签（本次 `review-task` 实际使用）：`QA-001-reviewer-12b8b8c9-89d7-47fa-abe1-92c338e81465`。与 QA 作者会话 `21c9d69a-…`、与 assignee 标签、与根 `session-a69e4ca1-…` 均不同；非实现/集成作者，未代为实现或自批。
- 路由：按根指令声明 `qwen-token-plan-cn/deepseek-v4.1-flash`、effort=high；**未回读 request/header**，这是请求值声明而非供应商执行证据。未切模型、无 fallback、未创建子 Agent。
- 审查对象：`workbench-p0 / QA-001` 提交（assignee `QA-001-test-engineer-21c9d69a-05d4-45e1-a765-350a1ac1ed81`，账本 `status=review`、`review=null`、`review_history=[]`）。
- 输入冻结：R3 交付态 `artifacts/model-dispatch-frontend-r3-hashes.json`（37 行）；INTEGRATE-001 独立 APPROVE @16:24:07；候选包 `artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz`。
- 审查时间：2026-11-20（Asia/Shanghai；精确时刻以本文件 mtime 与 CLI 事件为准）。
- **裁决：APPROVE（仅限候选源码 + 唯一候选包 + 本次 Q01–Q12/模型证据；不等于安装/GUI/HTTP/Host Schema/部署/真实 owner/真实模型执行验收）。**

## 0. 结论摘要

| 项 | 我的独立结果 |
|---|---|
| 独立探针 | 我自写 **7 个探针套件、207 项断言，207 PASS / 0 FAIL**（不复用作者 qa-fixtures 脚本，仅读其脚本与证据） |
| 候选身份 Q01 | PASS：直导 `plugin\dsh-agent-team\src\index.js`，15123 B / `5970ed50…a842a`（=env/manifest），非 profile 入口；仅 `@deepseek-ai/schemastery` 被**我自己的** stub 替换 |
| 真跨进程 CAS Q03 | PASS：两个独立 Python OS 进程（PID 608748/608272）各自 sqlite 连接，同一 wall-clock ms barrier；**恰 1 成功 + 1 个 409 REVISION_CONFLICT**；revision 1→2、draft_versions +1、requests +1；第三方 Python 进程回读一致 |
| 崩溃 Q04/Q05 | PASS：外部 `SIGKILL`（signal 实测 SIGKILL，非进程内抛错）在 BEGIN 后 / 写未 COMMIT / COMMIT 后三处；前三检查 integrity=ok、FK=[]；前两处 request 404 且 revision/版本/requests 不变；COMMIT 后原 requestId 恰好一次恢复；三处后下一次写均成功 |
| 快照 Q08 | PASS：我的独立 canonical 编码器 / 候选 JS / 候选 Python 三方对 9 组金样（emoji/CRLF/管道/引号/反斜杠/空白/嵌套/astral 键/控制符）逐字节相等且 digest 一致；`confirmation.payloadHash = sha256(canonicalJson)`，快照=完整 preview；planRevision +1/失效/历史保留；旧 hash/旧 planRevision 409、旧 revision 409 带 currentRevision；空交付/空标准/自环/悬空/同人兼任审核均拒绝；源 guard 变化 validate/confirm 409 且 draft stale |
| 权威门 Q09 | PASS：生产 `createP0Api` 无 confirmAuthority → `confirm=false`，freeze/confirm 恒 **503 CONFIRM_AUTHORITY_UNAVAILABLE**（含重试）；请求体伪造 `_authority` 400 UNKNOWN_FIELD；直接注入 store 亦被剥离后 503；非法 actor 503；fixture authority 成功仅测试层，随后生产仍 503 |
| 零控制 Q10 | PASS：经真实 workspace index 路由驱动 read/bind/save/get/preview/freeze(失败+重试)/validate/confirm(失败+重试)/cancel/request-get(404+成功)/export + 未知 p0 动作 + 坏 JSON；对 sessions/subagents/agents/llm/sessionController/sessionProjections 全 throw+计数：**控制调用 = 0** |
| 包 Q11 | PASS：150043 B / `7BA63D57…BC4`；旧包 146792 / `F04EA697…` 未混用；`tar -tzf` **23 项全在 `package/`**、排除项 0；我独占解包 23/23 与 manifest **及工作树逐字节相同**；三 Python 同目录；`node --check` 15/15；Python 内存 compile 3/3 且零新 `.pyc`；bundle 按 build 规则逐字节重建相等；包内 p0-store.js 直连包内 Python 完成 read→SQLite 草稿写读；无库只读烟测不建目录 |
| 基线/备份 Q12 | PASS：baseline **34 文件**，内嵌 0.5.1 tgz 14/14 与树逐字节相同；隔离副本恢复 34/34；R0 入口关闭（无 `p0-contract-v1`、`p0` 字段、p0 路径落旧「不支持的操作」）；演练期间活动新库 SHA256、9 业务文件、导出业务字段/payloadHash/确认历史全不变；`Connection.backup` 176128 B，重开 integrity=ok/FK=[]/user_version=1，counts/revision/确认 canonicalSha 与源一致 |
| 产品测试 | 亲跑 p0 五文件 **16/16**、model 四文件 **51/51**、全量 `test/*.test.js` **97/97**；均 exit 0、fail 0、skip 0。旧 profile `test/host.test.js` 单跑 **5/5**（L4）。 |
| 保护面 | 插件 **57 个非 tgz 文件**审查前后 0 changed/0 added/0 removed；env 66 项产品 manifest 0 drift；作者 20 个证据文件与 `qa-001-summary.json` 记录 hash **全部未变**；最终包 hash 未变 |
| 结论 | 候选范围证据完整；唯一发现为**报告层计数瑕疵**（见 §7 F-QA-1，非阻断）；无硬不变量失败、无必需证据缺失。 |

## 1. 我实际做了什么（独立、可复现）

写域严格限于：
- 报告：`reports/qa-001-review.md`（本文件）；
- 证据：`artifacts/qa-001-review-*`；
- 探针：`qa-fixtures/reviewer-12b8b8c9/qa-001-review-rv-*`；
- 隔离 fixture：`qa-fixtures/reviewer-12b8b8c9/tmp/**`。

未修改产品 `src/lib/test/scripts/package.json/README/patch`、未覆盖作者 fixture/证据/上游报告/账本原始文件、未 `install/ci/pack/build/prepack/部署/server/改 archive`、未发真实模型/付费探针、未调用真实 host 创建或控制会话。

### 1.1 探针真伪判定（先辨探针，不照 summary 点绿）

| 关注点 | 我的判定依据 |
|---|---|
| 是否真正加载候选 | 我的 support 直接 `import .../plugin/dsh-agent-team/src/p0-store.js`、`p0-api.js`、`p0-contract.js`；Q01 以 `registerHooks` 只替换 `@deepseek-ai/schemastery`（工作树确无 `node_modules`，`require.resolve` 报 MISSING），入口 URL 经断言为 workspace `src/index.js`，非 `profiles`。Q11 另以 `pathToFileURL` 直导**解包后**的包内模块。 |
| 是否真多进程 | Q03 由 `spawn` 启动两个独立 `python.exe`，内层 `os.getpid()` 与父观察 PID 一致（608748/608272），且 barrier 为文件 ready + 同一 wall-clock 毫秒自旋；CAS 结果由两个独立 sqlite 连接产生，第三方 Python 进程再开只读连接回读。 |
| 是否真 kill | Q04/Q05 由 helper 在隔离副本内 monkeypatch `beginMutation/commitMutation/read_result` 仅用于定位相位并 `MARKER`，父进程在收到 marker 后 `child.kill('SIGKILL')`；退出记录为 `code=null, signal=SIGKILL`。这是**外部终止**，不是进程内 throw/return。 |
| 是否偷换旧 profile | Q01 显式断言入口路径，且 `DSH_PROFILE_DIR` 存在属正常环境事实；候选证据来自 workspace index（Q01/Q10）与 workspace/packaged 模块（Q03–Q08、Q11、Q12）。旧 profile 仅 `test/host.test.js`，我单列 L4，不作候选证据。 |

### 1.2 我亲跑的命令与退出码

| 命令（cwd=`plugin/dsh-agent-team`，`TEAM_TEST_PYTHON`=bundled Python，`PYTHONDONTWRITEBYTECODE=1`） | exit | tests | pass | fail | skip |
|---|---|---|---|---|---|
| `node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js test/p0-api.test.js test/p0-host.test.js` | 0 | 16 | 16 | 0 | 0 |
| `node --test test/model-dispatch.test.js test/model-dispatch-store.test.js test/model-dispatch-api.test.js test/model-client.test.js` | 0 | 51 | 51 | 0 | 0 |
| `node --test test/*.test.js` | 0 | 97 | 97 | 0 | 0 |
| `node --test test/host.test.js`（旧 profile，L4，单独跑） | 0 | 5 | 5 | 0 | 0 |

解释器：Node `v24.17.0`；DSH bundled Python `3.12.14` / SQLite `3.53.1`。

## 2. Q01–Q12 独立核对结果

我的 207 项断言分布：Q01/Q09/Q10 40、Q02/Q07 44、Q03/Q04/Q05 33、Q08 32、Q11 25、Q12 17、postcheck 16。

| Q | 我的复核要点 | 结果 |
|---|---|---|
| Q01 候选身份 | 入口 `src/index.js` 15123 B / `5970ED50…A842A`；非 profile；仅 Schemastery stub；GET capabilities 含 `p0-contract-v1`，`confirm=false/execute=false/modelActual=unknown`；version 0.5.1 | PASS |
| Q02 只读/身份/原值 | 未知字段/顶层扩展/null 与缺失/中文/CRLF/管道/空白、`review_history` 重复序、`depends_on`/`acceptance` 数组序逐值；events tail 100 且 total=null；manual 7 值逐值；goal 双源 equivalent 与 GOAL_CONFLICT 两态；坏邻组仅报 `projects/broken-group` 且不清健康组；复制库 `identity_conflict`；**9 个业务文件 SHA256 前后全等（diff=[]）**；未从 assignee 造宿主 ID | PASS |
| Q03 真跨进程 CAS | 见 §1.1；恰 1 成功 + 1×409；revision 只 +1、版本 +1、requests +1；第三方回读 revision=2、payloadHash 一致；integrity=ok、FK=[] | PASS |
| Q04 幂等/旧修订 | 同 ID 同体 `replayed=true` 且版本不变；同 ID 异体 409 且不落盘；旧 revision 409 返回 currentRevision 且保输入；COMMIT 后外部 kill → 原 ID 取回 rev=4 且重试 replay；新 ID 旧 revision 409；confirm 同 ID replay、新 ID 同 revision/hash 仅 1 条、同 ID 不同意图 409 | PASS |
| Q05 崩溃 | 三处真 SIGKILL；三处 integrity=ok/FK=[]；前两处 request 404、revision/版本/requests 不变；COMMIT 后原 ID 恰一次且只 +1；三处后正常写成功（未手删 journal、未重建库） | PASS |
| Q06 损坏/写失败 | **我未重跑**（根要求最小集之外）；实读作者脚本与证据：坏库 503 STORAGE_CORRUPT 且字节不变、高 schema 503 且保留、跨进程 BEGIN IMMEDIATE busy 503 retryable、FULL/IOERR 由 `monkeypatch commitMutation` **进程内注入** 503、提交后回读失败 503 且原 ID 可恢复、只读属性实验标注为文件属性模拟。**真实磁盘满/管理员 ACL = not-run，作者未冒称** | 证据审查通过（未重跑） |
| Q07 全字段/完整任务数组 | 14 入口分别取值并逐值相等；4 任务 DAG（row-d 汇聚 a/b/c）顺序与依赖数组原序保留；description/roleKey/requiredDeliverables/reviewer/expectedModel/baselineBackgroundRefIds/背景 gaps 全存；服务端 PreviewPayload 与 payload 深等、我的 canonical 可复算 payloadHash；refs 按 refId 排序；sourceGuards 6 键；**新 store 实例重启**后 draft/export/preview 全字段复原；确认快照=完整 preview | PASS |
| Q08 快照/校验 | 见 §0；canonical 三方逐字节；float/超安全整数/undefined/类实例被拒（Python 亦拒 float）；同 payload revision+1 而 planRevision 不变、确认保留；5 类关键字段变更均 planRevision+1 且失效保留历史；旧 hash/旧 planRevision/旧 revision 分别 409；重确认新快照、取消保留历史；5 类非法计划 validate=false + confirm 400；非法 priority 在 save 400；源 guard 变化 validate/confirm 409 且 stale | PASS |
| Q09 实际 actor 门 | 生产 `confirm=false`，freeze/confirm 503（含重试）；请求体 `_authority` 400；store 注入被剥离后 503；actor.kind=unknown 503；p0-read `confirmCapability.available=false`；fixture authority 200（`local-plan-only`/`not-executed`/`rv-fixture-human`）后生产仍 503 | PASS |
| Q10 零控制 | 26 项动作/失败/重试经真实 index 路由；控制 spy **0 调用**；未知 p0 动作 400 不落旧控制；坏 JSON 400；伪造 authority 400 | PASS |
| Q11 包/三 Python/bundle | 见 §0；解包 23/23 与 manifest 及工作树逐字节；`unpackedSize` 与我实算一致；包内 adapter 五段 prompt + canonical；包内 p0-store 读写成功 | PASS |
| Q12 基线/回退 | 见 §0；仅用隔离副本，未覆盖活动账本/增量；`Connection.backup` 重开字段/确认 hash 一致；未用裸拷贝冒充 | PASS |
| MODEL 证据 | 我未重跑作者 26 项模型探针，但核 `qa-001-model.json` 与 4 文件 51/51 实跑；作者明确 `actualModel=unknown`、`supplierExecution=unknown`、`runtimeDispatchAccepted=not-run`，路由仅为请求声明，未越级声称供应商 | 证据审查 + 测试实跑通过 |

## 3. 包与锚（我实算）

- R3 37 行对**当前树**：**35 精确匹配 + 2 处差异**，差异恰为授权写域 `README.md`（现 9657 B / `81EE111F…`，R3 2615 B / `22C519EC…`）与 `package.json`（现 957 B / `34F9786E…`，R3 962 B / `1C77D3D3…`）。
- 三关键文件全等：`src/client.js=4903FB25…`（182334 B）、`lib/client.js=B3651A08…`（182440 B）、`test/model-client.test.js=8AC41705…`（48761 B）。
- 最终包：`projects/workbench-p0/artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz`，**150043 B / sha256 `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`**，23 成员。
- 作废首包：`artifacts/release/dsh-agent-team-0.5.1.tgz`，146792 B / `F04EA697…CE683`，未被覆盖、未被混用。
- 未运行 `npm pack`/`build`/`prepack`；bundle 仅按 `scripts/build.mjs` 规则在内存重建比对（我实算 `lib === wrapper(src)`）。

## 4. 保护面与证据保全（审查前后）

| 对象 | 审查前 | 审查后 | 结论 |
|---|---|---|---|
| `plugin/dsh-agent-team` 57 个非 tgz 文件 | `artifacts/qa-001-review-protection-before.json` | 57/57 同 bytes/sha256 | 0 changed / 0 added / 0 removed |
| env 66 项产品 manifest（含 9 tgz + 2 既有 pyc） | `qa-001-env.json` | 66/66 同 bytes/sha256 | 0 drift |
| Q02 隔离 fixture 9 业务文件 | 操作前 9 hash | 操作后 9 hash | diff=[] |
| Q12 活动新库与 9 业务文件 | 演练前 | 演练后 | DB hash 同、业务 diff=[] |
| 作者 20 个 QA 证据文件 | `qa-001-summary.json` 记录值 | 我实算 | 全部未变 |
| 作者报告 `reports/qa-001-integration-report.md` | — | 29263 B（我未写） | 未被覆盖 |
| 最终包/作废包 | — | hash 未变 | 未被改动 |

活动账本 hash 相对 `qa-001-env.json` 快照发生变化（`620f47de…` → `2ef47f06…`；events 同），**属合法 CLI 写**：`QA-001.status=review`、`review=null`、`review_history=[]`、assignee 为真实会话、13 个 artifacts 均实际存在、`updated_at=16:46:20+08:00`；`events.jsonl` 中 QA-001 为 `task.created / task.started / task.submitted`（提交时无 `task.reviewed`；本次裁决后新增一条，见 §10）。其余 8 个任务仍 `completed + approved=true`。未把合法账本更新当异常。

## 5. 与 QA 报告的差异与我的判断

1. **F-QA-1（报告层计数，非阻断）**：QA 报告 §2/§4 称全量套件中的旧 profile 测试为「1 项」、`test/host.test.js` 为「4 项『installed host』测试」，并写「97 = 96 候选 + 1 旧 profile」。我实跑：`test/host.test.js` 的 `DSH_PROFILE_DIR` 分支注册 **5 个测试**，全量 97/97 的正确构成是 **92 个 workspace/候选测试 + 5 个旧 profile 测试**。`p0 五文件 16/16`、`model 四文件 51/51`、`97/97 exit0/fail0/skip0` 三个实质性结论均真实；偏差仅在旧 profile 文件的用例条数与套件归属算术。属文档/证据归属层最小修订，不改变候选结论。
2. 未发现其他与作者证据不符之处。作者自报的 232 断言（26+61+43+31+28+17+26=232）、Q09 61 项、Q03–Q06 43 项等计数自洽。
3. QA 对 Q06 的「进程内注入 vs 真实磁盘/ACL」分层、对 fixture authority 与真实 owner 的分层、对模型路由仅为请求值的表述，均与源码/证据一致，未见升级。

## 6. 验收标准对照

| 验收标准（QA-001） | 判定 | 独立依据 |
|---|---|---|
| 验证工作区候选实现与打包产物 | ✅ 候选范围 | 直导 workspace index/模块 + 独占解包包内模块/ Python/SQLite；包 23/23 与源一致 |
| 并发冲突恢复原数据零改 | ✅ | 真双 Python 进程 CAS 恰 1 成功 1×409；Q02/Q12 业务 9 文件字节全等；活动库 hash 不变 |
| 控制零调用 | ✅ | 真实 index 路由 26 项动作 + throw 计数陷阱，控制调用 0 |
| 明确 GUI 未执行边界及模型实际证据 | ✅ | 报告/证据逐项 `not-run`；`actualModel/supplierExecution=unknown`；未冒称 GUI/HTTP/Schema |
| 不得表述为完整 P0 验收/已上线 | ✅ | 作者与本文均限定为候选源码+候选包+本次证据 |

## 7. 非阻断发现与残余

- **F-QA-1（须下一次文档修订修正）**：旧 profile `test/host.test.js` 实为 5 个测试；全量构成应为 92 候选/workspace + 5 旧 profile（不是 96+1）。建议在下一次 QA 报告修订或根汇总中更正，不重打包、不改产品。
- **上游 F1–F4 按根指示原样携带，不返修不改包**：F1 `integration-release-checklist.md` 引用不存在的 `integration-r3-freeze-check.json`；F2「37/37」是写入前快照时点（最终树 35/37 + 2 授权写域）；F3 日志 `unauthorized_changed=undefined` cosmetic（权威 JSON 为 `[]`）；F4 README 称 `p0.sqlite3`「只读打开」而 `connect(db, write=False)` 实为 `mode=rw`（读路径只执行 SELECT）。
- Q06 的 FULL/IOERR 为**进程内注入**，只读文件属性实验为**属性模拟**；**真实磁盘满、管理员 ACL 拒绝 = not-run**。我不把模拟项升级为真实故障验收。
- Q03 barrier 为「同 wall-clock ms + 文件 ready」；真实调度仍可能有微秒差，CAS 串行化由 SQLite 保证。这是「真跨进程」证据，但不是「严格同时拿锁」的形式化证明。
- Q05 kill 为 Windows `TerminateProcess`（外部 SIGKILL）；未覆盖断电/内核崩溃/磁盘固件故障。
- schema1 只读拒迁、accepted 持续占用（同任务不可重派）、`templateHash` 仅覆盖规则文本等已披露限制不变。
- 我未重跑 Q06 与 MODEL 26 项作者探针（仅实读脚本/证据 + 实跑 4 文件 51/51）；根要求的最小集 Q01/Q03/Q04/Q05/Q08/Q09/Q10/Q11/Q12 均独立重跑。

## 8. not-run / 不得升级边界

真实 GUI / 浏览器 DOM / 键盘 / 320-680-950 宽度；真实 HTTP 端到端（真实宿主 connection）；真实 Host Schema / Schemastery 解析；安装 tarball / Plugin Manager installBundle / 部署 / 起 server；真实 owner/非 owner、真实子会话创建与接收、真实模型执行、供应商实际执行、计费；真实磁盘满、真实 ACL 拒绝、断电/硬件崩溃；`npm install/ci`、`npm pack`、`node scripts/build.mjs`、prepack。

`runtimeDispatchAccepted=not-run`；`hostRequestModel=null`、`verificationStatus=unavailable`、`supplierExecution=unknown`、`actualModel=unknown` 未变。

## 9. 批准范围

**APPROVE 仅覆盖**：
1. workspace 候选源码的 P0 合同/存储/API/权限门/模型分派候选实现（L1–L2）；
2. `artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz` 作为**唯一候选包**（150043 B / `7BA63D57…`），内容与工作树一致、三 Python 随包、bundle 可复算；
3. 本次 Q01–Q12 + 模型证据所证明的并发 CAS/幂等/崩溃/坏库/IO 注入/权威未知禁确认/零控制/基线副本 R0/Connection.backup 行为。

**不批准/不表述为**：完整 P0 产品验收、GUI 全绿、已安装/已部署、真实 HTTP/Host Schema、真实 owner/子会话、真实模型执行或供应商能力已证明、生产人工确认闭环、真实磁盘/ACL 故障已覆盖。

## 10. CLI 记录与回读

执行（唯一一次）：

```
.\team.cmd review-task workbench-p0 QA-001 --approve --reviewer QA-001-reviewer-12b8b8c9-89d7-47fa-abe1-92c338e81465 --feedback "<§0/§7 摘要>"
```

→ 输出「审核结果: 通过」，exit 0。

只读回读（`tasks.json` + `events.jsonl` + `status`，16:58:59）：

- `QA-001.status=completed`；`review={approved:true, reviewer:"QA-001-reviewer-12b8b8c9-89d7-47fa-abe1-92c338e81465", at:"2026-11-20T16:58:59+08:00"}`。
- `review_history` 长度 1，`approved=true`，feedback 1427 字符（本次裁决全文）；assignee 仍为作者真实会话标签，未手改；artifacts 仍 13 项。
- `events.jsonl` QA-001 序列：`task.created`(11:40:14) → `task.started`(16:26:36) → `task.submitted`(16:46:20) → `task.reviewed`(16:58:59, approved=true)。未产生第二条审核记录。
- `.\team.cmd status workbench-p0`：100%（9/9），completed=9，无 review/pending。
- 本次仅 `review-task` 合法写账本；未 `finish-project`、未部署、未启动 GUI/真实 host。裁决后复核：最终包仍 150043 B / `7BA63D57…`，作者 20 个证据文件 hash 未变，产品 57 个非 tgz 文件 0 变。

**本 approve 的含义与限制**：只覆盖候选源码/候选包/本次证据；不表示 P0 完整验收、已上线、GUI/HTTP/Schema/部署/真实 owner/供应商已验收；不代根 `finish-project`、不部署。F-QA-1 与 F1–F4 为文档/证据层最小修正，不改变候选结论。

## 11. 证据索引（均 `qa-001-review` 前缀，独占）

| 文件 | 内容 |
|---|---|
| `artifacts/qa-001-review-rv-q01-q09-q10.json` / `-stdout.txt` | Q01 入口直导 + Q09 权威门 + Q10 全动作零控制（40/40） |
| `artifacts/qa-001-review-rv-q02-q07.json` / `-stdout.txt` | Q02 原值/9 文件字节不变/坏组/复制；Q07 14 入口/4 任务/重启（44/44） |
| `artifacts/qa-001-review-rv-q03-q04-q05.json` / `-stdout.txt` | Q03 真跨进程 CAS、Q04 幂等/丢响应、Q05 三处真 kill（33/33） |
| `artifacts/qa-001-review-rv-q08.json` / `-stdout.txt` | Q08 canonical 三方/确认生命周期/失效/拒绝（32/32） |
| `artifacts/qa-001-review-rv-q11.json` / `-stdout.txt` | Q11 包身份/23 文件/解包/包内 Python+SQLite/bundle（25/25） |
| `artifacts/qa-001-review-rv-q12.json` / `-stdout.txt` | Q12 基线 34/tgz 14/R0/backup 重开（17/17） |
| `artifacts/qa-001-review-rv-postcheck.json` / `-stdout.txt` | 保护面/R3 35+2/包 hash/作者证据/账本合法性（16/16） |
| `artifacts/qa-001-review-tests-p0-5files.txt` | p0 五文件原始输出（16/16，exit 0） |
| `artifacts/qa-001-review-tests-model-4files.txt` | model 四文件原始输出（51/51，exit 0） |
| `artifacts/qa-001-review-tests-full-suite.txt` | 全量原始输出（97/97，exit 0，含旧 profile 5 项） |
| `artifacts/qa-001-review-tests-host-l4.txt` | 旧 profile `host.test.js` 单跑（5/5，L4 非候选） |
| `artifacts/qa-001-review-protection-before.json` | 审查前插件 66 项（含 9 tgz）bytes/sha256/mtime |
| `qa-fixtures/reviewer-12b8b8c9/qa-001-review-rv-*.mjs|.py` | 我的独立探针与 support（不含产品代码） |