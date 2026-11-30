# SW-001 / SW-002 独立审查

审查人 wake-review，日期 2026-11-30。

## 审查结果

SW-002 源码功能审核通过。SW-001 的源码接线已核验，真实宿主安装、启用和新回合证据仍待验收，保留 review 状态。

### 已修复问题

- 历史 PowerShell 看板写入器现调用 Node helper，与后台扫描复用同一 withStoreFileLock 和原子替换，覆盖完整读改写区间。跨进程测试验证并发新增字段和无关任务均保留。
- 缺绑定队列在真实绑定建立后恢复一次。绑定变化需确认当前 sessionId/revision，经认证主路由恢复。accepted、unknown 和 dispatching 拒绝恢复重投。
- state 文件根外符号链接在扫描及恢复中均拒绝。
- completed 后重新进入 review 时清除 execution_review_passed，避免残留通过标记。
- 历史同步 helper 保留 review、completed、退回角色链及 SESS-008 触发例外。

### 验证证据

独立运行 node --test test/ledger-sync-wake.test.js test/ledger-sync-recovery.test.js test/background-poll-and-report.test.js，8 项通过，0 失败，0 跳过。覆盖后台正常入口的授权上下文、真实根绑定存储、queue 投递接口，持久 accepted/unknown/残留 dispatching，绑定恢复，PowerShell 跨进程写入及路径隔离。

npm run lint 通过，0 问题。git diff --check 通过。

### 剩余验收

真实 DSH 中的候选包加载、ledgerSync 实际配置及目标 Commander 新回合尚无证据。默认配置关闭，投递 accepted 仅证明宿主接收。此项保留在 SW-001，不据源码测试批准真实宿主启用或项目发布。
