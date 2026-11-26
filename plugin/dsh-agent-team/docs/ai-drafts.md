# AI草稿指南

适用于源码0.6.0-cockpit.3。features.aiDraft默认false，可用时沿用宿主当前模型，无需新密钥。探测路线与本次modelRoute分开显示，不证明供应商实际执行。真实模型及取消时机须现场验收。

## 三处业务表单

| 表单 | 采用只填本地 | 后续明确动作 |
|---|---|---|
| 新增任务 | title/goal/scope/team/role/验收/真实依赖，保留人工任务ID | 普通任务表单创建 |
| 组织角色提示词编辑 | 职责/输入/产物/汇报对象和频率/约束 | 核对后确认保存角色提示词，经org-profile |
| 会话协作消息 | 正文，保持当前来源与目标 | 明确发送 |

生成仅预览，采用不创建/保存/绑定/发送。当前稿与候选提供逐字段/逐行差异、缺失项、模型/时间/引用，可编辑、采用、放弃、撤销。修改候选后继续校验字段、依赖与引用；JSON修订不能替代正常业务字段编辑。

## 显式上下文

打开「显式选择本项目参考对象」，点「读取可选上下文」，默认不全选。勾选稳定任务及本根项目文件、团队定义、手工背景；不可用项显示原因。任务须与当前注册身份及账本唯一匹配，不凭同名taskId/slug拼身份，不扫全局历史。

manual:读取P0的goal/stack/architecture/development/execution/plan/knownIssues实际字段。draft:UUID及/background须真实getter核对工作区、分组、版本、来源及非陈旧状态；UI不凭空枚举未返回的草稿UUID。支持locator不表示页面能列出所有存量草稿。

「本次实际发送上下文」回显已核实引用及contextEvidence摘要/版本。服务只取明确所选，拒绝越界/符号链接/敏感路径/旧身份。批量原子拒绝，用fields.path（如/allowedContextRefs/1）定位失败项，不静默部分成功。错误不回显正文/凭据。

P0 payloadHash是完整preview摘要，不能用payload单独hash代替。选中内容另算摘要；脱敏审计记录requestId/workspaceId/contextRefs/contextEvidence/modelRoute/promptHash/generatedAt，不含所选正文和生成正文。生成结果的有界持久回放是另一存储。

## 编辑保护与恢复

人工编辑、切区、更换任务/角色/来源/目标/用途或引用使旧响应、采用和撤销回调失效。生成时仍可编辑；采用/撤销保持同按钮焦点。按对象恢复本地稿，不用旧撤销覆盖人工新稿。

取消传递信号，晚到结果不覆盖；不保证供应商零消耗。回执不明点「查证生成」只查原requestId。重启遗留pending返回DRAFT_OUTCOME_UNKNOWN，不重调；原进程信号不能跨重启恢复。只有明确新意图才另起生成。关AI、缺模型、超时、schema/引用/读取错误保留人工稿和正常手工流程。

采用来源含draftRequestId/kind/modelRoute/generatedAt/adoptedAt，真正业务动作发生后才关联targetOperationId。任务CLI无操作ID时记录目标任务/路线及null，不能虚构；消息显式发送成功后才关联真实ID。人工改稿清除不再准确来源，AI文字不是执行/测试/审核证据。

角色来自真实profile，rolePrompts经普通org-profile显式保存并逐字段回读，provenance严格白名单。保存前重读，配置变化停下保稿；丢回包保存原ID/载荷再查证或幂等回放，不把忽略字段的200当成功。旧客户端不传提示词则保留仍有效角色；移除角色提示词进只读历史，恢复同key不自动采用旧稿，也不授权。

## 接口摘要

POST /api/agent-team/ai-draft，沿用宿主认证，contractVersion:1。不接受密钥、任意目录、URL或客户端声明身份。

| action | 字段 |
|---|---|
| ai-draft-generate | requestId(UUID)、workspaceId、kind、editorRevision、input、taskRefs[]、allowedContextRefs[]、可选missionScope |
| ai-draft-status / ai-draft-cancel | workspaceId、原requestId |

kind为task/role-prompt/command-message；editorRevision为非负整数，input≤12000字符，两类引用各≤20项，locator≤1000字符。同ID同载荷回放，不同载荷DRAFT_REQUEST_CONFLICT。

成功{ok:true,data}含原请求/工作区/类型/编辑版本、proposal、missingInformation、contextRefs、modelRoute、generatedAt和可选contextEvidence；采用前核对匹配。task结构为title/goal/scope/acceptanceCriteria/dependsOnCandidates；role为roleKey/responsibilities/inputs/artifacts/reporting/constraints；message为intent/targetHint/body/expectedOutcome/references。虚构/未选引用在missingInformation说明，不授权目标。

错误{ok:false,error:{code,message,fields?},status}保留旧状态码，如CONTEXT_REF_FORBIDDEN、PATH_FORBIDDEN、EDITOR_REVISION_STALE、DRAFT_SCHEMA_INVALID、DRAFT_TIMEOUT、DRAFT_CANCELLED。安全索引fields在原ID查询、回放、重开后保留。真实H见[验收卡](host-acceptance.md)，隔离模型spy只证明映射和副作用约束。
