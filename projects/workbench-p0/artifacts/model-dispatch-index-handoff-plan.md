# MODEL-002 待移交入口最小diff方案（冻结预审期间，仅方案）

2026-11-20；Worker MODEL-002-developer-dispatch-worker。现6个src/test候选冻结为model-dispatch-test-utf8.txt所列hash，供7125窄模块预审。此文不是实施、独审或HTTP通过。未改index，未complete。必须BACK002 R1独审通过并由项目指挥显式移交后才执行；届时先读移交后的最新index，不覆盖BACK002改动。任何3src修订先报新版本及具体diff并串行实施。

## 1. 最小入口改动面

仅在移交后的src/index.js增加：三个模型模块import；可选受控Host依赖注入；嵌套modelDispatch配置；一个独立exact POST route `/api/agent-team/model-dispatch`。保留现/api/agent-team与p0所有分支、生产P0 authority=null，不将model action混进旧command路径。

配置默认 `{enabled:false,allowedRoutes:[],allowedRootSessionIds:[],allowedWorkspaceIds:[]}`，没有自动从目录/父route取默认，没有inherit。默认禁用时惰性初始化：不打开模型SQLite、不调用目录/resolve/创建。缺少依赖/owner-route兼容性不能启用；不得因为新增required inject让旧P0整个插件无法加载，若框架缺可选注入则维持禁用并报告，而非硬改旧依赖。

Host绑定函数均用正规ctx服务并保持this：ctx.llm.resolveCallConfig；ctx.subagents.startActivation/getProvider/resolveMaxDepth；ctx.agents.get；ctx.workspaceRegistry；ctx.sessionProjections；ctx.sessionController仅只读目录/投影。resolveAuthorizedWorkspace复用core.resolveWorkspace的registry与真实root校验，再转换为resolver所需内部root，不接客户端path。每请求重验root/live/policy；配置allowlist变更必须进入context fingerprint，现候选未完整冻结allowlist版本，需预审后报告具体修订。

## 2. owner不是客户端布尔：入口证据与限制

**历史门已撤销（项目指挥正式裁决）**：本节及§5.1额外runtime version/hash API门保留原文仅追溯，现不执行。当前以可信官方Host ctx.connection.fetch.register exact POST及真实Peer.owner前置检查为基础；历史hash仅追溯，不配置认证版本/客户端owner。依据reports/model-owner-route-contract-check.md，唯一执行入口是该exact route，不接旧command/RPC/server，方法路径不匹配不得执行。真实owner/nonowner留QA授权验证。已正式移交index，现进入P1/P2及入口实施，不再沿用冻结状态。

已保存公开connection实现dsh-client-connection/lib/index.js:820–836明确exact route匹配后、调用route.fetch前检查`peer.principal.kind === 'owner'`；840–849为正规register。注册时只使用`ctx.connection.fetch.register`，不另开server，不接受body/header ownerEvidence或actor。内部authorizationEvidence由已核兼容Host版本+来源SHA256生成，不由enabled或用户字符串伪称认证。

模型证据manifest列有connection文件完整hash，但这是先前采样记录，不是运行实例自动证明。移交时必须从可信模块元数据/正规Host兼容性机制取得当前connection版本并与已核公开实现来源对应；若公开Host没有可读取版本/API来确认，不能仅`typeof register==='function'`就声称owner gate已验证：维持503 OWNER_ROUTE_UNVERIFIED/disabled并报告项目指挥。不得读取安装凭证、token/cookie或探测权限，不改archive。预审及fake测试只证明注册器形状与候选行为，不证明当前GUI owner执行。

## 3. 实际只读观察：先明确可证层级

已读model-selection-projection.js:22–50：lastUsed仅来自request/header.config，next是pending或lastUsed。公开sessionController.projections({sessionId},signal)返回`kind:'sequenced',asOfSeq,values.modelSelection`，或migration-required/null；这只给全投影水位，没有该次请求/header独立seq、messageId关联或初次提交基线。不能把asOfSeq增长+lastUsed匹配伪造成“本次request已证实”，尤其其他事件也能涨seq。

最小只读适配可安全取得exact reserved child的projections并仅返回provider/model/reasoningEffort、kind/asOfSeq作为diagnostic hostLastUsed；绝不父会话lastUsed、next、完整header、prompt或原始异常。现API observeChild要求requestSeq/headerSeq/submittedWatermark；startActivation公开返回childId/messageId并未核实有submittedWatermark，现候选默认null。因此不能用fake自创submittedWatermark填生产。

本次最小index方案默认observeChild未接或返回unavailable，状态`hostRequestModel:null`、`verificationStatus:'unavailable'`、供应商执行unknown；UI不得verified。若后续要真正核实，需另经串行版本报告：使用已核公开只读follow/history事件，绑定exact child、origin/parent、initialMessageId、已提交request水位，找到本次request/header.config并核精确route；无法证明相关性则继续unknown，不扩大为研究/付费探针。不能用单纯projection替代该证据。

## 4. 入口负向候选测试（非真HTTP Host集成）

