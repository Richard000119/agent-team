# MODEL-003 R2 独立窄复审（原 Reviewer）

复审人：原独立 Reviewer 会话 `7fdf6822-221b-4b67-bf1a-5c89949371f7`（标签 `MODEL-003-reviewer-7fdf6822-221b-4b67-bf1a-5c89949371f7`）。路由 `qwen-token-plan-cn/deepseek-v4.1-flash`、effort=high 为**按指令声明的请求值**，未回读 request/header；未切模型、无 fallback、未建子 Agent。
审查对象：`workbench-p0` / `MODEL-003` **R2 窄修**（作者会话 `4349ba0a-…`；账本 assignee 仍是根前缀标签，不改账本）。
裁决时间：2026-11-20（Asia/Shanghai；精确时刻以本文件 mtime 为准）。**裁决：REJECT（同一 P2 只修到"可达"，未修到"可用"）**。R2 对「重新准备可达性」与「stale 来源区分」的实现本身正确、无旧预览复活；但页内重新准备在真实后端仍被同一 409 拒绝，必须先手动「读取任务来源」刷新 token 才能成功，而页面文案承诺"点击即可在本页重新冻结"。

## 0. 范围与身份

- 仅窄验 R2 声称的单一修复（重新准备可达 + stale 复位语义）；**未重做** v1/R1 的 A–F 全矩阵与 26 项对抗矩阵，仅在需要时复跑不变量（hash/bundle/测试）。
- 我 v1/R1 的结论与证据未变：`reports/model-003-review.md` = `3203C06D…`(24003 B)、`model-003-r1-review.md` = `24AA8DFD…`(18760 B)，探针 hash 亦不变（见 `-r2-review-hashes-utf8.txt` 的 `prior_evidence`）。**未覆盖、未改写**。
- 账本此前两次 REJECT 原样保留；本轮回读见 §9。

## 1. 实读材料与版本锚点

- `artifacts/model-dispatch-frontend-r2-implementation.md`（15357 B）、`-r2-hashes.json`、`-r2-tests-utf8.txt`、`-r2-hashes.mjs`、`-r2-drift-check.mjs`。
- 真实源码（逐段重读 MODEL-003 组件）：`src/client.js` 1394 行，R2 = `4B8D9ED5…`（176011 B）/ `lib` = `8F466D6C…`（176117 B）/ `test/model-client.test.js` = `80823678…`（44228 B）。
- 关键行：`canPrepare` `:723`、`staleFromServer` `:680`、绑定 effect `:766-795`、prepare `:835-869`、confirm `:870-914`、pickRoute `:940-946`、任务组/任务 onChange `:994/:997`、按钮标签 `:967`、文案 `:968/:1020`。
- 真实后端：`src/model-dispatch-api.js:28`（prepare 的 `taskVersionToken !== expectedTaskVersionToken → 409`）、`:42-47`（confirm 重新核验来源/模板/正文/目录）、`src/model-dispatch-store.js:34`（requestId+fingerprint 幂等）。
- 合同：`artifacts/model-dispatch-capability.md:106`「整个 tasks.json 参与 hash 是保守失效策略：同 mission 其他 task 变更也要求重新预览」——**任何来源变化都会改变 token**。

## 2. 独立复算（我实算/亲跑）

证据：`reports/model-003-r2-review-hashes-utf8.txt`、`reports/model-003-r2-review-tests-utf8.txt`。

