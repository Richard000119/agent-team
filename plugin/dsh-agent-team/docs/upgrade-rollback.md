# 升级、迁移与保留新写入的回退

本步骤由维护者在受控窗口执行。本文是操作说明，尚未对本轮候选执行真实安装/回退。先完成综合回归与文档审核，再在016冻结唯一候选，017核证，018晋级同一包。

## 冻结候选与备份

1. 记录源码版本、dirty文件manifest和构建输入，在受控副本构建一次，验证bundle和包内资源。打包用 `npm pack --ignore-scripts --pack-destination <绝对输出目录>`，dry-run也加--ignore-scripts；不要在冻结后触发prepack。记录tgz路径/大小/SHA256和安全解包后的逐文件清单。
2. 包清单必须包含src三个Python兄弟脚本、templates/tracker/agent_team.py与teams/teams.yaml、实际lib/client.js及本操作文档。不能只通过根CLI测试推断包内模板可用。
3. 记录当前profile、插件依赖/锁文件/配置、旧包来源及哈希、活跃会话和功能开关。只把必要本地备份放在受控位置，不打印密钥配置。旧源码、依赖、装盘、运行版本可能不一致，逐项记录。
4. 暂停受影响根的新写入，等待已提交操作明确回执/flush。在静默窗口导出数据；当前migration-export为文件级副本，未提供并发写的一致快照保证。不要直接拷贝正在写的SQLite或WAL当一致备份。

PowerShell核包示例（把占位路径换成真实已冻结包）：

```powershell
$candidate = '<冻结tgz绝对路径>'
Get-Item -LiteralPath $candidate | Select-Object FullName,Length
Get-FileHash -LiteralPath $candidate -Algorithm SHA256
```

该命令只核磁盘包，不能证明安装或加载。

## 正常安装与加载证明

在DSH「插件」的正常Plugin Manager bundle安装入口选择同一绝对tgz并启用。接口如暴露installBundle，字段以当前界面/schema为准；不要猜测RPC或从历史脚本复制旧包路径。记录非敏感返回：package、目标profile、application状态、时间。

- applied：应用请求已返回；仍需下述后验。
- restart-required：先检查活跃会话与待查证请求，在维护窗口正常重启既有Harness，再后验。不强退进行中的DSH。
- 失败：保留安装输出、原包、配置和数据，不直接覆盖node_modules或改app.asar补救。

后验分别核对：profile声明/lock与目标包一致；装盘逐文件hash与tgz内容一致；认证页面的能力版本/开关及实际加载bundle匹配；新旧进程时间和正常页面操作。不能只看version字面量或磁盘文件相同就认为已加载。

宿主正常界面确实要求登录时才由操作者登录；匿名GET401不能证明桌面登出。不要提取token/cookie或为测试开放调试口。新CUA已能读DSH，但曾被用户Escape停止；后续操作须重新协调，不能据此宣称插件管理页已核验。

### 运行中的进程会继续用旧 generation 的真实路径（2026-11-28 事故）

实证：把旧 generation 目录从 `.generations/live/` 移走（为安装新版本腾位置）后，正在运行的 Harness 立刻在任务分组上报
`HTTP 500 · 任务工具未返回有效结果（退出 2）… can't open file '…live/dsh-agent-team+0.7.0-rc.32+…/src/bridge.py'`。
原因是 Node 在 import 时把 profile 里的 junction 解析成**真实路径**，进程后续按该真实路径 spawn `bridge.py` / `p0-*.py`、读 `templates/`；目录一旦移动就全部失效，而宿主不会重新解析。

因此安装顺序固定为：

1. 建新 generation 并投影（desired.json / overrides / node_modules junction 全部指向新 id）；
2. **保留旧 generation 目录原样**，先正常重启 Harness；
3. 重启确认新版本已加载后，再清理旧 generation。

任何情况下都不得在 Harness 运行期间移动或删除它正在使用的 generation 目录。若已误移，最小恢复是把该目录按**原路径**放回（包内容缺失时可用新 generation 的文件回填——`bridge.py`、`p0-*.py`、`templates/` 在两个版本间未变），并用只读请求自证：
`'{"action":"snapshot"}' | python -X utf8 <原路径>/src/bridge.py --workspace <工作区>` 返回 `{"ok": true, …}`。


