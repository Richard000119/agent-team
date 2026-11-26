# SESS-006 会话协作前端与构造器集成修复

执行者 codex-frontend-builder，普通 Codex 会话；2026-11-25，Asia/Shanghai。提交独立 review，未自审。

## 交付与接口

- `plugin/dsh-agent-team/src/client.js` 新增顶部“会话协作”入口和 SessionCollaboration 组件；`lib/client.js` 完全由原 `scripts/build.mjs` 生成，未手写bundle。
- 按002冻结契约及003/004/005 integration-notes消费专用 owner exact route `/api/agent-team/session-link`，GET读取分项capabilities，POST使用contractVersion:1和统一ok/data包络。普通会话API独立于旧tracker/ledger/project/model-dispatch动作，不改它们的控制路径。
- 持久roots.inspect({})恢复bindings，source默认不选择；创建/核对与bind分开。existing=preserve且只填sessionId；new=explicit provider/model，明确勾选selectModel修改全局默认值说明，改模型后确认失效。模型选择失败保留ID/error/model-required，并可切回已有核对。
- bind展示当前角色、会话与revision，明确确认后发送CAS expectedRevision；每轮明确提交自动生成operationId，进行中防双击只提交一次。结果未知时在POST前保存按工作区区分的本地操作handle，只读查证原操作，不自动重建。成功后明确新建相同配置使用新operationId，历史查询handle不会充当新意图。CAS冲突刷新绑定，重新确认后使用新版本提交。
- owner人工代发明确标识，sourceBindingId只作transport选择；不发送senderSessionId/callerSessionId/actor/Auth。source/target明确选择并固定目标revision；来源/目标变化时清理或禁用旧草稿，异步旧响应不覆盖新工作区/来源。
- 消息send/reply/inspect/reconcile都按冻结v1。每轮明确的新提交自动生成新requestId、同步flight guard防双击；未知结果在POST前保存完整载荷、来源/目标端点与revision。恢复journal以全局唯一sourceBindingId索引并含原workspace/端点快照，跨工作区选择同一来源也会恢复未决记录。只有相符的明确回执才核销；读取缺证据继续保留unknown并阻止新ID盲发。确定4xx拒绝保留可编辑草稿。关联回复只传原messageId，不提供任意目标；展示原回复关系和无需自动再回复。保存或核销失败均停发并显示明确错误。
- 投递/执行/回复分别显示，accepted只表示admission，execution缺证据保持未观测；legacy actor缺失显示未知，不冒称已认证工具来源。能力分roots/messages/tools，未tracker也可进入，缺工具不阻断独立HTTP能力。
- 复用既有atw组件、颜色、表单和滚动布局；所有输入有label，状态role=status/aria-live，错误role=alert，主要入口aria-pressed、按钮真实disabled，无新增前端依赖。

## 使用说明与候选边界

