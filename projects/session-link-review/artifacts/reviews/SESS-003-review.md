# SESS-003 独立审查

审查人 codex-independent-review，2026-11-25。最新结论：修订复审通过（Approve），原P1已关闭。下文保留首次退回依据及复审证据。未修改作者源码。

## [P1] 延迟 reconcile 覆盖已落盘的模型成功回执

位置：src/session-root-service.js 的 reconcile，以及 src/session-root-store.js 的 update。

reconcile 在网络 inspect 前持有旧 operation，inspect 返回的快照可能没有 model/selection。此时原始 ensureRoot 仍可完成 create 和 selectModel，并把同一操作落盘为 created/ready。延迟 reconcile 随后无条件写 created/model-required，覆盖刚落盘的 ready/selection。store.update 只防 created→unknown，没有防旧 created/model-required 覆盖新 created/ready。

独立确定性复现：`node projects/session-link-review/artifacts/reviews/SESS-003-race-probe.mjs`。使用真实临时SQLite、可控假宿主，不调用DSH；日志 SESS-003-race-probe.log：

```text
positive receipt: created ready
delayed replay: created model-required
durable result: model-required
```

结果是正常创建已选好模型的会话被并发同operationId重放持久降级，resolveBinding 后续会 MODEL_REQUIRED；这违背成功回执不可被延迟查证覆盖的约定，与已承认的两库绑定撤销竞态无关。

修订要求：reconcile 更新使用操作版本/state CAS，或事务内重读并保证已提交的 created/ready/selection 不会被旧只读观察降级；需要允许原始请求的正回执在 unknown 之后收敛为成功。补一条上述精确交错的回归，确认最终operation、inspect列表及已绑定resolveBinding都保持ready，且create/selectModel只调用一次。不要简单禁止所有后续状态更新而破坏unknown恢复。

## 已核实的其余路径

new/existing分离、operation作用域和异参冲突、requested ID预留、不同返回ID unknown、创建/模型失败保留ID、模型默认副作用、显式独立绑定、owner/overall管理权限、SQLite内再次验证overall权限、binding CAS、根身份/注册成员/归档/realpath验证和过滤inspect({})均有实现及对应测试。作者现有27项针对性通过及真实OS进程CAS/退出测试可作证据，但未覆盖上述交错。

真实DSH加载和双向验收留008，不作为本任务新增阻断。未修改 .Codex/tasks/board.json。

## 下一步

CLI reject 转blocked并写明修订。由协调者重新派作者修正、提交review后独立复核。

## 修订复审：Approve

重新提交时任务为review。已核对service.reconcile对成功/失败观察均传expectedVersion，store.update在BEGIN IMMEDIATE事务内重读版本，不符则返回当前已提交记录；saveOperation每次更新递增version，旧JSON记录缺省0。原始宿主正回执仍可无条件从unknown收敛，没有靠禁止更新掩盖问题。

独立复跑 `node --test --test-reporter=spec test/session-root-*.test.js`：29/29 pass，0 fail、0 skip，exit0；日志SESS-003-revision-targeted.log。新增确定性交错测试覆盖延迟无selection快照、原请求ready提交、binding建立、旧观察释放，检查operation/selection、inspect列表及resolveBinding全部ready、create/select各一次；store测试覆盖旧版本拒写与unknown正向收敛。

独立原始race-probe脚本未修改，重新执行输出positive receipt=created ready、delayed replay=created ready、durable result=ready，日志SESS-003-race-after-fix.log。原缺陷已消除，无新增阻断。未重复全量，SESS-007仍需统一回归；真实宿主留008。

通过CLI批准SESS-003为completed，保留首次退回历史。
