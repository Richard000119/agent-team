# 下一批精确Worker prompt与唯一文件接缝

项目指挥官85cee3d8-343f-4793-8df4-d6150ba7e674准备；总指挥只代理实际工具执行。本文件不是启动请求，依赖未通过不得领取。优先复用已完成专业Worker，未读回实际模型路由仍unknown，不声称降费生效。所有实现修改必须遵循已审合同；被拒旧合同不作开工依据。

## BACK-002：优先复用00aeeb5b-ac24-4f62-87e2-d3c08415d10a

你负责BACK-002，仅BACK-001真实独审completed后可执行。先运行 `.\team.cmd prompt worker workbench-p0 --task BACK-002`，读最新tasks、p0-architecture第2–8及10–11节、BACK-001交付及独审报告，按唯一稳定assignee自行start。依赖未满足向项目指挥官报出，不抢跑、不代领。

独占：plugin/dsh-agent-team/src/p0-api.js、src/index.js、test/p0-api.test.js、test/p0-host.test.js、test/p0-support/**；主产物projects/workbench-p0/artifacts/backend-api-implementation.md及自己UTF-8测试输出。BACK库/contract/共享fixture只读；不改client/lib/package/旧CLI/bridge/安装profile。BACK001接口不符先报精确冲突，不私造第二套字段。index本阶段你唯一拥有，完成独审后项目指挥官移交MODEL002。

实现createP0Api冻结签名与11个p0动作，正规connection既有route、resolveAuthorizedWorkspace严格root授权；bootstrap与普通scope分开。逐action校验未知字段/UUID/大小/UTF-16长度，严格HTTP与统一响应/notice/JSON pointer；scope错误不得泄漏别空间revision。客户端actor/actualModel/Task.status不得抬权。默认confirmAuthority不可用，生产reference-freeze/confirm固定503；fixture authority只能测试注入，不能经HTTP解锁。保存成功来自store持久回读，CAS/幂等/unknown同ID查询契约不变。P0 handler零command/prompt/startActivation/ensureSession/selectModel控制，必要草稿HTTP允许。

直接测试工作区候选源码；缺schemastery仅test loader受限stub，不安装、不转测profile旧包。API覆盖read-bind-save-get-reference-validate-confirm-cancel-request-get-export以及403/409/413/503、损坏/unknown映射、中文/换行；host覆盖正规route/root/控制陷阱，生产确认拒绝与fixture成功分开。独立运行新增API/host及相关旧定向测试，写确切命令/退出/pass/fail/skip/hash。只在隔离fixture验证，不控制真实会话。VM/fake不能宣称真实HTTP/GUI通过；不build、不打包、不部署、不起server、不改archive。

仅提交独占文件与自身报告，complete-task --needs-review，不自审。列出index移交最小接缝与命令，只有独审通过项目指挥官才交锁。结果由总指挥代理回项目指挥官。

## MODEL-002：优先复用982f6f2f-54d8-4ba4-93a8-c37cb74e809f

仅MODEL-001 R1/R2窄修真实独审completed、新hash冻结后领取。运行worker prompt，读最新tasks、已审model-dispatch-capability与复审报告、engineering-delegation最新职责策略，以新任务稳定assignee自行start。原研究Worker若仍返工先不启动。依合同实现，不重做研究，不按旧被拒hash开工。

独占新文件：plugin/dsh-agent-team/src/model-dispatch-adapter.js、src/model-dispatch-store.js、src/model-dispatch-api.js、test/model-dispatch.test.js、test/model-dispatch-store.test.js、test/model-dispatch-api.test.js、test/fixtures/model-dispatch/**；主产物projects/workbench-p0/artifacts/model-dispatch-implementation.md及自有UTF-8证据。不改P0库/contract/fixture、client/lib/package/README/安装profile/archive。如需额外持久脚本，先向项目指挥官要独占路径并通知集成files，不顺手改package。

先完成独立adapter/store/API及fake测试；index接入严格等BACK-002独审通过且项目指挥官明确移交。此前零写index，不起临时server。接锁后唯一修改src/index.js模型独立exact route注册及服务/配置接缝，保持P0及旧入口；未接index只能报模块阶段成果，不能称任务完成/HTTP接通。禁止同文件并写。

功能按已审R1/R2精确字段实施：正规owner exact-route公开授权门，enabled默认false，显式allowedRoutes/root/workspace绑定；目录输出脱敏，候选=allowlist∩动态目录；仅explicit选择，未选禁confirm，不继承主route、不fallback或自动加价。公开resolveCallConfig解析并冻结provider/model/effort；不虚构tool私有preflight公共API、不绕公开权限。可信任务resolver、锁内token、固定模板版本/完整UTF-8 prompt来自服务端；prepare完整展示并持久冻结，confirm重查同源/模板/版本/权限/目录/backend，到期变化409；唯一startActivation只用冻结文本与单请求agentOptions。禁止selectModel/session.create修改全局默认，LLM provider与backend分开，遵守宿主深度预算。

持久CAS+requestId/fingerprint幂等+预留childId；超时unknown不得重建，重启同ID核实不能凭一次不存在快照就自动重试。hostRequestModel仅该child自己提交水位后的request/header，next/父lastUsed不是actual；供应商执行仍unknown。单独dispatch是明确授权执行，不套P0零控制；权限不足/未确认/负向路径须零startActivation。

先只用fake adapter与隔离库测试：客户端伪hash、任务/模板改变、跨workspace、未选route、目录/allowlist/effort/backend/深度失败、父/policy改变全拒绝；预览文本与传给fake的完整prompt UTF-8逐字节相等；agentOptions精确相等且不fallback；并发唯一reserved/提交、崩溃unknown恢复不重复、回读不符不verified、错误脱敏、原业务字节不变。合同冻结如要求跨进程/事务，需真实两个进程验证，不能同对象Promise替代。直接候选源码，记录命令/hash/失败/skip。

不为证能力发计费探针、自动升级、读凭证或擅自真实创建。真实业务dispatch需要运行动态目录/准确授权allowlist/逐次prepare-confirm，未运行不称实际选模通过。可用性/价格未知标unknown，不按ID推断成本/质量，不默认主模型。报告模块/index接入状态、enabled/生产能力unknown、fake与真实未执行边界。complete-task --needs-review，等待独立Reviewer，不自审、不动MODEL003前端。

## 串行接缝与后继门

| 文件 | 唯一责任顺序 | 门 |
| --- | --- | --- |
| src/index.js | BACK002→MODEL002 | BACK002独审通过+项目指挥官移交后MODEL写 |
| src/client.js、lib/client.js | FRONT001→MODEL003 | FRONT独审+MODEL002独审通过；MODEL003拥有者统一build |
| package.json、README、打包清单 | INTEGRATE001指定集成人 | 各模块冻结后串行集成；若此前集成过，新增模型改动须再核并独审 |
| QA001 | QA团队及独立Reviewer | BACK/FRONT/MODEL002/MODEL003及最终集成相关独审均通过，账本不足由人工门补，不因ready抢跑 |

MODEL003精确prompt待MODEL002已审接口后再冻结，避免猜字段。项目指挥官消化结果给后继代理执行请求，总指挥不承担专业研究或专业产物撰写。
