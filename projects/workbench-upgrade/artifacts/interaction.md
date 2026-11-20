# 项目指挥台交互设计（UX-001）

版本：交互设计 v1，2026-11-20。提交候选，等待不同实际会话的独立 Reviewer；本文件没有自审结论。唯一手工产物为本文；线框是设计，不是高保真原型或已安装 GUI。后续 UI-001 负责 HTML 原型。

Worker 实际 session：`6f6c8f8a-2e15-4cea-a41e-f8258ecfcfff`；稳定 assignee：`UX-001-researcher-6f6c8f8a-2e15-4cea-a41e-f8258ecfcfff`。session_trace 实际确认直属 Commander `session-20913093-3207-435d-bc7b-8d84f13fde04`，无后代。角色是流程约定，不是认证权限隔离。

## 1. 输入、权威与阅读方式

已实际阅读全文：[规范](<README.md>)、[工作区规则](<AGENTS.md>)、[协议](<protocols/agent-rules.md>)、[目标](<projects/workbench-upgrade/goal.md>)、[账本](<projects/workbench-upgrade/tasks.json>)、[决策](<projects/workbench-upgrade/decisions.json>)、[工作台输入](<projects/workbench-upgrade/inputs/工作台.md>)、[六反馈与范围](<projects/workbench-upgrade/inputs/用户反馈与本轮范围.md>)、[已审需求](<projects/workbench-upgrade/artifacts/requirements.md>)、[完整模型](<projects/workbench-upgrade/artifacts/data-model.md>)、[产品审核](<projects/workbench-upgrade/reports/product-PROD-001-review.md>)、[工程审核](<projects/workbench-upgrade/reports/engineering-ENG-001-review.md>)、[完整产品brief（尤其第6节）](<projects/workbench-upgrade/reports/product-delegation.md>)。工作台中的导出CSS不作业务依据。模型首次读取截断后已续读263—348行。

领取前真实账本：PROD completed/approved，09:55:50+08:00；ENG completed/approved，10:09:21+08:00；UX pending/assignee null。已实际生成 worker prompt，再 start-task 成功，未抢占旧执行者。独立实算需求 SHA256=`1FD836FE46FBABCD03A5D2F6535CF52722DAE74399CADAA04BCE3657A8CA5A7B`，模型 SHA256=`F452D8037376F31A9695122C02A0133D4360B7F9A828143D2559FF298AD1387B`，与两审核报告一致。上游页首“待审”是提交时文本，当前审核以账本及独立报告为准。

本文所有页面、按钮、领域校验、流程为 **D：设计目标**。T仅指上述真实会话/CLI/文件工具；C仅指上游已审文档引用的v0.5.1源码能力，本Worker未重新操作插件API；U为未核实能力。源码有入口不证明安装部署和GUI可用。当前工作区兼容长期Project，tracker的project兼容Mission，底层CLI仍称project；独立Mission/Assignment/版本存储尚未上线。设计视图必须显示“兼容数据”，不能凭改名宣称迁移成功。

字段入口严格采用模型第9节索引，再查第3节字典、辅助对象及第5节状态门。本文不新增持久业务字段；“下一步”“退回”“可启动”“完成比例”是展示派生值；各页面筛选、向导步号、勾选确认是UI临时状态。缺存储/API时保存按钮也须门控，不能把本轮设计按钮当真实可用功能。

## 2. 小白路径与信息架构

主路径：**我要完成什么 → 谁来帮我完成 → 怎样才算完成**。首次只出现“项目、目标、团队分工、成果验收”解释，技术词在高级面板解释。推荐顺序：选择已注册项目→整理背景→建立任务组草稿→选择团队→预览计划→人工确认→检查并执行→提交成果→独立审核→关闭任务组。

### 2.1 两层导航

| 层级/页面 | 主要布局、管理价值与入口 | 字段/状态依据；需求与用例 |
| --- | --- | --- |
| 全局 管理总览 | 顶部项目筛选/采集时间；中间待决策、待审核、阻塞、数据异常；下方按风险排序的项目；主入口“先处理这件事” | Project、Mission、Task、Decision、Activity；R01/05，AC01/08/14 |
| 全局 项目组合 | 已注册工作区卡片、长期目标、兼容标记；搜索/进入；未注册不扫盘 | Project.workspaceBindings、WorkspaceBinding；R07，AC15 |
| 全局 决策中心 | 集中正式待决事项；与“观察建议”分区；处理后仍显示执行结果待核实 | Decision、Command.outcome；R08，AC11 |
| 全局 执行观察 | 已载入范围、真实成员和会话；按任务/绑定筛选；冷态与未绑定单列 | Session、SessionBinding、Activity.coverage；R03/05，AC14/16 |
| 全局 处理记录 | 意见、投递、结果三列；检索operationId/任务；点开证据，不按接收当成功 | Decision/Command/Activity；R08/11，AC10/11 |
| 项目 项目概览 | 目标、已验收比例、需我处理、下一步、任务组及最新成果；见P01 | Project、Mission.progressPolicy；R01 |
| 项目 项目背景 | 来源/调研、草稿确认、已确认版本、执行接收与变更；见P02 | Knowledge/Version/Receipt/Change；R02/10/12 |
| 项目 任务组 | 独立周期列表、草稿向导、计划与关闭检查；见P03 | Mission及Task；R06/07 |
| 项目 任务管理 | 列表/看板/依赖视图，共用任务详情与验收；见P05 | Task/Assignment/Submission/Review；R03/09/11 |
| 项目 团队配置 | 模板/职责/协作/独立审核/模型期望，执行成员另页签；见P04 | Team/TeamVersion；R04 |
| 项目 项目动态 | 业务事件、影响、下一步，链接任务/决策；见P07 | Activity；R05 |
| 项目 交付物 | 跨任务的成果目录、版本与审核，见P06 | Deliverable/Version/Submission/Review；R09 |

