# 项目映射确认清单（需要你逐条确认）

日期：2026-11-23
来源：`projects/workbench-v10/mappings.json`（阶段二 P2-002 产物，**未经人工确认**）
状态：**已确认（2026-11-24）—— 确认的是意图，尚未写入任何映射存储**

---

## 一、这张表在解决什么问题

阶段二要给每个项目一个**稳定身份**（`projectId`）。问题是：现在的账本物理上按 `projects/<目录名>/` 存放，一共 12 个目录。

**这里有个容易做错的决定**：如果按"一个目录 = 一个项目"自动派生，会得到 **12 个 Project**。但这 12 个目录其实是**同一个工作台项目的 12 条业务线**（P0 底座、v06/v07/v08/v09 各轮迭代、验收、安装验证、以及一个 smoke 测试和一个 Todo 模板）。

派生工具给出的结果是：**1 个 Project + 12 个 Mission**。

| 指标 | 值 |
|---|---|
| 旧账本目录（legacySlug）数 | **12** |
| 唯一 projectId | **1** |
| 唯一 missionId | **12** |
| 唯一 (projectId, legacySlug) 组合 | **12**（无歧义） |
| Project 名称 | 未知（`PROJECT_NAME_NOT_IN_LEDGER`）—— 账本里没有这个字段 |
| workspaceId | **未知**（`WORKSPACE_ID_NOT_HOST_PROVIDED`）—— 宿主没给，工具拒绝用目录名冒充 |

> ⚠️ **两个"未知"不是 bug，是刻意的**：工具明确拒绝拿目录名或路径冒充 workspaceId，因为那会让身份绑定到"文件夹长什么样"而不是"这是哪个工作区"。宿主提供真实 workspaceId 后，需要走一次显式的 rebind 迁移（新代际），**不能就地改写既有 projectId**。

---

## 二、逐条确认表

下面 12 条就是全部内容。**每条只需要你回答一个问题**：这条业务线的名字对不对？

| # | legacySlug（现在的目录名） | projectId | missionId | 状态 | 建议显示名 | 你的确认 |
|---|---|---|---|---|---|---|
| 1 | `team-smoke` | `9db3a25d…09ff` | `3c1ceafe…e176` | completed | （示例/冒烟测试） | ☐ |
| 2 | `todo-api` | `9db3a25d…09ff` | `da59d7d2…f557` | active | （模板示例） | ☐ |
| 3 | `workbench-acceptance` | `9db3a25d…09ff` | `a6aea467…2b53` | active | 用户验收闭环 | ☐ |
| 4 | `workbench-install-052` | `9db3a25d…09ff` | `d696f4a5…d010bc` | active | 安装验证 0.5.2 | ☐ |
| 5 | `workbench-live-readonly` | `9db3a25d…09ff` | `99568bf6…bfed2` | completed | 已装候选包只读核验 | ☐ |
| 6 | `workbench-p0` | `9db3a25d…09ff` | `28fa76e2…8ca` | completed | P0 只读底座 | ☐ |
| 7 | `workbench-upgrade` | `9db3a25d…09ff` | `d3ff587e…78eb4` | completed | 工作台升级需求 | ☐ |
| 8 | `workbench-v06` | `9db3a25d…09ff` | `8c7fadbc…f368f` | completed | v0.6 数据与证据链 | ☐ |
| 9 | `workbench-v07` | `9db3a25d…09ff` | `2125ec7f…0a13e5` | completed | v0.7 命令结局 | ☐ |
| 10 | `workbench-v08` | `9db3a25d…09ff` | `ebdfd022…4c757` | completed | v0.8 组织模型 | ☐ |
| 11 | `workbench-v09` | `9db3a25d…09ff` | `863dd511…de09e3` | completed | v0.9 现状核验 | ☐ |
| 12 | `workbench-v10` | `9db3a25d…09ff` | `d9c462ee…f771` | active | v0.10 核心关联模型 | ☐ |

（表中省略号仅为可读性，完整 ID 在 `projects/workbench-v10/mappings.json` 中。）

---

## 三、三个问题已确认（2026-11-24）

你的回答：**按建议直接定。**

| 问题 | 确认结果 |
|---|---|
| **Q1｜Project 叫什么名字？** | **「工作台验收」** |
| **Q2｜`team-smoke` 和 `todo-api` 怎么处置？** | **归档排除**（标记 `archived` / `excluded`，**不删除**——删除会破坏事件流的历史连续性） |
| **Q3｜12 条业务线按什么顺序排？** | **按阶段一 → 阶段六**（而不是按字母排，也不是按"最近活跃"排） |

