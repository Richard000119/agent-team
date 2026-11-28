# 批次主体预检

P0-4 的真实宿主核验使用独立的只读 Typert Remote。它通过宿主当前调用的 LiveShare 主体计算稳定标识。标识由 provider、tenant、subject 三元组生成。请求不得携带主体字段。

## 隔离验收环境

在专用测试工作区和专用宿主配置中安装本阶段工作台包。宿主需要 Cordis 4.1 和 Typert 0.2.2-rc.5 兼容环境。工作台默认关闭预检。启用时在插件配置中设置：

```yaml
batchPrincipalProbe:
  enabled: true
  workspaceIds:
    - test-workspace-id
  grants: []
```

在该工作区建立两个公开内容为空的测试会话。由有权操作者创建仅包含这两个会话的私有 LiveShare 测试分享。能力中只选择 `agentTeamPrincipalProbe/observe`，仅授权两位独立、已登录的测试主体访问该分享。使用测试身份并按现有审批流程确认分享范围。

调用 Typert Remote `agentTeamPrincipalProbe/observe`。标准参数对象为 `{args: {request: {workspaceId, sessionId, batchId, targetId}}}`。目标标识来自同一隔离验收批次。测试主体 A 分别对两个测试会话调用，主体 B 至少调用一次。核对 A 两次返回的 `principalKey` 一致，且与 B 的键不同。记录脱敏的结果。

在工作台宿主配置中把 A 设为仅提交、B 设为仅复核。每条 `grants` 记录包含 `principalKey`、`workspaceId`、`batchId`、`targetId`、`canSubmit` 和 `canReview`。应用配置后再次调用，检查精确目标的 `configuredGrants` 及其他目标默认拒绝；同时验证移除分享端点后的访问失败。验收后收回测试分享和预检配置。

`configuredGrants` 只显示预检配置的判定。本入口不提交任务、不写审核、不推进关批。
