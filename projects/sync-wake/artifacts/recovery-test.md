# SW-002 独立测试报告

测试时间为 2026-11-30，执行者为 wake_test。测试使用隔离临时根和 mock 宿主，不改真实任务账本。

运行 `node --test test/ledger-sync-wake.test.js test/ledger-sync-recovery.test.js test/background-poll-and-report.test.js`，在插件目录执行。最终冻结源码复跑结果为 8 项通过、0 失败、0 跳过，退出码 0。

- Windows 跨进程用例真实启动 powershell.exe，通过 PowerShell 包装器调用 Node 写入器，同时另一 Node 进程取得相同文件锁更新看板。两方字段和无关任务均保留，最终执行耗时约 2.75 秒。
- 缺绑定队列补齐绑定后自动投递一次，绑定代际变化要求准确确认当前目标，accepted、unknown、dispatching 均拒绝恢复。
- background-sweeps 正常入口通过真实临时 session-root store 解析绑定，再调用 mock sessionController.prompt，验证 queue 模式与目标会话。
- 根外持久状态 symlink 拒绝用例实际执行通过，当前 Windows 环境具备所需权限。
- 基线、状态同步、重复扫描、并发扫描、重启后的 unknown 保护通过。

另通过临时内联脚本实际调用 `apply(ctx, config)` 注册的 `/api/agent-team` POST 路由，使用临时工作区和真实临时绑定存储，验证 ledger-wake-recover 成功返回 200/pending、重复恢复返回 409/WAKE_RECOVERY_FORBIDDEN、缺 revision 返回 400。三项断言通过，退出码 0。该脚本仅在本轮执行，未新增永久测试文件。

`node scripts/lint.mjs` 返回 Lint passed: 0 issues。`git diff --check` 退出码 0。

真实 DSH 候选安装、配置启用、目标会话产生新回合与真实重启恢复尚未验证，记为 U。测试中的 accepted 仅代表模拟宿主接收。
