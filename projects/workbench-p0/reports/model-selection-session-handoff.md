# 选模配置后新会话接续

## 已完成配置与未知项

已在当前 web profile 的 cordis.patch.yml 添加官方 subagent-model-selection-settings 服务，enabled=true，allowedModels 精确为 localhost/MiniMax-M3 与 qwen-token-plan-cn/deepseek-v4.1-flash。profile 声明 patchReload=live；未验证运行服务重载成功，不能当运行证据。既有配置模型列表中两个 ID 均存在，非动态目录或实际调用验证。

当前会话工具定义没有 provider/model/list_subagent_models。官方保存实现表明 fresh root 可捕获 Host 策略，既有会话不能假设补获。现找到的桌面 harness.log 最后修改早于本次配置，没有本次加载证据，不据此判断重载成功或失败。

## 新根会话第一条指令（用户可复制）

继续 D:\技术研发部\agent-team 的 workbench-p0。先读 README.md、protocols/agent-rules.md、projects/workbench-p0/reports/current-model-assignment-policy.md 和 projects/workbench-p0/reports/model-selection-host-config-check.md。编码子Agent必须localhost/MiniMax-M3，协调及独审必须qwen-token-plan-cn/deepseek-v4.1-flash。先检查当前 subagent 工具是否有 provider/model，以及 list_subagent_models 是否可用；只读目录确认精确路由，不创建测试付费会话。若参数仍缺，报告本次新会话也未获取策略，不自动回退到主模型，不无限继续搜日志。

## 模型配置有效后继续的实际工作

MODEL-002 M2-R1 已正规重提待复审。读 projects/workbench-p0/tasks.json、reports/model-002-review.md、artifacts/model-dispatch-m2r1-implementation.md、artifacts/model-dispatch-m2r1-hashes.json 与保护/UTF8证据。

按组织层级使用项目指挥官；已有会话 ID 仅交接参考，不能以 send_message 切换其模型。若旧 Reviewer 模型不可正规切换，可由精确 DeepSeek route 创建另一独立 Reviewer 接续窄审，保持原拒审历史及实际新Reviewer身份，不冒充c6ed。独立核v1完整模板字节oracle、受信workspacePath、templateHash覆盖规则、旧reserved原句柄优先恢复/原prompt不改、旧未reserved preview409。仅写专属review报告证据并真实review-task；不改源，不generator，不部署，不真实模型业务探针。正式通过后项目指挥移交MODEL003前端，编码使用指定MiniMax route，再独审、集成与QA。

实现审核与实际分派验收分开：真实owner/GUI/供应商执行未验，request模型关联不足保持unavailable/null。全部任务未通过不得finish-project。

## 不需要的操作

不改主会话模型，不重做已审BACK/FRONT，不重跑共享fixture生成器，不改archive，不读取凭证，不手改session policy事件，不将本记录当模型切换成功。