项目内不设“会话”一级导航。任务、成员、项目动态的“高级执行详情”打开P09；全局执行观察仍服务技术排障。全局故障组显示“该项目读取失败”，保留其他项目，不将失败计为零待办。

### 2.2 通用呈现规则

- 每条事实有文字标签与来源/时间入口：已确认 confirmed、已记录 recorded、推断 inferred、缺失 missing、未接入 unconnected，对应 Activity.confidence。不能仅靠颜色；U的actualModel显示“未知（unknown）：未接入生效查询”。
- 顶部固定项目/任务组面包屑，重复任务ID旁显示任务组，控制目标展开可见完整宿主ID与绑定证据；不从角色字符串猜绑定。
- 进度为completed/全任务数，沿模型首版全任务分母；空组显示“尚无任务”，不显示100%。展示分母、状态计数、采集时间；取消不悄悄从分母消失，范围变更列旧/新分母，旧CLI finish仍要求全任务completed。
- 页面上的“处理中”只表示请求处理中。确认完成须相应权威源证据；accepted文案为“已记录接收，执行结果待核实”。刷新失败保留旧值并标“数据已过期”；不会以缓存控制任务。
- 窄屏左侧导航折叠，任务表变纵向卡片，预览摘要置表单后；依赖图始终有等价列表。键盘可切页/编辑/关闭弹窗，弹窗标题聚焦、关闭返回触发按钮；错误摘要链接具体字段，不清空已填内容。危险操作文案写清目标/影响；禁用按钮旁永久显示原因，支持键盘读取。

## 3. P01 项目概览与首次使用

```text
[全局工作台 > 已注册项目：客户系统] [兼容数据] [来源/更新时间]
项目目标：交付可验收的客户管理方案                 [修改目标]
我要完成什么 → 谁来帮我完成 → 怎样才算完成
┌ 下一步：先整理项目背景                                   ┐
│ 只需说明目标，系统可在允许资料范围内协助调研。 [整理背景] │
│ 背景已确认？ [创建任务组草稿]                             │
└────────────────────────────────────────────────────────┘
[已验收 2/5；全任务口径] [待审核 1] [阻塞 1] [待决策 1]
需我处理：接口范围不明确 → 影响任务B；[查看选项]
任务组：方案调研 / 执行中 / 下一步独立审核 / [打开]
最新成果：方案文档 / 历史账本通过、版本绑定未核实 / [查看]
[数据范围：仅已注册工作区及已载入会话，不代表完整历史]
```

以上数字全为设计示例，不是本项目真实进度。首次无任务时用“还没有任务组。先整理背景，再定义第一份可验收成果”；无目标显示“先写下你要完成什么”，进入Project.goal编辑；没有团队不阻止浏览背景，确认计划前要求补团队版本。不是要求用户先建Session。

模型映射：Project.title/goal/owner/workspaceBindings；Mission.goal/status；Task.status；Decision.status=open；最新成果读Deliverable.currentVersionId及Review绑定。概览计数不根据Session.activity计算。目标编辑保存只是准备；需管理者身份、绑定核对、expectedRevision；人工确认差异后写入目标记录，影响在途任务时进入Change；不是自动重写所有计划。保存冲突展示两版并保留本地输入；取消编辑不改变原目标。R01/07，AC01/14/15；走查W01/W15。

## 4. P02 背景调研、人工确认与接收

```text
项目背景  [调研草稿] [已确认版本] [执行资料接收] [变更]
我要完成什么：[交付客户管理方案____________]
允许资料： [选择已授权资料]   来源/访问范围：[查看]
缺少资料：暂无接口规范；可先调研现有资料并记录缺口
[保存草稿] [预览调研任务] [确认并开始调研：能力未接入时禁用]
──────────────── 调研结果草稿 ─────────────────
背景/约束/待核实项：可逐段编辑
来源：资料A + 位置 + 采集时间；未知内容标“待核实”
[返回修改] [确认发布背景版本]  提示：确认后才可作为计划基线
──────────────── 执行资料接收 ────────────────
任务 / 负责者 / 实际绑定 / 应提供版本 / 投递 / 接收 / 时效
B    / W     / SW已核实 / K2       / 已提供 / 无法确认 / 过期
[查看投递证据] [核对接收记录：无接口时禁用]
```

字段映射：Knowledge.title/kind/sourceRefs/status/currentConfirmedVersionId；KnowledgeVersion.contentLocator/contentHash/provenanceRefs/status/confirmedBy/confirmedAt；项目目标只是复用输入，不引入第二套背景字段。调研草稿内容在contentLocator定位的内容中，缺口以内容/来源描述保留。控制前检查实际研究能力、授权资料路径、研究负责者及工具访问；不默认全网或全盘读取。模型未定义专有“自动调研API”，此处不编造端点。

无确认版空态：“还没有可信背景。选择允许使用的资料，或先补充简要目标。”可保存不完整草稿；生成调研计划不发消息。人工预览研究目标/来源/输出/真实执行者/预计操作，确认后能力允许才投递研究任务，Outcome未核实不能显示调研完成。研究失败保留输入、已得结果标草稿，列缺失来源和可补资料入口；重复遵循第11节同操作ID。

结果发布需来源、可定位内容及hash、人工确认者，无法验证来源显示待核实，不能静默变权威。确认页面明示“发布不代表团队已接收”；已有背景K2时新会话优先复用K2，不每次重调研。投递后ContextReceipt.deliveryState=provided仅有Command证据才显示；received须版本和Binding精确回执。无接口为unknown；currency=current/outdated单独展示“已接收但过期”，绝不显示“已理解”。

