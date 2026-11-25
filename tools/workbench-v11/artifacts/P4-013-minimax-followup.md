# P4-013 — MiniMax-M3 迁移收尾：AbortSignal 透传修复 + p0 fixture 同步

日期：2026-11-25
基线提交：`25b16a8`（D-13 已关闭）
本次提交：`c6a54cd`

---

## 0. 范围与授权边界

本轮处理引用会话「MiniMax-M3迁移验收与修复完善」裁定的**两项收尾**：

1. `model-dispatch` 的 `AbortSignal` 透传缺陷；
2. `p0-api.test.js` 的 `broken-group` fixture 未同步 D-13 扫描契约。

本轮**未**执行：

- 未部署插件（源码改动，实装包保持原样）；
- 未重启宿主；
- 未发起任何真实模型分派；
- 未消耗模型调用额度（D-3 的 1 次额度仍然完整）；
- 未修改 `MAPPING_SCHEMA_VERSION` 或 `project-identity.js`；
- 未触碰 `projects/**` 账本。

---

## 1. 缺陷根因（实测，非源码推断）

宿主 `startActivation` **无条件**消费 `signal`。证据来自从 `app.asar` 只读提取的
`@deepseek-ai/dsh-subagent/lib/index.js`：

```
L3036  async startActivation(spec) {
L3042      signal: spec.signal                            <- 原样透传
L3047      return provider.prepareContinuable === void 0 ? manager.startExternal(spec) : manager.startLocal(spec);
        }
L1674    inputs.signal.throwIfAborted();                 <- materialize()，无条件
L1767    inputs.signal.throwIfAborted();                 <- materializeTracked()，无条件
```

插件侧：`model-dispatch-adapter.js:29` **已经**接受并转发 `signal`；
缺陷在 `model-dispatch-api.js:52` 调用 `adapter.dispatch(...)` 时**没有传 `signal` 键**，
于是 `spec.signal === undefined`，`undefined.throwIfAborted()` 抛 `TypeError`，
**在真实子会话创建之前**失败；随后落入 `catch` 被吞掉，账本留下 `unknown`。

### 1.1 行为测量

`tools/workbench-v11/reports/P4-013-signal-defect-proof.mjs`（只读复现宿主调用形状）：

```
=== host call shape with NO signal (current plugin behaviour) ===
  RESULT: THREW TypeError: Cannot read properties of undefined (reading 'throwIfAborted')
  => the child session is NEVER created; the failure happens before
     any model call, which is consistent with "accepted but never ran".

=== host call shape WITH a real AbortSignal ===
  RESULT: materialized successfully  <-- the fixed shape works

=== with an ALREADY-ABORTED signal (the semantic that matters) ===
  RESULT: threw Error  <-- correct: cancellation honoured before creation
```

**这与 D-3「已接收但未执行」的表象一致**：失败发生在任何模型调用之前，
因此不消耗额度。

### 1.2 结论边界（不可越界表述）

- ✅ 已证明：缺 `signal` 时宿主调用必然抛 `TypeError`，且发生在子会话创建之前。
- ✅ 已证明：传入真实 `AbortSignal` 后宿主调用形状可正常materialize。
- ❌ **未**证明：本次修复后真实模型分派能够成功跑完一轮。
  那需要一次真实模型调用，**本轮未执行**（D-3 的 1 次额度仍完整，等待用户授权）。
- ❌ **未**证明：修复已部署到实装插件。**本轮源码级修复，未部署。**

---

## 2. 修复内容

### 2.1 `plugin/dsh-agent-team/src/model-dispatch-api.js`

```diff
-export function createModelDispatchApi({...,dispatchTimeoutMs=30000}) {
+export function createModelDispatchApi({...,dispatchTimeoutMs=30000,signal=null}) {
```

```diff
- adapter.dispatch({parent,cwd,prompt,selection,childId,maxDepth})
+ adapter.dispatch({parent,cwd,prompt,selection,childId,maxDepth,signal})
```

### 2.2 `plugin/dsh-agent-team/src/index.js`

```diff
+ const dispatchAbort=new AbortController()
+ request.signal?.addEventListener('abort',()=>dispatchAbort.abort(request.signal.reason),{once:true})
```

```diff
- createModelDispatchApi({...,resolveDispatchPrompt:...})
+ createModelDispatchApi({...,resolveDispatchPrompt:...,signal:dispatchAbort.signal})
```

客户端断开时中止待决激活；宿主 `materialize()` 在创建会话前就会观察到取消。

### 2.3 `plugin/dsh-agent-team/test/p0-api.test.js`（fixture）

D-13 后，没有 `project.json` 的目录**不是** legacy project，会被跳过（`p0-read.py:84`）。
旧 fixture 造的是**空目录**并期待 `partial===true`，故失败。

修正为构造**真正的损坏项目**：带 `project.json` + 损坏的 `tasks.json`，
使六文件检查通过、随后的账本读取失败——这才是该用例原本要测的东西。

**没有回滚 D-13。**

---

## 3. 验证证据

### 3.1 全量插件 JS 套件

```
TEAM_TEST_PYTHON=<DSH bundled Python> node --test test/*.test.js

ℹ tests 381
ℹ pass 380
ℹ fail 0
ℹ skipped 1
```

（引用会话预期 377 passed；本次为 380，因为新增了 signal 用例 3 项。）

### 3.2 固定验收套件

```
node test/run-suite.mjs
ℹ tests 91
ℹ pass 91
ℹ fail 0
```

### 3.3 Python 回归（连续三轮）

