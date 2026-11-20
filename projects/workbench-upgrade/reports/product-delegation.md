# product 团队 delegation brief

## 1. 范围、角色与执行约束

- 项目：workbench-upgrade；仅负责 PROD-001、UX-001 的分派、结果复核与独立审核协调。
- 本文件是委派简报，不是需求或交互产物；Lead 不领取任务、不代写 artifacts/requirements.md 或 artifacts/interaction.md，不手工改变账本。
- 已阅读 README.md、AGENTS.md、protocols/agent-rules.md、teams/teams.yaml、项目 goal.md / project.json / decisions.json / tasks.json，以及 C:/Users/Administrator/Desktop/工作台.md；已通过 `.\team.cmd prompt team-lead workbench-upgrade --team product` 获取实际生成指令。
- 本轮只设计不开发：交付需求、模型协同后的交互设计与审核证据；不得实现产品、修改已安装 DSH 程序包、安装 GUI 插件、虚构实际 GUI 验证或承诺自动调度。危险操作、删除、外部依赖、权限/输入缺失及跨团队冲突先报告 Commander。
- 当前深度 1/1，Lead 不创建孙 Agent。Commander 创建所有实际 Worker / Reviewer 直属会话，并路由其结果回 Lead。Worker 与审核人必须为不同实际会话/身份。

### Commander 补充路由（写入时收到）

- Commander 已通知原始输入快照保存为 `projects/workbench-upgrade/inputs/工作台.md`；Lead 已实际读取该快照开头，完整原始文档已从桌面路径阅读全文。Worker/Reviewer 优先使用项目内快照并自行完整读取、核对来源。Commander 消息提供哈希前缀 `39B8...`，此处不将截断值冒充完整哈希或 Lead 自算校验结果。
- PROD-001 账本因 team.cmd 管道字符仅保留第一项；本文“当前可用/待开发/宿主依赖”和“可检验验收标准与本轮只设计不开发边界”是必须通过的补充标准，不因账本截断而省略，Lead 不自行修改账本。
- Commander 将在 UX 后、QA 前追加独立设计原型任务，以覆盖桌面文档的关键高保真原型要求。UX-001 仅负责线框及交互，不能将线框冒称高保真；后续任务 ID/角色/依赖以 Commander 的真实账本为准，本 Lead 不提前认领或代写该任务。

## 2. 真实 session 映射与证据

| 组织角色 | 实际 session ID | 工具证据/状态 |
| --- | --- | --- |
| Commander | session-20913093-3207-435d-bc7b-8d84f13fde04 | 本会话 session_trace 返回的直接祖先；与用户提供的 parent 一致 |
| product Lead | eae78e6d-3a9b-48e9-91fc-b650b5555c9a | 本会话 session_trace 实际返回；无后代 |
| PROD-001 Worker | 90211e34-f632-4ccd-865c-383bcb3e0d30 | Commander 经 send_message 路由实际创建ID；Lead读取当前账本确认assignee PROD-001-analyst-90211e34、状态review、产物artifacts/requirements.md；不是Lead亲自创建证据 |
| PROD-001 独立 Reviewer | af6ff4d5-d08a-4604-8004-6d53b1296597 | Commander send_message路由实际ID及独立性；Lead已读审核报告并回读账本approved=true / PROD-001-reviewer-af6ff4d5 / 2026-11-20T09:55:50+08:00 |
| UX-001 Worker | 6f6c8f8a-2e15-4cea-a41e-f8258ecfcfff | Commander路由实际ID；最新账本assignee UX-001-researcher-6f6c8f8a-2e15-4cea-a41e-f8258ecfcfff、状态completed、产物interaction.md |
| UX-001 独立 Reviewer | 473d1c72-4997-4d1e-b2d7-4b846d89607c | Commander路由实际ID；账本approved=true，审核时间2026-11-20T10:23:42+08:00，报告product-UX-001-review.md |
| UI-001 Worker | 87f51141-3185-4ddc-b2d9-14e0b42a5763 | 同一原Worker返工后10:48:26重提，10:50:57复审通过，最新账本completed |
| UI-001 独立 Reviewer | a0a7b2e2-ea45-4aec-a8b0-7d396d3edcc8 | 同一独立Reviewer首审reject后复审approve；两次决定均在review_history保留 |

