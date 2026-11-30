# SW-002 共享锁与唤醒恢复

2026-11-30。历史PS入口委托Node工具，复用withStoreFileLock/writeAtomicFile，锁内重读，仅匹配session-link-review明确映射任务，保留无关字段及项目发布门，保留review/rework/completed角色接续字段。

COMMANDER_NOT_BOUND且无目标的blocked项绑定补齐后自动恢复。BINDING_STALE已定目标项必须在已认证主API ledger-wake-recover中传原requestId和当前expectedTarget sessionId/revision，服务端复核真实绑定，记录recovery后pending。accepted/unknown/dispatching禁止恢复。扫描与恢复均校验state文件规范路径，审核状态离开completed后重置passed。

测试命令 node --test plugin/dsh-agent-team/test/ledger-sync-wake.test.js plugin/dsh-agent-team/test/ledger-sync-recovery.test.js plugin/dsh-agent-team/test/background-poll-and-report.test.js，8/8通过，包括真实PowerShell wrapper与另一进程共享锁保留并发字段、后台正常scope/context/binding/delivery、自动及显式恢复与拒绝重投、根外state symlink。lint0。API字段验证及宿主真实加载仍由独立审核/现场验收复核。未提交Git，未操作宿主UI。