发布K3不改变Task.baselineKnowledgeVersionIds。受影响任务/成果/Assignment进入Change及P08，人工选择沿用K2或切换K3，应用逐项留记录，新Receipt不能改旧K2记录。取消发布保留草稿，放弃调研不等于停止已投递执行；停止未确认保留占用。R02/10/12，AC02/03/12/13；W02/W12。

## 5. P03 任务组结构化创建、计划预览与执行

### 5.1 分步表单及字段对照

```text
新建任务组   准备①目标资料 →②成果标准 →③团队任务 →④预览 →确认 →执行
① 本次要完成什么* [________________________]  优先级 [P1 ▾]
   项目资料版本 [已确认K2 ▾] [来源]  范围* [____] 排除范围 [____]
② 预期交付物* [+逐项添加]         验收标准* [+逐项添加]
   约束 [+添加：时间/工具/权限等明确约束]
③ 团队版本 [产品团队v2 ▾]  [配置职责]
   任务标题 | 描述 | 交付 | 标准 | 角色 | 候选负责者 | 前置任务
   [+添加任务] [生成拆分建议：未接入则禁用] [检查依赖]
[保存草稿] [上一步] [预览计划]  保存或生成建议都不会启动执行
```

| 界面字段 | 已审模型精确路径 | 保存/确认校验与错误文案 |
| --- | --- | --- |
| 本次目标、任务组标识 | Mission.goal、slug；projectId来自当前Project | 草稿允许目标空；预览需非空目标及同Project活动slug唯一；“该标识已存在，请打开原任务组或修改标识” |
| 背景资料版本 | Mission.knowledgeVersionIds；Task.baselineKnowledgeVersionIds | 只能引用可定位确认版本；无资料也须显式说明缺口并先补背景门；过期/撤回版本不可默认新执行 |
| 范围/排除 | Mission.scope/exclusions | 确认需scope非空；排除可填“暂无明确排除”，避免系统猜；在途变化走Change |
| 预期成果 | Mission.expectedDeliverables[]；任务必需项引用Task.requiredDeliverableIds，逻辑成果属Deliverable | 每项说明标题/类型/位置预期；确认至少一项；未生成持久ID前为表单行，不伪填UUID |
| 完成标准 | Mission.acceptance[]；Task.acceptance/acceptanceRevision | 确认至少一条可判定标准，任务逐项有标准；“请写明怎样判断成果合格，例如包含3种可比较方案” |
| 优先级/约束 | Mission.priority/constraints[] | P0..P3枚举；时间是约束文本，模型无独立deadline字段，不添加冲突字段 |
| 团队版本/角色 | Mission.teamVersionIds；Task.teamId/roleKey；Assignment.teamVersionId/roleKey | 选不可变版本与存在roleKey；不能以显示名替代ID；必有独立审核分工 |
| 任务拆分 | Task.title/description/acceptance/requiredDeliverableIds | 每任务可独立交付验收；建议为推断，必须人工编辑或接受；不自动写成已确认Task |
| 前置/后置/并行 | Task.dependencyTaskIds；后置与并行为派生 | 同Mission有效ID、无自依赖/环/缺项；“A→B→A存在循环，请移除一条依赖”；跨组首版仅人工外部门，不写旧depends_on |
| 候选负责者 | Assignment.actor/phase/attempt/status及Task.activeAssignmentId | proposed/reserved是计划；真实领取才active；身份未知不许执行，不制造实际hostSessionId |
| 计划版本/确认 | Mission.planRevision/confirmedPlanRevision，Operation确认快照 | 修改关键字段提升planRevision并使旧确认失效；使用expectedRevision检测并发 |
| 统计口径 | Mission.progressPolicy | 首版全任务分母，空组无百分比；预览说明取消与变更不能绕过旧finish |

任务组不另加title字段，列表名称使用goal摘要+slug；任务名称用Task.title。预期成果文本与成果逻辑对象的关系在预览中确认，不能把所有expectedDeliverables字符串当已创建的verified成果版本。

### 5.2 可读计划预览与人工确认

```text
计划预览  任务组：方案调研 / 计划修订3（prepared）
目标 / 范围 / 排除 / 资料K2 / 交付2项 / 验收3条 [分别编辑]
团队：产品团队v2；期望模型M；实际模型未知（未接入查询）
A 现状梳理 → B 方案比较 → C 独立审核
负责人：A=W1；B=W2；C=R（须核实实际独立身份）
可执行：A；等待依赖：B、C；模型/投递能力：unknown
影响：确认后只保存此计划授权；执行将尝试关联真实会话和投递就绪任务
统计口径：已验收数/全部任务数；保存不会启动团队
[返回修改] [确认此版本计划]  确认人/资料版本/计划修订将记录
──────────────── 确认后 ─────────────────────
状态：已确认 confirmed；尚未投递
[撤销未执行确认] [检查并执行：未接入投递时禁用]
执行检查：身份✓ 依赖✓ 背景✓ 目标绑定✓ 能力未接入×
“计划已保存。当前无法投递，请由指挥者核查真实工具后执行。”
```

确认动作prepared→confirmed，只冻结确切planRevision/资料/团队/操作影响，不创建Session。点击执行前再次核对真实注册工作区、host root cwd/谱系/continuable及权限、Assignment唯一性、有效审核依赖、资料接收和能力，不以缓存替代。只有就绪子集可启动；逐任务显示pending/in_progress与Command状态，部分失败不能显示全组已成功。Mission目标executing也不等于每个Task正在运行。