```
Ran 37 tests ... OK
Ran 37 tests ... OK
Ran 37 tests ... OK
```

### 3.4 变异测试（证明守门是承重的）

| 套件 | 变异体 | 结果 |
|---|---|---|
| signal | M1 API 不再向 adapter 转发 `signal` | **KILLED** |
| signal | M2 API 不再接受 `signal` | **KILLED** |
| p0 fixture | M1 去掉 manifest → 目录被跳过 | **KILLED** |
| p0 fixture | M2 去掉损坏账本 → 项目完好 | **KILLED** |
| p0 fixture | M3 退回旧的空目录 fixture | **KILLED** |
| D-13 | M1–M5（原 5 个） | **全部 KILLED**（在隔离副本中执行） |

> M3 独立确认：旧 fixture 在 D-13 契约下**必然失败**，
> 这反向验证了「fixture 未同步」而非「生产回归」的诊断。

### 3.5 行尾纪律

全部改动文件 `git ls-files --eol` = `i/lf  w/lf  attr/-text`，提交后 blob 复验仍为 LF。

---

## 4. 提交与推送

| 项 | 值 |
|---|---|
| 提交 | `c6a54cde28e75c8f4029995b49350fb044d4fa5a` |
| 父提交 | `25b16a824dc5b4b31f58870c195f0dbe64bbc9f6` |
| 变更 | 10 files, 687 insertions / 4 deletions |
| 源文件净差异 | 3 个已跟踪文件 14 insertions / 4 deletions |
| 远端 `origin/main` | **仍为 `25b16a8`——推送未成功** |

### 4.1 推送失败（外部原因，非代码问题）

```
fatal: unable to access 'https://github.com/Richard000119/agent-team.git/':
Failed to connect to github.com port 443 after 21056 ms
```

排查：

```
DNS  github.com -> 57.155.223.240      （解析正常）
TCP  443 TcpTestSucceeded = False        （连接被拒）
curl -I https://github.com                （无响应）
```

已尝试 5 次 push（含 `http.version=HTTP/1.1` + 加大 `postBuffer` 的既有绕行方案），
全部因 443 不通失败。`git fsck` 无任何损坏报告，提交本身完整。

**这是 GitHub 侧的瞬时/持续网络中断，与本次改动无关。**
网络恢复后需执行：`git push origin main`，并用 `git ls-remote origin main` 复核。

---

## 5. 验收裁定

| 项 | 裁定 | 依据 |
|---|---|---|
| AbortSignal 缺陷已定位 | ✅ 通过 | 宿主源码取证 + 行为复现 |
| AbortSignal 修复已实施 | ✅ 通过 | 源码改动，变异测试证明承重 |
| p0 fixture 已同步 D-13 契约 | ✅ 通过 | 变异体 M3 反向确认旧 fixture 失效 |
| 全量 JS 套件全绿 | ✅ 通过 | 380/0/1 |
| 固定验收套件 | ✅ 通过 | 91/91 |
| Python 回归 | ✅ 通过 | 三轮 37/37 |
| 行尾纪律 | ✅ 通过 | `i/lf w/lf` |
| 提交 | ✅ 已提交 | `c6a54cd` |
| 推送 | ❌ **未完成** | GitHub 443 不通 |
| 实装部署 | ❌ **未执行** | 未授权 |
| 真实模型分派闭环 | ❌ **未验证** | 需 1 次额度，等待授权 |

---

## 6. 下一步

1. **网络恢复后推送** `c6a54cd`（命令：`git push origin main`，复核 `git ls-remote origin main`）。
2. **如需让修复在 GUI 生效**：部署插件。`model-dispatch` 为解释型 JS，
   与 L-12 的静态 ESM 不同，**通常不需要重启宿主**；但部署动作需用户授权。
3. **如需闭合 D-3 模型执行闭环**：需要 1 次真实模型调用额度（当前仍完整）。
   建议先做**不消耗额度的宿主侧零模型调用探针**（直接调用
   `ctx.subagents.startActivation` 并观察 signal 行为），再决定是否花费额度。
4. **跨工作区通信开发**：基线现已稳定（91/91 + 380/0/1 + 三轮 37/37），
   可以按既定的「总指挥 ↔ 项目指挥」双向通信设计开始实施。
   该功能应独立于 `model-dispatch`，直接复用普通主会话的 `sessionController.prompt`。

---

## 7. 证据清单

| 文件 | 作用 |
|---|---|
| `plugin/dsh-agent-team/src/model-dispatch-api.js` | 接受并转发 `signal` |
| `plugin/dsh-agent-team/src/index.js` | 每请求 `AbortController`，客户端断开即取消 |
| `plugin/dsh-agent-team/test/p0-api.test.js` | fixture 同步 D-13 项目边界 |
| `plugin/dsh-agent-team/test/model-dispatch-signal.test.js` | signal 透传与取消语义（3 例） |
| `plugin/dsh-agent-team/test/mutation-signal-check.mjs` | M1/M2 变异检查 |
| `plugin/dsh-agent-team/test/mutation-p0-fixture-check.mjs` | M1/M2/M3 变异检查 |
| `tools/workbench-v11/reports/P4-013-signal-defect-proof.mjs` | 宿主 signal 契约行为复现 |
| `tests/apply_signal_fix.py` | API 侧改动的字节级施加器（拒绝半应用） |
| `tests/apply_signal_fix_index.py` | index.js 侧改动的字节级施加器 |
| `tests/apply_p0_fixture_fix.py` | fixture 改动的字节级施加器 |
