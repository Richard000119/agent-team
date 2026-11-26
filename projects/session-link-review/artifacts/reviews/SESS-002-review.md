# SESS-002 独立契约审查

审查人：codex-independent-review；日期：2026-11-25。结论：Approve；审查时任务为 review，执行者 codex-host-contract，与审查身份不同。

## 范围和结论

针对 host-contract.md、coder-brief.md 的关键契约定点复核，未发现阻断后续候选实现的问题。未广泛重新提取宿主、未执行宿主代码或模型调用、未改生产源码。此批准是静态契约交付批准，不代表真实 DSH 验收通过。

## 关键核对

以下路径相对于 artifacts/SESS-002/host-source/；行号为已提取副本。

1. **new / existing 明确分开。** desktop-workbenches/client.js:1167-1207 的 ensureSession 是前端导航：找不到 savedSessionId 会创建，sessionRequests 仅保留进行中 Promise。dsh-api-session-controller/lib/index.js:457-484、534-536、796-826 证明按指定ID创建可以复用空白会话，也可能新建其他ID，且 attach 失败时错误携带已创建ID。契约禁止 existing 调 create、禁止 unknown 重建，要求先预留 operationId/requestedSessionId、核对返回ID，并把创建与CAS绑定拆开，符合源码。

2. **宿主签名有根据。** dsh-api-session-controller/lib/typert.host.js:2831/2835 的 create 没有 title/model/operationId；2959 的 prompt 包含 requestId/sessionId/mode/content；2923 的 page 要求 throughSeq；2867 的 follow 没有 afterCursor。index.js:3417-3424 的 inspect 是附着会话/持久冷读，不激活Agent；3593-3605 的 prompt 要求第二参数 AbortSignal。契约区分应用 API 与宿主 API，未把设计字段传成宿主参数。

3. **模型选择和副作用准确。** index.js:293-310 依次使用 pending selection、历史 requestHeader 和默认模型，没有调用者模型继承。834-853 的 selectModel 返回 normalized selected，并后台 saveSelection 全局默认。文档明确 new 显式选择、existing preserve、选择失败保留已创建ID，并要求UI说明全局默认副作用；model-required 是应用降级状态。

4. **取消、去重和恢复没有过度承诺。** index.js:3593-3595 只在 prompt 入口检查取消；995-1035 在异步 admission 前检查 hasPromptRequest；1198-1208 查询该Agent的待处理队列与 user/message rpcId，不比较正文hash，也没有全局持久索引。因此调用后的取消/超时/不明异常→unknown，不自动重发，插件自己事务预留和冲突检测是必要的。dsh-agent-loop/lib/index.js:103-109 的 claimed 为实时 dispatch；806-810 区分 followup/steer。文档没有把 accepted 当执行完成，也没有凭任意 turn/end 推断消息执行。

5. **可信工具身份与 owner HTTP 分离。** dsh-tools/lib/index.js:838-869 验证 args 后单独传 exec；dsh-tool-subagent/lib/index.js:442-444 实际消费 exec.agent。dsh-working-directory/lib/index.js:30-38、76-77 支持有效cwd projection，与原header.cwd分开。dsh-client-connection/lib/index.js:826-831 在 exact route 前检查 owner，handler只得Request。契约据此要求工具从exec生成Auth，HTTP仅 owner-on-behalf，不以正文/选中会话/Origin伪造模型身份。初次绑定与任意管理权限的授权另行判断，能力不依赖tracker写权限，边界清楚。

6. **003/004/005/006 共用签名与ownership可执行。** 003输出 roots.ensureRoot/bindRoot/resolveSource/resolveBinding/inspect；004消费这些绑定接口并输出 messages.send/reply/inspect/reconcile；005以同一实例接工具/HTTP且独占index.js和package.json；006消费HTTP并负责owner代发、revision和unknown展示。input中的requestId/targetBindingId/expectedRevision/body与工具示例一致；工具/HTTP transport字段不覆盖Auth。两SQLite非跨库原子事务，文档明确旧端点投递竞态，并把更强的dispatch lease承诺留给005实际实现与测试，未声称两次检查足以原子撤销。

7. **复用现有消息栈。** coder-brief 明确接管未跟踪command-message/session-delivery文件需协调者授权ownership，不另建平行消息栈。定点查看当前service.send/store.create及session-delivery，确认未传入目标fingerprint、调用后abort记failed等修订方向有实际源码依据。旧测试不能替代新契约测试，简报已列出多进程、崩溃窗口、异目标/异replyTo冲突、回投失败、身份与revision等验收重点。

## 证据完整性与边界

对本次引用的8份副本（session-controller实现和声明、desktop-workbenches/client、agent-loop、tools、tool-subagent、working-directory、client-connection）逐一计算SHA256，均与source-manifest.json一致。没有重新解包归档或探测宿主进程。

真实加载/工具可见性、busy/cold实际表现、跨工作区和重启、A→B→A闭环都留SESS-008；这不阻断003/004按静态契约开发。当前承诺只允许候选实现推进，不能提前宣称已部署或真实链路通过。

## 下一步

通过CLI批准SESS-002为completed；SESS-001已独立批准，可由Commander派发003/004。后续审核须检查上述契约是否实际落地，尤其unknown无重发、Auth入口隔离、模型默认副作用和绑定竞态。未修改 .Codex/tasks/board.json；未自派下游任务。
