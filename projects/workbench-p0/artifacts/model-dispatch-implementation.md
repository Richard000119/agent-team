# MODEL-002 R2 P1/P2及正式移交入口候选（待独立复核）

## R2权威更新（下文原窄模块段落仅历史）

项目指挥已正式释放6文件预审冻结并移交src/index.js唯一写锁；入口实算基线8686F34DA625185875BF28FA16BED4D3A7498EB6A8AA10C147D14127876C5B46、p0-api467D94E1F7D5557C5E365B73A113291B08EC0F15729164C2F203B0C88C917E18匹配后才编辑。唯一执行路径正规ctx.connection.fetch.register exact POST `/api/agent-team/model-dispatch`；未接旧RPC/command/额外server。官方owner前置契约是信任基础，runtime版本/hash额外门按指挥裁决撤销，历史hash只追溯。fake handler不证明实际认证门，真实owner/nonowner须QA授权验证。

P1：schema2新增独立occupancy表，key仅可信workspaceKey、missionId/generation、taskEntityId/generation；事务BEGIN IMMEDIATE覆盖占用检查、unknown/child预留与request登记。不同preview/token/route/request不绕过占用；冲突409 PENDING_DISPATCH_EXISTS仅在已有scope鉴权后含dispatchId。unknown/accepted均一直占用，无TTL/不存在快照释放或解锁接口，accepted保守阻止后续重派。schema1不迁移；现有库先DatabaseSync readOnly检版本，拒前不执行建表/journal PRAGMA。unknown/accepted两类旧ledger连续重开拒绝且bytes一致、无替代库测试通过。此为受限升级硬缺口，不提示删除库，不宣称平滑迁移。

P2：readAuth核真实registry/live root/workspace后，先检查previewHash与request fingerprint并恢复持久dispatch，早于TTL、源、目录、创建能力。新confirm request恢复也持久绑定指纹；换preview异payload409。撤权/跨scope403无句柄。仅新增reserve全重验source/template/context/catalog/归一化。Host readAuth与createCapabilities拆开；allowlist/root/workspace列表纳context fingerprint。公开状态始终verificationStatus=unavailable、hostRequestModel=null，忽略fake observeChild，不造watermark；accepted只表示Host调用返回指定child，不证明执行模型。

入口：enabled默认false、route/root/workspace allowlist默认空；禁用不打开模型SQLite、不调用目录/resolve/创建。模型额外服务不新增required inject，缺创建服务只模型503，旧P0仍加载；恢复不依赖llm/catalog仍核live/readAuth。最小Schema能力检测兼容旧只string/object测试替身；真实Host Schema GUI未验证。正规Host method调用保留ctx绑定，resolver使用真实Host root。合法fake入口使用隔离CLI fixture真实source读，验证完整UTF8 prompt与归一化provider/model/effort精确进入agentOptions，随后移除llm/catalog同confirm仍恢复原child，撤权拒绝。

新证据：model-dispatch-model-r2-utf8.txt含3src+index syntax各exit0、model3文件17pass0fail0skip exit0；model-dispatch-back-r1-utf8.txt为BACK5定向16pass0fail0skip exit0，包括旧context、P0confirm503与control0；model-dispatch-client-r1-utf8.txt为client4定向10pass0fail0skip exit0，未改client/lib。model-dispatch-protected-before/after.json记录此次所采23个保护文件一致；采样不是完整项目5JSON/manifest全覆盖证明，不扩大陈述。index在BACK/client后未再变，后续仅store/test更改并重跑model。所有持久输出UTF8。新hash见model-dispatch-r2-hashes.json；index新5970ed5085d018a89edbd795f1f8d21935cffa5d1476bbc20017d8c4c9aa842a。adaptertest字节未变，其余按新hash复核。

旧→新SHA256：adapter 34520193e63bc802e725eaad3bfda0a645334a79f1ed4ebc002cf329562e3cb3→34177cc6af98bde23901055e3522a93de1177bb42627ab75b71aced83b9b132e；store 6f89fcd1978ac1a2bc2334ffd7df4832339db886fbdb6bdafa485d22115dce6b→e6b53d160a920f2cfaf675d669488c88d516233227e4bb05505b32bf549028d3；api 5e08208da16c01141e096a16bfeb573715ea5c496d78a226ab9007ca9d6d57cc→097d3a248d9eaebe5d25faa672ea4c9d938382c37dba22dad8023803668c1ba5；storetest 02109b99e0aa420100f5ebcc8370cb31834785ae8ed3989e085a160f143975f9→7a190348130adc75eabe6768b55b9c43546461836eafeb087c82bb9fd00dc092；apitest f85a3ef9974dbf109231e2ffc97fe7aaa1ded76eb8b51f0ee30b177888a2d1df→bf8c91f66fbee9ddddbff366c7bf9096aa361f3453c73604cac5200f280a82f2；adaptertest仍589edc9398581dd932e4abacbce50c6bffa2b09a43d8018dcd44a9fe70c49686。

待7125对新P1/P2版本复核及入口/全审，不自审、不complete。implementationReviewPassed与runtimeDispatchAccepted分门；真实Host Schema/GUI/owner执行与本次request模型未验，没有付费/真实创建/server部署，不启动MODEL003。

## 原模块候选历史记录

