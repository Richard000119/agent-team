# P3-010 · 第二轮独立复审

**结论：approved / pass（按 Captain 明示修订后的 t7 契约；仅 S 级源码修复）**

复审人 qa-reviewer-m3；日期 2026-11-24（Asia/Shanghai）。仅为 S 级源码/注入替身验收；宿主仍 0.5.6 未接线，T2-07 / T2-12 均「未在真实宿主验收」。不得将本报告当作阶段三真实任务闭环已完成。

## 1. 实际冻结 SHA-256 与 mtime

本轮开头自行计算；结束再次计算全部 unchanged=true。mtime 为 UTC：

| 文件 | SHA-256 | mtime |
|---|---|---|
| [relation-store.js](../../../plugin/dsh-agent-team/src/relation-store.js) | dffba2a3f4b4bfe35893a700338a53f95149ab6648e5622de5ca1cdc0eab9896 | 04:26:01.1304432Z |
| [loop-store.js](../../../plugin/dsh-agent-team/src/loop-store.js) | d9c5054b253a0303fa0689e768db42a96bd6d09af228e946e89c583b4e44b846 | 04:35:32.5157460Z |
| [relation-store.test.js](../../../plugin/dsh-agent-team/test/relation-store.test.js) | 8af74100686b4ec89807a21b1ad2c516e277b53a9dfe2b2dbaefd9f4a20d3753 | 04:29:21.0195351Z |
| [loop-store.test.js](../../../plugin/dsh-agent-team/test/loop-store.test.js) | 2703d5aa4e57f0bd3214f6464286c7662ed2f53916fae1ed7e3a1db5a2627d6a | 04:34:16.9487227Z |
| [P3-006-rework-record.md](../artifacts/P3-006-rework-record.md) | f81471a1a44b1e08dd982574bd1c5d6a75dff753eddb3e1549a062f70537c9e1 | 04:41:39.9796716Z |

## 2. 独立执行方法与原始输出

TEMP 根 `C:\Users\Administrator\AppData\Local\Temp\qa-r2-dfb0af7266ce4813abaf17ac014a1e2f`，复制完整 plugin 与 projects 作为隔离副本；源工作区只读。所有修改/变异均作用于副本的绝对路径。驱动为 [qa-r2-run.mjs](qa-r2-run.mjs)。未安装、重启、构建、实际投递、调用模型、读写真实 p0/dispatch 数据库或修改 git index。

命令原文：

```powershell
node projects/workbench-v11/reports/qa-r2-run.mjs 'C:\Users\ADMINI~1\AppData\Local\Temp\qa-r2-dfb0af7266ce4813abaf17ac014a1e2f' 'D:\技术研发部\agent-team'
```

驱动在 TEMP 下预先采集独立全树指纹，通过 `R5_BASELINE_PATH` 注入，然后三轮各运行下列命令（不经有 ENOBUFS 风险的原运行器）：

```text
node --test --test-concurrency=1 test/aaa-acceptance-v2-guard-baseline.test.js test/relation-store.test.js test/legacy-adapters.test.js test/project-identity.test.js test/acceptance-v2.test.js test/acceptance-v2-guard.test.js test/zzz-acceptance-v2-guard-final.test.js test/loop-store.test.js
```

原始输出摘要（完整每轮日志在 TEMP regression-1.log 至 regression-3.log）：

```text
ROUND 1 {"exit":0,"summary":["ℹ tests 120","ℹ pass 120","ℹ fail 0","ℹ skipped 0"],"syntax":0,"assertions":0}
ROUND 2 {"exit":0,"summary":["ℹ tests 120","ℹ pass 120","ℹ fail 0","ℹ skipped 0"],"syntax":0,"assertions":0}
ROUND 3 {"exit":0,"summary":["ℹ tests 120","ℹ pass 120","ℹ fail 0","ℹ skipped 0"],"syntax":0,"assertions":0}
```

