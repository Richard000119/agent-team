# team-smoke 团队协作演示验收说明

## 目标与交付范围

项目目标：通过真实分层 Agent 验证需求说明的交付与独立审核。
任务：PROD-001「编写团队协作演示验收说明」。本产物定义职责、核查方式及 MVP 限制。Worker 提交文档仅代表进入待审核阶段，不代表审核通过或项目完成。

本次执行遵循已更新的工作区约定：组织上保留 Commander → Team Lead → Worker / Reviewer 的责任分工；运行时最大子代理深度为 1，Lead 无法创建孙级会话，因此由 Commander 创建实际 Lead、Worker、Reviewer 直属会话。必须如实记录扁平执行关系，不能将其描述为已验证多层子代理创建。早期 product 交接记录中的深度阻塞属于历史证据；当前采用 Commander 接管成员创建的执行方式。

## 角色职责

| 角色 | 负责事项 | 可核查输出及边界 |
| --- | --- | --- |
| Commander | 对项目结果负责；拆解目标、协调团队、创建实际会话、转交 Lead 的委派要求与成员结果；检查最终证据 | 记录团队/角色与真实会话 ID 的映射；核对账本和审核证据；全部必需任务完成并核验证据后才执行 finish-project |
| Team Lead | 对 product 团队范围内的任务分派、依赖、交付质量与团队汇报负责；向 Commander 提交委派说明并接收 Worker 结果 | 提供任务 ID、验收条件、输入、产物路径及团队报告；本次不能创建孙级会话，须由 Commander 代为创建实际成员 |
| Worker | 执行单一分配任务；先读取目标、账本、规则及相关依赖；自行领取、编写产物、提交证据 | PROD-001 的 assignee 为 commander-product-analyst；使用 start-task / complete-task 更新状态，提交 artifacts/acceptance.md；不自行 review，不声称已通过独立审核 |
| Reviewer | 在不同真实会话中独立核查产物、任务验收条件与执行证据；给出可执行问题或通过理由 | 记录真实 Reviewer 会话 ID、Worker assignee、逐项结论和审核证据；reviewer 标签须不同于 assignee；使用 review-task 作出 approve / reject，不能代写 Worker 产物后自审 |

角色标签仅是协作约定。独立性需要真实会话与证据共同支持，不能仅靠不同 CLI 名称证明。

## 可核查成功标准

以下各项均需实际证据；此处列的是验收条件，不宣称后续步骤已经发生。

| 编号 | 通过条件 | 核查方法与证据 |
| --- | --- | --- |
| A1 角色职责完整 | 本文分别解释 Commander、Team Lead、Worker、Reviewer 的职责、交付和审核边界 | Reviewer 逐项核对上表，与任务账本三条 acceptance_criteria 对照 |
| A2 真实执行可追溯 | 实际参与者的角色、真实 DSH 会话 ID、父子关系与 assignee 可对应；本次如实记为 Commander 直属会话执行 | Commander/Lead 报告保存角色与会话 ID 映射，并以真实 DSH 创建记录或会话关系核对；不能凭 CLI 标签推断会话层级 |
| A3 正确领取和持久化交付 | Worker 用指定 assignee 自行 start-task；项目内存在可读的验收文档，并覆盖职责、成功标准与限制 | 核对 tasks.json 中 PROD-001 的 assignee、状态、artifacts、summary，以及 events.jsonl 中实际领取与提交事件；读取 artifacts/acceptance.md |
| A4 提交与审核分离 | complete-task 后先进入待审核状态；不同真实会话的 Reviewer 核查三条任务验收标准，并留下逐项证据 | 检查提交命令实际输出、任务状态、审核记录及独立审核产物（约定 artifacts/review.md）；审核意见不能只写无依据的“通过” |
| A5 不通过可追踪 | 若 Reviewer 拒绝，反馈指出可执行问题，任务按 CLI 规则进入 blocked，再领取修订并重提；若首次通过则该分支不适用 | 检查账本及事件/审核历史；不能直接手改状态绕过审核 |
| A6 最终完成有依据 | Reviewer 已批准，必需任务均为 completed；Commander 已核对产物和审核证据，再执行 finish-project | 读取最终 tasks.json、审核记录与团队报告，并核对 status / finish-project 实际结果；任何待审核、blocked 或未核查项存在时，不宣称项目完成 |

PROD-001 文档交付的检查范围是 A1、A3 和本文限制说明；A2、A4、A5、A6 描述整个协作演示的后续验收流程，须由相应责任人完成核查。本文不替代 Reviewer 的独立结论。

## MVP 使用限制

1. **运行时深度限制**：本次最大委派深度为 1，Commander 可以创建直属子会话，Lead 无法继续创建子会话。因此本次能够验证职责分工、真实成员交付与独立审核；不能据此证明运行时支持 Lead → Worker 的孙级创建。
2. **需要活跃 DSH 执行**：任务账本和报告是本地持久化记录，CLI 本身不会创建或调度模型。DSH 停止后不会自主继续编排；恢复时应检查账本、报告及原 Worker 会话，不能在其可能仍存活时静默抢占 in_progress 任务。
3. **身份与权限有限**：角色名、assignee 和 reviewer 字符串不是认证身份或工具级权限，不能作为安全边界。共享工作区 Agent 可直接编辑文件；独立审核仍需会话证据和操作约定支持。
4. **锁只保护项目状态更新**：CLI 项目锁用于串行化账本读改写，不隔离源文件编辑。并行任务需分配不同产物路径，对冲突文件的修改应串行执行。
5. **不是持久调度服务或 GUI 扩展**：本 MVP 不提供后台自治服务、可靠队列、持久自动调度或已安装的 DSH GUI 插件；报告及命令输出不能被表述为这些能力。
6. **不修改安装包、不需要模型 key**：项目不修改 DSH 安装应用归档，不索取 API key；推理由当前 DSH 会话配置的模型完成，tracker 自身不需要模型密钥。
7. **证据边界**：不得虚构成员、调用、测试或审核结果；任务状态通过 CLI 更新，文档存在或 complete-task 成功不等于审核通过。项目交付只限当前目标和上述实证范围。

## 本次 Worker 提交约定

领取命令：

```powershell
.\team.cmd start-task team-smoke PROD-001 --assignee commander-product-analyst
```

提交命令：

```powershell
.\team.cmd complete-task team-smoke PROD-001 --summary "已编写四类角色职责、可核查验收标准及 MVP 限制，说明一层会话深度下由 Commander 创建直属成员，提交独立审核" --artifact artifacts/acceptance.md --needs-review
```

Worker 只提交审核，不执行 review-task。命令实际结果由任务账本、事件及回报记录核查。