### 产品团队最新交付结论

PROD、UX、UI均completed且独立approve。Lead已读取UI审核追加第6节并回读账本：10:44:44拒审→10:45:46原Worker返工→10:48:26重提→10:50:57同独立Reviewer通过。历史完整保留。UI-R1在原型范围关闭：14字段预览、B任务摘要同步、持久化恢复及逐字段撤确认由Reviewer独立28项VM检查覆盖；非浏览器视觉或产品端到端通过。

最终HTML SHA256=`C2F2DE5D03A0428C8B745BD9B1700459D38ADA40763E0596D9D88AAF84CA573A`；notes SHA256=`8AB5B34057B5A829448D3A6A2D2955DEFBD97BC95320806518338A60D86E5EF3`。来自Reviewer双实现实算及Commander路由，Lead未复算/重跑。首次拒审旧hash不作通过依据。正式审核报告及ui-review-test.txt保留失败与修复证据。

UI附加审核门现已满足，Commander已路由QA Worker短ID90357e9e；完整ID未路由不推断。Lead不代写QA，不归档项目。真实浏览器/窄屏视觉/屏幕阅读器/file URL持久化兼容、插件API/宿主投递/切模/真实调研/迁移及未来AC端到端均未执行，非阻断原型支线风险继续有效。下方候选/拒审/等待门均为历史快照，当前以此及最新账本为准。

### UI真实拒审及返工门（取代下方候选快照）

- Lead已全文读取product-UI-001-review.md 71行并回读账本。2026-11-20T10:44:44+08:00正式reject，review_history保留approved=false及UI-R1反馈；原Worker10:45:46重新start，目前in_progress、review=null。null表示返工新审核尚未发生，不是历史拒审被取消。
- UI-R1：预览遗漏当前编辑B任务标题/任务验收以及slug、priority、constraints，仍能确认。原型必须展示当前readPlan全部14字段或等价清晰分组，并保持任务摘要与确认修订一致，编辑继续撤销旧确认。
- 独立Reviewer报告25项基础检查通过外，成功复现1项硬缺陷；缺陷复现成功不是验收通过。可重跑证据为reports/ui-review-test.txt，Lead未重跑，不将VM替身检查写作浏览器验证。
- 原Worker修复后须更新HTML/notes、真实回归记录与新hash并重新complete-task；同独立Reviewer复审。旧hash仅属于首次拒审版本，不转作新版通过证据。Lead不改原型、notes、测试或历史。QA继续等待UI新版本正式独立approve。

### UI候选只读复核（2026-11-20，等待独审）

- Lead读取prototype-notes.md 63行、HTML前55行并检索关键脚本/门控/存储引用，核对最新账本UI=review、唯一两个产物prototype.html与prototype-notes.md、review=null。不是全文源码审核、浏览器打开或视觉验证。
- 页面覆盖概览、背景、结构化任务组、任务、团队、动态/决策、交付物；演示/未连接宿主标签明确，真实控制入口禁用或说明；本地草稿使用localStorage，notes明确持久化/兼容局限。
- 关键风险：notes第59行披露重复deliverables ID已改outputItems，但修复后没有重跑整份Worker替身DOM测试；Commander已要求独立Reviewer对最终hash版本重跑关键VM交互，Lead不把旧VM结果套用到修复后的版本。静态CSS/VM都不是浏览器视觉、窄屏或file URL兼容验收。
- HTML hash `D5DFAE1FDFECF05A9139E5BFC26FECB5AA90414F806279E4CE70440A1FDB3B57`，notes hash `337A48F54D25EA12C14A93277ECB653B88F5CFCF2F19A63308F4B4F6F9DBEA6D`来自Commander路由，Lead未复算。未改任何成员产物或状态；待独审结论再正式CLI report刷新一致快照，QA继续等待UI审核门。

