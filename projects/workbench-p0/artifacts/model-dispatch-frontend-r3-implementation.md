# MODEL-003 R3 窄修实现记录（作者自检证据，待独立复审）

任务：`workbench-p0` / `MODEL-003`
轮次：**R3**（R2 于 2026-11-20T15:32:49 被同一 Reviewer REJECT，`review_history` 长度 3）
作者会话：`4349ba0a-416d-4885-a57e-8735958388cf`
复审人（待其窄复验）：`7fdf6822-221b-4b67-bf1a-5c89949371f7`
命令根会话：`session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9`

> **证据归属**：本文件中所有测试/探针/哈希结论**全部是作者自检（author self-check）**，不构成独立复审。
> `implementationReviewPassed` 仍为 **pending**；`runtimeDispatchAccepted` **未运行**；真实 owner / GUI / child request / 供应商执行 **unknown**；
> `hostRequestModel=null`；`verificationStatus=unavailable`；`supplierExecution=unknown`；**未发起任何付费探针**。
> 本轮**未复制、未运行** Reviewer 的任何探针脚本；Reviewer 需要出一份**新的 r3 probe** 才能形成独立结论。

---

## 1. 根因（先证根因，后改代码）

R2 的裁决是"同一 P2 只修到*可达*，未修到*可用*"。根因在真实后端：

`plugin/dsh-agent-team/src/model-dispatch-api.js:28`

```js
if(s.taskVersionToken!==input.expectedTaskVersionToken)fail('SOURCE_OR_TEMPLATE_CHANGED',409)
```

服务端把客户端带来的 `expectedTaskVersionToken` 与**它自己当前的** token 比。
`SOURCE_OR_TEMPLATE_CHANGED` 这个错误的语义**就是**"服务端 token 变了"。
因此当服务端 token 已变之后，**任何**用旧 token 发出的 prepare 必然再次 409 —— 这不是竞态，是恒等式。

R2 的客户端在 `src/client.js:844` 用**组件状态**里的 `source.taskVersionToken` 构造请求体：

```js
: { action:'prepare', ..., expectedTaskVersionToken: source.taskVersionToken, ..., requestId: uuid() }
```

而 `source` 只在 `loadSource()`（`:829` `setSource(data)`）被显式点击"读取任务来源"时才刷新。
于是 R2 的"重新准备"必然复用**已经被拒绝的那个 token** → 再 409。页面文案承诺"点击即可在本页重新冻结"，与真实后端行为不符。

R2 把 `canPrepare` 里的 `!previewStale` 去掉后确实让按钮可点了（可达性成立），
但**可用性**需要"重新准备"这个动作自己先刷新 token。这是 R3 要修的。

### 复审人已独立验证的 R2 正确部分（R3 未改动）

- U1/U10 confirm 侧 409 与绑定变化都置 stale 并禁用 confirm
- U2 stale 时按钮可点
- U4 **服务端来源的 stale 不会被"读取任务来源"或绑定 effect 悄悄复位**（`staleFromServer` 语义成立）
- U13 客户端来源 stale 在身份重新一致时复位
- U6 重新准备是新意图（新 requestId）
- U7 旧预览不复活
- B2 旧 preview 在真实 API 上 confirm → 409
- B8 同 ID 同字节 confirm 重试幂等

**R3 完整保留这些语义**，未做任何回退。

---

## 2. R3 的修法：「刷新来源并重新准备」= 一个动作

按指令采用**明确的一动作**：stale 时**先只读**刷新，再**串行**发一次**新意图** prepare。

### 2.1 新增 `readFreshSource()`（`src/client.js`）

它返回一个**局部快照**，调用方用返回值构造请求体，**不依赖任何 re-render**：

```
Step 1  api({action:'p0-read', ...})            → 读绑定与身份
Step 2  deriveFrom(snap, wantedTaskId)          → 用与页面**同一套规则**从该快照派生 taskRef
Step 3  sameSubject 校验                        → 身份变了 ⇒ 安全失效，要求重新选择
Step 4  modelApi({action:'task-source', taskRef})→ 读当前 token
返回 { snapshot, taskRef, taskVersionToken, source }
```

关键点：

- **不 setState 后立刻读旧 source**：请求体用 `fresh.taskVersionToken` / `fresh.taskRef`，不是 `source` 状态。
- **派生规则单一来源**：新增 `deriveFrom(snap, wantedTaskId)`，`loadSource` 之外的刷新路径与页面渲染路径用同一套规则，
  因此刷新**不可能派发到另一个任务**。
