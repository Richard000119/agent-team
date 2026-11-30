# DSH 团队指挥台

> 给 DeepSeek Harness（DSH）加一个**单屏指挥舱**：把散落在多个工作区里的项目、会话、任务与回执，收成一条「看得见目标、查得到证据、发得出去、追得回来」的管理闭环。
> 所有推理都复用 DSH 已配置的模型，不需要新密钥；不改 DSH 安装包，不起额外服务。

| 项 | 值 |
|---|---|
| 源码版本 | `0.7.5`（以 `plugin/dsh-agent-team/package.json` 为准；含自上而下三层 XMind 成员拓扑、创建指挥切换工作区、任务依赖树、任务看板/批量设置重排与存储/桥接加固，见 `plugin/dsh-agent-team/CHANGELOG.md`） |
| 现场装盘基线 | `0.7.0` 已装盘验收；`0.7.1`–`0.7.5` 变更按 [升级迁移回退](plugin/dsh-agent-team/docs/upgrade-rollback.md) 打包晋级 |
| 验收档案 | 0.7.0 现场验收档案见 `projects/batch-traceability/artifacts/BT-ACCEPT-01/` |
| 运行时真值 | `/api/agent-team` 的 `capabilities` 响应，而不是本文 |

一句话说完边界：**它是让「人做决定、Agent 干活、证据可核」的指挥台，不是后台常驻调度器，也不是文件系统的安全隔离边界。**

---

## 1. 仓库里有什么

三块内容，可单独使用，也可组合使用：

| 组成 | 位置 | 说明 |
|---|---|---|
| **团队指挥台**（DSH 工作台插件） | [`plugin/dsh-agent-team/`](plugin/dsh-agent-team/) | 本体。后端服务 + 单屏指挥舱前端，作为 DSH 的「工作台」加载 |
| **任务账本 CLI** | [`agent_team.py`](agent_team.py)、[`team.cmd`](team.cmd)、[`protocols/`](protocols/)、[`teams/`](teams/) | 每轮项目账本的写入者：纯文件状态、角色提示词、项目级跨进程锁 |
| **设计与审计资料** | [`docs/archive/`](docs/archive/)、[`output/workbench-design/`](output/workbench-design/)、[`projects/`](projects/) | 历史页面设计、缺陷清单、验收报告，以及各轮真实运行留下的项目账本 |

两者的关系不是「二选一」：指挥台的账本读写经 `src/bridge.py` 调用**目标工作区自己的** `agent_team.py`（新根启用时从 `templates/` 补缺，缺文件会明确报 `Workspace tracker missing`），而 CLI 是同一份协议的本地入口。所以「项目 = 一个 DSH 工作区、任务 = 可验收实体」这个概念，插件和 CLI 必须一致。

---

## 2. 能力地图

指挥台不是一堆按钮的集合，而是十二条互相咬合的能力。每条都标注了**它保证什么、不保证什么**。

| 能力 | 做什么 | 明确不做什么 |
|---|---|---|
| **工作区与项目身份** | 列出 DSH 已注册工作区，展示注册/授权/可写/已启用四态及原因；目录名、slug 不能替代稳定身份 | 查看不初始化目标根；不进注册表就不被承认 |
| **启用与迁移** | 需要账本写入时显式启用；新根从包内模板补缺，已有文件不覆盖、不复制别区身份 | 启用不自动建任务、不自动下发 |
| **指挥创建与绑定** | 核对已有普通根会话，或显式选模型后新建；再单独绑定项目指挥 / 全局总指挥 | 创建不自动绑定；绑定不自动发送 |
| **统一任务下发** | 「目标 → 正文 → 确认/回执」三步；服务端先持久登记正文 hash，再投递，最后复核原调用者与目标 | 重复点击共用同一次意图，不产生第二次下发 |
| **四维追踪** | 登记 / 投递 / 执行 / 业务审核四个维度分开呈现 | `accepted` 只表示宿主接收，不等于干活；`succeeded` 只表示回合正常结束 |
| **组织与角色** | 项目模板角色绑定真实会话；`org-dispatch` 与指挥台走同一个下发服务 | 没绑定就发 = `ORG_ROLE_NOT_BOUND`，不猜默认人 |
| **指挥消息** | 人工代发，明确来源身份与对向目标；单条 30000 字符，默认每来源每分钟 30 条、每会话 8 hop | 项目↔项目、总↔总、自发一律拒绝；来源不能靠正文自称 |
| **AI 草稿** | 任务、组织角色、消息表单里生成只读预览；采用时只填本地表单 | 不自动保存、不自动发送；默认关闭 |
| **任务账本与验收** | 六状态看板、产物原文、独立技术审核、独立用户验收 | 技术审核 ≠ 用户验收；交付一变，原验收即过期 |
| **观察与执行详情** | 真实 Runtime 阶段（工具调用/工作中/空闲/未知）、最近工具与事件 | 不从普通文本猜「测试中/审核中」，不主动恢复冷会话 |
| **档案** | 处理记录（Command）、决策、证据链，供复盘追溯 | 只读，追溯不改变任何状态 |
| **项目准备与模型分派** | 本地计划草稿与校验；显式模型预览 → 冻结正文 → 确认执行 | 草稿不是已创建任务；候选负责人不是已分配成员；无来源即未知 |

