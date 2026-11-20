# P0开发Commander执行记录

## 授权与范围

用户已授权将已审方案任务分发执行，并希望按模型专长使用不同模型。本轮实施P0-A只读兼容底座及P0-B小白概览、背景草稿、结构化计划；不自动进入P1投递/切模/无人值守调度。旧分析任务组workbench-upgrade保持归档。

## 真实会话

- 工程Lead：85cee3d8-343f-4793-8df4-d6150ba7e674，Commander实际subagent创建，简报已交付。
- ARCH-001 Worker：7125b05f-9b85-4e4a-b138-738228dfba15，Commander实际创建，Worker已自行prompt/start并session_trace确认直属。11:42:20提交review，契约hash BD20A29EC602393EE81C4FDA16A0E5954F3993DA02B0DC8F1A1B47EA4BB81DEB。
- ARCH-001 Reviewer：c6eddbf3-7820-4d79-a23b-46314278e7e5，11:46:18真实approve。通过的是设计契约，不是产品实现测试。
- BACK-001 Worker：00aeeb5b-ac24-4f62-87e2-d3c08415d10a，真实已领取，独占contract/adapter/Python/store/共享fixtures。
- FRONT-001 Worker：7ce20954-5b7d-4cd3-8c30-c508b78d8576，真实已领取，独占client/lib及前端测试，不写后端fixture。
- MODEL-001 Worker：982f6f2f-54d8-4ba4-93a8-c37cb74e809f，真实已领取，仅只读核宿主真实模型目录/创建配置/actual回读；用户新增要求真实下发必须具备模型选择，不能用expectedModel冒充。模型专项门独立追踪不阻底座；尚未证实接口或切模。
- QA Lead：08a0d83a-cee3-45d9-b0a6-5ba40eee3e7b，Commander实际创建，仅准备QA门，未代领。
- 实现成员尚待正式创建，不以角色名冒充已执行。

## 源码保护

首次git status失败：工作区不是Git仓库，退出1，后续create未执行。已调查并改用可恢复目录副本。

Commander使用Copy-Item将plugin/dsh-agent-team完整复制到本项目baseline-plugin，递归逐文件SHA256比对34份一致；源和目标均为已解析绝对目录。无覆盖已有baseline，无删除/安装包修改。源代码修改在ARCH独立审核后按独占文件责任放行。

## 模型事实

当前subagent工具schema不含provider/model选择参数，已分派会话由宿主配置推理；尚无独立实际模型回读，不宣称多模型配置已生效。Lead静态检查未见模型目录/切换/actualModel接口，这不等于宿主绝无能力。P0保留unknown和禁用，不凭模型名称推测运行事实，不调用无授权workflow。

## 开发前技术发现

- manager-store Promise串行链不能证明跨进程CAS；ARCH将冻结独立bundled Python sqlite3事务方案。
- 原有host.test可能导入安装profile并在环境缺失时skip，必须补工作区候选源码测试。
- workspace缺schemastery依赖，记录ERR_MODULE_NOT_FOUND；不以旧安装index测试代替新源码验证。
- package files只含src/bridge.py，若新增Python存储脚本必须同步发布白名单。
- 当前HTML是有限任务示例；正式P0须完整Task数组/字段和DAG，不能照搬仅B编辑。

最终测试/安装/GUI结果尚未发生，不在本记录预先宣称。

## 用户成本与质量策略

历史错误策略（已撤销）：此前将用户要求写成“尽可能使用主会话模型、默认继承主会话provider/model”，属于错误理解，不再适用；此前路由该策略的消息不能作为当前执行依据。

当前用户明确优先策略：主会话只当Commander，负责分派、协调和验收；实现、研究及专业交付写作均下发实际子Agent完成，尽可能不用主会话模型承担专业执行以降低开销。优先从已核实可用且能力足够的低成本模型选择子任务路由，不默认继承主会话模型。模型可用性、价格或用量证据未知时明确标unknown，不能据名称推断最低成本；实际Worker路由未回读不得声称已选定、已切换或已生效。复用现有成员会话，保留必要独立审核，避免重复协调、研究及无理由重跑；不自动付费升级，不为选型发起付费生成探针。

MODEL-002/003后续分派显式允许选择已核实的provider/model，通过受控精确route与单请求agentOptions执行，不默认主模型；权限、allowlist、prepare-confirm、幂等及tool preflight照常生效。selectModel存在全局默认副作用，禁止作为分派选择手段；不允许静默fallback或自动付费升级。模型dispatch属独立授权功能，与P0只读/草稿命名空间和零控制门隔离，不能把P0零控制规则误套到明确授权的模型dispatch。此更新只纠正策略，不宣称MODEL研究已独审或任何Worker模型已实际切换。

## 模型专项新证据（待专项独审）

MODEL Worker只读公开源码发现SessionController/remote.session modelCatalog及subagents.startActivation的request.agentOptions provider/model支持；当前functions.subagent无参数不能推断宿主不支持。selectModel另有保存全局默认副作用，指挥台分派应优先每请求agentOptions，不调用它改变全局。目录尚未实际查询，lastUsed仅请求/header配置证据，next不等于actual。专项交付前不称多模型已可运行；后续独立实现并验证明确失败不静默fallback。

## 前后端接缝路由

BACK-001已通过Commander向FRONT路由read data和每mission的legacy/sources/goalComparison/missionIdentity精确结构。BACK独占snapshot fixture，FRONT只消费不创建同名文件。store将内部重采sources/guards，不信客户端hash或actor。
