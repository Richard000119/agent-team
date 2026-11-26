# SESS-005 candidate integration

执行身份 `codex-integration-builder`，普通Codex会话。已通过CLI认领；没有创建其他会话/Agent，未安装、打包、重启、推送或进行DSH业务模型调用。源码中的宿主调用只由本轮隔离fake host测试执行。

## 实现

- 新增 `src/session-link-tools.js`：七个真实defineTool/register形状工具；独立的action/input白名单；只从exec.agent/header、live Agent核对、workingDirectory、registered workspace/realpath/root/archive建立Auth。正文身份字段拒绝。实际helper动态加载，不以生产shim替代。
- 新增 `src/session-link-runtime.js`：懒加载且独立的roots/messages数据库和服务，同一实例供HTTP与tools共用；拆分capabilities；未知结果只查证，不重投递。缺工具/helper/当前目录、模型依赖、宿主接口或存储时明确unavailable，旧插件仍加载。partial工具注册回滚；插件dispose取消等待、等待在途操作落盘、撤销注册、关闭已返回的数据库句柄。不新增消息订阅，execution始终unknown，accepted只表示admission。
- 修改 `src/index.js`：注册owner exact route `/api/agent-team/session-link`，并在现有 `/api/agent-team` 的tracker校验之前接同action；版本metadata与capabilities接线；生命周期关闭runtime。HTTP构造owner-on-behalf Auth，绝不将选择的session/body身份变成模型来源。
- 修改 `package.json`：协调者指定候选 `0.5.8-session-link.1`，index版本同步；dsh-tools兼容optional peer；发布白名单仅额外加入docs/*.md。未pack/安装。
- 新增 `test/session-link-integration.test.js` 和辅助依赖 `test/helpers/session-link-host-deps.mjs`。
- 协调者后续明确扩充ownership后，窄修 `src/session-root-store.js`：将PRAGMA纳入已有try/catch，确保BEGIN之前失败也guarded rollback/close/rethrow；新增 `test/session-link-store-lifecycle.test.js`，验证无效DB/不支持schema原字节保留与立即改名（Windows句柄释放）。未修改message-store。

HTTP/工具签名、capability、UI例子完整列在integration-notes.md。除了明确授权的root-store构造清理窄修，没有修改其他ROOT/message实现、client.js/lib或006的使用说明。工作树中这些文件的并发变化属于各自作者；未覆盖/还原。

## 验证

实际入口apply + 隔离fake host、真实临时SQLite，以及从本机源码提取的**实际defineTool/schema编译器**（SESS-002 host-source/dsh-tools/lib/types/schema.js和json-schema.js）。只对其HarnessError/util-values依赖及旧Config Schemastery使用test-only stub。它确实识别出了nested selection schema必须显式additionalProperties的接线错误，已在生产工具定义中修正。测试没有把手写defineTool替身算成真实编译器。

13项新增入口测试通过：七工具注册/撤销；能力探针无创建/选模/prompt、无新数据库；真实入口A工具→B、B关联回复→A，HTTP读取同一消息及幂等重放；非tracker工作区创建/绑定/发现；错误版本/未知action/冒名字段；exec缺失、live对象不匹配、子会话、越界；stale revision/错误reply端点；unknown admission证据查证不重发；缺tools/workingDirectory/controller/helper/model分项降级；partial注册回滚；消息schema故障不影响root/旧路由；dispose中断等待后释放正常数据库句柄；候选manifest声明。

联合相关回归命令（cwd plugin/dsh-agent-team）：

```
TEAM_TEST_PYTHON=<DSH bundled Python>
node --test --test-reporter=spec test/session-link-*.test.js test/p0-host.test.js test/host-route-guard.test.js test/model-dispatch-signal.test.js test/session-root-*.test.js test/command-message-*.test.js test/session-delivery.test.js
```

结果 **94 tests，93 pass，0 fail，1 skip**，exit 0；原始日志integration-tests.log。13项入口测试另有entry-tests.log；新增2项root构造生命周期回归也包含在94例中。该日志证明采样时的相关入口与root/message回归，不代表后续并发修改后的稳定树；完整统一QA与构建由007负责。

工具测试使用真实注册定义和隔离宿主上下文；fake Connection复现已取证的exact-route owner admission，未冒称对真实宿主HTTP做了认证测试。实际进程可见工具、包加载hash、真实busy/cold、A→B→A和重启留008。

## 边界和需协调处理的问题

没有跨两个SQLite的dispatch lease；capability明示atomicRevocation:false，消息固定旧端点并fresh验证，不能宣称重绑与发送撤销原子。UI需显示这一边界。无消息执行事件归因就保持unknown，没有用turn/end猜完成。

发现原root/message store构造器在invalid SQLite导致早期PRAGMA失败时泄漏未返回句柄；原Windows探针复现EBUSY。详见cross-module-findings.md与store-constructor-leak-probe.log/脚本。协调者授权005窄修root-store后复跑：`store-constructor-after-root-fix.log` 中root为handle released，message仍为EBUSY；message-store已明确路由006/原004作者，未由005越界修改。正常schema拒绝及正常已返回handle的dispose路径已测。稳定候选QA仍需006修复合流后验证。

下一步：本任务complete-task交独立review；构造器问题单独路由，不自审、不部署。007之后才生成候选包。
