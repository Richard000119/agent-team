# MODEL-001 独立审核报告

当前结论：**v2 PASS / approve；以下保留v1 REJECT及返修历史。** v2已闭合R1任务/正文可信来源和R2仅显式选模策略；通过的是研究及可实施合同，不是运行选模或部署验收。

## 身份、版本与方法

Reviewer真实session=`c6eddbf3-7820-4d79-a23b-46314278e7e5`，CLI身份=`MODEL-001-reviewer-c6eddbf3-7820-4d79-a23b-46314278e7e5`；Worker真实session=`982f6f2f-54d8-4ba4-93a8-c37cb74e809f`，账本assignee=`MODEL-001-architect-model-capability`。本次分别实际session_trace，均为Commander `session-20913093-3207-435d-bc7b-8d84f13fde04`直属、无后代且不同会话。实际执行prompt reviewer workbench-p0 --task MODEL-001，PROMPT_EXIT=0。

全文分段读完[报告165行](<projects/workbench-p0/artifacts/model-dispatch-capability.md>)（交接称166行，以read实际输出为准），实算SHA256=`8C90CEBADBD522EA581609B23561AE75F071C98102939BF287E388ABE37364B9`，匹配交审值。读[18份证据清单](<projects/workbench-p0/artifacts/model-evidence/source-manifest.json>)并对全部本地副本实算hash，EVIDENCE_FILES=18、HASH_MISMATCHES=0。未重新从archive抽取；源archive逐字节一致仍是Worker提供的采集证据，未冒称Reviewer独立重采。

已读当前任务账本：MODEL-001=review、review=null、summary及assignee一致；项目当前9任务。既有根README/AGENTS/协议和P0基线沿本会话ARCH审核已读内容适用，未重写ARCH报告。实算原ARCH报告hash=`1A432789108A847314B5242310D58F5018EB73DBA63E91758502265378A9E564`及架构hash=`BD20A29EC602393EE81C4FDA16A0E5954F3993DA02B0DC8F1A1B47EA4BB81DEB`均不变。

## 已确认成立的部分

实际read相关公开原文及grep generated声明，未仅据标题或Worker判断：

| 检查 | 独立核实结果 |
| --- | --- |
| 目录与可用性 | controller types/catalog.js 10—59真实listProviders/listModels/resolveModelInfo，隔离provider失败；pi-ai index.js 1911—1927缺凭证返回[]，不是在线推理成功证明。运行具体条目unknown是正确边界。 |
| 选模入口 | generated Host声明AgentOptions、SubagentStartRequest、SubagentActivationSpec和startActivation与报告一致；subagent types/index.js 136—151校验capability及exact live parent；manager.js 316—400把解析agentOptions交给materialize并提交初始prompt；spawn源码能力true且无父seed。存在真实per-child路径。 |
| 继承与解析 | child-agent.js 41—91父request/header优先、requested覆盖、换route清旧effort；tool-subagent index.js 117—127实际resolveCallConfig，非公开工具preflight API。公开Host解析+独立allowlist方向可实施。 |
| 默认副作用 | commands.js 112—148普通create无model；155—185 selectModel设置next后后台saveSelection部署默认。因此合同禁止借selectModel分派正确。 |
| 观察证据 | model-selection-projection.js 22—50从request/header.config产lastUsed，next为pending或lastUsed；controller index.js 3656—3684区分sequenced和migration-required缓存。必须按child及提交水位关联，不等于供应商内部实际执行。 |
| owner权限门 | connection index.js 714、736—749、826—836及README26—53：入站认证、exact路由仅owner可达；不是个人ID。正规exact route加版本核实、enabled默认false、精确allowedRoutes与root/workspace约束是可实施授权方案；不能扩用于任意载体或自动解锁P0个人确认。 |
| tool策略区别 | tool-subagent index.js 91—98及538—557、settings40—63有工具私有policy捕获/继承；Host直接服务不自动调用该门，合同另做allowlist正确。 |
| 深度/竞态/恢复 | subagent types/index.js 121—128 resolveMaxDepth存在；合同要求复用政策、冻结agentOptions、CAS预留childId、unknown不重建、失败不fallback。未伪称宿主原子隔离外部parent-route变化。 |
| 文件及P0范围 | 独立model-dispatch模块/路由/测试，现index/client所有权交Commander串行分配；P0零执行及生产确认门不改。没有因发现Host能力而改旧架构或自动启执行。 |

以上足以证明模型选择能力研究有实质进展；不要求本研究读取凭证或运行计费探针。没有调用目录RPC、创建/投递/切模、安装、付费生成或修改安装archive。本Reviewer也未运行产品测试；fake测试和真实受控测试方案均为未来合同。

## 唯一必须修订项 R1：任务版本与冻结prompt的服务端来源

定位报告85—88、99、107、123行：prepare请求只有taskRef、expectedTaskRevision及promptHash；confirm却使用frozenPrompt，同时要求重查任务世代/revision并校验prompt。当前没有taskRef准确结构、可授权读取的数据源、任务revision定义、服务端prompt构造规则或可信resolver签名，也未定义冻结完整prompt存放及确认时比较方式。现CLI任务未提供该合同需要的通用revision；不能把客户端hash当实际待投递文本，也不能在confirm另拼出一段未经预览冻结的prompt。

