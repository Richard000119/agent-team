# BACK-002 独立审核：R1复审APPROVE（保留原REJECT历史）

## 身份和冻结输入

Reviewer session=`c6eddbf3-7820-4d79-a23b-46314278e7e5`，稳定CLI reviewer=`BACK-002-reviewer-c6eddbf3-7820-4d79-a23b-46314278e7e5`。作者session=`00aeeb5b-ac24-4f62-87e2-d3c08415d10a`，session_trace实核直属相同Commander、无后代，非本审核会话。真实执行prompt reviewer workbench-p0 --task BACK-002，exit0；读取规则、任务review状态/验收、ARCH固定root/HTTP/authority合同、BACK001审核49—70及本次实现报告全文。

实算并匹配交审hash：
- backend-api-implementation.md：`64F4AD002C3BFE174A8ED675E3C7717D2CD2E892E98AB12D62B70F5A942DE3B6`
- index.js：`8686F34DA625185875BF28FA16BED4D3A7498EB6A8AA10C147D14127876C5B46`
- p0-api.js：`E3FA067B1162E914B237D6E6CCFE0DA43AEF6C871D55317B292DB0D6D446C325`
- fixture manifest：`F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57`

[独立前hash](<projects/workbench-p0/reports/back-002-review-before.json>)与[最终后hash](<projects/workbench-p0/reports/back-002-review-after-final.json>)覆盖5被审源/测试、报告、5JSON和manifest共13项，Compare-Object=0 / HASH_DRIFT=0。所有实现/共享fixture/manifest仅只读，没有generator、build、安装、server、真实会话控制或改MODEL/他人报告。测试及探针只写全新OS temp fixture和本独占证据。index所有权不自动移交。

## 直接候选运行证据

在plugin/dsh-agent-team实际运行：

```text
node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js test/p0-api.test.js test/p0-host.test.js
```

独立结果exit0，15pass / 0fail / 0cancel / 0skip，25439.4099ms。[UTF8完整输出](<projects/workbench-p0/reports/back-002-review-tests-utf8.txt>)。输出显示直接导入workspace src/index.js及匹配hash，test-only Schema stub，controlCalls=0。非真实Host/Schema插件注册验收。PowerShell初始重定向写UTF16导致read识别binary，已保留原件并按Unicode转独占UTF8副本，没有丢弃失败产品输出或改测试。

真实五套件覆盖11动作fixture成功链、默认freeze/confirm503、完整四任务payload及canonical、CAS/崩溃恢复、原业务字节不变；API/host套件新增严格字段/UUID/UTF16/请求及payload限额、foreign root、路径拒绝、幂等、scope冲突、HTTP坏JSON、unknown p0不落旧command。旧context仅一次只读，未声称旧操作全回归。

## 必须修订 R1：p0-export 内嵌JSON绕过HTTP诊断投影

