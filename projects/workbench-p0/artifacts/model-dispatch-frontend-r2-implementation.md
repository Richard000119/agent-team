# MODEL-003 R2 — 重新准备入口不可达（单一残余 P2）窄修

- 任务：`MODEL-003`（workbench-p0）
- 轮次：**R2**（承接 R1 独立复审 REJECT/blocked，`reports/model-003-r1-review.md` @2026-11-20T15:16:05）
- 复审人：`7fdf6822-221b-4b67-bf1a-5c89949371f7`（原独立 Reviewer，需出 r2 probe 窄复验 M1/M2/M4/M3）
- 作者会话：`4349ba0a-416d-4885-a57e-8735958388cf`（assignee 标签 `MODEL-003-frontend-worker-session-a69e4ca1`）
- 路线：localhost / MiniMax-M3，**无 fallback**，未切模型，未使用子代理
- 允许改动路径：`plugin/dsh-agent-team/src/client.js`、`plugin/dsh-agent-team/lib/client.js`、`plugin/dsh-agent-team/test/model-client.test.js`（**仅此三条**）

> **证据归属声明**
> 本报告全部测试、哈希与校验结果由**作者本人**执行产出，属**作者自检（self-check）**，**不构成独立复审**。
> R1 与 v1 的独立复审结论（`reports/model-003-review.md`、`reports/model-003-r1-review.md`）及其原始探针**未被改写、未被覆盖**。
> 本轮 R2 的**独立复审尚待**原 Reviewer `7fdf6822-221b-4b67-bf1a-5c89949371f7` 出具新的独立 r2 probe。

---

## 0. R1 复审结论与本轮范围

R1 复审（`reports/model-003-r1-review.md`）裁决 **REJECT**，但明确认定：

> 「R1 六项指定修复（A–F）**全部独立通过**；唯一阻断项是『预览失效后页面要求重新 prepare，但唯一重新准备按钮被禁用』的可达性缺陷。」

R2 范围**仅限该单一残余缺陷**，不扩修非阻断项、不改后端。

---

## 1. 缺陷定位（复审人指出的原始行号）

复审人指出的因果链，逐条核对如下（行号为 R1 交付态）：

| 复审人引用 | 原始内容 | 问题 |
|---|---|---|
| `src/client.js:714` | `canPrepare = ... && !previewStale && !blockedByOperation` | **`canPrepare` 含 `!previewStale`** ⇒ 预览失效后"准备"被禁用 |
| `src/client.js:949` | `disabled: busy \|\| !canPrepare` | 按钮禁用直接继承 `canPrepare` |
| `src/client.js:950` / `:1002` | 「预览已过期，必须重新准备。」/「必须重新准备预览后才能确认。」 | **文案要求重新准备，但唯一入口被禁用** ⇒ 要求与能力矛盾 |
| `src/client.js:842` / `:889` | prepare 侧 409 / confirm 侧 409 → `setPreviewStale(true)` | 两条 409 路径都会进入该态 |
| `src/client.js:775-777` | 绑定变化 → `setPreviewStale(true)` | 第三条进入路径 |

复审人实测：`M1`/`M2`/`M4` 三条 probe 在 `prepare 409` 后 `preparedAfter409=false`。

**复审人提出的最小修（二选一）**：
> 「`canPrepare` 移除 `!previewStale`（confirm 侧保留该门禁），或新增明确的重新准备入口并在成功 `loadSource`/`pickRoute` 后清 stale，使页内可完成重新准备到确认。」

R2 采用**第一条**（`canPrepare` 移除 `!previewStale`），并补齐"重新准备后 stale 必须真正清除"这一必要条件。

---

## 2. 修复内容

### 2.1 `canPrepare` 不再被 stale 阻断（`src/client.js`）

```js
// A stale preview blocks CONFIRM, never PREPARE. When the server reports
// SOURCE_OR_TEMPLATE_CHANGED, or the bound task/root changed, the operator
// must be able to re-prepare in place: the page tells the user to prepare
// again, so the prepare action has to stay reachable. Re-preparing issues a
// FRESH request id (see prepare()), so it is a new prepare intent and never
// a replay of the rejected one. The confirm gate keeps the stale check.
const canPrepare = !!(enabled && active && workspaceId && rootSessionId && taskRef && source?.taskVersionToken && hasSelection && !blockedByOperation)
```

**confirm 侧门禁原样保留**（`src/client.js:866` 与渲染层 `:1026`/`:1027`）：