### ENG→UX 启动门证据（2026-11-20T10:10之后回读）

- Lead已全文读取91行 reports/engineering-ENG-001-review.md；Reviewer真实ID为7dfb9c38-a16c-445c-97c0-2275ba4ea72f，报告记载其与ENG Worker为不同Commander直属会话。
- 最新tasks.json确认ENG completed、review.approved=true、review_history一致，正式审核时间2026-11-20T10:09:21+08:00，正式模型路径artifacts/data-model.md。
- 模型SHA256 `F452D8037376F31A9695122C02A0133D4360B7F9A828143D2559FF298AD1387B`来自Reviewer前后独立实算及Commander路由，非Lead实算；status40%/ready仅UX为Commander实跑回报，Lead未重复命令。
- UX依赖门已释放，可由真实Worker自行检查、领取；没有把创建会话当已领取或完成。UX仍须核对模型语义、引用版本、unknown及未接入边界；本Lead未改任何Worker产物，不执行ENG。
- 此后状态以最新账本为准；下文原先“ENG启动/UX等待”与候选核验是历史快照。UI仍须UX独立approve，QA还须UI独立approve。

Worker assignee 建议采用 `<task>-<role>-<实际session-id>` 稳定唯一标识（当前 Worker 使用真实ID前缀稳定标签，见上）。所有实际映射须引用真实工具证据；PROD 已于2026-11-20T09:55:50+08:00独立审核通过，最新账本为completed。下方候选核验是提交时历史快照，不代表当前状态。

### PROD 正式通过结果（Lead回读）

- 已全文读取 reports/product-PROD-001-review.md（84行），逐项PASS、源码独立抽核及正式review CLI输出均有记录；已回读tasks.json确认approved=true、review_history一致。
- 审核需求SHA256为 `1FD836FE46FBABCD03A5D2F6535CF52722DAE74399CADAA04BCE3657A8CA5A7B`，来自Reviewer审核前后实算和Commander路由；Lead未另行算hash，不冒称独立实算。
- 仅通过需求设计审核，未执行GUI或未来AC。C源码可用边界、模型回执/知识接收/成果版本/幂等与迁移未决事项继续保留。
- 最新账本ENG已由实际assignee ENG-001-architect-4680d67e-4f71-47dd-a075-04fd570add22启动；本Lead不执行ENG，UX继续pending并等待其独立审核通过。


### UX 候选只读核验（2026-11-20，Lead）

- 已全文读取 `artifacts/interaction.md` 383行及最新 `tasks.json`；未修改交互产物或任务状态。账本确认UX为review、assignee为真实Worker稳定标签、唯一产物为artifacts/interaction.md，review仍null。
- 初步满足第6节：P01—P09九页线框，结构化任务组字段逐项对齐已审ENG模型，O01—O12操作契约，W01—W18设计走查和AC01—AC17索引；明确线框是设计而非高保真或GUI实测，UI-001负责后续HTML原型。
- 交互文档hash `BF223B69F765E9FE0633B56ABEC595436FF6C55AFFEBF596DBDDFB6B6EF9D0C2`来自Commander路由，Lead未复算。UX Worker报告结构自检记录首次AC13编号缺失后修订重跑PASS；这是Worker自检，不能代替Reviewer结论。
- 已更新映射：UX Worker=`6f6c8f8a-2e15-4cea-a41e-f8258ecfcfff`，独立Reviewer=`473d1c72-4997-4d1e-b2d7-4b846d89607c`。等待独立审核；UI/QA仍未启动，UX通过后才可按门路由UI及QA附加门。
- 审核重点已转告Commander：查模型字段精确路径、九页是否均含能力/来源/状态/文案、草稿/确认/执行和unknown恢复是否贯通、线框与高保真边界、文档走查不得被写成真实GUI验证；关注interaction第362—379行首次自检失败是否完整披露及hash/行数一致性。

### PROD 候选只读核验（历史快照）