Worker=`MODEL-002-developer-dispatch-worker`；2026-11-20。实际运行worker prompt及start-task；不自审。依据已审MODEL001v2合同，未改MODEL001/P0/共享fixture/generator/index/client/lib/package/README/archive；未启动server、未调真实startActivation、没有生产启用/推理/计费/凭证读取。

## 实际范围

新增独占3src：model-dispatch-adapter.js、model-dispatch-store.js、model-dispatch-api.js；3test：model-dispatch.test.js、model-dispatch-store.test.js、model-dispatch-api.test.js。没有额外持久脚本。adapter只读import已冻p0-contract.js canonicalize，不复制canonical协议。Node v24.17内置node:sqlite探针实际成功；未来运行环境不具该API时应禁用而非换存储。

- adapter：显式choice完整provider/model，默认disabled、动态目录∩allowlist，目录白名单投影；公开resolveCallConfig返回provider/model/effort归一化且冻结，单请求agentOptions准确进入唯一startActivation；backend spawn与LLM provider分离。无selectModel/session.create/fallback/default mutation。
- resolver：内嵌bundled Python仅URI ro读身份库，现CLI project_lock内读取project.json/tasks.json/goal.md；固定来源realpath/4MiB/严格UTF8/结构/重复ID，mission/task active、代际、parent/locator/source_originCreatedAt。锁内第二独立SQLite连接重查binding及完整mission/task记录，变化全程重试一次后409。共享canonical-v1完整三源token，包含全tasks扩展；cli-worker-v1完整固定模板Hash，拒任意版本。正文完整UTF8冻结。verifiedRoot/authorizedWorkspace来自Host context；没有身份映射不自动登记。
- Host context按已存公开证据核过workspaceRegistry.get().path/sessionIds、agents.get真live、session.header.cwd/parentSession/origin、parent.options、sessionProjections.stateOf(subagentModelSelectionPolicy)、getProvider('spawn').capabilities.agentOptions/depthLimit/prepareContinuable、resolveMaxDepth。ownerEvidence仅允许未来正规exact注册层注入，不接浏览器自报。当前没有index注册，不能据fake认为正规门已通。
- store：SQLite BEGIN IMMEDIATE持久request fingerprint、preview单次reserve+唯一childId；落盘unknown后才调用Host。重启/超时/不同ID重放不重复创建。无法保证跨宿主与本地库原子：reserve后未调用也unknown，Host接收后本地未落accepted也unknown，必须人工核实；不宣称exactly-once。未做自动重试/自动fallback。状态模型仅绑定child独立request/header seq水位并匹配精确route才填hostRequestModel；供应商执行unknown，next/父lastUsed不是actual。
- API是纯候选handler，无HTTP服务器。严格字段拒客户端prompt/promptHash。prepare source token、完整模板/正文/Hash/route/context/catalog冻结；confirm同源复核任变409。错误固定白名单、无stderr原文，catalog无credential/baseURL。root仅内部使用；公开preview targetBinding不泄canonicalRoot。完整CLI任务正文可能自带用户敏感内容，尚无对业务正文秘密自动识别的承诺。

## 验证层级

实际node --check三个src通过；候选三测试当前12pass/0fail/0skip，exit0。最新完整证据以model-dispatch-test-utf8.txt末尾hash清单为准；测试是隔离temp与fake Host，不是已安装HTTP/真实子会话运行证据。

覆盖：显式/未选/inherit/半route、交集、非法effort、归一effort进入agentOptions、全文UTF8等、safe整数/Unicode/换行、整个tasks其他task变token、真实锁竞争、锁内inactive/换代且binding不变拒绝、source/template/正文/伪hash/context变化零创建、同ID异指纹冲突、独立进程CAS恰一reserve、真实进程kill reserved前后和fake接收后落本地前、timeout重启同ID不重建、错误child观测不verified、目录secret剥除、live-parent/工作区/禁用/backend/depth/policy门。

kill的fake接收证据是独占temp receipt，不是Host真投递；不能包装为host exactly-once。所有temp fixture调用helpers/p0-fixture.js，只写其新temp root；没有运行generate-fixtures或写shared JSON。

### 已调查失败

1. 初轮makePrompt括号SyntaxError，exit1/0pass3fail0skip；已纠正。
2. 第二轮test构造snapshot漏binding必填字段，canonical正确拒undefined；exit1/2pass1fail0skip，已补test数据；未放宽canonical。
3. 后续3/5/6/8/9/11/12pass逐步扩展。最终候选输出/hash另存UTF8，失败没有冒称通过。

## 尚未完成 / 等待门

- index由BACK002独占，必须其独审通过+项目指挥显式移交后方可接；当前不complete-task，不称HTTP通。
- 还需入口正规owner-route注册和授权版本证据、配置默认禁用、安全Host注入、端到端HTTP负向及入口回归；安装/打包/上线/实际运行目录/真实child request/header尚未运行。任何实际付费创建须另获明确授权，不做探针。
- 请求观察当前由可信observeChild注入，尚未实现真实session query适配，故生产hostRequestModel不可称已验证。maxDepth来源已核，祖先深度最终仍由Host startActivation执行，不绕预算。
- 价格本route unknown，不宣称降费。允许配置的范围不得由目录推断授权。

待指挥检查独立模块并移交index；将按新hash与真实命令证据提交needs-review，独立Reviewer另审。
