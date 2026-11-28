# ROLE-001 独立评审回应

针对 `review.md` 中两项阻断逐条修订；原评审记录保留，不覆盖。

1. **已有批次模块/接口迁移边界**：§8.2 与 §9 已改为增量扩展现存 `batch-store.js`、`batch-service.js`、`batch-api.js`。列出 P0-2 五个既有动作，明确接单、submission/review/report、关批判定、完成事件和后台唤醒均未实现。补充 API 精确白名单、schema v1→v2 新增结构、旧五动作/requestId/operationId/attempt 和 `open/closed` 兼容边界；新增聚合状态与持久化主状态分离。没有修改运行时代码，也未声称后台能力现已可用。
2. **REVIEW 递归**：编排示例已从 `requiredTaskIds` 移除 REVIEW；Reviewer 作为角色引用各任务提交上的独立 review record，绑定当前 `submissionKey` 和独立主体。补充专项评审报告作为必要交付时的有限终止例外：项目指挥仅核对格式/证据/权限，批次最终批准交给用户或另一授权决策人，原始交付仍必须由独立主体评审。

并采纳非阻断说明：`BATCH_READY` 是批次账本的就绪候选；项目指挥核定并写入带修订号的正式报告事件后才向总指挥上报。

修订文件：`artifacts/ROLE-001/design.md`。待再次独立审核。