- 已全文读取254行 requirements.md、21行 inputs/用户反馈与本轮范围.md 及最新 tasks.json；未修改 Worker 产物或账本。
- 初步覆盖完整：原始F1—F6与补充K1—K6分别追溯（第61—83行）、R01—R12能力矩阵（第85—103行）、12对象语义（第105—124行）、生命周期与事实边界（第126—155行）、AC01—AC17正反用例（第157—179行）、P0—P3及只设计范围（第181—212行）。可进入独立审核，Lead不代替Reviewer approve。
- 输入缺口已由 Commander 快照补齐：原始六项反馈与版本基线来源可定位；v0.4.0仅历史参考，0.5.1为源码基线而非已部署证据。初始第3节缺口为历史记录，现不再阻塞PROD。
- 审核重点：requirements第27/87行将“当前可用（C）”限定为源码支持，并非真实GUI可用；Reviewer需抽核源码引用和整条控制链，避免表头被误读为部署验证。第10节是Worker自报检查，Lead未重跑，不把F/K/AC数量或LINKS=PASS当需求正确性证明。基线23/23由Commander路由，属于代码/桥测试，不是GUI操作。
- 当前账本PROD=review、review=null、history空；ENG/UX/UI/QA均pending。ENG不能在独立审核通过前启动；UX仍锁定ENG通过，UI锁定UX通过，QA还需Commander附加UI审核门。


## 3. 当前依赖与输入缺口

读取时账本：PROD-001 pending、无依赖；ENG-001 pending、依赖 PROD-001；UX-001 pending、依赖 ENG-001。依赖链必须按审核完成推进，不能将 review 状态或 Worker 自称完成当作 completed。

**需 Commander 补齐/确认：** PROD-001 账本要求“六项用户反馈”，桌面文档提及原始“六大方向/当前方案”，但未单列原始六项反馈全文。请向 PROD Worker 提供原始六项反馈或其可引用出处；桌面文档“一、六个关键设计”不能未经说明就冒充用户原始六项反馈。若确无独立原始输入，Worker 应列缺口、请求确认，并按协议处理阻塞；不得伪称已覆盖。桌面文档引用 v0.4.0，ENG-001 账本要求 v0.5.1 兼容映射：需求应保留版本差异待核实标记，实际能力以可验证依据为准，不擅自确认版本。

## 4. PROD-001 Worker brief（可先创建）

### 身份与领取

- 任务 ID：PROD-001；团队 product；角色 analyst。
- Commander 先生成 `.\team.cmd prompt worker workbench-upgrade --task PROD-001`，连同本节和必要输入交给真实 Worker。
- Worker 先核对最新账本/已有 assignee；由 Worker 自行 `start-task` 一次。已有活跃执行者时先报告，不重复领取或静默接管。

### 输入

1. 项目 goal.md、tasks.json、decisions.json 及角色规范。
2. C:/Users/Administrator/Desktop/工作台.md 完整文档。
3. Commander 提供的原始六项反馈及出处（缺失时按上节处理）。
4. README.md、AGENTS.md 可用于当前 CLI MVP 能力证据；这不代表宿主 GUI 同名功能已实现。宿主或 v0.5.1 现状证据由 Commander 路由，缺失标“未核实”。

### 指定产物

- `projects/workbench-upgrade/artifacts/requirements.md`（complete-task 使用项目相对路径 `artifacts/requirements.md`）。
- 文档中附来源、逐项追溯矩阵、可复现的文档自检记录及未决问题。只写此任务产物；不代写 ENG/UX/QA。

### 验收标准

