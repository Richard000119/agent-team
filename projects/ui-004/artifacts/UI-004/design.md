# Design: 会话协作分步布局压缩

**task_id**: UI-004  
**design_at**: 2026-11-27T19:29:40.7009460+08:00  
**产品方向**：沿用当前浅色/macOS材质tokens与宿主13px/20px密度。辨识性排版采用“当前步骤聚焦 + 权限与绑定摘要”：当前动作位于宽屏主列，已绑定会话作为紧凑侧栏；窄屏将摘要折叠成原生可访问details。只将非当前的正常表单步骤条件渲染，不用CSS移出屏幕来隐藏仍可聚焦的控件。

## 需求理解

会话协作把服务解释、角色选择、创建/核对普通会话、绑定、消息、组织权限、角色提示词顺序铺成长页面。保留既有信息与安全语义，把高频的“为角色找到会话并绑定”变成短小、可逐步推进的流程，让消息协作与低频管理不再延长绑定流程的首屏。

## 边界

### 包含
- 将主绑定动作改成三步真实切换渲染：①选择角色和目标会话/创建方式；②复核冻结候选与绑定目标并单独确认；③显示完成回执和打开会话入口。
- 宽屏并列显示紧凑的已绑定会话摘要与当前步骤；窄容器以可展开摘要展示绑定信息且无横向溢出。
- 会话消息撰写/历史、组织权限、角色提示词作为独立分区入口，保留原组件及其行为；默认不把整块消息历史堆在绑定向导后面。
- 服务能力/服务错误、待查证创建或绑定、unknown恢复条保持向导之外并可见、可达。详情、可选标题和长诊断置于原生展开区。
- 明确工作区范围、角色现任和全局唯一总指挥可能替换现任等信息；保留键盘操作与可访问步骤名称。

### 不包含
- 不改变HTTP/API schema、后端能力、请求标识或账本数据。
- 不合并创建与绑定确认，不自动发送消息、不自动选择模型、不自动重发、重建或替用户接受总体验收。
- 不改共享全局材质、宿主色板、非会话协作页面；不负责UI-005模态层级问题。

## 技术方案

### 模块划分
- src/client.js / SessionCollaboration：在组件内持有step与分区状态，通过显式props传给 enderRoleBindingForm，遵守hook规则；设置服务/恢复状态的常驻展示；将消息、组织、角色提示词收拢到同级区段，不让表单helper自身调用Hook。
- src/role-binding-form.js：按step仅创建当前一步的正常表单；步骤一承载角色、候选普通会话和创建模式；步骤二承载候选/现任/作用域快照、显式ack及保存；步骤三承载成功结果；给异常恢复状态提供不随step卸载的独立恢复呈现接口/区域。
- src/client.js 当前页面CSS字符串：新增严格限定 .atw-collaboration 的网格与stepper规则，宽容器摘要+步骤双列，容器窄或视口窄时单列折叠摘要；不改全局token和Dsh模态层。
- 	est/role-binding-form.test.js、	est/session-collaboration-client.test.js、scripts/ui-003-preview.mjs：扩充现有React helper与真实最终bundle预览，用宽/窄真实容器验证，不另建伪客户端。

### 关键接口

现有业务入口 enderRoleBindingForm(props) 保持，只为显示增加控制属性：

`js
renderRoleBindingForm({ flowStep, setFlowStep, recoveries, /* current existing props */ })
`

lowStep 仅表示视图步骤。onEnsure（现有 session-root-ensure）成功回执后可导航至步骤2，但绝不提交绑定；从核对/创建到绑定仍需用户显式点击步骤2的确认框和“保存角色绑定”。成功绑定回执后才导航至步骤3。协议输入、requestId、原操作持久化和服务端校验保持不变。

