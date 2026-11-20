# MODEL-002 M2-R1 窄复审通过（独立续审，非原c6ed）

独立审查员：`MODEL-002-reviewer-m2r1-resumed-bfabdcc5-9996-431c-85fe-ba30736942f0`
实际会话：`bfabdcc5-9996-431c-85fe-ba30736942f0`（DSH_SESSION_ID），web profile。
显式请求模型路由：`qwen-token-plan-cn/deepseek-v4.1-flash`，无fallback，未切换模型、未创建子Agent。
证据边界：本会话工具schema无provider/model参数，`list_subagent_models`不可用，故路由为**按指令声明的请求值**；会话内无法自证实际provider/model，不把声明当供应方执行证据。

本角色只审MODEL-002提交，未执行或启动该任务，未改源/test/lib/fixture/生成器，未build/deploy/真实Host调用/付费探针。原`reports/model-002-review.md`正式REJECT与作者证据全部保留；本次只新增本报告及同`model-002-m2r1-resumed-`前缀证据。

## 交审状态与独立证据

- 交审账本：MODEL-002=`review`、`review=null`、assignee=`MODEL-002-developer-dispatch-worker`、依赖MODEL-001=completed/approved，`review_history`仅原正式拒审1条（2026-11-20T13:47:27+08:00）。未手改任务状态。
- 实际运行 `.\team.cmd prompt reviewer workbench-p0 --task MODEL-002` exit0，取回原prompt；账本`status`显示`completed:5 | pending:3 | review:1`。
- 已读：README.md、protocols/agent-rules.md、goal.md、tasks.json、`model-selection-session-handoff.md`、已审`model-dispatch-capability.md`（实算SHA256 **AC0B286BD94B38B4C0FE1C146B2C16AED663868704384276CA5A175B81CB7D0E**，与正式已审v2一致，未改）、原正式REJECT报告、M2-R1实现报告、M2-R1七hash、M2-R1保护JSON、M2-R1 UTF8证据、保护scope-r2。

七候选当前实算SHA256全部匹配[交审hash记录](<projects/workbench-p0/artifacts/model-dispatch-m2r1-hashes.json>)，逐项见[完整性证据](<projects/workbench-p0/reports/model-002-m2r1-resumed-integrity.json>)：

|候选|SHA256|状态|
|---|---|---|
|[adapter](<plugin/dsh-agent-team/src/model-dispatch-adapter.js>)|dae7af23f84de41867e5a4d0c444318cd6518fccde6cf016c1b938633ce97d23|本轮变更|
|[store](<plugin/dsh-agent-team/src/model-dispatch-store.js>)|e6b53d160a920f2cfaf675d669488c88d516233227e4bb05505b32bf549028d3|未变|
|[api](<plugin/dsh-agent-team/src/model-dispatch-api.js>)|097d3a248d9eaebe5d25faa672ea4c9d938382c37dba22dad8023803668c1ba5|未变|
|[adapter test](<plugin/dsh-agent-team/test/model-dispatch.test.js>)|978d22821812d3fdf290f98ee4f12260eca3f6fc0d9c269b9834bc2c1d537221|本轮变更|
|[store test](<plugin/dsh-agent-team/test/model-dispatch-store.test.js>)|7a190348130adc75eabe6768b55b9c43546461836eafeb087c82bb9fd00dc092|未变|
|[api test](<plugin/dsh-agent-team/test/model-dispatch-api.test.js>)|e6ed19fd911e4f3b5b578a4e5e433683d7c3b9775383544ecfafe2b4366bdb8a|本轮变更|
|[index](<plugin/dsh-agent-team/src/index.js>)|5970ed5085d018a89edbd795f1f8d21935cffa5d1476bbc20017d8c4c9aa842a|未变|

与已审R2冻结hash逐项比较，**只有上述3个授权文件不同**，其余4项（store/api/index/store test）与R2完全一致；`lib/client.js`、`p0-contract.js`、五fixture+manifest、P0/BACK源码前后一致。manifest仍 **F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57**，五JSON hash与字节均对已审v2记录一致。

## M2-R1 五项：独立核验结果

### 1) cli-worker-v1 完整五段字节 oracle（独立构造）

