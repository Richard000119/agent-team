# workbench-p0 接续：项目指挥/工程负责人只读准备与 MODEL-003 串行门

时间：2026-11-20（Asia/Shanghai）。会话起始采样 14:17:03；后续回读时间点见 §10 与各文件 mtime，**不编造未观测的精确采样分钟**。作者：本会话 `3fc3fe13-8531-4a77-a6cf-52703a49cb9b`（新真实会话，非旧 85cee3d8）。本文为**只读准备与委派简报**，不是实现、不是测试结果、不是审核结论。本轮未改产品源码、未改任务账本、未跑 generator/测试/build/安装/部署/server、未创建子会话。

## 1. 真实组织映射（含证据等级）

`session_trace` 实际返回：本会话直属父为 `session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9`，本会话无后代；`bfabdcc5-…` 直属同一父、live、无后代。

| 角色 | 实际 session ID | 本轮证据 | 边界 |
|---|---|---|---|
| 总指挥官（根） | `session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9` | 本会话 `session_trace` Ancestors 实读 | 仅代理实际创建与转发；专业实施不下沉到根 |
| 本项目指挥官 / engineering Lead | `3fc3fe13-8531-4a77-a6cf-52703a49cb9b`（本会话） | `session_trace` 当前会话，标题「Workbench-p0 工程负责人只读准备简报」，Descendants: none | 组织上向总指挥汇报；只写 brief、核证据、存报告；**不建孙 Agent** |
| MODEL-002 M2-R1 独立 Reviewer | `bfabdcc5-9996-431c-85fe-ba30736942f0` | `session_trace`：parent=根、live、无后代；标题为「新独立Reviewer，只审workbenc…」 | 仅窄复审 M2-R1；新身份，不冒充旧 c6ed；不复用其做 MODEL-003 |
| MODEL-003 Worker（R3 已通过） | `4349ba0a-416d-4885-a57e-8735958388cf` | `session_trace`：parent=根、live、无后代，标题「实现模型分派前端视图」；根报告 provider=localhost、model=MiniMax-M3、未附 effort，已显式移交 client/lib 与新增 model-client 测试 | 唯一写域见 §10.1；MODEL-003 已 completed/approved（R3 @15:54:33） |
| INTEGRATE-001 Worker（进行中） | `debe2859-941e-4f8c-954b-3043a67501b5` | `session_trace`：parent=根、live、无后代，Created 15:56:13+08:00，标题「你是developer，单一INTEGRATE-001」；根报告 localhost/MiniMax-M3、无 effort、catalog 已查无 fallback | 只写 package.files/README 与 integration/release 产物；src/lib/test 冻结 R3；见 §15 |
| 历史（不重用） | 85cee3d8（旧项目指挥）、c6eddbf3（旧 Review）、982f6f2f（MODEL Worker）、7125b05f（ARCH/FRONT Review） | 历史报告与账本记载 | 不用 `send_message` 切换旧成员模型，不假称模型已切换 |

层级保留（总指挥→项目指挥官→Worker/Reviewer），实际执行深度只有一层：成员由总指挥创建，结果由总指挥转发。本会话未创建任何成员，也无可创建深度（`subagent`/`subagent_fork` remaining levels = 0）。`model-selection-resumed-root-check.md` 另记根侧核查，本文不复制其结论之外的事实。

## 2. 模型请求路由记录（三层证据分开）

用户要求记录实际 session ID 的模型请求路由，并区别目录、指定参数、供应商执行。本轮实际证据：

| 层级 | 实际证据 | 能证明 / 不能证明 |
|---|---|---|
| 目录（advertised） | 本会话实调 `list_subagent_models`：providers=`localhost`、`qwen-token-plan-cn`；`qwen-token-plan-cn/deepseek-v4.1-flash` 返回「DeepSeek V4.1 Flash」，efforts=low/high/max；`localhost/MiniMax-M3` 返回「MiniMax-M3」，无 advertised efforts | 证明这两个 id 在当前 Host 目录中**可被广告**；不证明在线可推理、额度、计费、质量，也不等于已被选中执行 |
| 工具参数 | 本会话 `subagent` schema 确实含 `provider`/`model`/`reasoning_effort`；但 depth 已用尽（remaining 0），本轮无法实际传参创建 | 证明参数通道存在；不证明任何一次创建实际带了什么参数 |
| 指定参数（分派） | 根报告：创建 `bfabdcc5` 时 `provider=qwen-token-plan-cn`、`model=deepseek-v4.1-flash`、`effort=high`；创建本会话亦按 DeepSeek 精确 route；创建 MODEL-003 Worker 时 `localhost/MiniMax-M3` 无 effort | 属**指定参数**，不是路由回读；以根记录为准，本会话未独立核其创建 payload |
| 创建成功 | `session_trace` 证实两新成员存在、直属根、live；`tasks.json` 中 MODEL-002=review 且原 assignee 未变 | 证明成员真实创建与谱系；不证明其请求实际走哪个 provider/model |
| 请求路由回读（request/header） | 未读取任一成员 request/header；根侧 `session_event_search` 30 秒超时后停止；本会话不再搜日志 | `unknown`。不得以「参数已指定」升级为「路由已回读」 |
| 供应商内部执行 | 无 attestation、无供应商侧证据 | `unknown`，且不得由宿主接受/子会话存活反推「供应商已按该模型推理」 |
| 本会话自身 | 系统提示声明 `deepseek-v4.1-flash`；provider/effort 未在会话上下文回读，未读 request/header | 仅「声明层」；不作路由证据，不作供应商执行证明 |

结论：**目录匹配 + 精确参数指定 + 创建成功=已证；请求路由回读与供应商执行=未证/unknown。** 后续每次分派仍须显式传 provider/model，失败即调查并报告，**禁止自动 fallback / 继承默认模型 / 静默换模**。

## 3. 依赖证据独立核查（本会话实算；精确时刻见文件 mtime）

只读复算，不写文件。全部匹配冻结记录，可作为 MODEL-003 开工前置事实：

| 对象 | 本会话实算 SHA256 | 与记录 |
|---|---|---|
| `src/model-dispatch-adapter.js` | `dae7af23f84de41867e5a4d0c444318cd6518fccde6cf016c1b938633ce97d23` | 匹配 `model-dispatch-m2r1-hashes.json` |
| `src/model-dispatch-store.js` | `e6b53d160a920f2cfaf675d669488c88d516233227e4bb05505b32bf549028d3` | 匹配 |
| `src/model-dispatch-api.js` | `097d3a248d9eaebe5d25faa672ea4c9d938382c37dba22dad8023803668c1ba5` | 匹配 |
| `test/model-dispatch.test.js` | `978d22821812d3fdf290f98ee4f12260eca3f6fc0d9c269b9834bc2c1d537221` | 匹配 |
| `test/model-dispatch-store.test.js` | `7a190348130adc75eabe6768b55b9c43546461836eafeb087c82bb9fd00dc092` | 匹配 |
| `test/model-dispatch-api.test.js` | `e6ed19fd911e4f3b5b578a4e5e433683d7c3b9775383544ecfafe2b4366bdb8a` | 匹配 |
| `src/index.js` | `5970ed5085d018a89edbd795f1f8d21935cffa5d1476bbc20017d8c4c9aa842a` | 匹配 |
| `test/fixtures/p0-contract/manifest.json` | `F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57`（2123 bytes） | 匹配 v2 事故重基线 |
| `src/client.js` | `81D80858BFB345340DE523868301E194266B299161A2CF5CCFADC62DC7581362` | 本轮基线采样 |
| `lib/client.js` | `57EAE57CA51F28DAF6E472EEAB8F28E6091ACD1EFD7DDDA4DBFEC180EAB81752` | 与 src 的 build 变换逐字节一致（实算 `lib_matches_expected=True`） |