包内新增 `plugin/dsh-agent-team/docs/session-collaboration.md`；README顶部增加当前`0.5.8-session-link.1`候选说明和guide链接，原版本历史保留。005拥有package，已由其将docs/*.md加入files白名单；006没有编辑package或index。

指南涵盖路径、人工代发与工具身份区别、显式模型副作用、新建/复用/绑定、CAS、unknown与关联回复、限额和非原子撤销边界。当前未安装、部署或通过真实DSH/GUI验收；功能与包内容仍待007统一集成检查和008真实宿主验收，不把UI测试等同实装可用。

## 协调者追加：消息store构造器窄修复

已读取005 `cross-module-findings.md`、`store-constructor-leak-probe.mjs/.log`。原实现`new DatabaseSync`成功后，在进入cleanup try前执行PRAGMA/BEGIN，坏SQLite使早期异常逃逸，未返回handle无法由runtime dispose关闭；005真实子进程探针在Windows得到EBUSY。

仅改本任务额外授权的 `src/command-message-store.js`：从DatabaseSync成功后到整个工厂return置于统一异常关闭保护，覆盖早期PRAGMA/BEGIN、schema/migration/audit、COMMIT及提交后prepare。内层ROLLBACK异常受保护，最终始终调用close并重新抛出原始构造异常；生产逻辑不删除、截断或重建坏数据库。未改root-store，由005另修。

窄diff见 `message-store-constructor.diff`；为便于比较，以当前文本反向去掉本次三个小改动生成base，已严格核对base字节SHA256等于独立落盘的SESS-004 output-manifest值F10F7B509ED12A22984678C69411244BBADF95CBE32F797439F2A00706A2FB16，验证输出见message-diff-verification.log。此diff不包含004业务逻辑重写。

新增 `test/command-message-constructor.test.js`：独立OS子进程中写坏临时SQLite，确认抛原ERR_SQLITE_ERROR且字节不变，在进程退出前删除该**临时fixture**证明Windows句柄已释放；六种构造阶段故障注入验证exactly一次close及同一Error对象重抛；另测ROLLBACK异常不掩盖主异常且仍close。删除仅用于一次性测试fixture，生产构造器没有删除数据库行为。

## 实跑证据

Node v24.13.0。前端测试在VM中执行真实buildClient/组件/事件处理及异步状态流，使用轻量React hooks fixture和fake HTTP；不是只搜源码字符串，也不是真实浏览器/宿主GUI。

插件目录：

```powershell
node --test test/session-collaboration-client.test.js
node scripts/build.mjs
$frontendTests = @(Get-ChildItem test -Filter '*client*.test.js' | ForEach-Object { 'test/' + $_.Name }) + @('test/console-navigation.test.js','test/decision-label.test.js','test/task-acceptance-banner.test.js')
node --test @frontendTests
node --test test/command-message-constructor.test.js test/command-message-store.test.js test/command-message-service.test.js test/command-message-legacy.test.js test/command-message-recovery.test.js test/session-delivery.test.js
git diff --check -- src/client.js lib/client.js README.md
```

- `client-lifecycle-regression.log` / `client-targeted.log`：修订后29/29通过，0 fail、0 skipped，exit0。覆盖不同创建载荷、独立bind CAS、双击、显式owner选择、回复关联、unknown查证、网络/拒绝、缺服务、模型选择失败、绑定更新、旧响应及legacy来源显示；新增11项生命周期/持久恢复边界。此前18例日志保留在client-targeted-pre-lifecycle.log。
- `frontend-regression.log`：修订后93/93通过，0 fail、0 skipped，exit0。包含上述29及既有64项前端/导航/验收回归；具体文件见test-files.txt。此前82例日志保留在frontend-regression-pre-lifecycle.log。
- `message-constructor.log`：构造失败资源回归8/8通过，0 skipped，exit0。
- `message-regression.log`：相关消息/投递49/49通过，0 fail、0 skipped，exit0，含8项构造器回归。
- `build.log`：原build.mjs构建成功，exit0。build-manifest.json保存package构建前后相同hash、原脚本hash、source及bundle SHA256。005改package完成后采样，构建期间无漂移。source/lib均通过node --check；指定tracked文件diff --check无问题。
- `frontend.diff`为本任务tracked前端/README差异；output-manifest.json为七项交付文件SHA256；git-status-before/after.txt记录并发工作树。
- `client-first.log`保留初轮10过1失败：测试错误地将操作查证后的末次binding发现请求当作操作查询，修正断言检索对应operationId后通过；`client-second.log`保留11例阶段结果，最终已扩为18。

没有运行安装、重启、真实DSH模型请求或推送；没有改model-dispatch、index、package或roots。完整全量/构建产物打包由007统一，不借用SESS-001旧全量数字作为本次源码验证。

## 交接

005/007可直接消费专用route；UI严格按现有分项能力和v1字段接线。root操作本地handle只用于恢复查询，不是权限来源；清除localStorage后需协调者查持久记录，不能自动重建。当前消息执行跟踪仍未接入，UI保持unknown；cross-store atomicRevocation=false已展示并写文档。实宿主工具可见性、busy/cold/重启恢复及实际视觉验收留008。

## 独立UI review退回后的生命周期修订

已读取../reviews/SESS-006-review.md及补充通知。审查问题成立：上一版按载荷签名缓存完成意图，导致连续相同正文或配置静默重放；消息未决标识又只在内存里，刷新会丢失。现移除这层历史签名缓存，root/message/reply每轮明确提交在同步flight选中后生成新ID；未知操作保留原持久handle且只读查证。成功后新提交同正文/同回复/同模型配置均使用新ID。

message journal在任何POST前先写且回读核对，字段包含原workspace、sourceBindingId、source/target快照（工作区、session、revision）、requestId、完整payload和时间；unknown回执再保存messageId。持久存储失败不调用HTTP；核销失败则保留未决记录并阻止新发送。重新挂载、来源切换和工作区切换会恢复同一来源的原ID/草稿，绝不自动再POST。只对requestId、原来源/目标session、正文相符的明确accepted/rejected核销；有限inspect结果缺失时保持unknown，不新增后端API或猜测成功。未知损坏记录不被覆盖。localStorage是恢复索引，不是跨浏览器的事务锁或身份来源。

Fake backend现在按来源+requestId幂等短路并共享持久消息/操作集合，不再每次HTTP都造新消息。新增测试以真实组件行为证明：连续同正文明确发送/回复有两个ID和两次创建，双击一次；服务器先保存后丢回执，unmount/remount原ID可见且只读恢复；source/workspace往返和在另一workspace选同source不能绕过；inspect缺原记录不盲发；写入失败、核销失败、损坏journal均fail closed；连续同配置新建产生不同会话，未知新建恢复查询原ID后才可明确新建下一会话。

本轮仅重跑上述组件及相关前端回归，重新生成bundle；未重复全量、消息49例或构造器8例（其源码和对应测试未再修改，日志保留上一轮结果）。build-manifest与output-manifest已更新到本修订。提交独立UI复审，不自审。

下一步：SESS-006 complete-task提交review，由前端独立审查与005资源路径审查分别核验；不自审或自动进入发布。