1. 原样保留账本要求：逐项覆盖六项用户反馈及桌面文档关键设计。分别建立原始反馈与文档关键设计追溯，不混淆两个“六项”；每项列来源、需求 ID、优先级、范围、验收用例与依赖/疑问。
2. 覆盖任务组、决策中心、独立交付物、知识版本与接收状态、任务依赖与异常恢复、变更管理；覆盖全局/项目页面分层、会话降为高级执行详情、小白“目标—团队—验收”主线和 P0–P3。
3. 每项能力必须分别记录“当前可用 / 待开发 / 宿主依赖”，并区分观察与控制、CLI 与 GUI、证实与推断；“宿主依赖”可以和“待开发”并列，但必须指明依赖接口/支持证据。无证据不得标当前可用，宿主能力未知标未核实。
4. 定义项目、任务组、任务、团队/分配、会话、知识、交付物、审核、决策、动态、变更的产品语义与关联约束，交给 ENG 建模；不抢写最终 ER 或迁移模型。
5. 草稿/确认/执行分离：保存与生成计划不启动执行；确认也须宿主能力真实支持。定义证据可信度、真实状态与推断分离、交付及审核门槛；不把回复完成/文件存在/会话活跃等同验收。
6. 为主要需求提供可判定的 Given/When/Then 或等效标准，包含正向、缺少资料、依赖未完成、拒审返工、重复提交/超时/恢复、宿主不支持等反例。
7. 单列“本轮只设计不开发”的纳入/排除边界、未来实现假设和待决策问题；不宣称自动化已上线、安全隔离、后台守护运行或真实 GUI 已验证。

### 验证、提交与回报

- 自检追溯矩阵无空项，引用能定位，分类有证据或未知标记，验收可检验，边界无冲突。记录实际使用的工具/命令、退出状态与输出摘要，未做测试明确标未执行。
- 文件确实保存后，运行 `complete-task ... --artifact artifacts/requirements.md --needs-review`，进入审核而非直接完成。
- 向 Commander 返回实际 session ID、assignee、产物、标准逐项证据、真实验证记录、剩余缺口；由 Commander 路由给 Lead，Lead 再请求独立审核。

## 5. PROD-001 Reviewer brief（Worker 返回后创建/启动）

- ID：PROD-001；角色：独立 reviewer，不能是 PROD Worker；由 Commander 生成对应 `prompt reviewer` 并创建实际会话。
- 输入：最新账本、Worker 真实回报、上述来源与标准、artifacts/requirements.md；不只审核 Worker 摘要。
- 审核产物：`projects/workbench-upgrade/reports/product-PROD-001-review.md`。
- 逐项核对账本原标准及本 brief 的补充标准，重点核实原始六项反馈缺口、三类能力与证据、可观察/可控制、只设计边界、可执行验收和事实/推断区分。
- 每项记录 pass/fail、产物定位、来源/实际核查证据；未核实能力不能通过为“已可用”。缺重要输入或硬标准缺失应 reject，列可执行修改建议。
- 使用 CLI `review-task` 真实 approve/reject，reviewer 使用唯一稳定身份；保存实际命令结果，不手改 tasks.json。回报 Commander，由其路由 Lead。

## 6. UX-001 Worker brief（严格等待 ENG-001 审核通过）

### 启动硬门槛

- ID：UX-001；团队 product；角色 researcher。
- **不得现在领取或开始交互产物。** Commander 路由 ENG-001 的正式产物与独立审核证据后，Worker 再读取最新 tasks.json，确认 ENG-001 completed 且 review 为真实通过，并核对审核覆盖的模型版本。只有提交/待审核不够。
- 模型路径由 ENG-001 账本 artifacts 实际值确定；不能臆造路径。缺模型、审核不通过、模型与 requirements 冲突即报告 Commander；不要擅自改 ENG 文件或提前构建最终 UI。
- Commander 门槛满足后生成 `.\team.cmd prompt worker workbench-upgrade --task UX-001` 并派发；由 Worker 独立 start-task。

### 输入与产物

- 输入：已审核 requirements.md、ENG-001 真实产物与审核、最新账本/决策、桌面文档、小白流程目标及宿主能力限制。
- 产物：`projects/workbench-upgrade/artifacts/interaction.md`；提交时 `artifacts/interaction.md`。

### 验收标准

