# workbench-p0 工程委派简报

日期：2026-11-20（UTC+08:00）。本文是Lead委派建议，不是ARCH成果、不冻结最终实现、不声称实施或测试已通过。

## 1. 真实角色、当前状态及立即动作

- Commander：`session-20913093-3207-435d-bc7b-8d84f13fde04`；engineering Lead：`85cee3d8-343f-4793-8df4-d6150ba7e674`。session_trace已核实直属、无后代。Worker/Reviewer尚未分配，必须由Commander填实际session ID，不用角色标签伪造身份。
- 已实际读取README、AGENTS、protocols/agent-rules、teams/teams.yaml、项目goal/tasks；执行 `Get-Location` 与 `.\team.cmd prompt team-lead workbench-p0 --team engineering` 成功。读取时ARCH-001=pending、assignee=null、无依赖；Lead未领取、未提交、未审核该任务。
- Commander可立即派ARCH Worker：先运行生成worker prompt，附本文第3节；Worker自行start-task；提交后另开真实Reviewer，附第4节。禁止Lead开子会话或代领Worker。
- 用户已授权真实开发，但根非git，Commander须在任何源码改动前保存可恢复基线、原字节/hash、文件清单与恢复步骤。报告写入不是源码实施。基线未完成不启动BACK/FRONT源码改动；不安装依赖、不改安装archive、不起替代server。

## 2. 输入与能力事实（只读核查）

输入：

- [迁移与试用第5–7节](<projects/workbench-upgrade/artifacts/migration-and-trial.md>)：P0-A M0/M1身份与只读；P0-B独立草稿/人工确认；旧CLI持续唯一Task状态写入者；R0关闭新视图、保留增量。
- [模型](<projects/workbench-upgrade/artifacts/data-model.md>)第2–7节与[交互](<projects/workbench-upgrade/artifacts/interaction.md>)P01/P02/P03：分字段权威、身份世代、来源/覆盖/过期、expectedRevision与确认快照。
- [原型脚本](<projects/workbench-upgrade/artifacts/prototype.html>)84–94行及[说明](<projects/workbench-upgrade/artifacts/prototype-notes.md>)：14当前值预览/恢复/编辑撤确认是最低回归；原型仅固定A/B/C及B编辑、localStorage演示，不能直接当正式存储/任意DAG实现。