---

## 3. 界面结构

打开后默认是**单屏指挥舱**，并在全部顶层视图与任务看板/工具弹层中保持统一的 **`[首页 | 成员拓扑]`** 视图切换：

- **指挥舱（首页）**：待你决定 / 团队实时板 / 最近结局，外加「创建·绑定指挥」「下发任务」两个主入口
- **成员拓扑（自上而下三层 XMind 组织架构图）**：第 1 行全局总指挥（顶部居中）→ 第 2 行各工作区项目指挥（横向展开）→ 第 3 行各项目下的执行角色 / 有身份成员（横向展开），自动过滤匿名无身份会话与未启用协作目录，支持缩放、折叠/展开与底部身份详情栏
- **任务看板**：支持 **状态看板 / 依赖树 / 成员拓扑图（XMind）** 三视图切换；左侧为分组卡片式「协作工作区」侧栏（支持一键收起/展开），点击会话默认站内聚焦并由独立 `↗` 按钮按需跳转原生聊天；在 DSH 原生侧栏切走工作区后提供非侵入式同步提示条
- **切换指挥站 / 工作区、创建指挥 & 批量设置**：快捷切换弹窗与「创建/绑定指挥」内目标工作区下拉框仅展示**已启用团队协作**的工作区（创建指挥时可直接更换工作区并保留已选角色与模式）；「批量设置」集中管理全部已注册目录，提供状态统计、搜索、状态筛选、快捷勾选与分步启用/指派操作
- **项目指挥台**：项目概览 · 项目背景 · 任务看板 · Agent 团队 · 最近事件（任务分组在内容区切换）
- **档案**：处理记录、决策与证据链，只读
- **宽弹窗钻取与辅助面板**：执行详情、工具调用、决策链、创建/绑定指挥、会话协作（绑定 + 人工消息）、模型分派（显式预览）

交互约束是硬要求：刷新不抢焦点、不清空草稿、不跳回顶部；切区清目标，旧响应不能覆盖新页；失败保稿但不授权旧目标。

### 3.1 界面预览

以下截图由 `0.7.5` 预构建客户端 `lib/client.js` 在演示数据下直接渲染（真实宿主装盘验收口径见第 8 节）：

**单屏指挥舱（首页）** — 顶栏 `[首页 | 成员拓扑]` 切换、待你决定队列、团队实时板与主入口：

![单屏指挥舱首页](docs/images/cockpit-home.png)

**成员拓扑（自上而下三层 XMind 组织架构图）** — 第 1 行全局总指挥 → 第 2 行各工作区项目指挥 → 第 3 行项目下有身份执行角色，附底部身份详情栏：

![自上而下三层 XMind 成员拓扑图](docs/images/member-topology-xmind.png)

**任务看板与任务依赖树** — 左侧分组卡片式「协作工作区」（支持站内聚焦 + `↗` 跳原生聊天与侧栏收起）、紧凑统计条与「状态看板 / 依赖树 / 成员拓扑图」三视图切换：

![任务看板与任务依赖树](docs/images/task-board-tree.png)

**创建/绑定指挥（支持切换目标工作区）** — 在「选择角色与会话」内直接更换已启用协作的目标工作区，自动加载目标目录会话与绑定快照并保留已选角色与模式：

![创建绑定指挥切换工作区](docs/images/create-commander-workspace.png)

---

## 4. 状态口径

这张表是产品的诚实底线 —— 任何结论都必须有来源，缺来源就写「未知」，不换算成零、不换算成成功。

