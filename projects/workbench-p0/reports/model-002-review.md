# MODEL-002 正式独立审核 — REJECT：固定模板合同偏差一项

Reviewer `MODEL-002-reviewer-c6eddbf3-7820-4d79-a23b-46314278e7e5`，作者982f独立，账本原assignee=`MODEL-002-developer-dispatch-worker`。2026-11-20，实际prompt reviewer exit0；交审账本MODEL002=review、review=null，MODEL001依赖completed/approved。AC是“真实目录白名单投影和精确route准备确认；单请求agentOptions不改全局；幂等权限父绑定与失败不换模；候选源码测试及运行证据分层”。不以未授权真实计费探针缺席单独拒绝受限实现，也不将fake或disabled503当真实选模完成。

## 交审版本与独立证据

已读MODEL001v2及其独审、最新实现报告、R2 hashes、原P1/P2预审与R2复核、owner契约短核、UI/QA门及保护范围补正。MODEL001v2实算SHA256 **AC0B286BD94B38B4C0FE1C146B2C16AED663868704384276CA5A175B81CB7D0E**，与正式已审合同一致。

独立读取3src/3test及index，七项实际SHA256全部匹配[冻结记录](<projects/workbench-p0/artifacts/model-dispatch-r2-hashes.json>)：

|候选|SHA256|
|---|---|
|[adapter](<plugin/dsh-agent-team/src/model-dispatch-adapter.js>)|34177CC6AF98BDE23901055E3522A93DE1177BB42627AB75B71ACED83B9B132E|
|[store](<plugin/dsh-agent-team/src/model-dispatch-store.js>)|E6B53D160A920F2CFAF675D669488C88D516233227E4BB05505B32BF549028D3|
|[api](<plugin/dsh-agent-team/src/model-dispatch-api.js>)|097D3A248D9EAEBE5D25FAA672EA4C9D938382C37DBA22DAD8023803668C1BA5|
|[adapter test](<plugin/dsh-agent-team/test/model-dispatch.test.js>)|589EDC9398581DD932E4ABACBCE50C6BFFA2B09A43D8018DCD44A9FE70C49686|
|[store test](<plugin/dsh-agent-team/test/model-dispatch-store.test.js>)|7A190348130ADC75EABE6768B55B9C43546461836EAFEB087C82BB9FD00DC092|
|[api test](<plugin/dsh-agent-team/test/model-dispatch-api.test.js>)|BF8C91F66FBEE9DDDDBFF366C7BF9096AA361F3453C73604CAC5200F280A82F2|
|[index](<plugin/dsh-agent-team/src/index.js>)|5970ED5085D018A89EDBD795F1F8D21935CFFA5D1476BBC20017D8C4C9AA842A|

[before](<projects/workbench-p0/reports/model-002-review-before.json>)/[after](<projects/workbench-p0/reports/model-002-review-after.json>)22项前后无漂移；包括七候选、六P0/API库、client源码/lib、五JSON/manifest和MODEL001合同。探针后再次实算CURRENT_DRIFT=0。另[历史保护逐项比较](<projects/workbench-p0/reports/model-002-review-protected-historical-check.json>)当前23文件对作者历史before-map全部匹配，不倒称本人历史时点采样。早期protection-check使用错误数组形状查map返回0匹配/0不匹配，不能作历史证据；已调查后用正确map遍历独立23/23确认，旧证据保留。manifest仍 **F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57**；事故v2基线，不冒称事故前字节恢复。

从plugin/dsh-agent-team依作者准确命令分组独立重跑：

```
node --test test/model-dispatch.test.js test/model-dispatch-store.test.js test/model-dispatch-api.test.js
node --test test/p0-api.test.js test/p0-host.test.js test/p0-store.test.js test/p0-contract.test.js test/p0-adapter.test.js
node --test test/client.test.js test/manager-client.test.js test/p0-client.test.js test/console-navigation.test.js
```

- [MODEL UTF8](<projects/workbench-p0/reports/model-002-review-model-utf8.txt>)：exit0，17pass/0fail/0cancel/0skip，4815.3147ms。
- [BACK UTF8](<projects/workbench-p0/reports/model-002-review-back-utf8.txt>)：exit0，16pass/0fail/0cancel/0skip，31646.245ms；workspace index直接导入、test-only Schema stub/control0，旧context及生产P0confirm门仍通过。
- [client UTF8](<projects/workbench-p0/reports/model-002-review-client-utf8.txt>)：exit0，10pass/0fail/0cancel/0skip，892.4252ms，含源码/现有bundle一致断言；没重建bundle。

