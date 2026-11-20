# MODEL owner exact-route公开契约有界架构核

2026-11-20；独立Reviewer c6eddbf3-7820-4d79-a23b-46314278e7e5，应项目指挥经代理的串行短核。先完成BACK002 R1真实approve及账本回读，再做本项。只读已存公开connection README/lib、handoff-plan及当前index正规register片段；没有archive提取、RPC、付费、创建/投递、服务器、源代码或MODEL状态修改。不替MODEL全独审，也不CLI review。本文件是唯一新增MODEL报告。

**结论：在正规宿主注入的官方Connection服务可信、消费者仅使用其正规exact route注册及共享分发链的前提下，公开契约足以把owner认证交给Host。无需额外依赖当前runtime包版本/hash查询API，未见该API也不构成此架构的必然硬阻断。** 已存hash可追溯核过的公开代码，不自动证明当前运行实例；认可可信Host服务契约是明确的信任前提，不能替换成客户端bool、配置字符串或函数存在性认证。

## 已存证据与控制链

- [connection README:34](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/README.zh.md#L34>)：Host half持有载体无关精确GET/HEAD/POST注册表；Web载体走唯一/api及Fetch bridge，shell载体直接分派共享Fetch handler。因此结论覆盖两种正规载体的公开语义，不只Web。
- [README:49](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/README.zh.md#L49>)：每调用有Peer；fetch(request,peer)/HTTP bridge必须显式Peer，非owner exact route403；createPeer创建进程内Peer，不是客户端给body/header principal的API。
- [服务getter:731](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/lib/index.js#L731>)：ctx.connection.fetch返回绑定当前消费Context的register闭包，实际registerFetchRoute(owner,route)。[正规register:840](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/lib/index.js#L840>)：assertFetchRoute、复制methods/body/fetch、owner.effect登记及释放、重复path抛错。这里owner是Context生命周期拥有者；请求owner身份另由Peer检查，二者不能混淆。
- [exact分发:826](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/lib/index.js#L826>)：pathname从URL提取，map精确查path，method命中后第一道分支peer.principal.kind!==owner直接403；仅随后831调用route.fetch(request)。handler无需也不能从普通Request伪造Peer认证。已存实现不存在命中同一exact route后直接跳过owner分支的其他调用点。
- [Web admission:1049](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/lib/index.js#L1049>)：admit拒绝401/403或将admission.peer通过waterfall/bridge传递。[admit:742](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/lib/index.js#L742>)先信任Host/Origin、disposed检查、浏览器认证或API cookie查存活Peer，HTTP body不产生principal。[bridge:88](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/lib/index.js#L88>)显式apiHandler.fetch(request,peer)。Host/Origin仅请求信任，不独立产生身份（README47）。
- [当前index:119](<plugin/dsh-agent-team/src/index.js#L119>)已采用ctx.connection.fetch.register，path=/api/agent-team、GET/POST；[handoff方案:7](<projects/workbench-p0/artifacts/model-dispatch-index-handoff-plan.md#L7>)拟另建exact POST /api/agent-team/model-dispatch，[方案:15](<projects/workbench-p0/artifacts/model-dispatch-index-handoff-plan.md#L15>)明确同一正规register，不接body/header ownerEvidence。未来实现仍须核准确路径/method、正规注入及所有执行入口。

## 分支、上下文和限制

exact路径命中但method不匹配，或path未注册时，[分发:833](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/lib/index.js#L833>)会进入匹配的RPC interceptor或404；**这条fallback本身没有exact owner检查**。这不是已注册POST exact handler的绕过，因为不会调用该route.fetch；但消费者若把同一model动作另接RPC interceptor/旧command/自建webServer/直接函数调用，就不能沿用本owner论证。需要候选代码证明只有正规exact POST入口能到真实派发，其他方法/路径不另接同一业务执行器。此核不替未来候选负向测试。

getter使用this.ctx作为Context effect生命周期，不改变请求principal检查；register使用闭包保存route函数。插件拿到正规服务对象并调用register符合契约。进程内trusted Host插件可createPeer或直接调对象，这是可信进程代码能力；不能把官方服务契约等同于对恶意Host插件隔离。无必要为本插件追加客户端认证bool。shell载体也必须按公开fetch(request,peer)语义传真实Peer；本次不声称在真实GUI验证shell运行调用。

尚未实现的ownerRouteVerified/authorizationEvidence处理须由项目指挥明确改成“官方服务契约及正规注册的内部前提”，不能允许HTTP字段、用户配置、sourceHash字符串把它翻true。enable和allowlist仅业务策略，与Host认证不同。若缺正规Host服务/无法正规注册，仍应fail closed且保旧P0可加载；若存在具体Host契约违背或兼容性反证，应精确报告。单纯无运行hash API不是反证。

## handoff-plan需纠正的门及仍保留事项

[原方案:17](<projects/workbench-p0/artifacts/model-dispatch-index-handoff-plan.md#L17>)和[补核:43—47](<projects/workbench-p0/artifacts/model-dispatch-index-handoff-plan.md#L43-L47>)把取得运行版本/hash对应设为必需硬门，是比公开契约额外增加的来源证明要求。可由项目指挥明确撤除这一额外门，并要求实施报告说明可信服务前提及正规exact注册。此结论不要求编造版本API、toString指纹、用户填sourceVersion/sourceHash，也不宣称历史hash认证了当前实例。

不影响其他门：allowlist/context fingerprint、workspace/root/live/policy每请求复核、双阶段确认、幂等及未知结果、零未授权创建/投递、正文UTF8完整性都仍需MODEL完整独审。方案有关exact child本次header/message关联不足、hostRequestModel=null/verificationStatus=unavailable的结论不在本次撤门范围；不能因owner论证通过把模型实际执行标verified。没有真实业务分派证据，也未达runtimeDispatchAccepted。

建议项目指挥采用上述有前提owner契约结论，显式安排index移交及串行候选修订；本Reviewer没有改handoff方案/源代码、没有对MODEL作approve或项目完成裁决。