## 旧数据迁移

workspace-*动作经已认证正常宿主入口发送POST /api/agent-team，以真实workspaceId选择注册根，不接收任意目录。以下是维护者请求形状说明，不是要粘贴到DSH聊天发送消息；使用宿主支持的API调用面板/操作入口，未提供的按钮不能自行假设存在。

1. workspace-status读取四态和能力；纯读不初始化。
2. workspace-migration-preview（可给migrationId）生成ownership/conflicts/aliases/fingerprint。目标根零落盘，但控制根有迁移日志；检查同slug/taskId跨根冲突、路径/版本/身份缺失，不静默合并。
3. workspace-migration-export使用单独export migrationId保存schemaVersion、计数、hash和exportDir/manifestPath/logPath。保存原返回路径，不自行猜目录。
4. 明确确认后用preview的migrationId和fingerprint调用workspace-migration-apply。只adopt旧身份、补缺tracker和索引，不重生ID；观测变化则OBSERVATION_CHANGED，重新preview而非盲重试。
5. 检查每根checkpoint、标记和全局索引，重读状态；核旧任务、审核、消息与身份仍在。同ID重复提交按检查点/幂等结果恢复。

请求示意：

```json
{"action":"workspace-migration-preview","workspaceId":"<已注册ID>","migrationId":"<本次previewID>"}
```

```json
{"action":"workspace-migration-export","workspaceId":"<已注册ID>","migrationId":"<独立exportID>"}
```

```json
{"action":"workspace-migration-apply","workspaceId":"<已注册ID>","migrationId":"<previewID>","expectedFingerprint":"<preview原返回>","confirmed":true}
```

不要把export覆盖preview的迁移日志。失败保留code、stage、检查点；修正原因后按原操作恢复。未写启用标记时写门保持关闭；B失败不应改A。未知schema拒绝，不手工改版本号绕过。

## 回退操作卡

代码回退和数据恢复分别处理。关闭多工作区/AI/统一下发开关不删除已写数据，也不是对未知请求的取消。原ID待查证记录须保留。

1. 停止本次受影响写入，记录当前请求与回执；用新的migration-export导出当前状态，保留旧基线，避免丢升级后的新写入。
2. 在隔离恢复副本调用已导出的库函数 `assessRestore({exportDir,targetRoot})`。它不是HTTP action或界面按钮。实际import路径为插件src/workspace-lifecycle.js，targetRoot须是核实过的隔离副本规范根。
3. 保存unchanged/changed/absent分类。`canDirectRestore:false`表示有新写入，禁止直接旧快照覆盖；先保留新导出，由维护者在隔离副本比较并制定增量合并/恢复。它不自动完成冲突合并。
4. 仅在隔离副本验证恢复文件hash、任务/消息/审核和身份，再安排真实恢复窗口。禁止整目录恢复desktop-storage或用陈旧账本抹掉新会话。全局roots/messages与各根业务数据应分别核验，不能误搬成每根副本。
5. 通过正常Plugin Manager安装经核实的旧包/配置checkpoint，按application状态正常加载，重验可读和原ID查询。代码不兼容新schema时保持只读/停写并报告，不强行降schema。
6. 记录演练时间、执行者、源/目标hash、保留的新写入和结果；演练未完成继续标U。018发布只晋级016验证且017批准的同一tgz SHA256，不重构建；任何修码/换包都要重新冻结及受影响T/H验证。

库函数只读评估示意（在批准的隔离恢复副本中）：

```javascript
import { assessRestore } from '<插件绝对路径>/src/workspace-lifecycle.js'
const assessment = assessRestore({ exportDir: '<原exportDir>', targetRoot: '<隔离副本规范根>' })
console.log(assessment)
```

恢复不是自动按钮，assessRestore没有授权复制文件。实际写回必须由维护者在明确核实范围后执行，无法保证保留新写入时不做直接恢复。
