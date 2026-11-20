# ENG-001 独立审核报告

## 1. 身份、审核对象与结论

- Reviewer真实session：`7dfb9c38-a16c-445c-97c0-2275ba4ea72f`；稳定CLI身份：`ENG-001-reviewer-7dfb9c38-a16c-445c-97c0-2275ba4ea72f`。
- Worker真实session：`4680d67e-4f71-47dd-a075-04fd570add22`；账本assignee：`ENG-001-architect-4680d67e-4f71-47dd-a075-04fd570add22`。
- 本Reviewer实际分别调用两次session_trace：自身和Worker均为Commander `session-20913093-3207-435d-bc7b-8d84f13fde04`直属，session不同，均无后代。不是只换角色名自审；该证据不等于认证权限隔离。
- 审核对象：[数据模型全文](<projects/workbench-upgrade/artifacts/data-model.md#L1-L348>)；独立Get-FileHash实算SHA256：`F452D8037376F31A9695122C02A0133D4360B7F9A828143D2559FF298AD1387B`，与Commander路由值一致。
- 依赖需求：[已审需求](<projects/workbench-upgrade/artifacts/requirements.md#L1-L254>)；独立实算SHA256：`1FD836FE46FBABCD03A5D2F6535CF52722DAE74399CADAA04BCE3657A8CA5A7B`，与[产品审核](<projects/workbench-upgrade/reports/product-PROD-001-review.md#L11>)一致。
- **结论：PASS / approve，满足本次数据模型设计审核，无须阻断UX的硬缺口。** 不是实现验收、真实迁移测试、已安装GUI测试或未来事务/故障测试通过。
- 仅手工写本报告；未修改模型、需求、源码或其他报告，未领取/启动ENG或下游任务。正式审核产生的账本/事件修改只通过CLI。

## 2. 先后门、真实方法与证据范围

已实际阅读全文：[README](<README.md>)、[AGENTS](<AGENTS.md>)、[协议](<protocols/agent-rules.md>)、[目标](<projects/workbench-upgrade/goal.md>)、[任务账本](<projects/workbench-upgrade/tasks.json>)、[决策账本](<projects/workbench-upgrade/decisions.json>)、[工程brief（特别第4、5节）](<projects/workbench-upgrade/reports/engineering-qa-delegation.md#L64-L96>)、上述模型348行、已审需求254行与产品审核84行。模型首次读取被截于262行，已用read offset=263续读到348，未将截断当全文。

另读[反馈与范围全文](<projects/workbench-upgrade/inputs/用户反馈与本轮范围.md>)、[工作台原文的成果与知识条款138—212行](<projects/workbench-upgrade/inputs/工作台.md#L138-L212>)、[团队配置](<teams/teams.yaml>)及[项目元数据](<projects/workbench-upgrade/project.json>)。原文其他部分使用已审需求和独立产品审核作为上游基线，没有冒称本Reviewer重新读完原文。

实际读取[事件账本](<projects/workbench-upgrade/events.jsonl#L9-L12>)并与审核前任务账本对照：

1. PROD正式approve：`2026-11-20T09:55:50+08:00`，reviewer=`PROD-001-reviewer-af6ff4d5`，completed且review_history一致。
2. ENG真实start：`2026-11-20T09:57:37+08:00`，晚于PROD审核；assignee与Worker对应，没有依赖抢跑。
3. ENG真实submit：`2026-11-20T10:05:42+08:00`，artifact为`artifacts/data-model.md`；审核前ENG=review，review=null。没有把文件存在或Worker自检当审核。
4. 审核前UX/UI/QA仍pending；本Reviewer不执行任何后继启动。

已实际执行 `.\team.cmd prompt reviewer workbench-upgrade --task ENG-001`，返回独立审查员单任务提示，要求仅审、不启动；PowerShell正常返回，未报告非零退出。除角色prompt、hash与本报告末尾正式审核/只读核查外，不重复整套基线测试。

## 3. 强制标准逐项审查

以下均为对设计充分性的判定，不是宣称目标功能已实现。

| 必须标准 | pass/fail | 模型定位与独立核实 |
| --- | --- | --- |
| 账本原标准：12对象、权威/标识/状态/幂等、ER、v0.5.1兼容 | PASS | [第2—7节](<projects/workbench-upgrade/artifacts/data-model.md#L25-L255>)完整；未用旧v0.4替代实际源码。以下逐项实质核查，不只数标题 |
| brief 4.1：12类字典与ER | PASS | [公共字段与12行字典](<projects/workbench-upgrade/artifacts/data-model.md#L37-L60>)每类有语义、类型、作用域、引用/基数、唯一、所有者与归档；[辅助对象及ER](<projects/workbench-upgrade/artifacts/data-model.md#L62-L111>)承接版本、接收、Binding、Submission。图为主要关系，nullable旧关联由111行明确以字典为准，不伪建外键 |
| brief 4.2：Project/Mission与稳定身份 | PASS | [身份规则](<projects/workbench-upgrade/artifacts/data-model.md#L27-L35>)长期工作区适配Project、旧CLI project适配Mission，明确未上线独立Mission；workspaceKey/UUID不假填；移动、复制、重注册、同slug世代及多空间同ID均有规则 |
| brief 4.3：权威源矩阵 | PASS | [第4节](<projects/workbench-upgrade/artifacts/data-model.md#L113-L131>)按字段组区分tracker、管理元数据、宿主、文件及新增存储；锁内刷新/hash/CAS、stale/partial/未接入明确。Task与Session相矛盾可并存，不能用观察覆盖账本 |
| brief 4.4：真实关联与追溯 | PASS | [字典/辅助关系](<projects/workbench-upgrade/artifacts/data-model.md#L49-L71>)Task→多次Assignment→SessionBinding→真实Session；TeamVersion跨Mission复用；KnowledgeVersion由Assignment和Binding精确Receipt引用；Review绑定Submission及版本/标准；Change影响对象并有Decision/Application；Activity保留来源和coverage。缺关联不从自然语言猜造 |
| brief 4.5：各状态机与三阶段 | PASS | [第5.1](<projects/workbench-upgrade/artifacts/data-model.md#L135-L171>)覆盖Task、Assignment、DeliverableVersion、Review、Mission、Change/Decision、Knowledge/Receipt、Operation/Command；草稿/确认/执行分开，依赖、退回、多轮、取消/重分配、资料过期、宿主不可用都有门与恢复；blocked非failed，新增取消不谎称CLI已支持 |
| brief 4.6：不变量/操作人/前置/失败/审计 | PASS | [迁移表与不变量](<projects/workbench-upgrade/artifacts/data-model.md#L141-L180>)每行有操作者/前置/目标原因；失败不改状态并留Activity。依赖有效独立审核、Worker/Reviewer真实身份独立、manifest/版本/标准冻结、旧结论不沿用、归档全门俱在；目标原因码明确不是现有CLI错误码 |
| brief 4.7：幂等并发unknown恢复 | PASS | [第6节](<projects/workbench-upgrade/artifacts/data-model.md#L182-L209>)实质区分内存Map无指纹/500项/interrupt无去重与持久管理reserve；目标唯一操作键、规范指纹、异载荷拒绝、revision冲突、outbox边界与崩溃窗口明确；unknown先核查、不能换ID盲发，跨重启只重建投影不重放业务命令 |
| brief 4.8：v0.5.1逐字段兼容/回退 | PASS | [第7节](<projects/workbench-upgrade/artifacts/data-model.md#L211-L255>)含project/goal、tasks逐字段、review/history/artifacts/events、context七字段及技术决策、attention、commands/receipt/outcome、宿主API/会话观察及当前缺失项；各行有转换/未知、真实来源、兼容读写、验证与R0/R1/R2回退。保留原历史/扩展，不把旧路径变已验证版本，不把日志转已批准Decision |
| brief 4.9：案例与反例 | PASS | [S01—S12](<projects/workbench-upgrade/artifacts/data-model.md#L257-L276>)完整走通退回V1/新attempt/V2独立复审与依赖解锁，含重复/超时/多空间/缺字段/冷态/在途变更/同路径漂移/取消重分配/并发标准/归档反例；每行有输入、预期、未来验证方法，全部明确设计示例非真实迁移测试 |
| brief 4.10：追溯、未决与UX索引 | PASS | [UX索引与追溯](<projects/workbench-upgrade/artifacts/data-model.md#L278-L309>)映射brief10项及R01—R12/AC；[未决](<projects/workbench-upgrade/artifacts/data-model.md#L334-L348>)列快照/宿主/身份/作用域/取消/部署等保守默认。UX字段与字典一致，旧cancelled仅历史展示、模型期望/生效分开、Session降为高级详情，未把未来缺接口当设计失败 |

### 12对象/ER实质一致性

- Project—Mission—Task层级、Team—TeamVersion跨组复用、Task依赖DAG均与上游需求一致。
- Assignment的attempt与Submission的round分开；Session多对多通过有时间/证据的Binding，不用assignee字符串自动绑定宿主ID。
- Knowledge逻辑项/版本/接收三层齐备；Receipt.deliveryState与currency正交，能表达“已接收但过期”，received不代表理解，V2回执不改成V3。
- Deliverable逻辑项/Version/Submission/Review四层分开；manifest、hash、作者集合、标准revision和Reviewer独立性共同构成通过门。旧审核保留历史事实，缺版本则legacy_unverified；工作路径漂移不等于不可变快照变更。
- Review invalidated是追加失效说明，不抹旧approved/rejected历史；新版本、标准/基线变化要新提交或Change/后继修订Task。
- Decision意见、Command投递与Outcome结果独立；Change必须有逐对象应用证据；Activity是带范围的索引，不是无限完整审计。

## 4. 实际源码独立抽查（不是GUI或迁移运行）

| 本Reviewer实际读取 | 对照模型的关键结论 |
| --- | --- |
| [index全文](<plugin/dsh-agent-team/src/index.js#L21-L108>) | 0.5.1与能力列表为源码声明；根cwd/非子会话校验、真实后代/continuable控制存在。control Map键为parent/child/requestId，无指纹且最多500；interrupt在Map前；管理dispatch先reserve，重复直接返回，catch持久unknown。模型准确区分局部现状与目标协议 |
| [manager-store全文](<plugin/dsh-agent-team/src/manager-store.js#L5-L18>) | 七字段trim/限长覆盖保存、manual/updatedAt、技术日志id/text/time，确无知识版本/正式审批字段；reserve按workspaceId/requestId+fingerprint，submitted及unverified outcome先落盘；单实例Promise chain/temp rename，不是跨进程事务 |
| [attention全文](<plugin/dsh-agent-team/src/attention.js#L6-L28>) | items明确kind及open/resolved、source=explicit，resolve记录response/resolvedAt，不发命令、不改Task；模型legacy_resolved保留未知业务结论正确 |
| [observe全文](<plugin/dsh-agent-team/src/observe.js#L10-L84>) | 只已注册sessionIds；冷态不载入，无header略过；无task/run绑定；recent12，seq/status缓存；未载入零值只是未覆盖。模型没有把这些推成业务完成/停止 |
| [bridge全文](<plugin/dsh-agent-team/src/bridge.py#L23-L164>) | 白名单确为create/add/block/review/finish；snapshot锁内逐项目采样、各100事件、错误隔离；产物256KiB UTF-8普通项目内文件，不是所有CLI/任意预览 |
| [core全文](<plugin/dsh-agent-team/src/core.js#L14-L55>) | 控制root受配置工作区限制，bridge30秒kill不是事务回滚；与模型恢复边界一致 |
| [client管理动作](<plugin/dsh-agent-team/src/client.js#L206-L242>)及[创建/执行](<plugin/dsh-agent-team/src/client.js#L529-L595>) | pending保留同requestId，accepted不代表结果；create-project/add-task与ensureSession/root prompt/member prompt分离，显式确认存在。普通根消息/成员按钮不具统一持久操作协议，模型没有泛化 |
| [tracker校验与状态](<agent_team.py#L90-L305>)、[finish/parser/锁入口](<agent_team.py#L325-L393>) | 硬必填集合、可选assignee/review/history、产物路径、不同名称审核、start仅查依赖completed、拒审blocked、finish全部completed+approved+产物真实；cancel/reopen无注册命令；状态atomic与事件append独立。模型逐字段兼容、人工补偿门与回退不夸大旧CLI能力 |

未重新跑完整Node/Python基线，未调用插件API、不安装插件，不操作已登录GUI；代码事实不能证明已加载版本、宿主权限或端到端运行。未来事务、存储、故障注入和场景fixture均未执行。

## 5. 非阻断风险与后继要求

1. 本次是逻辑设计审核；新增存储、不可变成果快照及保留/权限方案未选定。实施前需落实第9.3门，不能仅用工作文件路径或采集时hash伪造历史不可变版本。
2. 实际模型读写/生效、精确上下文回执、投递结果查询仍未核实。UX必须显示未接入/unknown，禁止模拟received、actualModel或成功Outcome。
3. ER主关系中的非空符号对旧数据不构成强行补外键依据；执行时遵从字典nullable及111行的legacy规则。Review失效说明和最终状态枚举在未来物理schema/API设计时要固化，但本文规则已足够交UX，不构成当前硬缺口。
4. 当前CLI审核只比名称且不绑定hash，仍依赖独立真实session和本报告hash补偿；这是流程证据，不是认证安全边界。模型未冒称已经强制实现目标不变量。
5. unknown不能因等待而自动释放Assignment或重发；保守策略可能需要人工长期核查，这是如实暴露的运行风险，不是用虚假成功掩盖的设计漏洞。
6. 通过仅释放ENG→UX设计依赖，不自动启动UX，不解除UX/UI独立审核或QA额外UI人工门；归档仍仅Commander核实全部任务后执行。

## 6. 正式审核与回读

实际执行：

```powershell
.\team.cmd review-task workbench-upgrade ENG-001 --approve --reviewer ENG-001-reviewer-7dfb9c38-a16c-445c-97c0-2275ba4ea72f --feedback '独立全文核对模型及已审需求、强制brief4-5并抽查真实v0.5.1源码：12对象/ER、字段权威、真实Assignment/Session、知识接收与成果版本审核、状态门、幂等unknown恢复、逐字段兼容回退及UX索引满足设计标准。session_trace证实与Worker不同且均Commander直属；PROD审核09:55:50早于ENG领取09:57:37。模型SHA256 F452D8037376F31A9695122C02A0133D4360B7F9A828143D2559FF298AD1387B。approve仅设计审核；场景非真实迁移测试，未跑整套基线/GUI/宿主投递。风险与后继门见reports/engineering-ENG-001-review.md。'
```

真实输出：`审核结果: 通过`、`CLI_EXIT=0`。

随后实际read[任务账本ENG记录](<projects/workbench-upgrade/tasks.json#L37-L70>)确认：`status=completed`，`review.approved=true`，reviewer为本报告稳定独立标签，审核时间`2026-11-20T10:09:21+08:00`，review_history追加同一记录，Worker assignee未改。[事件第13条](<projects/workbench-upgrade/events.jsonl#L13>)也有同一真实task.reviewed事件。

再次实算模型SHA256仍为`F452D8037376F31A9695122C02A0133D4360B7F9A828143D2559FF298AD1387B`。实际`.\team.cmd ready workbench-upgrade`仅输出`UX-001 [product] 小白使用流程与页面交互方案`，`CLI_EXIT=0`。这是依赖已释放的只读证据，不是本Reviewer启动UX；采样时UX仍pending。无后台job、无未收集运行任务。
