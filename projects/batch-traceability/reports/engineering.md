# engineering 团队报告

时间：2026-11-28T23:17:25+08:00

## 摘要

BT-BASE-001 已提交独立复核，三轮全量及串行对照均 1108 pass/0 fail/2 skip。用户授权启动 BT-P0-4，开发 /root/batch_developer 先执行契约 §7 真实 DSH 稳定主体与审核授权核验，再按结果推进；独立复核 /root/batch_reviewer，Commander /root。

## 任务
### BT-P0-2 - P0-2 全局批次与逐目标派发（排期第 3–5 天）
- 状态：completed
- 角色：developer
- 摘要：第 2 轮修整完成：①契约三处可机器核对的枚举按授权恢复（只恢复枚举不改语义与状态规则），parity 守门 1/4→4/4 PASS（evidence/parity-after-restore.tap）；②A8 判据收窄落地：新增 test/baseline-known-failures.json 固化 9d55c95 基线 16 条已知失败集合、已知不稳定项、统计口径与复算方法，交付说明改按收窄口径重写；③复核中间产物（_* 脚本、*.tap）git rm --cached 移出跟踪并加 review/.gitignore，复核报告 BT-P0-2-review.md 保持跟踪；④数字更正为新增 25 条（store 7 + service 18）、glob 33 个用例，措辞统一为「批次链路走真实实现路径、宿主回执层为注入」。实测：新增用例连跑 3 轮 25/25 全绿、glob 3 轮 33/33 全绿、parity 4/4；完整套件 tests 1095 / pass 1075 / fail 18 / skipped 2，18 条失败按文件映射后无一落在 P0-2 涉及文件，P0-2 引入的新失败 = 0。
- 产物：artifacts/BT-P0-2/submissions/s1/deliverables/BT-P0-2-交付说明.md, artifacts/BT-P0-2/submissions/s1/deliverables/BT-P0-2-已知未决.md, artifacts/BT-P0-2/submissions/s1/review/BT-P0-2-review.md
- 审核：通过，通过（独立复核 role:复核工程师，第 1 轮退回 + 第 2 轮复审通过，全文见 projects\batch-traceability\artifacts\BT-P0-2\submissions\s1\review\BT-P0-2-review.md 第 1–6 节）。第 2 轮定向复审逐项独立复算：①契约枚举恢复为纯插入（12 行增、0 行删、0 行改；移除新增小节后全文与 9d55c95 逐字节相等，§3/§5 逐字节未改）；②parity 守门 4/4 PASS（恢复前 1/4）；③复核中间产物已 git rm --cached 移出跟踪、复核报告与 review/.gitignore 保留跟踪；④数字口径自数复核：store 7 + service 18 = 新增 25，glob 共 33（+parity 4 +enable-create-gate 4）；⑤UNKNOWN 未被写成结论，措辞统一为「批次链路走真实实现路径并已验证；宿主投递回执层为注入」；⑥baseline-known-failures.json 的 16 条与复核方在 9d55c95 的实测双向完全相等，三条计数规则均不会吞掉本阶段失败；⑦独立复算「P0-2 引入的新失败 = 0」——干净 worktree @6e0f3e9 完整套件 1012 用例 / 998 通过 / 13 失败 / 1 跳过，失败集合 13 = 基线 16 − 已修复 3，差集为空，且落在 P0-2 涉及文件上的失败数 = 0，批次 glob 33/33 全绿；⑧复核独立性检查：执行者只追加「存储说明」一段，未改动任何结论、判定与数字（不变量 25 项全过）。登记以下随结论转达的保留：①A8 判据按指挥官裁决 (A) 收窄为集合差集口径——本仓完整套件存在隔离/顺序依赖不稳定（复核方首次无超时全量跑曾挂起 45 分钟），「npm test 全绿」当前不可断言，后续阶段一律按 baseline-known-failures.json 做集合差集判定；②跨工作区真实投递与宿主 node:sqlite 可用性仍为 UNKNOWN（缺 owner 凭据与真实宿主运行时验证），由 BT-ACCEPT-01 现场验收关闭；③完整套件隔离不稳定与已知失败集合治理由账本任务 BT-BASE-001 跟踪，BT-ACCEPT-01 开始前必须关闭；④共享工作区存在其他会话的未提交改动（src/client.js、lib/client.js、src/dispatch-form.js 等 22 项脏条目），已在干净 worktree 上证实其会制造 3 条与 P0-2 无关的假失败——下一阶段开工前须先冻结该工作树或改用独立 worktree，否则新失败集合差集不可信。

### BT-P0-3 - P0-3 接单与任务关联（排期第 6–8 天）
- 状态：completed
- 角色：developer
- 摘要：第二轮补齐启动恢复、项目指挥人工查证及显式接管审计。定向 28/28，完整套件唯一附加失败在原基线复现。
- 产物：artifacts/BT-P0-3/submissions/s2/deliverables/recovery.md, artifacts/BT-P0-3/submissions/s2/evidence/focused-test.txt, artifacts/BT-P0-3/submissions/s2/evidence/full-suite-comparison.txt
- 审核：通过，第二轮独立复核通过：§5.7 启动对账、人工查证和显式接管已覆盖，定向独立复跑 28/28。全量差集一条在原基线可复现。详见 artifacts/BT-P0-3/submissions/s2/review/independent-review.md

### BT-P0-4 - P0-4 交付、独审与回报（排期第 9–11 天）
- 状态：pending
- 角色：developer
- 摘要：尚无提交

### BT-P1-01 - P1 共享看板、产物索引与角色提示（排期第 12–13 天）
- 状态：pending
- 角色：developer
- 摘要：尚无提交

### BT-BASE-001 - 基线套件健康度治理：完整套件隔离不稳定与已知失败集合登记
- 状态：review
- 角色：developer
- 摘要：已修复 11 项失败及 SQLite 竞争；3 轮完整 npm test 与串行对照均 1108 通过、0 失败、2 项宿主预置跳过。已更新基线并提交独立复核。
- 产物：artifacts/BT-BASE-001/submissions/s1/deliverables/test-health.md, artifacts/BT-BASE-001/submissions/s1/evidence/run-summary.txt