其他实测事实：`package.json` v0.5.1，`files=["src/*.js","src/bridge.py","lib/client.js","cordis.patch.yml","README.md","LICENSE"]`，**缺 `src/p0-read.py` 与 `src/p0-store.py`**；`src/p0-store.py:228` 以 `Path(__file__).with_name('p0-read.py')` 加载只读脚本，两文件必须同包同目录；模型 resolver 为 `python -c` 内联程序（`model-dispatch-adapter.js:22-57`），仅 import 工作区 `agent_team.py` 与 stdlib，**不依赖随包 .py**。无 `node_modules`；Node v24.17.0；`npm.ps1` 被执行策略禁止（exit 1），`npm.cmd` 可用（11.6.2）。这些是 INTEGRATE 白名单与验证方式的直接依据。

模型 API 实测形状（后续 brief 依此，不猜）：唯一入口 `POST /api/agent-team/model-dispatch`（`index.js:127-150`）；`{ok,data}`，错误 `{ok:false,error:{code,message}}`；`catalog` 返回 `status/groups/allowedRoutes` 加 `binding/price:'unknown'/supplierExecution:'unknown'`；`prepare` 返回 `previewId/revision/previewHash/selectionResolved/selectionSource/taskVersionToken/templateVersion/templateHash/promptText/promptHash/sourceEvidence/catalogHash/expiresAt/targetBinding`；`confirm` 返回 dispatch（`dispatchId/childId/status/expected/hostRequestModel:null/verificationStatus:'unavailable'`）；`status` 同 dispatch 加 `supplierExecution:'unknown'`。**合同文档中的 `canConfirm`/`reasons` 并未在实际响应中返回**，前端只能自标注客户端禁用原因，不得冒称服务端授权结论。

## 4. 门状态与串行顺序（当前只读采样）

账本实读：MODEL-002=`review`，assignee `MODEL-002-developer-dispatch-worker`，review=null，最后提交 13:54:14（M2-R1）；MODEL-003=`pending`，depends_on=MODEL-002,FRONT-001；INTEGRATE-001=`pending`，depends_on=BACK-002,FRONT-001；QA-001=`pending`，depends_on=BACK-002,FRONT-001（**账本依赖未含 INTEGRATE-001**，属人工门 G-QA0 而非账本关系）。

串行门（不得并行抢跑）：

1. **G1** `bfabdcc5` 完成 M2-R1 窄复审 → 总指挥把结论转本会话核对；本会话不重复审核、不领任务、不改账本。未通过则原作者 `982f6f2f` 窄修，指派不入 MODEL-003。
2. **G2** MODEL-002 通过且总指挥**显式移交** `src/client.js`/`lib/client.js` 所有权后，才创建 MODEL-003 Worker（编码：`localhost/MiniMax-M3`）；其 Reviewer 独立 DeepSeek（`qwen-token-plan-cn/deepseek-v4.1-flash`，effort=high）。MODEL-003 未通过前不启动 INTEGRATE。
3. **G3** MODEL-003 通过后启动 INTEGRATE-001（打包/发布清单；同属工程实施，默认 MiniMax），Reviewer 独立 DeepSeek。INTEGRATE 必须晚于 MODEL-003，否则 tarball 会漏最终 bundle 与前端改动。INTEGRATE 独立通过后才启动 QA。
4. **G4** QA-001（`test_engineer`，按 G-QA0 人工门；验收类→DeepSeek，最终由总指挥确认）。QA 不得因账本 `ready` 提前启动；不得以 VM/mock 冒充 GUI/HTTP/Schema；GUI 缺能力必须列 **not-run**，不得称「完整 P0 验收」。

## 5. MODEL-003 关键裁决（简报全文见同前缀 brief 文件）

- 账本 AC「已配置可用模型选择和显式继承可读预览；真实调用受控分派；所选及hostRequestModel分离；错误不静默fallback」中，**「显式继承」措辞不授权 inherit/fallback**。已审 MODEL-001 合同（`artifacts/model-dispatch-capability.md:54,64,110`）本期仅 `explicit`；服务端对 `inherit`/未选 route 返回 400 `CHOICE_REQUIRED`，且无父模型回落。MODEL-003 以此为准：AC 的「显式继承可读预览」由「界面只读展示继承不可用 + 服务端拒绝 inherit 的可见原因 + 预览明确写不继承父/主模型」满足。
- 账本「真实调用受控分派」解释为**前端真实调用候选 API（不 mock、不伪造 accepted）**；真实创建还受 `modelDispatch.enabled`/`allowedRootSessionIds`/`allowedWorkspaceIds`/`allowedRoutes` 配置与逐次人工确认约束。**runtimeDispatchAccepted 仍是独立门**，本任务不创建付费探针、不冒充已验收。
- 唯一写路径：`src/client.js`、`lib/client.js`（唯一一次 `node scripts/build.mjs` 产物）、新增 `test/model-client.test.js`、`artifacts/model-dispatch-frontend-*`。**不得改** index/后端三文件/其它 Python/fixture/manifest/package/README；发现后端字段缺口即 `block-task` 上报，不自行补后端。
- 保护 fixture：五 JSON + manifest 仍须 `F5BCA69…`（2123 bytes）；七候选与 index 的 hash 须保持第 3 节值。MODEL-003 不跑 generator、不重算 fixture。
- 状态分离：所选（`selectionResolved`，explicit）/ 宿主请求模型（`hostRequestModel=null`，显示「尚无本次请求模型证据」）/ 供应商执行（`unknown`）；不得显示 verified、不得用 `expectedModel` 或父会话 lastUsed 代替。
- 旧输入 unknown 恢复：prepare/confirm 网络未知时保留原 `requestId`、原载荷、原 `previewId/previewHash`；同 ID 重试必须逐字节同 body；confirm 未决保留 `dispatchId/childId` 并只走 `status` 查询，**绝不二次创建**；409 `PENDING_DISPATCH_EXISTS` 展示既有 `dispatchId`，不自动换 preview；409 `SOURCE_OR_TEMPLATE_CHANGED` 要求重新 prepare 并重新确认。**【v1.2 更正：本节原文未写明「每步各自 requestId」，见 §12——confirm 复用 prepare 的 id 会被真实 store 判 409，属阻断缺陷 B；`p0-read` 亦必须带 `workspaceId`，属阻断缺陷 A。】**
- 界面隔离：新增顶层「模型分派」视图，独立于 P0 三页与零控制；不暗启执行入口，不接旧 `command`/`agent-message`/`selectModel`/`session.create`；控制类陷阱计数必须为 0。

