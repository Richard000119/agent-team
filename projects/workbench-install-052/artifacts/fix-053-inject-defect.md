# 修复记录（第二轮）：modelDispatch 路由的 inject 缺陷 → 0.5.3

- 时间：2026-11-23T12:35+08:00
- 触发：界面同时出现
  - `TASK_BINDING_UNAVAILABLE：无法读取绑定与身份来源，模型分派已安全禁用；不会凭猜测构造任务引用。`
  - `DISPATCH_UNAVAILABLE：模型分派服务不可用。`

## 1. 定位证据（harness.log 原文）

```
[2026-11-23T04:27:52.221Z] warn web-server: Error: cannot get property "agents" without inject
    at Object.fetch (.../profiles/web/node_modules/dsh-agent-team/src/index.js)
```

含义：cordis 对**未在 `inject` 中声明的服务**做属性访问会直接抛错。插件的 `inject` 只有
`['connection','workspaceRegistry','sessions','sessionPersistence','subagents']`，
但模型分派路由里写了 `ctx.agents?.get`、`ctx.llm?.resolveCallConfig`、`ctx.sessionController.modelCatalog`、
`ctx.sessionProjections.stateOf` —— 全部是未声明服务，属性访问本身抛异常，被路由的 catch 兜成
`DISPATCH_UNAVAILABLE`。

这是**代码缺陷，不是配置问题**：即使 `modelDispatch.enabled=true`，该路由也必然 503。
此前的 146 个测试全部使用假 ctx（普通对象，不经过 cordis 的 inject 守卫），因此没暴露。

## 2. 修复内容（0.5.3）

| 文件 | 改动 |
|---|---|
| `src/index.js` | 新增 `hostService(ctx,name)`：优先 `ctx.get(name)`（读服务注册表、不受 inject 守卫约束），无 `get` 时回退属性访问；三处调用点改为 `hostService(ctx,'agents'|'llm'|'sessionController'|'sessionProjections')` |
| `src/index.js` | `const version` → `0.5.3` |
| `package.json` | `version` → `0.5.3` |
| `test/host.test.js` | 版本断言由硬编码 `'0.5.1'` 改为读取**已安装** `package.json` 的 version；硬编码在每次版本升级时都会假失败（本次装上 0.5.2 后即触发） |

全量测试：`node --test test/*.test.js` → **146 pass / 0 fail / 0 skip / exit 0**（含 `node --check src/index.js` exit 0）。

## 3. 候选包与安装

| 项 | 值 |
|---|---|
| 包 | `projects/workbench-v07/artifacts/release/r3-v053/dsh-agent-team-0.5.3.tgz` |
| size | 175276 B |
| sha256 | `DC4AFC9285B0BEAF33F7D6BA46F8C0C3DAC87B8A3FDF56BE40EDEE47753B7855` |
| shasum | `3ad93419b48517718c4d9e6a9ec0734c531c72a2` |
| integrity | `sha512-eDthPKT0aIYHs…kAYQEP0teoM2w==` |
| 条目 | 25，全部 `package/` 下 |
| 打包 | `npm.cmd pack --ignore-scripts`，exit 0（prepack 未触发） |

安装：`dsh plugin --profile web add file:…/dsh-agent-team-0.5.3.tgz` exit 0（pnpm 10.34.5）。
落地复核：`node_modules/dsh-agent-team` **25/25 与候选逐文件 sha256 一致**，包内 version = 0.5.3。

## 4. 生效条件与验证顺序

1. **重启 Harness**（加载 0.5.3 + 让 `modelDispatch` 配置生效）；
2. 刷新页面；
3. 进「模型分派」：应先能读出**模型目录**（两条路线），不再出现 `DISPATCH_UNAVAILABLE`；
4. 若仍出现 `TASK_BINDING_UNAVAILABLE`，说明 p0 读取另有失败原因（绑定已存在于 `.agent-team-workbench-p0/p0.sqlite3`，8 任务组 / 33 任务）。该提示目前是**泛化文案**，不显示真实错误码，下一版应改为显示实际 code + 原因。

## 5. 回退

- 插件：安装前落地目录已备份在 `projects/workbench-install-052/artifacts/backup-20261123/`（0.5.1 的 14 文件）；
  或直接 `dsh plugin --profile web add file:…/dsh-agent-team-0.5.2.tgz` 回退到上一版。
- 配置：`cordis.patch.yml.bak-before-modeldispatch-20261123`。
- 基线：删除 `.agent-team-workbench-p0/`。

## 6. 诚实边界

- 本次仍未在真实宿主点火验证「选模型后是否真的按该模型执行」（`hostRequestModel=null`、`supplierExecution=unknown`）。
- 允许清单仍是显式白名单（两个根会话、两个工作区 ID），选择清单外的根会话会得到 `OWNER_REQUIRED`。
- 上述 restart 之后的行为尚未观测，属于待验证项。
