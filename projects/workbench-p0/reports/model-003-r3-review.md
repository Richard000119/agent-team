# MODEL-003 R3 独立窄复审（原 Reviewer）

复审人：原独立 Reviewer 会话 `7fdf6822-221b-4b67-bf1a-5c89949371f7`（标签 `MODEL-003-reviewer-7fdf6822-221b-4b67-bf1a-5c89949371f7`）。路由 `qwen-token-plan-cn/deepseek-v4.1-flash`、effort=high 为**按指令声明的请求值**，未回读 request/header；未切模型、无 fallback、未建子 Agent。
审查对象：`workbench-p0` / `MODEL-003` **R3 窄修**（作者会话 `4349ba0a-…`；账本 assignee 仍是根前缀标签，不改账本）。
裁决时间：2026-11-20（Asia/Shanghai；精确时刻以本文件 mtime 为准）。**裁决：APPROVE（仅限候选实现）**。R3 把 R2 的「可达但不可用」修成**一次动作即完成**：`p0-read → deriveFrom → sameSubject → task-source` 只读刷新后，用**刷新后的 token/taskRef + 新 requestId** 发**一次** prepare；读失败/主体改变**不发 prepare**；stale 门禁、同 ID 重试、旧预览不复活、幂等与代次/在途锁均保持。**同时明确记录 R2 哈希产物的可追溯性事故**（§4）：该文件现在是**按我的日志重建**的 R2 态，不是原交付字节。

## 0. 范围、身份与前置

- 本轮只窄验 R3 声称的修复与不变量复跑；**未重做** A–F / 26 项对抗全矩阵（按指令），仅抽查不回归项（U4 语义、同 ID 重试、无过度刷新、explicit-only、控制零调用）。
- v1/R1/R2 三次 REJECT 与我的全部证据**未被改动**：`model-003-review.md` `3203C06D…`/24003 B、`model-003-r1-review.md` `24AA8DFD…`/18760 B、`model-003-r2-review.md` `65C939C7…`/12920 B，实算逐字节一致（§2.4）。
- 作者 R3 报告已自行声明其测试/哈希/探针均为**作者自检**，不构成独立复审；本报告结论只取我自己的运行与实算，**未采信**作者 42 pass / 17 pass 作为结论来源。

## 1. 实读材料与版本锚点

- `artifacts/model-dispatch-frontend-r3-implementation.md`（14978 B）、`-r3-hashes.json`（rows[] 形态）、`-r3-tests-utf8.txt`、`-r3-seam-probe{,.mjs}`、`-r3-restore-r2-hashes.mjs`。
- 被审代码（复审关闭时实测，mtime 未再变化）：`src/client.js` **`4903FB25…`/182334 B**（mtime 15:38:57）、`lib/client.js` **`B3651A08…`/182440 B**（15:40:04）、`test/model-client.test.js` **`8AC41705…`/48761 B**（15:40:00）。
- 关键实现（逐段重读）：`deriveFrom` `:692-704`、`canPrepare` `:740`、绑定 effect `:790-806`、`readFreshSource` `:863-885`、`prepare` `:888-955`、`confirm` `:956-996`、按钮标签 `:1051`、文案 `:1052/:1104`、任务组/任务 onChange `:1078/:1081`。
- 真实后端规则：`src/model-dispatch-api.js:28`（prepare 的 token 比对）、`:42-47`（confirm 重新核验来源/模板/正文/目录）、`src/model-dispatch-store.js:34,44`（requestId+fingerprint 幂等）。
- 合同：`artifacts/model-dispatch-capability.md:106`（整个 tasks.json 参与 hash ⇒ 来源变化必改 token）。

## 2. 独立复算（我实算/亲跑）

证据：`reports/model-003-r3-review-hashes-utf8.txt`、`reports/model-003-r3-review-tests-utf8.txt`。

### 2.1 哈希矩阵（锚＝**我自己的** R2 日志，不用作者重建的 R2 产物）