### Q1：Project 显示名

| 字段 | 值 |
|---|---|
| Project 名称 | **工作台验收** |
| projectId | `9db3a25d-9880-5287-a46b-972ddece09ff`（沿用推导结果，不重新生成） |

### Q2：两条测试脚手架的处置

| legacySlug | 处置 | 原因 |
|---|---|---|
| `team-smoke` | **归档排除** | 验证分层 Agent 链路的冒烟测试，不是业务线 |
| `todo-api` | **归档排除** | CLI 自带的 Todo 模板示例（`seed-demo` 专用），不是业务线 |

处置方式是**标记**（`archived` / `excluded`），**不是删除**。理由：这两个目录下的任务与事件是历史的一部分，删除会切断事件流的时间连续性，也让"这个项目以前跑过什么"变得无法追溯。

### Q3：排序

12 条业务线按**阶段顺序**排，不按字母排，也不按"最近活跃"排：

| 顺序 | legacySlug | 建议显示名 | 阶段 |
|---|---|---|---|
| 1 | `workbench-v06` | v0.6 数据与证据链 | 阶段二 底座 |
| 2 | `workbench-v07` | v0.7 命令结局 | 阶段二 底座 |
| 3 | `workbench-v08` | v0.8 组织模型 | 阶段二 底座 |
| 4 | `workbench-v09` | v0.9 现状核验 | 阶段一 现状核验与契约冻结 |
| 5 | `workbench-v10` | v0.10 核心关联模型 | 阶段二 核心关联模型 |
| 6 | `workbench-acceptance` | 用户验收闭环 | 阶段三 最小用户验收路径 |
| 7 | `workbench-install-052` | 安装验证 0.5.2 | 阶段五/六 安装与验证 |
| 8 | `workbench-live-readonly` | 已装候选包只读核验 | 阶段五/六 安装与验证 |
| 9 | `workbench-p0` | P0 只读底座 | 阶段五 全局管理 |
| 10 | `workbench-upgrade` | 工作台升级需求 | 阶段五 全局管理 |
| — | `team-smoke` | （归档排除） | — |
| — | `todo-api` | （归档排除） | — |

> 归档的两条**不进入排序**，但在历史视图里仍然可见。

### 确认之后仍未自动发生的事

确认的是**意图**，不是**落地**。以下三件事**仍未做**，需要阶段二接手时执行：

1. 把 12 条 Mission 写入正式映射存储（带显示名、阶段顺序、`archived`/`excluded` 标记）。
2. 补上 Project 的显示名「工作台验收」。
3. 等宿主提供真实 workspaceId 后执行一次显式 rebind（生成新代际的 projectId，**不改写**现有 ID）。

> 我**没有**写入 `projects/workbench-v10/mappings.json`：该文件是并发执行者未评审的在制品，本轮不该由我改动。确认结论已完整记入本文件，阶段二可直接据此落地。

---

## 四、我**没有**做的事

- **没有**把这份预览写入任何映射存储。`mappings.json` 目前仍是工具生成的**推导结果**。**你已确认的是意图**（见第三节），落地由阶段二执行。
- **没有**自动把 12 个 legacySlug 派生为 12 个 Project。
- **没有**动 `projects/<slug>/` 下任何账本文件 —— 物理存放位置保持不变，映射只是逻辑身份。
- **没有**动 `p0.sqlite3` —— 绑定数、身份数、请求数与核验时一致。

---

## 五、确认之后会发生什么

**你已确认（2026-11-24）**，阶段二接下来会：

1. 把 12 条 Mission 写入正式映射（带上你确认的显示名、排序、`archived`/`excluded` 标记）。
2. 补上 Project 的显示名。
3. 等宿主提供真实 workspaceId 后，执行一次显式 rebind（生成新代际的 projectId，**不改写**现有 ID，保留映射历史）。

阶段二可以继续做不依赖这张表的部分（存储层、适配器、测试）。身份落地这一步现在**已经解锁**，等阶段二接手时执行。

---

## 六、相关文件

| 文件 | 作用 |
|---|---|
| `projects/workbench-v10/mappings.json` | 推导结果（未确认） |
| `projects/workbench-v10/reports/p2-002-mappings.md` | 同一份映射的可读版 |
| `projects/workbench-v10/artifacts/P2-002-mapping.md` | 阶段二映射设计说明 |
| `projects/workbench-v09/reports/V09-AUDIT-001-errata.md` | 勘误补充（含本映射的处置建议 S5） |
