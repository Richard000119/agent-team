# SESS-004 持久消息投递与恢复

执行：普通 Codex 会话，assignee codex-message-builder；2026-11-25 Asia/Shanghai。
状态：实现与相关验证完成，交独立 review。未自审、未改 .Codex/tasks/board.json、未提交其他人的修改。

## 输入与范围

已读取 SESS-002 host-contract.md、coder-brief.md、SESS-004 input-ownership.md、SESS-003 integration-notes.md。修改前重新计算三份输入 SHA256，与 brief 及协调者 input-snapshot 一致：delivery F9B56FE7…、store 47FD260B…、service 26313A12…。沿用现有三个未跟踪文件增量修复，没有新建第二套消息栈。此前输入及原测试原件仍在本目录 input-snapshot/。git-status-before.txt 为本任务实施阶段采样，不代表没有并发开发。

独占修改：plugin/dsh-agent-team/src/session-delivery.js、command-message-store.js、command-message-service.js；对应 command-message/session-delivery 测试、helper/SQL fixture 和 mutation 脚本。未修改 session-root*、index/client/package 或 model-dispatch 相关文件。

## 已实现

1. Store 统一生成 fingerprint，包含完整 source/target binding/workspace/session/revision、kind、正文、conversation/replyTo；不再丢失 service 算出的 target。换目标、revision、kind、conversation、replyTo 都拒绝同键异参。
2. BEGIN IMMEDIATE 事务保存消息预留，单独 CAS 事务保存 dispatching 与 attempt，然后才调用宿主；所有网络等待在数据库锁之外。多进程同键唯一索引与 CAS 只允许一次实际 admission。重放不重新调用宿主。
3. 调用后超时、取消、异常和未确认回执均 unknown；调用前已取消/无宿主为 rejected。回执落盘失败尝试保守恢复 unknown，若数据库整体不可写则返回 DELIVERY_PERSISTENCE_UNKNOWN，已有 dispatching 仍持久可查；没有补发。
4. 新 send/reply/inspect/reconcile 都使用 Auth,input,call 分离签名，消费003 fresh roots。普通会话与owner代发分别留 actor。旧单对象正文身份入口明确拒绝。参与者过滤可见性，保留方向矩阵、自发自收拒绝及模型ready门控。
5. 回复反向端点由原记录固定，回复 kind=reply、无自动索取下一轮回复；原消息 responseState=replied 与回复插入为同一事务，回投失败不抹去回复，也不覆盖人工review。无账本推进。
6. reconcile只冷读真实匹配rpcId的 admission 证据；残留reserved/dispatching转unknown，缺证据保持unknown，匹配事件保存seq/type，不增加虚假投递attempt。executionState保持unknown，不把accepted解释为执行完成。
7. body≤30000、每conversation默认8 hop、每来源每分钟30条，频率与hop在同一消息插入事务里执行；重放不耗限额。
8. SQLite v1→v2增量事务迁移；原body/route/review/event保留。旧created映射reserved，旧failed保守映射unknown；独立pre-review指出的failed→rejected错误已修正，并为v1及已升级v2的旧failed保存一次原始回执审计快照。缺稳定binding的legacy route禁止新回复，旧hash不会冒险自动迁移成可重新投递记录。

接口与兼容变更详见 integration-notes.md。共享文件未修改，005需按新接口接线；003/004之间没有原子跨库lease承诺。

## 实跑验证与原始日志

运行时 node v24.13.0（C:\nvm4w\nodejs\node.exe）。全部宿主均为fake；child_process是真实独立OS进程，实际SQLite共享临时目录。没有触发DSH业务模型。

插件目录命令：

```powershell
node --test test/command-message-service.test.js test/command-message-store.test.js test/command-message-recovery.test.js test/command-message-legacy.test.js test/session-delivery.test.js test/command-outcome.test.js test/org-model.test.js
node test/mutation-command-message-check.mjs
```