这是唯一执行链输入，缺失会使实现者自行选择任意文本/版本规则；并非要求研究阶段先写实现或完成runtime选模测试。

请仅在Worker合同中补充一段可直接交接的最小规则：

1. taskRef精确结构与授权归属校验；支持现有CLI任务还是其他来源必须选定。没有真实整数revision时明确使用哪个锁内规范快照hash/版本token，不杜撰CLI字段；prepare和confirm采用同一比较规则。
2. 服务端如何取得实际投递prompt：固定模板/版本及字段来源，或受控且明确授权的完整输入；给resolver接口与返回的完整prompt、任务版本、hash和绑定证据。必须不依赖客户端promptHash证明正文。
3. 预览展示并冻结实际完整prompt（可折叠，但可展开）、模板版本、task/parent/workspace/model绑定及hash；store保存精确文本/结构。confirm重新读同一权威源/版本，变化409；投递只能用冻结文本，禁止临时重建或替换。没有合法来源时禁confirm。
4. 增加针对客户端伪hash、源任务变化、任务跨workspace、模板变化、preview展示与实际投递逐字节相等的fake测试断言；不要求新增计费探针。

这一修订不需要扩研究、不要求新宿主接口、不改P0现有门，也不由Reviewer代改Worker产物。其余能力及限制可保持。

## 追加验收变化 R2（首次拒审后Commander路由用户纠正）

用户撤销“默认继承主会话模型以控制成本”的旧输入，要求尽可能不使用主会话模型，主会话仅Commander，专业任务全部子agent执行。原稿52行的默认inherit/同主route建议不再符合最新验收输入；此为需求变化，不否定前述公开能力证据。

最小修订：默认explicit，候选只来自显式allowedRoutes与动态目录交集，未选route禁confirm；专业工作投递子agent，不把主会话作为执行fallback。不能按模型名称臆断费用/质量。同步Choice/API、prepare/确认及成本文案和fake默认选择断言；本阶段禁用inherit最明确，若保留为高级能力则必须非默认、用户逐次明确选择并符合最新策略，不能隐式回落父route。需重提新hash，不能沿旧hash通过。R1正文来源及版本合同仍须同时闭合。

## 正式决定

已实际执行review-task --reject，返回“审核结果: 退回修订”，REVIEW_EXIT=0。实际read回任务账本144—175行：MODEL-001.status=blocked，review.approved=false，reviewer为本独立身份，review_history一条同反馈记录，时间=`2026-11-20T12:00:16+08:00`。仅手工写本报告，保留ARCH报告，不启动后继。

## v2 返修复审（2026-11-20）

审核前read当前账本MODEL-001=review、review=null，原12:00:16拒审历史保留；同原assignee于12:07:02重提。实算新稿SHA256=`AC0B286BD94B38B4C0FE1C146B2C16AED663868704384276CA5A175B81CB7D0E`，匹配交审值。分段读188行，重点复核54—64、78—113、122—130、145—149、171—173；保留原18份证据及初审判断，不重复扩研究/重采archive或运行付费探针。

- **R1闭合**：TaskRef精确定义workspace/mission/task UUID与世代，locator只能由服务端绑定解析；锁内读取完整project/tasks及goal原文，含所有任务/扩展而非单行摘要；canonical-v1 SHA256构成taskVersionToken，不杜撰CLI整数revision。cli-worker-v1固定顺序与逐字模板常量、templateHash、共享canonicalize/原文规则明确，可信resolver返回正文/token/hash/证据，客户端promptHash/promptText字段400。正文完整进入可读preview与store，confirm同源重查token/模板/正文，变化409；实际投递只取冻结promptText并校验UTF8 hash。补充fake逐字节一致/跨空间/变源/变模板断言。属于可实施接缝，不要求研究阶段已有resolver实现。
- **R2闭合**：Choice仅explicit，初始selection=null；缺少/半route/inherit均400且零创建，候选allowlist与动态目录交集；不继承父route或effort，不以父模型fallback。主会话只总指挥、专业执行全部child；费用无证据即unknown，不凭名称推断价格或质量。UI/API/确认及测试一致。宿主继承只保留源码能力事实，不是产品选项。
- **既有边界未破坏**：owner scope仍非个人ID；正规exact route认证/授权、真实父workspace绑定、精确allowedRoutes、默认disabled及运行路径核验仍必需。原P0确认禁用及零执行范围不改；selectModel禁止以避免部署默认副作用；lastUsed仍仅hostRequestModel而非供应商内部证明。未知结果不重建、显式冻结选择及外部并发隔离限制保留。

已实际review-task --approve，REVIEW_EXIT=0；审核后架构新稿hash仍为上述v2值。实际read账本162—198行确认status=completed、review.approved=true、reviewer为本独立身份，时间=`2026-11-20T12:10:18+08:00`；review_history保留原reject及本次approve两条记录。

**v2无剩余阻断项，approve。** 新增测试全为未来断言，runtime目录、backend注册、owner路径、计费请求及供应商证明仍未验收。此结论不授权自动开启部署/探针或后继任务；Commander负责正式分配独占入口并安排集成门。