| 状态 | 准确含义 |
|---|---|
| `accepted` | 宿主**接收**了请求，仅此而已 |
| `succeeded` | 那一轮回合**正常结束**，不代表任务成功 |
| `unknown` | 无法确认。断网、超时、重启、回执不匹配都不证明「没执行」 |
| `task.review` | 独立 Reviewer 对验收标准与产物的技术审核 |
| `task.userAcceptance` | 针对某次 `submissionKey` 的用户意向；交付变化后即过期 |
| `identityVerified: false` | 未认证的人工意向 —— 不能冒充已认证用户验收，也不能拼成「整体通过」 |
| 陈旧 | 读取失败保留最后成功快照与时间，超过 60 秒标「已过期」 |

不可逆的动作语义：`unknown` 一律按**原 ID 查证**（status / reconcile），不自动重发；清浏览器恢复记录不撤销服务端已接收的操作。

### 4.1 常见故障码

界面不会只说「失败了」，而是给可执行的码（以下取自 `src/client.js` 的提示表）：

| 码 | 含义 | 该怎么做 |
|---|---|---|
| `OWNER_REQUIRED` | 当前会话不是该工作区的授权所有者 | 换到注册的根会话，或让所有者操作 |
| `WORKSPACE_NOT_INITIALIZED` | 该工作区还没启用团队协作 | 核对路径后显式「启用」，不要靠重试 |
| `ROLE_NOT_BOUND` / `ORG_ROLE_NOT_BOUND` | 会话没有指挥身份 / 该角色尚未绑定 | 先核对绑定，再下发 |
| `BINDING_STALE` | 指挥绑定已变化，旧预览停用 | 重新准备预览并再次人工确认 |
| `CONFIRM_REQUIRED` | 没有明确确认 | 补齐确认字段，不会「默认执行」 |
| `REQUEST_ID_CONFLICT` | 同一请求 ID 被用于不同载荷 | 换新 ID 或核对是哪一次请求 |
| `PENDING_DISPATCH_EXISTS` | 该任务已有未完成的分派 | 先查原记录，不要重复创建 |
| `DISPATCH_DISABLED` | 统一下发/模型分派开关没开 | 按配置开启，或继续用只读查证 |
| `UNKNOWN_FIELD` | 请求带了不被允许的字段（含目录写入目标） | 去掉该字段；工作区只能由注册表解析 |
| `STORAGE_UNAVAILABLE` | 存储不可用（锁超时、库损坏、路径不可写） | 先查原操作，恢复存储后再按原 ID 重试 |
| `OPERATION_NOT_FOUND` | 原 ID 查证不到这次操作 | 这是**查证结论**，不是失败；此时才允许显式修正 |
| `PYTHON_UNAVAILABLE` | `config.python` 未配置或不可用 | 指向真实 DSH bundled Python |

---

## 5. 快速开始

接手续跑、选择调度入口和核对交接状态，见[调度说明](docs/调度说明.md)。

### 5.1 一次完整流程（五步）

1. **选工作区**：侧栏「工作台 → 团队指挥台」，选中已注册工作区；核对注册 / 授权 / 可写 / 已启用四态。
2. **要写账本就启用**：查看不初始化目录；需要写任务时点「启用团队协作」，失败按 code 与检查点沿原 `requestId` 重试。
3. **建/核会话并绑定**：核对已有普通根会话（或显式选模型新建），再单独绑定项目指挥 / 全局总指挥。创建 ≠ 绑定。
4. **下发**：首页「下发任务」，按「目标 → 正文 → 确认/回执」提交；任务关联可选，核不实就不猜。
5. **核回执**：登记 / 投递 / 执行 / 业务审核分开看；`unknown` 用原 ID 查证，不重发；要验收就进任务看板走独立技术审核与用户验收。

### 5.2 装上指挥台（DSH 侧）

```bat
:: 在插件目录冻结候选包（--ignore-scripts 避免 prepack 重写已冻结的 bundle）
cd plugin\dsh-agent-team
mkdir D:\abs\dist
npm pack --ignore-scripts --pack-destination D:\abs\dist
```

然后在 DSH「工作台市场 → 我的工作台」用 Plugin Manager 的 bundle 入口选这个 tgz，按提示「重启 Harness」再刷新页面。若侧栏没有「工作台」入口，先到「设置 → 通用」启用工作台功能。升级、回滚与哈希核对见 [upgrade-rollback.md](plugin/dsh-agent-team/docs/upgrade-rollback.md)。

