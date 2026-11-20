# 当前子 Agent 模型分配要求

本记录依据用户最近两次直接指定，覆盖旧的模型默认继承或统一分配规则。

| 工作类型 | provider/channel 标识（用户提供，未核目录） | model 标识（用户提供，未核目录） |
| --- | --- | --- |
| 代码编写、基础实现及相应返修 | localhost | MiniMax-M3 |
| 项目协调、方案分析、独立审核、验收 | qwen-token-plan-cn | deepseek-v4.1-flash |

## 执行边界

- 这是目标分配规则，不是实际模型切换或调用成功证据。
- 当前主会话可调用的 subagent、subagent_fork、send_message 工具没有 provider/model 设置参数；不得编造参数或靠提示词声称切模。
- 未验证既有子会话的有效配置和实际请求模型；不得称为已按新规则执行或降费已生效。
- 不为绕过本要求而用当前未确认路由唤醒项目指挥官、Worker 或 Reviewer。不使用显式请求限定的 workflow/Ralph 工具绕过限制。
- 不修改全局主会话默认模型，不读取凭证，不擅改运行会话持久化数据，不自动创建收费探针。
- 下一次实际分派必须先由支持 per-session/per-activation 选模的正规入口设置上述精确组合，并核实有效配置；不能假定仅有 GUI 一定存在某个可用切换设置。

## 继续处理后的只读核查

用户随后要求继续处理；已恢复项目目标，但不将“继续”解释为撤销指定模型分工。

已读取保存的官方工具实现，发现标准 subagent 实际支持条件式选模，而非系统完全不支持：

- model-evidence/dsh-tool-subagent/lib/index.js:360、405–406：由 modelSelectionSettings 与捕获的 session policy 决定是否向模型暴露 provider/model 等字段。
- 同文件:538–557：设置服务存在且 enabled/allowedModels 有效时，fresh root session 可捕获策略；子会话可继承父策略。
- 同文件:542、551–553：已存在会话不能假定仅修改全局设置就获得新策略；须按公开会话组合机制确认工具定义实际更新。
- model-evidence/dsh-tool-subagent/lib/model-selection-settings.js:43–45、55–63：Host 设置提供 enabled（默认 false）及 allowedModels 精确 provider/model 对。

这只证明所保存版本具备能力，不证明当前运行 Host 已启用、渠道名称是目录有效 ID、现会话工具已获得该策略，或 GUI 具体有哪个开关。当前可调用工具定义仍无 provider/model/list_subagent_models，因此不能直接传隐藏参数。下一步应核定正规 Host 工具插件的选模设置/会话策略配置入口；不为此改 archive、偷改会话事件或使用未审候选路由创建子会话。

## 当前交接点

- MODEL-002 M2-R1 修复已正式重提，任务等待原独立 Reviewer 复审；尚未复审通过。
- 冻结候选以 artifacts/model-dispatch-m2r1-hashes.json 为准。
- 实施证据为 artifacts/model-dispatch-m2r1-implementation.md；目标测试14项通过由原Worker报告，不能当独审结论。
- 在配置核实前不唤醒原Reviewer；不得把暂停误报为已完成或永久技术不可能。
- 后续 MODEL-003、集成、最终QA和运行分派验收仍未完成。