预览缺验收/依赖有环停prepared或draft，错误定位行；可保存草稿。关键内容修改返回prepared，清confirmedPlanRevision，旧Operation不可复用为新意图。双击确认/执行返回原操作记录；超时显示unknown并提供P09核对，不换ID重发。取消向导只关草稿；撤销未投递授权需确认未submitted；投递后停止按第11节核查。未接入草稿存储时“保存草稿”禁用，并说明可由后续原型演示，不写“保存成功”。R06/07/11，AC04/09/10/13/15/16。

### 5.3 结构化实例（设计示例，非真实执行记录）

```text
Project：客户管理改造（既有已注册项目）
Mission：slug=crm-options；goal=比较三种客户资料管理方案
scope=需求与选型；exclusions=不编写代码；priority=P1
knowledgeVersionIds=[K2示例]；teamVersionIds=[产品团队v2示例]
expectedDeliverables=[现状清单, 三方案对比报告]
acceptance=[来源可追溯, 对比成本及风险, 独立审核列出结论]
constraints=[只读取已授权资料, 不访问生产系统]
Task A：现状梳理；角色analyst；前置=[]；必需成果=清单
Task B：比较方案；角色researcher；前置=[A]；必需成果=报告
Task C：独立核查；角色reviewer；前置=[B]；必需成果=审核报告
```

K2等是设计短别名，无实际UUID/已创建对象承诺。A、B每个Task仍要Submission和独立Review才能completed；C作为额外汇总核查任务，不能替代A/B各自的独立审核。C自身成果也由另一实际独立Reviewer审核，避免“审核任务可以自审”的漏洞。B在A仅review时保持pending。W01—W11以此例走查。

## 6. P04 团队配置与成员分工

```text
团队配置 [选择模板▾] [新建草稿]  团队：产品团队 / 配置v2
角色          职责                    审核角色       期望模型
analyst       梳理需求/引用来源          reviewer       [M ▾]
researcher    对比方案/提交报告          reviewer       [M ▾]
reviewer      独立核对标准及成果版本     other_reviewer [未配置]
协作规则：[先交付再审核；跨团队问题交指挥者；返工保留历史]
审核策略：[实际执行人与审核人独立，核对作者集合及会话证据]
[保存为新配置版本] [查看影响预览] [应用到新计划]
在途任务仍引用v1，应用v2须明确变更，不自动替换
成员分工：任务B / 候选W / 实际身份已核实 / 分配attempt 1
期望模型 M（已记录）；实际模型 unknown（未接入）
[应用模型：禁用，宿主读写/生效接口未核实] [高级执行详情]
```

字段：Team.name/roles/collaborationRules/reviewerPolicy/currentVersion；RoleSpec.key/responsibilities/expectedModel/reviewRoleKeys；TeamVersion.immutableRoleSpecs；Assignment.actor/phase/expectedModel/actualModel/modelEvidenceRef。模板不是运行成员清单；成员只来自实际Assignment和真实Binding，不从角色名生成Session。模板可同workspace跨Mission复用，任务组结束不删团队。

空态：“还没有团队配置。先选模板，再确认每个角色负责什么、由谁独立审核。”保存需角色key唯一、职责非空、审核角色存在且策略可满足独立性。草稿可未选模型；模型选择器仅宿主真实提供目录时可选，否则显示未接入并允许在expectedModel记录期望说明，不能捏造已支持模型清单。保存新版本为准备；预览受影响计划，人工确认后仅应用选中计划版本，运行任务走Change。权限/存储未接入禁用保存/应用并保留表单；并发冲突显示旧/新版本。取消编辑不改已引用版，重试查询原Operation。模型应用即使将来有写接口，也须真实actualModel证据匹配才能显示生效；当前全为unknown。R04，AC07/13/16；W05/W14。

## 7. P05 任务管理、依赖、提交与返工

```text
任务管理 [列表] [看板] [依赖]  筛选：任务组/负责者/状态/原因
A 已验收 → B 待审核 → C 待开始（前置B未通过）
任务B：比较方案    标准修订1 / 背景K2 / 负责人W attempt 1
[计划] [执行] [成果与审核] [历史]  [高级执行详情]
前置A：当前版本已独立通过；后置C：仍锁定
状态：待审核 review；“提交已记录，等待独立审核，不计入已验收”
成果：报告 V1 / hash h1 / 证据：设计走查 / 未执行：真实GUI
[查看提交清单] [申请补充资料] [记录阻塞]
退回后：原因“缺少方案成本来源”；恢复条件“补来源并重新提交”
[读取退回意见] [重新领取返工]  [新版本提交：领取后可用]
```

列表列标题/状态/前后置/负责者/必需成果覆盖/阻塞原因/下一步；看板只是同数据另一视图。状态精确对照：pending待开始、in_progress执行中、review待审核、completed已验收、blocked已阻塞；blocked+最近Review rejected派生“已退回”；cancelled仅历史读展示，不提供当前CLI不存在的取消命令。blocked不是failed，停请求也不是任务取消。

领取需全部依赖completed且当前版本独立审核有效、Mission执行授权、真实身份和基线有效、无活跃旧分配；旧CLI只查completed，本轮设计要求人工/未来适配门补偿，不能宣称现tracker已强制全部条件。依赖review时按钮禁用：“前置A仍待审核，通过后才能开始。”依赖详情列来源/版本/标准，而非看绿线猜已完成。

提交准备：选择必需DeliverableVersion，填写Submission.summary，列证据与未执行项；校验文件可访问、不可变快照/sha256完整性、全部requiredDeliverableIds覆盖、acceptanceRevision与背景冻结。确认面板显示manifestHash和作者/版本清单，“提交后进入待审核”；执行写Submission及Task review，不显示已完成。未来快照存储未接入时目标提交按钮禁用；旧CLI路径提交入口须标“兼容提交，版本绑定未核实”，不能混成verified。空成果提示“尚未提交必需成果，先添加文件和证据”，缺文件不当空文本。

