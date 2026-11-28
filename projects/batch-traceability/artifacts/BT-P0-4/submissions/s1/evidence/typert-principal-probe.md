# P0-4 主体核验入口实施证据

实现独立的 `agentTeamPrincipalProbe/observe` 只读 Remote，默认关闭。证据主键为真实 Typert 调用上下文中 LiveShare 的 provider、tenant、subject 三元组哈希。普通 owner、没有主体的工具调用、伪造请求体主体、未配置工作区和未共享会话均不能提供核验结果。实际提交和审核逻辑未开始。

## 可重复检查

- 在隔离目录安装与已装宿主一致的公开软件包 `@deepseek-ai/cordis@4.1.0`、`@deepseek-ai/dsh-typert-protocol@0.2.2-rc.5`、`@deepseek-ai/dsh-typert-registry@0.2.2-rc.5`、`@deepseek-ai/dsh-api-gateway@0.2.2-rc.5`。将 `AGENT_TEAM_TYPERT_TEST_ROOT` 指向该目录。
- 从插件目录运行 `node --test test/batch-principal-probe.test.js`，2 项通过。实际 Registry 发现 Remote，Gateway 装配调用上下文并执行严格参数检查和会话资源策略。相同主体跨会话和分享一致，独立主体不同，精确授权可区分，其他目标保持默认拒绝。
- 测试中的认证 Peer 和 LiveShare 许可决策由隔离夹具提供。Gateway、Registry、类型编解码和 Cordis 上下文为发布版实际实现。该检查属于本地集成验证。
- 带实际 SDK 集成检查的 `npm test` 总计 1,112 项，1,110 项通过、0 项失败、2 项按需真实宿主测试跳过。随后为同一生产代码补跑严格 RPC 载荷路径，定向 2 项通过。
- `npm pack --ignore-scripts` 生成的包包含新入口源码和操作说明。所得包与当前插件版本相同，应只部署到隔离配置。SHA-256 为 695162f288a8310c8096f39eae0335db46d6ee652517d63565fa26890d259135。

## 现场证据待采集

需在隔离 DSH 启用预检，限定一个测试工作区及两场空会话。LiveShare 分享只开放该 Remote 给两个已认证的独立测试主体。第一主体在两场会话调用，第二主体独立调用。比较稳定键后在宿主配置授予第一主体提交、第二主体复核，并验证其权限范围、未授权访问和撤销。操作详见插件 docs/batch-principal-probe.md。本轮没有安装到正在运行的宿主、创建分享或使用真实凭据。