本轮 captain 已通过 amendment 更正原 acceptance 的措辞：evidenceRef 存在但原因码缺失，应为 PLAN_CONFIRMATION_NOT_HOST_VERIFIED；PLAN_CONFIRMATION_EVIDENCE_REQUIRED 是 evidenceRef 缺失。依该修订后的契约判定，本轮不再把上述原验收文字错误算作实现缺陷。

## 3. 修复一：宿主确认开关已关闭，但缺原因码错误码不符

独立探针不复用实现者断言，仅复用夹具 setup。四组真实 API 返回（TEMP probe.log）：

| 输入 | 实测结果 | 行数 |
|---|---|---|
| hostVerified:true + 编造证据 | 400 PLAN_HOST_VERIFICATION_UNSUPPORTED | 所有表0新增 |
| hostVerified:false + 编造证据 | 400 PLAN_HOST_VERIFICATION_UNSUPPORTED | 所有表0新增 |
| 不声明 hostVerified，合法原因码 | 登记成功，confirmationUnknownReason逐字为 PLAN_CONFIRMATION_NOT_HOST_VERIFIED | planReference 0→1 |
| 不声明 hostVerified、保留证据引用、无原因码 | **400 PLAN_CONFIRMATION_NOT_HOST_VERIFIED** | 所有表0新增 |

Captain 18:40 明示承认原 acceptance 混淆 evidenceRef 缺失和原因码缺失，并已 amendment 更正。本复审未静默改期望，而是在更正后自行追加两组探针，完整6组再次执行 exit=0：missingEvidence → 400 PLAN_CONFIRMATION_EVIDENCE_REQUIRED、wrongReason → 400 PLAN_CONFIRMATION_UNKNOWN_REASON_INVALID；两组所有表0新增。原四组结果也逐字相同。复算命令为 `node projects/workbench-v11/reports/qa-r2-amended.mjs <TEMP绝对根>`，完整输出 TEMP probe-amended.log。因而更正后四分支与 true/false 限制均独立通过，原漏洞不能利用。

## 4. 修复二：独立十组负例 + 两组正例均成功

五个错误 taskId：`WRONG`、真实已存在任务 `T-002`、`T-001-x`、`t-001`、`不存在`。每种在全新临时根分别执行 rerun=false/true，共10组。每组均断言：409 REFERENCE_SCOPE_MISMATCH；所有表 counts 前后深相等；原提交完整记录深相等（含 status/revision，亦涵盖全部内容字段），因此旧提交未 supersede，rerun=true 时 attempts 未增加。全部断言通过，probe进程 exit=0。