## 6. INTEGRATE-001 要点（简报全文见同前缀 brief 文件）

- `files` 必须补 `src/*.py`（覆盖 `bridge.py`、`p0-read.py`、`p0-store.py`），并核 `p0-store.py` 与 `p0-read.py` 同包同目录（`p0-store.py:228` 相对加载）。模型 resolver 无随包 Python 依赖（内联 `-c`），但依赖**工作区** `agent_team.py` 与 `p0.sqlite3`，属运行工作区资源，须在发布清单显式写明「不是包内资源」。
- `npm pack` 会触发 `prepack` → `node scripts/build.mjs` 重写 `lib/client.js`。打包须用 `npm.cmd pack --ignore-scripts`（`npm.ps1` 被执行策略拦截），并在打包前后核 `lib/client.js` 与 src 变换逐字节一致；不得以二次 build 当验证。
- 不安装、不部署、不碰 archive、不起 server；tarball 与解包隔离副本放 `artifacts/release/`，逐文件 hash/字节比对；版本号未获授权不改（`index.js` 内 `version='0.5.1'` 常量须与 package 同步的前提是总指挥明确授权一次性对齐）。
- 不得冒称已安装/GUI 验证；GUI/HTTP 实际加载仍归 QA 的 not-run/待实测项。

## 7. QA-001 要点（简报全文见同前缀 brief 文件）

- 启动前三门齐备（MODEL-002、MODEL-003、INTEGRATE-001 均独立通过且账本 completed）；账本 QA 依赖缺 INTEGRATE 属人工门，**不得手改 tasks.json**，由总指挥在决策/报告中记录并据 G-QA0 执行。
- 独立复跑候选测试（含 MODEL 三套件、BACK、client、model-client），核 tarball manifest 与隔离副本，核 Q01–Q12（以 `reports/qa-delegation.md` 第 3 节表为准）；不安装依赖、不改 archive、不做破坏性注入、不发真实付费探针。
- 四层证据分开列：候选实现独审 / 真实运行创建接收 / 本次请求模型证据 / 供应商执行。未执行即 `not-run`/`unknown`；当前无浏览器工具，GUI 必须列 not-run，禁止称完整 P0 验收。

## 8. 本轮未做与限制

未改产品源码、fixture、账本、模型/全局配置、session policy；未跑 generator/测试/build/安装/部署/server；未创建成员；未读取 request/header 或凭证；未读日志。`npm pack` 未执行，打包可行性与 `--ignore-scripts` 行为仅据 package 脚本静态判定，须由 INTEGRATE 实测。MODEL-002 的 M2-R1 结论以 `bfabdcc5` 正式报告与账本为准，本会话不预判。

## 9. 请总指挥执行（本会话不代做）

1. 保持 `bfabdcc5` 窄复审，结果转本会话核对；不重复审核。
2. G2 通过后按 `model-selection-resumed-brief-model003.md` 创建 MODEL-003 Worker（provider=localhost，model=MiniMax-M3，不附 effort）与独立 Reviewer（provider=qwen-token-plan-cn，model=deepseek-v4.1-flash，effort=high）；两者真实 ID 回传本会话，记入本文 §1 的后续采样（不覆盖 `reports/engineering.md` 等历史文件）。
3. MODEL-003 通过后按 `model-selection-resumed-brief-integrate-qa.md` 创建 INTEGRATE-001，再单独启动 QA-001；不并行、不抢跑。
4. 如需正式变更 MODEL-003 AC 措辞或版本号，走账本/决策显式记录；本会话不手改。

## 10. M2-R1 通过后更新：MODEL-003 已创建、brief 计数与打包规则更正（只读核对）

本会话只读回读账本（`tasks.json` updated_at=2026-11-20T14:24:10+08:00）与独立报告，未改任何文件：

- MODEL-002 `status=completed`，`review.approved=true`，`reviewer=MODEL-002-reviewer-m2r1-resumed-bfabdcc5-9996-431c-85fe-ba30736942f0`，`review.at=2026-11-20T14:24:10+08:00`；`review_history` 长度 2，原 c6ed 正式 REJECT（13:47:27）完整保留；assignee/AC/依赖未变。
- 报告：`reports/model-002-m2r1-resumed-review.md`（77 PASS 独立探针、受影响 14 测试 exit0、七 hash 与 27 项保护一致、5 fixture+manifest 不变）；Reviewer 明确 `implementationReviewPassed`（窄）=通过，`runtimeDispatchAccepted` 仍无验收，`hostRequestModel=null`/`verificationStatus=unavailable`/`supplierExecution=unknown` 不变。
- Reviewer 自报其会话工具 schema 无 provider/model、`list_subagent_models` 不可用，其路由为**按指令声明的请求值**；这不否定根侧显式参数通道与目录证据，但也不构成 request/header 路由回读。三层证据边界沿用第 2 节。
- MODEL-003 依赖已满足（MODEL-002、FRONT-001 均 completed），账本仍 `pending`/assignee 空；仅差总指挥按 brief 创建 Worker。**不复用 `bfabdcc5` 做 MODEL-003 审核**（其角色限定窄复审 M2-R1，且需独立新 Reviewer）。

### 10.1 MODEL-003 唯一写域（交总指挥原文）

允许：
1. `plugin/dsh-agent-team/src/client.js`
2. `plugin/dsh-agent-team/lib/client.js`（唯一一次 `node scripts/build.mjs` 产物）
3. 新增 `plugin/dsh-agent-team/test/model-client.test.js`
4. `projects/workbench-p0/artifacts/model-dispatch-frontend-implementation.md`、`-hashes.json`、`-tests-utf8.txt`

禁止：`src/index.js`、`src/model-dispatch-{adapter,store,api}.js`、`src/*.py`、既有 `test/model-dispatch*` 与 `test/p0-client.test.js`、五 JSON + `manifest.json`、`package.json`、`README.md`、`cordis.patch.yml`、账本/决策、历史报告。缺陷需后端改动即 `block-task` 上报。

### 10.2 开工基线 hash（Worker 与 Reviewer 共用）

`src/client.js=81D80858BFB345340DE523868301E194266B299161A2CF5CCFADC62DC7581362`；`lib/client.js=57EAE57CA51F28DAF6E472EEAB8F28E6091ACD1EFD7DDDA4DBFEC180EAB81752`（当前与 src 变换逐字节一致）；七候选与 index 取 §3 值；manifest `F5BCA69…`（2123 bytes）。Worker 交审时 `-hashes.json` 必须显示：除上述允许路径外全部零漂移。

### 10.3 分派参数（总指挥实际创建时使用）

- Worker：`provider=localhost`，`model=MiniMax-M3`，不附 `reasoning_effort`（目录无 advertised efforts）；禁止 fallback。
- Reviewer：`provider=qwen-token-plan-cn`，`model=deepseek-v4.1-flash`，`reasoning_effort=high`；新独立成员，不复用 `bfabdcc5`/旧 c6ed 身份。
- 创建后请把两个真实 session ID 回传本会话，记入 §1 后续采样；本会话不代建。

### 10.4 MODEL-003 Worker 已创建（实读谱系）

