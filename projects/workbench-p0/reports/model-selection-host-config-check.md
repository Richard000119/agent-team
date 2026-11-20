# 子 Agent 选模：当前宿主配置只读核查

## 实际核查

- 读取 profile web/cordis.yml：根文件为空组合入口，要求编辑 cordis.patch.yml；没有修改。
- 对当前 web/cordis.patch.yml 定向搜索：标准 subagent 行已存在 modelSelectionSettings:true。
- 对用户目录 .agent-presets 的 yml 定向搜索：wsl-standard:138、wsl-ptc:138、wsl-cordis:131、redteam:322 同样已开启工具层 modelSelectionSettings。
- 读取 web/package.json：由 dsh-base、dsh-web-app 等 bundle 组成，patchReload=live；这不证明模型设置已启用或本会话会获得策略。
- 已保存官方工具实现中，Host subagentModelSelection 设置服务的 enabled 默认 false、allowedModels 默认空；session policy 在新根会话建立时捕获，也可由父会话继承。仅工具层开关为 true 不足以使已有会话出现参数。

## 本轮配置推进

已读取当前 profile 配置模型段，确认用户提供的两个 provider/model 字面 ID 均已在配置模型表中声明（不是实时目录或调用证明）。现有 agent-default-model 配置为 localhost/MiniMax-M3，本轮未改动，不能据此推断本主会话或已有子会话实际模型。

已先备份 profile patch，再在正规 cordis.patch.yml 追加 Host 设置服务 @deepseek-ai/dsh-tool-subagent/model-selection-settings，enabled:true，allowedModels 精确包含 localhost/MiniMax-M3 与 qwen-token-plan-cn/deepseek-v4.1-flash；未改应用 archive、主模型或其他 provider 设置。再次定向 grep 确认该段已落盘。

这表示配置已写入，不等于运行加载成功或现有会话策略更新。当前工具定义依然无 provider/model 参数，尚未创建任何子会话或付费探针。后续需核实 Host 重载和会话组合，若旧会话无法获得策略则用正规新根会话捕获，不手改 session policy 事件。

## 当前结论

不能再笼统认为缺工具层 modelSelectionSettings 配置：至少所核 profile/preset 已有此项。剩余需核 Host 设置 enabled/allowedModels 的有效值、运行会话的 policy 与实际加载组合。当前工具参数仍无 provider/model，不可伪造隐藏参数。

未读取凭证、desktop-storage 内容或会话私有事件；未编辑 Host/preset/archive；未启动其他模型的 Agent，未调用付费探针。未核实当前渠道目录中两个用户指定 route 的有效性。profile/preset 文件属于配置证据，不是运行会话模型证据。

下一步优先从 GUI 的插件/设置查看 subagent model selection 对应设置项（具体中文标题未核），确认 enabled 与两个精确 allowedModels route；不得再盲目添加重复工具或要求不必要的 runtime hash。若需要新会话捕获策略，要保留当前账本交接并明确新会话要求，不能承诺旧会话自动继承新设置。
