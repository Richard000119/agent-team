# qa 团队报告

时间：2026-11-25T16:12:02+08:00

## 摘要

DSH侧验收（2026-11-25 15:50-16:15，执行身份 dsh-acceptance-session）：候选 0.5.8-session-link.1 源码级有条件通过——包 308696B/40文件/SHA256 89DBB7E7...400D66 与本会话解包逐字节比对 40/40 一致且无 test/scripts/data；Python 37/37；官方 JS 套件三轮均 507例506pass0fail1skip（比Codex交接多1份2026-11-24的task-acceptance-route测试，故总数507非503）；guard零不可归因写入；lib/client.js 1D32B8C7...等于build预期。真实宿主验收未开始：已装插件仍为0.5.7且无session-link/session-root/command-message模块，cordis.patch.yml仍指工作区源码，候选未安装未重启，故SESS-008按blocked记录而非完成。另发现两处需注意：不设TEAM_TEST_PYTHON直接跑全量会出8个假失败（环境而非代码缺陷）；安装需重启会中断当前会话，且真实A-B-A涉及D-3存在冲突的模型额度。证据 artifacts/DSH-acceptance.md，建议先只读核验能力分项与工具注册，再由用户授权安装与调用次数。

## 任务
### SESS-001 - 恢复可复现的Windows测试基线
- 状态：completed
- 角色：test_engineer
- 摘要：定位Windows悬空文件符号链接清理顺序问题；两测试仅改fixture保留全部逃逸断言且不skip；Python全量37通过，JS全量400例398通过0失败2原有宿主skip，guard通过；提交独立review
- 产物：artifacts/SESS-001/diagnosis.md, artifacts/SESS-001/python-full.log, artifacts/SESS-001/js-full.log
- 审核：通过，独立审查通过：LIFO/finally在递归清理前严格unlink，安全断言保留且无隐藏skip；独立复跑Python12/12、JS7/7，核对全量37通过及398通过0失败2宿主skip和guard。证据artifacts/reviews/SESS-001-review.md；真实DSH验收留008。

### SESS-007 - 独立回归审查与交付检查
- 状态：completed
- 角色：security_reviewer
- 摘要：第二轮固定基线独立全量通过：Python37/37，JS503例501通过0失败2原宿主skip，guard零变化；构建字节一致，125JS/14Python语法通过。生成候选0.5.8-session-link.1：40文件308696bytes，SHA256 89dbb7e77870f65f1df832b0059af586d500b457237a637e226a54492b400d66，tar全部文件匹配源码/基线且白名单通过。首轮失败完整保留round1；提交独立review，不部署不自审，008留pending。
- 产物：artifacts/SESS-007/qa-report.md, artifacts/SESS-007/source-manifest.json, artifacts/SESS-007/pack-manifest.json, artifacts/SESS-007/js-full.log, artifacts/SESS-007/python-full.log, artifacts/candidate/dsh-agent-team-0.5.8-session-link.1.tgz, artifacts/candidate/dsh-agent-team-0.5.8-session-link.1.manifest.json
- 审核：通过，已独立核对最终原始日志Python37/37与JS501通过0失败2宿主条件跳过；重读tar全部40文件逐字节匹配当前源码，SHA256及版本大小一致；仅批准Codex候选交付，008仍待DSH验收

### SESS-008 - 真实DSH普通会话双向闭环验收
- 状态：blocked
- 角色：test_engineer
- 摘要：尚无提交