插件配置最小集（`cordis.patch.yml`，实际部署请用正常配置通道核实）：

```yaml
workspaceRoot: <控制根>        # 单根兼容基址；多根目标来自宿主注册表
python: <DSH bundled python>   # 必须指向真实 bundled Python，别用系统 python 别名
modelDispatch:
  enabled: false
```

### 5.3 只用 CLI 账本（不装插件）

要求 Windows + DSH 自带 Python 3.10+（`team.cmd` 会自己找到它）。

```bat
team.cmd init
team.cmd create-project "实现一个 Todo API，包含设计、实现、测试和审查" --slug todo-api
team.cmd add-task todo-api ENG-001 "实现 Todo API" --team engineering --role developer --acceptance "接口可调用|测试通过"
team.cmd ready todo-api
team.cmd start-task todo-api ENG-001 --assignee developer
team.cmd complete-task todo-api ENG-001 --summary "实现完成" --artifact artifacts/todo.md
team.cmd review-task todo-api ENG-001 --approve --reviewer reviewer --feedback "证据齐全"
team.cmd finish-project todo-api --summary "全部任务通过独立审核"
```

`complete-task` 只把任务推到 `review`，不会直接标完成；被拒绝的任务可重新启动，原因留在审核历史里。所有读改写走项目级跨进程锁，多个 Agent 并行时状态不会互相覆盖。

### 5.4 开发与验证

```bat
cd plugin\dsh-agent-team
npm run lint               :: 静态检查（语法 / BOM / 重复键 / 未使用导入 / 架构守卫 / 模板一致性）
node scripts\build.mjs     :: 生成 lib/client.js（不要手改这个文件，同时核验模板一致性）
npm test                   :: node test/run-suite.mjs --all
```

---

## 6. 配置与特征开关

默认值意在「升级后行为不变」，能力靠显式开关打开：

| 配置 | 默认 | 说明 |
|---|---|---|
| `features.multiWorkspaceLedger` | `false` | 关闭＝单根兼容形态；开启＝按注册工作区规范根路由，业务账本与管理/结局记录按根隔离 |
| `features.unifiedCommandEntry` | `true` | 统一指挥入口 |
| `features.unifiedDispatch` | `false` | 新统一下发关闭；原 ID 查询与查证仍可用 |
| `features.aiDraft` | `false` | AI 生成关闭，人工表单可用 |
| `modelDispatch.enabled` | `false` | 独立的模型分派能力 |
| `modelDispatch.allowedRoutes / allowedRootSessionIds / allowedWorkspaceIds` | `[]` | 空数组＝不放行；模型目录还要与宿主目录取交集 |

两条铁律：**默认值不等于宿主实际配置**；**开关不授予未注册路径或未绑定会话的权限**。要确认实际情况，读 `/api/agent-team` 的 `features` 与 `capabilities`，不要改源码硬开。

---

## 7. 架构与落盘位置

### 7.1 HTTP 路由

| 路由 | 方法 | 用途 |
|---|---|---|
| `/api/agent-team` | GET/POST | 主路由：能力探测 + 账本、观察、组织、下发、工作区生命周期等动作 |
| `/api/agent-team/session-link` | GET/POST | 会话协作：根会话绑定、指挥消息、回复与审核 |
| `/api/agent-team/ai-draft` | POST | AI 草稿生成（只读，默认关闭） |
| `/api/agent-team/model-dispatch` | POST | 模型分派：catalog / task-source / prepare / confirm / status |

能力清单（`capabilities`）：`task-acceptance`、`observe`、`overview`、`attention`、`management-actions`、`project-context`、`execution-details`、`p0-contract-v1`、`command-outcome`、`org-model`、`org-dispatch`，运行时再追加 `task-dispatch-status`、`task-dispatch-reconcile`，开启统一下发时追加 `task-dispatch`。

### 7.2 服务端模块（`src/*.js`，按职责分组）