| 核查对象 | 实际源码/测试事实 | 对ARCH的要求 |
| --- | --- | --- |
| [package](<plugin/dsh-agent-team/package.json>) | v0.5.1，ESM；build为node scripts/build.mjs；test为node --test test/*.test.js；仅已有schemastery依赖 | 不安装；选择现有运行时支持的方案，核实依赖解析和Node/Python实际版本 |
| [server](<plugin/dsh-agent-team/src/index.js>) | capabilities仅observe/overview/attention/management-actions/project-context/execution-details；旧API含command、agent-message、management-dispatch等控制 | P0使用独立action命名空间，白名单零调用现有控制分支；不能以源码声明当已安装GUI可用 |
| [bridge](<plugin/dsh-agent-team/src/bridge.py>) | snapshot按项目锁读取、单组异常隔离、events最多100条；读取整个已配置projects集合，不递归全盘；artifact仅项目内UTF-8≤256KiB | 重用只读snapshot须明确授权范围与窗口，不能把窗口叫全量；不可为P0新增CLI写命令或扩大目录扫描 |
| [core](<plugin/dsh-agent-team/src/core.js>) | resolveWorkspace限制配置root；runBridge 30秒超时；shell=false传结构化JSON | 新草稿写入同样严格root授权；保持中文/换行/管道原值，不经shell拼接 |
| [manager-store](<plugin/dsh-agent-team/src/manager-store.js>) | 七字段manual覆盖；Promise链只串行单实例，临时文件rename；无跨进程CAS | 七字段逐值保留，不复用其锁冒称事务；新存储独立，不能双向覆盖manual |
| [manager-store测试](<plugin/dsh-agent-team/test/manager-store.test.js>) | 同store Promise并发reserve、重开读取；不是跨进程竞争测试 | 新库必须增加真正多进程CAS和崩溃/失败证据 |
| [host测试](<plugin/dsh-agent-team/test/host.test.js>) | DSH_PROFILE_DIR存在才导入安装profile入口，否则skip；含真实根snapshot和替身投递 | 不能把安装旧包测试通过当工作区新代码通过；新P0 host测试应导入候选源码并隔离fixture，记录skip |
| [client测试](<plugin/dsh-agent-team/test/client.test.js>)与[build](<plugin/dsh-agent-team/scripts/build.mjs>) | client测试使用lib实际bundle但替身React；build由src/client.js生成lib/client.js | 源码测试+bundle构建同步；替身测试不替代真实浏览器/既有GUI验收 |

模型核查：对plugin全体JS搜model/Model/ensureSession/session.prompt，只命中ensureSession及prompt，不存在模型目录、provider/model选择或actualModel回读分支。server注入sessions/subagents不代表支持选模型。本会话暴露的subagent工具无model/provider参数；当前深度也不允许Lead委派。**已确认的是当前工具不能指定子Agent模型；未确认的是宿主其他接口是否支持模型目录/设置/生效查询。** ARCH应形成能力矩阵（目录、创建指定、已有会话切换、生效读回、权限、证据来源），无接口则unknown/禁用；expectedModel仅计划期望，actualModel必须真实证据。允许Commander按其已核实的宿主能力调配，但不能用工具不存在的参数或角色名称宣称多模型，不能为验证实际切模/投递。

本Lead未运行产品测试、构建、浏览器、HTTP或安装profile探测；上述为文件静态证据及真实prompt/session_trace，不冒充运行验收。

## 3. ARCH-001 Worker brief（architect，立即可派）

目标：冻结可实施P0契约，不写实现。唯一主产物建议 `projects/workbench-p0/artifacts/p0-architecture.md`；如确需独立机器schema，由Commander事先明确额外独占路径。当前账本唯一AC为“冻结P0字段存储接口和文件责任；核实模型选择能力；给出可执行实现与验证简报”。

领取：生成 `.\team.cmd prompt worker workbench-p0 --task ARCH-001`，Worker检查pending及依赖后自行start，以实际session构成唯一稳定assignee。不要手改tasks。输入为第2节文档、源码/package/测试以及Commander基线记录。遇基线缺失可完成设计，但不得安排源码写入。

必须逐项交付：

1. P0包含/排除清单和AC映射：只读适配、业务概览、背景草稿、四步结构化计划、持久修订/人工确认；排除真实调研/投递/建会话/切模/CLI状态写入、P1完整Assignment/Review/Receipt。
2. 字段与权威：冻结WorkspaceBinding/LegacyIdentity（含世代）、Project/Mission兼容视图、Task原始扩展/history、source/observedAt/coverage/stale/errors；新库只保存映射和草稿/确认，不保存可反写的Task权威。goal正文与metadata差异并列、阻确认，不自动择新。
3. 唯一持久方案与实际可用性：建议独立 `.agent-team-workbench-p0/` 命名空间，优先选择现有运行时可用的事务性存储；可评估bundled Python sqlite3标准库，无安装。若选JSON必须明确跨进程锁、锁持有者/崩溃恢复、CAS原子边界、替换及损坏处理，不能只用Promise链。ARCH定一个方案而非留两个实现各自猜。
4. 新库schemaVersion/revision迁移、首次登记/人工绑定门、workspace复制/移动/同slug重建规则、引用完整性、备份/保留/恢复。身份未登记允许原始兼容只读；新保存/确认受门控，不自动生成永久路径hash或宿主ID。
5. 背景草稿保留goal/授权资料/来源定位/hash或unknown/采集时间/内容/缺口；manual七字段只读引用或显式导入副本，不自动覆盖；P0“确认本地资料版本”与P2知识发布/Receipt分开，明确未提供/未确认接收，不标已理解。
6. 计划的14入口与字典映射全表：slug、goal、scope、exclusions、priority、knowledgeVersionIds、expectedDeliverables、acceptance、constraints、teamVersionIds、Task title、dependency、candidate、Task acceptance；模型还要求Task description/角色/必需交付。原型14入口是底线，不能丢已审模型字段。正式计划支持任务数组和同Mission DAG，草稿行ID属于草稿命名空间，不伪建旧CLI Task或真实Assignment。
7. P0无正式TeamVersion后端时，明确从现有teams配置冻结“兼容团队引用/职责快照”及来源hash的合法方式，保留正式teamVersionId未接入；不能伪造正式版本。若确认门无法满足，明确只准保存草稿及原因，不用示例K2/团队v2绕过。背景引用需可定位且有内容hash及人工确认；不制造历史确认。
8. revision/确认算法：草稿不完整可存；确认要求完整、非空交付/标准、合法枚举、引用有效、团队审核分工、无自环/循环/缺失节点；每关键字段或引用内容/hash改变提升planRevision、清当前确认并保留历史；UI和后端使用同一规范化payload预览/hash。确认记录精确revision/payloadHash/资料和团队引用摘要/ActorRef/时间；unknown actor不能冒充已认证身份。重复同意图返回原确认，异载荷拒绝，陈旧expectedRevision=409不覆盖。
9. 精确接口：action/请求/响应/错误码/长度和大小限制/读写授权/确认前提、并发和持久成功回读。给BACK/FRONT共享JSON样例与fixture，列新增模块、入口接缝和唯一文件拥有者。所有新接口明确“保存/确认未执行”。
10. 模型能力矩阵及可执行验证清单；只读确认当前工具/schema/插件代码支持范围，不编辑DSH archive、不调用切模、不安装、不起server。无法核实的模型能力如实unknown并禁用。

ARCH需给出确切可运行命令和预期断言、fixture位置、部署候选与回退步骤；不能只写“建议测试”。提交 `complete-task` 时附架构产物及已执行/未执行边界，进入review，不自行通过。

## 4. ARCH Reviewer brief（独立真实会话）

Commander运行reviewer prompt；Reviewer不得与Worker同会话，不修改架构/源码来替Worker返工。唯一独占报告建议 `projects/workbench-p0/reports/arch-001-review.md`。记录Worker/Reviewer真实ID及被审产物SHA256。

逐条检查第3节10项、与迁移第5–7节/模型/交互一致性；尤其独立存储及跨进程CAS可实施、身份/世代与原字段保留、14字段及任务数组/描述/角色/交付未漏、确认与预览一致、无执行副作用、能力unknown不伪生效、文件归属无冲突、明确回退。现有tests是否导入安装旧包应列出，不接受测试名称替代证据。存在接口待猜/多存储未裁决/伪TeamVersion/零投递无验证方案则reject给具体修订项。真实使用review-task approve/reject；报告中引用最新hash。ARCH通过只代表实现合同可用，不代表P0上线。

## 5. BACK/FRONT/QA任务建议与独占责任

下列ID尚是建议，Lead未创建任务；Commander在ARCH通过后据最终契约add-task并生成真实prompt。CLI锁不隔离源码编辑，必须维持文件单一拥有者。

| 建议任务/依赖 | 唯一写路径（拟定，ARCH冻结后生效） | 验收与交接 |
| --- | --- | --- |
| BACK-001 P0-A / ARCH-001 | 新src/p0-adapter.js、test/p0-adapter.test.js；新增只读fixture；只读使用bridge.py，不改旧CLI | 字段/扩展/history逐值，身份世代/双workspace同slug，坏组隔离、coverage/stale、零控制调用；提交适配样例 |
| BACK-002 P0-B库/API / BACK-001 | 新src/p0-store.js、src/p0-contract.js、src/p0-api.js、必要独立存储桥及test/p0-store.test.js、test/p0-api.test.js；唯一拥有src/index.js接缝 | 存储/CAS/快照/失败保输入/重启恢复；独立命名空间；接口与共享fixture在此产出，后端不改client |
| FRONT-001 P0页面 / ARCH-001，集成依赖BACK-002 | 唯一拥有src/client.js、生成lib/client.js、新test/p0-client.test.js；不改index/package/build脚本 | P01/P02/P03、来源/兼容/unknown、全字段预览与任意任务DAG、恢复/撤确认/冲突、执行禁用；bundle同步 |
| QA-001 独立验收 / BACK-001、BACK-002、FRONT-001各自独审通过 | 仅projects/workbench-p0/reports/qa-*和独立fixture/探针命名路径；不修产品源 | 独立运行全套强制矩阵、真实GUI/浏览器、恢复与零副作用，报告失败/skip/限制；不能仅VM宣称GUI通过 |

BACK-001和BACK-002同一BACK Worker可顺序复用；如不同Worker也不共享写文件。FRONT可在ARCH通过后基于冻结fixture独立准备，BACK-002通过后集成，任何同文件改动排队。package/版本/打包/README/安装profile拷贝由Commander后续指定唯一集成人，未分配者不可顺手修改。每个任务完成都由不同实际Reviewer审，单独reports/back-001-review.md、back-002-review.md、front-001-review.md、qa-001-review.md；Commander维护实际ID映射。

## 6. 拟定P0接口骨架（ARCH须冻结，不声称已实现）

沿现有受控HTTP入口增加命名明确的 `p0-read`、`p0-draft-get`、`p0-draft-save`、`p0-plan-validate`、`p0-plan-confirm`、`p0-export`（可按架构裁剪），不要复用command/context-save/agent-message。`workspaceId`取注册项，服务端核对配置root及已核实workspaceKey；missionIdentity含世代，不仅slug。

保存请求基本结构：`{action,workspaceId,workspaceKey,missionIdentity,draftId,expectedRevision,requestId,payload}`。服务端拒绝客户端自称状态已完成/actualModel/hostSessionId等运行事实；新草稿与兼容Task分开。新建expectedRevision约定由ARCH明确，不能缺省覆盖。响应返回持久 `schemaVersion,revision,planRevision,payloadHash,confirmedPlanRevision,confirmation,source,observedAt,coverage,errors`，只有事务持久成功并回读后显示保存成功。

确认请求包含 `expectedRevision,planRevision,payloadHash,requestId` 和人工确认记录；服务端重新规范化/验证，不信任前端校验布尔值。保存、预览、确认、取消、导出允许访问新草稿API；“零投递”指零宿主消息/建会话/模型写/旧CLI状态写，不是禁止草稿HTTP请求。网络spy需区分这两类。

错误至少区分400字段/依赖/引用无效、403范围、404目标、409陈旧revision/异载荷requestId/世代冲突、413过大、503能力或存储不可用。返回字段级错误及当前revision，保留本地输入，不last-write-wins。兼容目标/原字段冲突、损坏源和部分失败必须显式展示，不返回空正常掩盖。

## 7. 强制测试、基线及回退门

以下均为将来实施强制项，本Lead未执行，不能勾成通过：

1. Commander M0：备份源码、lib、package/build/test、原账本/管理元数据及授权范围内必要资料；记录SHA256/采集时间/版本。恢复演练只用授权副本，逐字节/hash相等。活动账本不能盲拷回覆盖后续有效任务事件；回退源码与数据策略分开。
2. P0-A fixture：两workspace同slug、同旧Task ID、同slug重建世代、移动/复制需人工选择；扩展字段/中文/换行/管道/空白/history重复与顺序不丢；坏一组其他组仍在；目标双原文差异阻确认；events窗口与全量分开。
3. 存储：两个独立进程同expectedRevision只有一个成功，另一409；跨实例重开读回；损坏/权限拒绝/磁盘写失败/中途崩溃不假成功、不丢已提交快照；新schema拒绝误读；备份恢复hash与revision/确认记录一致。不能用同对象Promise.all代替跨进程测试。
4. P0-B：14入口逐一不同值预览/保存/刷新恢复；Task description/角色/必需交付及多任务数组也覆盖；空成果/标准/背景门/团队门、自环/循环/悬空/跨Mission依赖拒确认；草稿可存不完整；每关键内容和引用hash更改撤当前确认、保旧确认历史；陈旧确认/hash错/重复与异载荷requestId均测。
5. 副作用：对read/save/validate/confirm/cancel/export全流程设置host prompt/subagents.prompt/ensureSession/模型写/bridge command陷阱，调用数=0；原CLI权威文件与manual七字段前后hash不变（隔离无并发fixture）。不限制必要草稿API请求，不对活跃真实组做危险故障测试。
6. 构建与回归：运行现有 `node --test test/*.test.js`，明确每项导入工作区候选还是profile旧包，记录测试/skip数量；按ARCH冻结的确切独立测试命令补新覆盖。执行现有build前确认基线已保存；由唯一FRONT/集成人生成lib并核对产物与测试。不得安装缺依赖来掩盖环境缺口。
7. GUI：只在既有DSH URL验证候选已加载的真实版本/能力；刷新后首次使用、空态/错误/partial/stale、320/680/950宽度、键盘焦点/标签、禁用原因、草稿恢复/冲突与零控制。当前没有可用浏览器工具时需Commander安排已有浏览器能力或用户实测证据，不新起server、不以替身DOM冒充通过。未完成须列未验收，不假全绿。
8. R0：身份错绑、丢原字段/history、确认与预览不同、保存触发控制、原值/hash无法解释变化即停止新入口；恢复备份的候选源码/bundle或禁用P0入口，保留新库及导出/诊断，不删原数据。旧CLI继续权威。P0没有已投递副作用，不引入M2/M3回滚或自动清理活动Worker。

ARCH审核通过→Commander确认基线可恢复→实施任务独立完成及审查→QA独立证据→Commander最终核实。模型若仍unknown，P0可保持禁用并如实交付；真实浏览器/恢复/零控制等本轮核心门未过不能宣称P0验收完成。

## 8. 11:43 Lead只读交接核对与责任映射更新（不代独审）

已实际读取[ARCH提交](<projects/workbench-p0/artifacts/p0-architecture.md>)全文和最新[任务账本](<projects/workbench-p0/tasks.json>)；Get-FileHash实算SHA256=`BD20A29EC602393EE81C4FDA16A0E5954F3993DA02B0DC8F1A1B47EA4BB81DEB`，与Commander消息一致。ARCH状态review，11:42:20提交，当前review=null；本Lead不批准、不拒审、不改源码。下述为委派覆盖核对，不替代独立Reviewer的正确性判定。

实际角色映射：ARCH Worker=`7125b05f-9b85-4e4a-b138-738228dfba15`（账本assignee与提交一致）；ARCH Reviewer=`c6eddbf3-7820-4d79-a23b-46314278e7e5`（Commander回报已真实创建，Lead未额外核其谱系）；Lead/Commander保持第1节ID。后继Worker/Reviewer尚待Commander分配，不编造ID。Commander回报34文件基线已保存且逐hash一致；Lead未独立恢复演练，不把转引当本人验收。

| brief十项 | ARCH对应位置 | 快速覆盖结果 |
| --- | --- | --- |
| 1 范围/AC | 第1节 | 明确P0只准备、不写旧CLI、不投递 |
| 2 权威/原字段/世代 | 第2节 | 保留原JSON/字节/hash/扩展与history，身份显式登记，坏组隔离 |
| 3 唯一存储/CAS | 第3节 | 裁决Python sqlite3、BEGIN IMMEDIATE与条件UPDATE，不沿用Promise锁 |
| 4 schema/绑定/恢复 | 第2、3节 | user_version、复制/移动/世代、备份/容量/恢复门均有约定 |
| 5 背景/manual | 第2、5节 | 七字段只读，显式导入副本、本地引用与正式Knowledge分开 |
| 6 14字段/任意DAG | 第4节 | 有映射表，另含description/role/requiredDeliverables、任意任务数组 |
| 7 兼容团队与权威不足 | 第5节 | team_compat单列，不伪TeamVersion，生产authority未知默认禁确认 |
| 8 修订/预览/确认 | 第4、6节 | 统一canonical/hash、保确认历史、CAS/幂等与源guards约定 |
| 9 API/路径/fixture | 第7、8节 | 11个精确action、错误限制、导出与职责接缝 |
| 10 模型/验证 | 第9–11节 | 模型unknown、候选host与profile分离、跨进程/崩溃/恢复/零控制合同 |

责任正式对齐：第5节是早期建议，**实施文件归属以ARCH第8节及Commander最新账本为准**。BACK-001现为adapter+Python只读入口+SQLite store+contract及共享fixture唯一拥有者；BACK-002仅p0-api/index接缝与独立host/API测试；FRONT-001唯一client/lib及p0-client测试；package/README/部署由Commander另行指定集成人，INTEGRATE-001只是架构建议，当前未入账。

真实账本共5任务=ARCH加4个后继，并非已有5个后继：BACK-001依ARCH；FRONT-001依ARCH，两者仅在ARCH独立通过后并行；BACK-002依BACK-001；QA-001依BACK-002+FRONT-001（BACK-001为传递依赖）。FRONT可先按合同搭框架/mock，但不得在BACK共享fixture未就绪时并发创建/覆盖其路径，也不能把mock渲染当真实接入；共享fixture须经Commander路由到FRONT，合同冲突串行处理。

须向Commander明确的能力收口：ARCH第5节把生产reference-freeze/plan-confirm置为503 CONFIRM_AUTHORITY_UNAVAILABLE，只有fixture注入authority可验证成功确认；这是能力门下的保守交付，不是现场人工确认功能已可用。若独审接受，该限制必须随实现/QA/最终交付显式列出，不得用fixture通过升级为生产P0-B全部完成。另，当前只允许已绑定既有Mission保存草稿，不创建新旧CLI任务组，应同步前端入口文案。本文不对这两项作替代产品裁决，由Commander与独立Reviewer判定边界。

## 9. ARCH通过后实际成员映射与模型专项门（Commander后续路由）

以下为Commander在第8节采样之后的真实执行消息转引；保留第8节当时5任务/review状态，不倒改历史。Commander回报ARCH于11:46:18独立通过，源码实施已放行，后续新增INTEGRATE-001、MODEL-001后共7任务；Lead本轮仅更新报告，未重新运行实现测试、未代审或代领。

| 任务/角色 | 实际会话 | 当前路由边界 |
| --- | --- | --- |
| BACK-001 Worker | `00aeeb5b-ac24-4f62-87e2-d3c08415d10a` | 已创建放行，按ARCH第8节独占adapter/SQLite/contract及共享fixture，尽早经Commander报告fixture |
| FRONT-001 Worker | `7ce20954-5b7d-4cd3-8c30-c508b78d8576` | 已创建放行，只拥有client/lib及对应前端测试；不创建或改共享fixture |
| MODEL-001 Worker | `982f6f2f-54d8-4ba4-93a8-c37cb74e809f` | 只读研究模型目录、创建配置及实际生效回读；不实际切模/投递，不改DSH archive |
| INTEGRATE-001 | 待Commander分配/路由 | 已入账；QA人工启动门需等集成人独立审核，不能只因CLI旧依赖满足就自行启动QA |

ARCH Worker/Reviewer和Commander/Lead映射沿用第8节；其余实现Reviewer尚未路由到Lead，不编造ID或通过事实。实际最新状态以账本及Commander证据为准。

模型正式门：用户要求未来下发必须真实选择模型，`expectedModel`记录、角色名或当前默认模型均不能代替真实创建配置/模型选择及actualModel证据。MODEL-001需分清目录可见、选择接口可调用、创建参数支持、持久设置、实际执行模型回读各层证据；只有目录或仅配置写入不等于生效。当前Lead可见subagent工具无model参数，此事实不能被研究报告虚构扩参；若其他宿主接口可行，必须提供准确入口、作用域、权限和只读来源，并由Commander另行决定后续真实操作。unknown时不得宣称多模型已启用或真实下发已完成。

MODEL-001为独立追踪的正式下发能力门，不阻塞P0只读/草稿底座开发；也不因底座任务通过就自动关闭模型门。P0零投递与既有生产确认权限门持续有效。后续实现结果由Commander路由后，Lead再核共享接口、文件归属和验收证据，不越过独立Reviewer。

## 10. 用户最新纠正：Commander职责与低成本子任务模型策略

此前“尽可能使用主会话模型、默认继承主会话provider/model”的成本策略是错误理解，**作为历史已撤销，不再适用**。当前主会话只作Commander分派、协调和验收；专业实现、研究、专业交付写作全部下发真实子Agent完成，尽可能不使用主会话模型承担专业执行。复用现有成员与Lead会话，不新增无必要协调会话。

子任务优先选择已核实可用、足够胜任的低成本模型，**不默认继承主模型**。模型可用性/价格/实际用量未知须标unknown，不能按模型名猜价或宣称费用最低。实际Worker路由未回读，不得声称已切换或生效；expectedModel仍不能代替actual证据。不自动付费升级、不做付费生成探针、不静默fallback，必要独立审核不因降成本取消。

MODEL-002（依MODEL-001）与MODEL-003（依MODEL-002及FRONT-001）后续分派**显式允许选择**核实后的provider/model，使用受控精确route、单请求agentOptions、allowlist、prepare-confirm、幂等及真实公开权限契约，不绕tool preflight、不使用有全局默认副作用的selectModel。Commander路由已发现宿主目录及startActivation request.agentOptions支持per-request provider/model，待MODEL-001独审冻结；当前subagent工具无model参数不能推断宿主不支持。

模型dispatch为用户另行明确授权的执行能力，须独立命名空间并与P0控制隔离；P0零控制不禁止该授权dispatch。MODEL-002/003仍须按index/client/package唯一文件责任串行接缝，未授权者不并写。此节为策略纠正及委派要求，不是模型独审结论或已切模型证明。

## 11. 最新三级组织映射与本批代理执行请求

用户最新组织要求优先于第1–10节旧称谓：根会话 `session-20913093-3207-435d-bc7b-8d84f13fde04` 为**总指挥官**，只分派项目；本会话 `85cee3d8-343f-4793-8df4-d6150ba7e674` 复用为 **workbench-p0项目指挥官**，原工程Lead职责并入，负责全项目拆解、调度建议、接缝、独立审核结果核对与项目验收建议。团队/Worker/Reviewer负责专业执行及独审。历史Commander/Lead称谓保留采样，不表示当前角色不变。

当前运行时只有一层实际子会话：项目指挥官不得建孙Agent，也不能直接向兄弟Worker投递。总指挥官仅作为实际工具代理启动既有/新成员及消息转发；组织分派由项目指挥官提出，实际创建者仍是总指挥官，不冒称项目指挥官亲建或绕深度。模型路由未实际回读前不称低成本模型已切换。

本批已发给总指挥官的精确代理请求：

1. 原MODEL-001 Worker `982f6f2f-54d8-4ba4-93a8-c37cb74e809f`，按[独审R1/R2](<projects/workbench-p0/reports/model-001-review.md>)自行从blocked重领，以原assignee窄修[模型合同](<projects/workbench-p0/artifacts/model-dispatch-capability.md>)：CLI可信taskRef/锁内快照版本token、服务端resolver/模板版本、完整精确prompt冻结/展示/confirm重查与UTF-8等值；本阶段仅explicit，allowedRoutes∩动态目录，未选禁确认，不inherit/fallback、不默认主route，不按ID猜价。保留既有能力证据，不重研究/计费探针/切模；新hash提交后原独审串行复审。
2. 复用原ARCH Worker `7125b05f-9b85-4e4a-b138-738228dfba15` 作FRONT-001独立Reviewer（与前端作者不同会话），只读候选src/client、lib及p0-client测试、BACK共享fixture；唯一报告拟为 `projects/workbench-p0/reports/front-001-review.md`。独立运行4文件定向客户端测试，不build覆盖、不改前端/ARCH/fixture。核全字段/任务数组/服务端预览、CAS冲突/unknown同意图恢复、生产确认门、P0控制零调用及旧入口回归；VM/mock不能冒充真实GUI。真实review-task并回读，结果由总指挥官代理路由项目指挥官核对。
3. BACK-001 `00aeeb5b-ac24-4f62-87e2-d3c08415d10a` 按总指挥官路由9pass仍继续补损坏/schema/确认崩溃测试；未正式提交前不启动后端独审或BACK-002。本轮不重复采样，不把进度消息当独审通过。

项目指挥官已实际读取MODEL独审54行、模型原稿165行及前端交审54行。前端原测试输出被read识别为binary，未冒称全文读取；独审需按原编码只读或保存自己的UTF-8运行证据。前端8pass/0fail为Worker报告转引，尚非项目指挥官或独审运行结论。

