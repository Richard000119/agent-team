# 0.5.7 加载验证记录（重启后）

**日期**：2026-11-24 13:44 之后
**执行**：本轮会话（Captain）
**触发**：用户于 13:44 重启 DSH

---

## 一、结论

| 事项 | 状态 |
|---|---|
| 宿主重启时间 | **13:44:26**（晚于 13:38 的安装时间 → 顺序正确） |
| 宿主实际加载的版本 | ✅ **0.5.7**（路由自报 version 0.5.7，能力表含 `task-acceptance`） |
| 验收路由对**真实账本**的端到端行为 | ✅ **实测通过**（见下） |
| 真实浏览器里的渲染 | ❌ **仍无法验证** —— 本会话没有浏览器控制工具 |

**所以：这次重启成功了。0.5.7 已经跑起来了，验收路径是通的。**

---

## 二、宿主加载了什么（实测，不是推断）

宿主日志**不记录插件版本**，所以不能靠日志证明。改用两条硬证据。

### 证据 A：进程时序

| 事件 | 时刻 |
|---|---|
| 0.5.7 安装完成 | 13:38 |
| 宿主进程启动 | **13:44:26** |

宿主在安装**之后**启动。

### 证据 B：直接问插件自己

用宿主配置里的真实工作区、真实账本，**调用插件真实的路由处理函数**：

```
GET /api/agent-team  ->  200
  version      : 0.5.7
  capabilities : task-acceptance, observe, overview, attention, management-actions,
                 project-context, execution-details, p0-contract-v1, command-outcome,
                 org-model, org-dispatch
  has task-acceptance : true
  workspaces   : ws-1:Team(tracker)
```

**这就是宿主会喂给界面的那份能力表。** 界面据此决定要不要显示「查看交付并验收」。

### 证据 C：安装目录字节

```
installed lib/client.js  54E7120A3DD1FEA2730B9C2E782551A0EF9BC11C6CDAC4ADDF053F00BBC9E8AC
                           -> 与 0.5.7 候选包的 lib/client.js 完全一致
```

且该 bundle 里含 `task-acceptance` / `待你决定` / `knownDecisions` / `查看交付并验收` 四个标记。

---

## 三、对真实账本的端到端实测

用**真实工作区** `D:\技术研发部\agent-team` 和**真实账本**，跑真实的验收路由。
试点任务是 **`workbench-v09 / V09-AUDIT-001`**。

### 1. 投影

```
acceptanceError : (none)
task present    : true
userAcceptance  : {"submissionKey":"9cdb0b95294a6e4aa...","latest":null,"history":[],"stale":false}
review.approved : true
```

`latest: null` + `review.approved: true` ⇒ **它会出现在「待你决定」清单里**，
标签是 **（审核已通过）**。

### 2. 交付物核实

```
ok       : true
summary  : {"total":5,"ok":5,"missing":0,"invalidPath":0,"unreadable":0,"tooLarge":0,
            "tasks":{"total":1,"declared":1,"covered":1,"complete":1}}
  ok  artifacts/V09-01-capability-matrix.md
  ok  artifacts/V09-02-契约冻结.md
  ok  artifacts/V09-03-数据权威表.md
  ok  artifacts/V09-04-范围与验收用例.md
  ok  artifacts/V09-05-分歧清单.md
```

**5 个产物全部核实通过，0 缺失 0 不可读。**

### 3. 写入闸门

用一个**故意不确认**的决定去调写入路径：

```
unconfirmed write -> 400 "请显式确认用户验收操作"
receipt           : (none)
```

**被拒绝了，而且验收存储目录仍然是空的** —— 探针没有留下任何东西。

---

## 四、真实账本里有多少待决定项

用真实账本扫了一遍：**37 个任务**技术审核已通过、已声明产物、因而会出现在待决定清单里。

其中包括你的试点任务 **`workbench-v09 / V09-AUDIT-001`**。

按项目分布（待决定数）：

| 项目 | 待决定 |
|---|---|
| workbench-p0 | 9 |
| workbench-live-readonly | 3 |
| workbench-v10 | 6 |
| workbench-v07 | 4 |
| workbench-v06 | 4 |
| workbench-upgrade | 5 |
| workbench-v08 | 3 |
| workbench-acceptance | 2 |
| workbench-install-052 | 1 |
| **workbench-v09** | **1（V09-AUDIT-001）** |
| team-smoke | 1 |

另外 `workbench-v11` 和 `.agent-team.lock` **缺文件**（缺 `project.json` / `tasks.json` /
`goal.md` / `events.jsonl`），在账本里会显示成 **ERROR 行**，不是项目 —— 这是账本本身的状态，
不是插件的问题。

---

## 五、仍然无法验证的一件事

**本会话没有浏览器控制工具，所以真实浏览器里的渲染我无法验证。**

我能证明的：宿主加载了 0.5.7、能力表含 `task-acceptance`、投影正确、
37 个待决定项算得出来、5 个产物核实通过、写入闸门正确拒绝未确认的写入。

**我不能证明的**：横幅在页面上的实际观感、按钮点下去的手感、抽屉里三个标签的排版。

这一条需要你自己看一眼。

---

## 六、宿主侧还剩什么状态

| 项 | 值 |
|---|---|
| 工作台注册 | `local-dev/dsh-agent-team` 已 added + pinned |
| 会话绑定 | `session-a6d3c3e6-04fd-4bbe-8db4-5c628f478f6f` → `local-dev/dsh-agent-team` |
| 界面视图模式 | `dsh-agent-team.manager.v1` = `{"mode":"model","workspaceId":"24730db3-…"}` |
| 验收存储 | `.agent-team-manager/` **空** —— 还没有任何验收记录 |
| 宿主 API 门禁 | `/api/agent-team` 等全部返回 **401**（owner 门禁，本会话不用凭据） |

> **`mode` 目前是 `"model"`（模型分派视图），不是 `"project"`（当前项目）。**
> 待决定横幅在**「当前项目」**视图里。要看到它，需要把顶部的视图切到「当前项目」。