`session_trace 4349ba0a-416d-4885-a57e-8735958388cf` 实际返回：标题「实现模型分派前端视图」，Created 2026-11-20T06:25:44Z（=14:25:44+08:00），parent=`session-a69e4ca1-…`（根），live，Descendants: none。根报告其创建参数 `provider=localhost`、`model=MiniMax-M3`、未附 effort，并已显式移交 `src/client.js`/`lib/client.js` 与新增 `test/model-client.test.js`、原路径保护。该参数属**指定参数**证据；请求路由与供应商执行仍未回读/unknown（§2）。账本状态待 Worker `start-task` 后由本会话只读复核，不代领。

Reviewer **尚未创建**：根决定待 Worker 正式提交后再建，避免空转收费；不复用 `bfabdcc5`（其角色限定 M2-R1）也不冒充旧 c6ed。创建时应按 brief §6 与本文 §10.3 参数，报告唯一路径 `reports/model-003-review.md`。

### 10.5 brief 计数更正（v1.1，已写入同前缀 brief）

- `taskRef`：原文两处「六字段」错误，实际 **7 键**：`workspaceId,workspaceKey,missionId,missionGeneration,taskEntityId,taskGeneration,taskId`（`model-dispatch-adapter.js:16` 的 `PROMPT_PAYLOAD_RULE` 与 resolver 取用一致）。已改 brief §2/§4/§7。
- `prepare` 请求体：按源码 `src/model-dispatch-api.js:2` 与已审合同 `:91-92`，合法键＝`action`+6＝**7 键**（`workspaceId,rootSessionId,taskRef,expectedTaskVersionToken,choice,requestId`）；任何第 8 键（含 `contractVersion`/`confirmed`/`prompt`/`promptHash`/`selection`）都会被 `UNKNOWN_FIELD` 400。根曾提示「8 键」，本会话按源码+合同复核未找到第 8 个合法键，故 brief 写死精确键集合并注明；若 Worker 已按 8 键被告知，应以键集合为准（否则真实调用必 400）。其余 AC/范围未变。
- 未改账本 AC 措辞；「显式继承」解释仍按 §5。

### 10.6 INTEGRATE brief 打包规则更正（根授权，已写入同前缀 brief）

1. **所有** `npm pack`（含 `--dry-run`、含 Reviewer 自查）统一 `--ignore-scripts`；dry-run 也可能触发 `prepack` 重写 `lib/client.js`。brief 原 step 3/Reviewer §B2 只写 `--dry-run --json`，已补。
2. `--pack-destination` 必须是**从 `plugin/dsh-agent-team` cwd 解析的工作区绝对路径** `D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release`；相对 `projects/...` 会落在插件目录内。已改 step 4 并加 Reviewer 检查。
3. 弃用 `python -m py_compile`/`compileall`（即使 `PYTHONDONTWRITEBYTECODE=1` 也会写 `.pyc`）；改为内存 `compile(source,path,'exec')` 逐文件检查，并要求确认工作区 `src` 与解包副本均无 `__pycache__`/`.pyc`。brief step 6 已改，新增 §E「集成人必告」硬项（含命令、绝对路径、证据清单）。
4. 未执行任何 pack；以上为 brief 规则更正，不是打包结果。

### 10.7 时间标注更正

原文标题「14:17–14:35」、brief「14:35/14:40」、§3「14:20–14:33」、§10「14:24 后」均为**未观测的推算分钟**，已改为会话起始采样（14:17:03）+ 账本事实时间（M2-R1 at=14:24:10）+ 文件 mtime 三类真实来源；不再自称精确采样时刻。

实测 mtime（采样约 14:27，本文自身在最后一次编辑后必然更晚，可随时 `Get-ChildItem` 复核）：

| 文件 | mtime |
|---|---|
| `reports/model-selection-resumed-brief-model003.md` | 2026-11-20T14:26:39+08:00 |
| `reports/model-selection-resumed-brief-integrate-qa.md` | 2026-11-20T14:27:03+08:00 |
| `reports/model-selection-resumed-root-check.md`（非本会话产物） | 2026-11-20T14:26:05+08:00 |
| 本文件 | 见目录实测（晚于 14:27:15） |

## 11. MODEL-003 交审与独立 Reviewer 映射（只核接缝/映射，未复跑测试）

本会话只读核对；未改产品源/测试/fixture/账本，未运行任何测试、build、generator、pack。

### 11.1 交审事实与 assignee 异常

- 账本（只读）：MODEL-003 `status=review`、`review=null`、`updated_at=2026-11-20T14:32:18+08:00`；artifacts 三项 `model-dispatch-frontend-implementation.md`、`-hashes.json`、`-tests-utf8.txt`；summary 自述 25 pass/0 skip、build 一次、37 保护零漂移。
- **assignee 异常**：账本记 `MODEL-003-frontend-worker-session-a69e4ca1`，其中 `session-a69e4ca1` 是**根会话 ID 片段**，不是 Worker `4349ba0a-416d-4885-a57e-8735958388cf`。CLI 的 `start-task` 才写 assignee，`complete-task` 无改 assignee 参数（`agent_team.py:249-256,370-372`），无正规改法；本会话**不手改 tasks.json**。建议：Reviewer 报告写明真实 Worker=`4349ba0a…`、assignee 字符串为记录瑕疵（不影响作者/审者不同身份规则）；若后续要纠正，需总指挥决策并说明手段。
- 根已创建独立 MODEL-003 Reviewer：`7fdf6822-221b-4b67-bf1a-5c89949371f7`。`session_trace` 实读：标题「MODEL-003 独立代码审查」，Created 06:33:34Z（=14:33:34+08:00），parent=根，live，无后代；根报告其参数 `qwen-token-plan-cn/deepseek-v4.1-flash`、effort=high，唯一报告 `reports/model-003-review.md`（同前缀证据）。该参数仍属**指定参数**层，非路由回读。

### 11.2 我独立复算的 hash（未跑测试）

| 对象 | 实测 | 与作者声称 |
|---|---|---|
| `src/client.js` | `90DED4E0BC604AF8CE40A63E7F0083C55898A13149340D2CAE56127C6A6C1A6C` | 一致 |
| `lib/client.js` | `D56F94FC69A9DAE724DFE36C9F6E4291B8A735F04DB13980637ADE3D7C7C8996` | 一致 |
| `test/model-client.test.js` | `8EDF52F22D4EB698DCA5B300CBCAE947971B1BC1FEDD16EB60520394016BFC59` | 一致 |
| 可恢复副本（写前） | src=`81D80858…`、lib=`57EAE57C…` | 与 §10.2 开工基线一致，证明副本是写前原样 |
| `hashes.json` after 全表 | 37/37 匹配；仅 3 条变化（src/client、lib/client、新 test） | 一致，零漂移可复核 |
| 五 fixture + manifest | `F5BCA69…`（2123B）、五个文件 hash/bytes 全等 | 一致 |
| 七候选 + index | 七 hash 与 `5970ED…` 全等 | 一致 |
| bundle 与 src 变换 | Node 逐字节比较 `bundle_matches=true` | 一致（PowerShell 字符串比较因换行解码差异曾误报，已用 Node 复核） |

