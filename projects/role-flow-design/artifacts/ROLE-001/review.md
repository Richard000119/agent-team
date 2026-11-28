# 独立审核：ROLE-001 身份职责与事件驱动协作流程

**结论：REJECT（修正两个阻断设计落地的问题后可重新审核）**

审核对象：`projects/role-flow-design/artifacts/ROLE-001/design.md`。本次仅审查设计文本与当前源码事实，没有修改设计或运行时代码。

## 阻断项

### 1. 实施方案会重复创建已有批次模块

第 8.2 节将 `src/batch-store.js`、`src/batch-service.js` 作为“建议新增”模块；第 9 节 C 阶段也把新建 batch-store/service 作为交付。当前仓库已存在这两个模块，`batch-service.js` 明确标注 P0-2，且已经实现 `batch-create`、`batch-dispatch-target`、`batch-get`、`batch-reconcile`、`batch-attach-dispatch`。新建同路径文件不可行；如果实际意图是另建不同模块，设计也没有给出不同名称或迁移边界。

建议把 C 改为“扩展既有批次存储/服务，增加批次 seal、任务提交与审核关联、聚合、完成判断及 outbox schema/迁移”；D 再接宿主事件与投递。保留现有五个动作及其幂等/对账语义，并列明哪些表、动作、测试需要增量变更。

证据：`plugin/dsh-agent-team/src/batch-service.js:3-5,32`；`plugin/dsh-agent-team/src/batch-api.js:5-9`；`plugin/dsh-agent-team/src/batch-store.js`。

### 2. 示例把 REVIEW 当作必需任务，完成条件存在递归/死锁歧义

第 5 节示例把 `REVIEW` 放入 `requiredTaskIds`，同时把 REVIEW 角色指向该任务；`completionPolicy` 又要求“all-required-reviewed”。第 8.3 节要求“每个必要交付”都必须有独立评审。按字面，评审任务本身也是必需交付，因而也需要另一位评审；没有定义终止条件或评审产物如何排除该门槛，批次可能永远不能完成。

建议将审核作为每个交付任务上的独立审核记录（含 `submissionKey`、reviewer identity、decision、evidence revision），不要把“独立评审”同时编码成普通待审核任务。若确实需要 reviewer 的 report task，明确其是门槛元任务、由谁核对、是否排除常规审核递归，并给出无自审的有限终止规则。

证据：设计第 5 节 `requiredTaskIds` / `roles` / `completionPolicy`，以及第 8.3 节完成门槛。

## 非阻断改进

- **状态范围需收窄或注明属于目标状态机。** 文档已经标明后台能力未实现，建议在接口状态字段旁明确它们是拟议批次状态，不对应当前 `batch-service` 已有的 `open` / `closed` 状态，也尚无迁移实现。
- **上报责任的确认点可以更明确。** 第 8.1 节由批次账本通知项目指挥，随后项目指挥核定项目结论并向总指挥报告；建议明确账本的 `BATCH_READY` 只是触发/候选结论，项目指挥的结构化 acknowledgement/report 才是上级汇报事件，避免同一“完成”在多个层级重复通知。
- **并行示例总体合理。** 文档限定文件所有权、容量和实际深度，并保留当前一层深度约束；应继续将并行能力作为派工单的显式授权，而非默认能力。

## 已满足的用户要求与安全边界

文档清楚区分总指挥、项目指挥、专业成员、独立评审和决策责任人；明确指挥官不代做专业产物，缺角色时报告阻塞；并行需显式授权；汇报有长度上限与证据入口；项目指挥派发后结束回合、不轮询，后台批次按权威事件聚合并逐级通知。它也正确指出提示词不能保证宿主实际 idle，且共享工作区不是安全隔离边界；重放、unknown、换绑和重启均有处理语义。当前源码中的 `batch-service` 尚无提交审核聚合或关批动作，设计把这些标为待实施，未错误声称当前已可用。

建议修订上述两个阻断项后重新提交独立审核；其余范围可保留。