# SESS-003/004/005/006 开发简报

先读同目录 host-contract.md，应用 API v1 已冻结；宿主静态证据在 host-source/ 与 source-manifest.json。此简报不授权真实模型调用、安装或重启。

## 当前来源和复用裁定

采样 HEAD `1610b52`。下列文件均 `??`，不在 HEAD 中；作者/来源无法仅凭 Git 确认，属于并发工作树输入，不能擅自删除、提交或覆盖他人修改。SESS-002仅阅读，没有改 src/tests。修改前由协调者明确接管ownership并复查哈希：

| 文件（相对 plugin/dsh-agent-team） | SHA256 |
|---|---|
| src/session-delivery.js | F9B56FE769CAD43F46E42FB9E7E55368BC9AFCF259B241005AFE8680CDFF3EBA |
| src/command-message-service.js | 26313A125C2487B7FB78FD7CEBEB04CFA8154A201BE10D1818D488B27EA9E0C2 |
| src/command-message-store.js | 47FD260B1CB464E30369EF2A366CFF03E128D25C6BEF22B49E92250758B75783 |

`test/command-message-service.test.js`、`test/mutation-command-message-check.mjs` 也未跟踪。现有测试是 fake sessionController+SQLite 服务层测试，不是宿主入口/身份认证测试；本次只读未运行。index.js没有导入上述模块，现有功能不应宣称已接线。

可保留：独立SQLite消息库、BEGIN IMMEDIATE、(sender_session_id,idempotency_key)唯一键、角色方向矩阵、回复反向端点、服务先落消息再投递、对端会话稳定ID、唯一prompt适配器。旧命名 command-message 保留；PLAN原拟 session-link-store/service/delivery 不再另起一套。新建只限 roots adapter/store/service 与 tools。

必须修正的具体源码问题：

1. service.send 计算的 fingerprint 局部值未传入 store。store.create 自行按 input.target 重算，但 send/reply 均未传 target，得到 null；同key同body换目标可能错误命中重放。reply fingerprint也不含 replyTo/thread/接收方，同key同body回复另一原消息会误重放。唯一键保留，hash必须纳入操作种类、稳定目标bindingId+revision/sessionId、replyTo/conversationId和正文；hash与持久字段同一规范函数生成。
2. 消息、attempt当前只有created及事后recordDelivery；缺调用前dispatching事务、重启残留→unknown、事后写失败处理。created重放直接返回避免重发，但可能永久卡住且没有证据查证。添加attempt预留和reconcile；网络期间不持数据库锁。
3. session-delivery 把 caller abort 判 FAILED，把所有普通异常判 DELIVERY_REJECTED，非accepted返回也作failed。这与宿主只在入口检查signal不符。调用后这些情况默认unknown；不能声称“组合signal保证实际取消”。内部手工timeout race和deadline均须归类unknown，计时器清理，但不能用超时结论重发。
4. service只相信注入的role resolver，没有fresh header/realpath、root、archive、workspace membership或binding revision校验。注释“UI身份由host认证为会话”没有源码依据。按契约将Auth与JSON args分开，owner代发有独立actor。
5. reply目前kind=request且render提示再回复，会鼓励回声；补显式回复不再自动要求回复、hop/频率限制、自发自收拒绝。
6. markReplied在回复投递accepted之后才写；显式回复已提交但回投失败时原消息应仍显示replied，reply delivery独立展示。markReview与任务审核无关，不能由消息状态自动推进ledger；后续reply不能覆盖已存在的人工review结论。
7. bindingSnapshot没有revision，角色/目标重绑与重放的语义不完整。重放按原记录返回；真正首次投递前fresh验证并保存原端点，绝不跟随新标题/新绑定重路由。单独两个SQLite不能提供跨库原子路由撤销，见契约的dispatch lease限制。
8. 原测试仅覆盖同body/异body key和假冒body字段等常规路径；没有证明多进程/崩溃窗口、unknown恢复、工具exec来源和owner边界。必须补真正的边界测试，不以既有测试名代替证据。

## Ownership 与顺序

| 任务 | 独占文件/责任 | 消费与输出 |
|---|---|---|
| SESS-003 | 新建 src/session-root-adapter.js、session-root-store.js、session-root-service.js；test/session-root-*.test.js | 输出 roots.ensureRoot/bindRoot/resolveSource/resolveBinding/inspect；独立operations+binding SQLite；不改index/client/messages |
| SESS-004 | 现有 src/session-delivery.js、command-message-store.js、command-message-service.js；对应command-message/session-delivery测试和mutation文件 | 消费003的roots契约（可先用fake），输出messages.send/reply/inspect/reconcile；修复上述缺口，不建第二套消息数据库 |
| SESS-005 | 新建 src/session-link-tools.js（或command-message-tools.js二选一）；**唯一拥有src/index.js集成**；package.json及必要宿主声明；工具/HTTP集成测试 | 同一实例roots/messages接UI和tools，真实exec构造Auth；注册生命周期关闭SQLite/订阅/工具；工具缺失分项capability |
| SESS-006 | src/client.js、README.md及用户说明，构建生成lib/client.js；仅前端测试 | 消费HTTP v1；创建和bind显式分开、new显式模型、owner代发、显示source/target/revision及unknown；不改index.js/package.json |

003与004在001/002审核完成后可并行，先按已冻结签名模拟对端；005待003/004合流后**串行**修改index.js与package.json；006与005可并行但不得碰集成文件，构建需在005 package修改稳定后运行。若尚有其他开发者持有未跟踪消息文件，先由Commander交接，不覆盖。

003创建和消息模块不互相import：roots持有registry+host inspect和binding存储；messages由005注入roots.resolveSource/resolveBinding，只保存binding快照。delivery只持有sessionController.prompt适配，不拥有绑定/账本。005负责事件订阅和必要dispatch lease，不让003/004同时编辑index。

稳定工具名：session_root_ensure、session_root_bind、session_root_inspect、command_message_send、command_message_reply、command_message_inspect；查证另用command_message_reconcile（只查不重发）。所有工具使用host-contract应用签名字段，禁止senderSessionId/role/actor输入。HTTP在owner route内构造Auth；不能将UI选中的sessionId包装成exec身份。

验收重点：指定ID的create返回不同ID；create后attach失败；existing非空不调用create；同operationId异参冲突；模型选择失败不再建；同key换目标/换replyTo冲突；两个进程同时预留；dispatching重启；host已收到本地写失败；cancel/timeout unknown；回投失败仍有持久回复；失效revision/子会话/跨工作区拒绝；两个入口调用同一服务。实宿主验收全部留SESS-008。

提交范围：SESS-002只提交自身文档/提取脚本/hash清单/证据副本到review；未自审，未更新.Codex/tasks/board.json。协调者可只归档必要证据文件，运行包不应包含取证目录。