- **37 对象 37/37 匹配**作者记录（sha256+bytes）；与 R1 逐项比较：**仅 3 个允许路径变化**，`protected_unchanged=34`；`manifest.json` = `F5BCA69C…`/**2123 B** 不变；七候选 + `src/index.js` 不变。
- **bundle 内存复算**（不运行 build）：`lib_equals_expected=true`、`expected_sha == lib_sha == 8F466D6C…`、`factory_occurrences=1`。
- **5 客户端测试我亲跑**：`node --test test/model-client.test.js test/client.test.js test/p0-client.test.js test/manager-client.test.js test/console-navigation.test.js` → **exit 0；tests 40 / pass 40 / fail 0 / skipped 0**。
- 测试集差分（36→40）：新增 R2-A/B/C/D 四项，**未删除任何既有测试**；脚手架把 `prepareMode`/`confirmMode` 改为可变并暴露 setter（其余逻辑未动）。

## 3. 窄验：R2 声称的修复在真实规则下的实际行为

证据：`reports/model-003-r2-review-probe-backend.mjs`（8 项，真实 store+api）、`reports/model-003-r2-review-probe-ui.mjs`（14 项，vm 运行**当前** `src/client.js`，stub 严格复刻真实 `api:28` 的 token 规则：`expectedTaskVersionToken !== 当前 token ⇒ 409`）。

### 3.1 通过的部分（R2 确实修对了）

| 断言 | 结果 |
|---|---|
| U1/U10 confirm 侧 409 与绑定变化都置 stale 并**禁用 confirm** | ✅ |
| U2 stale 时按钮变「重新准备冻结预览」且**可点**（R1 的"不可达"已修） | ✅ |
| U4 **服务端来源的 stale 不会被"读取任务来源"或绑定 effect 悄悄复位**（`staleFromServer` 语义成立） | ✅ |
| U13 客户端来源的 stale 在身份重新一致时复位、confirm 恢复（作者声明的复位路径成立） | ✅ |
| U6 重新准备是**新意图**：新 `requestId`、confirm 的 id 不等于任何 prepare 的 id | ✅ |
| U7 旧预览**不复活**：confirm 只能落在新 `previewId`，旧 preview 仅存在于历史调用记录 | ✅ |
| B2 来源变化后旧 preview 在真实 API 上 confirm → 409（安全侧成立） | ✅ |
| B8 同 ID、同字节 confirm 重试 → 同一 dispatch、**零二次创建**（幂等保持） | ✅ |
| B5/B6 刷新后重新准备得到新 previewId、真实 confirm accepted、**dispatch 调用恰 1** | ✅ |

### 3.2 未通过的部分（真实后端仍拒绝"页内重新准备"）

| 断言 | 结果 | 说明 |
|---|---|---|
| **B3** 用 UI 的重新准备体（**旧 token**、新 requestId）喂真实 `model-dispatch-api` | **409 `SOURCE_OR_TEMPLATE_CHANGED`** | 与首次 409 同码 |
| **U3** confirm 409 → 点「重新准备冻结预览」 | 请求发出（`prepareCalls=2`）但**再次 409**，页面仍 stale、confirm 仍禁用（`tokenSent=sha256:T1`） | 页面承诺"点击即可"不成立 |
| **U8** prepare 409 → 点「重新准备冻结预览」 | 同样再 409；必须再点「读取任务来源」后第三次才成功 | 作者 R2-A 用 permissive stub，掩盖了这一点 |
| **U11** 绑定变化 → 点「重新准备冻结预览」 | 同样再 409（`tokenSent=sha256:T1`） | 作者 R2-C 在测试里**先**点了「读取任务来源」，掩盖了这一点 |
| **U5/U9/U12** 先「读取任务来源」再「重新准备」 | 成功，stale 清除，随后 confirm 成功、使用新 preview | 真实恢复路径是**两步**，而文案只写一步 |

**机制（静态可判）**：`prepare()` 的请求体用状态里的 `source.taskVersionToken`（`src/client.js:844`），而该状态**只在 `loadSource()` 被点按时刷新**（`:816-832`）。`SOURCE_OR_TEMPLATE_CHANGED` 恰恰意味着服务端 token 已变（`capability.md:106`：整个 `tasks.json` 参与 hash），因此"重新准备"必然带着旧 token，被 `api:28` 原样拒绝。只有 `catalogHash`/`expiresAt` 之类**未改变 token** 的 409 才会一次成功。

**为何 40/40 没发现**：R2-A/B/C 的 stub 在第二次 `prepare` 时直接返回成功（`setPrepareMode('ok')`），**不校验 `expectedTaskVersionToken` 是否等于当前服务端 token**；R2-C 还额外先点了一次「读取任务来源」。因此这三条测试证明的是"按钮可点、状态机会走"，**不是**"真实后端会接受重新准备"。这与 v1 的 stub 掩盖真实合同是同一类问题（本次是 stub 未复刻 token 规则）。

### 3.3 附带观察（非阻断）

- **U14（P3）**：客户端 stale 复位后，旧的「绑定已变化（任务或根会话）…旧预览已失效」notice 文本仍留在页面上，而 confirm 已可用、预览仍有效——文案与状态不一致，建议复位时一并清 notice。
- **N-a…N-c（R1 已列）**：R2 明确未修（accepted 后 confirm 仍可点/自动回退任务时横幅消失/横幅称不允许换工作区），本轮不因此判拒。

## 4. 裁决：REJECT（最小修订）

- 方向正确、实现干净：可达性、stale 来源区分、复位语义、无旧预览复活、幂等均成立（§3.1）。
- 但**同一 P2 缺陷只修到"可达"、未修到"可用"**：页内重新准备在真实后端对最常见的 409 原因（来源变化）**必然再次 409**，页面却承诺"点击即可在本页重新冻结"。操作员会陷入"点→同样 409→再点"的循环，唯一的真实出路是未被文案提及的「读取任务来源」。
- 这仍属"要求重新 prepare"与"能够重新 prepare"的矛盾（R1 的同一判据），且本次的测试以不合规 stub 把缺陷判成绿灯。

### 最小修订（任选其一，均只需一两处改动）

1. **（推荐）让重新准备自带刷新**：`prepare()` 在 `previewStale` 时先执行一次只读的 `p0-read` + `task-source`（复用 `loadSource` 的读取逻辑），用**刷新后的** `taskVersionToken` 组新请求体再发送；这不违"不自动重试派发"——那是读 + 一次新意图 prepare（新 requestId），不是重放被拒请求。文案可保留"点击即可"。
2. **或让按钮语义变成两步**：把按钮改成「刷新来源并重新准备」，一次点击串行执行两步；或保留现按钮但文案明确"请先点「读取任务来源」，再点「重新准备冻结预览」"。
3. **同时修测试**（否则同类缺陷仍会漏）：stub 的 `prepare` 必须按真实 `api:28` 校验 `expectedTaskVersionToken === 当前 token`，并让"来源变化"真正改变该 token；R2-A/B/C 应在不点「读取任务来源」的前提下断言重新准备成功（若选方案 2，则断言两步文案与两步动作）。

### 返修后窄验范围（不需要重做全矩阵）

- U3/U8/U11 转为"一次重新准备即成功、stale 清除、confirm 恢复"；U5/U9/U12 保持；
- U4（服务端 stale 不被提前复位）、U6/U7（新 id、不复活旧预览）、B8（同 ID 幂等）保持；
- 40→N 测试 exit 0、37 对象中 34 保护不变、bundle 内存复算一致、manifest `F5BCA69…`/2123B 不变。

## 5. AC 与冻结项（本轮相关部分）

| 项 | 判定 | 依据 |
|---|---|---|
| 409 `SOURCE_OR_TEMPLATE_CHANGED` 标过期 + confirm 禁用 | 通过 | U1/U10 |
| 409 后"要求重新 prepare" | **仅部分**：要求有、按钮可达，但真实后端不接受（须先刷新来源） | U3/U8/U11、B3 |
| stale 期间 confirm 始终禁用 | 通过 | U1/U10、U4 |
| 客户端绑定重新一致可清 stale | 通过（含残留 notice 的 P3） | U13/U14 |
| 服务端 stale 不被绑定 effect 提前复位 | 通过 | U4 |
| 重新准备＝新意图（新 requestId） | 通过 | U6、B3 |
| 旧预览不复活 | 通过 | U6/U7 |
| 同 ID confirm 重试幂等、1 次创建 | 通过 | B8、B6 |
| 34 保护零漂移 / bundle 一致 / 40 测试 | 通过 | §2 |

## 6. 证据文件（`model-003-r2-review` 前缀，不覆盖 v1/R1）

- `projects/workbench-p0/reports/model-003-r2-review.md`（本文）
- `-r2-review-hashes.mjs` / `-r2-review-hashes-utf8.txt`
- `-r2-review-probe-backend.mjs` / `-r2-review-probe-backend-utf8.txt`（真实 store+api，8 项）
- `-r2-review-probe-ui.mjs` / `-r2-review-probe-ui-utf8.txt`（当前 UI + 真实 token 规则 stub，14 项）
- `-r2-review-tests-utf8.txt`（我亲跑，40/40/exit0）

## 7. 门与边界

- ① 候选实现独审：**REJECT（同一 P2 未修透）**；返修后只需 §4 的窄复验。
- ② 真实运行创建接收：**未验**；③ 本次请求模型证据：**无**（`hostRequestModel=null`、`verificationStatus=unavailable`）；④ 供应商执行：**unknown**。
- 未做：build、generator、安装、部署、server、真实付费/业务探针、凭证读取；VM/React stub 不等于真实 GUI/Host/Schema；未改源码/库/作者测试/fixture/账本/历史报告。
- 作者 R2 报告已自行声明其测试/哈希为**作者自检**、不构成独立复审；本报告结论只取我自己的运行，未采信其 40/40 或 14/14。

## 8. 正式记录与回读（`review-task` 之后）

执行（唯一一次）：`.\team.cmd review-task workbench-p0 MODEL-003 --reject --reviewer MODEL-003-reviewer-7fdf6822-221b-4b67-bf1a-5c89949371f7 --feedback "<§4 摘要>"` → 「审核结果: 退回修订」、exit 0。

回读（`tasks.json` + `events.jsonl`，只读，15:32:49）：

- `status=blocked`；`assignee` 未变（根前缀标签，未手改）；`updated_at=2026-11-20T15:32:49+08:00`。
- `review.approved=false`；`review_history` **长度 3**：[0] v1 REJECT（14:40:46，1512 字符）、[1] R1 REJECT（15:16:05，1720 字符）、[2] 本轮 R2 REJECT（15:32:49，1555 字符）。**三次记录全部保留，未覆盖**。
- `events.jsonl` 末条：`task.reviewed MODEL-003 approved=false at=15:32:49`。
- 复审关闭时再次实算：37/37 匹配、34 保护不变、manifest `F5BCA69…`/2123B 不变；R2 代码 hash 仍为 `4B8D9ED5…`/`8F466D6C…`/`80823678…`。
- `artifacts` 仍为作者 R2 的 5 个路径，未改。

未做：未 approve、未 `start-task`/`complete-task`/`finish-project`、未启动 INTEGRATE-001/QA-001、未改 brief/账本 AC/决策、未改作者产物。返修须由总指挥安排后 `start-task`，按 §4 修完再 `complete-task --needs-review`；届时只需 §4 末的窄复验。