1. 原样满足账本：覆盖首次使用、调研、任务组结构化创建、团队配置、任务验收；明确草稿确认执行三阶段及错误恢复；提供关键页面线框和文案，会话放入高级执行详情。
2. 信息架构区分全局工作台与项目内页面；普通用户不必理解 Agent/Session/Tracker 即可完成“目标—分工—成果验收”。会话/工具/账本仅从任务、成员、动态进入高级详情。
3. 至少为项目概览/首次使用、背景调研确认、任务组创建与计划预览、团队配置、任务与交付验收、决策处理及高级执行详情提供可读线框（文本/ASCII/Mermaid 可），标明布局、关键字段、按钮、状态/能力标签和提示文案。
4. **结构化任务组流程不可仅是聊天输入框：** 目标、背景资料版本、范围/排除、预期交付、验收标准、优先级/约束、团队角色、任务拆解、依赖与分配、计划预览、人工确认、执行能力检查；字段语义对齐已审 ENG 模型，并给一个结构化实例（明确标为设计示例而非实际执行记录）。
5. 每个核心操作列输入校验、权限/宿主前提、准备/确认/执行状态、失败处理、重复提交、取消/返工/恢复及结果证据；保存草稿/生成计划不启动 Agent，未接入控制应禁用或隐藏并说明原因。
6. 交付版本、提交证据、独立审核、退回原因、再次提交、最终验收与依赖解锁闭环明确；阻塞≠失败，背景更新≠自动切换要求，知识接收≠理解。
7. 逐页关联需求 ID、业务对象/字段及验收场景，区分已确认/已记录/推断/缺失/未接入；不将设计样例误写为当前 GUI 功能，不把线框称为已实现高保真或已试用。

### 验证与回报

- 用至少一个从首次使用到任务组计划再到提交/退回/复审的完整设计走查，另含宿主不可用、依赖不满足、资料过期和重复提交反例；保存步骤与预期状态，明确这是文档走查而非实际 GUI 操作。
- 与已审模型和 requirements 逐项对照；不一致先上报，由 Commander 路由跨团队解决。
- 完成后 `complete-task ... --artifact artifacts/interaction.md --needs-review`，回报实际身份、产物、逐项核查、未执行验证和风险，由 Commander 路由 Lead。

## 7. UX-001 Reviewer brief（独立审核）

- 任务 UX-001；独立 reviewer，不得为 UX Worker；由 Commander 提供生成的 reviewer prompt 与实际会话。
- 输入：最新账本、requirements、已通过 ENG 模型及审核记录、interaction、Worker 证据与上述全部标准。
- 产物：`projects/workbench-upgrade/reports/product-UX-001-review.md`。
- 首先核实 UX 启动时依赖已通过的证据；检查结构化任务组流程、关键线框/文案完整性、模型字段一致性、生命周期与恢复、能力门槛、会话高级入口、验收证据链。
- 审核按标准列 pass/fail 与文件定位；完整走查但不伪称实际 GUI 测试；硬项缺失 reject 并列修改要求。使用真实 CLI review-task 与唯一身份，回报 Commander 路由 Lead。

## 8. 路由、返工与团队报告（后续执行，不提前宣称完成）

1. Commander 创建 PROD Worker，提供原始反馈输入；路由执行结果给 Lead。
2. Lead 核对文件与标准后，向 Commander 发独立 Reviewer brief；Commander 创建/路由 reviewer。
3. 拒审后由原 Worker 按反馈重新 start-task 修订，避免重复 assignee；依赖保持不可启动。审核通过再由 Commander 路由 ENG 团队。
4. ENG-001 独立审核通过后，才可启动 UX，重复 Worker—Lead—独立 Reviewer 的闭环。
5. Lead 获取真实结果后通过 CLI `report workbench-upgrade product --summary ...` 保存团队报告，附真实角色/session 映射、实际账本与审核状态、产物、验证证据、风险和未做事项；不会现在把 delegation brief 冒充完成报告。
6. 本轮动作到“简报发送 Commander，等待路由”为止；不领取任务、不生成目标产物、不创建成员、不越权执行 ENG/QA 或 finish-project。