- **身份变了就安全失效**：`sameSubject` 比对全部 taskRef 字段；不一致 ⇒ 抛 `TASK_BINDING_UNAVAILABLE`，
  **不发 prepare**，要求重新选择任务，**不会悄悄改任务派发**。
- **读失败不发 prepare**：任何一步失败都直接抛出，`prepare()` 捕获后**不发任何 prepare**。

### 2.2 `prepare()` 在 stale 时先刷新再发一次

`src/client.js` 的 `prepare(retry)`：

- `retry === true`（未知结果的同 ID 重试）：**完全不变**，仍然逐字节复用原体原 ID。
- `previewStale === true`：**先** `await readFreshSource()`，成功后才用**局部返回值**构造**新意图** body
  （新的 `requestId`），**只发一次** prepare。
- 非 stale 路径：行为不变。

`generation` 请求代际保护与 `inflight` 同步在途保护**都保留**，刷新段与正式 prepare 段各自占用同一个
`inflight.current.prepare` 闸门，**不会并发发两次**。**没有自动 confirm、没有自动派发、没有自动重试。**

### 2.3 文案对齐真实行为

| 位置 | 旧（R2） | 新（R3） |
|---|---|---|
| 按钮 | 重新准备冻结预览 | **刷新来源并重新准备** |
| 原因文本 | "点击「重新准备冻结预览」即可在本页重新冻结" | "点击「刷新来源并重新准备」将先只读刷新任务来源与版本标识，再以新的请求标识发送一次新的准备请求（不会重放被拒绝的那次）" |
| 过期横幅 | 请在上方点击「重新准备冻结预览」 | 请在上方点击「刷新来源并重新准备」，该操作会先只读刷新来源与版本标识再发送一次新的准备请求 |

### 2.4 顺手清理（仅此一项，非阻断）

Reviewer 的 P3 / U14：绑定恢复后"绑定已变化…请重新 prepare"的 notice 仍留在页面上。
已在**客户端来源** stale 被复位的同一分支里 `setNotice('')` 一起清掉。
**服务端来源**的 stale 不会被该分支复位（`staleFromServer` 语义不变），其 notice 也不受影响。

---

## 3. 测试修正（这是 R3 的关键部分）

Reviewer 的核心批评之一是：**R2 的 stub 太宽松，掩盖了缺陷**（R2-A 用 permissive stub）。
R3 按指令把 stub 改成**复刻真实规则**，并让"来源变化"**真的改变 token**：

### 3.1 stub 规则修正（`test/model-client.test.js`）

| 位置 | R2（宽松，掩盖缺陷） | R3（复刻真实后端） |
|---|---|---|
| `task-source` | 固定返回 `'sha256:task-token'` | 返回**当前** `serverToken` |
| `prepare` | 只看 `prepareMode` | **新增**：`body.expectedTaskVersionToken !== serverToken` ⇒ 409 `SOURCE_OR_TEMPLATE_CHANGED`（= `api:28`） |
| `confirm` | 只看 `confirmMode` | **新增**：冻结时 token ≠ 当前 token ⇒ 409（= `api:44` 的来源复核） |
| 新增控制 | — | `changeServerToken(v)`（服务端来源变了）、`setSourceReadMode('fail')`（读失败） |

### 3.2 恢复测试：R2-A/B/C/D → R3-A/B/C/D/E/F

R2 的四条测试建立在宽松 stub 上，其中两条与新语义重复，已**替换**为六条语义更严的测试。
**未删除任何非 R2 系列的历史测试**；R2-A/B/C/D 四条是本轮随语义修正而替换的。

| 测试 | 断言要点 |
|---|---|
| **R3-A** | prepare 409 后**一次点击**完成「只读刷新 + prepare」；请求体带**刷新后**的 token；stale 消失；confirm 恢复 |
| **R3-B** | confirm 409 后同样**一次点击**完成；请求体带刷新后的 token；stale 消失；confirm 恢复 |
| **R3-C** | 绑定变化后同样**一次点击**完成；stale 消失；confirm 恢复 |
| **R3-D** | 重新准备用**新的 requestId**，不重放被拒的那次 |
| **R3-E** | **来源读失败 ⇒ 完全不发 prepare**，页面保持 stale |
| **R3-F** | 刷新后主体消失/改变 ⇒ **不发 prepare**，提示 `TASK_BINDING_UNAVAILABLE` 要求重新选择 |

