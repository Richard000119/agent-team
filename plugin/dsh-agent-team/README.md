# 团队指挥台

DSH 原生工作台插件，支持注册工作区查看与启用、普通会话创建/绑定、任务下发、持久回执查证和 AI 草稿。所有推理复用 DSH 已配置模型，无需新密钥。协调会话须持续运行；插件不是后台常驻调度器，也不是共享文件系统的安全隔离边界。

## 版本与交付状态

当前源码清单版本为 **0.7.0-rc.3**。安装包移除了作者机器的路径，自动验证 Python，并包含工作区启用恢复和指挥角色模型守门修复。真实 DSH 安装、加载和跨机验收仍待执行，验收时以候选包 SHA-256 为准。

历史 `0.5.8-session-link.1` 是普通会话协作候选快照，`0.5.2` 是更早的模型分派集成快照。其“17个JS”“tracker全由原工作区提供”“缺bootstrap”等描述仅适用当时版本。

## 开始使用

DSH 侧栏选择「工作台 → 团队指挥台」。首页区分工作区、项目身份、任务分组，显示全局/本区事项；主入口为「创建/绑定指挥」「下发任务」。待决定默认前五，可展开；历史会话收在「全部会话」，团队板依据真实拓扑、运行和可信近期事件显示。

1. 选择已注册且获授权的工作区，检查注册、授权、可写、已启用四态。指挥台可直接管理所选工作区，无需切换当前聊天；查看不初始化目标根。启用前先做只读身份预检，对歧义目录逐项确认登记。
2. 核对已有普通根会话时保留原模型，无需重新选择；模型未知仍可绑定，但禁止下发。新建会话须显式选模，失败保留原会话 ID，通过模型核对/修复恢复。无任务分组也能协作。
3. 首页直接下发与当前任务预填进入同一三步表单：目标、正文、确认/回执。任务关联可选。
4. 分别核对登记、投递、执行和业务审核，unknown 按原 ID 查询，不自动重发。
5. 在任务、组织角色、消息表单使用 AI 预览；采用只填本地表单，创建/保存/发送另行确认。

详见[会话与下发](docs/session-collaboration.md)、[AI草稿](docs/ai-drafts.md)、[升级迁移回退](docs/upgrade-rollback.md)、[真实DSH验收卡](docs/host-acceptance.md)。

## 默认配置

| 配置 | 默认值 | 说明 |
|---|---|---|
| features.multiWorkspaceLedger | 自动控制根为 true，显式控制根为 false | 开启后按注册工作区规范根路由；关闭保留单根兼容形态 |
| features.unifiedCommandEntry | true | 统一指挥入口 |
| features.unifiedDispatch | false | 新统一下发关闭；原ID查询/查证仍可用 |
| features.aiDraft | false | AI生成关闭，人工表单可用 |
| modelDispatch.enabled | false | 独立模型分派能力 |

modelDispatch 的 allowedRoutes/allowedRootSessionIds/allowedWorkspaceIds 默认空数组，模型目录还与宿主目录取交集。默认值不等于宿主实际配置；开关不授予未注册路径/未绑定会话权限。通过正常插件配置和能力响应核实，不修改源码硬开。

未设置 `workspaceRoot` 时，Windows 使用 `%LOCALAPPDATA%/dsh-agent-team`，其他平台使用 `$XDG_DATA_HOME/dsh-agent-team`（未设置时使用 `~/.local/share/dsh-agent-team`）。控制根保存全局状态，多根目标来自 DSH 注册表。升级时，已有有效 `workspaceRoot` 可保留以沿用旧状态。跨机迁移时，如需保留全局记录，请备份控制根，完成迁移后明确配置目标路径，并核对工作区和会话绑定。roots/messages 保持全局权威；业务账本、管理与结局记录按根隔离。新根启用从包内模板补缺，已启用根使用自己的 tracker 和数据，不要求所有项目依赖 agent-team 原根。

## 解释状态

宿主 accepted 仅接收；回合 succeeded 仅正常结束。task.review、task.userAcceptance、消息审核分别有来源。identityVerified:false 明示未认证人工意向，不能充当已认证用户验收或整体通过。缺事件/身份/来源显示未知；读取失败保留快照和时间，超过60秒标陈旧。失败刷新不授权旧目标。

unknown、断网、超时、重启不证明未执行；清浏览器恢复记录不能撤销已接收操作。真实供应商执行、安装加载、模型及跨区闭环、重启、原生200%缩放和OS交互须对同一候选包现场验收。

## 运行与包资源

宿主提供 Cordis、客户端连接与 React；Node 须支持 ESM 和 node:sqlite。Python 按 `config.python`、`DSH_PYTHON`、本机内置 Python、系统命令的顺序检测，要求 Python 3.10 以上且可导入 `sqlite3`。自定义安装位置可通过前两项指定。

| 资源 | 用途 |
|---|---|
| src/*.js | 服务、存储、会话、下发、AI、客户端模块，按实际包清单计数 |
| src/bridge.py、src/p0-read.py、src/p0-store.py | 三个兄弟脚本须保留同目录关系 |
| templates/tracker/agent_team.py、templates/tracker/teams/teams.yaml | 新空根启用模板 |
| lib/client.js | 宿主加载的预构建客户端 |
| package.json、cordis.patch.yml、docs/*.md、README、LICENSE | 清单、配置及操作文档 |

开发构建用 `node scripts/build.mjs`。受限 bundle 组合 client、draft-editor/state、role-binding、org-binding、session-picker、dispatch-form 等模块，不能只复制 client.js；运行包不需要开发服务器。测试、构建脚本、node_modules、真实账本、报告、字节码不应入包。

候选在受控源码上构建验证一次，随后 `npm pack --ignore-scripts --pack-destination <绝对目录>`，dry-run 同样加 --ignore-scripts。普通 npm pack 会执行 prepack 重写 bundle，不能用于已冻结候选。正常安装经 DSH Plugin Manager 的 bundle 入口选择同一绝对 tgz，核 application 后再核实际加载，见升级指南。
