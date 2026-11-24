# P3-011 本次独立验收

验收日期：2026-11-24，Asia/Shanghai。依据用户引用会话、桌面六阶段路线图、当前工作区与实际复跑结果。

## 结论

**阶段三源码及接口替身交付通过；原路线图要求的真实宿主单任务闭环尚未完成验收。不能无条件签署“阶段三完成”。**

本次未安装、重启、部署、调用模型或修改被测源码/测试、git 索引、旧账本。所有运行与变异均位于新建 TEMP 副本；真实工作区仅新增本次报告、复跑脚本及证据。复用了现有独立复审驱动，并额外对输出中的六个确认分支、十个拒绝样本、两个放行样本及三轮回归汇总做机器断言；这不构成另一套独立设计的测试。

## 实测结果

| 验收项 | 本次结果 |
|---|---|
| 两份实现、两份测试、返工记录共五个冻结文件 | SHA-256 与 P3-010 表逐项一致；执行前后 SHA 与 mtime 一致 |
| 八文件完整回归 | 120/120 × 3，fail=0、skipped=0、exit=0 |
| 原版官方运行器 | 91/91、fail=0、exit=0；输出 75,700 bytes |
| TEMP 运行器加 maxBuffer 对照 | 91/91、fail=0、exit=0；输出 75,697 bytes |
| M1 取消 hostVerified 守卫 | 35 tests / 33 pass / 2 fail；语法自检通过，SyntaxError=0，AssertionError=2 |
| M2 取消 rework taskId 守卫 | 29 tests / 26 pass / 3 fail；语法自检通过，SyntaxError=0，AssertionError=3 |
| hostVerified true / false | 均 400 PLAN_HOST_VERIFICATION_UNSUPPORTED，八类计数无变化 |
| confirmed：缺原因 / 缺证据 / 错原因 | 分别 NOT_HOST_VERIFIED / EVIDENCE_REQUIRED / UNKNOWN_REASON_INVALID，均400且计数无变化 |
| confirmed 合法声明 | 放行，planReference 0→1，保留 PLAN_CONFIRMATION_NOT_HOST_VERIFIED |
| 五种错误 taskId × rerun 两分支 | 10组均409 REFERENCE_SCOPE_MISMATCH、零新增、旧提交不变 |
| 合法 taskId × rerun 两分支 | 2组放行 |
| 测试搬移 | 16个旧 T2 名称仍在；最终守门关键覆盖断言逐字保留；八文件 skip/only/todo 调用匹配数均0 |
| p2-013-final 指定旧账本基线 | 48项、missing=0、46项hash一致；2项变化mtime均11:12:38，早于阶段三起点11:31:02，与旧报告一致 |

120 = relation35 + legacy15 + identity16 + acceptance16 + guard6 + baseline1 + final2 + loop29。91 为去掉 loop29 的七文件口径。111 为旧五文件口径，本次没有另外声称跑过该子集。

## 验收发现

### F-01：最终结项范围与独立复审结论冲突（高）

[P3-009 最终总结](../artifacts/P3-009-stage3-closeout.md) 第319–328行把“阶段三打通单任务闭环”判通过；但 [P3-010 独立复审](P3-010-review-r2.md) 第5行明确：“不得将本报告当作阶段三真实任务闭环已完成。”

桌面路线图第474–482行要求选择真实执行者、通过已有受支持的宿主通道投递指令、走通真实低风险任务。当前验证使用注入替身，入口未接线，因而只支持源码交付通过。P3-000 收窄后的批次范围可验收，不等于原路线图全部达成。以返工团队自身的开发审核经历代替产品通过宿主执行真实任务的证据也不足。

关闭条件：后续在明确范围的宿主接线批次完成真实任务的指派、执行回执、产物提交、审核与验收，保留可追溯ID及记录。在此之前，正式结论应采用“阶段三源码与接口替身批次通过，真实宿主闭环待验收”。本次保留原报告不改写。

### F-02：实装版本历史描述已过期（中）

本次按UTF-8读取实装插件的 package.json，版本为0.5.7，mtime=2026-11-24T05:37:07.622Z（本地13:37:07），已不是历史报告描述的0.5.6。该版本号不能证明当前运行中进程已重载，也不能证明阶段三模块已经安装。

实装 src/relation-store.js 与 src/loop-store.js 均不存在；工作区 src/index.js 检索 relation-store、loop-store、relationStore、loopStore、planReference、attempt_command、command_observation 无命中。因此依然没有阶段三真实宿主接线证据。不能凭mtime确定由哪位作者安装，也不能仅凭字符串检索排除所有可能的间接接线路径。

### F-03：历史 ENOBUFS 未在本次复现（中，运行器健壮性待处理）

原 run-suite.mjs 仍未设置 maxBuffer，也未明确输出 res.error，但本次原版运行器在新TEMP副本实际 exit=0，91/91，输出75,700 bytes，低于默认缓冲上限。TEMP 加64MiB对照也通过。本次未复现旧报告声称的2.8MB输出与ENOBUFS，不应把历史失败写为当前必现。

未显式设置缓冲上限、未报告spawn错误仍是静态可确认的健壮性不足；后续可显式设合理上限并处理res.error，或改用输出文件/流。此项不推翻本次源码测试通过结果。本次未修改原运行器。

## 未覆盖范围

- T2-07/T2-12 真实宿主行为、真实投递与重启恢复。
- localhost/MiniMax-M3 当前可用性、用量配额和实际成员路由。本次没有发送推理请求；历史方案A是契约/复审GPT、执行/测试M3，并非全部迁移M3。
- SC-1：12个mission共享1个projectId的分粒问题，本次未修复，也未重新建立其宿主聚合正确性证明。
- 全仓库所有测试、本批以外并发修改、已归档团队账本状态的重判。未读取或编辑.agent-teams内部状态。
- 测试名称和迁移断言保留不等于对全部历史测试字节未弱化的重新证明；本次以冻结SHA吻合承接P3-010范围内的历史证据。

## 可复算证据

- [本次结果JSON](P3-011-independent-acceptance-results.json)
- [完整复跑输出](P3-011-evidence/review-reexecution.log)
- [确认分支及taskId探针](P3-011-evidence/probe-amended.log)
- [原版运行器输出](P3-011-evidence/runner-original.log)
- [M1输出](P3-011-evidence/M1.log)、[M2输出](P3-011-evidence/M2.log)
- [旧账本逐文件结果](P3-011-evidence/ledgers.json)
- [复跑入口](P3-011-independent-acceptance.mjs)、[输出断言及证据留存](P3-011-verify-evidence.mjs)

TEMP完整副本保留于结果JSON记录路径；关键日志已复制至本报告目录，后续不依赖TEMP继续存在。
