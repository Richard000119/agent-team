# MODEL-002 R2 窄复核

结论：**原P1/P2在指定冻结候选的本次窄复核范围内闭合，未发现新的硬缺口。此为预审，不是整体approve或runtime验收。** 未执行CLI review；任务未complete。本报告由原独立Reviewer session 7125b05f-9b85-4e4a-b138-738228dfba15编写，作者982f独立。

## 版本与输入保护

已读[原预审](<projects/workbench-p0/reports/model-002-module-preaudit.md>)、[最新R2实现说明](<projects/workbench-p0/artifacts/model-dispatch-implementation.md>)、[七候选冻结hash](<projects/workbench-p0/artifacts/model-dispatch-r2-hashes.json>)、三src/三test及[index入口](<plugin/dsh-agent-team/src/index.js>)。独立probe运行前和运行后都实读全部7文件，逐项SHA256匹配冻结记录，前后hash及bytes完全相同。index=`5970ed5085d018a89edbd795f1f8d21935cffa5d1476bbc20017d8c4c9aa842a`。

同次前后独立核五JSON+manifest，与[BACK v2 after](<projects/workbench-p0/reports/back-001-v2-hashes.json>)逐项相等；五JSON bytes等manifest登记。manifest版本`p0-contract-fixtures-v2-incident-rebaseline`、SHA256=`F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57`，当前2123 bytes。当前长度实测，不编成历史长度。仍是事故后新基线，不是旧字节恢复。

已读[当前保护JSON](<projects/workbench-p0/artifacts/model-dispatch-protection-current-v2.json>)、[范围补正](<projects/workbench-p0/artifacts/model-dispatch-protection-scope-r2.md>)及[历史before](<projects/workbench-p0/artifacts/model-dispatch-protected-before.json>)/[历史after](<projects/workbench-p0/artifacts/model-dispatch-protected-after.json>)；两历史记录确列全部五JSON和manifest，所列hash相等。这是对记录内容的核查，不是本人追溯到历史时点采样。本人动态核验覆盖本次7+6，不扩大到部署SQLite或全项目。

本人证据：[隔离probe](<projects/workbench-p0/reports/model-002-r2-preaudit-probe.mjs>)、[完整UTF8输出](<projects/workbench-p0/reports/model-002-r2-preaudit-probe-utf8.txt>)。从plugin/dsh-agent-team执行`node ../../projects/workbench-p0/reports/model-002-r2-preaudit-probe.mjs`，exit0。没有重跑作者17/16/10或43绿矩阵，作者数字不充作本人证据。

## P1闭合：可信任务占用与旧库保守拒绝

schema2 occupancy键固定workspaceKey、missionId/generation、taskEntityId/generation，独立于token、route、preview、requestId。真实resolver在prepare及新confirm前核身份绑定，不能仅用客户端变字符串绕过。BEGIN IMMEDIATE内完成占用检查、unknown预留、唯一child、preview关联与request记录。没有TTL释放、自动重派或解锁入口，accepted仍保守占用。

本人按旧probe更新：原API只要新prepare ID可二次activation；R2需要完整taskRef，首次unknown后换token/route并发confirm两个新preview均409 PENDING_DISPATCH_EXISTS，返回同原dispatchId，activation总数1。关闭重开同库后新confirm仍409同句柄；手动将隔离记录标accepted后，再confirm其他preview仍409，TTL推进后原confirm恢复accepted。这里手动update是本人temp库测试状态，不改产品数据。并发动态证据为同进程Promise.all，跨进程CAS本次仅静态检查事务/唯一约束及作者对应测试，不冒称本人重新执行跨进程矩阵。

另独立造schema1 unknown和accepted两类temp SQLite；各连续两次打开均SCHEMA_UNSUPPORTED，读取前后bytes相同，目录始终仅原dispatch.sqlite3，无替代库或迁移。v1先readOnly查版本，拒绝前不执行journal或建表PRAGMA。受限升级是已明确的集成限制，不能建议删库来绕过。

## P2闭合：授权先行、恢复不依赖创建服务

confirm由stored preview导出真实scope，先readAuth、previewHash与fingerprint，再store.recover；恢复在context/source/TTL/catalog/resolveSelection之前，只有新reserve进入全量创建重验。request同ID异payload仍409；新confirm ID恢复也登记指纹，随后拿它换preview返回REQUEST_ID_CONFLICT。

本人在原记录重启后，推进TTL并同时令source/context/catalog/LLM抛错；旧ID、新ID都返回原dispatch/child，没有第二activation，readAuth计数证明每次确先授权。改previewHash409；跨scope构造的隔离preview/dispatch经confirm与status均403且响应不含原句柄；撤权后同样403，不因恢复绕过读权限。真实入口再移除ctx.llm及sessionController，旧confirm的新requestId仍恢复原child，随后撤live root仍403。

## 正规入口与必要隔离验证

[index:127](<plugin/dsh-agent-team/src/index.js#L127>)唯一模型执行入口为`ctx.connection.fetch.register` exact POST `/api/agent-team/model-dispatch`、buffered/no-store。旧route未加入模型RPC/command旁路，未新增server。参考[公开owner契约:826](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/lib/index.js#L826>)：精确pathname+method命中后owner检查先于route.fetch。按指挥裁决不另设runtime hash门；本次fake直接调用handler不证明真实owner/nonowner拦截，真实连接认证仍待QA。

本人从真实导出的apply捕获两个route，在新temp真实CLI fixture上执行必要入口probe，只有schema依赖使用既有test stub，无安装：

- 默认disabled返回503，未创建模型store目录，零activation；模型附加依赖不加required inject。
- 非法ownerEvidence浏览器字段400、跨workspace403，目录投影不含fake secret。
- 通过真实CLI resolver读取task源，prepare冻结完整prompt/hash；confirm捕获fake startActivation，UTF8 bytes逐字节等preview正文、SHA相等，归一化agentOptions精确为provider=p/model=m/reasoningEffort=low，backend=spawn；仅一次fake activation。
- allowlist更改使context fingerprint变化；服务删除后新task-source503，旧confirm恢复原child。apply及既有P0 route仍注册；本次没有重新跑整套BACK，不能据此声称P0全部回归已由本人重验。
- status明确hostRequestModel=null/verificationStatus=unavailable/supplierExecution=unknown，fake水位或parent lastUsed不改变。R2删除了observeChild提升verified路径，缺真实观察适配时不造actual。

## 结果与边界

probe输出四组PASS：P1/P2恢复及占用、schema1只读拒绝、exact入口/真实CLI正文/fake归一化/恢复/授权、前后7候选+6fixture恒定。原P1/P2报告保留为历史，不用R2结果倒称旧版本正确。

此次仅本人报告/probe及UTF8输出；未改产品、测试输入、index、fixture、generator，未build/install/server/真实Host创建/付费。仅隔离temp库与fake Host，真实CLI resolver确执行bundled Python只读源路径。未验证已安装版本、真实owner认证、真实模型目录、真实child request/header或供应商内部模型、GUI/Schema显示。implementationReviewPassed与runtimeDispatchAccepted保持分门；本报告不能替代正式任务交审、整体审核或runtime批准。结果交Commander转项目指挥核对。