## 唯一阻断 M2-R1：cli-worker-v1未按已审固定模板构造

已审[合同:108](<projects/workbench-p0/artifacts/model-dispatch-capability.md#L108>)给出逐字模板，任务JSON中有`workspacePath:authorizedWorkspace.canonicalRoot`，并明确“任何正文/来源选择规则变化必须升版本”。实际[adapter:17](<plugin/dsh-agent-team/src/model-dispatch-adapter.js#L17>)接受workspacePath但完全不用，改成`workspace:'bound-workspace'`；[resolver:76](<plugin/dsh-agent-team/src/model-dispatch-adapter.js#L76>)确传canonicalRoot，却被丢弃；版本仍[adapter:15](<plugin/dsh-agent-team/src/model-dispatch-adapter.js#L15>)的cli-worker-v1。当前报告没有给这项合同变更的批准/升版本记录。

不是正文截断或preview/delivery不一致：二者确实相同。问题是绿测试只比实现自身生成的preview与delivery，未把它与已审**固定模板**作独立golden比较，因此“固定版本含义相同”的合同仍未满足。去除绝对路径可能有隐私理由，但Reviewer不能自行修改已审AC/合同或默许未升版本替换。

独占[probe](<projects/workbench-p0/reports/model-002-review-probe.mjs>)只调用纯makePrompt、使用虚构隔离路径，无Host/付费/源文件修改。命令`node projects/workbench-p0/reports/model-002-review-probe.mjs`，exit0。[输出](<projects/workbench-p0/reports/model-002-review-probe-utf8.txt>)：version=cli-worker-v1，CONTRACT_TEMPLATE_BYTES_EQUAL=false，actual有workspace=bound-workspace而无workspacePath，改传入workspacePath不改变正文。真实rootSessionId按调用参数代入，不用合同伪代码中的verifiedRoot.id歧义制造另一错误；仅workspace字段差异已足够复现。

**最小窄修（项目指挥已明确裁决）**：没有授权替换模板，按原已审cli-worker-v1恢复`canonical({taskRef,rootSessionId,workspacePath:authorizedWorkspace.canonicalRoot,project:snapshot.project,task,goalText:snapshot.goalText})`；root仅可信resolver取得。外层诊断不得泄canonicalRoot不意味着owner确认的完整业务正文要删该字段。维持v1修正为合同，不扩新版本架构。增加独立五句+canonical payload字节oracle（独立构造五句，不调用同makePrompt或仅复用PROMPT_TEMPLATE自比），覆盖中文/空格/换行/路径、workspacePath真实键值无占位以及UTF8/hash。现独占probe复用模板常量只为隔离定位字段偏差，不声称已替代完整五句oracle。templateHash应同时覆盖payload字段构造规则，不能仅hash恒定占位常量。不要由Reviewer改源、重写合同或用旧hash通过。不要求运行真实计费探针、解锁accepted、迁移schema1或扩大到前端。

**恢复边界**：已reserve记录的旧prompt、旧requestId/child绝不能原地改写或回拼新正文，应继续按P2优先恢复原unknown/accepted句柄对账。未reserve旧preview在当前正文或templateHash变化时409要求重新预览。修复模板不能使unknown恢复依赖新模板可读性，也不能借修模板解除P1占用。复审须核上述两类持久状态及新独立oracle，重跑只限有影响的分组。

## 其他专项结果（没有据此否认已闭合部分）

- **owner/唯一入口**：[index:127—150](<plugin/dsh-agent-team/src/index.js#L127-L150>)正规ctx.connection.fetch.register exact POST独立模型path，未把模型动作接旧command/RPC或自建server。官方服务可信是前提；ownerEvidence由该内部闭包固定创建，浏览器字段严格拒绝，不读取用户sourceVersion/hash认证。按[owner短核](<projects/workbench-p0/reports/model-owner-route-contract-check.md>)不强制不存在的runtime hash API。非匹配method/path的RPC fallback不享此认证门，当前未发现其接同一模型执行器。fake直接调用handler不是实际Peer认证实测。
- **disabled/缺依赖**：默认false/空allowlist，禁用早于store/catalog/resolve/创建；未新增required模型依赖，缺服务仅模型503，P0继续加载。恢复只需readAuth，不依赖创建服务。正规ctx方法以ctx对象调用，this未被脱绑。
- **授权及选择**：readAuth核真实授权registry/root realpath、root sessionIds、live agent.id及header cwd/origin/parent；creation context另核spawn agentOptions/depthLimit/prepareContinuable、maxDepth、parent policy。allowed route与动态目录交集、resolveCallConfig保持provider/model且冻结归一effort；policy、父route、allowlists、budget等入fingerprint，confirm变化409。无inherit、父模型fallback、selectModel或全局默认切换。外部检查至Host创建竞态仍由合同披露，不宣称跨宿主原子。
- **resolver**：仅真实CLI映射，active mission/task五元代际/parent/locator/originCreatedAt，白名单固定三源、realpath/大小/UTF8/JSON唯一任务；project_lock内完整project/tasks/goal，所有tasks扩展参与token。第二独立SQLite连接重读完整mapping及binding，变化最多重试一次；共享canonicalize，客户端prompt/hash不作权威。工作区agent_team.py被import属可信工作区前提，不是任意恶意工作区沙箱。除上述模板字段偏差外，同源重验、冻结prompt/hash及fake实际UTF8/agentOptions断言成立。
- **P1**：[store:5—8,45—56](<plugin/dsh-agent-team/src/model-dispatch-store.js#L5-L56>)可信workspaceKey/missionId-generation/taskEntityId-generation独立occupancy key，不随preview/route/token/request变化；BEGIN IMMEDIATE将占用、unknown/child及request原子登记。独立重跑跨进程CAS与真实process kill测试，fake receipt不是Host接收证明。unknown/accepted均不自动释放，无TTL或解锁接口，accepted后持续占用是已明示保守限制，不宣称允许无限重派。
- **旧库**：[store:17—25](<plugin/dsh-agent-team/src/model-dispatch-store.js#L17-L25>)先readOnly读user_version，schema1拒绝前不journal/建表；独立测试unknown/accepted连续重开拒迁、字节不变无新库。它是受限新schema底座，不是无损平滑升级，后续产品需正式迁移设计而非删除原库；按当前受限AC不单独判阻断。
- **P2**：[API:32—49](<plugin/dsh-agent-team/src/model-dispatch-api.js#L32-L49>)先stored preview真实scope readAuth，再previewHash/request fingerprint和recover；恢复早于TTL/源/目录/LLM创建门，原/新confirm句柄可恢复原dispatch，新ID也持久记录指纹。源坏、TTL过期、创建服务移除不丢已持久句柄；异payload409，撤权跨scope403无句柄。只有新reserve全量重验，unknown绝不重建。
- **状态/错误**：production hostRequestModel=null、verificationStatus=unavailable；忽略observeChild fake，parent lastUsed/next绝不升verified。accepted只表示Host返回指定child而非推理运行；supplierExecution在status明确unknown。目录白名单只剥credentials/baseURL等非公开字段，错误固定码/通用message；完整业务prompt可含用户敏感原文，不许承诺自动抹除所有业务秘密。

## 正式结论、范围与历史

**REJECT，仅M2-R1固定模板合同漂移需要原作者窄修/正规变更重提；43绿不覆盖此偏差。** 原P1/P2及R2预审和失败/事故证据保留，不倒称旧版本正确。首次artifact路径exit1已经纠正，不因此要求重复提交或作为本次拒审理由。

implementationReviewPassed本次尚未通过；runtimeDispatchAccepted也没有验收。未验真实owner/nonowner、运行动态目录/Host Schema、GUI/部署、真实child request/header/供应商执行；没有安装/构建/server/archive提取/凭证/真实创建或付费。未改产品/作者test/fixture/generator；只有本独审及独占证据。实际CLI review-task --reject返回“退回修订”、REVIEW_EXIT=0；随即read回[账本:241—278](<projects/workbench-p0/tasks.json#L241-L278>)：MODEL002.status=blocked、review.approved=false、稳定Reviewer一致，review_history保留同条正式拒审，时间2026-11-20T13:47:27+08:00。作者assignee未改，依赖/AC未改。结果由代理Commander转85cee，不finish项目、不启动MODEL003。
