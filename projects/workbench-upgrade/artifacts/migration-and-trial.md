# QA-001 渐进迁移与真实任务试用报告

## 1. 身份、结论与时间边界

- 日期：2026-11-20，本文所有业务时间为UTC+08:00。Worker实际session=`90357e9e-3d5a-49b8-9ef9-8ee79b54ba93`；团队qa，角色test_engineer；唯一assignee=`QA-001-test_engineer-90357e9e-3d5a-49b8-9ef9-8ee79b54ba93`。
- Commander=`session-20913093-3207-435d-bc7b-8d84f13fde04`。本Worker为其直属真实子会话，无后代；没有创建下级、代写上游、执行自审或归档。
- **结论：当前CLI账本、只读数据桥及真实会话协作能够支持本次设计交付试用；不能据此判定DSH 2.0产品已实现或已安装GUI通过。** UI-R1真实拒审返工闭环成立，最终原型在VM替身DOM范围28项回归通过。未来存储、身份认证、不可变版本、模型生效、接收回执和统一操作协议仍待开发/宿主核实。
- 编写时QA为in_progress，尚未提交、尚未独立审核；项目active，四项completed、一项in_progress，80%（4/5）。本文是待提交报告，不声称五项全部通过。后续真实提交、审核与最终归档以CLI回读和独立Reviewer/Commander证据为准，不为记录提交而修改已提交版本。
- T=本人实际工具执行；C=本人源码/文件静态检查；D=拟实施设计；U=未知/未接入。上游他人运行结果标“转引”，不冒充本人运行。已确认、已记录、推断、缺失、未接入是业务可信度标签，与T/C/D/U维度不同。

## 2. 输入基线与证据目录

实际读取[README](<README.md>)、[工作区规则](<AGENTS.md>)、[协议](<protocols/agent-rules.md>)、[团队配置](<teams/teams.yaml>)、[目标](<projects/workbench-upgrade/goal.md>)、[项目元数据](<projects/workbench-upgrade/project.json>)、[任务及review_history](<projects/workbench-upgrade/tasks.json>)、[决策账本](<projects/workbench-upgrade/decisions.json>)、[事件](<projects/workbench-upgrade/events.jsonl>)、[原反馈](<projects/workbench-upgrade/inputs/用户反馈与本轮范围.md>)及[桌面快照](<projects/workbench-upgrade/inputs/工作台.md>)。桌面快照213行是导出CSS，不用作业务证据。原文v0.4.0为历史背景；实际迁移基线采用源码v0.5.1。

已审输入：[需求](<projects/workbench-upgrade/artifacts/requirements.md>)、[模型](<projects/workbench-upgrade/artifacts/data-model.md>)、[交互](<projects/workbench-upgrade/artifacts/interaction.md>)、[HTML](<projects/workbench-upgrade/artifacts/prototype.html>)、[原型说明全部78行](<projects/workbench-upgrade/artifacts/prototype-notes.md>)；审核分别为[PROD](<projects/workbench-upgrade/reports/product-PROD-001-review.md>)、[ENG](<projects/workbench-upgrade/reports/engineering-ENG-001-review.md>)、[UX](<projects/workbench-upgrade/reports/product-UX-001-review.md>)、[UI含首审拒审及第6节复审](<projects/workbench-upgrade/reports/product-UI-001-review.md>)。以实际内容和最新审核为依据，不把旧63行notes当全文。

