# FRONT-001 独立审核报告

日期：2026-11-20 UTC+08:00。结论：**REJECT，须一项窄修后复审**。不改ARCH合同/Worker源码/共享fixture，不finish项目。

## 身份与范围

Reviewer session=`7125b05f-9b85-4e4a-b138-738228dfba15`，标签`FRONT-001-reviewer-7125b05f-9b85-4e4a-b138-738228dfba15`；Worker=`7ce20954-5b7d-4cd3-8c30-c508b78d8576`。分别真实session_trace均Commander直属、不同会话、无后代；本人是ARCH作者，不是FRONT实施者。首次用缩写session ID查询失败，改完整ID成功，未把失败当身份事实。实际生成reviewer prompt，读规则、tasks/AC/提交、已审架构及arch review、frontend报告、客户端实现关键全段、测试与共享fixture输入。没有claim/start Worker任务。

## 独立运行证据

从plugin/dsh-agent-team真实执行：

```text
node --test test/p0-client.test.js test/client.test.js test/manager-client.test.js test/console-navigation.test.js
8 tests / 8 pass / 0 fail / 0 skipped; exit=0
2026-11-20T12:05:15.4388210+08:00
```

独立UTF8输出：[定向测试](<projects/workbench-p0/reports/front-001-review-tests-utf8.txt>)。未重新build；测试逐字节断言既有bundle与src按build模板一致。没有安装、全仓测试、真实HTTP/浏览器或部署。

并行读取前后hash一致且与Worker报告一致：

| 对象 | SHA256 |
| --- | --- |
| [src](<plugin/dsh-agent-team/src/client.js>) | 133644D15F59AEECF48BE486F690DCE2E55AB2379F90F88190544B82BCF8A005 |
| [lib](<plugin/dsh-agent-team/lib/client.js>) | 68B4F06BDA58FBA42892471882F446BE25FCBB953880672C7D866999263EC2CF |
| [test](<plugin/dsh-agent-team/test/p0-client.test.js>) | 4733F9D17107C60CF1B61A359BDC9E3156248B5D67FB57A08F402ABD932A482E |
| [BACK valid-plan](<plugin/dsh-agent-team/test/fixtures/p0-contract/valid-plan.json>) | AE983A9A22B0F0D6364342CA5081F91B90249333CDD75478CF21338DC1E36657 |
| [BACK snapshot](<plugin/dsh-agent-team/test/fixtures/p0-contract/snapshot.json>) | FDB7F80CA7B163A22AFDE02403CDDF2997C00AE6422E45360267B001AB982372 |

## F1：刷新来源可静默丢失未保存payload与结果未知原请求（阻断）

精确位置：[readSnapshot:418–422](<plugin/dsh-agent-team/src/client.js#L418-L422>)自动把不在新missions中的selected切为首项或空；[selection effect:428–430](<plugin/dsh-agent-team/src/client.js#L428-L430>)在selected变化时清payload/envelope/draftId/dirty/comparison及pending.current；[刷新按钮:500](<plugin/dsh-agent-team/src/client.js#L500>)仅按enabled禁用，没有dirty/pending保护。任务组下拉本身禁止dirty/pending切换，不能防住刷新这条路径。现实触发包括组暂缺、坏组隔离/partial、身份重建、新快照不含旧Mission。

本人独立探针只写本人reports，借用测试harness并只在内存注入snapshot setter，不改源码或共享fixture。步骤：建既有Mission草稿→编辑目标为独特sentinel→保存模拟网络断开→确认页面仍有原requestId和未保存目标→mock下一次p0-read返回missions=[]→点击当前允许的“刷新来源”。真实输出：

```text
PRE_REFRESH unknown requestId=3824841d-9e24-46bf-a923-4c94259f9be0 localInput=present
POST_REFRESH mission disappeared localInputLost=true pendingRequestIdLost=true
REPRODUCED F1: refresh silently drops unresolved request and unsaved payload; controls=0
PROBE_EXIT=0
```

[可重跑探针](<projects/workbench-p0/reports/front-001-review-probe.mjs>)；[正确UTF8结果](<projects/workbench-p0/reports/front-001-review-probe-corrected-utf8.txt>)。首次probe把file URL字符串误传readFile导致ENOENT/exit1，已调查并修正为new URL；[失败原记录](<projects/workbench-p0/reports/front-001-review-probe-utf8.txt>)保留，不算产品失败。修正后独立重现产品缺陷。

这违反合同的本地输入保留、结果unknown原requestId/原payload恢复。未提交写可能实际已成功，此时UI却失去对账句柄，不能只归类为展示问题。静态另见仅dirty无pending也有同样清空路径，本次动态证据证明unknown+dirty组合。

最小修复建议（不代改）：刷新时保留当前编辑selection与原scope，组消失/变世代显示失效/冲突并保留草稿与pending；不允许readSnapshot自动触发破坏性重置。也可在dirty/pending时禁刷新并解释原因，但仍须考虑组件激活重读造成同样路径。任何显式放弃须先处理原未知请求，不能暗清pending；原请求应按原scope查询/重试，不能随新snapshot换workspaceKey/missionIdentity。补回归覆盖：dirty无pending刷新失组、unknown刷新失组/世代变化、切离再进入激活重读，均保原输入与原request；可恢复后仍同ID同payload。保持原零控制陷阱与旧入口回归。FRONT拥有者修src/test并生成bundle，其他文件不动。

## 其余核查及限度

- Task任意数组通用递归editor恢复与编辑description/role/candidate/dependency/acceptance/requiredDeliverables/reviewer及expectedModel，增删不暗删其他依赖；对象键按输入保留，未知键不被恢复时裁剪。合法性仍由服务端白名单决定，UI保留不表示后端接受未知字段。
- 服务端完整PreviewPayload全叶与canonicalJson展示、编辑清preview/ack、显式save再validate、409不直接覆盖、普通网络unknown同ID原载荷重试、导出服务端content、fixture freeze/confirm/cancel均有定向测试；但现轨迹没有覆盖F1，8pass不能消除该缺陷。
- 生产authority unknown时确认/冻结禁用，执行永久禁用；P0组件隔离ctx/service，所测轨迹控制陷阱0；既有绑定Mission才建本地草稿，不造CLI组。manual显式复制、不写回旧context；旧管理导航三项回归通过。
- MODEL-003独立任务，不要求本任务已实现真实模型选择；expectedModel是期望，actual未知，不由此断言宿主无模型能力。
- VM/React替身、mock HTTP和BACK静态fixture不是浏览器/真实P0 HTTP集成、实际SQLite、权限认证、视觉/键盘/a11y或生产确认；这些仍未验，交BACK-002/QA/集成门，不冒充通过。

## 决定

依据独立重现F1，正式review-task --reject，将FRONT退回窄修；通过项无需重做全设计。修复后应重新提交Worker报告及src/lib/test hash，并独立复跑定向8项与新增回归。本Reviewer不修源码、不改ARCH/fixture、不finish。

正式CLI已执行，输出“审核结果: 退回修订”、REVIEW_EXIT=0；回读tasks FRONT-001.status=blocked、review.approved=false、reviewer为上述独立标签，时间2026-11-20T12:08:35+08:00，review_history保留本次决定。