`test/model-client.test.js` 静态声明 15 个 `test(`；作者称 5 文件合计 25 pass。**本轮未复跑**，测试结论以 Reviewer 独立运行为准。

### 11.3 接缝静态核对（可作 Reviewer 起点，不替代其判定）

- 路由：`MODEL_API='/api/agent-team/model-dispatch'`（client.js:5）唯一模型写入口；`modelApi()` 只 POST 该路由；p0 侧只调 `p0-read`（读）。
- 请求键：`catalog` 3、`task-source` 4、`prepare` 7（action+6，`client.js:695`）、`confirm` 5、`status` 2；未见 `contractVersion`/`confirmed` 误入 prepare。**【v1.2 更正：本节原文把「confirm 复用 prepare requestId」写成中性事实，实际是阻断缺陷 B（真实 store 409 `REQUEST_ID_CONFLICT`）；`p0-read` 亦缺 `workspaceId`（阻断 A）。见 §12。】**
- `taskRef` 7 键全部由 `p0-read` 的 binding/missionIdentity/taskIdentities 构造（`client.js:626-636`）；缺绑定/未登记时 `taskRef=null` 并禁用，不发 prepare。
- 仅 explicit：`choice.mode='explicit'`；代码无 `mode:'inherit'` 分支；继承不可用为常驻只读文案（`:799`）。
- 三态分离：`hostRequestModel=null`→固定文案（`:763`）、`supplierExecution=unknown`（`:764`）、`verificationStatus` 单列；页脚四门分列（`:857-858`）。
- 409：`SOURCE_OR_TEMPLATE_CHANGED`→标过期+清勾选+禁 confirm；`PENDING_DISPATCH_EXISTS`→显示既有 dispatchId，不自动再发（`:731-732`）。
- unknown：prepare/confirm 传输失败保留原 body 并「同 ID 原载荷重试」；confirm 未决时确认按钮禁用（`:837-838`）。
- 控制面：无 `selectModel`/`createSession`；`agent-message`/`context-save` 仅存在于既有 legacy 视图与其注释（`:4,421-438,1077`），新增模型视图未调用。
- `capabilities` 未列 model-dispatch，作者未改 `index.js`（hash 不变），以服务端 503 `DISPATCH_DISABLED`/403 为真实门并在页面展示；此为作者已披露的依赖面，非隐藏绕过。

### 11.4 供 Reviewer 定向 probe 的接缝风险（未定性为缺陷）

1. **pending 中切换主体**：`pickRoute()`（`:757`）与任务下拉 `onChange`（`:796`）都会 `setPending(null)`，且控件只按 `busy` 禁用、不按 `pending` 禁用；根/工作区变化会使 `key={workspaceId}:{rootId}` 重挂（`:1178`），pending 句柄随之丢失。是否违反「unknown 保留原 ID/原载荷」需 Reviewer 用并发/晚响应 probe 定性。
2. **仅取首个任务组**：`const mission = missions[0]`（`:627`）无任务组选择器；当前工作区仅一个已登记 mission，故未暴露；多 mission 场景属未实现范围，建议列为限制而非缺陷。
3. **异步代际**：prepare/confirm/status 仅用 `alive` 守卫，无请求代际号；`busy` 期间控件禁用降低了竞态面，但「旧晚响应覆盖新选择」仍需 probe 验证。

以上为静态阅读结论，非运行结果，也不替代 `7fdf6822` 的正式审核；本会话不修产品。

## 12. MODEL-003 正式 REJECT（14:40:46）与 brief v1.2 更正

只读回读账本与报告；未改产品源/测试/fixture/账本，未复跑测试。

### 12.1 账本事实

- MODEL-003 `status=blocked`（review 退回）、`review.approved=false`、`reviewer=MODEL-003-reviewer-7fdf6822-221b-4b67-bf1a-5c89949371f7`、`review.at=2026-11-20T14:40:46+08:00`、`review_history=1`；`assignee` 仍为根前缀标签，未手改；`artifacts` 未变。
- Reviewer 报告 `reports/model-003-review.md`；证据 `model-003-review-probe-contract{,-utf8}.txt|mjs`、`-probe-ui{,-utf8}.txt|mjs`、`-tests-utf8.txt`。Reviewer 独立重跑 5 个客户端测试 **exit0 / 25 pass / 0 fail / 0 skip**——绿测试未覆盖真实合同，故两条阻断仍成立。

### 12.2 两条阻断与根因（对事，归我方 brief）

| 缺陷 | 报告证据 | 根因 | 我此前的错误表述 |
|---|---|---|---|
| **A** `p0-read` 缺 `workspaceId` → 真实 `p0-api.js:57` 恒 400 `INVALID_FIELD`；`taskRef` 恒 null、整页不可用 | probe-contract：候选 4 键 body → 400/`INVALID_FIELD`/`fields=[{path:'/workspaceId'}]`；补 `workspaceId` → 200 | brief §3.1 示例漏字段；候选 `client.js:651` 照此发送；stub 不校验必填 |「`contractVersion:1`，`workspaceKey:null,missionIdentity:null`」未列 `workspaceId` |
| **B** confirm 复用 prepare `requestId` → 真实 store 恒 409 `REQUEST_ID_CONFLICT`，永远无法创建 | probe-contract：同 ID=409；换新 ID=`accepted`+childId、dispatch=1；同 body 重试=同一 dispatch；`model-dispatch-store.js:34,44` + api:39 | brief §3.4/§4-6 写「同一 requestId」；候选 `client.js:722` 与作者测试 `:305` 照此断言 |「confirm（同一 `previewId/previewHash/requestId`）」及「requestId 与 prepare 相同」 |

结论：**两条阻断均属我 v1.1 brief 的技术错误，Worker 忠实执行；不把责任推给 Worker，也不改后端来迁就前端。**

### 12.3 已确认的 P1/P2/P3（原 §11.4 未定性项由 Reviewer probe 定性）

- P1：未决句柄在模型切换（D1/D2）、任务切换（D3）、root/workspace 重挂（D4）被静默丢弃；重读后旧 preview 仍可 confirm（E1/E2），可「给 A 派单而界面显示 B」。
- P2：`missions[0]` 单点（D5/D6），首个 mission 未登记即整页禁用。
- P3：重复 confirm 两次点击发两个同 body 请求（I1）；`roots` 死参数；root 未选指引不足。
- 我 §11.4 的三条风险与 Reviewer 结论一致，但当时仅静态、未定性；以 Reviewer probe 为准。

### 12.4 我在本轮做的更正（保留追溯，不覆盖历史）

1. `reports/model-selection-resumed-brief-model003.md` → **v1.2**：顶部新增阻断更正块；§3.1 原句加删除线并给出含 `workspaceId` 的正确 5 键 body；§3.4 原「同一 requestId」加删除线并改为「每步各自新 UUID、重试沿用该步 id」；§4-4b 增 `p0-read` 必填校验；§4-6 改为 confirm 独立 id；§7 增 A/B/P1/P2/P3 检查项。
2. 本文 §5（unknown 恢复）与 §11.3（请求键）各加 v1.2 更正注，指明 A/B 与原文错误，不静默改写。
3. 新增返修 brief `reports/model-selection-resumed-brief-model003-r1.md`：A/B 修法、P1（未决句柄/旧 preview 绑定）、P2（多 mission）、P3（提交锁/roots）、测试与证据要求、Reviewer 复验判据。