- 以 `reports/model-003-r2-review-hashes-utf8.txt` 的 37 行（我在 R2 轮实算、`at=15:30:37`）为锚，重算当前树：**恰 3 个允许路径变化**，`protected_unchanged=34`，无未授权变化。
- 作者 `-r3-hashes.json`（rows[]）的 37 行与我的实算**逐行一致**；其 `changed_authorized` 恰 3 条、`unauthorized_changed=[]`。
- `test/fixtures/p0-contract/manifest.json` = `F5BCA69C…`/**2123 B** 不变；五 JSON、`src/index.js`、三 model-dispatch 源/测试、`src/p0-api.js`、全部 `src/*.py`、package/README/patch/build 均不变。

### 2.2 bundle（不运行 build，内存复算）

`lib == wrapper + src 变换` **逐字节相等**；`expected_sha == lib_sha == B3651A08…`；`factory_occurrences=1`。

### 2.3 五客户端测试（我亲跑）

`node --test test/model-client.test.js test/client.test.js test/p0-client.test.js test/manager-client.test.js test/console-navigation.test.js` → **exit 0；tests 42 / pass 42 / fail 0 / cancelled 0 / skipped 0 / todo 0**。

测试集差分（我的 R2 日志 40 项 → R3 42 项）：**只移除 R2 的四条（R2-A/B/C/D），新增 R3-A…R3-F 六条**；其余 **36 条全部保留**。R2 四条是被语义更严的 R3 替换（其 stub 在 R2 轮被判为过宽松），非"删测试变色"。

### 2.4 我自己的旧证据未被改动

v1/R1/R2 报告 hash 与字节均与我写入时一致（`3203C06D…`/`24AA8DFD…`/`65C939C7…`）；v1/R1/R2 探针文件亦未变（`at` 时间戳为我当时的运行时刻）。

## 3. R3 修复的独立验证

### 3.1 UI 层（我自己写的 stub，**严格复刻** `api:28` 的 prepare token 规则与 `api:44` 的 confirm 来源复核）

证据：`reports/model-003-r3-review-probe-ui.mjs` → `-probe-ui-utf8.txt`（16 项全绿）。

| 断言 | 结果 |
|---|---|
| A1 confirm 侧 409 置 stale、confirm 禁用、按钮变「刷新来源并重新准备」 | ✅ |
| A2 **一次点击**＝先 `p0-read` + `task-source` 各 +1，再**恰 1 次** prepare | ✅（reads+1/source+1/prepare+1） |
| A3 重准备携带**刷新后的 token**，且 requestId 与首次不同 | ✅（`sha256:T2`、新 UUID） |
| A4 stale 清除、confirm 恢复，且确认落在**新 preview**（旧 preview 不复活） | ✅（confirmed: preview-1→preview-2） |
| B1 prepare 侧 409 → 一次点击成功（刷新后 token） | ✅ |
| C1/C2 绑定变化（由**页面自己的 p0-read** 交付，**未手点读来源**）→ 失效+禁用；一次点击恢复，taskRef 用**新 generation**、token 为刷新值 | ✅ |
| D1 刷新读失败 → **不发 prepare**，页面保持 stale 并给出原因 | ✅ |
| E1 刷新后主体消失（服务端已变、页面未渲染）→ **不发 prepare**，提示 `TASK_BINDING_UNAVAILABLE` 要求重选 | ✅ |
| F1 连点两次「刷新来源并重新准备」→ **恰 1 次** prepare（同步在途锁） | ✅ |
| G1 只点「读取任务来源」**不会**悄悄清掉服务端来源的 stale（U4 语义保持） | ✅ |
| H1 未决 confirm 的同 ID 重试仍**逐字节同体同 id** | ✅ |
| I1 正常（非 stale）prepare **不**触发额外 p0-read/task-source（无过度刷新） | ✅ |
| J1/J2 explicit-only、仅两条 exact 路由、控制零调用、正文可见、三态分离、无 verified | ✅ |
| K1 U14 清理：客户端来源 stale 复位时旧「绑定已变化」notice 一并清除 | ✅ |

### 3.2 真实后端（**动态捕获当前 UI 的真实 body**，再喂真实 store+api）

证据：`reports/model-003-r3-review-probe-backend.mjs` → `-probe-backend-utf8.txt`（9 项全绿，`dispatchCalls=1`）。

| 断言 | 结果 |
|---|---|
| C1 UI 实际发出两次 prepare：先旧 token（`sha256:T1`）、后刷新 token（`sha256:T2`） | ✅ |
| C2 刷新后的 prepare 用**新 requestId** | ✅ |
| C3 刷新确实由 UI **自己**读了两次 task-source（不是操作员手点） | ✅ |
| R1 旧 token body → 真实 api **409 `SOURCE_OR_TEMPLATE_CHANGED`**（R2 缺陷真实存在） | ✅ |
| R2 刷新后 body → 真实 api **接受**（token `sha256:T2`） | ✅ |
| R3 UI 形状 confirm（真实 preview 句柄 + UI 自有 requestId）→ `accepted`，**恰 1 次创建** | ✅ |
| R4 同 ID 同字节重试 → 同一 dispatch、`dispatchCalls` 仍 1 | ✅ |
| R5 第二次 confirm 意图（新 ID）→ 同一 dispatch、零二次创建 | ✅ |
| R6 status 三态：`hostRequestModel=null`、`verificationStatus=unavailable`、`supplierExecution=unknown` | ✅ |

→ R2 的核心理由（"页内重准备必带旧 token，真实后端必 409"）在 R3 上**不再成立**：一次动作内 UI 先读后发，真实后端接受且幂等。

## 4. R2 哈希产物事故：独立核对与定性

**事实（我实算，非引述作者自述）**

| 项 | 值 |
|---|---|
| 我 R2 轮观测到的原 `artifacts/model-dispatch-frontend-r2-hashes.json` | **6341 B**，mtime `2026-11-20T15:26:53+08:00`（我 R2 审查时的目录实读） |
| 当前文件（作者"还原"后） | **11975 B**，`sha256=6E6C1519…`，`generated_at=2026-11-20T07:42:24Z`（=15:42:24+08:00，**还原时刻**，非 R2 交付时刻） |
| 还原方式 | `-r3-restore-r2-hashes.mjs`：以**我的** `reports/model-003-r2-review-hashes-utf8.txt` 的 rows[] 重建 `after`，并以 R1 产物重建 `before` |
| `after` 与我的 R2 rows 关系 | **37/37 逐行一致**（我在 R2 轮即已对这些 rows 做过实算并与作者记录比对） |
| `before` 与 R1 产物关系 | 与 R1 `after` 块逐行一致 |
| 新增字段 | `after_source`、`evidence_attribution`（文件内声明了重建来源与"作者自检"） |
| `bundle_matches_source_transform` | 该文件中是**字面量 `true`**，非重算结果 |

**定性（按根的规则）**

1. 它是**按我的独立日志重建**的 R2 哈希文件，**不是** R2 交付时的原始字节；原始字节未被保全（6341 B → 11975 B），任何"旧 artifact 字节未变"的说法都不成立。
2. `after` 行的**取值**可信：与我 R2 轮实算的 rows 完全一致，且我在 R3 轮又用**当前树**独立重算了 37 行（其中 34 行与 R2 相同、3 行是 R3 变更）。因此 R3 的锚在**数值**上成立；但溯源链是"我的日志 → 重建文件 → R3 锚"，**不是**"原件"。
3. 事故**披露充分**：文件内 `after_source`/`evidence_attribution` + 作者报告 §6 自曝，未见掩盖；重建脚本只写该 R2 文件，未触 `reports/` 与插件树。
4. 我的 v1/R1/R2 报告与探针**未被改动**（§2.4）。
5. 结论：**可追溯证据事故**（过程瑕疵 + 原件未保全），按根指示**不因此自动拒审**；但它不能作为"R2 原件完好"的证据，也不能替代我的日志。已在本书面记录在案。

## 5. 残余风险与边界（不阻塞）

- **R1 的 P3 仍未修**（作者声明按指令不扩修）：N-a accepted 后「确认创建并下发」仍可点（服务端幂等，零二次创建）；N-b 解析任务被自动替换时未决横幅消失（记录保留、切回恢复）；N-c 横幅称"不允许换工作区"而页头选择器只受 `busy`（行为安全，文案强于实现）。建议后续单独小修。
- **R3 新路径的固有成本**：stale 时一次动作会多发 1 次 `p0-read` + 1 次 `task-source`（只读）；正常 prepare 无额外请求（I1 已证）。
- **未验证**（不得升级）：真实 owner/GUI/child request/供应商执行仍 `unknown`；`runtimeDispatchAccepted` 未运行；`hostRequestModel=null`、`verificationStatus=unavailable`、`supplierExecution=unknown` 不变；未做真实 HTTP/宿主/付费探针；VM/React stub 不等于真实 GUI。
- 我未改任何源码/库/作者测试/fixture/账本/历史报告；未 build/generator/部署/server。

## 6. 裁决

**APPROVE —— 仅限 MODEL-003 候选实现（R3 交付态）**。

- 理由：R3 指出的唯一 P2 已在**真实后端语义**下修复并通过我的独立验证（UI 16/16 正向安全；真实 store+api 9/9；`dispatchCalls=1`）；不变量（34 保护、fixture/manifest、bundle、42 测试、旧证据）全部保持；无旧预览复活、无二次创建、无自动派发/自动重试。
- 该 approve **不代表**：真实运行创建、真实 owner、GUI、child request、供应商执行已验收；也不代表 R2 原始哈希文件完好（见 §4）。
- 建议：MODEL-003 可进入下一门（INTEGRATE-001 的创建文本由项目指挥/总指挥决定）；N-a/b/c 可作为后续独立小修，不并入本轮。

## 7. 证据文件（`model-003-r3-review` 前缀，不覆盖旧证据）

- `projects/workbench-p0/reports/model-003-r3-review.md`（本文）
- `-r3-review-hashes.mjs` / `-r3-review-hashes-utf8.txt`（37 行矩阵 + 34 保护 + bundle + 事故核对 + 旧证据 hash）
- `-r3-review-probe-ui.mjs` / `-r3-review-probe-ui-utf8.txt`（16 项，严格 token 规则 stub）
- `-r3-review-probe-backend.mjs` / `-r3-review-probe-backend-utf8.txt`（9 项，动态捕获 UI body → 真实 store+api）
- `-r3-review-tests-utf8.txt`（5 文件我亲跑，42/42/exit0）

## 8. 正式记录与回读（`review-task` 之后）

执行（唯一一次）：`.\team.cmd review-task workbench-p0 MODEL-003 --approve --reviewer MODEL-003-reviewer-7fdf6822-221b-4b67-bf1a-5c89949371f7 --feedback "<§6 摘要>"` → 「审核结果: 通过」、exit 0。

回读（`tasks.json` + `events.jsonl`，只读，15:54:33）：

- `status=completed`；`review={"approved": true, "reviewer": "MODEL-003-reviewer-7fdf6822-…", "at": "2026-11-20T15:54:33+08:00"}`。
- `review_history` **长度 4**：[0] v1 REJECT（14:40:46）、[1] R1 REJECT（15:16:05）、[2] R2 REJECT（15:32:49）**原样保留**、[3] R3 APPROVE（15:54:33，1444 字符）。
- `events.jsonl` 末条：`task.reviewed MODEL-003 approved=true at=15:54:33`。
- 复审关闭时实测三文件 hash 仍为 `4903FB25…`/`B3651A08…`/`8AC41705…`；37 行中 34 保护不变、manifest `F5BCA69…`/2123B 不变。
- `assignee` 未变（根前缀标签，未手改）；`artifacts` 未改。

**本 approve 的含义与限制**：只覆盖 MODEL-003 的**候选前端实现**（R3 交付态）；`runtimeDispatchAccepted`、真实 owner、GUI、child request、供应商执行仍 `unknown`；真实 Host Schema/部署未验；N-a/b/c 三条 P3 未修（另立小修）；R2 哈希产物为按我日志重建的文件而非原件字节（§4）。未启动 INTEGRATE-001/QA-001、未 `finish-project`——门序由项目指挥/总指挥决定。