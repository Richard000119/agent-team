# workbench-upgrade 工程与质量委派简报

## 1. 本轮职责与交接状态

本报告仅为 ENG-001 / QA-001 提供 Worker 与独立 Reviewer 的具体任务 brief，由 Commander 创建并路由真实成员。Lead 未领取任何任务、未代写工作产物、未启动成员、未改账本；本轮唯一指定写入文件即本报告。所有启动均等待依赖正式通过及 Commander 人工路由，不自动调度。

- 本轮只交付需求、数据模型、交互设计、高保真原型和迁移/试用方案，不开发或安装插件、不改安装包、不运行调度服务、不申请密钥。
- 只读检查工作区插件源码，不据此声称已安装 GUI 的同版本功能已运行或通过现场测试。
- 角色与 CLI 是协作约定，不是权限隔离；项目锁也不隔离并发源码修改。
- 本报告不是 ENG/QA 完成产物或审核通过凭证。不运行会写其他报告/状态的 `report`、`start-task`、`complete-task` 或 `review-task`。

### 真实会话映射

| 组织角色 | 实际会话 ID | 状态/依据 |
| --- | --- | --- |
| Commander | session-20913093-3207-435d-bc7b-8d84f13fde04 | 用户指定 parent，且本会话 session_trace 确认直接祖先 |
| 工程及质量协调 Lead | b926b624-ec44-4633-94a1-327089715d64 | session_trace 返回当前会话；无后代 |
| ENG-001 Worker | 4680d67e-4f71-47dd-a075-04fd570add22 | Commander于2026-11-20路由真实创建结果；账本assignee为ENG-001-architect-4680d67e-4f71-47dd-a075-04fd570add22，09:57:37+08:00已in_progress |
| ENG-001 Reviewer | 7dfb9c38-a16c-445c-97c0-2275ba4ea72f | Commander已路由真实创建结果，按第5节独立审核；与Worker不同会话，结果待路由 |
| PROD-001 独立Reviewer（上游门证据） | af6ff4d5-d08a-4604-8004-6d53b1296597 | 已实际读取产品审核报告及任务账本，approve时间2026-11-20T09:55:50+08:00 |
| QA-001 Worker | 90357e9e-3d5a-49b8-9ef9-8ee79b54ba93 | Commander最终路由已创建，使用第6节brief；Lead回读时仍pending未领取，由Worker自行复核双门并start |
| QA-001 Reviewer | d9fa9cf9-5ae1-4615-8719-2ac289fb4a44 | 2026-11-20T11:17:44+08:00正式approve；Lead已读审核全文及账本，Worker不同真实会话，设计与有限试用证据通过 |

Worker assignee 使用 `<任务>-<角色>-<实际session-id>` 等稳定唯一标识。Commander 保存真实工具返回、父子关系和映射，再路由给 Lead；不要把角色名当实际会话 ID。执行层级全部为 Commander 直属，Lead 不创建孙会话。

## 2. 已读输入、现状证据及限制

已读取：

- [README](<README.md>)、[AGENTS](<AGENTS.md>)、[角色规则](<protocols/agent-rules.md>)、[团队配置](<teams/teams.yaml>)。
- [项目目标](<projects/workbench-upgrade/goal.md>)、[任务账本](<projects/workbench-upgrade/tasks.json>)、[决策账本](<projects/workbench-upgrade/decisions.json>)。
- [工作台原文快照](<projects/workbench-upgrade/inputs/工作台.md>)全文、[六项反馈与本轮范围](<projects/workbench-upgrade/inputs/用户反馈与本轮范围.md>)、[产品委派报告](<projects/workbench-upgrade/reports/product-delegation.md>)。
- 用户所指 `inputs/工作台.md` 是项目内相对路径；根目录同名路径不存在，已定位并实际读取上述项目快照，不冒称根路径存在。输入范围文件给出的快照 SHA256 是来源记录，本 Lead 未自行重算，不标为已独立校验。
- 已实际执行并完整获得 ` .\team.cmd prompt team-lead workbench-upgrade --team engineering` 与 ` .\team.cmd prompt team-lead workbench-upgrade --team qa` 输出；命令正常返回，无非零退出报告。两份提示均要求只编写 brief，交给 Commander 创建实际 Worker/Reviewer。