### 12.5 门与下一步

- 返修由**原 Worker `4349ba0a-416d-4885-a57e-8735958388cf`** 复用 MiniMax 执行（根决定），只改 3 个前端路径并新增 R1 产物，不覆盖 v1 报告；`start-task` 后 `complete-task --needs-review`。
- 复审由**原 Reviewer `7fdf6822`** 执行，须重跑其两套 probe（`p0_read` 接受、UI 形状 confirm `accepted`、D1–D6/E1/E2/I1 转绿）与 37 项保护/hash/bundle/5 测试。
- **不启动 INTEGRATE-001 / QA-001**；不改账本依赖；assignee 记录瑕疵由 Reviewer 报告注明真实 Worker，不手改 `tasks.json`。
- 当前 MODEL-003 `implementationReviewPassed`=**未通过（REJECT）**；`runtimeDispatchAccepted` 仍未验；`hostRequestModel=null`、供应商 unknown 不变。

## 13. MODEL-003 R1 重新交审与集成 brief 预备（只读，未复算/未复跑）

时间采样：本会话本轮起始 15:13:15（Asia/Shanghai）；精确写入以文件 mtime 为准。

### 13.1 账本与复审安排（实读）

- MODEL-003 `status=review`（R1 重新交审）、`review` 为空（待复审）、`review_history=1`（v1 REJECT 保留）、`updated_at=2026-11-20T15:00:50+08:00`；`assignee` 仍为根前缀标签，未手改。
- R1 artifacts：`model-dispatch-frontend-r1-implementation.md`、`-r1-hashes.json`、`-r1-tests-utf8.txt`、`-r1-probe-contract-utf8.txt`、`-r1-reviewer-probe-contract-utf8.txt`、`-r1-reviewer-probe-ui-utf8.txt`。
- Reviewer 仍为 `7fdf6822-221b-4b67-bf1a-5c89949371f7`；将出 `reports/model-003-r1-review*` 新前缀，不覆盖 v1 `model-003-review.md`。v1 拒审与全部证据保留。

### 13.2 作者 R1 自报（未由本会话复核）

- 5 个客户端测试文件 `36 pass / 0 fail / 0 skip`（`model-client.test.js` 由 15 扩到 26 项）；自建真实接缝探针 14/14（含 `p0-read` 带 `workspaceId` 被真实 `p0-api` 接受、confirm 独立 id 被真实 store 接受、仅 1 次 dispatch）；37 保护零漂移、bundle 与 src 变换一致。
- 作者报告 §12 给出 R1 三文件 hash：src=`F9E81B28…`、lib=`407F653C…`、test=`B52BDF59…`；**本会话按指示未复算、未重跑测试**，以上均属作者自报，待原 Reviewer 独立复验。
- 作者报告另称 Reviewer 原 contract probe 中 `p0_read_candidate_body_rejected`/`ui_shaped_confirm_code` 因**硬编码 v1 形状**而在 R1 下仍显示旧结果，需以其「实时捕获」段与 Reviewer 新 R1 probe 为准；该说法属作者解释，由 Reviewer 判定。

### 13.3 措辞问题（已记录，待 Reviewer 核来源）

作者报告 §1.1 写「由独立 Reviewer 的 contract probe 在真实代码上捕获」，但同报告 §9/§14 说明那是**作者复制的 Reviewer 探针 r1 副本**（仅改输出路径）在作者会话运行，并非 Reviewer 亲自执行。根已要求原 Reviewer 核来源。本会话不裁定，仅记录：**副本运行 ≠ 独立 Reviewer 执行**；引用时须区分「Reviewer 原探针」「作者复制的 r1 副本」「Reviewer R1 新 probe」三类证据。

另记两处小不一致供 Reviewer 参考（不据此定性）：报告 §9.1 引 Reviewer 原探针第 39/213 行为硬编码；§13 称 v1 `model-client.test.js` 为 17 项，而 v1 账本/报告为 15 个 `test(`、合计 25 pass——数量口径需统一说明。

### 13.4 集成发布 brief 已预备（未启动）

`reports/model-selection-resumed-brief-integrate-qa.md` 升 **v1.2**，新增 §A0：

1. **门**：MODEL-003 completed 且 R1 复审通过（`model-003-r1-review*`）才可启动 INTEGRATE。
2. **R1 冻结**：以 `model-dispatch-frontend-r1-hashes.json` 为前端最终态，逐字节核对三文件；不一致 → `block-task`，**不得自行 build 修复**（bundle 属 MODEL-003 写域）。
3. **包内容排除**：`projects/`、`reports/`、`artifacts/`、作者/Reviewer `*.mjs`、`test/`、`node_modules`、`__pycache__`、`.pyc`、`*.tgz` 均不得入包；manifest 显式列「未包含」项并用 `tar -tzf` 实证。
4. **发布说明事实性**：必须写「模型分派为候选、默认 `enabled=false`、空 allowlist、explicit-only、runtimeDispatchAccepted 未验、`hostRequestModel=null`、供应商 unknown、未 GUI/HTTP 验证」；禁写「已上线/已生效/已证明」。
5. 版本默认仍 0.5.1；未授权不改。
6. Reviewer 检查项同步扩充（冻结 hash、排除项、发布说明措辞），仍要求所有 pack 带 `--ignore-scripts`、绝对 `--pack-destination`、内存 `compile()`、无 `.pyc`。

### 13.5 当前状态

- MODEL-003：`implementationReviewPassed`=待 R1 复审；v1 已 REJECT；`runtimeDispatchAccepted` 未验；`hostRequestModel=null`、供应商 unknown 不变。
- INTEGRATE-001 / QA-001：**未启动**，等 R1 正式通过后的明确决定。
- 本会话未改源/测试/fixture/账本；未复算 37 hash、未重跑测试、未 pack。

## 14. MODEL-003 R1 复审 REJECT（单一残余）与 R2 门序（仅记状态）

只读；未改源/测试/fixture/账本，未复算 hash、未重跑测试、未写新 brief。

- 账本实读：`status=blocked`、`review.approved=false`、`reviewer=MODEL-003-reviewer-7fdf6822-…`、`review.at=2026-11-20T15:16:05+08:00`、`review_history=2`（[0] v1 REJECT 14:40:46 原样保留；[1] 本轮 R1 REJECT）、`updated_at=15:16:05`。
- 复审报告 `reports/model-003-r1-review.md`（前缀 `model-003-r1-review*`，不覆盖 v1）。结论：R1 指定修复 A–F 独立通过（真实接缝与对抗序列通过；37 保护/manifest/bundle/36 测试通过），**唯一残余 P2**：`409 SOURCE_OR_TEMPLATE_CHANGED` 或绑定变化置 `previewStale=true` 后，`canPrepare` 仍含 `!previewStale`，页面要求「重新 prepare」但准备按钮被禁用，仅剩「重点同一模型」或重挂两个未披露逃生口 → 重新准备不可达（M1/M2/M4；M3 为唯一 in-session 路径）。
- 已授权 R2（根决定，不另写繁复 brief）：原 Worker `4349ba0a`（MiniMax）最小改 `canPrepare`（移除 `!previewStale`，保留 confirm 侧门禁）或等价「重新准备」入口，使 409 与绑定变化两条路径页内可完成；仅 3 项回归 + 一次 build；原 Reviewer `7fdf6822` 窄复验 M1/M2/M4/M3，不重做全矩阵、不重复 A–F。
- 门序：MODEL-003 R2 → 窄复验通过 → 账本 completed 后才讨论 INTEGRATE-001；INTEGRATE/QA 继续等待，不启动、不改依赖。既有集成 brief §A0 的 R1 冻结改为以 R2 最终 hash 记录为准（启动时由 INTEGRATE 读取当时 hash 文件核对，不预填）。
- 状态标记：`implementationReviewPassed`=未通过（R1 REJECT）；`runtimeDispatchAccepted` 未验；`hostRequestModel=null`、供应商 unknown 不变。

