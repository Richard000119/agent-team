# SW-001 实现

实现 ledger-sync-wake.js，显式 ledgerSync enabled/wake 配置、background-sweeps 生命周期、GET能力探测。明确映射同步，完成任务保留发布门。首次基线不发历史消息，持久outbox先dispatching后投递，重启dispatching变unknown，unknown不自动重发，绑定session/revision复核。

验证 node --test ledger-sync-wake.test.js background-poll-and-report.test.js 4/4通过，覆盖正常同步、基线、accepted、重启、unknown、残留dispatching、并发幂等、越界映射忽略。lint passed 0 issues。

现场限制：用户Escape停止Computer Use，未操作宿主安装/启用/重启。真实新回合尚待验证。其他历史看板写入器须串行运行或采用board.json.lock。缺绑定或绑定变更的blocked队列须人工核对恢复。默认开关false。