```js
if (!retry && !(preview && ack && !previewStale)) return          // confirm 函数内
disabled: busy || !preview || previewStale || !ack || !!pending   // 确认按钮
```

⇒ **stale 期间确认始终禁用**（复审人要求的门禁语义未放宽）。

### 2.2 重新准备成功后，stale 必须真正清除（`src/client.js`）

仅移除 `!previewStale` 并不足以让页面恢复：绑定校验 effect **只会置位、从不复位** stale，因此一次 stale 会永久粘住。R2 增加复位路径，并区分两类 stale 来源：

```js
// Marks a stale flag that came from the SERVER (SOURCE_OR_TEMPLATE_CHANGED).
// Only a successful prepare clears such a flag; the binding check never does.
const staleFromServer = useRef(false)
```

绑定校验 effect（仅在**身份不匹配**时置位；身份重新匹配且该 stale **非**服务端来源时复位）：

```js
if (!currentMatchesSent || !echoMatches || !sameRoot) {
  setPreviewStale(true); setAck(false)
  setNotice('绑定已变化（任务或根会话），请重新 prepare；旧预览已失效。')
} else if (previewStale && !staleFromServer.current) {
  // 重新准备后的预览与当前身份再次一致 ⇒ 复位。
  // 服务端来源的 stale（SOURCE_OR_TEMPLATE_CHANGED）**不在此复位**：
  // 只有一次成功的 prepare 才能清除它。
  setPreviewStale(false); setAck(false)
}
```

来源标记的写入点：

| 位置 | 行为 |
|---|---|
| prepare 成功 | `staleFromServer.current = false`；`setPreviewStale(false)` |
| prepare 409 `SOURCE_OR_TEMPLATE_CHANGED` | `staleFromServer.current = true`；`setPreviewStale(true)`；`setPreview(null)` |
| confirm 409 `SOURCE_OR_TEMPLATE_CHANGED` | `staleFromServer.current = true`；`setPreviewStale(true)` |
| `pickRoute`（换模型） | `staleFromServer.current = false`；`setPreviewStale(false)` |
| 换任务组 / 换任务 | `staleFromServer.current = false`；`setPreviewStale(false)` |

> **为什么服务端来源的 stale 不能由绑定校验复位**：绑定校验只能证明"预览与当前身份一致"，不能证明"服务端来源未变"。409 恰恰是服务端在说"来源/模板变了"。若绑定校验能复位它，服务端 409 的语义会被悄悄抹掉。因此**只有一次成功的 prepare** 能清除服务端来源的 stale。

### 2.3 文案与可达动作一致（复审人 §5.2.3 要求）

| 位置 | R1 | R2 |
|---|---|---|
| 按钮标签 | `准备冻结预览` | stale 时为 **`重新准备冻结预览`**，其余为 `准备冻结预览` |
| 原因说明（`:956`） | 「预览已过期，必须重新准备。」 | 「预览已过期，必须重新准备；点击『重新准备冻结预览』即可在本页重新冻结（新请求标识，不复用被拒绝的那次）。」 |
| 过期横幅（`:1008`） | 「必须重新准备预览后才能确认。」 | 「…请在上方点击『重新准备冻结预览』，确认按钮在重新准备成功前保持禁用。」 |

### 2.4 换任务组 / 换任务时清除 stale（复审人 §5.2.2 指出 `loadSource` 与切换不清 stale）

换任务组 / 换任务会把 `preview` 置空，此时**不存在任何预览**，继续显示"预览已过期"属于文案强于实现。R2 在这两个 onChange 中一并 `setPreviewStale(false)` 并清除 `staleFromServer`。

---

## 3. 重新准备的语义（不重放被拒的那次）

- `prepare(false)` 走**新意图**分支：`requestId: uuid()`，即**每次首次使用独立 UUID**。
- 重试分支 `prepare(true)` 仍然**逐字节复用**原请求体与原 `requestId`（供结果未知时同 ID 重试）。R2 未触碰该语义。
- ⇒ 重新准备**不会**重放被服务端 409 拒绝的那次请求（新 id + 新体），也**不会**在结果未知时伪造同意图。

**未改动**：后端任何文件；`prepare`/`confirm` 请求体键集合（prepare 7 键、confirm 5 键、taskRef 7 键）；confirm 独立 id 语义；显式继承限制（不发送 `inherit`）；localStorage 边界；句柄持久化与主体分区；代际与 in-flight 守卫。

---

## 4. 新增回归测试（4 条，仅加不改）

全部位于 `plugin/dsh-agent-team/test/model-client.test.js` 末尾，**未删除任何既有断言**。