### 14.1 R2 已交审（15:23:05，协调记录）

- 账本实读：MODEL-003 `status=review`、`review=null`、`review_history=2`（v1 与 R1 两次 REJECT 保留）、`updated_at=2026-11-20T15:23:05+08:00`。
- 作者自报 40 pass；R2 hash 自报 src=`4B8D9ED5…`、lib=`8F466D6C…`、test=`80823678…`；新增 `staleFromServer` ref 与客户端 stale 复位属**补充修复**，需原 Reviewer 独立核。本会话按指示**未复算、未重跑**，以上不当作已验事实。
- 门序不变：R2 窄复审（M1/M2/M4/M3 + 3 回归，不做全矩阵）→ 正式 approve 后以**最终 R2 hash**推进集成；当前 INTEGRATE/QA 仍未启动，不改账本、不写新 brief。

### 14.2 R2 复审 REJECT（history 3）与 R3 门序（协调记录）

- 账本实读：`review_history=3`，[0] 14:40:46（v1）、[1] 15:16:05（R1）、[2] **15:32:49（R2，approved=false）**，三次均保留；随后 `status=in_progress`、`updated_at=15:37:59`（原 Worker 重领进入 R3）。
- R2 报告 `reports/model-003-r2-review.md`：可达性已修（按钮可点、stale 来源区分、无旧预览复活、幂等成立），但**「可达 ≠ 可用」**——页内重新准备仍沿用旧的 `source.taskVersionToken`，真实 `model-dispatch-api.js:28` 再判 409；必须先手动「读取任务来源」刷新 token 的两步路径才成功（U3/U8/U11、B3），与「点击即可」文案不符。40 测试的 stub 未按真实 token 规则校验 `expectedTaskVersionToken`（R2-A/B/C 掩盖）。附带 P3：客户端 stale 复位后旧 notice 未清（U14）。
- 已授权 R3（根决定，不另写 brief）：原 Worker `4349ba0a`（MiniMax）把「重新准备」做成一次动作——先只读 `p0-read` + `task-source` 刷新，用**返回的局部快照直接构造** new token/newUUID prepare，避免 setState 旧闭包；主体改变不得静默派别任务；测试用真实 UI body 喂真实 API 接缝 + token-aware stub。
- 复审（原 `7fdf6822`）窄验 U3/U8/U11（一次重新准备即成功、stale 清除、confirm 恢复）并保持 U4/U5/U6/U7/U9/U12、B8；不重做全矩阵。
- 门序：R3 → 窄复验通过 → `completed` 后才讨论 INTEGRATE；集成以**最终 R2/R3 交付 hash**在启动时读取核对，不预填。INTEGRATE/QA 仍未启动。
- 本会话未复算 hash、未重跑测试、未写新 brief、未动源码/账本。

### 14.3 R3 正式 APPROVE（15:54:33）与集成锚更新（协调记录）

- **状态变化（先于本条，晚于根上一条消息）**：MODEL-003 已 `status=completed`、`review.approved=true`、`reviewer=MODEL-003-reviewer-7fdf6822-…`、`review.at=2026-11-20T15:54:33+08:00`、`review_history=4`（[0] 14:40:46 v1、[1] 15:16:05 R1、[2] 15:32:49 R2 三次 REJECT 原样保留；[3] R3 APPROVE）。根消息所述“R3 提交待复审”已被后续正式结果覆盖，以账本为准。
- R3 复审报告 `reports/model-003-r3-review.md`：APPROVE 仅限候选实现。独立证：以 Reviewer 自己 R2 轮日志（`reports/model-003-r2-review-hashes-utf8.txt`，37 行，at=15:30:37）为锚重算当前树，恰 3 个允许路径变化、34 保护不变、manifest `F5BCA69…`/2123B 不变、bundle 内存复算一致；5 测试亲跑 exit0 **42 pass / 0 fail / 0 skip**；UI probe 16/16（严格复刻 `api:28`/`api:44` token 规则）。最终交付 hash：src=`4903FB25…`、lib=`B3651A08…`、test=`8AC41705…`（完整值见其报告与 `-r3-review-hashes-utf8.txt`）。
- **R2 hash 文件事故（Reviewer §4 明确）**：原 `artifacts/model-dispatch-frontend-r2-hashes.json`（6341 B，mtime 15:26:53）被作者误覆盖，后按 Reviewer R2 日志重建为 11975 B；Reviewer 判定为**重建件非原件保全**，数值可信但溯源链是“Reviewer 日志→重建文件→R3 锚”，不是原件；作者已充分披露，未触 `reports/` 与插件树。因此**集成锚只可用 R3 交付态**，不得用重建的 R2 文件。
- 本会话动作：仅把集成 brief §A0 的冻结锚从 R1 更新为 **R3**（`model-dispatch-frontend-r3-hashes.json` + Reviewer 核过 hash），并加注禁止使用重建 R2；未复算、未重跑、未写新 brief、未动源码/账本。
- 门序：MODEL-003 completed/approved 已满足；INTEGRATE-001 仍等总指挥**明确启动决定**（账本依赖 BACK-002+FRONT-001 已满足，人工前置已清）。启动后按其独立 Reviewer 审核，再谈 QA-001。`runtimeDispatchAccepted`、真实 owner/GUI/child request/供应商执行仍 unknown。

## 15. INTEGRATE-001 启动与真实映射（协调记录，无重复核查）

