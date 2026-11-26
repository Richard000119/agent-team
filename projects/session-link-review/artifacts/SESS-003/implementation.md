# SESS-003 implementation evidence

执行身份：普通 Codex，assignee `codex-root-builder`。日期：2026-11-25（Asia/Shanghai）。依据已审核 SESS-002 契约；未启动子Agent/新会话，未运行DSH创建、prompt、startActivation或模型调用，未安装、重启、提交或推送。

## 交付

文件均相对 `plugin/dsh-agent-team/`：

- `src/session-root-adapter.js`：只包装已证实的 sessionController create/inspect/selectModel；有期限与取消等待；create不接受宿主signal，因此调用后取消/超时明确unknown。无prompt/resolveAgent/subagent回退。
- `src/session-root-store.js`：独立 `.agent-team-session-roots/roots.sqlite3`，SQLite BEGIN IMMEDIATE、操作预留和dispatch CAS、绑定revision CAS、唯一session/slot、权限快照事务复核。schema初始化串行化；版本不支持拒绝且不修改内容；目录和数据库符号链接拒绝。网络等待不持事务锁。
- `src/session-root-service.js`：冻结ensureRoot/bindRoot/resolveBinding/resolveSource/inspect接口；支持注册工作区根验证、新建显式模型、existing纯读取、幂等冲突、部分成功与unknown查证、授权及bindings发现。
- `test/session-root-adapter.test.js`、`test/session-root-store.test.js`、`test/session-root-service.test.js`：27项有针对性的接口/授权/故障/跨进程测试。
- 本目录 `integration-notes.md`：供004/005/006消费的精确扩充和身份、slot、model-required语义。

没有改 index.js/client.js/package.json/command-message 文件，也没有新建第二套消息栈。没有修改 `.Codex/tasks/board.json`。同仓库存在并发001/004等工作，不能把全部工作树diff归为本任务；本任务仅接管上述6个源码/测试新文件和SESS-003产物。

## 行为与授权

owner在已登记且路径可用的工作区管理根会话；owner是宿主exact route验证后由后端构造的上下文，绝非JSON自报身份。已绑定且fresh验证通过的overall-commander可创建根和绑定project-commander；不得设置/替换overall。project/unbound/subagent无管理写权限。授权根绑定的revision/session在创建dispatch CAS和绑定事务中再次复核。来源上下文仅接受可信后端生成的Auth，工具接入需005从exec.agent建立。

slot仅 `overall-commander`、`project-commander`；Binding兼容增加role=slot。overall全局最多一个，project每workspace一个，session不可同时占多个binding。overall可选，owner可先独立绑定项目根。resolveSource为消息模块提供role/slot、稳定session/workspace/revision；消息方向限制由004负责。

`inspect(auth,{})` 从数据库发现bindings，owner/有效overall可见全部，项目会话只见自身。带operationId的读取按可信actor命名空间；带bindingId按权限读取快照。列表可保留失效条目供显示；发送必须走fresh resolveBinding，不能把inspect结果当授权。

existing只inspect，不调用create/selectModel。new预留session ID后仅一次create；不同返回ID、attach部分失败、调用后取消/超时、崩溃窗口均可见unknown。未知操作重放/inspect只查预留ID，不再次create。发现正确header、目录和工作区后恢复created；不存在也不认为可重建。用户明确的新操作是另一个operationId。

创建成功先提交ID，再selectModel；失败保留created+model-required，无隐式再选/再建。正常成功记录normalized selection和 `modelSideEffect=host-default-selection-save`，说明宿主后台保存全局默认值。新建操作中/失败的模型状态通过持久operation阻止过早投递；绑定历史快照不改，resolve/list返回当前readiness。已有外部会话preserve沿用宿主选择。先前model-required的会话需DSH显式选择产生durable model/selection后，以新的existing操作查证并修复，再按CAS重绑。读取不会修改宿主模型。

## 实际验证

命令工作目录：`D:/技术研发部/agent-team/plugin/dsh-agent-team`。

`node --test --test-reporter=spec test/session-root-*.test.js`：**27 tests，27 pass，0 fail，0 skip**，exit 0。原始输出 `session-root-tests.log`。覆盖：

- 非空existing不create；同操作重放和异参冲突；角色/session唯一性和绑定CAS；重放返回历史revision。
- owner首次管理、总指挥有限管理、未绑定/项目会话拒绝管理、事务内过期总指挥权限拒绝；来源伪造字段拒绝。
- 错误路径、归档、origin=subagent、parentSession、缺失header/会话、未知工作区；fresh解析再次校验。
- 返回ID改变；attach部分成功；超时/取消未知；宿主已创建但本地写失败；unknown冷查证；模型选择失败保留ID与pending绑定防提前发送。
- 两个独立Node进程竞争初始化/操作预留及dispatch；两个进程争同slot CAS，失败事务无绑定残留；进程在dispatching被杀后不能重新claim；不支持schema字节不变；junction拒绝。
- UI重新连存储后可从inspect空输入发现相同bindings，按角色过滤，无需浏览器缓存binding ID。

完整JS回归 `TEAM_TEST_PYTHON=<DSH bundled Python> node --test --test-reporter=spec test/*.test.js`：**441 tests，439 pass，0 fail，2 skip**，exit 0，原始输出为 `js-regression.log`。该回归读取的是运行采样时的共享工作树，004等仍可继续改其负责文件，不能把本轮回归当作之后SESS-007的统一稳定树验证。Python源码未由本任务修改，Python基线由SESS-001独立负责，本任务未冒称重新执行。

## 限制和后续

服务未接线到宿主运行，005负责唯一index组装、工具声明和可信Auth构造，006负责UI、unknown与owner代发显示。根存储和消息存储之间无跨库事务，不承诺重绑撤销与发送绝对原子；005/007核实既定dispatch lease边界。源目录/SQLite软链接静态防护不是跨进程恶意文件系统隔离。宿主的exactly-once、真实工具可见性、busy/cold、A→B→A与重启均留SESS-008。

下一步：使用complete-task进入review，由不同身份审核；本任务不自审、不部署。

## 独立审查退回后的精确修订

SESS-003-review.md 指出的P1已修复：reconcile在宿主inspect前持有旧operation，延迟快照可能覆盖已落盘的created/ready/selection。新增事务内operation.version CAS；查证成功与失败都带观察版本，遇更新返回当前记录。旧记录version缺省0，无schema迁移。原始创建/模型正回执保持可从unknown收敛，没有将全部后续更新禁用。

新增精确交错回归：create已产生会话但暂挂回执→同operationId重放捕获无selection的快照并挂起→原始创建与选模成功落盘→建立binding→放行旧快照。修复前该回归确定性失败（`revision-before.log`，实际model-required、期望ready）；修复后确认replay、持久operation/selection、inspect操作、bindings列表和resolveBinding均ready，create/selectModel各一次。另加store层CAS/unknown收敛边界测试。

本次修订仅改session-root-store.js、session-root-service.js及其对应测试与本任务产物。修订后运行：

- `node --test --test-reporter=spec test/session-root-*.test.js`：**29/29 pass，0 fail、0 skip**，exit 0，原始输出 `revision-tests.log`。
- 未修改独立审查的 `SESS-003-race-probe.mjs`，直接重跑：positive receipt、delayed replay、durable result均ready；exit 0，原始输出 `revision-race-probe.log`。
- 按协调者要求未重复全量。此前441例回归仅对应修订前采样；不冒称为本修订后的完整回归。后续统一全量由SESS-007负责。

修订hash在 `revision-source-manifest.json`，原始source-manifest保留历史证据。重新complete-task提交review，仍需原独立reviewer复核。
