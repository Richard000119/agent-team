# 修复记录（第三轮）：inject 缺陷扩散到适配器 → 0.5.5

- 时间：2026-11-23T12:45+08:00
- 背景：0.5.3 只修了 `src/index.js` 的 `ctx.agents` 访问；重启后仍报 `DISPATCH_UNAVAILABLE`。

## 1. 第二轮根因：`model-dispatch-adapter.js` 里还有同类直接访问

`createHostReadAuth` 与 `createHostDispatchContext` 使用了
`ctx.agents` / `ctx.workspaceRegistry` / `ctx.subagents` / `ctx.sessionProjections` 的**属性访问**。
其中 `agents` 与 `sessionProjections` 均未在 `inject` 中声明 → 读取守卫直接抛错 → 被兜成
`OWNER_REQUIRED`（403），前端再退化为 `DISPATCH_UNAVAILABLE`。

**这解释了为什么 0.5.3 修复后现象不变**：请求在更早的鉴权阶段就被 inject 守卫打断了。

## 2. 修复（0.5.5）

| 文件 | 改动 |
|---|---|
| `src/model-dispatch-adapter.js` | 新增 `service(ctx,name)`（优先 `ctx.get`，回退属性），把读守卫与派发上下文里的 6 处直接访问全部替换 |
| `src/client.js` | 结束"泛化文案"：`readFailed` 时显示**真实错误码与消息**（`${readError.code}：${readError.message}`），不再一律显示 `TASK_BINDING_UNAVAILABLE` |
| `src/index.js` | 版本 → 0.5.5 |
| `package.json` | 版本 → 0.5.5 |
| `test/host-route-guard.test.js`（新增） | **复现 cordis inject 守卫**的宿主模拟：未声明服务属性访问抛错、只能经 `ctx.get` 取；驱动真实 `apply()` 与真实 p0 Python 存储，断言 catalog=200、允许清单外的根会话=403、p0-read 返回已登记绑定 |

## 3. 自测结果（针对已安装的 0.5.5，不是工作树）

用 `DSH_PROFILE_DIR` 指向安装目录运行，测试导入的是**已安装源码**：

```
✔ undeclared service access throws exactly like cordis (harness sanity)
✔ model-dispatch catalog answers 200 through the inject guard
✔ model-dispatch keeps the explicit owner gate
✔ p0-read reaches the real store and reports the registered binding
tests 4 / pass 4 / fail 0
```

全量：`node --test test/*.test.js` → **150 pass / 0 fail / 0 skip / exit 0**
（146 既有 + 4 新增；`WORKBENCH_WORKSPACE_ID` 提供绑定工作区 ID 时 p0 用例才执行，否则跳过。）

## 4. 候选包与安装

| 项 | 值 |
|---|---|
| 包 | `projects/workbench-v07/artifacts/release/r3-v055/dsh-agent-team-0.5.5.tgz` |
| size | 175623 B |
| sha256 | `7AD21BE2274E0239F7974CECEB3C3E820F5B1C4AFB93B81827029B3052B1ABE5` |
| integrity | `sha512-QDCU2MsQ7fXDh…ZGKN+xIcShPmw==` |
| 条目 | 25 |
| 安装 | `dsh plugin --profile web add` exit 0；落地 25 文件，version 0.5.5，`readError` 渲染与适配器 `service()` 均已在安装副本中确认 |

## 5. 生效与验证

- 需**重启 Harness** 让 0.5.5 与 `modelDispatch` 配置一起生效；
- 重启后「模型分派」预期：能读出两条路线（`localhost/MiniMax-M3`、`qwen-token-plan-cn/deepseek-v4.1-flash`）；
- 若仍有问题，界面会显示**真实错误码**（例如 `DISPATCH_DISABLED` 表示配置未合并、`OWNER_REQUIRED` 表示根会话不在白名单），不再是泛化文案。

## 6. 仍未验证（诚实边界）

- 真实 GUI 内的模型目录/分派链路未由我实测（需要重启后的界面操作）。
- 模型"是否真的按所选模型执行"仍为 `hostRequestModel=null` / `supplierExecution=unknown`。
- 允许清单仍是显式白名单（两个根会话、两个工作区）。
