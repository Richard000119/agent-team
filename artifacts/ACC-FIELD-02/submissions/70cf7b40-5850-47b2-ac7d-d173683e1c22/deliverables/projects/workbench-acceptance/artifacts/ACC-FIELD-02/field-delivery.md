# ACC-FIELD-02 现场验收交付（第二链路）

链路：批次 `7296359b-4825-439f-b8e4-87045800cda9` → 目标 `92ab26c6-5281-4d56-9cb8-3247acdde1db` → 本任务。

验证点：

1. 执行者取回下发指令并接单成任务（association 绑定 taskRef）。
2. 执行者提交后，同一主体 / 同一会话再次审核必须被挡（`SELF_REVIEW_FORBIDDEN`）。
3. 由控制台 owner 复核通过后回报，再关批固定依据。
4. 关批后再提交必须 409 `BATCH_CLOSED`；同 requestId 关批必须 `replayed:true`。

范围：只写 `projects/workbench-acceptance/artifacts/ACC-FIELD-02/`。
