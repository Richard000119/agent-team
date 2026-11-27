# UI-004-IMPL 独立代码审查

审查日期：2026-11-27  
审查范围：会话协作三步布局、角色绑定回执校验、定向测试与 Chromium 预览。

## 结论：请求返修，暂不批准

### 中等：默认状态的空恢复卡片挤压当前步骤

`plugin/dsh-agent-team/src/role-binding-form.js:91-117` 无条件渲染“待处理操作与查证”卡片。没有待处理操作或错误时，`bindBlocked` 仍会输出“先完成会话核对或创建”的说明，因此默认态也占用整块卡片。当前 700×600 预览中，该卡片和服务区将步骤导航推到视口底部，当前步骤表单落在首屏之外，削弱了压缩长页面和突出主操作的目标。

建议只在存在真实恢复事项、错误、待修复模型或待绑定创建结果时显示恢复卡片。常规未满足条件的说明应留在相关步骤及其按钮附近，避免默认态常驻一张空操作卡。

### 中等：关键状态缺少组件级端到端验收

`plugin/dsh-agent-team/test/role-binding-form.test.js:182-190` 只验证选择步骤和未知会话操作入口；完成回执目前由纯函数 `bindingReceiptMatches` 的单元测试覆盖，但没有测试完整组件在不匹配/陈旧回执下隐藏完成页、匹配新鲜回执后显示完成页。`plugin/dsh-agent-team/scripts/ui-003-preview.mjs:125-128` 的页面预览只采集宽屏初始态和窄屏确认态；没有验证第三步，也没有验证切换分区后 pending message/journal 的原请求信息与查证入口仍可达且不会产生 POST。

建议补充集成测试：覆盖回执匹配与不匹配、确认前无绑定请求、消息 pending/journal 在各分区切换后的可达性，以及切区不触发发送。浏览器预览应至少覆盖完成态并采集可见步骤与请求记录。

## 已核验结果

- `node scripts/build.mjs`：通过。
- `node --test test/role-binding-form.test.js test/session-collaboration-client.test.js`：82 项通过。
- `node --check scripts/ui-003-preview.mjs`：通过。
- 使用当前构建 bundle 的 Chromium 预览：页面错误数 0；1440×900 下会话区域宽 1030px、无横向溢出，显示摘要与当前步骤双栏；700×600 下区域宽 618px、无横向溢出，摘要切为可展开单列。
- `bindingReceiptMatches` 的单元测试验证新鲜绑定快照、工作区、候选会话及绑定版本必须匹配。实现保留原有 API 字段和独立绑定确认入口。
- 全量 `test/*.test.js` 未完成，本次不将全量回归记为通过。Chromium fixture 不等同于实际 DSH 宿主验收。

## 审批记录状态

项目 CLI 中 `UI-004-IMPL` 仍为 `in_progress`，且任务登记的 `artifacts` 为空；`review-task` 只接受 `review` 状态，因此本次仅保存审查报告，未登记正式批准/退回结果。实现者提交任务及审查产物登记后，再按 CLI 流程记录决定。