| 测试 | 覆盖 | 断言要点 |
|---|---|---|
| **R2-A** | prepare 侧 409 | 首次 prepare 409 → 「预览已过期」已述 → **确认禁用**且 confirmCalls=0 → **「重新准备冻结预览」可点** → prepareCalls=2 → stale 文案消失 → 勾选后确认成功（confirmCalls=1） |
| **R2-B** | confirm 侧 409 | 首次 confirm 409 → stale 已述 → **确认仍禁用**（confirmCalls 保持 1）→ **重新准备可点** → prepareCalls=2 → stale 消失 → 再次确认成功（confirmCalls=2） |
| **R2-C** | 绑定变化 | 重读后任务 generation 变化 → 「绑定已变化」已述 → **确认禁用**（confirmCalls=0）→ **重新准备可点** → prepareCalls=2 → stale 消失 → 确认成功 |
| **R2-D** | 重新准备的 id 语义 | 两次 prepare 的 `requestId` **不相等** ⇒ 重新准备是新意图，不是被拒请求的重放 |

测试脚手架仅做**一处最小扩展**：把 `prepareMode`/`confirmMode` 从常量改为**可变**，并暴露 `setPrepareMode`/`setConfirmMode`，以便模拟"首次 409、随后成功"。其余脚手架逻辑与既有断言未动。

---

## 5. 验证结果

### 5.1 构建（**本轮一次**）

```
node scripts/build.mjs   →  Built dsh-agent-team client   (exit 0)
```

`lib/client.js` 与源变换**逐字节相等**（`bundle_matches_source_transform: true`）。

### 5.2 五个客户端测试（作者亲跑）

```
command: node --test test/model-client.test.js test/client.test.js test/p0-client.test.js test/manager-client.test.js test/console-navigation.test.js
tests 40 | pass 40 | fail 0 | skipped 0
exit_code=0
```

R1 的 36 项全部仍通过；新增 4 项 R2 全部通过（详见 `artifacts/model-dispatch-frontend-r2-tests-utf8.txt`）。

### 5.3 受保护文件零漂移（锚点＝复审人独立复算过的 R1 交付态）

```
files_checked: 37
protected_drift_count: 0
lib_equals_expected: true
verdict: NO_PROTECTED_DRIFT
```

仅 3 条允许路径变化：

| 文件 | R1（复审人独立复算） | R2（作者复算） |
|---|---|---|
| `src/client.js` | `F9E81B284989842CDBEA73A77976BA9F6EEC5503F6B2490DA86AF7219D09A98D` | `4B8D9ED5DE7540F52FC4788EA2BB93AD1DA637CA9C63FCBD5317FE5B7B5C9817` |
| `lib/client.js` | `407F653CEB2B57EF0F2D393E145FFB165F7FDA4166FC88D84AFF474650D1EBBA` | `8F466D6CC9648A71A80C2CA7BA6186D4C043E7B9D774C35DF46BF7052B810826` |
| `test/model-client.test.js` | `B52BDF59161B6967E3B059E28448CDF3934F188AEBC9FA53036D195D3C7BD0FA` | `80823678FCE5884876057A39D52697B5C57549D1B247C79FB0BD420EFC7E237A` |

其余 **34 个受保护文件哈希逐字节未变**（含 `src/index.js`、`src/model-dispatch-{adapter,store,api}.js`、`src/p0-api.js`、全部既有测试、`src/*.py`、`test/fixtures/p0-contract/manifest.json`（`F5BCA69C…` / 2123 B 不变）、5 个 JSON、`package.json`、`README.md`、`cordis.patch.yml`、`scripts/build.mjs`、`tasks.json`、复审人的 v1/R1 报告与探针、v1/R1 产物）。

### 5.4 复审人证据未被改写（当前哈希）

| 文件 | sha256 | 字节 |
|---|---|---|
| `reports/model-003-review.md` | `3203C06DE4FC341A4E81A48E51BFB6467DF8E2A880379A62E1BD92D8BF41C104` | 24003 |
| `reports/model-003-review-probe-contract.mjs` | `7744C9B3F69BB5FBA75BF798DD980063FC6F169B51D6D7BD5D8B0F9BE74277B2` | 16194 |
| `reports/model-003-review-probe-ui.mjs` | `BBE420BEB0D0501F54E8074469899539847EDF246FD42CC70C387BBCFE304ACB` | 23331 |
| `reports/model-003-r1-review.md` | `24AA8DFD999FA7D6DE4C7CEFCBC46DD23E323B4A6CDA43B0B005037F5AA42423` | 18760 |
| `reports/model-003-r1-review-probe-contract.mjs` | `6380DEF685032D56A0EC17EE2C88C433409892540F19D803FA2B6AA870E4011F` | 14416 |
| `reports/model-003-r1-review-probe-ui.mjs` | `642F676ACCD8A7F66B55BC1071782157D1395C816482B4F33336352225B90907` | 27151 |