正确 T-001 的 rerun=false/true 两组均生成新 Submission，均放行。独立源码检查 [loop-store.js:817–826](../../../plugin/dsh-agent-team/src/loop-store.js#L817-L826) 取得原 Attempt 并比 taskId，早于 [新 Attempt 写入:830–839](../../../plugin/dsh-agent-team/src/loop-store.js#L830-L839)。原缺陷二闭合。

## 5. 自建变异矩阵与假红排除

M1：TEMP relation-store.js 将 `if (src.hostVerified !== undefined && src.hostVerified !== null)` 改为 `if (false)`。
M2：TEMP loop-store.js 将 `if (previousTaskId !== taskId)` 改为 `if (false)`。
每次都先 `node --check <副本绝对源码路径>`，再跑相关测试，随后恢复原字节。源码本体未动。

命令：

```text
node --check <TEMP>/plugin/dsh-agent-team/src/relation-store.js
node --test test/relation-store.test.js
node --check <TEMP>/plugin/dsh-agent-team/src/loop-store.js
node --test test/loop-store.test.js
```

原始输出摘要：

```text
M1 {"check":{"exit":0,"summary":[],"syntax":0,"assertions":0},"test":{"exit":1,"summary":["ℹ tests 35","ℹ pass 33","ℹ fail 2","ℹ skipped 0"],"syntax":0,"assertions":2}}
M2 {"check":{"exit":0,"summary":[],"syntax":0,"assertions":0},"test":{"exit":1,"summary":["ℹ tests 29","ℹ pass 26","ℹ fail 3","ℹ skipped 0"],"syntax":0,"assertions":3}}
```

两变异均精确转红期望数量，SyntaxError=0，AssertionError=2/3。日志分别 TEMP M1-syntax.log、M1.log、M2-syntax.log、M2.log。不是语法错误制造的假判别力。

## 6. 既有测试未弱化的证据

- 与第一轮本复审保存的字节副本比较：当前 relation-store.test.js **以旧文件完整字节为前缀**；loop-store.test.js亦同。两文件修复测试纯尾部新增，原断言逐字仍在。命令结果：`relation old full prefix retained=true / loop old full prefix retained=true`。不依赖 git diff 对 untracked 的空输出。
- 以 `%TEMP%/p3-002-baseline/acceptance-v2.test.js` 提取原 T2 名称逐条搜索：T2-01…T2-14及附加01-B、01-C共16名称全部 present=true，名称原样保留。
- 被迁移 [guard-final 文件](../../../plugin/dsh-agent-team/test/zzz-acceptance-v2-guard-final.test.js#L256) 含原 `assert.ok(caseCountAtSnapshot >= 16, '必须覆盖全部 14 条验收用例 + __r5_guard__ + __evidence__')`：程序逐字核对 true。源码可见两 test 节点 __r5_guard__ 与 __evidence__，不是删除。
- 八个实际测试文件的 `test.skip/test.only/test.todo` 调用匹配数均0；运行日志 skipped=0。没有把注释单词 only/todo 当调用。
- 本轮证明的是 t5 与本复审第一轮留存版本之间未弱化；阶段二 relation-store.test.js更早原本缺失的历史限制不凭空补造。

## 7. 指定旧账本基线独立逐文件核验

读取 [p2-013-final.txt](../../workbench-v10/reports/p2-013-final.txt) 最后 SNAPSHOT-JSON段，逐文件 exists/SHA/mtime读取真实工作区，未写账本。基线生成 2026-11-24T03:11:35.238Z，label=p2-013-final，48文件。

原始输出：

```json
{"label":"p2-013-final","files":48,"missing":0,"changed":[{"path":"projects/workbench-v10/project.json","exists":true,"same":false,"mtime":"2026-11-24T03:12:38.689Z"},{"path":"projects/workbench-v10/events.jsonl","exists":true,"same":false,"mtime":"2026-11-24T03:12:38.691Z"}]}
```

46文件逐字节hash一致；2项变化都在本地11:12:38，早于阶段三起点11:31:02，符合契约允许的历史变更归因排除。missing=0；阶段三可归因变化=0。未套用 Captain“5项”口径，本轮指定较新基线实际是2项。逐文件证据 TEMP ledgers.json。

## 8. 结构化发现与最终判据

`findings=[]`。此前错误码疑点确认为 Captain 原 acceptance 措辞混淆，已经显式 amendment 且本复审追加四分支独立探针通过，不构成实现缺陷。原始 R1/R2漏洞修复、安全拒绝与10组零副作用、变异判别力、多轮回归、测试保留、旧账本均有独立证据，最终 approved / pass，仅限本轮冻结SHA对应的源码/替身范围。

三轮120计数是SUITE_FILES七文件（91）加loop-store（29）；逐项为 relation35、legacy15、identity16、acceptance16、guard6、baseline1、final2、loop29。node:test循环展开不等于源码test声明数。原运行器未实际运行，不声称独立重现 ENOBUFS；本驱动maxBuffer=30MiB且输出完整，三轮结果稳定，无语法假红。

## 9. 副作用

新增/更新本报告与 [qa-r2-run.mjs](qa-r2-run.mjs)。报告最初是临时草稿，最终本版已替换其未实测占位结论，必须只引用当前版本。TEMP完整副本与日志留存供复算；原始不存在的新增文件可在核对绝对路径后删除恢复，未删除任何真实文件。副本源码变异后已按原字节恢复。真实5个冻结文件前后SHA均不变。报告、驱动、TEMP日志均非旧账本。未改被测源码、测试、git索引和任何禁改文件；未运行安装、重启、构建、实际宿主投递、付费调用。
