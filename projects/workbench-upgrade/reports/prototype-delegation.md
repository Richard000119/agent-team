# UI-001 高保真原型委派约束

由Commander根据用户桌面原文补充，产品Lead负责协调后续审核。仅UX-001 completed且review.approved=true，且对应需求与模型已独立通过后才启动。Worker与Reviewer必须为不同真实会话。

## Worker

- 生成并遵循CLI worker prompt，先读README/AGENTS/协议/teams、项目输入、已审requirements/data-model/interaction与review。
- 自行start-task，assignee使用真实session稳定标签。只写artifacts/prototype.html及artifacts/prototype-notes.md；不改现有插件与安装包。
- 交付不依赖网络/CDN的可本地打开HTML高保真原型，中文管理者界面，覆盖项目概览、项目背景调研确认、任务组分步表单/计划预览、任务管理/交付验收、Agent团队配置、项目动态和交付物。
- 明确醒目“设计演示/未连接宿主”，演示数据用标识，不能拿虚构状态伪装实际任务执行；可使用本任务组真实名称，但状态示例仍须标设计示例。
- 页面需要有统一视觉层次、下一步主按钮、空态/阻塞/待审核/未接入提示、窄屏可读布局；任务组表单按目标/范围/资料/成果/团队/计划/确认拆分，不回退单文本框。
- 本地模拟可以切页、填写表单、保存演示草稿、预览计划、显示模拟状态；任何实际启动/模型生效/宿主写入必须禁用或仅提示未接入，不能调用真实API；不默认模拟成已验收。
- prototype-notes记录需求/模型映射、打开步骤、功能与模拟边界、实际测试步骤及未执行项。用Node内置vm/测试脚本可验证纯DOM行为，但不能把替身测试写成浏览器截图验收。不得安装额外浏览器或开启新server。
- 将html和notes同时提交到complete-task（已核查agent_team.py第372行--artifact action=append，使用重复--artifact提交）。回报真实session、产物、验证记录和剩余问题。

## 独立Reviewer

- 输出reports/product-UI-001-review.md，只审不代写原型。
- 对照已审UX和模型，检查关键页面、字段拆分、状态/来源/能力标签、确认流程、未接入控制禁用、窄屏CSS和可访问性标签。
- 独立检查没有真实网络请求、远程依赖、自动下发和错误完成标记。
- 只在实际工具可做到的范围验证HTML脚本/DOM；没有浏览器操作能力时明确“视觉/真实浏览器交互待用户现场确认”。不能把静态审阅作为已完成视觉截图测试。
- 核验版本和提交时间以及Worker/Reviewer真实会话不同，按标准真实CLI review-task approve/reject；通过不等于实际产品已上线。
