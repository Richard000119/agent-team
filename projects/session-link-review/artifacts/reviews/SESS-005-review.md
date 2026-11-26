# SESS-005 独立后端/工具集成审查

审查人codex-independent-review，2026-11-25。最终结论：Approve；正式裁定时005为review，作者codex-integration-builder与审查人不同。范围仅005后端/工具与协调者明确增派的两store构造失败资源修复，不审006 UI，不修改作者源码。

## 已核实的集成路径

- session-link-tools.js使用真实宿主defineTool形状：parameters为属性DSL，selection对象显式additionalProperties:false、嵌套必填字段使用required:true，output为string schema及text render。提取的dsh-tools/lib/index.js:2974起register确实接受该定义并返回disposer，包根导出defineTool，当前安装版本0.2.1-rc.2落在optional peer范围。测试使用实际提取schema.js/json-schema.js编译器，只stub旁支依赖；注册器/Connection/模型宿主仍为隔离fake，不冒称真实进程注册/可见性验收。
- Auth只从exec.agent/header、可用时live Agent对象一致性、workingDirectory.get(session)、归档/根身份/注册成员/realpath生成。工具参数白名单拒绝身份字段，未把args合并进Auth。roots还执行fresh身份和管理权限核验。
- 两HTTP exact routes由已取证Connection owner规则保护；后端只能构造owner上下文，sourceBindingId只是显式代发选择，消息actor记录owner-on-behalf。工具路径与HTTP路径使用同一runtime和懒初始化的同一roots/messages实例，原有POST在tracker门控前分流session-link action，非tracker工作区可用。
- 独立复跑 `node --test --test-reporter=spec test/session-link-integration.test.js`：13/13 pass、0 fail、0 skip，exit0；原始日志SESS-005-entry-targeted.log。实际apply入口测试完成A工具发送→B工具关联回复→HTTP读取原消息response=replied，用真实临时SQLite持久化并核对requestId、收发端点、幂等重放和prompt次数，没有stub服务返回值。未知回执只读查证不重发，execution一直unknown。
- 缺tools/helper/currentDirectory/controller/model服务、partial注册错误及消息schema故障有隔离测试，旧GET路由仍可用；capability查询不建数据库、不创建会话、不选模、不prompt。分项capabilities标明atomicRevocation:false/executionTracking:false/acceptedMeans:admitted，不新增跨库原子撤销保证。注册回滚、dispose取消在途等待/持久化unknown/撤销7工具/关闭已返回数据库句柄有测试。
- package与index版本均0.5.8-session-link.1；dsh-tools optional peer声明存在；files白名单为运行源码、lib/client.js、docs/*.md等必要交付，不包含取证host-source、测试和项目artifacts。本审查未pack或部署。

## 合流资源修复核验

005作者报告两store构造器在PRAGMA失败前分配的DatabaseSync句柄泄漏，协调者明确由005作者修root-store、006作者修message-store。修复现已合流：root把初始PRAGMA/BEGIN纳入初始化try，失败尝试ROLLBACK并close；message用外层try覆盖全部分配后初始化及statement prepare，初始化ROLLBACK失败不遮蔽原异常，外层close后重新抛原错误。生产修复未删除或重建坏数据库。

独立执行 `node --test --test-reporter=spec test/session-link-store-lifecycle.test.js test/command-message-constructor.test.js`：10/10 pass、0 fail、0 skip，exit0；日志SESS-005-constructor-targeted.log。root覆盖坏字节与不支持schema的错误码/字节保留及当前进程rename可行；message覆盖真实子进程坏字节unlink、早期PRAGMA/BEGIN、schema读取/写入、audit准备、commit后准备失败和ROLLBACK失败，核对close一次且原异常保持。测试删除/rename仅针对临时fixture，生产源码没有相应坏库删除操作。

独立重跑原005双store探针：两者均ERR_SQLITE_ERROR且handle released，日志SESS-005-constructor-probe.log；原EBUSY已消除。

## 回归证据与最终裁定

另独立执行p0-host、host-route-guard、model-dispatch-signal三份已有入口测试：9例、8 pass、0 fail、1原有宿主环境skip，exit0；日志SESS-005-existing-routes.log。没有重复全量。作者保存的联合相关回归为94例、93 pass、0 fail、1 skip；这不是最终合流树的统一全量结论。

identity、持久A工具→B工具reply→HTTP读取、分项降级、正常及构造失败资源释放、版本与optional peer/发布白名单均满足本阶段约定。无剩余005审查阻断，通过CLI批准completed。未重开已completed的003/004，未改 .Codex/tasks/board.json。统一全量和实际包清单验收留007，真实DSH加载/工具可见性和双向闭环留008。固定旧端点的两库撤销竞态已明示，不把它或真实宿主尚未验收当新增源码阻断。
