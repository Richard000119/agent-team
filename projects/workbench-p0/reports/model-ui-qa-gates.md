# MODEL-003前端与最终QA能力门补充

本项目指挥要求；仅冻结brief，不启动MODEL-003。精确API字段待MODEL-002完整交审/独审后再核，不猜实现或运行事实。

## 两个独立门

- implementationReviewPassed：候选实现按合同经独立Reviewer审核；可包括默认禁用/权限不足拒绝、fake精确agentOptions及完整prompt等。它不证明真实Host已授权创建或模型实际运行。
- runtimeDispatchAccepted：运行Host正规owner exact-route契约已核、动态目录与allowlist真实有效、用户真实业务逐次prepare-confirm后有真实创建接收证据。accepted只证明创建/初始投递被接收，不证明本次推理已执行，更不证明供应商内部模型。不得为验收自动发付费探针。

这两个门须在前端能力说明/禁用原因和QA报告分开呈现，不能以CLI任务通过、fake测试或expectedModel替代真实门。若生产所有调用均503，只能宣称禁用底座已实现，runtimeDispatchAccepted不得通过；最终交付明确未开放真实dispatch，不能称用户真实选模需求全部完成。

## MODEL-003冻结前端要求（当前不启动）

- 等FRONT独审已通过且MODEL-002独审通过、项目指挥显式移交client/lib所有权后才执行。沿已审精确API，模型界面独立于P0准备/零控制；没有接口/认证即展示安全禁用，不借旧command/session接口绕门。
- 仅explicit、初始selection为空；候选为显式allowlist与运行动态目录交集，缺route禁confirm，不继承父/主模型/effort，不fallback、不自动升级。价格/可用性无证据标unknown，不凭ID猜成本/质量，不声称当前worker已降费。
- 展示完整可展开冻结prompt、模板/任务token、绑定、精确归一化provider/model/effort与权限/到期/无自动fallback；确认措辞明确真实创建并下发一个成员。accepted/unknown/failed分别显示，unknown保原ID/原请求及查询句柄，不自动重建。
- 未实现可靠请求事件关联时：`verificationStatus:'unavailable'`、`hostRequestModel:null`，显示“尚无本次请求模型证据”。exact-child projection lastUsed至多标“宿主该子会话最近请求记录（诊断）”，next标意图；不得显示verified/已证明本次实际执行。父lastUsed、asOfSeq增长、fake submittedWatermark、expectedModel均不能代替关联证据。
- 若后续真实适配可关联exact child/initialMessageId/request-header水位，按新冻结版本调整并由独审核证；供应商内部执行证明仍unknown。
- owner信任基于官方Host正规注入的connection服务及其exact POST注册/共享分发契约，不额外要求不存在的runtime版本/hash API；已存hash只作审查追溯。缺正规服务或权限/allowlist/目录/backend不足时展示安全code及禁用原因，不提供浏览器owner布尔、手填认证版本或“强制开启”入口。不得将同一执行器另接RPC/旧command/自建server来绕exact owner前置门；非匹配method/path的RPC fallback不在本owner论证内。依据[独立owner契约短核](<projects/workbench-p0/reports/model-owner-route-contract-check.md>)，此规则撤销handoff旧强制运行版本门，不撤销其他权限与状态证据门。

## 最终QA硬门

1. 保留P0生产confirm authority不可用与模型dispatch单独授权的区别，不能互相推导权限。
2. 分别列候选实现独审、真实运行创建接收、本次请求模型证据、供应商证明四层结果。未执行分别not-run/unknown，不把一层升级成下一层。
3. 默认disabled惰性初始化、伪owner/伪prompt/跨scope/half route/inherit/空allowlist/目录失败/源模板改变/深度预算均应拒绝零创建；错误脱敏、无全局默认变更。
4. unknown/断线/重启不重复创建，状态/UI不verified；完整预览与实际传递UTF8/agentOptions精确一致，持久幂等及来源版本变化要求重预览。
5. 真实测试仅在正规权限、已核运行契约和用户真实业务授权下逐次prepare-confirm，不为补证据发探针，不读取凭证、不绕tool preflight。运行门不可用即硬缺口披露，不以永久503宣布全量验收。
6. BACK/FRONT/MODEL-002/MODEL-003及最终集成相关独审与串行package门满足后才启动最终QA；真实GUI/HTTP/Schema/部署仍须实测，不用VM/mock替代。

本brief是项目指挥的验收与交接规则，不是任何模型任务已完成、生产启用或实际模型已切换的证明。