三条恢复测试（R3-A/B/C）**不再手工点"读取任务来源"**，一次点击即完成刷新+prepare。

---

## 4. 真实接缝探针（作者自检）

`artifacts/model-dispatch-frontend-r3-seam-probe.mjs`

它与 R2 Reviewer 探针的关键差别：

- **不硬编码 body**。它用 vm 跑**当前** `src/client.js`，让 UI **自己**产出请求体，
  再把这些 body 喂进**真实的** `src/model-dispatch-store.js` + `src/model-dispatch-api.js`。
- stub 复刻 `api:28` 与 `api:44` 的 token 规则，因此 UI 必须真的处理真实后端的拒绝。

**17/17 通过**，输出见 `artifacts/model-dispatch-frontend-r3-seam-probe-utf8.txt`：

| 断言 | 结果 |
|---|---|
| S1 UI 第一次 prepare 带的确实是它持有的旧 token | ✅ `sha256:T1` |
| S2 一次点击确实先重读了来源（操作员**没有**手点"读取任务来源"） | ✅ task-source 调用 1 → 2 |
| S3 重新准备是**新意图**，requestId 不同 | ✅ |
| S4 重新准备带的是**刷新后**的 token | ✅ `sha256:T2` |
| **S5 UI 的第一个 body 喂真实 api ⇒ 409 `SOURCE_OR_TEMPLATE_CHANGED`** | ✅ 复现 Reviewer 的 B3 |
| **S6 UI 的刷新后 body 喂真实 api ⇒ 被接受** | ✅ token `sha256:T2` |
| S7 真实 api 接受刷新后 preview 的 confirm，**恰好创建 1 个** dispatch | ✅ accepted, dispatchCalls=1 |
| S8 同 ID 同字节 confirm 重试仍幂等，**不二次创建** | ✅ dispatchCalls 仍 = 1 |
| S9 来源变化后 confirm 被拒 | ✅ |
| S10 页面陈述"预览已过期" | ✅ |
| S11 confirm 409 后一次点击即完成重新准备 | ✅ |
| S12 重新准备带刷新后的 token | ✅ `sha256:T3` |
| S13 成功后不再 stale | ✅ |
| S14 读失败**不发 prepare** | ✅ |
| S15 读失败后页面仍 stale | ✅ |
| S16 身份改变**不发 prepare**（不悄悄派发到别的任务） | ✅ |
| S17 提示要求重新选择任务 | ✅ |

---

## 5. 本轮验证汇总（作者自检）

| 项 | 结果 |
|---|---|
| build | 本轮**一次**，`node scripts/build.mjs` → `Built dsh-agent-team client`，exit 0 |
| 五客户端测试矩阵 | `node --test test/model-client.test.js test/client.test.js test/p0-client.test.js test/manager-client.test.js test/console-navigation.test.js` → **exit 0；tests 42 / pass 42 / fail 0 / skipped 0**（R2 的 36 项 + 6 条 R3；R2-A/B/C/D 被语义更严的 R3-A/B/C/D/E/F 替换） |
| 真实接缝探针 | **17/17**，exit 0 |
| 哈希锚 | `artifacts/model-dispatch-frontend-r2-hashes.json` 的 `after` 块 = **Reviewer 自己记录的** R2 态（`4B8D9ED5…`/`8F466D6C…`/`80823678…`），见 §6 |
| 漂移 | 37 文件；**protected_drift_count 0**；`lib_equals_expected true`；`verdict NO_PROTECTED_DRIFT` |
| 授权路径 | 仅 `src/client.js`、`lib/client.js`、`test/model-client.test.js` 变化；`unauthorized_changed: []` |
| bundle | 按 `scripts/build.mjs` 逐字节复算，**完全相等**；`factory_occurrences 1` |
| 保护对象 | 其余 **34** 个逐字节未变（含 `manifest.json` `F5BCA69C…`/2123 B、`src/model-dispatch-api.js` `097D3A24…`/6033 B） |
| Reviewer 证据 | 未动：`model-003-review.md` `3203C06D…`/24003 B、`model-003-r1-review.md` `24AA8DFD…`/18760 B、`model-003-r2-review.md` `65C939C7…`/12920 B 及两份 r2 probe |