### 视图与步骤状态
- 头部常驻：工作区、服务可用性/刷新、notice/alert；unknown或请求进行中呈单条紧凑、明确的恢复横幅，附对应查证/安全放弃按钮。
- 宽屏：左侧窄摘要显示全局总指挥与当前工作区项目指挥（角色、会话短名/ID、模型状态、版本），右侧只显示当前step；移动/窄栏：摘要原生折叠，默认合上但绑定变更异常摘要保持打开。
- Step 1：显示槽位选择与现任摘要；用户在“核对已有会话 / 新建普通会话”间切换，仅渲染所选分支字段。复用保留原模型、不创建；新建模型provider/model选择和宿主默认模型副作用确认仍在本步。可选标题/解释仍可展开。
- Step 2：候选根会话、角色、workspace scope、模型状态、替换影响与fresh revision并排复核；变更候选或role后清除原ack；未知状态时禁用保存且显示原operation的查证，不换新ID。
- Step 3：使用最新绑定回执/重新读取绑定展现完成；打开会话在DSH对话而非面板发消息，并可明确进入消息分区。未有有效binding时不得显示完成。
- 消息分区独立切入，不清空、重建或隐式提交消息。已有pendingMessage、journal错误、unknown投递仍置顶呈现并保留仅查证按钮；依赖来源的目标与消息字段不被隐藏导航改写。
- 组织权限及角色提示词低频内容各自折叠或子区入口，在未打开时不渲染并通过视觉/键盘均可进入；保留组织请求journal、revision核对、角色权限不提升的原约束。

### 数据模型
- 新增纯UI lowStep ∈ {choose, confirm, complete} 与显示分区状态，不持久化为绑定数据；若已有durable成功候选待绑定或unknown操作，则初始化选择/确认步骤使原请求和候选仍可见。
- 既有roots、slot revision、bindingsFresh、operationId/receipts、message journal和draft继续为唯一数据真值。

## 风险点
- 条件卸载前一步会丢失临时表单状态。仅步进控制局部状态并保留已有组件状态；不可丢失的创建/绑定意图仍由现有durable journal恢复。返回上一步不改请求/不提交。
- 步骤推进误触发下一危险动作。步骤推进只是导航；创建、核对、模型选择副作用、绑定、发送仍由各自现有确认和单独handler执行。
- 隐藏unknown恢复。恢复入口放在主stepper之外，按原operation展示；相关输入保持锁定，保留operationId，不换请求号/不重建。
- 窄尺寸回退到纵向单列且保留完整功能；不通过裁剪隐藏操作。

## 子任务拆分
- 同一视图/共享renderer和CSS需要一致验收，建议Coder单一所有权串行实现；QA与实施可在冻结源码后并行独立检查；UI-005先单独解决modal层级，之后再集成构建。

## 验收标准
- [ ] 常见状态下主绑定步骤由三步聚焦呈现，首屏相对当前“完整角色表单+完整会话消息”明显缩短；非当前普通表单控件不在DOM，键盘不能聚焦不可见项。
- [ ] 宽/窄容器摘要布局清晰、无水平溢出，窄容器摘要可操作且不遮挡主要表单。
- [ ] 完成/下一步只由经核对的现有结果推进UI，不跳过candidate、显式ack、fresh revision或绑定确认。
- [ ] service error、root/bind unknown、处理中、待模型修复以及message pending/journal error不随切分消失；原查证/安全放弃功能在各step均可达。
- [ ] 项目指挥绑定仍仅当前工作区；总指挥仍全局唯一且显示接任替换影响；候选与现任槽位/revision必须显示服务快照来源，不推断。
- [ ] bundle schema、API payload、operationId、安全回执不变；绑定确认前没有bind POST，消息区切换不发送，不自动切换到隐式确认。
- [ ] 定向helper/UI行为测试、真实bundle React+Chromium宽/窄窗口预览通过，记录屏高、溢出、DOM可见/可聚焦状态及浏览器错误数。

## 给coder的输入清单
- plugin/dsh-agent-team/src/client.js：在 SessionCollaboration 加UI导航state、常驻恢复区域与布局，按workspace已有	oolTab无副作用地分离低频区域；禁止碰UI-005 modal z-index/CSS。
- plugin/dsh-agent-team/src/role-binding-form.js：以显式props条件渲染三步，不调用Hooks，不改变handler或API。
- plugin/dsh-agent-team/test/role-binding-form.test.js：逐step DOM元素、顺序、ack清除与unknown恢复。
- plugin/dsh-agent-team/test/session-collaboration-client.test.js：step navigation不触发提交、message journal/pending独立可见性和workspace切换边界。
- plugin/dsh-agent-team/scripts/ui-003-preview.mjs：增加页面级交互和宽度viewport截图/几何证据，避免只使用helper的静态DOM证明。
- plugin/dsh-agent-team/scripts/client-bundle.mjs：若新增源依赖白名单，按脚本校验更新；否则不改。
- 编译命令：
ode scripts/build.mjs；定向用上述测试，阶段候选包/安装留给单独发布任务。
