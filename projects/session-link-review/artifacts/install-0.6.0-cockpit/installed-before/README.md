# 团队指挥台

当前工作区候选为 **0.5.8-session-link.1**：顶部新增“会话协作”，支持普通根会话的新建/已有核对、独立角色绑定、owner 人工代发、关联回复与 unknown 查证。操作路径、模型选择会修改宿主全局默认值的说明及状态含义见包内[普通会话协作使用指南](docs/session-collaboration.md)。此候选尚未安装、重启或通过真实 DSH 普通会话与 GUI 验收；不以模块测试或 UI 入口代替真实验收。下方保留既有版本历史。

v0.4控制台采用左侧五页导航：管理总览、决策中心、项目组合、执行观察、处理记录。总览优先关键指标和重点事项，决策采用列表与详情布局，项目用紧凑列表比较，执行观察提供跨项目会话。窄屏导航横排、内容单栏。页面完整框架记录于工作区的团队指挥台页面设计文档。

默认管理总览汇总所有工作区待决策、待验收、阻塞与数据异常；正式决策来自明确提交，工具协议error/isError仅列建议关注。管理事项存储在配置目录的 .agent-team-manager/attention.json，回复解决仅保存决定，不自动发送Agent。提供版本能力握手，旧后端缺少overview时提示结束任务后重启Harness。观察失败保留上次成功数据并标过期。

DSH 原生工作台插件。每个已注册工作区代表一个项目，可直接观察已有会话，不需创建新 Commander。项目概览统计会话数、运行中、已加载会话的消息与工具调用，并展示最近事件。冷会话只列身份，不主动加载。统计仅当前内存事件，排除 fork 继承事件，不是完整历史或计费数据。

功能：项目创建、任务新增与看板、验收/依赖/审核历史、文本产物、最近事件、真实 Commander/成员状态、用户主动发送执行指令与成员消息/中断。

所有推理复用 DSH 已配置模型，无需额外密钥。无会话也能浏览项目；需要执行时点击创建 Commander，再发送指令。后台不会自行调度。

本机安装配置在 cordis.patch.yml，包含任务账本可信目录与 bundled Python 路径。观察可选择 DSH 所有已注册工作区；任务账本写入、产物与成员控制仍限定配置的 tracker 工作区。Python bridge 复用该目录中的 agent_team.py 与项目锁，允许的写操作经过原 CLI 验证。工作区代码属于可信本地代码；本插件不是文件隔离或身份权限系统。

构建：node scripts/build.mjs；打包：npm pack。客户端由宿主提供 React，运行时不用前端构建服务器。安装应使用 Plugin Manager installBundle 的绝对 tgz 路径并 enabled:true；检查返回 application，只有 applied 表示当前已应用，restart-required 需要用户在当前任务结束后重启 Harness。

成员状态来自 DSH subagents/session 服务：运行、空闲、非运行不能替代账本审核状态。成员继续执行需要其真实父 Agent 可用，错误会直接显示。首次安装尚未取得实际 GUI 验证时，不应声称界面可用。

---

## 发布说明（候选包 v0.5.2）

> 本节由 INTEGRATE-001 集成发布清单与候选构建核验写入；版本号随后由 V07-PKG-001 授权提升为 `0.5.2`（仅改版本字面量，未改逻辑）。

### 发布状态声明（先读这一段）

- **本包是候选包（candidate）。** 它由集成流程生成并逐字节核验过，但**尚未安装、尚未部署、尚未在真实宿主中启用**。
- **本包未经过真实 GUI 验证、未经过真实 HTTP/Schema 验证、未做任何真实付费或业务模型探针。** 打包核验只覆盖「包内容正确 + 包内代码可解析 + 关键模块可导入并产出一致结果」。
- 本节不声称模型分派「已上线」「已生效」「已证明」。模型分派相关能力见下方《模型分派（候选）》小节，其中的验收边界逐条列出。
- 包内不含测试、`node_modules`、作者/Reviewer 探针脚本、构建脚本或任何字节码文件。

### 包内容（发布白名单）

包名 `dsh-agent-team`，版本以 `package.json` 的 `version` 字段为准（本候选为 `0.5.2`），并与 `src/index.js` 中 `apply()` 里的 `version` 常量保持一致。包内仅含运行必需文件：

| 路径 | 作用 |
|---|---|
| `package.json` | 插件清单与入口声明 |
| `src/*.js`（17 个） | 插件服务端与前端源模块 |
| `src/bridge.py` | Python bridge 入口，由 `src/index.js` 以 `new URL('./bridge.py', import.meta.url)` 定位 |
| `src/p0-read.py` | P0 只读采集脚本，由 `src/p0-adapter.js` 以 `new URL('./p0-read.py', import.meta.url)` 定位；也被 `src/p0-store.py` 以 `Path(__file__).with_name('p0-read.py')` 同目录加载 |
| `src/p0-store.py` | P0 草稿事务库脚本，由 `src/p0-store.js` 以 `new URL('./p0-store.py', import.meta.url)` 定位 |
| `lib/client.js` | 预构建客户端 bundle（由 `src/client.js` 经 wrapper 变换生成） |
| `cordis.patch.yml` | 宿主安装补丁（工作区根目录与 bundled Python 路径） |
| `README.md`、`LICENSE` | 说明与许可 |