### 改动后的三个文件

| 文件 | R2（Reviewer 记录） | R3 |
|---|---|---|
| `src/client.js` | `4B8D9ED5DE7540F52FC4788EA2BB93AD1DA637CA9C63FCBD5317FE5B7B5C9817` / 176011 B | `4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF` / 182334 B |
| `lib/client.js` | `8F466D6CC9648A71A80C2CA7BA6186D4C043E7B9D774C35DF46BF7052B810826` / 176117 B | `B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B` / 182440 B |
| `test/model-client.test.js` | `80823678FCE5884876057A39D52697B5C57549D1B247C79FB0BD420EFC7E237A` / 44228 B | `8AC4170564B772D81F277C5D038B26B0942841B14D061E0547D14CCA8FCB790C` / 48761 B |

---

## 6. 一处必须向 Reviewer 交代的自曝

R2 的 hashes 产物 `artifacts/model-dispatch-frontend-r2-hashes.json` 在我本轮早期**被误用 R2 的工具重新生成过一次**，
因而一度记录了 R3 当时的树状态，**不再等于 Reviewer 记录的 R2 态**。

处理：`artifacts/model-dispatch-frontend-r3-restore-r2-hashes.mjs` 以 **Reviewer 自己的**
`reports/model-003-r2-review-hashes-utf8.txt`（rows[]: rel/bytes/sha256，37 行）为权威源，
把 R2 hashes 文件的 `after` 块**还原为 Reviewer 记录的 R2 态**；`before` 块仍锚在 R1 态。
还原后校验：`protected_zero_drift: true`，`changed_authorized` 恰为 3 条授权路径，
`src`/`lib`/`test` 三个哈希与 Reviewer 记录**逐字符一致**。

R1/v1 的所有产物、`reports/model-003-review*`、`reports/model-003-r1-review*`、`reports/model-003-r2-review*`
**一律未改写、未覆盖**。

---

## 7. 未做的事（边界）

- **未改后端**：`src/model-dispatch-api.js`、`src/model-dispatch-store.js`、`src/model-dispatch-adapter.js`、`src/p0-api.js`、`src/index.js` 全部未动。
- **未改旧测试**：`test/model-dispatch*.test.js`、`test/p0-client.test.js`、`test/client.test.js`、`test/manager-client.test.js`、`test/console-navigation.test.js` 全部未动。
- **未改 fixture**：`test/fixtures/p0-contract/*` 全部未动。
- **未改** `package.json`、`README.md`、`cordis.patch.yml`、`scripts/build.mjs`、`tasks.json`。
- **未重做** A–F 26 项全矩阵，未跑 Reviewer 的探针，未发起付费探针。
- **未修** R1 遗留的三条非阻断建议之外的任何额外项；本轮只加了指令允许的"清绑定恢复后的失效 notice"。

---

## 8. 请 Reviewer 窄复验的点

1. **M1/M2/M4**：三条路径（prepare 409 / confirm 409 / 绑定变化）之后，**一次点击**「刷新来源并重新准备」即可完成「只读刷新 + 新意图 prepare」，stale 消失、confirm 恢复可用。
2. **M3**：stale 期间 confirm 始终禁用（函数级 `:866` + 渲染级 `:1026`/`:1027` 的 `previewStale` 均保留）。
3. 重新准备**用新的 requestId**，且**不重放**被拒的那次；同 ID 重试仍逐字节复用原体原 id。
4. **请求体不带旧 token**：重新准备的 `expectedTaskVersionToken` 必须是**刷新后**服务端当前的 token。
5. **读失败 ⇒ 不发 prepare**；**身份改变/消失 ⇒ 不发 prepare**，要求重新选择，不悄悄改任务派发。
6. **没有**自动 confirm、自动派发或自动重试；`generation` 代际保护与 `inflight` 同步在途保护仍在。
7. stub 是否真的复刻了 `api:28` / `api:44`；三条恢复测试是否**没有**手工点"读取任务来源"。
8. **真实接缝**：UI 自己产出的 body 喂真实 store+api 的结果（尤其旧 body 仍 409、刷新后 body 被接受、confirm 恰好创建 1 个）。
9. 42 测试 exit 0；34 保护对象逐字节未变；bundle 逐字节复算一致；Reviewer 证据未动。

**请出一份新的 r3 probe 独立复验。复审未通过前不集成、不进 QA。**