新入口测试路径须先报分配，优先允许现有独占model-dispatch-api.test.js在预审版本冻结结束后串行增加，禁止碰BACK002测试。fake连接注册器捕获exact路径并经Request/Response调用handler，计数所有创建/投递/全局切模spy；不是起server。

必须断言：
- default disabled、缺owner兼容性证据、非owner真实连接门（只有可复用connection harness时）、缺Host依赖、空allowlist/目录、非授权root/workspace均拒绝且startActivation/session.create/selectModel=0。
- 请求body/header伪owner/prompt/promptHash均不能越门；跨workspace/伪TaskRef、半route/inherit/未选400零创建。
- malformed JSON/过大body/异常目录/resolve错误使用固定脱敏code和no-store；不返回root、stderr、credentials、baseURL。
- parent inactive/backend能力变更/目录或allowlist版本变化/模板源变更409零创建；旧P0 confirm仍不可用，旧HTTP测试不被放宽。
- status在无可靠请求事件适配时明确unavailable/hostRequestModel null，即使projection.next或parent.lastUsed匹配也不verified。
- 仅fake合法创建验证冻结全文UTF8及精确agentOptions，所有计数局限隔离fake，不能称宿主已启动或付费模型实际执行。

## 5. 有界只读补核结论（13:13后，仅已存证据）

本轮仅读已存connection README/lib index、session-controller typert.host schema及本报告；没有提取安装archive新文件，没有目录RPC、agent创建、真实session或测试重跑。六个候选文件保持冻结。

### 5.1 owner exact route有公开保证，但运行版本来源缺口未闭合

connection/README.zh.md:34明确Host正规exact GET/HEAD/POST注册表；:49明确`fetch(request,peer)`及HTTP bridge须显式Peer，exact route对非owner返回403。connection/lib/index.js:731–734公开getter仅返回register；:826–831精确匹配后先查peer.principal.kind再调route.fetch。这构成已存版本的公开语义保证，不是仅靠ownerEvidence布尔。

但在本轮已存公开README和index服务接口中，未发现返回当前Connection包版本、实现来源或代码hash的公开方法。README的generation host信息是home（:58），不能当实现版本。已存manifest只能证明此前提取文件的来源/字节一致记录，不能自动认证当前运行ctx.connection与该版本相同。配置填sourceVersion/sourceHash、函数存在性、函数toString、客户端声明都不足以替代可信来源绑定。本轮无可交付的公开运行版本取得方法，因此**owner运行兼容性硬缺口仍在**；应请项目指挥决定后续Host可信版本证据来源或认可已存公开保证的部署绑定方式，不能由Worker编认证字符串，也不能用永久503冒称真实选模完成。

### 5.2 exact child事件可读；本次请求关联无公开保证

session-controller/lib/typert.host.js:2205公开follow(request,signal)；:2863快照含header、cursor、records/hasMore/projections，增量SessionEventEntry；:2867请求使用SessionAddress；:2883 history record就是event；:3047事件有type/seq/time/data；:3051 header含id/parentSession/origin，可核exact child与父关系。MessageBase :2571有id/content/source，user/message在:2855事件表。因此可从只读事件找initialMessageId对应user/message及其seq。

同一事件表的request/header仅`{header:EpochHeader,reason:RequestHeaderReason,startsSeries?:true}`；EpochHeader :2379仅config/adapterDefaults/tools。没有initialMessageId、requestId、触发user-message seq或turn/step关联字段。request/context :2735仅provider/model/contextWindow/systemPromptUpdate，也无message链接。事件先后关系与新child启发式不足以作为公开保证；快照有hasMore时尤其不能断言完整历史。现已存资料不能证明某header确由该initialMessageId触发，不能制造submittedWatermark，不能以projection.asOfSeq代替请求水位。

结论：只读exact-child诊断可实现；本次请求verified适配目前**缺少公开关联保证**。最小受限候选采用status unavailable/hostRequestModel null，lastUsed仅诊断；不实现伪requestSeq/headerSeq相关性。若后续要求runtimeDispatchAccepted，需要另行明确可用公开证据及一次真实业务授权prepare-confirm验证，不做探针。

### 5.3 两道验收门

implementationReviewPassed仅表示受限候选实现经独审；runtimeDispatchAccepted还要求实际入口owner来源/授权绑定成立和实际业务分派证据。当前两项硬缺口须随移交报告上报，不以禁用底座或fake绿测试冒称MODEL整体或真实选模完成。后续owner兼容门、status不可用、allowlist fingerprint的API/UI测试必须在7125预审反馈后先报版本再串行改3src；index仍须BACK002 R1独审及项目指挥显式移交。

## 6. 移交与提交门

收到BACK002正式独审引用和项目指挥具体移交消息后：读取最新入口、确认所有权/基线hash；先报需要的3src修订版本（allowlist/capability fingerprint、status不可用字段及正规owner证据处理），再改与测试；保存前后源码hash及UTF8输出，相关P0/旧入口回归由约定范围运行，不运行共享generator。完成后才complete-task --needs-review，由另一个实际Reviewer独审。当前12pass只属于窄模块fake候选，不代替这些入口测试或生产证据。