Reviewer看到P06版本与标准，只能独立身份审；无法验证独立性则independence=unknown并阻止目标通过。通过必须覆盖全部版本/标准、hash一致；只有部分成果accepted，Task仍review。退回记录Review.findings和Reason.detail/resumeCondition，Task blocked、V1 rejected；旧记录只读。Worker先读意见重新领取新attempt，再创建V2和新Submission round，不能原位改V1或直接blocked→completed；独立复审后才解锁C。

阻塞表单映射Task.blockReason的code/detail/responsibleActor/resumeCondition/attempts/evidenceRefs，可选资料缺失、权限不足、工具失败、依赖未通过、定义歧义、宿主/模型不可用、超范围；模型中的领域原因码是目标设计，当前CLI仍中文错误。保存阻塞不证明会话已停止。取消/重分配入口显示“需核查现执行者”，旧Assignment保持占用，只有停止/交接有证据才superseded并新增分配；现CLI无对应命令，禁用真正取消/重分配并说明需后续实现。

R03/09/11，AC04/05/06/10/16；W06—W11/W13。已完成任务改要求走Change并建后继修订Task，当前CLI无reopen，不手改完成记录。

## 8. P06 独立交付物目录与版本验收

```text
交付物 [任务组▾] [类型▾] [状态▾]   搜索成果/任务
报告  / 方案调研 > B / 当前V2待审 / 提交人W / 提交时间
┌ 成果详情：报告                   [打开允许访问的文件] ┐
│ V1 rejected：h1；退回意见：来源不足；[历史证据]         │
│ V2 submitted：h2；完整性verified/或legacy_unverified   │
│ Submission U2：必需成果2/2、标准rev1、背景K2、manifest │
│ 测试/走查证据：位置；未执行：真实GUI                   │
│ Reviewer R：实际身份/独立性verified，来源[谱系证据]    │
│ [逐项通过/不通过]  意见[_____________]                │
│ [预览审核结论] [确认通过本次提交] [退回并说明修改项]   │
└─────────────────────────────────────────────────────┘
“仅审核此提交的指定版本。新版本不会自动继承本次通过。”
```

目录是Deliverable逻辑项，版本是DeliverableVersion，不用路径当版本ID；清单由Submission冻结，Review绑定submissionId/deliverableVersionIds/acceptanceRevision/evidenceRefs/reviewer与workerActorRefs。展示type、originalPath/immutableLocator、authors/submittedAt、hash、integrity、标准、证据、决定时间及审核历史。

空态：“还没有交付物。请从任务提交成果，文件存在不代表已验收。”文件无权限/非文本不支持预览时提示限制并保留元数据，不虚构已打开；当前bridge仅有限项目内UTF-8文本能力，未来非文本查看须能力门。历史路径保留“历史账本通过，版本绑定未核实”；本次取hash不能证明过去版本。没有不可变快照时integrity=legacy_unverified，禁用目标verified审核，不能一键升级历史。

准备审核逐条标准与成果，人工确认精确manifest和结论后提交；真实Reviewer身份不同于任一作者/执行actor，unknown不允许通过。前后重新计算版本hash，漂移/标准revision改变则显示“内容已变化，请重新生成提交”，保留原结论并记录失效原因；不是改掉原approved。重复审核查询已有Review，不生成第二个决定；并发旧revision拒绝并刷新。取消审核保留未提交意见，不写通过；返工依P05。

最终通过Task完成后，任务组关闭页仍检查全任务、必需成果可访问、开放Decision/Change及unknown Command；“还有1条投递结果未知，暂不能关闭”。确认关闭与归档分别记录人及证据；当前CLI finish门更保守，不能靠取消或例外绕过。R09/07，AC05/06/14/15；W08—W11/W15。

## 9. P07 项目动态与 P08 决策/变更处理

### P07 动态线框

```text
项目动态 [任务▾] [人员▾] [时间▾] [仅需处理]
10:20 B已退回（已确认；来源：审核账本；采集10:21）
发生：报告缺少成本来源；影响：C继续等待；下一步：W补来源
[查看V1审核] [进入返工任务] [需要人工决策？]
10:22 背景K3已发布（已记录；通知结果unknown）
影响：B仍按K2执行；下一步：评估是否切换 [查看变更]
[展开高级原始事件] 覆盖：账本窗口/已载入会话；非完整审计
```

Activity.objectRefs/kind/summary/source/confidence/occurredAt/observedAt/coverage/operationId定位来源；“影响/下一步”从关联任务/Decision/Change派生，无证据标未知，观察建议标签inferred且不冒充正式Decision。有限工具事件在高级折叠层，不占业务列表主体。空态“当前范围没有业务动态”，来源失败为“无法读取动态”，不能“暂无风险”；过期数据显示stale。筛选只读，不发送消息/启动会话，重复刷新不重放命令。R05，AC08/14；W15。

### P08 决策与变更线框

```text
决策中心 [正式待决] [已处理]   观察建议：单独入口
事项：是否将B切换到背景K3？ open
为何需要你：接口规范变化；B已有成果V1
已尝试：比较K2/K3差异；推荐：接受并补充报告
选项：沿用K2 / 切换K3 / 暂缓；影响：任务B、成果V1、负责者W
时间：需补调研；成本：未知；依赖：C继续等待
理由 [________________] [预览决定] [保存意见]
意见 accepted 后：执行更新尚未完成，未发送指令
[预览执行动作] [确认投递：能力未知时禁用] [查看结果]
变更应用：B基线 pending；成果复审 pending；通知W unknown
```

