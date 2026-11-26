# SESS-004 独立审查

审查人 codex-independent-review，2026-11-25。最新结论：修订复审通过（Approve），原P2已关闭。下文保留首次pre-review发现及复审证据。未修改作者源码。

## [P2] 旧failed记录被当作明确rejected，无法再查证

位置：src/command-message-store.js 的v1→v2迁移、rowToMessage deliveryState映射和recover；integration-notes.md 的兼容说明。

原始输入 input-snapshot/src/session-delivery.js 在调用宿主后的caller abort、普通异常、未确认回执分支均可保存failed（如DELIVERY_ABORTED、DELIVERY_REJECTED、DELIVERY_NOT_ACCEPTED）。SESS-002明确这些结果不能证明未接收。本实现虽然修正新投递，但旧数据的所有failed一律映射为rejected；recover只处理created/reserved/dispatching，因此原来调用后取消的消息永久被呈现为已拒绝，reconcile也不会读宿主证据。

独立复现 `node projects/session-link-review/artifacts/reviews/SESS-004-legacy-probe.mjs` 使用作者v1 SQL建立真实临时旧SQLite，插入failed/DELIVERY_ABORTED行，然后新store打开：

```text
migrated: rejected DELIVERY_ABORTED
recover: rejected
```

原始日志为SESS-004-legacy-probe.log。现有兼容文档虽然明示failed→rejected，但这与已核实的宿主取消语义不符；保留原始字段并不能让新的canonical状态宣称明确拒收。

修订要求：迁移或读取时把没有明确调用前拒绝证据的旧failed保守映射为unknown，允许只读reconcile正证据提升accepted；原始deliveryStatus/failureCode/正文/route/review/event应保留或另留审计记录。仅有确定前置失败证据的条目才可rejected。绝不重新prompt或改写旧fingerprint。补v1 failed/调用后abort或普通异常迁移、重开、reconcile有/无匹配证据回归；更新integration-notes说明。

## 已核实的其余路径与证据

- 消息统一fingerprint涵盖source/target/revision、kind、body、conversation/replyTo；source/target固定，重放不自动补发。
- Auth/input分离，owner-on-behalf actor，fresh roots消费校验、方向矩阵、失效revision和参与者可见性；旧单对象身份入口明确拒绝。
- BEGIN IMMEDIATE预留与dispatch CAS先于网络；调用后取消/超时/异常/不明回执unknown，回执落盘失败不重复调用；回复记录与原response=replied事务保存，人工review保留。
- rate/hop在SQLite插入事务中检查，作者有两个真实OS进程同键/限额及reservation/admission后退出证据，宿主仍是假实现，未冒称真实DSH验收。
- 独立定向复跑command-message service/store/recovery与session-delivery测试：34 pass、0 fail、0 skip，exit0；SESS-004-targeted.log。作者扩展相关回归78/78通过，mutation报告13/13；未重复全量套件。
- 跨root/message两库撤销竞态和execution暂保持unknown已明示，不作为额外阻断；005负责工具/HTTP接线和真实事件归因，008负责真实宿主验收。

未修改 .Codex/tasks/board.json。待作者正式提交review后通过CLI记录精确结论；协调者可先据此分派修订。

## 修订复审：Approve

任务已由协调者正式退回后重新提交review。核对修订：所有旧failed的canonical deliveryState保守unknown；v1及已升级v2在初始化事务中只保存一次legacy-delivery-unverified审计，保留旧status/code/message/deliveredAt和解释理由。原始状态、失败字段和attempt在查证前保留；正证据accepted后虽清空当前failure字段，历史审计和attempt仍可查。正文、路由、旧fingerprint、review及原events未改变，旧同key重放明确冲突且不会prompt。兼容说明已同步，不再宣称旧failed为明确拒收。

独立定向执行 `node --test --test-reporter=spec test/command-message-legacy.test.js`：6/6 pass、0 fail、0 skip，exit0；日志SESS-004-legacy-after-fix-tests.log。测试覆盖v1调用后abort、普通异常、不明回执、缺原因和不可用码，以及已升级v2旧数据；验证重开审计唯一、无/错证据保持unknown、匹配正证据accepted、原始记录保留、无新attempt和无重发。

原独立legacy-probe脚本未改，复跑输出migrated=unknown DELIVERY_ABORTED、recover=unknown；日志SESS-004-legacy-after-fix-probe.log。原P2复现已消除。核对作者修订后regression.log为85/85通过、0 skip；mutation.log的旧失败状态降级和旧回执丢失变异均被检出。未重复全量或mutation。

通过CLI批准SESS-004为completed，无剩余审查阻断。005/006可消费已冻结接口，007负责统一集成回归，008负责真实DSH验收。