- 账本实读：`INTEGRATE-001 status=in_progress`、`updated_at=2026-11-20T15:56:48+08:00`；项目进度 `completed=7 / pending=1 / in_progress=1`。
- **assignee 记录异常（与 MODEL-003 同类）**：账本记 `INTEGRATE-001-release-worker-session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9`，含**根会话完整 ID**，非 Worker 自身。CLI 无正规改 assignee 命令，本会话不手改；以 `session_trace` 实证的真实 Worker=`debe2859-941e-4f8c-954b-3043a67501b5` 为准，建议其 Reviewer 在报告中注明标签瑕疵。
- 真实映射：`session_trace` 显示 `debe2859…` Created 15:56:13+08:00、parent=根、live、无后代、标题「你是developer，单一INTEGRATE-001」；根报告创建参数 `localhost/MiniMax-M3`、无 effort、catalog 已查、无 fallback。属**指定参数**层证据，非 request/header 回读。
- 已下达边界（根已传 Worker prompt，本会话不重复发）：写域 `package.json` 的 `files` + `README.md` + `artifacts/integration-*` + `artifacts/release/**`；`src`/`lib`/`test` 冻结 R3 不得重建；最终 hash 以 R3 交付态与 Reviewer 日志为准，**排除重建 R2**；所有 `npm pack`（含 dry-run）`--ignore-scripts`、`--pack-destination` 绝对路径、不跑 build、内存 `compile()`、无 `.pyc`、包内排除 projects/reports/artifacts/*.mjs/test。
- 门序：Worker 提交 `needs-review` 后，由根创建**新独立 DeepSeek Reviewer**（不复用 7fdf6822 之外身份、不冒充旧成员）；其通过后再谈 QA-001（G-QA0：仍需 QA 人工门与 not-run GUI 披露）。本会话仅记映射，不发创建文本、不复算 hash、不重跑测试。

## 16. INTEGRATE-001 交审与新独立 Reviewer 映射（协调记录）

- 账本实读：`INTEGRATE-001 status=review`（`updated_at=2026-11-20T16:09:00+08:00`）、`review=null`、`review_history=0`；`assignee=INTEGRATE-001-release-worker-session-a69e4ca1-…`。
- **标签归因更正（依根澄清）**：该 assignee 标签含根会话 ID，**不是「根预置」**；根原指令要求 Worker 使用**自身** session ID，Worker 写入时误用了根 ID。CLI 无正规改 assignee 命令，故不手改；真实作者仍为 `debe2859-941e-4f8c-954b-3043a67501b5`（§15 session_trace 实证）。
- 新独立 Reviewer：`7956bf62-5d1b-49dd-a8bc-9c15a2b4428f`。`session_trace` 实读：Created 16:13:44+08:00、parent=根、live、无后代、标题「你是全新独立Reviewer，单一workb…」；根报告参数 `qwen-token-plan-cn/deepseek-v4.1-flash`、effort=high、catalog 先查、无 fallback；唯一写域 `reports/integrate-001-review*`。属**指定参数**层证据。
- **最终包身份（根报告，未复算）**：`artifacts/release/r2-readme-repack/` 下 **150043 B**、SHA256 `7BA63D57…`；本会话只读目录见到该 150043 B tarball 与 `unpacked-0.5.1/`。同目录 `release/dsh-agent-team-0.5.1.tgz` 为 **146792 B 旧作废包**（16:00:58）及旧 `unpacked-0.5.1/`，**不得混用**；Reviewer 应以 r2-readme-repack 内 150043 B 件为唯一对象。
- Reviewer 任务（根已下达）：亲解包、逐 hash、Python 内存 `compile()`、bundle/模板核对；`src`/`lib`/`test` 保护冻结 R3；排除重建 R2 hash 作锚。
- 门序：Reviewer 批准后才启动 QA-001（G-QA0；Q01–Q12 已由根预备）。本会话未复算 hash、未重跑测试、未发创建文本、未动源码/账本。

## 17. INTEGRATE 通过、F1–F4 处置与 QA 映射（协调记录）

- 账本实读：`INTEGRATE-001 status=completed`、`review.approved=true`、`reviewer=INTEGRATE-001-reviewer-7956bf62-…`、`at=2026-11-20T16:24:07+08:00`、`review_history=1`；项目 `completed=8 / in_progress=1`。`assignee` 仍为含根 ID 的标签（未手改）。
- 最终包（Reviewer 独立核）：`r2-readme-repack` 内 **150043 B**、sha256 `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`、shasum `f89c1666…`、integrity `sha512-prQ6lw…==`、entryCount 23；dry-run 归档与候选包同 shasum/integrity。R3 锚 `src=4903FB25…`、`lib=B3651A08…`、`test=8AC41705…`；未用重建 R2 作锚。
- **F1–F4（非阻断，已由根决定不修改/不重包）**：F1 `integration-r3-freeze-check.json` 被列为产物但实际不存在（仅 `.mjs`）；F2「37/37」是**写入前快照**核对为真，不能读成最终树全等；F3 日志 `unauthorized_changed=undefined` 属打印瑕疵（权威 JSON 为 `[]`）；F4 README 称 `p0.sqlite3`「只读打开」不精确——`src/p0-store.py` 的 `connect(db, write=False)` 实为 `mode=rw`（读写、不创建）。处置：**不修已审包、不重包**，四项纳入 QA 风险与最终交付勘误；物理 `mode=rw` 不等于改动旧业务源（旧 CLI 仍唯一 Task 状态权威）。
- QA Worker：`21c9d69a-05d4-45e1-a765-350a1ac1ed81`。`session_trace` 实读：Created 16:25:44+08:00、parent=根、live、无后代、标题「你是全新QA test_engineer，单一wor…」；根报告参数 `qwen-token-plan-cn/deepseek-v4.1-flash`、effort=high、无 fallback，且新 QA 不是实现作者。属**指定参数**层。
- 账本 QA：`status=in_progress`、`assignee=QA-001-test-engineer-21c9d69a-…`（**本次使用自身真实 ID，正确**）、`review_history=0`、`updated_at=16:26:36`。
- QA 范围（根已下达，不另写 brief）：Q01–Q12 全量；有限候选与包层验收；GUI/owner/runtime/supplier 明确 `not-run`，不得伪装完整产品验收；自查 `DSH_SESSION_ID` 并以自身真实 ID 领取；产物只写 `reports/qa-001-*` 与 `artifacts/qa-001-*`。其提交后由根另建独立 QA Reviewer；QA 通过前不 finish、不称完整 P0 验收。
- 本会话未复算 hash、未重跑测试、未发创建文本、未动源码/账本。

## 18. QA-001 交审与独立 QA Reviewer 映射（协调记录）

- 账本实读：`QA-001 status=review`（`updated_at=2026-11-20T16:46:20+08:00`）、`review=null`、`review_history=0`；`assignee=QA-001-test-engineer-21c9d69a-…`（**自身真实 ID，正确**）；项目 `completed=8 / review=1`。
- 独立 QA Reviewer：`12b8b8c9-89d7-47fa-abe1-92c338e81465`。`session_trace` 实读：Created 16:47:44+08:00、parent=根、live、无后代、标题「你是全新独立Reviewer，审workbenc…」；根报告参数 `qwen-token-plan-cn/deepseek-v4.1-flash`、effort=high、无 fallback、非 QA 作者；独占写域 `reports/qa-001-review*` 与自己 reviewer fixture。属**指定参数**层证据。
- 复验要求（根已下达）：亲复跑 Q01/03/04/05/08/09/10/11/12，Q02/07 逐字段 hash 核；真实多进程 kill、包、backup；不采信作者 232 绿；范围限**有限候选与包层证据**；GUI/真实运行/供应商 `not-run`；F1–F4 勘误；未通过不 `finish`。
- 本会话未复算 hash、未重跑测试、未写 brief、未动源码/账本。
- 门序：QA Reviewer 通过是 `finish-project` 的前置之一；通过后仍需总指挥决定是否 finish（当前未授权部署，最终为有限候选交付，不假装完整产品/GUI 验收）。