### 当前源码基线：v0.5.1，不是文档旧 v0.4.0

| 实际只读证据 | 对分派与审核的意义 |
| --- | --- |
| [index.js:21–22](<plugin/dsh-agent-team/src/index.js#L21-L22>)：明确版本 0.5.1 和能力列表 | 文档 v0.4.0 仅历史参考；源码声明不能代替运行时探测 |
| [index.js:45–85](<plugin/dsh-agent-team/src/index.js#L45-L85>)：根会话工作区校验、真实后代查询、continuable 成员消息/中断、内存去重窗口 | 当前不只是观察；但接收/中断请求不等于任务完成，内存去重不等于跨重启 exactly-once |
| [index.js:87–108](<plugin/dsh-agent-team/src/index.js#L87-L108>)：确认后的 provide-context/request-rework 下发，submitted/accepted/unknown | 显式管理控制已存在代码；unknown 不自动重发，不可升级成已完成或可靠后台调度 |
| [manager-store.js:5–18](<plugin/dsh-agent-team/src/manager-store.js#L5-L18>)：工作区背景字段、手工决策与命令元数据、requestId/fingerprint、unverified outcome | 映射已有管理数据，不凭空设计成已有 Knowledge 版本或正式 Review/Decision 全流程；既有管理元数据不可覆盖运行时观察 |
| [bridge.py:23–24](<plugin/dsh-agent-team/src/bridge.py#L23-L24>)、[快照/产物读取](<plugin/dsh-agent-team/src/bridge.py#L82-L106>)及[文本产物限制](<plugin/dsh-agent-team/src/bridge.py#L149-L164>) | bridge 命令白名单不等于全部 CLI；快照保留最近最多100条事件；产物读取限制256KiB UTF-8普通文件，不能概括为任意文件预览 |
| [observe.js:10–15](<plugin/dsh-agent-team/src/observe.js#L10-L15>)及[58–84](<plugin/dsh-agent-team/src/observe.js#L58-L84>) | 只观察已注册工作区/已载入会话自身事件，不加载冷会话；无任务/Run绑定，不从文本推断业务阶段；存在覆盖缺口 |
| [client.js:529–589](<plugin/dsh-agent-team/src/client.js#L529-L589>) | 已有结构化 add-task 字段、显式 Commander 创建/恢复/确认发送、成员操作代码；不把“任务组结构化计划”“团队角色模型配置”自动判为已完整实现 |

以上为源码阅读证据，不是实际 API 调用、插件现场操作或 GUI 点击证据。后续 Worker/Reviewer 必须自行核实与引用其读取时的真实代码，区分工作区源码、运行中安装版本和设计目标。

## 3. 启动门与 Commander 路由顺序

初稿读取的账本快照五任务均pending；以下是2026-11-20T09:58+08:00收到Commander路由后的实际回读更新，不将旧快照作为现状：

- 已阅读全文[PROD独立审核报告](<projects/workbench-upgrade/reports/product-PROD-001-review.md>)并回读[任务账本](<projects/workbench-upgrade/tasks.json>)：PROD-001 completed，review.approved=true，reviewer=PROD-001-reviewer-af6ff4d5，审核时间2026-11-20T09:55:50+08:00，且review_history一致；正式产物登记为`artifacts/requirements.md`。
- 产品独立审核报告标明实际Reviewer完整session、不同Worker会话、正式review CLI结果及审核对象SHA256 `1FD836FE46FBABCD03A5D2F6535CF52722DAE74399CADAA04BCE3657A8CA5A7B`；本Lead本轮读取了该报告，但未重新计算需求哈希或替代ENG Worker对需求全文的依赖检查。
- Commander已创建真实ENG Worker并下发本报告第4节。账本显示ENG-001于2026-11-20T09:57:37+08:00自行领取为in_progress，晚于PROD正式审核；assignee与上表对应。依赖门的账本/审核证据满足路由要求，不代表ENG产物已提交或已审。
- 后续ENG路由更新：已实际阅读全文[模型设计](<projects/workbench-upgrade/artifacts/data-model.md>)并回读账本，确认ENG于2026-11-20T10:05:42+08:00提交review，产物登记`artifacts/data-model.md`，review=null，尚未通过。Commander已创建上表独立Reviewer，等待其真实结论；UX/UI/QA依赖门不解除。
- Lead快速复核：文档可见12对象字典与辅助对象/ER、身份及权威源、状态门/幂等恢复、逐字段v0.5.1迁移回退、S01—S12设计场景和第9节UX引用索引，结构上具备第4节要求的交审材料。自检`OBJECTS=12;SCENARIOS=12;LINKS=26`是Worker记录，不代独立审核；本文不据此approve。Commander转交模型SHA256 `F452D8037376F31A9695122C02A0133D4360B7F9A828143D2559FF298AD1387B`，Lead未重算，由独立Reviewer核验审核版本。
- 无需重复创建/领取ENG，不修改模型；待独立Reviewer结果由Commander路由后继续协调。

1. **ENG-001 硬门**：PROD-001 为 completed，存在真实独立通过审核、可读取正式需求产物，且审核对应当前版本。仅 Worker 自称完成、文件存在或进入 review 不够。
2. ENG 通过独立审核后，Commander 才向产品团队解锁 UX；UX 正式通过后再启动 UI 原型。
3. **QA-001 双硬门**：UX-001 completed 且独立审核通过；**UI-001 也 completed 且独立审核通过**，并可读取实际可交互原型和审核记录。账本 QA depends_on 目前只有 UX-001，CLI ready 即使显示 QA 可用，也不满足额外 UI 人工依赖门。
4. 本 Lead 不擅自修改 depends_on。Commander 必须逐项核查双门并显式路由后才让 QA Worker start-task；保存 UI 审核与启动先后依据。门槛不满足则等待，不预先编造 QA 产物。
5. 每次派发均重读最新账本、assignee、会话存活状态和审核覆盖版本；已有活跃成员时不重复启动、不静默抢占。

## 4. ENG-001 Worker brief（门槛通过后交付给真实 architect）

### 身份、输入、输出与范围

- 任务 ENG-001；团队 engineering；角色 architect。Commander 生成 ` .\team.cmd prompt worker workbench-upgrade --task ENG-001`，连同本节交给真实 Worker；依赖满足后由 Worker 自行 start-task 一次，Lead/Commander 不代领。
- 必读：已审核 PROD 需求及其审核记录、目标/最新账本/决策、项目内两份输入、角色规范；只读核查 `plugin/dsh-agent-team/src` 中 index、bridge、manager-store、observe、client 及必要相关模块；必要时只读核查实际 tracker 定义，不按变量命名猜语义。
- 唯一主要产物：`projects/workbench-upgrade/artifacts/data-model.md`；提交 CLI 使用项目相对路径 `artifacts/data-model.md`。本轮仅设计，不编写实现、迁移脚本或改现有数据。
- 若 PROD 输入不完整、已审要求冲突、源结构/身份无法确定，立即向 Commander 报告，不自己补写产品产物或扩大范围。

### 必须满足的具体设计与验证标准

1. **12类对象字典及 ER**：Project、Mission、Task、Team、Assignment、Session、Knowledge、Deliverable、Review、Decision、Activity、Change 全覆盖。每类有业务语义、主键/作用域、必填字段/类型、关联/基数、唯一性、创建/更新来源、删除/归档规则；ER 图可用 Mermaid，附文字关系说明供无渲染环境阅读。辅助版本/接收/成员对象可增加，但不替代12项。
2. **Project/Mission 不混淆**：当前长期工作区映射 Project，现 tracker `projects/workbench-upgrade` 作为任务组使用，CLI仍称 project；明确这只是当前适配语义，不宣称独立 Mission 模型已上线。给稳定 workspace/project/mission/task 身份映射，处理重名 slug、多工作区和旧 ID 冲突。
3. **权威源矩阵**：区分 tracker任务/依赖/审核、管理背景/命令元数据、宿主注册工作区/真实会话、文件版本与设计新增对象；逐字段说明读写所有者、冲突优先级、投影缓存与刷新、未知/过期/未接入语义。不得以会话状态覆盖任务账本，或以回复/文件存在代替验收。
4. **关联与追溯**：任务—多次 Assignment—真实 Session、团队跨 Mission 复用、任务—多版本 Deliverable—Review；知识版本与具体分配接收记录；Change影响任务/成果并关联人工Decision；Activity记录来源与证据位置。关联缺失标未知，不根据自然语言猜造绑定；收到资料不等于理解。
5. **状态迁移表**：分别定义任务、分配、交付版本、审核、任务组、变更/决策、上下文接收与命令生命周期；至少覆盖准备/确认/执行分离、前置未通过、blocked≠failed、退回返工、多轮复审、取消/重分配、过期知识、主会话/宿主不可用。注明哪些是当前状态，哪些是目标状态及映射，不把新状态写成已支持。
6. **不可绕过的不变量**：未全部依赖审核通过不可执行；Worker与Reviewer身份独立；审核绑定具体成果版本/证据；已审版本改变后不能沿用旧通过结论；运行会话不证明任务执行；所有任务回复完成不证明项目可归档。状态转换标明操作者、前置条件、失败码/原因和审计证据。
7. **幂等/并发/恢复**：明确操作ID、作用域和指纹、重复同载荷/异载荷行为、提交与投递边界、超时unknown与人工核查、跨重启恢复和重放规则、并发编辑版本冲突。列当前内存控制去重与持久管理命令去重的差别、实例内串行化/CLI锁范围及不足；不宣称 exactly-once、安全边界或持久调度已实现。
8. **v0.5.1渐进兼容映射表**：每行列实际旧字段/文件/API或明确当前缺失、目标对象字段、转换规则、默认/未知标记、来源证据、兼容读写策略、风险、验证与回退条件。覆盖 tracker project/tasks/review_history/artifacts/events、工作区管理 context/decisions/commands、真实会话与观察数据；路径字符串不凭空变为已验证版本化交付，手工技术决策不直接等于有审批状态的Decision。
9. **场景推演**：用标“设计示例”的数据走通一项任务提交—退回—新版本—独立通过，以及重复请求、超时后恢复、多工作区同ID、历史数据缺字段、会话冷态/缺失、变更影响已执行任务等反例。列输入、预期状态/关联和验证方法；这不是已运行迁移测试。
10. 附需求追溯表：账本标准及已审需求→字典/关系/状态/迁移段落→场景证据；列未决问题与能力缺口，不把假设写为现实。

### 提交交接

Worker 文件保存后通过真实 CLI `complete-task workbench-upgrade ENG-001 --summary "..." --artifact artifacts/data-model.md --needs-review` 提交，不直接宣称完成。向 Commander 返回实际 session/assignee、输入版本、产物定位、逐条自检、真实命令与退出结果、未执行测试及剩余风险。Commander 将原始结果路由 Lead，再创建独立 Reviewer。

## 5. ENG-001 独立 Reviewer brief

- Commander 生成 ` .\team.cmd prompt reviewer workbench-upgrade --task ENG-001`，附本 brief、最新账本、已审 PROD、Worker原始证据与模型全文。Reviewer 必须与 architect 为不同真实会话/稳定身份，不只看摘要。
- 审核报告指定 `projects/workbench-upgrade/reports/engineering-ENG-001-review.md`，由 Reviewer 自己写；Lead 不代写。
- 逐项审查第4节全部标准及账本原标准，写 pass/fail、模型具体定位、来源与实际复核动作。重点核对12对象/ER一致性、权威源、不伪造 Session绑定、版本化审核、幂等与unknown、真实v0.5.1映射和回退；独立重新读取关键代码而非照抄Worker表格。
- 先核实 ENG 启动时 PROD 通过审核的先后证据。硬项缺失、依赖抢跑、将设计当已上线、无证据的已通过状态、旧v0.4替代真实基线均应 reject，列可执行修订项。
- 只有证据充分才真实 `review-task ... --approve`，否则 `--reject`；reviewer身份不得等于assignee。保存命令反馈并回报 Commander→Lead。拒绝后由原Worker按CLI重新启动修订，依赖不解锁；只在新版本再次独立通过后路由UX。

## 6. QA-001 Worker brief（UX与UI双审核后才启动）

### 身份、输入与输出

- 任务 QA-001；团队 qa；角色 test_engineer。Commander 首先核验第3节双硬门，再生成 ` .\team.cmd prompt worker workbench-upgrade --task QA-001`；Worker复核后自行start-task。QA不是提前替产品画原型，也不是开发安装插件。
- 输入：已审需求、ENG模型、UX交互及各自审核；**已审 UI-001 可本地打开的实际原型与审核**；最新任务/项目/事件/决策/团队报告，Commander提供的真实Worker/Reviewer/session映射及工具路由记录；当前v0.5.1源码和原始反馈/桌面快照。
- 唯一主要产物：`projects/workbench-upgrade/artifacts/migration-and-trial.md`；CLI提交 `artifacts/migration-and-trial.md`。原始工具证据可在此文内用编号、时间、命令、结果节选与来源引用持久保存，避免无授权扩写其他路径。

### A. P0–P3可实施迁移工作包（只设计，不执行实现）

每个工作包必须包含：ID、阶段/目标、具体可实施内容与排除项、所依赖已审对象/流程/能力、负责角色、输入/输出、数据兼容方案、验收标准及验证方法、风险/回退条件、估算假设和人工批准点。不得只复制优先级标题或列愿望清单。

- **P0 产品基础/首次使用**：Project/Mission兼容层和标识、概览可行动信息、背景调研草稿与来源确认、结构化任务组与计划预览/人工确认、能力及证据标签。验证保存/生成不投递，未知能力不可伪装可用，旧tracker仍可读。
- **P1 团队/交付闭环**：可复用角色团队、Assignment/Session真实关联、依赖与人工门、交付版本、独立Reviewer、退回返工与恢复。验证依赖未审不能启动、同人不能自审、旧成果审核不覆盖新版本、重复投递与unknown可恢复。模型选择实际生效须明确宿主接口与证据，不能只检查配置值。
- **P2 治理**：决策中心、Change影响分析、Knowledge版本/接收、Activity管理价值及操作审计。验证背景变更不自动切换已启动任务、已提供不等于理解、观测建议与正式待决事项分开、跨项目关联可追溯。
- **P3 智能增强**：进度分析/风险提示/拆解优化/资源推荐/依赖发现；自动调度仅列未来可选宿主依赖和授权/幂等/恢复前置，不在本轮运行或承诺交付。必须区分推断建议与已证实事实，允许未知/人工驳回。

跨包给出依赖DAG/表、最小可演示增量、灰度兼容/回退策略、数据验证检查点，以及“不满足宿主前提则不进入实施”的明确门槛。

### B. 当前工作台真实试用证据

1. 使用本任务组当前实际记录核查：任务ID/依赖/人工UI门、唯一assignee、真实会话映射/谱系、产物存在与内容、提交记录、独立审核身份/版本、拒审返工及后继启动顺序。只记录实际发生者，不能为凑覆盖刻意改状态或捏造退回。
2. 在允许范围执行真实只读 CLI `status`、`ready`、`show-task` 等前先确认命令存在/参数；使用会话谱系/事件工具与真实文件阅读。每条证据记录编号、采集时间/时区、工具/精确命令、退出状态或工具返回、关键结果、关联任务/session/成果、证明范围及局限。账本状态只是采集时快照。
3. 区分三层：**CLI当前任务实际使用**、**工作区源码只读检查**、**独立HTML原型静态核查/实际交互**。第三层仅在真实发生时写交互动作、结果及证据；静态读HTML或打开文件不等于验证按钮或浏览器行为。独立原型不等于安装插件当前GUI。
4. **已安装工作台GUI现场操作**没有浏览器自动化能力时明确“未执行/无法由现有工具验证”；不把源码、CLI、会话消息、sidebar打开链接、设计走查写成GUI点击测试。若Commander/用户后来提供真实现场证据，注明操作者、时间、版本、步骤和证据来源，不能冒称QA本人操作。
5. QA自身提交/审核在报告编写时尚未发生：明确“本报告待提交/待独立审核”，不要提前写所有任务已通过或项目已完成。QA独立Reviewer检查提交后状态，最终全量归档由Commander核实。
6. 对账本中无法绑定真实session、缺少版本/哈希、审核证据不完整等，列为缺口；不要从自然语言/会话running推断事实。现有事件截断、冷会话不可见和源码/安装版本差异都要说明。

### Commander补充的真实试用线索（待QA自行读取复核）

- Commander在本报告编写期间通知：一次pwsh顺序运行status后list-tasks，先见pending:5，随后见PROD in_progress、其余pending。可能是Worker并发领取导致采样时点变化；**不得据此定论统计bug**。QA应记录采集边界，以同一固定快照比较汇总与明细，跨时点数据只作时序观察。
- Commander通知已真实运行bridge snapshot并保存[桥快照证据](<projects/workbench-upgrade/reports/bridge-snapshot.json>)，另有[Commander运行记录](<projects/workbench-upgrade/reports/commander-run.md>)及[用户现场观察指引](<projects/workbench-upgrade/reports/使用本次任务观察工作台.md>)。本Lead未在本轮读取这些新文件，不将通知升级为独立复核结论。
- QA须自行读取上述证据，核实命令/退出结果/时间/项目覆盖，并在QA执行时重抓最终可用snapshot、逐项核查五任务；不以旧运行中快照作为最终完成依据。QA自身审核前的快照仍不可证明QA已通过。bridge只读数据桥成功不等于GUI验收，观察指引也不等于用户已实际操作。

### QA预备路由补充（Commander于2026-11-20T10:40+08:00通知，非启动授权）

- Commander通知UX于10:23:42正式独立通过；UI Worker短ID87f51141已提交原型及说明，独立Reviewer完整ID为a0a7b2e2-ea45-4aec-a8b0-7d396d3edcc8，正在针对最终修复版本重跑VM交互。此处是路由消息记录，Lead尚未独立回读UX审核或UI最终审核；**QA仍等待UI正式approve及Commander最终路由，不创建/领取/启动QA**。
- Lead已实际读取[原型说明末段](<projects/workbench-upgrade/artifacts/prototype-notes.md#L53-L63>)：Worker曾有替身事件冒泡、querySelector测试缺陷，亦真实修复deliverables重复ID；其最终静态检查通过，但文中明确修复后未重跑整份替身DOM，需独立Reviewer补核。QA必须阅读全文63行及最终Reviewer证据，分清修复前后hash/脚本/输出，不能沿用旧VM通过结论证明最终版本。
- 原型静态/Node VM替身DOM均不是真实浏览器。支线筛选/视图未实现是Commander要求纳入的已披露范围限制，QA应定位说明原文并复核，不能扩写成所有入口均已交互实现。真实file URL持久化、视觉/窄屏浏览器、屏幕阅读器等未执行项应保留。
- QA须读取Commander新指明的`deployment-hashes.txt`、`baseline-node-tests-utf8.txt`及`commander-run`近期CLI多行截断记录（真实路径由Commander提供或glob定位）；Lead未读取这两份新增证据，不凭文件名声明通过。部署hash核查只证明相应采集时文件一致性，Node基线测试不证明新设计已上线；CLI多行参数截断须保留原始现象、影响、实际修正与回读，不当作成功完整保存。

### UI真实拒审返工线索（Commander后续路由，仍非QA启动授权）

- Commander通知UI于2026-11-20T10:44:44+08:00独立reject，原因为漏确认字段；原Worker于10:45:46自行重启并重提HTML/notes双产物，现由原独立Reviewer复审。QA必须自行读取最新账本review_history、events、[UI独立审核报告](<projects/workbench-upgrade/reports/product-UI-001-review.md>)及`ui-review-test.txt`独立探针（路径据真实文件定位），核对拒审→blocked→原Worker重新start→修订重提→原Reviewer复审的真实先后、身份与原因，不能仅写成设计案例，也不能在正式approve前宣称闭环通过。
- Commander给出的修订HTML SHA256为`C2F2DE5D03A0428C8B745BD9B1700459D38ADA40763E0596D9D88AAF84CA573A`，notes为`8AB5B34057B5A829448D3A6A2D2955DEFBD97BC95320806518338A60D86E5EF3`；Lead本轮未重算或读取探针，不把路由值冒充独立核验。QA须与最终审核绑定的双产物hash重新比对，保留原拒审证据，不用旧版静态/VM通过覆盖确认字段缺陷。
- QA依旧不创建、不领取、不启动；等待UI正式approve及Commander最终路由。复审后说明可能超过旧63行，QA应阅读全文最新说明，不能用原行数截断读取。

### QA正式最终路由与双门复核（2026-11-20T10:52+08:00）

Lead收到Commander最终路由后实际回读账本、读取[UX审核身份/结论](<projects/workbench-upgrade/reports/product-UX-001-review.md#L1-L12>)及[UI独立审核报告全文](<projects/workbench-upgrade/reports/product-UI-001-review.md>)，确认：

- UX completed、approved=true、reviewer=UX-001-reviewer-473d1c72、at=10:23:42+08:00，产物登记为`artifacts/interaction.md`。
- UI completed、approved=true、reviewer=UI-001-reviewer-a0a7b2e2、at=10:50:57+08:00；review_history保留10:44:44拒审及10:50:57通过。报告第6节记载重提10:48:26、最终双hash匹配、独立Node VM替身DOM28项通过及UI-R1关闭；第1—5节旧拒审/旧hash仍是历史，不与第6节最终结论混淆。Lead本次未自行运行VM或重算UI双hash，不将Reviewer证据冒充本人执行。
- 双依赖审核门已满足，且Commander显式授权创建QA Worker如上表；本次读取QA仍pending无assignee，Worker必须自行复核与领取，不能把会话已创建写成任务已开始。Lead不重复启动、不代领；现在等待真实QA产物和第7节独立审核路由。
- 复审通过仅本地原型设计范围，不解除静态/VM非浏览器、未实现支线、真实部署/GUI及file URL未验证等限制。既有QA证据要求仍全部有效。

### QA正式提交与独立审查路由

Commander通知QA于11:05:14提交；Lead随后回读账本，实际`updated_at=2026-11-20T11:05:13+08:00`、status=review、review=null，assignee对应上表Worker、正式产物登记`artifacts/migration-and-trial.md`。通知时间与持久化时间相差1秒，分别保留，不据此声称状态异常。

Lead已只读阅读全文[QA报告331行](<projects/workbench-upgrade/artifacts/migration-and-trial.md>)，快速核查可见10个P0—P3具体工作包、依赖DAG/兼容及回退门、真实CLI/桥快照/hash/谱系/双门与UI拒审返工证据、需求追溯、能力缺口及未执行清单；文首明确编写时80%且未自审。结构上具备独立交审材料，Lead不代approve、不修改Worker产物。Commander转交SHA256 `6D85977A0F25F656C1293AB05B5031E587028A063EE87421C28FB3E1B6E928A7`，Lead未重算，待独立Reviewer核验。真实Reviewer已按上表创建；等正式结论再经CLI生成qa团队报告，不提前生成通过报告或归档。

### QA审核完成与阶段交接（2026-11-20T11:20+08:00）

- 已实际读取[QA独立审核报告](<projects/workbench-upgrade/reports/qa-QA-001-review.md>)全文并回读[任务账本](<projects/workbench-upgrade/tasks.json>)：QA-001 `status=completed`、`review.approved=true`、reviewer=`QA-001-reviewer-d9fa9cf9-5ae1-4615-8719-2ac289fb4a44`、审核时间`2026-11-20T11:17:44+08:00`、review_history一致；项目元数据仍`active`，不把5/5任务通过写成已归档。
- Lead独立Get-FileHash实算`artifacts/migration-and-trial.md`为`6D85977A0F25F656C1293AB05B5031E587028A063EE87421C28FB3E1B6E928A7`，与QA Reviewer记录一致。QA Reviewer同时核实Worker/Reviewer会话不同、UX/UI双门先于QA领取、UI拒审—返工—复审历史保留、10个P0-P3包和有限试用证据边界。
- 已通过正式CLI写入`reports/qa.md`，仅生成qa团队阶段报告，未覆盖产品/工程报告。阶段摘要包含全部映射、双门、UI真实返工顺序、版本/hash、通过范围及未执行（真实浏览器/GUI、迁移、宿主模型/回执、自动调度等）边界。该CLI报告不等于finish-project，也不改变项目active。
- Commander仍需完成最终snapshot、五任务成果/未知项/关闭条件核验并自行决定归档；本Lead不执行finish、不追加QA审核或声称产品上线。

### C. 验收覆盖与能力缺口

- 建立六项反馈→需求→模型→UX→UI→迁移包→当前真实试用证据的追溯矩阵；不因原型演示看起来可用就判宿主能力已接入。
- 用例至少覆盖首次使用/调研确认、结构化创建、团队配置/模型生效边界、任务执行/验收、动态管理价值、依赖门、退回/重复/超时/恢复、窄屏与未接入提示。逐例标“已执行通过/失败/阻塞/仅静态检查/未执行”，给依据；不是所有用例都必须伪造运行结果。
- 能力矩阵每行列：当前源码证据、实际运行证据、观察/控制、已确认/已记录/推断/缺失/未接入、缺口影响、建议工作包、宿主依赖/人工动作。明确已有显式管理动作与尚未完成的全业务模型/流程，禁止一刀切“全只读”或“全部可控”。
- 工程可实施性审核需映射ENG模型与旧v0.5.1数据，避免P0-P3与数据迁移顺序冲突；不将CLI锁/约定宣传为安全权限系统、持久队列或守护调度。

### 提交交接

完成报告与自检后真实 `complete-task workbench-upgrade QA-001 --summary "..." --artifact artifacts/migration-and-trial.md --needs-review`。回报实际身份、双门证据、工作包/试用/缺口定位、命令结果、失败与未执行项。Commander路由Lead，再派独立Reviewer；本轮不以QA提交触发自动归档。

## 7. QA-001 独立 Reviewer brief

- Commander生成 ` .\team.cmd prompt reviewer workbench-upgrade --task QA-001`，交给非QA Worker的真实独立会话（可采用security_reviewer/独立质量审查角色）。读取全部相关已审产物、UI实际原型与审核、报告全文、最新账本和原始证据，不能只审文档排版。
- 审核报告：`projects/workbench-upgrade/reports/qa-QA-001-review.md`，由Reviewer负责。
- 逐项检查第6节和账本标准；**先核实QA start早于/晚于UX与UI正式审核的时间和版本**，双门任一未满足不得批准。账本ready不能替代UI额外门。
- 独立抽查真实CLI状态、产物及谱系/审核记录；核对会话不同、证据可定位、顺序真实、原型不是安装GUI、静态/文档走查未冒充实际交互；验证报告没有提前声称QA自身通过或项目归档。
- P0–P3每包必须有实作边界、依赖、验收和回退，P3自动化须明确后续研究与宿主依赖，不承诺本轮上线。关键事实无证据、虚构GUI操作、用旧v0.4迁移、门槛绕过、仅优先级标题均应reject并给可执行修订。
- 用真实review-task approve/reject与独立稳定身份提交，保存返回，回报Commander→Lead；拒审回原Worker重启修订再审。全部任务真通过后，Commander自行核实归档条件，本Reviewer不代Commander finish-project。

## 8. 等待路由及下一步

1. 本报告交Commander；当前不领取/代写ENG或QA，不启动任何成员。
2. PROD独立审核通过后，Commander将第4节与实际worker prompt、必要输入发ENG Worker；Worker结果回Lead，再路由第5节独立审核。
3. ENG独立通过后回产品团队执行UX/UI；Commander保存其审核证据，满足QA双门后才下发第6节。
4. QA回报经Lead核对后，下发第7节独立审核；修订始终回原执行者，不并发覆盖产物。
5. Commander回填实际成员session映射并路由产物、审核与阻塞，本Lead收到后才继续协调。当前状态：**委派准备完成，等待Commander路由，任务仍以实时账本为准。**
