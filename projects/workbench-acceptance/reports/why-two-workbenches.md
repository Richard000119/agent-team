# 为什么会出现两个工作台

**日期**：2026-11-24
**问题**：用户看到「开发工作台」和「团队指挥台」两个条目，问为什么有两个。

---

## 一句话答案

**它们是两个完全不同的插件，不是同一个插件的两个视图。**

- **团队指挥台** = `dsh-agent-team` —— **我们这个项目做的**，0.5.7
- **开发工作台** = `dsh-dev-workbench` —— **另一个本地插件**，0.1.0，12 天前装的

两个都是本地插件（`local-dev/…`），都被宿主登记为工作台，所以左侧工作台列表里各占一条。

---

## 取证

### 宿主的登记记录

`%APPDATA%\dsh-desktop\harness\profiles\web\desktop-storage.json`：

| id | sourcePackage | title |
|---|---|---|
| `local-dev/dsh-agent-team` | `dsh-agent-team` | 团队指挥台 |
| `local-dev/dsh-dev-workbench` | `dsh-dev-workbench` | 开发工作台 |

`harness/desktop-workbenches/state.json`：
`added` 和 `pinned` **两个都有**。

### 它们在磁盘上是两个独立目录

```
…\profiles\web\node_modules\dsh-agent-team@0.5.7     ← 团队指挥台
…\profiles\web\node_modules\dsh-dev-workbench@0.1.0  ← 开发工作台
```

### 各自做什么

| | 团队指挥台 | 开发工作台 |
|---|---|---|
| 视图页签 | 管理总览 / **当前项目** / P0项目准备 / 模型分派 | 看板 / 列表 |
| 后端路由 | `/api/agent-team`、`/api/agent-team/model-dispatch` | `/api/dsh-dev-workbench/requirements` |
| 能力 | `task-acceptance`、`overview`、`attention`、`p0-contract-v1`、`org-model`、`org-dispatch` …（11 项） | 需求 CRUD、看板拖拽、优先级、迭代概览 |
| 数据源 | 真实任务账本 `projects\<slug>\tasks.json` | `dsh-dev-workbench/requirements.json` |
| 写入 | `.agent-team-manager\management.json`（验收记录） | `requirements.json` |
| localStorage 键 | `dsh-agent-team.manager.v1` | 无 |

**团队指挥台 = 管 Agent 团队的真实任务、交付、审核和验收。**
**开发工作台 = 一个通用的需求/看板工具**（README 自述：管理开发需求与任务，看板、列表、优先级和完成进度，需要时再打开 AI 对话）。

### 有没有冲突

**没有。** 逐项验过：

| 检查项 | 结果 |
|---|---|
| 共享的 API 路由 | **无** |
| 共享的 localStorage 键 | **无** |
| 共享的数据文件 | **无** |

---

## 开发工作台的实际使用情况

它的数据在 `%APPDATA%\dsh-desktop\harness\dsh-dev-workbench\requirements.json`，
**788 B，最后修改 11-12 09:23** —— 12 天前建的，**之后再没动过**。

里面只有 2 条需求：

| 标题 | 状态 | 优先级 |
|---|---|---|
| AI自动回复的功能修复 | doing | high |
| 同步其他agent的消息 | todo | medium |

也就是说：**它是一个早已建好、之后闲置的工作台。**

---

## 那"两个"该怎么处理

取决于你的意图，三种情况：

### 情况 A：开发工作台是历史遗留，不需要了 → 可以卸载

它 12 天没动过，只有 2 条需求。卸载不影响团队指挥台。

```
dsh plugin --profile web remove dsh-dev-workbench
```

> 卸载前先确认那 2 条需求要不要保留 —— 卸载插件按其 README 的说法**不会删除数据**，
> `requirements.json` 会留在磁盘上。

### 情况 B：两个都要用 → 不用管，它们互不干扰

侧边栏各占一条，本来就是两个不同用途的东西。

### 情况 C：想要"一个"工作台 → 这是**产品问题**，不是配置问题

如果你的诉求是"团队指挥台应该把开发工作台的看板能力吸收进去"，
那需要改 `src/client.js`（团队指挥台现在只有 4 个页签，没有看板/列表视图），
不是换个开关。

---

## 一个和当前任务相关的发现

**团队指挥台现在打开时停在哪一屏，取决于 `dsh-agent-team.manager.v1`。**

当前值：

```json
{"mode":"model","workspaceId":"24730db3-5382-4239-b570-8ab946ad1bd5"}
```

`mode` 是 **`model`（模型分派）**，不是 `project`（当前项目）。
而**待决定横幅和「查看交付并验收」按钮只存在于 `project` 视图**
（`src/client.js:1749` 起，`mode === 'project' ? ... : null`）。

所以进「团队指挥台」后，要看到「待你决定：N 项」，需要**点顶部的「当前项目」**。
这是界面按记忆恢复上次视图的正常行为，不是故障。

顶部四个按钮（`src/client.js:1743`）：
管理总览 / **当前项目** / P0项目准备 / 模型分派。
