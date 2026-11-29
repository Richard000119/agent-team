# 最终报告

时间：2026-11-29T09:47:00+08:00

## 摘要

P0（派发/关联/独立审核/回报）、P1（共享看板/产物索引/角色提示/草稿保稿）与 P1 收口（豁免/关批）全部实现并在真实 DSH 0.7.0-rc.59 上验收：两条真实链路 9/9 与 12/12、重启恢复 7/7、全量套件 1190/1187/0/3、批次组 73/73。AC② 保留两条已披露边界（ATTEMPT_UNSETTLED 与同会话不同主体键分支仅单测覆盖；独立性证据只到主体键不同）。

## 任务
- BT-P0-2: 第 2 轮修整完成：①契约三处可机器核对的枚举按授权恢复（只恢复枚举不改语义与状态规则），parity 守门 1/4→4/4 PASS（evidence/parity-after-restore.tap）；②A8 判据收窄落地：新增 test/baseline-known-failures.json 固化 9d55c95 基线 16 条已知失败集合、已知不稳定项、统计口径与复算方法，交付说明改按收窄口径重写；③复核中间产物（_* 脚本、*.tap）git rm --cached 移出跟踪并加 review/.gitignore，复核报告 BT-P0-2-review.md 保持跟踪；④数字更正为新增 25 条（store 7 + service 18）、glob 33 个用例，措辞统一为「批次链路走真实实现路径、宿主回执层为注入」。实测：新增用例连跑 3 轮 25/25 全绿、glob 3 轮 33/33 全绿、parity 4/4；完整套件 tests 1095 / pass 1075 / fail 18 / skipped 2，18 条失败按文件映射后无一落在 P0-2 涉及文件，P0-2 引入的新失败 = 0。
- BT-P0-3: 第二轮补齐启动恢复、项目指挥人工查证及显式接管审计。定向 28/28，完整套件唯一附加失败在原基线复现。
- BT-P0-4: P0-4 交付/独审/回报按路线 A 完成并经三轮独立复核通过（s4 approved）。实现 principal-register/principal-revoke/task-submit/task-review/batch-report-target/batch-summary 六个动作；提交先冻结清单再登记，清单哈希对应落盘字节；独立性按主体键 + 会话号双重判定，session:/owner: 前缀不可登记，无稳定主体一律 403；回报按提交版本隔离；tracker 写失败标 needs-recovery 且同 requestId 重放只写一次；bridge 在项目锁内写 batch_submissions/batch_reviews，模板与仓库根 tracker 逐字节一致。迁移顺序修正后 rc.55 形状的既有库可直接打开并完成全部批次动作。全量 1134 例 1131 通过 0 失败 3 跳过，交付定向 22 例全绿；包 rc.57 SHA-256 210a7a3b…1936f。宿主稳定主体核验仍未完成：identitySource 恒 owner 登记，independenceVerified 恒 false，汇总与关批按契约 §7.1 标注「未核验」，不得据此声称独立性已验证。
- BT-P1-01: P1 完成并提交 2e25af3（分支 codex/p1-board-index，13 文件 +1779/-74）。后端新增 batch-list、guideFor 角色提示、batch-board 增 taskId/guide、batch-artifacts 扩为 taskRef/guide；前端新增批次看板标签页（行内打开账本任务、展开产物与审核、阅读回报、多行草稿保稿）。测试新增 43 用例。主检出全量 1178/1175 pass/0 fail/3 skip exit 0；提交后干净 worktree 复核同样 exit 0（首跑 9 失败系 node_modules 未跟踪导致 @deepseek-ai/schemastery 无法解析，接回后转绿）。
- BT-ACCEPT-01: 第 5 版（修正 distinct 依据引用、顶层 location、source 覆盖范围）：两链路 9/9、12/12，verify 7/7，全量 1190/1187/0/3。
- BT-BASE-001: 已修复 11 项失败及 SQLite 竞争；3 轮完整 npm test 与串行对照均 1108 通过、0 失败、2 项宿主预置跳过。已更新基线并提交独立复核。