Decision.title/reason/attempts/options/resolution/impactRefs/status/decidedBy/decidedAt/commandIds；Change.diff/sourceRefs/oldBaselineRefs/proposedBaselineRefs/affectedTaskIds/affectedVersionIds/affectedAssignmentIds/impact/decisionIds/applicationRecords。推荐是options内设计内容，不新增recommendation持久字段。unknown time/cost保留null及unknowns，不拿0代替。

保存意见必须人工明确选项/理由和影响，open→accepted/rejected/deferred；仅保存Decision，不改Task、不投递Command。取消意见关闭表单而不关闭事项。明确投递另走Operation确认/能力/真实目标门，Command accepted后Outcome仍unverified，不能自动将Decision、Change和Task全关闭。重复/超时依第11节；正式决定变更用后继记录，不覆写旧意见。Change被接受后逐对象expectedRevision应用，记录applied/failed；部分失败显示partially_applied及剩余项，重算影响/人工补偿，不静默回滚宿主消息。资料版本/计划标准被更改须重新确认/必要时重新审核；沿用旧版本也须明确理由和基线记录。

无正式事项空态：“暂无需要你决定的正式事项。观察建议不会自动成为已批准决定。”权限或后端未接入时浏览可用、意见写入/投递分别禁用并写缺何能力。R08/10/12，AC11/12/17；W12/W16。

## 10. P09 高级执行详情

```text
高级执行详情  项目 > 任务组 > B > Assignment attempt 2  [返回任务]
任务事实：review（tracker，采集时间）  责任分配：submitted
实际会话：hostSessionId / 父ID / hostInstanceKey / [真实谱系证据]
关联：Binding verified/unknown；有效期；资料K2接收unknown
会话观察：running/或not_loaded；覆盖：仅已载入；不代表任务完成
模型：expected M（已记录） / actual unknown（未接入生效查询）
命令：operationId / requestId / 指纹 / submitted|accepted|unknown|failed
结果：unverified；[查看持久命令] [核对账本/真实会话/成果证据]
工具与日志：有限窗口；Token/费用：未知；[查看来源与局限]
[重试查询] [请求中断：有能力才启用] [重新投递：unknown时禁用]
```

字段来自Session、SessionBinding、Assignment、ContextReceipt、Command/Outcome、Activity；Session.hostSessionId必须实际查询，不能本地随机生成冒充宿主ID。入口为任务详情、团队成员行、项目动态；无绑定显示“尚无已核实执行关联”，允许观察真实会话但禁止对猜测目标控制。冷态不主动载入为统计执行；缺Token不补0。

执行查询只刷新投影；控制需当前root/cwd/谱系/continuable与能力可核对。中断前显示会话及关联任务影响、人工确认；accepted只显示“已请求中断，停止待核实”，Task不自动cancelled/completed。主会话或宿主重启先读账本/命令/真实谱系，保留Assignment占用；不能以idle/not_loaded静默接管。R03/04/05/11，AC10/13/14/16；W13/W14。

## 11. 核心操作契约与错误恢复

下表是各页共同实现规则（D），补足每个操作的准备/确认/执行、权限、失败、重复与撤销；不是现CLI已提供统一API。所有写动作需Actor可核实、作用域匹配、expectedRevision、能力检查及来源证据；旧CLI仅状态权威，新增版本/Assignment等尚未接入。未满足时保留可编辑输入并禁用对应控制。

| 操作/入口 | 输入校验与准备→确认→执行 | 失败、重复、取消/恢复及结果证据 |
| --- | --- | --- |
| O01 保存目标/背景草稿 P01/P02 | project绑定；草稿可缺；准备内容，预览差异，确认写草稿；不执行研究/任务 | 冲突保留两版；同ID查询；关窗不改原值；证据为新revision/SourceRef |
| O02 调研 P02 | 明确目标/允许来源/研究人；先计划预览，再人工确认，真实宿主可用才提交Command | 访问失败列缺口；无能力禁用；unknown先核账；取消已投递需查停止；Outcome及带来源草稿才证明结果 |
| O03 发布背景 P02 | 来源/contentHash/确认者完整；草稿→确认→新KnowledgeVersion confirmed | 重复返回版本；并发不覆盖；取消仍draft；产生Change影响，Receipt不自动received |
| O04 计划保存/生成 P03 | 分字段草稿→人工编辑建议→保存draft/prepared；生成只准备，不发执行任务 | 存储未接入禁用；无生成能力允许人工拆分；DAG错误定位行；放弃草稿不停止既有执行 |
| O05 确认/执行计划 P03 | 字段/版本/DAG/独立审核分工有效，prepared→confirmed；显式执行重查能力/依赖/唯一分配才submitted | revision变更撤确认；同ID同载荷不重发、异载荷拒绝；unknown不换ID；未投递可撤授权；分任务显示Command和Task证据 |
| O06 保存/应用团队 P04 | key/职责/审核有效；新不可变TeamVersion准备，预览影响，确认引用到新计划 | 冲突重读；重复查询原版本；取消不改旧引用；在途需Change；actualModel缺证据unknown |
| O07 领取/阻塞/恢复 P05 | 有效依赖及身份；预览分配/恢复条件，确认后真实领取/Reason写入 | 已活跃禁止第二人；冷态不解锁；阻塞保留责任；中断未证实不重分配；结果看账本和Binding |
| O08 提交 P05/P06 | 必需版本/标准/基线/证据/摘要齐全，准备manifest，人工确认，执行后review | 缺文件/快照/漂移保持草稿；同操作返回Submission；撤回已提交需受控流程未接入则禁用；不通过关窗撤销；证据manifest及hash |
| O09 独立审核 P06 | 实际身份独立，manifest覆盖且hash/标准一致；逐条检查→结论确认→Review决定 | 自审/unknown/漂移禁止通过；并发旧标准拒绝；重复返回原Review；退回新attempt/V2/新round；证据为具体Review与版本 |
| O10 决策/变更应用 P08 | 选项/理由/影响→预览→保存意见；另行确认Command和逐对象应用 | 保存不发消息；partial显剩余及补偿；旧决定保留；unknown保留；证据Decision+Command+Application分别可查 |
| O11 中断/取消/重分配 P05/P09 | 核查原执行者/真实目标，人工确认影响，能力真实支持才请求停止/交接 | accepted非停止；STOP_UNCONFIRMED保持原Assignment；旧CLI无取消/重分配则禁用；停止/交接核实后新attempt；不因超时抢领 |
| O12 关闭/归档 P06 | 全范围任务及成果有效通过、可访问、未决与unknown处理；人工检查清单→确认→关闭后再归档 | 缺任一门阻止；同ID返回已存状态；取消确认不变更；历史/团队保留；当前finish严格全completed不得绕过 |

