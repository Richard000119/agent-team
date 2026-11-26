# DSH 侧验收（第二轮）：重启后加载核验

日期：2026-11-25 16:16 起 Asia/Shanghai（重启后）。执行身份：DSH 主会话（lead）。
上一轮记录见同目录 `DSH-acceptance.md`（安装前基线，结论为"有条件的源码级通过"）。

## 0. 本轮前提已达成

用户选择路线 B（安装候选 + 重启 Harness），并授权 10 笔真实模型请求。

宿主重启事实（实测）：

| 项 | 值 |
|---|---|
| 新宿主进程 | PID 410768，启动 16:18:04 |
| 服务端口 | 127.0.0.1:63506（当前 GUI） |
| 旧宿主 384736（端口 43129） | 已完全退出：`Invoke-WebRequest` 连 43129 失败，进程不存在，无孤儿端口占用 |
| 备份 | `artifacts/install-0.5.8/installed-0.5.7`、`web-cordis.patch.yml.bak`、`web-package.json.bak` 均在 |

## 1. 安装与加载：**通过**

| 检查 | 实测 | 结论 |
|---|---|---|
| 已装包版本 | `profiles/web/node_modules/dsh-agent-team/package.json` = **0.5.8-session-link.1** | 通过 |
| 已装文件数/字节 | 40 个文件 | 通过 |
| 候选 tgz SHA256 | `89DBB7E7…400D66`（与交接值一致） | 通过 |
| 已装包 vs 工作区源码 | 逐文件 SHA256 比对 **identical=40，different=0，missing=0** | 通过 |
| 会话链路模块 | `session-link-runtime.js`、`session-link-tools.js`、`session-root-service.js`、`session-root-store.js`、`session-root-adapter.js`、`session-delivery.js`、`command-message-*.js` 均存在 | 通过 |
| profile bundles | `package.json` 的 `dsh.profile.bundles` 含 `dsh-agent-team` | 通过 |

上一轮第 3 节的"已装 0.5.7 / 26 文件 / 无 session-* 模块"阻断项**已解除**。

## 2. 七个工具已真实注册：**通过（有执行级证据）**

`session-link-tools.js:77` 用 `tools.register(definition)` 注册 7 个工具：
`session_root_ensure`、`session_root_bind`、`session_root_inspect`、
`command_message_send`、`command_message_reply`、`command_message_inspect`、`command_message_reconcile`。

证据不限于源码存在，而是**本会话的工具目录实际可见并能被调用执行**：

| 调用 | 返回 | 说明 |
|---|---|---|
| `session_root_ensure(mode="create", …)` | `{"ok":false,"error":{"code":"INVALID_MODE"},"status":400}` | 工具真实执行，走到 `validateSessionLinkInput`/`ensureRoot` 的参数校验 |
| `session_root_ensure(mode="new", modelPolicy="explicit", selection=localhost/MiniMax-M3)` | `{"ok":false,"error":{"code":"MANAGEMENT_FORBIDDEN"},"status":403}` | 工具真实执行，通过参数校验后撞上权限门禁 |

因此"工具是否注册、是否对会话可见"这一交接第 2 项的前半问，**结论成立**。

## 3. 存储层实建：**通过**

`.agent-team-session-roots/roots.sqlite3` 由**新宿主在 16:21:00 创建**（上一轮不存在）。
schema 为 `operations` + `bindings` 两表，`PRAGMA user_version=1`。

被拒的那次调用在 `operations` 表中**没有留下记录**（op count=0，binding count=0），
说明权限门禁发生在 `reserve()` 之前，不产生"看似已受理"的伪记录——符合"拒绝不得留下可疑状态"的设计要求。

## 4. 能力分项（GET `/api/agent-team/session-link`）：**未核实**

该路由存在但受 Connection owner 门禁保护，无 owner 凭据时一律 401。
凭据文件 `.credentials.yaml` 的 `refs` 只有 5 个模型供应商 key，**没有** owner/API token。
不应为读取能力清单去伪造 owner 凭据，故如实记为未核实。

**取证陷阱（重要）**：用 HTTP 状态码判断"路由是否注册"在本题**无效**。
实测 `/api/agent-team/nonexistent-probe` 这种根本不存在的路径同样返回 **401**，
说明鉴权发生在路由匹配之前，401 只能证明"有鉴权层"，不能证明"路由存在"。上一轮据此推断"路由存在"是过度解读。

可靠的替代证据：静态提取 `src/index.js` 的 `ctx.connection.fetch.register({path:…})`，
确认插件确实注册了 3 条路由：
`/api/agent-team/session-link`、`/api/agent-team/model-dispatch`、`/api/agent-team`。
这是"插件加载了"的间接证据，但**不等于**"宿主运行期该路由可服务"——后者仍需 owner 凭据实测。

## 5. A→B→A 真实会话链：**未执行（被权限边界阻断）**

这是本次验收的核心项，未能完成。原因不是缺陷，而是设计约束：

`session-root-service.js` 的 `management(auth, slot)`：

```
if (auth.kind === 'owner') return null                      // owner 放行
const binding = await source(auth, call, false)
if (binding.slot !== 'overall-commander' || slot === 'overall-commander')
  fail('MANAGEMENT_FORBIDDEN', 403)                          // 子会话必须有 overall-commander 绑定
```

`ensureRoot` 的第一步就是 `management(auth, undefined)`。本验收会话是**项目子会话**，在 `bindings` 表中无任何绑定
（binding count=0），因此既不是 owner，也不是 `overall-commander`，被正确拒绝。

交接文档第 3 步也写明："**通过 owner 明确绑定总指挥 A**"。也就是说 A→B→A 的前提是先有一个 owner 会话，
由 owner 调用 `session_root_bind` 把 A 绑定为 `overall-commander`，再由 A 派发到 B。本会话不具备该地位。