我没有用实现常量自比：从[已审合同:108](<projects/workbench-p0/artifacts/model-dispatch-capability.md#L108>)的原文解析出模板数组五个元素（前四段为引号字符串、第三段为`canonicalize({...})`表达式），再用自写的递归Unicode code point canonical编码器独立拼装期望字节。结果：

- 实现`PROMPT_TEMPLATE`与合同派生模板**字节相等**（154字符，含中文全角标点与结尾`\n`），版本仍`cli-worker-v1`。
- 作者测试的oracle同样硬编码合同五段（我逐段与合同比对相等），只从实现取`makePrompt`产出实际值，未引用`PROMPT_TEMPLATE/PROMPT_PAYLOAD_RULE`常量，不是自比。
- 六组对抗payload（ASCII；中文/全角空格/CRLF/tab；emoji与私用区`\uE000`排序；引号反斜杠；Windows盘符+UNC原值；深层嵌套/空数组）全部`promptText`字节相等，`promptHash`、`taskVersionToken`独立复算一致，payload中`workspacePath`为原值无占位。
- payload内含`{{taskSource}}`字面量不会被二次展开（替换使用函数形式），未发现注入重排。

### 2) 可信canonicalRoot workspacePath 与 canonical payload

[resolver:61—77](<plugin/dsh-agent-team/src/model-dispatch-adapter.js#L58-L79>)由`realpath(root)`取得`canonicalRoot`，并与`realpath(verifiedRoot)`、`realpath(authorizedWorkspace.root)`双向核对；非一致即`TASK_BINDING_UNAVAILABLE`。传参为`workspacePath:canonicalRoot`，`makePrompt`把它原样放入canonical payload，键恰为`taskRef,rootSessionId,workspacePath,project,task,goalText`，无`bound-workspace`占位。src/test全仓检索仅作者测试用`bound-workspace`字符串表示**旧持久正文**（用于证明旧正文不被改写），源码无残留。

说明（非阻断）：实现以`realpath(root)`计算该值而非读取入参`authorizedWorkspace.canonicalRoot`属性；值与已校验的授权根/验证根相同，属于同等或更严的可信来源，不含客户端可提供字段。

### 3) templateHash 覆盖payload规则

`templateHash=sha256(TEMPLATE_VERSION+'\n'+PROMPT_TEMPLATE+PROMPT_PAYLOAD_RULE)`。我独立复算一致；该值**不随payload取值变化**（C:\a与C:\b的templateHash相同而promptHash不同），且不等于"仅版本+模板"或裸版本常量的hash，证明规则串确实进入hash输入而非恒定占位常量。规则串包含`taskRef/rootSessionId/workspacePath:canonicalRoot/project/goalText`全部字段。previewHash对含`promptText/templateHash`的整个preview对象取hash，confirm逐项比较`taskVersionToken/templateVersion/templateHash/promptText/promptHash`，任一变化409。

### 4) 旧reserved（unknown/accepted）恢复原dispatch、原prompt不改、不重投

独立探针在临时库构造旧preview（旧正文含`bound-workspace`字样、旧`templateHash:'old-template-hash'`），`reserve`+`update`分别置`unknown`/`accepted`后关库重开，`now`置于旧`expiresAt`之后（证明恢复先于过期/源/目录门）：

- 同`requestId`与**新`requestId`**均返回**原dispatchId与childId**，状态分别为持久化的`unknown`/`accepted`；
- `dispatch`调用计数0、无任何投递，旧`promptText`与旧`templateHash`逐字节不变，未被回拼新正文；
- 未reserved的旧preview在"当前模板/源已变"下confirm返回**409 `SOURCE_OR_TEMPLATE_CHANGED`**，不产生reservation、不投递，需重新preview。

作者新增的同名测试（adapter/api两份）独立跑过，断言与上述一致。

### 5) 测试与check独立运行

从`plugin/dsh-agent-team`以作者命令只跑受影响的**两个**文件（未重跑43矩阵，未跑generator）：

```
node --test test/model-dispatch.test.js test/model-dispatch-api.test.js
```

[M2R1独立测试证据](<projects/workbench-p0/reports/model-002-m2r1-resumed-tests-utf8.txt>)：exit0，**14 pass / 0 fail / 0 cancelled / 0 skipped**，服务端duration 4518.2776ms（本机墙钟5156ms），与作者"14pass"一致。`node --check`对adapter及两份测试均exit0。store test 5项+上述14项=17，与已审MODEL组17绿数量吻合（新增2项、未见删测）。

## 独立探针与调查留痕

[探针](<projects/workbench-p0/reports/model-002-m2r1-resumed-probe.mjs>)只读、仅临时目录与本人证据文件，不触源/Host/付费。[输出](<projects/workbench-p0/reports/model-002-m2r1-resumed-probe-utf8.txt>)：**77 PASS / 0 FAIL**，exit0。

留痕：探针经3轮。v1因Windows绝对路径动态import报`ERR_UNSUPPORTED_ESM_URL_SCHEME`；v2有4项FAIL，经查是**我自己探针的两处错误**——(a) API指纹是裸hex，我误加`sha256:`前缀导致同requestId被判REQUEST_ID_CONFLICT；(b) 临时库root子目录未先创建。修正后v3全绿。这两处属审查方脚本缺陷，不是产品缺陷；未因此改任何产品/作者文件。证据文件为最终v3运行。

## 风险与本轮未验范围（不改结论）

- **templateHash只覆盖规则文本**：它锁定"版本+模板+payload构造规则"字符串；若有人改代码而不同步改规则串，prompt字节会变但templateHash不变。合同另有promptText/promptHash逐字节比较，confirm仍能检出漂移；版本升级仍靠流程纪律，属披露性残余，不阻断。
- **真实运行未验**：真实owner/nonowner、运行动态目录、Host Schema、`spawn`注册/`agentOptions`能力、真实child request/header、供应商执行、GUI/部署/安装/构建均未验。production `hostRequestModel=null`、`verificationStatus='unavailable'`、`supplierExecution='unknown'`不变；accepted仅表示Host返回指定child，不是推理运行证明。
- **保留限制**：schema1只读拒迁、accepted永不自动解锁、同一任务被占用后无法重派（保守）、完整业务正文可能含用户敏感原文，均沿用已审披露，不是M2-R1回归。
- **既有非新引入**：prepare接受`taskRef`内含额外键并原样进入"数据"payload，未在M2-R1扩大；本窄审不重开已审合同。

## 正式结论

**APPROVE（仅窄M2-R1）**：已审`cli-worker-v1`五段逐字模板与`workspacePath:canonicalRoot`canonical payload已恢复，独立字节oracle与六组对抗向量零差异；templateHash覆盖payload规则可复算；旧reserved unknown/accepted原句柄原prompt不改不重投，旧未reserved预览变化409重预览；七hash与27项保护前后一致，除3个授权文件外无漂移；受影响两测试独立14 pass。

- `implementationReviewPassed`（窄）=通过；`runtimeDispatchAccepted`**仍无验收**，二者分开。
- 本approve**不等于项目完成**：真实owner/GUI/供应商执行未验，不启动MODEL003、不finish-project、不冒充原c6ed。
- 未改产品/作者test/fixture/generator/合同；仅新增本报告及前缀证据。实际`review-task`记录见下；结果交根会话路由项目指挥。

## 实际review-task与回读

命令（实际执行，非声称）：

```
.\team.cmd review-task workbench-p0 MODEL-002 --approve --reviewer MODEL-002-reviewer-m2r1-resumed-bfabdcc5-9996-431c-85fe-ba30736942f0 --feedback "..."
```

执行与回读结果见文末"账本回读"，未手改tasks.json。

## 账本回读（实际结果）

`review-task --approve` 输出"审核结果: 通过"，`REVIEW_EXIT=0`。随后只读回读[账本:241—278](<projects/workbench-p0/tasks.json#L241-L278>)，结构化副本见[回读证据](<projects/workbench-p0/reports/model-002-m2r1-resumed-ledger-readback.json>)：

- MODEL-002 `status=completed`（CLI正规状态迁移；approve前为review），`assignee`仍为`MODEL-002-developer-dispatch-worker`，AC/依赖/artifacts列表未变。
- `review.approved=true`，`reviewer=MODEL-002-reviewer-m2r1-resumed-bfabdcc5-9996-431c-85fe-ba30736942f0`，`at=2026-11-20T14:24:10+08:00`。
- `review_history`长度2：**原正式REJECT完整保留**（`approved:false`，`MODEL-002-reviewer-c6eddbf3-7820-4d79-a23b-46314278e7e5`，`2026-11-20T13:47:27+08:00`）+ 本次APPROVE；未覆盖、未改写历史。
- `team.cmd status workbench-p0`：`67% (6/9)`，`completed:6 | pending:3`；MODEL-003仍pending，未启动；项目未finish。

review结束后再次只读重算完整性：七候选hash仍全匹配、27项保护仍全等、R2对比仍仅3授权文件不同、五fixture+manifest与合同仍一致（[完整性证据](<projects/workbench-p0/reports/model-002-m2r1-resumed-integrity.json>)为复审后快照）。原`model-002-review.md`与作者四份M2-R1证据的mtime均早于本会话（13:47—13:52），未被本次审查改动。

## 交接

结果交回根会话（parent `session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9`）路由项目指挥；本会话不finish项目、不启动MODEL003。