统一幂等：Operation唯一意图，确认快照/作用域/operationId/规范fingerprint，重复返回原记录；内容改变新意图和新确认，同ID异内容拒绝。当前普通control只有有限内存去重、管理reserve才有局部持久指纹，不能把此设计推广为当前全部按钮已有保证。

错误面板固定四部分：“发生什么 / 哪些状态已确认 / 仍未知什么 / 下一步”。明确提交前失败可failed；边界不明保持unknown（“请求结果无法确认，请先核对，不要重复发送”），Assignment继续占用。恢复按持久命令→锁内账本→真实会话/绑定→成果/Review证据核对；无查询接口交人工，不能用新ID重发。刷新投影不重放历史命令，数据回滚不能撤销宿主已收消息。没有已证实的未投递证据，不显示“一键重新执行”。

## 12. 完整文档设计走查与反例（未操作GUI）

以下为Worker实际完成的**文档设计走查**：逐步把输入代入模型和上述页面规则、检查预期状态与禁止动作。W编号是设计核对记录，不是GUI测试、API测试或真实拒审/超时记录；A/B/W/R/K2/V1均示例。

| 步骤 | 设计动作/输入 | 对照后的预期状态、提示与证据；对应页面/AC |
| --- | --- | --- |
| W01 首次进入 | 空Project只有目标，没有Mission | P01引导背景→计划，不要求Session；无任务不100%；Project.goal可编辑。AC01/14 |
| W02 调研与确认 | 允许资料A，无接口规范；提出研究计划并确认，假定将来真实能力可用 | P02来源缺口保留，研究结果先draft；人工确认hash后K2 confirmed；当前未接入时停草稿。AC02/13 |
| W03 结构化计划 | 按5.3填写目标/范围/排除/交付/标准/优先级/约束/资料/团队 | P03逐字段保存，Mission draft→prepared；未创建执行会话，拆分建议推断。AC09 |
| W04 预览确认 | 依赖A→B→C，团队v2，人工确认修订3 | confirmedPlanRevision=3；模型实际unknown不写生效；关键编辑撤旧确认。AC07/09/10 |
| W05 分工执行 | A由W1实际身份领取，独立审核人R1核实，K2有精确接收证据（仅假定设计输入） | Assignment active+verified Binding，A in_progress；只有回执真实才received，理解不推断。AC03/07/16 |
| W06 依赖反例 | A提交review且说“完成”，尝试启动B | B保持pending、无Command，提示“前置A待审核”；A文件存在不增加已验收。AC04/14 |
| W07 A通过、B领取 | R1真实独立且hash覆盖通过A；B再核基线后领取W2 | A completed，B新Assignment active，B in_progress；C继续pending。AC04/05 |
| W08 B首次提交 | W2提交报告V1/h1、摘要、标准rev1、证据、未执行GUI说明 | Submission U1冻结manifest；B review，V1 submitted；不解锁C。AC05 |
| W09 退回与返工 | 独立R2查成本来源不足拒审 | Review R1 rejected，B blocked显示退回；V1 rejected，Reason恢复条件可见；W2读意见后重新start，新attempt。AC06 |
| W10 再次提交 | 补来源成V2/h2，Submission U2 round2 | B review；V1/旧Review原样保留；旧通过/拒审不能沿用U2。AC06 |
| W11 复审与关闭检查 | 独立R2对U2完整通过，后续C独立完成且全部任务满足 | B completed/V2 accepted才解锁C；最终无开放事项/unknown且成果可访问才关闭；C也须独立审核。AC05/06/15 |
| W12 资料过期反例 | B在K2执行时发布K3；无K3接收回执 | Receipt currency outdated；不改B基线，Decision/Change选择沿用或切换，applied要逐项证据；unknown不补received。AC12/17 |
| W13 宿主不可用/重复超时反例 | 执行已submitted后超时，同ID再点；或冷态恢复要求换人 | 显unknown，查原命令/账本/真实会话，不重发；旧Assignment不释放；无能力禁用控制。AC10/13/16 |
| W14 模型与自审反例 | 模板写期望M无生效接口；W2尝试审批自己V2 | actualModel unknown、应用禁用；SELF_REVIEW阻止目标通过；只换标签不满足独立性。AC05/07/13 |
| W15 漂移/空态/动态反例 | 原路径h1变h2、账本仍completed；动态来源失败；空任务组 | 保留历史通过但版本不可沿用，受影响提交需新审；动态显示读取失败非无风险；空组不100%。AC08/14/15 |
| W16 意见/命令反例 | 保存接受范围变更意见，未投递或Application一项失败 | Decision accepted但Command仍未产生/Outcome未核实，Change partial不能applied；不自动改Task。AC11/17 |
| W17 校验反例 | 计划漏验收、依赖缺失/自环/跨组、两人并发修改 | 保存draft可行；确认禁止并定位错误；revision冲突保留输入/重读再确认，无重复活跃领取。AC04/09/10 |
| W18 中断/归档反例 | 中断accepted但没有停止证据，任务未齐却想归档 | 保持原Task和Assignment；旧取消命令未接入禁用；关闭检查拒绝，不能靠前端关闭或缩分母通过。AC16/14 |

