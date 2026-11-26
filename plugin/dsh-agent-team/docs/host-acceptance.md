# 真实DSH验收操作卡

本卡供016执行者采集真实宿主H证据，尚未执行本轮候选现场验收。014隔离回归和015文档通过后才进入016。代码C、隔离测试T、真实加载候选的操作H和未验证U分别记录，不能把mock浏览器换标签当H。

## rc.2 必补现场回归

以下必须使用 rc.2 同一候选包采集新证据，旧 rc.1 的通过项只作历史记录：

- 当前聊天保留在 A，指挥台选择已授权已启用 B，核对 B 的冷普通会话并绑定；无需切聊天。
- 未绑定任何 commander 时读取初始化模型目录；绑定已有会话不调用 selectModel、不改全局默认；未知模型允许绑定但实际下发拒绝。
- 原新建会话选模失败后，用原会话 ID 核对/显式修复，不重复创建；修复 unknown 先查原操作。
- 对既有 CLI 新目录只读预检、逐项明确登记；拒绝伪造指纹、身份冲突与预检后漂移，既有任务内容不变。
- mapping 已提交、marker/index/响应未完成时，重启后 exact payload + 原 requestId 恢复；旧 rc1 意图只能在服务端证明安全时显式结束本地记录。
- 原生缩放、IME、弹窗焦点和恢复按钮可达仍需真人界面验收；隔离组件 VM 测试不替代 H。

## 准备与准入

- 固定唯一tgz绝对路径/大小/hash、源码manifest、文档版本、包内清单。按[升级回退](upgrade-rollback.md)正常安装，保存application与装盘/实际加载证明。
- 选择可中断的维护窗口，记录当前会话/开关/模型选择与一致备份。测试结束恢复改过的全局模型选择和测试配置。
- 准备四个受控根：A既有流程受控副本；B新注册空根；C已有普通根会话但无任务分组；D隔离的未注册/不可写/故障根。A/B使用同slug和raw taskId但独立初始化稳定身份，禁止复制身份库制造相等。
- 使用既有正常登录DSH。新桌面控制通道曾成功读取DSH窗口，但用户Escape后停止；这是可行性信息，不证明插件安装入口内部或业务用例通过。若正常自动控制仍不能完成，由真实操作者执行并记录其身份，缺证据继续U。

## 逐步操作及预期

| case/阶段 | 操作 | 必留真实证据 |
|---|---|---|
| 加载 | 读能力/开关和加载资源，正常刷新/必要重启 | tgz、装盘、加载bundle hash，application、进程/时间 |
| INIT/CTX | B只查看，核目标无初始化；显式启用两次 | B前后清单、原requestId和幂等回执、A未改变 |
| ROLE | C无任务分组，核对已有普通根；B创建根与模型后单独绑定 | 会话真实ID、workspaceId、modelState、bindingId/revision；创建不自动绑定 |
| PICK/AUTH | 总指挥和项目指挥合法方向；禁用目标、失效绑定、接任后旧来源拒绝 | 候选原因、真实权限拒绝与零宿主副作用；不对正式身份做破坏测试 |
| SEND | 首页直接和当前任务预填分别走三步确认；双击一次 | 登记先于prompt、原文hash、目标/版本、真实prompt调用次数、持久回执 |
| SEND恢复 | 只用受控不明请求按原IDstatus/reconcile，正常重启后再查 | 重启前后同ID与次数不增；无法安全制造回执丢失则该H记U |
| OUT | 取得真实claimed/turn及匹配链；另查独审/人工验收/消息审核 | workspace/request/session/rpc/turn/hash因果；accepted/正常回合不生成任务通过 |
| 消息 | 总→项目→总关联回复，sender审核、接收者拒绝 | A→B→A原request/message/reply关系与持久审核；执行未知不强判完成 |
| AI三表单 | 勾选真实任务/文件/手工背景，生成→差异→编辑→采用/撤销 | 实际模型路线和脱敏请求审计；生成采用零业务写，正常保存/发送另确认 |
| AI保护 | pending时取消/人工改稿/切区；缺模型保手工 | 真实取消窗口/晚回包记录，原ID查证；不保证供应商零消耗 |
| UI | 两尺寸、原生200%缩放、Tab/箭头/Home/End/IME/Esc、系统select/复制 | 真实截图、操作时刻、焦点返还与无溢出；CSS等效窄视口不当原生缩放 |
| UI刷新 | 回复、消息、AI草稿各三轮真实5秒同步，失败后保稿 | 同节点/值/光标/焦点/滚动/展开，切区及档案往返各对象稿恢复 |
| E2E | B零→启用→会话→任务/产物→下发→回传→独审→人工验收，A回归 | 实际账本/事件/产物与各维度证据，A故障不影响B |
| MIG/REL | 维护窗口preview/export/apply、隔离恢复评估、代码回退演练 | 检查点、canDirectRestore与新写入保留；同包晋级清单 |

## 证据表模板

每个case填写以下字段，可存本地JSON/Markdown索引，不公开凭据或提示全文：

| 字段 | 记录要求 |
|---|---|
| caseId/taskId/result | Pass/Fail/U；不适用写范围和原因 |
| executor/reviewer/timestamp | 真实操作者、独立核验者、时区时间 |
| source/package/installed/loaded | 源码manifest、版本、tgz SHA、装盘manifest、加载资源证据分别列 |
| workspace/canonicalRoot/identity | 实际注册ID与project/mission/task稳定身份，不能只填slug |
| preparation/operation/expected/actual | 操作与预期、实得、异常、原始日志/截图路径 |
| request/message/rpc/session/revision/hash | 原ID和完整因果链，真实调用次数及前后值 |
| evidenceClass/limitations | C/T/H/U，各限制及补采负责人 |

017逐项复核最终diff、包hash、全部H与未验证项，存在承诺的H缺失时不批准整体发布。018仅晋级同一已验tgz、不重构建，并完成保新写回退演练。任何产品文件或包变化，回原任务修复并重跑受影响验证，旧hash的H不能盖新包。