精确位置：
- [p0-api.js:19–26](<plugin/dsh-agent-team/src/p0-api.js#L19-L26>)，project遇primitive直接返回，content亦作为业务原值；
- [p0-api.js:74](<plugin/dsh-agent-team/src/p0-api.js#L74>)，统一project(result)无法进入已序列化export content；
- [p0-store.py:531](<plugin/dsh-agent-team/src/p0-store.py#L531>)，导出先canonical({draft:envelope(...),previewPayload})，envelope包含reader原始errors。BACK001已明确其诊断需HTTP层脱敏，本次未改该已审库。

独立[探针脚本](<projects/workbench-p0/reports/back-002-review-probe.mjs>)及[最终UTF8输出](<projects/workbench-p0/reports/back-002-review-probe-verified-utf8.txt>)：用fixture新root、保存合法本mission草稿后创建同root的空projects/broken-group（另将temp teams文件换成目录产生普通source错误），再调用read/get/export。三者均200；read和get诊断通用化，export的JSON.parse(body.data.content).draft.errors仍含：

```text
[WinError 2] 系统找不到指定的文件。: 'C:\\Users\\Administrator\\AppData\\Local\\Temp\\p0-fixture-...\\projects\\broken-group\\project.json'
```

这是服务端生成的绝对路径及原始异常，不是用户写入业务文本；其进入HTTP导出内容违反本次明确“所有响应包括export不漏绝对路径/raw异常”的门。坏邻组不影响当前mission读取，故导出仍200且可重现，不能用“缺源应409”掩盖。初始探针只破坏本mission文件会409，缺少optional teams文件不出error，两者已保留历史输出；最终坏邻组复现才是决定依据。探针早期raw root字符串includes为false源于Windows反斜杠经Python再JSON序列化多次转义，不能以这个布尔证明无泄漏；直接解析content后drive-path正则和打印原诊断才是有效判据。

**最小修订**：只在BACK002 API导出分支解析其服务端固定JSON结构，对draft/source/diagnostic字段按与get一致的schema投影，再按共享canonical规则重新序列化并重算content.sha256（即data.sha256）。保留payload/legacy/正文业务值、完整preview、confirmation/history及有效业务hash语义，不全局正则删除用户文本、不只改摘要/hash或去掉导出能力。不要求改BACK001库/fixture。增加坏邻组触发OS路径错误的回归，检查解析后content所有诊断、安全read/get/export一致、export hash等于实际UTF8内容且完整业务数据不丢。

## 其他核实结果与边界

- 正规index路由先p0分派，无HTTP authority开关；每请求resolveWorkspace做registry lookup及realpath对配置root授权。factory/store默认authority=null，fixture resolver只在测试构造注入，HTTP额外actor/_authority/execute未知键被拒。
- 11 action及scope/UUID/业务shape限额在API验证，再经store复核；未知p0-*留在P0错误通道，不进入旧command。parse/超限HTTP回通用安全envelope。diagnostic pointer/code按白名单输出，不转stack/raw error；但export例外构成上述阻断。
- 实际隔离request-get探针使用已保存真实requestId分别更换mission/generation/workspace，返回403/403/409，currentRevision=null，无result；结果中若缺identity再draft-get校验，未发现真实跨scope泄漏。额外故意mock一个不遵守store scope的REVISION_CONFLICT会保留987，属于信任store错误语义的构造层边界，不作为真实漏洞；不能把mock结果当真实store已泄漏。
- source selector仅服务端read快照当前mission批准locator、teams、manual七字段及本draft inline；不能传任意path。freeze在store重新构造当前candidate/hash比较，body不能替换已冻结source。default503不是生产权限成功，owner/个人actor仍未接通。
- unknown维持503及原requestId查询，不自动改ID/重建/重试；fixture确认local/not-executed，不调用会话/模型/投递控制。

## 正式决定及验收范围

REJECT，仅R1导出诊断绕过为阻断；15绿色测试不覆盖该情况，不能据此放行。未验真实Schema/Host、GUI、build/部署、production authority、真实ACL/硬件故障或旧全回归。后续由原Worker最小返修独占API/test/report，项目指挥显式裁决index移交；本审核不finish项目或起后继。已真实执行review-task --reject，返回“审核结果: 退回修订”，REVIEW_EXIT=0。随后read回tasks.json73—107：BACK-002.status=blocked，review.approved=false，稳定reviewer身份匹配；review_history保留同一reject，时间2026-11-20T13:04:59+08:00。结果报父Commander转项目指挥85cee。

## R1窄修复审（2026-11-20，原Reviewer）

已读正规重提账本BACK002=review，原reject保留；作者未变。R1报告实算`62DF0261B1E66266C23DD3FD7FCAEC07E4C01965B38DE24FC48215A36EFFBEDD`，API实算`467D94E1F7D5557C5E365B73A113291B08EC0F15729164C2F203B0C88C917E18`，测试实算`B62C321244FC609910AA331CB2A06F19524DA3E8E3FC5EBAC8C0C9B96522EF8F`，均匹配交审。读取作者attempt1，失败仅不同采集时间observedAt全对象比较；现测试单独检查时间格式并比较其余全文，不掩盖业务差异。

[API:29—51](<plugin/dsh-agent-team/src/p0-api.js#L29-L51>)固定导出document/draft/source/preview键及必要类型，非法JSON/未知或不完整schema统一503；仅投影draft.source/errors/validationErrors，其他业务快照opaque保全，使用共享canonicalize重序列并对实际UTF8正文重算sha256。[API:99—102](<plugin/dsh-agent-team/src/p0-api.js#L99-L102>)进入独立导出路径，不再让字符串绕过投影。[新增测试:12—40](<plugin/dsh-agent-team/test/p0-api.test.js#L12-L40>)真实fixture四任务确认历史、坏邻组读写/导出200、业务Windows路径与errors对象、完整payload/preview/history、canonical及SHA256、坏schema安全503均有直接断言。普通响应同样将preview/confirmation/history/resolvedReferences保为业务opaque，避免误裁用户errors键。

独立重跑既定五套件，exit0、**16pass/0fail/0cancel/0skip，25529.6245ms**：[UTF8输出](<projects/workbench-p0/reports/back-002-r1-review-tests-utf8.txt>)。直接workspace index hash原值、test-only Schema stub、controlCalls=0。不是作者16pass证据复述。

另独立原样运行首次审核的[专属probe](<projects/workbench-p0/reports/back-002-review-probe.mjs>)，exit0：[本轮输出:5—9](<projects/workbench-p0/reports/back-002-r1-review-probe-utf8.txt#L5-L9>)显示read/get/export仍200，解析export的真实teams及坏邻组诊断均通用化、`parsedExportAbsoluteDiagnostic=false`，原WinError绝对路径已不返回。真实跨scope query仍403/403/409、null revision无数据。最后mock987仍是故意违反store语义的非产品scope证据，结论不变。

[前hash](<projects/workbench-p0/reports/back-002-r1-review-before.json>)/[后hash](<projects/workbench-p0/reports/back-002-r1-review-after.json>)15项全部无漂移，HASH_DRIFT=0；其12项保护输入（index、五BACK001库、五共享JSON、manifest）与已审旧hash也一致，manifest仍F5BCA69...A9DF57。没运行generator或改任何实现/共享fixture，没有build/server/安装/付费/实际控制；只有独占报告/证据与新temp。

**R1已闭合，approve本次候选API修订。** 保留原reject及其有效发现。真实Host/Schema/GUI/部署、production authority、真实ACL/硬件故障、旧全回归仍未验；index不自动移交，须项目指挥显式安排。已实际执行review-task --approve，返回通过、REVIEW_EXIT=0；read回tasks.json73—114，status=completed/approved=true、原稳定reviewer匹配，history同时保留13:04:59 reject及13:15:34 approve（2026-11-20 UTC+08）。
