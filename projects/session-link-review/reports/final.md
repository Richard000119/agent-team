# 最终报告

时间：2026-11-28T14:55:19+08:00

## 摘要

项目收尾：10 个任务全部 completed 且全部通过独立审核。裁定：DSH 工作台普通会话创建与双向通信能力已具备工程实现并通过真实宿主双向链路验收（SESS-008 独立复核四项判定与执行方一致，23/23 可核对计数吻合，八项反造假检查全过）。必须随结论转达的保留：①运行期实际加载的插件版本=未核实（HTTP 401 门禁无版本查询通道），不得写“实测运行版本=0.7.0-rc.X”；②SESS-008 不得表述为“双向闭环通过”，execution_state=unknown、reply 行 response_state=pending、A 未做插件级正式回复；③重启证据只取 06:10:58Z/14:10:58 本地那一次，当日 16 次宿主启动属应用级 reload（他因）；④AC4 进程数 7 为瞬时采样，稳定可复现的是监听 PID 757080@16:15:16。下一步建议：冻结 plugin 工作树并发改动后重跑一次装载验证，按冻结后的版本号重出候选包。

## 任务
- AUDIT-001: 已完成源码能力矩阵、风险及下一步建议；普通主会话底层入口存在但双向闭环未验收
- PLAN-001: 已完成普通主会话最小闭环方案及SESS-001至008依赖、责任与验收；后续仅规划不执行
- SESS-001: 定位Windows悬空文件符号链接清理顺序问题；两测试仅改fixture保留全部逃逸断言且不skip；Python全量37通过，JS全量400例398通过0失败2原有宿主skip，guard通过；提交独立review
- SESS-002: 只读核实本机宿主创建复用、prompt、模型、工具身份与owner HTTP边界；冻结应用接口及003/004/005/006 ownership，复用修正既有command-message栈；真实执行待DSH验收
- SESS-003: 修复独立审查P1：reconcile以operation版本CAS拒绝延迟快照覆盖ready/selection；新增确定性交错与unknown收敛回归，修复前可复现失败，修订后29/29针对性测试通过，原审查probe全部ready；未重复全量
- SESS-004: 修复独立审查P2：旧failed保守解释unknown并允许只读reconcile；v1/v2事务保存原始失败回执审计且不改旧fingerprint/route/review；新增6例迁移与重开/查证回归；85/85相关回归通过，15/15 mutation检出；重新提交独立review
- SESS-005: 普通会话7工具与owner HTTP共用真实roots/messages实例，身份来自exec，分项能力与atomicRevocation:false明确；候选0.5.8-session-link.1；授权窄修root构造句柄泄漏。相关94例93pass0fail1skip，message同类缺陷由006修复合流；未部署/模型调用
- SESS-006: 修复UI独立review生命周期：成功后相同正文/回复/新建配置明确新提交用新ID；flight双击一次；POST前持久化原ID/完整payload/来源目标revision，刷新/来源及工作区切换只读恢复未知记录，存储失败停发；29项组件及93项前端回归通过，bundle重新生成；交独立复审
- SESS-007: 第二轮固定基线独立全量通过：Python37/37，JS503例501通过0失败2原宿主skip，guard零变化；构建字节一致，125JS/14Python语法通过。生成候选0.5.8-session-link.1：40文件308696bytes，SHA256 89dbb7e77870f65f1df832b0059af586d500b457237a637e226a54492b400d66，tar全部文件匹配源码/基线且白名单通过。首轮失败完整保留round1；提交独立review，不部署不自审，008留pending。
- SESS-008: 真实DSH普通会话双向闭环验收完成并经独立复核。AC1 安装包哈希与已加载状态：文件级已独立证实（已装目录与 rc.17 tgz 逐文件一致），运行期加载版本=未核实（401 门禁无版本查询通道，不作“已加载”表述）。AC2 A到B再到A：双向落地与关联链可查证（两侧转录 agent/inbox/spliced + target=next-turn + 匹配 rpcId，messages 表 thread/replyTo/hop 链一致），未闭环环节如实标注（execution_state=unknown、reply 行 response_state=pending、A 未做插件级正式回复）。AC3 跨工作区与重启恢复通过：两会话分属不同 workspace 目录，两次只读取库规范化 sha256 一致（写在前读在后），重启证据取 06:10:58Z/14:10:58 本地那一次。AC4 调用范围次数明确：35 行表、23/23 可核对项与独立重算一致、0 次行齐全、不可观测项 count=null 不估数。产物：artifacts/SESS-008/qa/acceptance-report.md、artifacts/SESS-008/qa/anti-fabrication.md、artifacts/SESS-008/qa/call-scope.md、artifacts/SESS-008/review/review-report.md、artifacts/DSH-acceptance-round2.md、artifacts/会话协作使用手册.md