| 分组 | 代表模块 | 职责 |
|---|---|---|
| 存储与调度 | `core.js`、`store-file-lock.js`、`sqlite-helper.js`、`poll-scheduler.js`、`bridge-runner.js`、`background-sweeps.js`、`collab-handlers.js`、`manager-store.js` | 稳定错误码、统一跨进程文件锁与原子写、统一 SQLite 连接与 URI 编码、防重入轮询与后台回报、racy-safe 快照缓存与统一桥接并发闸门 |
| 会话根 | `session-root-adapter/store/service.js`、`root-authority.js` | roots 权威、代际 generation、谁可以代表根会话写入 |
| 会话协作 | `session-link-runtime/tools.js`、`session-delivery.js` | 把根会话/交付/命令消息装配成运行时，暴露联动工具 |
| 命令消息 | `command-message-store/service.js` | 消息、回合、审核三段状态机（SQLite，含旧库就地迁移） |
| 任务下发 | `task-dispatch-auth/service.js` | 授权对象、幂等 operationId、unknown 只查不重发 |
| 工作区 | `workspace-context.js`、`workspace-lifecycle.js` | 按根惰性打开存储、能力与原因码；启用/迁移/回滚 |
| 组织 | `org-model.js`、`org-profiles.js` | 项目模板角色、提示词校验与 v1→v2 规范化、真实会话绑定与派发 |
| 批次协作 | `batch-service.js`、`batch-read-models.js`、`batch-store.js` | 多目标批次创建/派发/接单/审核/回报/豁免/关批，及只读看板、产物索引、操作指引与汇总 |
| AI 草稿 | `ai-draft-host/service/route.js` | 只调宿主已配置路由，拒绝 URL/凭据/目录参数 |
| 账本与观察 | `project-identity.js`、`relation-store.js`、`loop-store.js`、`observe.js`、`evidence-index.js` | 任务身份、关系与循环、观察、产物证据索引 |
| 模型分派 | `model-dispatch-adapter/api/store.js` | 显式模型预览 → 冻结 → 确认；超时/取消落到真实 `AbortSignal` |
| 前端源码 | `client.js`、`topology-panel.js`、`member-topology.js`、`task-tree.js`、`batch-board-panel.js`、`p0-workbench-panel.js`、`model-dispatch-panel.js`、`draft-editor*.js`、`dispatch-form.js`、`org-binding-form.js`、`role-binding-form.js`、`session-picker.js` | 单屏指挥舱、XMind 成员拓扑图、任务依赖树与各独立面板/表单模块，由声明式清单打包器 `scripts/client-bundle.mjs` 打包 |
| Python 桥 | `bridge.py`、`p0-read.py`、`p0-store.py` | 三个兄弟脚本必须在同目录 |

### 7.3 数据落盘（均在目标工作区根下，本地不入库）

| 目录 | 文件 | 内容 |
|---|---|---|
| `.agent-team-manager/` | `management.json`、`outcomes.json` | 管理记录与结局证据 |
| `.agent-team-session-roots/` | `roots.sqlite3` | 根会话绑定与代际 |
| `.agent-team-command-messages/` | `messages.sqlite3` | 指挥消息、回合与审核 |
| `.agent-team-model-dispatch/` | `dispatch.sqlite3` | 分派预览与回执 |
| `.agent-team-workbench-p0/` | `p0.sqlite3` | 项目准备的本地计划 |

打包模板在同目录 [`templates/`](plugin/dsh-agent-team/templates/)：`tracker/agent_team.py` 与 `tracker/teams/teams.yaml`，供新空根启用时补缺。

---

## 8. 验证现状

| 项 | 结果 |
|---|---|
| 插件 JS 用例 | `node test/run-suite.mjs --all`：1,253 例（**1,250 通过 / 3 跳过 / 0 失败**，含 Playwright 无头浏览器 E2E 冒烟与拓扑几何校验），R-5 真实工作区零写入守卫通过 |
| 静态检查 | `npm run lint`：**0 问题**（覆盖语法、BOM、重复对象键、未用导入、架构守卫与模板一致性） |
| 根目录 Python 用例 | `unittest discover -s tests`：**84/84 通过**（覆盖 `agent_team.py`、依赖图、`bridge.py`、半初始化目录防护） |
| 客户端打包与包体核验 | `node scripts/build.mjs` 输出 `lib/client.js` 与源码逐字节一致并核对 `templates/tracker/` 哈希；`node scripts/verify-package.mjs` 对 `0.7.5` 候选包 88 个文件逐一核对 SHA256 通过 |

仍缺的真实证据：同一候选包在真实 DSH 上的安装/加载、模型与跨区闭环、重启、原生 200% 缩放与系统弹层，须按[现场验收卡](plugin/dsh-agent-team/docs/host-acceptance.md)现场采证，自动化测试替代不了。

