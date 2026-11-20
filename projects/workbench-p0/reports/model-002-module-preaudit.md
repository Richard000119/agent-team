# MODEL-002 独立模块窄预审（非最终审核）

2026-11-20 UTC+08:00；Reviewer session=7125b05f-9b85-4e4a-b138-738228dfba15，作者982f独立。依项目指挥路由，只审模块候选，不执行review-task，不改源码/index/fixture，不build/install/generator/真实Host调用或付费。当前任务尚未交审，本文不是批准上线。

## 输入与版本

已读[实现报告](<projects/workbench-p0/artifacts/model-dispatch-implementation.md>)、[MODEL001v2合同重点](<projects/workbench-p0/artifacts/model-dispatch-capability.md#L135-L175>)、三src及三test。实算三src hash匹配指挥输入：

- adapter `34520193E63BC802E725EAAD3BFDA0A645334A79F1ED4EBC002CF329562E3CB3`
- store `6F89FCD1978AC1A2BC2334FFD7DF4832339DB886FBDB6BDAFA485D22115DCE6B`
- api `5E08208DA16C01141E096A16BFEB573715EA5C496D78A226AB9007CA9D6D57CC`

为避免单行长代码工具截断，在本人reports生成仅插分号换行的审读副本，未改产品；Python嵌入部分以原文件为准，副本不作为可运行代码。未重跑已全绿矩阵，仅运行[隔离疑点probe](<projects/workbench-p0/reports/model-002-module-preaudit-probe.mjs>)：temp独立SQLite、fake adapter从不调用Host，exit0。

## 硬疑点 M2-P1：unknown保护只限preview，可换prepare ID绕开

[store reserve](<plugin/dsh-agent-team/src/model-dispatch-store.js#L10>)在同preview持有dispatchId时，新的confirm requestId返回原dispatch，正确避免重复；但没有task/绑定级未决意图索引。[API prepare](<plugin/dsh-agent-team/src/model-dispatch-api.js#L8>)同一CLI task、同token、同route只要换prepare requestId便产生新preview，confirm可再reserve新child。旧dispatch处于unknown不会被查询或阻止。

本人隔离输出：

```text
SAME_PREVIEW_DIFFERENT_REQUEST calls=1 sameChild=true
NEW_PREPARE_SAME_TASK_WHILE_UNKNOWN calls=2 distinctChild=true statuses=unknown,unknown
```

这不是仅“同requestId不重复”未测；原unknown实际可能已由Host接受。当前只换requestId/preview，未进行真实child核查或明确解决原unknown，即可再次派同Task。MODEL001v2要求unknown不自动新建、先核查原child。本模块声称“不同ID重放不重复创建”须限定或修复，不能当前宽泛表达。

建议集成前窄修：按可信workspace/mission/task generations及冻结源版本维护未决意图唯一性；新prepare可以展示，但confirm遇同任务已有reserved/unknown须返回原dispatch/明确冲突并给原状态句柄。若业务允许人工新意图，须显式说明旧unknown风险并经项目裁决的独立解除动作，不把新的requestId当解除；不能只靠前端按钮禁用。增加两个prepare ID、两个confirm ID、跨重启unknown的负向零新增调用断言。若指挥裁决“只保证同preview幂等，允许显式新preview重新投递”，需先书面收窄合同和风险提示，不能把现状称task级不重复。

## 次级恢复缺口 M2-P2：confirm重放先做易变源/TTL校验

API confirm先重解context/source/TTL/catalog，再reserve读取既有request。已reserve但响应丢失后，任务变化、父模型改变或preview过期会使原ID重试返回409，而不是原dispatch句柄。即使新confirm ID指向同preview已有dispatch也一样。不会因此在同preview重复Host调用，但恢复体验不符合“同ID原结果回读”的宽泛声明。

建议只读核清输入fingerprint并鉴权后优先找已持久化原request/preview.dispatchId，返回原unknown/accepted；不能对已reserved执行再次dispatch。新创建路径才要求完整源/TTL重验。若保留当前语义，至少错误响应返回原dispatchId/childId并明确只能status，不让客户端丢失对账句柄。此项为静态发现，未另跑全矩阵，不宣称动态复现。

## 其余专项核查

### 可信resolver / token /模板

adapter使用固定cli-worker-v1，token覆盖canonical-v1绑定+完整project/tasks/goal，正文由服务端选task与完整源生成而非客户端prompt。Python只读URI身份库先查binding与active任务/mission、父子locator、originCreatedAt；真实project_lock内读三源，第二SQLite连接重查完整身份行与binding，遇变重试一次后409。路径realpath/4MiB/UTF8/重复task校验存在。嵌入导入workspace agent_team.py为工作区信任代码，不是安全沙箱；不应对不可信工作区宣称安全执行边界。现有单测确覆盖锁竞争及锁内generation/inactive，未重新运行。

### Host与浏览器伪造

API顶层严格字段拒prompt、promptHash、ownerEvidence及额外Host字段；真实ownerEvidence是createHostDispatchContext的服务端闭包配置，浏览器请求不能覆盖。context核root/workspace allowlist、registry sessionIds/path、live agent、root cwd/parent、spawn能力/depth、parent policy，fingerprint冻结授权证据/父route。当前ownerEvidence只核kind/scope，sourceVersion/sourceHash的真实有效性必须由尚未落地的正规exact-route注册层保证；不能fake注入后称已核owner权限。authorize同样必须来自真实注册层，不接受浏览器bool。

### observeChild / 脱敏 /目录

status只接受dispatchId，通过持久preview取授权context；观测childSessionId需精确等于reserved childId，requestSeq大于submittedWatermark、headerSeq至少requestSeq、route canonical精确匹配才填hostRequestModel。供应商执行仍unknown。当前observeChild为可信注入，真实session query、初始message绑定、序号的安全整数/事件类型/水位获取尚未实现；不能依据fake认为真正host request已验证。建议适配层明确校验有限非负安全整数及初始消息归属，并防seed/父header混用；缺失水位不得标verified。本人timeout probe使用几组seq未把unknown提升verified，符合当前保守结果。

catalog只白名单投影provider/model/name/reasoning，selection执行严格目录∩allowlist，错误返回固定码/统一文字而非原stderr；preview移除contextFingerprint/binding并不泄canonicalRoot。完整prompt包含用户业务正文，不能保证正文不含用户自带秘密，报告已诚实声明。目录name等仍是Host数据展示，不是运行授权。未真实读取目录/凭证或供应商请求。

## 结论与移交门

**发现M2-P1需要指挥裁决/模块窄修；M2-P2应在集成前明确恢复合同。预审不作正式approve/reject。** 当前index、正规owner exact-route及真实observeChild适配尚未接入；不以其未接入单独判本独立模块失败，也不把fake替代品冒认为生产能力。请通过Commander转作者及项目指挥核对；修复只归MODEL002拥有者，不由Reviewer代改。最终交审仍需真实新hash、正式测试及独立完整审核；本次未运行付费/Host创建，未finish项目。
