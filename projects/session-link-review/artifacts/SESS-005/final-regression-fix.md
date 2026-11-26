# SESS-007 route assertion integration fix

2026-11-25，执行身份codex-integration-builder。根据SESS-007/qa-report.md、js-full.log和精确复现记录，唯一全量失败为旧model-dispatch-api.test.js断言routes.size=2，而005新增session-link后实际为3。未改生产源码、其他测试、版本、任务状态；005保持completed，未部署、安装、推送或调用真实模型。

仅修改 `plugin/dsh-agent-team/test/model-dispatch-api.test.js` 的原失败用例：

- 将数量断言替换为排序后的精确路径集合：`/api/agent-team`、`/api/agent-team/model-dispatch`、`/api/agent-team/session-link`。不能由任意额外路由通过。
- 保留model路由POST方法及后续全部原断言：默认禁用、无数据库、输入与大小限制、workspace/owner正文无权越界、缺依赖、隐藏敏感错误、creates=0。
- 补team/session-link的GET/POST方法、buffered请求体；新路由GET的no-store及v1 capability；新路由POST正文的owner/auth/callerSessionId/senderRole冒名字段均400/INVALID_INPUT；GET和拒绝请求不得创建root/message数据库。

权限证据边界：仍通过已取证的Connection exact Fetch owner-only注册机制接线；该单测不冒称对真实宿主认证令牌或网络做验证。正文身份拒绝及旧模型路由403均为本轮实际定向断言。

## 实跑

cwd `plugin/dsh-agent-team`；TEAM_TEST_PYTHON使用DSH bundled Python。

1. `node --test --test-name-pattern='official exact-route candidate default disabled' test/model-dispatch-api.test.js`：1/1 pass，exit0。原始日志 `final-route-repro-fix.log`。
2. `node --test --test-reporter=spec test/model-dispatch-api.test.js test/host-route-guard.test.js test/session-link-integration.test.js`：25 tests，24 pass，0 fail，1 skip，exit0。原始日志 `final-route-tests.log`。跳过为原环境条件用例，未删除/放宽。
3. `git diff --check -- plugin/dsh-agent-team/test/model-dispatch-api.test.js`：exit0。
4. 与007的source-manifest逐文件重算对比，输出 `final-route-baseline-check.json`；用于确认本次只有该测试输入变化，生产源码未改。

本次没有重跑全量、没有生成候选包。请原reviewer复核此窄修，然后007按新基线重启全量验证；503例失败历史保留，不将定向通过替代全量。