---

## 9. 边界与不承诺

- **不是后台调度器**：协调会话必须持续运行，DSH 停了就没有人推进。
- **不是安全边界**：共享工作区的 Agent 能直接改文件；角色与 CLI 名称是约定，不是认证。
- **不伪造模型调用**：推理与工具调用始终由 DSH 完成，本仓库只编排、记录与校验。
- **不自动重发**：`unknown` 只按原 ID 查证；只有可信的明确前置拒绝且查证为 `OPERATION_NOT_FOUND` 时，才提供显式修正与新确认。
- **没有跨库 exactly-once**：已提交动作的副作用须按实际回执核查。
- **不猜**：缺事件、缺身份、缺来源一律显示未知；没有来源的数量不显示为 `0`，也不给项目打综合健康分。
- **不改宿主**：不修改 DSH 安装包；真实页面、权限、缩放、重启等证据只能现场采证，不能用自动化测试冒充验收。

---

## 10. 文档索引

| 文档 | 内容 |
|---|---|
| [会话与下发](plugin/dsh-agent-team/docs/session-collaboration.md) | 工作区启用、创建与绑定、四维追踪、指挥消息与回复审核 |
| [AI 草稿](plugin/dsh-agent-team/docs/ai-drafts.md) | 能力边界、开关、上下文与审计路径 |
| [升级迁移回退](plugin/dsh-agent-team/docs/upgrade-rollback.md) | 打包、安装、哈希核对与回滚 |
| [真实 DSH 验收卡](plugin/dsh-agent-team/docs/host-acceptance.md) | 现场采证清单与证据口径 |
| [团队指挥台缺陷清单](docs/archive/团队指挥台缺陷清单-0.6.0-cockpit.3.md) | 按代码行号与运行时数据取证的历史缺陷列表 |
| [页面设计](docs/archive/团队指挥台页面设计.md)、[v0.5 改造方案](docs/archive/团队指挥台v0.5改造方案.md)、[agent 工作台](docs/archive/agent工作台.md) | 历史信息架构与设计依据（归档于 `docs/archive/`） |
| [`output/workbench-design/`](output/workbench-design/) | v0.6 指挥舱原型、12 张截图与逐页校验 |
| [`protocols/`](protocols/) | 角色与任务状态协议（Commander / Team Lead / Worker / Reviewer） |

---

## 11. 目录

```text
agent_team.py               本地任务账本 CLI（文件状态 + 跨进程锁）
team.cmd                    上面那个 CLI 的 Windows 启动器
protocols/                  角色与任务状态协议
teams/teams.yaml            产品 / 工程 / 测试 三团队定义
docs/archive/               历史设计稿、改造方案、使用说明与缺陷清单归档
tests/                      根目录 Python 单测（archive/ 为历史热修脚本）
projects/<slug>/            每轮真实运行的项目账本与产物

plugin/dsh-agent-team/      DSH 工作台插件（指挥台本体）
  src/                      服务、存储、会话、下发、AI、前端模块
  lib/client.js             宿主加载的预构建客户端（由 scripts/build.mjs 生成）
  scripts/                  常备构建/检查/验收脚本（archive/ 为历史阶段脚本）
  templates/tracker/        新空根启用用的脚手架
  docs/                     会话协作 / AI 草稿 / 升级回退 / 现场验收
  test/                     全量 JS 用例与回归守卫

output/workbench-design/    v0.6 指挥舱设计稿与截图
tools/                      本地运维脚本
```

---

## 12. 怎么读这个仓库

- **想用起来**：先看第 5 节，再读[会话与下发](plugin/dsh-agent-team/docs/session-collaboration.md)。
- **想判断可信度**：看第 4 节状态口径和第 8 节验证现状，再翻[历史缺陷清单](docs/archive/团队指挥台缺陷清单-0.6.0-cockpit.3.md)。
- **想改代码**：从 `plugin/dsh-agent-team/src/index.js` 的 `apply()` 进，路由、特征开关、依赖注入都在那里；前端从 `src/client.js` 的 `buildClient` 进。
- **想发布**：按[升级迁移回退](plugin/dsh-agent-team/docs/upgrade-rollback.md)冻结候选 → 安装核对 → 现场验收 → 同包晋级。

许可证：[MIT](LICENSE)。
