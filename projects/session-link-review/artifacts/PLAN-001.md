# Design: 普通主会话创建与双向通信下一阶段

task_id：PLAN-001；design_at：2026-11-25（Asia/Shanghai）。
范围：本轮完成复核裁定与安排。下列实施任务保持 Backlog，auto_trigger=false；不启动 coder、不部署、不重启、不发真实业务模型请求。

## 裁定和最小交付

审查依据：同目录 `AUDIT-001.md`、`commander-verification.md`。已有 `client.js` 的 ensureSession 和 remote.session.prompt、`org-model.js` 的 mainPrompt().prompt 可以复用。缺少的是普通会话可调用的创建/通信工具，以及创建或显式复用、稳定绑定、A→B投递、B→A关联回复、查询与恢复的一条完整路径。

最小场景：两个已登记工作区的普通根会话 A、B，A 为总指挥、B 为项目指挥；A发送工作请求，B通过工具关联回复，A可读取回复与执行状态。总指挥是可选角色，单项目不依赖它。普通会话保持原来的根会话身份，不能伪装成 subagent，也不经过 model-dispatch。

包含：显式新建或绑定已有普通根会话；限定的会话对路由；持久消息与创建操作；忙/闲/冷目标语义；来源归属检查；可查看失败和未知结果；前端入口与会话工具入口共享后端服务。
不包含：任意会话广播、后台常驻调度、自动递归派工、模型子会话执行链重写、多层子代理、账本权限系统重构。角色标签不视为认证身份。

## 先冻结宿主契约

SESS-002 必须确认 ensureSession 的“新建/复用”语义、后端普通会话创建服务、主会话 prompt 的 requestId 去重范围和持续时间、返回结构、运行中 queue 行为、冷会话恢复、事件归因及工具注册方式。模型来源必须可说明：继承已有会话配置或显式选择，不静默换模。未核实的能力写 unavailable，不能猜字段接线。

无业务模型探针仅做接口枚举、配置/源码读取与能力描述；不得将 startActivation、prompt 或试建后自动发送称为零调用探针。实际触发执行留给 SESS-008。

## 模块与接口

新建 `src/session-link-adapter.js`：包装已核实的普通会话创建、查询、prompt及事件服务，拒绝子会话目标；不依赖 subagents 或 model-dispatch。
新建 `src/session-link-store.js`：复用仓库已有 node:sqlite 使用方式，事务保存创建操作、绑定、消息、投递尝试和回复关联；独立文件和版本，不直接扩写 org.json 的实例内 Promise 锁。
新建 `src/session-link-service.js`：目标解析、绑定版本检查、操作去重、投递与查证、关联回复、循环控制；UI与工具共用它。
新建 `src/session-link-tools.js`：通过宿主已核实的工具注册机制提供创建/绑定、发送、回复、查询；来源 sessionId/cwd 从调用上下文取得，不接受正文自报身份。若普通会话工具接入点缺失，应阻塞并提交缺口，不能以UI完成替代。
修改 `src/index.js`：服务组装、能力声明与 API；修改 `src/client.js`：创建/绑定/发送/回复和消息状态；更新 `lib/client.js` 必须由构建生成。

拟定的应用接口，宿主字段映射由 SESS-002 冻结：

```typescript
ensureRoot({operationId, workspaceId, mode: 'new'|'existing', sessionId?, title?})
bindRoot({workspaceId, slot, sessionId, expectedRevision})
send({requestId, targetBindingId, expectedRevision, body, conversationId?})
reply({requestId, replyToMessageId, body})
inspect({operationId?, messageId?, conversationId?})
```

## 数据与状态约束

- 创建操作保存 operationId、内容hash、期望工作区、预定sessionId（仅宿主支持时）、实际sessionId、状态和错误。调用前事务预留；重复同参返回已有结果，异参冲突。宿主创建后、绑定前崩溃先按预定ID或宿主可查标签定位；查不清置 unknown，禁止自动再建，防止孤儿/重复会话。
- 绑定保存 bindingId、workspaceId、sessionId、slot、revision。发送时复核当前header和工作区，不因标题相同路由到另一个会话。会话管理能力与tracker账本写权限分开门控，但仍限定已登记和受支持工作区。
- 消息保存 messageId、conversationId、requestId、replyToMessageId、来源和目标稳定ID、绑定revision、正文hash、时间与状态。回复必须与原消息的反向端点匹配，禁止任意伪造目标。
- 状态：reserved → dispatching → accepted / rejected / unknown；只有宿主真实事件可另记 claimed/running，只有明确关联回复可记 replied。accepted不是执行完成，replied也不自动完成任务账本审核。
- 网络调用前先事务写 dispatching，随后保存回执。超时、连接中断、接收后落盘失败、重启时残留dispatching均进入unknown并查证，不自动重发。只有宿主证明未接收或明确拒绝才允许显式重新提交；未知结果的人工重试需提示重复风险。不能宣称 exactly-once。
- 保存持久 inbox 查询视图和回复；事件归因不能仅靠内存 reducer。若宿主历史不支持重建，未知状态应持续显示，不推测成功。数据库操作用事务与唯一键，投递锁不跨越网络等待。
- 默认只对显式send/reply触发投递。接收、ack和状态变化不自动生成消息；回复不再自动要求回复。限制同conversation跳数、频率和正文大小，拒绝回发自身；多轮协作由明确工具调用推进，避免自动回声。

