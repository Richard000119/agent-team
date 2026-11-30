# 自动同步与宿主唤醒接入设计

日期 2026-11-30。执行任务为 `projects/sync-wake` 的 SW-001。

## 现状

`background-sweeps.js` 已通过 `pollEvery` 提供宿主内防重入轮询、报告投递和派发队列。`session-delivery.js` 使用 `sessionController.prompt` 的 queue 模式唤醒普通根会话，并返回 accepted、rejected 或 unknown。`index.js` 在插件 effect 中启动和清理后台轮询。当前扫描没有读取 CLI 任务变更并同步 `.Codex/tasks/board.json`，也没有针对这些变更的持久唤醒 outbox。

当前真实宿主监听 43129，但未认证访问主 API 返回 401。源码测试与真实宿主加载分别留证。安装通过常规 Plugin Manager，避免在用户活跃交互时抢占 UI 或重启。

## 实现方案

新增 `src/ledger-sync-wake.js`，从已授权且已启用的工作区上下文获得根路径，读取其 projects 账本、事件和看板。复用 `store-file-lock.js` 串行化同一根的同步过程，更新采用同目录临时文件与原子替换。其他看板写入者须使用同一锁，否则能力中披露并发写入限制。扫描只处理明确映射到该根 projects 下的 execution_ledger，检查规范化路径仍在根内。缺文件、损坏 JSON、未知状态报告原因并保留原文件。

用 execution_task_id 匹配任务，缺字段时回退看板 id。同步 execution_status、执行者和执行更新时间，保留用户输入、验收、依赖、角色计划。in_progress 的阶段沿既有任务角色判断，无法确定时保留原阶段并暴露待确认。review 对应 Reviewing。completed 记录执行审核已通过，保留发布门，仅按明确项目发布规则设置 Released，避免将技术审核等同发布。不要根据旧 assignee 推测在线状态，不重领任务。

首次运行建立持久基线并同步差异，历史事件不主动唤醒。后续账本有效变更产生稳定事件指纹，合并同一 Commander 的 review、blocked、completed 摘要。消息包含根、项目、任务、最新账本状态、证据位置及下一动作，明确要求 Commander 从账本续跑和独立审查。

持久状态保存在工作区 `.agent-team-manager/`，包含扫描游标与 outbox。事件键绑定真实 commander sessionId 及绑定 generation。投递前重核绑定未变化并持久写 dispatching，随后调用 createSessionDelivery.deliver。accepted 落为已接收，unknown 保留原 requestId 等待查证。进程恢复时残留 dispatching 归为 unknown，避免可能已接收的消息被自动再次提交。rejected 记录明确失败原因并等待可判定的恢复操作。传递 accepted 仅表明宿主接收。

## 接线与能力

`background-sweeps.js` 新增同步扫描方法和 timer，保持 effect 清理生命周期。`index.js` 注入工作区上下文和现有 binding 解析，GET `/api/agent-team` 暴露实际 sync/wake 能力和原因。新增配置显式启用同步和唤醒，配置声明、默认值及文档一致。启用自动唤醒须具备实际 host prompt、可写持久存储、真实绑定与 timer 生命周期。多工作区逐根处理，单根失败不阻断其他根。独立同步也可在唤醒不可用时运行。

## 文件归属

- 新增 `plugin/dsh-agent-team/src/ledger-sync-wake.js`。
- 修改 `plugin/dsh-agent-team/src/background-sweeps.js`、`src/index.js` 和现有配置声明文件。
- 新增相应 `test/ledger-sync-wake.test.js`，按现有 suite 清单接入。
- 更新 README、调度说明及常规打包清单中必要的新增模块。

复用现有依赖，不新增独立守护进程或模型凭据。Coder 在实现前核实上下文与 binding 实际数据结构。

## 验收

1. 临时根中复现 WB-NEXT-014/016，同步 execution_status，保留技术审核与宿主发布门区别，重复扫描无重复写入。
2. 首次扫描只建立基线。随后一次有效提交或审核触发一次持久 outbox，宿主 mock 收到稳定 requestId 和 queue 内容。
3. 重复扫描、并发扫描、插件重启均避免重复 accepted 消息。模拟投递前后崩溃，含糊结果保持 unknown。
4. 缺绑定、绑定变化、缺 host、存储损坏、未知状态及越界 ledger 均给出原因，不造成误投递或任务状态破坏。
5. busy 根通过 queue 接收，运行效果由真实宿主现场验证。timer 关闭后停止扫描。
6. 多工作区按授权隔离，一个根失败不影响其他根。包体包含新模块，lint 与定向测试通过。
7. 真实宿主常规安装加载后，读取实际能力，临时测试项目提交一次事件，采集 outbox、accepted 回执、目标会话新回合及审核接续证据。若宿主安装或重启受当前交互阻塞，报告明确未验证项。