委派标准与运行来源：[工程QA brief第6—7节](<projects/workbench-upgrade/reports/engineering-qa-delegation.md#L101-L175>)、[Commander记录](<projects/workbench-upgrade/reports/commander-run.md>)、[产品团队报告](<projects/workbench-upgrade/reports/product.md>)、[工程团队报告](<projects/workbench-upgrade/reports/engineering.md>)、[观察指引](<projects/workbench-upgrade/reports/使用本次任务观察工作台.md>)。指引是步骤建议，不是现场操作证明。

### 2.1 本人采集证据（所有命令在工作区根执行）

| ID/采集时间 | 工具/命令或文件 | 结果及证明范围 | 限制 |
| --- | --- | --- | --- |
| E01 10:52前后 | session_trace自身；`team.cmd prompt worker workbench-upgrade --task QA-001`；read任务及审核历史 | 真实角色、父级、双门已满足；随后`team.cmd start-task workbench-upgrade QA-001 --assignee QA-001-test_engineer-90357e9e-3d5a-49b8-9ef9-8ee79b54ba93`成功，事件时间10:52:47 | CLI标签非认证身份 |
| E02 10:53:31 | `team.cmd status workbench-upgrade`；`team.cmd ready workbench-upgrade`；`team.cmd list-tasks workbench-upgrade` | STATUS_EXIT=0、READY_EXIT=0、LIST_EXIT=0；active 4/5 completed，QA in_progress；ready空，因为无pending/blocked可领取 | 顺序采样非全局原子事务；不证明GUI |
| E03 10:53:31起 | `node projects/workbench-upgrade/reports/ui-review-test.txt` | VM_EXIT=0；25 baseline+3 focused=28；标题/标准可见，14字段预览、保存恢复及逐字段撤确认通过 | 复用独立Reviewer测试而非全新测试实现；Node vm替身DOM，不是真实浏览器 |
| E04 10:54:05 | 见下方精确桥命令；新增[QA快照](<projects/workbench-upgrade/reports/qa-bridge-snapshot.json>) | BRIDGE_EXIT=0；保留旧快照，不覆盖 | 仅桥读取，不经过已登录GUI的HTTP/渲染/权限链 |
| E05 10:54:05 | `Get-FileHash`桌面输入及五份上游成果 | 六项SHA256均与审核/来源一致，见2.2 | 采集时内容，不恢复历史不可变版本 |
| E06 10:53前后 | session_trace Commander真实根及其descendants；对照E01与各审核报告 | 两Lead、四对Worker/Reviewer及QA均为Commander直属；真实session不同 | 谱系证明不是同一会话，不是强身份认证 |
| E07 10:58:15→10:59:47 | PowerShell读取旧/新快照和账本并ConvertFrom-Json比对；首次未指定Encoding，修正为`Get-Content -Raw -Encoding UTF8` | 首次throw退出1，UTF-8重读后UTF8_TASKS_MATCH=PASS。新ok=true、3项目、errors=0；本组5任务、28事件；completed4/in_progress1；旧快照本组7事件、in_progress1/pending4 | 首次中文解码差异是QA比对方法错误，不是账本数据bug；快照与账本一致只限这次无变更间隔 |
| E08 10:59:47 | Get-FileHash工作区及profile的src/index与lib/client两对 | 两对分别一致，见2.2；工作目录实测为D盘agent-team | 只验证四个磁盘文件；不证明全包一致、浏览器当前加载版本或功能成功 |
| E09 编写前 | read账本、events及四份独立审核，UI双history与时间逐项核对 | 真实依赖顺序、拒审返工和版本hash补偿证据，见第3节 | 没有伪造额外失败/自审尝试来凑覆盖 |

E04原样命令（PowerShell，使用DSH bundled Python，不依赖系统python）：

```powershell
$qaPython = "$env:LOCALAPPDATA\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
'{"action":"snapshot"}' | & $qaPython -X utf8 plugin/dsh-agent-team/src/bridge.py --workspace 'D:\技术研发部\agent-team' | Out-File -LiteralPath projects/workbench-upgrade/reports/qa-bridge-snapshot.json -Encoding utf8
"BRIDGE_EXIT=$LASTEXITCODE"
```

E07比较对象为新snapshot中slug=workbench-upgrade的tasks与UTF-8读取账本的tasks，均`ConvertTo-Json -Depth 20 -Compress`后逐字符比较。旧快照仅用于时序对照，不能作为当前完成凭据。新快照28事件与先前读取27事件差异可来自并发团队报告追加；不把不同采集时间的事件数变化当bug。bridge逐项目锁内采样，不保证全工作区同一事务时点。

转引而未重跑：[23/23基线输出](<projects/workbench-upgrade/reports/baseline-node-tests-utf8.txt>)与[部署哈希历史](<projects/workbench-upgrade/reports/deployment-hashes.txt>)。Commander记录23项测试用安装profile、bundled Python运行；这是历史Node/宿主替身/桥证据，不证明未来功能已上线。本人只重跑E03和重新计算E08，不冒称重跑整套23项。

### 2.2 采集时SHA256

| 文件 | SHA256 |
| --- | --- |
| [桌面快照](<projects/workbench-upgrade/inputs/工作台.md>) | 39B8CD036D53FB11B146DA4872054712F0BDD294355141093A6FE403B4D4AB92 |
| [需求](<projects/workbench-upgrade/artifacts/requirements.md>) | 1FD836FE46FBABCD03A5D2F6535CF52722DAE74399CADAA04BCE3657A8CA5A7B |
| [模型](<projects/workbench-upgrade/artifacts/data-model.md>) | F452D8037376F31A9695122C02A0133D4360B7F9A828143D2559FF298AD1387B |
| [交互](<projects/workbench-upgrade/artifacts/interaction.md>) | BF223B69F765E9FE0633B56ABEC595436FF6C55AFFEBF596DBDDFB6B6EF9D0C2 |
| [修订HTML](<projects/workbench-upgrade/artifacts/prototype.html>) | C2F2DE5D03A0428C8B745BD9B1700459D38ADA40763E0596D9D88AAF84CA573A |
| [修订说明](<projects/workbench-upgrade/artifacts/prototype-notes.md>) | 8AB5B34057B5A829448D3A6A2D2955DEFBD97BC95320806518338A60D86E5EF3 |
| [工作区server](<plugin/dsh-agent-team/src/index.js>)与profile对应文件 | 126D4D82FEAA6963971B01D42217A8D82C8A385691FE1917226EDCF59FE434BF |
| [工作区交付bundle](<plugin/dsh-agent-team/lib/client.js>)与profile对应文件 | C6FF4569458B9E059FA44A7860307D8A1A961561EC9384C1C27BCC4E851545EA |

profile为`%APPDATA%/dsh-desktop/harness/profiles/web/node_modules/dsh-agent-team`。不以hash一致扩大为当前浏览器运行证明。UI旧拒审HTML/notes hash保留在[UI审核首节](<projects/workbench-upgrade/reports/product-UI-001-review.md#L11-L16>)，没有拿旧版本通过来覆盖新版本。

## 3. 五任务真实试用及独立审核

### 3.1 会话与组织映射

Commander为根；product Lead=`eae78e6d-3a9b-48e9-91fc-b650b5555c9a`，engineering/qa Lead=`b926b624-ec44-4633-94a1-327089715d64`。组织上Lead委派，实际运行因一层深度限制均由Commander创建直属Worker及独立Reviewer，不能画成实际孙会话。

| 任务 | Worker真实session | Reviewer真实session | 编写时状态/成果 |
| --- | --- | --- | --- |
| PROD-001 | 90211e34-f632-4ccd-865c-383bcb3e0d30 | af6ff4d5-d08a-4604-8004-6d53b1296597 | completed；需求 |
| ENG-001 | 4680d67e-4f71-47dd-a075-04fd570add22 | 7dfb9c38-a16c-445c-97c0-2275ba4ea72f | completed；模型 |
| UX-001 | 6f6c8f8a-2e15-4cea-a41e-f8258ecfcfff | 473d1c72-4997-4d1e-b2d7-4b846d89607c | completed；交互 |
| UI-001 | 87f51141-3185-4ddc-b2d9-14e0b42a5763 | a0a7b2e2-ea45-4aec-a8b0-7d396d3edcc8 | completed；HTML及notes |
| QA-001 | 90357e9e-3d5a-49b8-9ef9-8ee79b54ba93 | 待Commander另行路由，不编造ID | in_progress；本报告待提交 |

assignee完整原值保留于[账本](<projects/workbench-upgrade/tasks.json>)；QA不从标签后缀推断session，而以实际session_trace和Commander映射核对。四对Worker/Reviewer为不同真实session；CLI只拒绝同名称审核，并不强制这些谱系/版本要求。当前人工补偿并非技术认证隔离。

### 3.2 依赖时序（事件发生时间，UTC+08:00）

| 任务 | 领取 | 提交 | 最新独立通过 | 前置检查 |
| --- | --- | --- | --- | --- |
| PROD | 09:46:06 | 09:51:42 | 09:55:50 | 无前置 |
| ENG | 09:57:37 | 10:05:42 | 10:09:21 | 晚于PROD09:55:50 |
| UX | 10:11:34 | 10:17:46 | 10:23:42 | 晚于ENG10:09:21 |
| UI | 10:25:35；返工10:45:46 | 首提10:38:30；重提10:48:26 | 10:50:57 | 晚于UX10:23:42 |
| QA | 10:52:47 | 编写时未发生 | 编写时未发生 | 晚于UX及UI两个独立通过 |

真实账本DAG为PROD→ENG→UX，UX→UI及UX→QA；**UI→QA是Commander额外人工门，不是现有depends_on字段**。因此只看ready不足以授权QA；E01/E09同时核对review_history及报告。没有提前启动QA，没有修改旧任务依赖来伪装系统已强制人工门。

### 3.3 UI-R1是真实退回闭环，不是设计样例

10:44:44独立Reviewer reject：当前readPlan虽收集14字段，但确认预览漏B标题/任务验收以及slug、priority、constraints，仍可确认。账本blocked、review.approved=false，history保留。10:45:46同一Worker重新start，current review清空而history不删；补14当前值预览、B摘要同步、恢复同步及编辑失效；10:48:26重提；同一独立Reviewer在10:50:57 approve，history同时保留false/true。

本人E03执行[独立测试](<projects/workbench-upgrade/reports/ui-review-test.txt>)输出`taskTitleVisible=true taskAcceptanceVisible=true confirmed=true`，28项通过且最终双hash匹配E05。**这证明局部原型修复和流程发生，不证明CLI已实现不可变V1/V2存储**：旧HTML已被工作路径修订，旧版本hash/缺陷探针和拒审报告存在，但没有由tracker生成不可变版本。迁移时标legacy_unverified，不能补造旧快照。

### 3.4 实际暴露的问题与处理

1. PROD初次add-task的验收字符串含管道，被cmd解释，退出1但任务已创建、标准只保留第一段。Commander查账后不重复创建、不手改历史；以brief补充完整标准、后续分号传递。产品风险不是“退出非零就一定未执行”；P0-B/P1-C应采用结构化载荷和结果读回。
2. 工程Lead多行summary命令成功却只存首段，回读发现，再以单行完整summary正式report修正；两次事件保留。应对持久结果逐字段确认，不以exit0替代内容正确。
3. QA自己的E07默认编码比较失败退出1；显式UTF-8后通过。失败已调查，不隐藏，不归责产品。
4. 原型测试历史有替身冒泡/selector、focus断言、stdout管道提前关闭、旧缺陷期望失效及vm作用域碰撞；说明/独立报告区分这些测试问题与真实重复ID/UI-R1缺陷。本人本次E03退出0，未改历史脚本或原型。
5. status与list跨时点状态变化、旧新快照事件增长不自动构成统计bug。应在固定快照内部比较分子/分母/明细；E07本次固定快照4+1=5成立。

## 4. 当前能力与缺口矩阵

源码声明v0.5.1见[server21—22行](<plugin/dsh-agent-team/src/index.js#L21-L22>)。下表C不是GUI现场成功，T只对应指定运行；“观察/控制”按通道分别判断，不一刀切全只读或全可控。

| 能力 | 当前源码证据 | 实际运行证据 | 观察/控制及可信度 | 缺口影响→工作包 | 宿主依赖/人工动作 |
| --- | --- | --- | --- | --- | --- |
| Project/Mission | [创建与任务表单](<plugin/dsh-agent-team/src/client.js#L529-L545>)；[桥](<plugin/dsh-agent-team/src/bridge.py#L82-L106>) | E02/E04读取5任务 | CLI有创建控制，GUI源码有表单；已确认兼容tracker project，不是独立Mission上线 | 身份/长期空间缺失→P0-A | 注册工作区；移动/复制/同slug世代人工确认 |
| 概览/进度 | [status计算](<agent_team.py#L231-L239>)；[观察](<plugin/dsh-agent-team/src/observe.js#L10-L15>) | E02 80%=4/5 | 账本已确认；会话统计仅局部观察，不推断业务阶段 | 小白下一步/成果主线→P0-B | host注册及加载范围；unknown/partial须展示 |
| 背景/调研 | [七字段manual覆盖](<plugin/dsh-agent-team/src/manager-store.js#L5-L16>) | E03本地演示保存；真实调研未执行 | 现GUI代码可人工存背景；已记录不是已确认知识版 | 来源/调研草稿/冻结引用→P0-B；完整接收→P2-A | 资料授权及真实研究工具；无接口保留草稿 |
| 结构化计划 | [当前任务表单](<plugin/dsh-agent-team/src/client.js#L539-L545>)，组目标仍非完整计划 | E03四步、14值、确认失效 | 原型本地控制，不投递；当前全计划业务存储未接入 | 正式计划/确认/CAS→P0-B | 存储批准；执行能力另门控 |
| 任务/依赖/审核 | [状态控制](<agent_team.py#L246-L287>) | E01自行start、E09真实提交审核链 | CLI可start/complete/review/block；已确认记录，非认证/版本强制 | DAG编辑、唯一分配、恢复→P1-A/P1-C | Commander补人工门，Reviewer另会话 |
| 团队/模型 | [成员控制](<plugin/dsh-agent-team/src/index.js#L45-L85>)；[任务角色](<plugin/dsh-agent-team/src/client.js#L542-L544>) | E06实际谱系；E03禁用模型按钮 | 会话观察/消息中断代码存在；team/role是标签；actualModel缺失 | 模板及分配→P1-A；生效适配→P1-C | 真实模型目录/读写/生效查询未核实，不许配置即生效 |
| Session创建/投递 | [显式确认与ensureSession](<plugin/dsh-agent-team/src/client.js#L555-L589>) | 本次真实DSH谱系/成员交接，不是GUI投递测试 | 源码可控制受限目标；accepted是已记录，不是Outcome | Binding/统一操作→P1-A/P1-C | cwd、真实后代、continuable、权限、深度每次核验 |
| 成果/版本 | [bridge149—164](<plugin/dsh-agent-team/src/bridge.py#L149-L164>)；[提交](<agent_team.py#L260-L287>) | E05文件/hash、E09独立审核 | 现存项目内UTF-8普通文本≤256KiB可读；路径提交可控，不是不可变版本 | DeliverableVersion/Submission/Review→P1-B | 快照保留、权限和空间策略需人工批准 |
| 决策/管理动作 | [持久reserve](<plugin/dsh-agent-team/src/manager-store.js#L17-L18>)；[dispatch](<plugin/dsh-agent-team/src/index.js#L87-L108>) | 本轮未实际发管理命令；空项目decisions只证明此源为空 | 显式保存/投递有限可控；submitted/accepted/unknown与unverified分离 | 完整Decision及Change→P2-B | 合法真实目标、人工确认；不能空列表判无风险 |
| 幂等/超时 | [模型对照源码](<projects/workbench-upgrade/artifacts/data-model.md#L184-L209>)；[manager-store](<plugin/dsh-agent-team/src/manager-store.js#L17-L18>) | E03重复确认仅本地；无host故障注入 | 管理动作有持久指纹，成员消息仅内存有限窗口；非全局exactly-once | 统一ID/CAS/恢复→P1-C | unknown先查目标/账本，不换ID重发；无查询人工核对 |
| Knowledge/Receipt | [manual当前存储](<plugin/dsh-agent-team/src/manager-store.js#L14-L16>) | 本轮无精确接收回执 | 未接入；提供≠接收≠理解 | 版本/双维Receipt→P2-A | 精确Assignment/Binding/version回执接口 |
| Activity/审计 | [recent12/注册session](<plugin/dsh-agent-team/src/observe.js#L44-L84>)；[bridge100事件窗口](<plugin/dsh-agent-team/src/bridge.py#L99-L106>) | E04新窗口28事件、E09原事件 | 账本事实已确认，观察范围有限；无Task/Run绑定，冷会话不加载 | 业务影响/长期索引→P2-C | 来源覆盖/时间/stale；不为统计启动会话 |
| 智能增强 | [非后台调度提示](<plugin/dsh-agent-team/src/client.js#L695>) | 未执行 | D/U推断建议，不作真实状态 | P3-A/P3-B | 授权/评估/宿主能力先决，默认不调度 |

## 5. 迁移总体方案（以下全部D，未执行迁移）

### 5.1 权威、兼容、阶段

严格承接[模型第7节](<projects/workbench-upgrade/artifacts/data-model.md#L211-L255>)，不是在设计优先级之外另造不兼容迁移路径：

- M0盘点备份：拟对原账本、管理元数据、原始事件及成果采集字节备份/hash/时间/工具版本。**本次快照和hash不是完整M0备份演练，不能标M0完成**。
- M1只读映射：workspace概念适配长期Project，旧tracker project适配Mission。保留目录/slug/旧Task ID及legacy原文，新UUID与workspaceKey人工登记，不按路径永久哈希或自然语言造身份。旧CLI仍唯一Task状态写入者。
- M2受控增量：新增关联、快照、Submission/Review绑定、操作及接收记录；适配器串行调用旧CLI，操作日志核查跨边界结果。新侧不能自动反写旧状态，不能伪称多文件事务。
- M3可选权威切换：只在独立迁移校验通过、旧写入口门控、全状态可无损投影、备份/增量恢复演练及人工批准后切换。若不能阻止其他旧CLI直接写，**禁止切换**；M1/M2可以长期保留。

字段权威：Task/依赖/历史取tracker；manual背景与管理命令取管理存储；Session/模型运行事实取宿主；文件内容/hash取文件系统；新增版本/关联取未来新存储。冲突按字段呈现，不以会话running覆盖Task，不以文件存在覆盖Review。

| 输入/转换 | 必须保留/未知规则 | 验证点 |
| --- | --- | --- |
| project元数据、goal正文 | 两原值及legacy状态；active不补confirmed，completed不补verified归档 | 原文/hash、数量、世代、目标差异报告 |
| tasks所有字段及扩展 | 旧ID/枚举/数组/中文原因原样；assignee先legacy_label；新Assignment需真实谱系 | 5任务基准、DAG、标准逐条、无扩展丢失 |
| review/current/history | 原结论/次序/时间全保留；缺Submission/hash为legacy_unverified | UI两次false/true不折叠；不猜旧轮次成果 |
| artifacts路径 | 只作候选originalPath；当前hash不证明过去内容 | 文件可访问/项目内路径/类型/大小/编码；新快照重算 |
| 七背景字段/技术日志 | 来源manual；过去版本/确认/接收未知；日志不自动accepted Decision | 七字段逐值、长度、空白与原始字节副本 |
| attention/commands | observation与explicit分开；旧requestId/指纹算法/receipt/outcome保留 | 同ID异载荷冲突；unverified不变success |
| 事件/宿主投影 | 原事件不改写；offset+源世代+hash；Binding缺失显示unknown | 窗口与全量计数分开，时间不充当唯一ID |

### 5.2 依赖DAG及最小增量

```text
P0-A(M0/M1身份与只读) → P0-B(概览/背景草稿/结构化计划)
P0-A → P1-A(团队/分配/真实Binding)
P0-A → P1-B(成果快照/提交审核)
P0-B + P1-A + P1-B → P1-C(受控执行与恢复门)
P0-B + P1-A + P1-C → P2-A(知识接收)
P1-B + P1-C + P2-A → P2-B(决策/变更)
P0-A + P1-C → P2-C(业务动态/审计)
P2-A + P2-B + P2-C → P3-A(仅建议智能分析)
P1-C + P2-B + P3-A → P3-B(可选调度可行性研究)
```

P0-B先只存草稿/人工确认，不实际执行，故不依赖尚未完成的P1-C；P0先冻结资料引用，P2才补完整知识/接收。最小增量为P0-A只读映射+P0-B计划预览：旧账本可读、新手可理解下一步、保存不发消息，未接入执行始终禁用。P1形成单组受控交付闭环，P2治理后再评估P3。M3不因P3排期自动获批。

### 5.3 共用估算、验收与人工门

估算为人日而非承诺日期：现有一名后端、一名前端、0.5名QA可参与，有模型/UX基线，不含宿主接口开发及审批等待；每包区间含设计细化、实现、测试、文档，通常应保留20%集成缓冲。并行包不直接相加为工期，宿主等待未知单列。所有下表AC均是拟执行，不是本次通过。

G0管理者批准数据范围、存储选型、备份/保留/访问策略和唯一写入者；G1产品负责人批准页面与结构化计划；G2 Commander逐次确认真实目标/计划/依赖/活跃执行者，独立Reviewer批准成果；G3管理者批准Change影响与通知；G4安全/宿主负责人批准任何自动化试验；G5独立QA通过恢复演练后管理者才可批准M3。任何宿主必需前提不满足，只允许只读/草稿，不进入对应控制实施或上线验收。

## 6. P0—P3具体工作包

### P0-A 身份与只读兼容底座（M0→M1，4—6人日）

- 负责：engineering architect/backend；QA独立数据校验；Commander批准G0。
- 输入：已审Project/Mission/LegacyIdentity/WorkspaceBinding字典、旧v0.5.1数据及注册工作区。输出：版本化映射schema、只读适配器、备份清单、冲突/未知关联报告、能力/来源标签。
- 实作：登记workspaceKey、Project/Mission及Task内部ID；按世代绑定旧locator；逐字段保留legacy扩展；隔离单组错误；展示observedAt/coverage/stale。排除新Task状态写入、自动认领和自动生成宿主ID。
- 兼容：旧目录/CLI命名/ID不变；路径移动、复制或同slug重建需人工身份确认；不把当前active映射成历史confirmed。
- 验收/方法：备份恢复fixture逐字节/hash比对；跨两个workspace同slug不冲突；重建世代不误合；未知字段和全部history保留；坏一组不清空其他组；只读调用零宿主写。独立QA固定快照比数量/原值。
- 风险/回退：身份合并、丢字段、原值hash不符即停止；R0关闭新视图，原账本不动。假设可读取授权目录；缺注册/存储批准不进入M1。

### P0-B 小白概览、背景草稿与结构化计划（M1，7—10人日）

- 负责：product/UX定文案、frontend/backend实现、QA验收；依赖P0-A；G1批准。
- 输入：R01/R02/R06、Mission与KnowledgeVersion冻结引用、P01/P02/P03操作契约及修订HTML。输出：业务概览、来源化调研草稿、四步计划存储、revision/确认快照与验证接口。
- 实作：目标/资料/范围/排除/成果/标准/优先级/约束/团队/拆分/依赖/候选人分字段；可读预览所有当前值；关键修改撤确认；草稿允许不完整、确认要求完整与DAG有效。概览展示已验收分母、待处理、成果、下一步，会话折入高级详情。调研只先准备授权研究计划，有真实能力且另行G2后才能运行；无接口手工草稿。
- 排除：保存即建会话、任意资料全盘研究、把草稿当知识权威、无P1-C直接下发。P0存版本引用，不冒充完整接收管理。
- 兼容：旧Task写入仍CLI；新Mission计划单独存，旧组显示兼容/未知；现manual七字段保留，不双向自动覆盖。
- 验收/方法：AC01/02/09/13/14，真实浏览器首次使用；14字段不同值预览和恢复；空交付/标准、自环/循环阻确认；每关键字段变更使确认失效；保存/生成/取消零网络投递；存储拒绝保留输入；并发旧revision拒绝。研究结果须来源/hash/缺口及人工确认；无能力禁用可读。原型E03仅提供部分参考，正式产品仍须重测。
- 风险/回退：确认快照与显示不同、研究越权或保存触发投递即停；R0关新入口保留草稿导出。估算不含研究宿主工具开发；缺草稿存储/授权则禁保存/调研并解释。

### P1-A 团队版本、唯一分配及真实Session关联（M2，6—9人日）

- 负责：backend/host适配、frontend；Commander管理分派，QA独立并发测试；依赖P0-A；控制接入还依赖P1-C，G0/G2。
- 输入：Team/TeamVersion/Assignment/SessionBinding字典、真实session_trace、团队角色规则。输出：不可变团队配置版本、跨Mission复用、分配attempt及带证据Binding。
- 实作：职责/协作/审核策略，候选proposed与实际active分离；每task/work阶段仅一活跃分配；冻结团队版本；真实hostInstanceKey/sessionId/root/cwd核对；换人先核查旧执行者及交接。expectedModel仅期望，actualModel无证据为unknown。
- 排除：从assignee后缀造绑定、把idle当死亡、自动抢占、无接口切模。兼容保留team/role/assignee原字符串，映射未证实为空关联。
- 验收/方法：AC07/16；模板跨两Mission可复用，升级不改在途版本；两并发领取只一成功；恢复不重复启动仍活跃成员；不合法谱系/冷态/unknown不放行控制；不同期望/实际模型明确显示差异。实际生效需P1-C宿主测试，不用本地选择值代替。
- 风险/回退：误绑定/双活跃立即停止新增分配，R1保留历史、恢复旧CLI唯一状态写；尚在运行的成员不能因回退被遗忘。估算假设宿主查询可读，缺continuable/权限仅观察。

### P1-B 不可变成果、Submission及独立版本审核（M2，7—11人日）

- 负责：backend存储/权限、frontend成果目录、独立QA/Reviewer；依赖P0-A，G0批准快照策略、G2逐次审核。
- 输入：Deliverable/Version/Submission/Review字典、必需成果及acceptanceRevision。输出：不可变文件快照、manifest/hash、提交轮次、版本绑定审核及完整历史。
- 实作：固化快照后计算hash，清单覆盖全部必需成果；Task进入review不当completed；核对真实Reviewer不同于作者/执行身份；拒审保留V1、原Worker新attempt/V2提交后复审，缺失版本不能通过。非文本只展示受控元数据，不强塞bridge文本。
- 兼容：旧artifacts只作候选路径，旧approved保留但标legacy_unverified；旧CLI仍权威，通过适配日志核对跨文件提交边界，不宣称原子事务。新版本不自动继承旧Review。
- 验收/方法：AC05/06/15；缺文件/越界/哈希漂移/部分清单/自审/标准变化拒绝；V1拒审→V2通过后才解锁依赖；同路径改写旧快照仍可重算；Reviewer前后hash一致；存储失败留草稿/orphan待核查，不能假成功。
- 风险/回退：版本损坏/作者关联不明/清单缺失即暂停提交审核；R1保留所有新快照及日志，旧入口明确兼容限制，不能把回退当撤销已审核历史。估算假设本地受控快照存储获批，保留期限/容量/认证方案未定则不开放verified审核。

### P1-C 依赖执行门、统一操作和unknown恢复（M2；M3候选门，9—14人日）

- 负责：backend/host适配；security reviewer与QA独立故障测试；依赖P0-B/P1-A/P1-B；G2逐次执行，G5另批切权威。
- 输入：Operation/Command/Outcome协议、DAG/确认计划、真实Binding、冻结资料及有效Review。输出：持久操作索引、指纹版本、CAS、能力检查、恢复核查界面、受控适配API。
- 实作：同意图同ID，同ID异载荷拒绝；执行前核对依赖有效独立通过、计划revision、唯一负责者、宿主权限；串行旧CLI控制并读回实际内容；submitted/accepted/unknown与Outcome分离；普通根/成员消息与管理动作统一恢复语义。中断请求不等于取消；无停止确认不释放Assignment。取消/reopen/依赖编辑为新增受控操作，旧CLI无对应命令时不直接改账本。
- 兼容：保留legacy指纹算法与命令ID命名空间，新协议显式fingerprintVersion；不重放旧事件为命令；不把现Map/锁当跨进程事务。M3必须单写入口可强制，否则停M2。
- 验收/方法：AC04/10/13/16；前置review不能start；同ID重复/异载荷、并发revision、投递前后崩溃、receipt前崩溃、30秒超时、主会话重启均故障注入；unknown不盲发、不换ID；状态变更但事件缺失进入reconciliation而非伪补历史；CLI参数读回完整包括中文/换行/管道文本；模型接口有则真实读回actual与期望比较，无则禁用。
- 风险/回退：无法判定是否已投递、同一意图重复执行、状态分歧即停止控制，R1保留日志人工核查；已投递消息无法撤回，回退不是unsend。估算不含宿主幂等/结果查询开发；缺接口不得开启自动重投，模型/取消分支不进入实施通过声明。

### P2-A 知识版本及精确上下文接收（M2，6—9人日）

- 负责：backend/host、frontend，管理者确认来源，QA；依赖P0-B/P1-A/P1-C，G3决定在途基线。
- 输入：KnowledgeVersion、Task冻结基线、Assignment/Binding及真实Command。输出：来源确认版、接收表、过期影响及版本定位。
- 实作：not_provided/provided/received/unknown与current/outdated分别存；接收必须精确版本/分配/Session回执；新会话优先复用确认版本，不每次重调研；新K3不改执行K2基线。
- 兼容：七字段manual原值导为草稿，不能推造历史K1/K2或接收；投递和接收追加证据，不改旧回执。
- 验收/方法：AC03/12；K2运行时发布K3仅标影响；回执丢失unknown、provided不升级received、读取不等于理解；错误Binding/版本回执拒接；Change批准后逐项通知和新Receipt。
- 风险/回退：错发资料/伪回执立即停止通知，R1冻结新版本发布并保留旧基线/记录；不能撤回已提供信息。估算假设回执字段可对接，宿主无精确回执则只提供并显示无法确认，不把该分支当完整上线。

### P2-B 正式决策与变更应用闭环（M2，7—10人日）

- 负责：product/backend/frontend，管理者作决定、Commander应用，QA审核；依赖P1-B/P1-C/P2-A，G3。
- 输入：Decision/Change/Application、差异、任务/成果/资料版本。输出：选项/推荐/已尝试/影响、接受拒绝暂缓、逐对象应用及部分失败清单。
- 实作：意见保存不投递，不直接改Task；另行确认Command；分析时间/成本/依赖/成果未知项可保留但醒目；在途任务明确选择旧基线或新要求；跨Project仅授权引用，不首版跨组自动写depends_on。
- 兼容：技术日志不变accepted，attention resolved保留legacy_resolved，观察建议不混正式待决。旧结论不因新Change覆写。
- 验收/方法：AC11/12/17；保存意见零投递；Change批准不等于全部应用；旧revision拒绝、部分应用失败保留已成功项和待补偿；未知成本不填0；全部影响对象可追溯。
- 风险/回退：错影响/静默切基线/应用无授权即R1停止应用，逐对象人工补偿，不能用旧备份覆盖已产生有效成果。估算不含真实计费接口，成本缺数据展示未知。

### P2-C 业务动态和可核查操作审计（M1→M2，5—8人日）

- 负责：backend聚合/frontend，QA核对源覆盖；依赖P0-A/P1-C，G0确认保留及可见范围。
- 输入：ledger全量原事件、宿主有限自身事件、管理操作、对象映射。输出：发生什么/影响谁/下一步、源locator、confidence、occurredAt/observedAt及coverage索引。
- 实作：Task/Review/Change入口优先，工具原事件折叠高级；分页归档源不改原文；明确账本100/会话recent12窗口，冷会话不加载；缺绑定不猜Task/Run。刷新/筛选不触发控制。
- 兼容：保留events原detail和偏移；时间相同不去重；不把跨时间计数变化当不一致。
- 验收/方法：AC08/14；窗口截断/坏组/来源断开显示partial非空正常；过期值stale；从拒审定位原因、任务及下一步；重建投影不重放命令；新旧数量/源hash可核对。
- 风险/回退：丢事件/越权可见/错误归因即R0停新索引，原日志留存；审计索引非完整安全审计。估算不含无限宿主事件保留能力，缺源只展示覆盖限制。

### P3-A 仅建议的智能分析、拆分及资源/依赖推荐（M2后，6—10人日）

- 负责：product/算法或Agent工程、QA独立评估；依赖P2-A/B/C，G4批准资料及评估范围。
- 输入：已证实关联/版本/业务事件和显式可用资源。输出：有依据/时间/置信度/未知项的进度分析、风险提示、任务拆解、团队资源和依赖建议草稿。
- 实作：每条建议显示来源与可驳回理由；用户接受后走P0计划或P2 Change，不能直接修改权威状态。排除按会话活跃猜代码进度、无token/成本数据编计费、自动调度。
- 兼容：派生建议独立存，不覆盖旧账本/正式Decision；模型不可用仍可人工工作。
- 验收/方法：AC14及反例集；无数据输出unknown、推断不解除依赖、不增加已验收数；人为驳回可追溯；离线盲评误报/漏报并由产品预先定阈值，未达阈值不灰度。
- 风险/回退：建议误导/来源缺失即关建议开关R0，原事实不变；估算仅一组离线评估与只读灰度，不含效果承诺或数据采购。

### P3-B 自动调度可行性与授权研究（可选研究包，3—5人日）

- 负责：host architect/security reviewer，Commander与管理者G4单独批准；依赖P1-C/P2-B/P3-A。
- 输入：宿主能力清单、统一幂等、权限边界、停止/结果查询、恢复演练。输出：go/no-go报告、威胁/失败模型、人工授权与kill-switch方案；**不是本轮自动调度实现交付**。
- 内容：核实真实宿主调度、幂等、结果查询与授权能否满足；限定可撤销小范围试验候选。排除后台守护、无限自主执行、绕过人工审核和无停止能力上线。
- 兼容/验收：研究不得写旧任务或发送试验消息；无能力即no-go，不把CLI锁/会话持续执行当持久调度。安全评审逐项签核，证明自动化建议仍不直接改变权威。
- 风险/回退：任何控制前提未知不进入试验；默认关闭，R0撤研究入口；未来试验若获准也须独立方案，无法unsend已投递。估算仅研究、不包含宿主研发等待。

## 7. 灰度、校验和回退运行手册（D）

1. G0后选授权测试副本做M0恢复演练，不直接拿真实运行组试破坏性迁移；记录原字节/hash、条数、schema、工具版本、未知关联清单。
2. P0-A对一个工作区一个Mission灰度只读；逐项比Project/Mission/Task数量、旧ID/依赖/标准、history顺序、七背景字段、指纹与outcome、文件hash/可访问性；未解释差异为0才扩大。
3. P0-B只开放草稿/确认，验证全字段与零投递；真实浏览器/窄屏/可访问性必须另测，不能只沿用VM。
4. M2先开放关联和快照，再逐次人工批准执行；旧CLI保持唯一状态写入。对事件落后/超时用操作记录+账本+宿主核查；不能凭stdout/exit0单独认定持久内容正确。
5. R0：关新投影，保留新增资料便于诊断，直接读原数据。R1：停新控制、保留增量日志/版本/占用，恢复旧CLI唯一状态入口，人工处理unknown。R2：M3前后才涉及权威回退；锁定写入、备份当前有效增量、逐项reconcile和导出旧兼容值，验证后恢复；禁止盲用旧备份覆盖有效提交。
6. 硬停条件：身份/版本错绑、同任务双活跃、丢原字段或history、不可解释状态分歧、重复投递风险、hash/manifest不符、无法强制单一写入者。回退不删除审查历史，不等于已投递消息被撤回，不自动释放可能仍运行的Worker。
7. 最终关闭仍由Commander核实全部任务当前独立通过、成果可访问、开放Decision/Change和unknown命令处理；现CLI finish要求全部completed，不能取消任务以绕过。本文不执行finish-project。

## 8. 六反馈及六补充设计端到端追溯

需求定位见[双矩阵](<projects/workbench-upgrade/artifacts/requirements.md#L61-L83>)，模型见[字典](<projects/workbench-upgrade/artifacts/data-model.md#L43-L71>)及[状态](<projects/workbench-upgrade/artifacts/data-model.md#L133-L180>)；UX页面编号来自[交互](<projects/workbench-upgrade/artifacts/interaction.md>)；UI能力限制以[说明](<projects/workbench-upgrade/artifacts/prototype-notes.md>)为准。

| 源反馈 | 需求/AC | 模型/UX | UI落点及边界 | 迁移包/真实证据 |
| --- | --- | --- | --- | --- |
| F1 小白、概览不是会话 | R01 AC01/14 | Project/Mission/Activity；P01/P09 | 概览下一步与七页导航；样例2/5不是本组真实进度 | P0-A/B；E02真实4/5，E03导航；真实新手GUI未测 |
| F2 调研背景非全人工 | R02 AC02/03/13 | KnowledgeVersion/Receipt；P02 | 本地保存背景演示，真实研究/发布/回执未接入 | P0-B/P2-A；E03本地保存恢复，真实调研未执行 |
| F3 任务管理非看板 | R03 AC04/05/06 | Task/Assignment/Submission/Review；P05/P06 | 任务搜索、拒审说明；非列表页签仅提示，有限A/B/C | P1-A/B/C；E09真实提交审核及UI返工，不是原型宿主执行 |
| F4 角色模型协作团队 | R04 AC07/13 | TeamVersion/Assignment/Binding；P04/P09 | 模板说明、期望/实际未知；团队保存应用禁用 | P1-A/C；E06真实谱系；模型生效未执行 |
| F5 事件管理价值 | R05 AC08/14 | Activity/Decision/Change；P07/P08 | 业务动态样例/影响/下一步；部分筛选仅展示 | P2-B/C；E04/E09真实时间线；GUI业务聚合未上线 |
| F6 下发拆字段 | R06 AC09/10/13 | Mission planRevision/Operation/Task DAG；P03 | 四步14字段当前值预览、确认失效，本地草稿；无任意任务增加/DAG编辑 | P0-B/P1-C；E03 28项含UI-R1修复；无真实投递 |
| K1 Project/Mission层及团队复用 | R07 AC09/15 | Project→Mission→Task、TeamVersion；P01/P03 | 兼容名称与组页面，不代表独立对象已建 | P0-A/P1-A；E04兼容账本，不是迁移完成 |
| K2 决策中心 | R08 AC10/11 | Decision/Command/Outcome；P08 | 保存意见不投递的演示 | P2-B/P1-C；E03局部；真实管理投递未测 |
| K3 交付一等对象 | R09 AC05/06 | DeliverableVersion/Submission/Review；P06 | 版本/拒审样例、文本搜索；非真实快照 | P1-B；E05/E09人工hash补偿；历史版本仍legacy |
| K4 知识版本接收 | R10 AC03/12 | KnowledgeVersion/ContextReceipt；P02 | 接收unknown与过期示意，非真实回执 | P2-A；当前无Receipt运行证据 |
| K5 依赖异常恢复 | R11 AC04/06/10/16 | DAG/Reason/Assignment；P03/P05/P09 | 自环/循环阻确认、返工说明，无取消/重分配宿主控制 | P1-A/C；E03负例/E09真实顺序；超时恢复未注入 |
| K6 变更闭环 | R12 AC12/17 | Change/Application/Decision；P02/P08 | 背景变更不自动切基线的设计，非完整应用实现 | P2-A/B；仅静态设计核对，真实Change未执行 |

## 9. 用例执行账与未执行项

“已执行通过”仅限所列层，不把一个局部检查写成对应AC全端通过。模型S01—S12、UX W01—W18均为设计走查，不是运行结果。

| 用例/对应AC | 本次状态 | 依据与范围 | 剩余验证 |
| --- | --- | --- | --- |
| 首次使用/概览 AC01/14 | 仅静态检查+局部VM通过 | E03七页导航；E02账本进度正确 | 真实新用户首次引导、项目GUI空态未执行 |
| 调研/确认/接收 AC02/03 | 本地保存恢复通过；真实研究未执行 | E03模拟localStorage；C提示未接入 | 授权研究、来源确认、精确接收需P0/P2 |
| 结构化计划 AC09 | 已执行VM通过 | 四步/14字段当前值/校验/恢复；E03 | 正式业务存储、多用户CAS、任意任务计划未执行 |
| 确认失效/重复 AC10 | 已执行VM通过，host部分未执行 | 14字段input均撤确认，重复确认守卫 | 持久操作重复、异载荷、host超时/崩溃故障测试未执行 |
| 团队/模型 AC07/13 | 仅静态及VM禁用检查 | 无真实actualModel；团队保存应用禁用 | 模型目录/读写/生效回读、团队跨组应用未执行 |
| 依赖门 AC04 | 真实时序核查通过+VM自环/循环负例通过 | E09顺序与双门；E03；源码start查completed | 未刻意对运行组发非法start；目标审核有效性强门仍待实现 |
| 提交/独立审核 AC05 | 真实记录核查通过 | 四对真实会话不同；成果hash与审核一致 | CLI不强绑定版本/认证，自审拒绝本轮仅源码核查未主动调用 |
| 拒审返工 AC06 | 真实闭环核查通过 | UI10:44:44拒→10:45:46重启→10:48:26重提→10:50:57通过；E03修复通过 | 不可变V1/V2真实存储未实现，不能声称完整AC06全产品通过 |
| 动态价值 AC08 | 仅静态设计及源时间线核查 | E04/E09事件来源；UI样例 | 安装GUI筛选、影响跳转、完整审计未执行 |
| Decision分离 AC11 | 已执行局部VM+源码检查 | 保存意见无投递；C reserve/Outcome分离 | 真实管理Command/Outcome端到端未执行 |
| 资料/Change AC12/17 | 仅静态设计检查 | 冻结基线与逐对象应用设计一致 | K2→K3真实接收/变更部分失败未执行 |
| 能力不支持 AC13 | 静态/VM通过 | 禁用控件/无远程资源/暴露网络陷阱0调用 | 真实插件权限拒绝、后端版本错误及host降级未执行 |
| 追溯迁移 AC15 | 实际谱系/hash/桥核查通过；迁移未执行 | E04/E05/E06/E09，缺关联明确 | 完整M0备份、M1映射、M2事务、M3恢复未执行 |
| 活跃恢复 AC16 | 仅源码/流程检查 | 未抢领旧任务，实际自身唯一start | 真实中断/取消/换人/host重启恢复未执行 |
| 窄屏/可访问性 | 仅静态与替身事件通过 | CSS950/680断点、label/dialog/focus/Tab/Escape | 浏览器布局、320/680/950px、对比度、读屏、触屏未执行 |
| 原型持久化 | VM通过但真实file URL未执行 | 模拟存储保存恢复/拒绝路径 | 浏览器file协议与真实localStorage兼容需另测 |

**失败历史**：UI-R1原版真实失败并拒审，最终修复在VM范围关闭；E07本人编码比较失败已修正。没有将失败删除或改称首测全通过。

**阻塞能力分支**：模型实际生效、精确接收、不可变业务版本及统一结果查询目前U/未接入，不能凭现工具验收这些目标分支；这是产品实施前置，不是本报告未如实记录的理由。

原型已披露限制继续有效：状态/来源下拉未筛选、非列表视图仅提示、团队保存/应用禁用、有限A/B/C任务编辑；遮罩关闭可能不返回焦点、背景gap未入演示保存、研究目标仍固定示例、窄屏顶栏演示标识风险为后续非阻断体验问题。正式实现分别进入P0-B/P1-A/P2-C并要求真实浏览器复验，不升级为本次全产品返工要求。

## 10. 风险、剩余人工决定及交接

| 风险/待决 | 影响 | 责任/保守默认 |
| --- | --- | --- |
| 版本/身份缺认证及不可变证据 | 同名标签/路径不能强证明独立版本审核 | backend/security/管理者G0；旧数据legacy_unverified，当前真实session+报告hash仅流程补偿 |
| 新存储/保留/权限未选 | 不能实现CAS/唯一活跃/快照 | architect先定事务、备份及访问策略，不提前M2verified控制 |
| 宿主模型/回执/结果查询未知 | 配置/accepted可能被误当生效/完成 | host负责人核实；unknown/禁用，人工核查不盲发 |
| 旧CLI并存写入口 | 双权威冲突 | Commander保持旧CLI唯一状态写，无法门控不M3 |
| 有限事件/冷态 | 无法完整观察，不可从静默判停止 | coverage/stale/partial醒目，不为统计加载冷会话或启动执行 |
| shell参数与编码 | 成功码不保证完整内容，失败码不保证未写 | 结构化载荷、UTF-8、内容读回；保留真实失败及更正 |
| 真实浏览器未测 | UI布局、file存储及可访问性仍有风险 | UI/QA后续独立浏览器验证，本报告不假通过 |
| 进度分母/取消/范围变更 | 可能隐藏未完成工作 | 首版显示已验收/全部Task，变化留历史；现finish全部completed不绕过 |
| 已投递不可撤回 | 回退不消除外部副作用 | 人工G2确认前检查；unknown停控制，保留占用及核查记录 |

交接完成条件：本Worker提交本报告并提供SHA256；独立Reviewer检查最新任务状态、双门时序、本文全部工作包/证据/未执行项，真实approve或reject；若拒审，由原Worker重新start修订再提交。QA未自审，不替独立Reviewer执行批准。全部任务真实通过后，Commander另行核实成果/未决项及归档条件。当前没有插件/源码/安装包修改、依赖安装、新server或浏览器操作，没有真实模型切换、自动调研、迁移或自动调度实施。