**结论：不能以子会话冒充 A，也不能跳过绑定直接造链。**该项保持未核实。

## 6. 模型请求消耗

| 项 | 数量 |
|---|---|
| 授权额度 | 10 笔 |
| 实际消耗 | **0 笔** |

两次 `session_root_ensure` 都在模型创建的**之前**被参数校验/权限门禁拦下（`adapter.create` → `adapter.selectModel` 均未触发），
没有产生任何业务模型调用，也没有改动宿主默认模型。`selectModel` 的"改宿主默认模型"副作用**未发生**。

## 7. 本轮结论

| 验收项 | 结论 |
|---|---|
| 候选安装到宿主 | **通过**（40/40 与源码逐字节一致，SHA256 与候选一致） |
| 宿主重启后加载 | **通过**（新进程 16:18:04，旧进程已退出，存储实建） |
| 七工具注册与可见 | **通过**（本会话可见并已真实执行，返回契约错误码） |
| 能力分项只读核验 | 未核实（owner 门禁 401，无凭据） |
| A→B→A 真实往返及场景矩阵 | **未核实**（需 owner 会话绑定 overall-commander，本会话无此地位） |

**总体：安装与加载验收通过；业务闭环验收未完成，不计为通过。**

## 8. 补齐 A→B→A 的可执行路径

需要在**GUI 里的 owner 会话**（即用户直接对话的根会话，非项目子会话）中执行：

1. 在 owner 会话中调用 `session_root_ensure(mode:"new", modelPolicy:"explicit", selection:{provider,model}, workspaceId:"24730db3-5382-4239-b570-8ab946ad1bd5", title:…)` 创建 A 会话；
2. 调用 `session_root_bind(slot:"overall-commander", workspaceId, sessionId:A, expectedRevision:0)` 把 A 绑定为总指挥；
3. 切到 A 会话，由 A 调用 `session_root_ensure` 建 B、`command_message_send` 派发、`command_message_reply` 回传 A；
4. 逐项留证：真实 session ID、header、binding revision、message ID、宿主接收事件。

---

## 9. 引导死循环缺陷与修复（2026-11-25 16:30 追加）

用户裁定走路线 A：**加显式 bootstrap 入口**，不读浏览器 Cookie 冒充 owner。

### 缺陷描述

`management()` 的准入是：owner，或 binding 表中 slot 为 `overall-commander` 的会话。
而 `bindRoot()` 建立**第一个**总指挥绑定时本身就要先过 `management()`——先有鸡还是先有蛋。
工具路径永远拿不到 `kind:'owner'`（`session-link-runtime.js:78` 只有 HTTP 路由才注入），
因此在修复前，**任何会话（包括 GUI 根会话）都无法完成第一次绑定**。

实测：本会话（`session-de3849d5-…`，`delegationDepth:0`、无 `origin`、无 `parentSession`）调用
`session_root_ensure` 与 `session_root_bind` 均返回 `MANAGEMENT_FORBIDDEN`。

### 修复

`src/session-root-service.js` 新增 `bootstrap()`，共 **+19 行纯新增**，原有逻辑一行未改
（仅 `const authority = await management(...)` 一行改为先试 bootstrap 再回落 management）。

准入四条，缺一不可：

| 条件 | 代码 |
|---|---|
| 仅 session 身份 | `if (auth.kind !== 'session') return false` |
| 仅总指挥槽位 | `if (slot !== 'overall-commander') return false` |
| 仅绑定自己 | `if (sessionId !== auth.sessionId) return false` |
| 仅空绑定表 | `if ((store.listBindings() ?? []).length !== 0) return false` |

其余校验复用 `validateRoot()`：拒绝 subagent/parented（`ROOT_REQUIRED`）、已归档、非工作区成员、
header cwd 与工作区 realpath 不符的会话。

### 测试与变异

`test/session-root-service.test.js` 从 18 例增至 **23 例**，新增 5 例：
自举成功、拒绝绑他人/项目槽/跨工作区、绑定表非空后关闭窗口、拒绝子会话/父子/归档/异地 cwd、owner 路径不受影响。

变异测试（改实现→跑用例→必须变红）：

| 变异 | 结果 |
|---|---|
| M1 去掉自绑限制 | **KILLED** |
| M2 去掉空表限制 | **KILLED** |
| M3 去掉 slot 限制 | **KILLED** |
| M4 去掉 `ROOT_REQUIRED` 重复检查 | SURVIVED → 证实为**死代码**（`validateRoot` 已做同样检查），已删除 |
| M5 去掉 kind 限制 | SURVIVED → 对 owner 为**等价变异**，已补 owner 路径用例显式固定 |

全量回归：官方 runner **91/91 通过，exit 0**，守卫确认真实工作区零写入（不可归因变化 0）。

### 部署状态

- 补丁已装盘：`profiles/web/node_modules/dsh-agent-team`，40/40 与工作区源码逐字节一致，
  `session-root-service.js` = `23246C84485D91FAA35D81CBC26FF56D8CAD64B453CAD4B83C1101506EFA08C9`。
- 包 SHA256：`12E92296D9D98961D24D0F29B221005B8998D4F4F39D27F9E1839ED44E80AF90`（309393 bytes）。
- 回退基线：`artifacts/bootstrap-fix/installed-before-bootstrap-fix/`（`session-root-service.js` = `6B030B32…5B65`，40 文件）。
- **宿主尚未重启，补丁未生效**（用户选择暂不重启）。绑定表当前 `operations=0, bindings=0`，bootstrap 窗口是开着的。

### 生效验收清单

见 `会话协作使用手册.md` §9。重启后依次执行，并逐项留证。