## 13. 逐项自检、真实证据与后继边界

| 强制标准 | 本文定位与人工对照结论 |
| --- | --- |
| brief6.1 首用/调研/结构化/团队/验收/三阶段/恢复/线框/高级入口 | 第2—11节全部；至少P01—P09九页线框，第11节12个操作逐门；文档覆盖，非产品通过 |
| brief6.2 两层架构与小白路径 | 第2节全局5页+项目7页；会话降至P09；普通主线不依赖技术词 |
| brief6.3 关键线框、字段、按钮、状态能力及文案 | P01—P09；禁用原因可见，各页空态/字段/来源状态均有说明 |
| brief6.4 分字段与实例、模型一致 | 第5.1表逐字段来自模型9索引/3字典；5.2预览确认；5.3明确设计实例；未给Mission发明title/deadline等字段 |
| brief6.5 各核心操作契约 | 第11节O01—O12，结合逐页校验/前提/阶段/失败/重复/取消/恢复/证据；未知存储写动作同样禁用 |
| brief6.6 多版本独立验收/返工/依赖/资料 | 第4、7、8、9节；W06—W12闭环；读取/接收不当理解，背景更新不当切换 |
| brief6.7 逐页R/对象/字段/AC、证据分级 | 第2导航表及各页末R/AC/W；第1/2节T/C/D/U与五种信任标签；没有把样例当真实GUI |
| 完整走查及反例 | 第12节W01—W18；首用→计划→提交→退回→复审全链，含宿主/依赖/过期/重复反例 |

验收完整编号索引：AC01→W01；AC02→W02；AC03→W05；AC04→W06/W07；AC05→W08/W11/W14；AC06→W09/W10；AC07→W04/W14；AC08→W15；AC09→W03/W04/W17；AC10→W04/W13/W17；AC11→W16；AC12→W12；AC13→W02/W13/W14；AC14→W01/W06/W15/W18；AC15→W11/W15；AC16→W05/W13/W18；AC17→W12/W16。

R01→P01；R02→P02；R03→P05；R04→P04/P09；R05→P07；R06→P03；R07→P01/P03/P06；R08→P08；R09→P05/P06；R10→P02/P08；R11→P03/P05/P09/第11节；R12→P02/P08。需求AC01—AC17均在逐页或W表对应。P0先P01/P02/P03，P1团队/任务/成果，P2动态/决策/完整知识变更；基础来源/确认/版本/独立审核门不因分期省略。P3仅建议推断，不把自动调度作为本轮交付。

真实执行记录：session_trace确认身份/直属；实际prompt、status、Get-Location、两次Get-FileHash；start-task输出“已启动 UX-001”，list-tasks显示UX in_progress，PROD/ENG completed，UI/QA pending，CLI_EXIT=0。上述身份/领取/只读CLI命令正常返回；后续结构自检首次非零及修订重跑见下方记录，不冒称全程零错误。手写文件仅本文，账本/事件由CLI更新。

实际自检方式：已人工逐项对照已审模型第3/4/5/6/9节及需求AC01—AC17，完成W01—W18文档走查；提交前另作只读结构/本地链接/身份依赖/hash检查并记录输出。结构检查只证明可定位及采样状态，不替代独立Reviewer对交互正确性的审核。保存/自检后才正式complete-task --needs-review，不自审；提交结果以后续真实账本为准。

实际结构自检输出：

```text
首次检查：missing AC13；exit 1（编号此前以AC02/13简写，已补完整AC编号索引）
修订后重跑：
PAGES=9;OPERATIONS=12;WALKTHROUGH_ROWS=18;AC=17;LINKS=13;STRUCTURE_LINKS_GATE_HASH=PASS
UTF8_BYTES=44469（追加本记录前）
workbench-upgrade | active | 40% (2/5 tasks)
completed: 2 | in_progress: 1 | pending: 2
- UX-001 [in_progress] 小白使用流程与页面交互方案
CLI_EXIT=0
```

检查逐一定位P01—P09、O01—O12、W01—W18和AC01—AC17，Test-Path验证13个本地来源，读取账本核实ENG已通过与UX唯一身份并重算模型hash无漂移；未把首次失败隐藏成通过。提交后不继续修改审查版本，正式使用 `team.cmd complete-task workbench-upgrade UX-001 --summary "九页线框与字段模型对齐;十二操作三阶段恢复;十八设计走查含退回复审;非GUI测试;请求独立审核" --artifact artifacts/interaction.md --needs-review`，实际结果由CLI回读与回报提供。

剩余风险：新存储与不可变成果快照/保留权限未选定；模型读写/实际生效、精确版本接收、投递结果查询接口均unknown；身份依靠实际谱系与流程、非认证隔离；旧CLI不具备目标完整版本/幂等/取消/重分配；部署版本与GUI现场可用性未验证。后续工程落实接口门，UI-001制作明确标演示数据/未接入动作的高保真原型，独立Reviewer审核本稿，QA再按Commander附加UI通过门核查。本文不写其他Worker文件，不改插件/安装包，不实施迁移。

未执行：真实GUI点击/浏览器自动化、HTML原型、产品端到端/API投递测试、真实自动调研或精确接收、模型切换、故障注入、迁移和自动调度。W表是设计核对，不是实际系统测试通过。