`model-003-review.md` 的哈希与复审人 R1 报告 §3.1 记录的 `3203C06D…` 一致 ⇒ v1 证据未动。

---

## 6. 复审人提出的**非阻断**建议（本轮**未**实施，按指令不扩修）

复审人列为非阻断、本轮明确不修：

| 项 | 复审人描述 | R2 处置 |
|---|---|---|
| N-a | accepted 后确认按钮仍可用（`:1021` 未含 `blockedByOperation`），服务端幂等零二次创建，建议禁用 | **未修**（非阻断，按指令不扩修） |
| N-b | 自动回退任务时横幅消失但记录保留（N1） | **未修**（非阻断） |
| N-c | 横幅称不允许换工作区而页头选择器只受 `busy`（`:1357`），文案强于实现 | **未修**（非阻断） |

---

## 7. 证据诚实性声明

| 项 | 状态 |
|---|---|
| `implementationReviewPassed` | **pending**（本轮仍为候选实现，待独立复审） |
| `runtimeDispatchAccepted` | **未运行**（无真实 Host、无真实成员创建、无真实目录） |
| 真实 owner 证据 | **未知** |
| 真实 GUI 证据 | **未知** |
| 真实 child 请求证据 | **未知** |
| `hostRequestModel` | **null** |
| `verificationStatus` | **unavailable** |
| `supplierExecution` | **unknown** |
| 付费探针 | **未使用** |
| 本轮测试/哈希/校验 | **作者自检**，非独立复审 |
| 本轮独立复审 | **待办**：`7fdf6822-221b-4b67-bf1a-5c89949371f7` 的新 r2 probe |

**没有**声称：已生效、verified、已证明、已接收即代表供应商按该模型执行。

---

## 8. 窄复验请求（给 `7fdf6822-221b-4b67-bf1a-5c89949371f7`）

本轮只改了一处行为（重新准备的可达性）与其文案/复位逻辑。请窄复验：

1. **M1/M2/M4**：prepare 409、confirm 409、绑定变化三条路径之后，**「重新准备」可达**（`preparedAfter*` 应为 true），且重新准备成功后 stale 消失、**确认恢复可用**。
2. **M3**：stale 期间**确认始终禁用**（`confirmCalls` 不增加）。
3. 重新准备使用**新 requestId**，不重放被拒请求（R2-D 已覆盖，请复核）。
4. 服务端来源的 stale（`SOURCE_OR_TEMPLATE_CHANGED`）**不会**被绑定校验悄悄复位——只有成功 prepare 能清除它。
5. 40 项客户端测试 exit 0；37 对象中 **34 保护不变**；bundle 逐字节复算一致。

> 注：复审人 R1 已指出，作者 R1 的 `-r1-reviewer-probe-*` 副本系**作者复制其脚本自跑**，不构成独立证据；R1 复审结论只取复审人自己的实跑。本轮 R2 **未复制、未运行**复审人的任何探针，R2 证据全部来自作者自建的测试与哈希工具。

---

## 9. 产物清单（R2 新前缀；R1 与 v1 产物均保留未改）

| 产物 | 内容 |
|---|---|
| `artifacts/model-dispatch-frontend-r2-implementation.md` | 本报告 |
| `artifacts/model-dispatch-frontend-r2-hashes.json` | 37 文件哈希 + 零漂移 + bundle 一致性（锚点＝复审人独立复算的 R1 态） |
| `artifacts/model-dispatch-frontend-r2-hashes.mjs` | 哈希产物生成器（作者自建） |
| `artifacts/model-dispatch-frontend-r2-drift-check.mjs` | 漂移校验 + 复审人证据当前哈希（只读） |
| `artifacts/model-dispatch-frontend-r2-tests-utf8.txt` | 五客户端测试矩阵原始输出（40/40，exit 0） |

**未新增/未覆盖**：`reports/model-003-review*`、`reports/model-003-r1-review*`、`artifacts/model-dispatch-frontend-r1-*`、`artifacts/model-dispatch-frontend-*`（v1 产物）——全部保持原样。