**三个 Python 脚本必须在同一个 `src/` 目录内**：`src/p0-store.py` 用 `Path(__file__).with_name('p0-read.py')` 加载同目录兄弟文件，拆散即失效。

包内**不含**：`test/`、`node_modules/`、`projects/`、`reports/`、`artifacts/`、探针或诊断 `*.mjs`、`scripts/`、`__pycache__/`、`*.pyc`、`*.tgz`。

### 运行依赖

- **Node.js**：插件为 ESM（`"type": "module"`），使用 `node:sqlite`（`node:sqlite` 需较新的 Node 版本）、`node:crypto`、`node:fs/promises`、`node:child_process`。
- **bundled Python**：由 `cordis.patch.yml` 的 `config.python` 指定，指向 DSH 自带的 Python（本机为 `C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe`）。插件以该解释器运行 `src/bridge.py`、`src/p0-read.py`、`src/p0-store.py`。**该路径必须指向真实存在的解释器**，否则相关能力返回存储不可用。
- **`@deepseek-ai/schemastery`**：`dependencies`（`^3.18.5`），用于配置 schema。
- **peerDependencies**：`@deepseek-ai/cordis`（`>=4.0.2 <5.0.0-0`）、`@deepseek-ai/dsh-client-connection`（`>=0.1.5-rc.2 <0.3.0-0`）。两者由宿主提供，不由本包携带。
- **React**：由宿主提供，前端不使用独立构建服务器。

### 非包内资源（由工作区提供）

下列资源**不是包内文件**，运行时从配置的 tracker 工作区（`config.workspaceRoot`）读取，缺失则相关能力不可用：

- **`agent_team.py`**：任务账本 CLI 实现。`src/bridge.py` 与模型分派 resolver 都从工作区根加载它。
- **`.agent-team-workbench-p0/p0.sqlite3`**：P0 草稿与绑定状态的 SQLite 库，只读打开。
- `projects/<slug>/`（`project.json`、`tasks.json`、`goal.md`）：模型分派冻结正文与版本 token 的来源。

### 默认配置

`modelDispatch` 的 schema 默认值为：

```json
{"enabled": false, "allowedRoutes": [], "allowedRootSessionIds": [], "allowedWorkspaceIds": []}
```

**「默认配置」不等于「宿主当前已启用的配置」。** 上面是**插件自身的默认值**；宿主实际生效的是安装时由 `cordis.patch.yml` 与用户配置注入的 `modelDispatch` 值，本次集成核验**没有**读取、也没有验证宿主当前是否启用了模型分派。即使宿主显式配置为 `enabled: true`，在 `allowedRoutes` 为空时模型目录交集为空，仍然无法选择路由。

### 已知限制

- **P0 契约 schema 1 只读、拒绝迁移**：既有草稿按 `contractVersion: 1` 只读呈现，不做结构迁移。
- **`accepted` 状态持续占用**：一次分派被置为 `accepted` 后，同一任务的占用不会自动释放，需要显式处理。
- **`hostRequestModel` 恒为 `null`**、`verificationStatus` 恒为 `unavailable`、`supplierExecution` 恒为 `unknown`：本次请求实际使用的模型与供应商实际执行情况**没有证据**，界面据此显示「未知」，不会用推测值填充。
- **生产 confirm authority 未接入**：`src/index.js` 中该能力被刻意保持断开，没有 HTTP 或配置开关可以启用它；因此生产确认路径返回 503，而非放行。
- **模型目录为动态目录**：`allowedRoutes` 与宿主模型目录取交集，目录为空或不含允许路由时无可选模型。
- 无真实计费探针、无真实 owner/非 owner 场景验证。

### 模型分派（候选）

本版**包含候选的模型分派前端与后端**，但它**只是候选实现**，验收边界如下：

- **explicit-only**：只接受显式的 `provider` + `model` 选择。**不实现继承父/主模型，不回落父会话模型，不静默换模**；服务端对非 explicit 请求返回 `400 CHOICE_REQUIRED`。
- **默认关闭**：默认 `modelDispatch.enabled=false` 且 allowlist 为空（见《默认配置》）。目录接口在 `enabled=false` 时返回 `status: 'unavailable'`、`reason: 'DISABLED'`。
- **`runtimeDispatchAccepted` 未验**：真实运行中「分派被接收并创建子会话」这一状态**没有**被验收过。候选实现中的 `accepted` 状态来自隔离测试与模拟后端，**不能**据此声称真实分派已生效。
- **`hostRequestModel=null`**、`verificationStatus=unavailable`、`supplierExecution=unknown` 不变。
- **未做真实 GUI / HTTP / Schema 验证**，**未做真实供应商执行验证**，**未发真实付费探针**。
- **不是模型分派已上线、已生效或已证明。** 它是随包发布的候选代码，安装与真实运行验收尚未进行。

### 打包与核验注意

- 打包必须使用 **`npm pack --ignore-scripts`**（dry-run 同样要加）。本包的 `prepack` 会执行 `node scripts/build.mjs` 并重写 `lib/client.js`；不加 `--ignore-scripts` 会污染已冻结的 bundle。
- `--pack-destination` 应使用**工作区绝对路径**，避免相对路径被按当前工作目录解析而落进插件目录。
- Python 语法检查用内存 `compile(source, path, 'exec')`；`python -m py_compile` 会在 `__pycache__` 写入 `.pyc`。