- regression.log：修订后85 tests，85 pass、0 fail、0 skipped，exit 0。其中本任务41例；既有command-outcome/org-model相关回归44例。上一版79例日志保存在regression-pre-legacy-fix.log。
- mutation.log：修订后baseline exit 0；15/15 mutants killed，脚本exit 0，新增旧failed语义降级与原始回执丢失两种变异。变异都要求span唯一、语法合法、测试AssertionError才算kill，避免把模块加载失败当通过。上一版13种变异日志保存在mutation-pre-legacy-fix.log。
- targeted-first.log：最初26例通过；targeted-second.log保留首次进程/恢复测试暴露的4项失败；targeted-third.log为修正后的30例通过。本轮没有隐藏早期失败。
- mutation-pre-strengthening.log保留最初fresh endpoint mutant存活证据；补source revision在reservation后变化的测试后，最终mutation.log全部检出。首次递归cpSync建立mutation副本在本机Node异常退出，已改为精确copyFileSync复制必要文件，最终脚本正常完成。

关键边界证明：两个OS进程同时申请同键只存一条/只调用一次fake host；两个OS进程竞争rate=1只有一个新请求通过；child在reservation后、admission后直接process.exit，重开SQLite后只返回unknown、无新host调用；宿主接收后注入本地回执写失败也不重发；另一个数据库连接在host未返回时能写人工review，说明不持跨网络写锁；人工review保留；回复反向路由与旧revision保持固定。

全量套件/构建按本次授权留SESS-007集成后执行，不将先前SESS-001的400例结果当作本次源码结果。曾运行宽泛git diff --check，输出来自并发plugin-research/index.json的既有CRLF/trailing whitespace；没有为此修改他人文件。提交前会另存本任务文件的语法与空白核验及SHA256。

## 限制与下一步

- source/target在reservation前后fresh校验仍非跨bindings/messages原子lease；最终检查后重绑可投到固定旧session，不能声称原子撤销或exactly-once。005负责集成决策。
- replay对仍运行或中断的reserved/dispatching只报告unknown，不抢占活跃dispatcher；explicit reconcile才持久化保守恢复。查不到接收证据不证明未接收，也不允许自动重发。
- 004未集成实时claimed/turn事件订阅，executionState保持unknown；005/007需核验已有observer与持久事件归因。未实现任何后台循环、自动ack或自动回复。
- 003真实roots+两个入口合流、工具exec来源、owner HTTP保护和实宿主可见性，仍须005/007/008；本阶段fake roots只验证消息服务的消费边界。

提交complete-task进入review，待独立reviewer裁定；无部署/重启/推送。

## pre-review 修订记录

已阅读 ../reviews/SESS-004-review.md 及其旧库复现。该问题成立：上一版新消息已使用unknown，但把旧failed一律解释为rejected，导致reconcile不读证据。本次只修所属store/测试和自身说明，不改roots。所有旧failed（包括仅带SESSION_CONTROLLER_UNAVAILABLE码的行）都不单凭码推断明确未调用，canonical状态保守unknown；raw deliveryStatus仍failed，failureCode/failureMessage和原attempt保持可查。打开v1/v2库时在同一迁移事务写一次legacy-delivery-unverified事件，记录原始状态、代码、原因、deliveredAt和保守解释；reconcile正证据清空当前failure字段后仍可回看原始审计。迁移不改fingerprint、body、route或review。

新增command-message-legacy.test.js六例：v1旧abort、普通异常、不明回执、null原因、仅不可用码，以及已升级v2旧failed；均覆盖重开和一次审计，前五例逐项验证无/错证据保持unknown、正证据accepted、原始回执和attempt保留、旧fingerprint不改且重放不prompt。独立复现脚本复跑输出见legacy-probe-after-fix.log，新增定向日志见legacy-fix-targeted.log；未覆盖独立reviewer原始证据。