## 实施顺序与责任

以下任务待 Commander 录板；本轮不启动。所有任务产物均放后续任务的 artifacts/SESS-xxx/。

| ID | 优先级/责任 | 依赖 | 产物与可判定验收 |
|---|---|---|---|
| SESS-001 | P0 debugger→coder→tester | PLAN-001 | diagnosis.md、修复和原始日志；定位 JS ENOTEMPTY/Python WinError145 的清理/句柄原因；分开断言与cleanup，不能skip或删除逃逸断言；相关单测及两端完整套件通过 |
| SESS-002 | P0 architect | PLAN-001 | host-contract.md、能力矩阵；逐项证明创建、复用、普通会话工具注册、prompt去重、忙/冷目标及事件接口；不执行模型探针；未支持项给出阻断条件与降级行为 |
| SESS-003 | P1 coder | SESS-001, SESS-002 | 创建适配/绑定实现和测试；新建与复用明确；重复operationId不重建；跨工作区/子会话误绑定拒绝；创建后崩溃可查证或unknown，无自动再建 |
| SESS-004 | P1 coder | SESS-001, SESS-002 | 事务消息存储/投递实现和故障注入；同requestId重放、异参冲突、多进程并发、接收后写失败、超时和重启恢复均符合上述状态约束 |
| SESS-005 | P1 coder | SESS-003, SESS-004 | 会话工具与服务集成；模拟普通会话A工具调用→B、B关联回复→A；来源由上下文取得；拒绝冒名、错端点、过期绑定及自动回声；不能只测UI按钮 |
| SESS-006 | P1 frontend coder + documenter | SESS-003, SESS-004 | UI与使用说明；按已冻结工具/服务协议开发，可与005并行；展示来源目标、关联回复、状态和unknown；非tracker会话能力独立门控；不改账本任务状态 |
| SESS-007 | P1 independent tester + reviewer | SESS-005, SESS-006 | 独立QA日志和审查结论；隔离存储，覆盖真实服务集成、错误路由、并发及崩溃窗口；前后端、Python回归和构建通过；有问题退回对应任务 |
| SESS-008 | P1 Commander + independent reviewer | SESS-007 | 真实宿主验收报告；核实包hash与运行加载身份；用明确范围的两个真实普通会话验收新建/复用、A→B→A、忙/冷目标、重复请求和重启恢复；逐条给请求ID/会话ID/持久记录/事件证据；全部通过才发布 |

并行边界：003只拥有创建适配和绑定相关新文件，004拥有store/service；先冻结接口再开工。005拥有tools与index.js组装，006拥有client.js与文档，避免同时修改index.js；最终集成串行。Testing与Documenting可并行，独立review使用不同执行身份。

## 发布门槛与遗留隔离

- 当前全量测试未通过，不把历史380/0/1当作本轮结果。SESS-001是实现和发布前置条件，SESS-002只读取证可先并行。
- signal修复的工作树与实装文件hash不同；新功能发布需明确构建/安装/加载哪一份，不能只看0.5.7版本号。model-dispatch D-3独立列遗留，不是普通主会话通信前置。
- 历史“调用额度已用/仍完整”冲突保留待核账，不自动恢复额度，也不重复D-3；未来真实验收仅使用该阶段明确的调用范围。
- 本轮未安装或重启宿主。未来部署和真实验收按已有授权与实际工具边界执行；不能把模块测试或Codex子agent通信报告成DSH普通会话验收。

## 给 coder 的输入清单

先读本方案、AUDIT-001.md、commander-verification.md和SESS-002契约。参考 `src/org-model.js` 的 mainDelivery/headerOf 与普通主会话prompt形状；复用 `src/core.js` 的工作区/路径解析。新建上述 session-link-* 模块及对应 `test/session-link-*.test.js`；创建与消息两个独立事务面，避免扩大旧orgStore修改。修改 `src/index.js`、`src/client.js` 与说明文档，重新构建 `lib/client.js`。原则上不新增第三方依赖；使用已存在的Node/Python运行时，兼容性由宿主契约核实，不升级DSH安装包。

下一步：PLAN-001提交review；由Commander审核后登记后续Backlog。本次交付的是裁定和可执行安排，不将任务状态改为Coding，也不自动触发coder。
