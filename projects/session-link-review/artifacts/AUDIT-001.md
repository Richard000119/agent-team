# AUDIT-001 源码与会话能力复核

复核日期：2026-11-25（Asia/Shanghai）。执行身份：Codex 子 agent `/root/workspace_review`，任务 assignee `codex-workspace-review`。本轮没有创建 DSH 会话，没有模型调用，没有部署或源码变更。

## 裁定

当前系统已超出根 README 所述的纯 CLI tracker：已有工作台、真实会话观察、组织绑定、主会话指令投递、父子成员控制和受控模型分派源码。用户希望的普通会话创建及双向通信尚无完整、独立、经真实宿主验证的产品闭环。不能说底层创建和发送完全不存在，也不能宣布普通会话互通已交付。

| 能力 | 源码事实 | 裁定 |
|---|---|---|
| 普通主会话创建 | `plugin/dsh-agent-team/src/client.js:1508-1511` 调用 `service.ensureSession({folder})` | 已有入口，但受 tracker 工作区限制，创建后是否新建/复用及绑定持久化需宿主验收 |
| 控制台向普通根会话发指令 | `client.js:1523-1533` 调用 `ctx.remote.session.prompt`；`org-model.js:1008-1012,1056-1062` 调用 `sessionController.prompt` | 已有实现；accepted 只能证明宿主收件，不能代表业务完成 |
| 向子成员发消息 | `src/index.js:145-170`；`org-model.js:510-538` 检查直接父子关系 | 已有实现，不能作为任意普通主会话通信通道 |
| 普通会话之间双向通信 | `org-model.js:981-1023` target 为 commander 或项目角色，无 overall-commander 投递分支 | 没有完整的项目指挥→总指挥回复、关联及闭环入口 |
| 模型子会话启动 | `src/model-dispatch-api.js:50-55` dispatch 及未知状态；`src/index.js:425-445` signal 修复接线 | 源码存在，真实运行闭环仍未证明，独立于普通主会话通信 |

## 审查结果

### 中等：宿主接收与本地回执之间存在重复执行窗口

**文件位置：** `plugin/dsh-agent-team/src/org-model.js:1057`、`:1100`、`:384-388`。

宿主 prompt 先执行，随后 rememberDispatch，再由 orgStore 将状态写文件。宿主接受后若文件写失败或进程中断，重试 requestId 会缺少已接收记录，可能再次执行。本轮为源码审查结论，未执行故障注入。

问题代码形状：
```js
await mainPrompt().prompt(spec, signal)
rememberDispatch(data, requestId, fingerprint, response)
// mutate 稍后才 writeFile + rename
```

修复建议：先持久化 outbox reservation，再投递；接收但落盘失败保留 unknown 并查证，不能自动重新发送。宿主若无持久去重能力，应明确 at-least-once/unknown 边界，不能宣称 exactly-once。

### 中等：组织存储序列化只限单实例

**文件位置：** `plugin/dsh-agent-team/src/org-model.js:330-333,375-392`。

`chain = Promise.resolve()` 属于每个 orgStore 实例。多个实例/进程指向同一 org.json 时，read-modify-write 可能覆盖更新，原子 rename 只能防止半文件，不能防止丢更新。

修复建议：新会话通信层采用共享事务存储或跨进程锁；对存量 orgStore 的并发能力按单宿主实例描述。本项为设计边界风险，未证明当前单实例路径已发生损坏。

### 低：入口、实际能力与文档描述不同步

**文件位置：** `README.md`、`plugin/dsh-agent-team/src/client.js:1503-1511`。

根文档仍主要描述 CLI MVP；普通会话创建、恢复和根会话发送同时受 writable() 的 tracker 限制。尚不能面向所有已注册普通工作区提供同样入口。

修复建议：先定义普通主会话能力矩阵和支持工作区范围；将会话能力门控与账本写权限分别建模，并更新文档。

## 验证与历史证据

本 agent 只读核实源码及报告，没有重复执行测试。Commander 原始验证与安装文件 hash 比对汇总见同目录 `commander-verification.md`；落盘 hash 一致或差异均不证明当前进程加载状态。以下本轮测试结果来自 Commander 同轮实际运行消息，发布前应由 Commander 保存原始日志并独立验证：

- JS 全量 exit 1：`evidence-index` 用例“绝对路径、父级越界与符号链接逃逸判 invalid-path”发生 ENOTEMPTY 清理错误。
- Python 全量 37 例 error 1：`test_reports_and_lock_symlink_escape`，WinError145；独立 12 例复跑仍出现该清理错误。
- 当前不能引用历史全绿作为本轮通过。清理失败也不足以直接认定路径防护生产逻辑缺陷，需要保留断言与 cleanup 分段证据。

历史报告 `tools/workbench-v11/artifacts/P4-013-minimax-followup.md` 记载 signal 修复仅源码落地、未部署、未完成真实模型闭环。其“额度仍完整”与 `P4-011-d3-real-dispatch.md` / `P4-012-legacy-inventory.md` 中“已用 1/1”的记录有冲突；修复前未触发供应商推理，不等于自动恢复用户授权次数。不得自行重试真实调用。

## 下一步安排建议

1. 先保存当前审查与测试基线，区分源码、实装和真实宿主三个证据层级；隔离修复 Windows symlink 清理问题。
2. architect 输出普通主会话最小闭环契约：创建或显式复用、稳定绑定、A→B 发送、B→A 关联回复、状态查询、重启恢复；来源/目标/工作区、messageId、correlationId、requestId 必须明确。
3. 复用宿主普通会话 API，避免绕行模型分派或伪装父子关系。先做宿主无模型能力探针，再实现持久 outbox/inbox、状态机和 UI。
4. 增加可验证的幂等、未知状态、目标失效、超时和并发回归；在隔离数据上完成模块测试及独立 review。
5. 真实宿主验收应单独列任务，使用明确授权的会话/模型调用范围，以创建、双向回执、重启恢复的真实证据裁定交付；未获新的调用许可前不重复 D-3。

本 task 应提交 review，由 Commander 独立核验后解锁 PLAN-001。源码问题及新功能本轮不擅自实现。


