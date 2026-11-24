# 阶段一/二验收尾项操作记录

日期：2026-11-24（Asia/Shanghai）。范围：文档尾项修订、TEMP 演练、源码回归与候选输入观察；未打包、安装、重启宿主或登记业务签收。

## 1. 本次改动

- V09-01 B1 的 S4 改为 unknown：原引用没有可追溯的真实宿主成功索引记录，不把源码/声明产物当成 S4。
- V09-03 备份只支持 SQLite 一致性在线快照，或停写、核实 checkpoint/日志状态并关闭连接后的冷备；取消打开状态三文件复制。
- 失败恢复统一整套退回恢复前副本；后续事件单独保全，不直接拼回旧活动状态。同 id 不同内容必须报冲突。
- 历史返修报告追加 §10，明确新规则取代历史的 B1 已用、三文件复制及追加后续事件措辞。
- 新增 backup-recovery-drill.mjs，仅使用 TEMP 合成数据与真实 relationStore API；不提供生产恢复服务。

## 2. 隔离演练

脚本先 node --check 通过，再连续三轮运行 exit 0；主会话阅读脚本与结构化证据后额外独立执行一次，exit 0。

- Node v24.17.0 / 内置 node:sqlite。
- 两 mission 使用相同 taskId，分别创建 Assignment → Attempt → Submission → Review，并登记合成计划。
- WAL 214272 字节：单独主库复制读到 assignment=0；在线原库与 VACUUM INTO 副本均为 2，VACUUM 前后 WAL hash 不变。
- 所有连接关闭后冷备；两种备份均恢复完整关联。
- 活动事件去重为 2 条，后续 1 条单独保存，不自动重放。
- 共用 restore()：完整安装后的校验失败、逐文件切换 1..5 每个故障点，均整套还原恢复前文件成员及逐文件 sha256。
- 错误哈希、正确哈希但损坏 SQLite 两类备份均被拒绝，目标不变。

脚本 SHA256：F71DAE9419FCB8605C0B0B04AE53BCC4829946CC9AEA97E9E6FF9CE8503A076C。

主会话独立证据：`C:/Users/Administrator/AppData/Local/Temp/workbench-backup-drill-8LVYym/evidence.json`。
三轮证据根目录：`workbench-backup-drill-NLGDVr`、`workbench-backup-drill-R0tjtC`、`workbench-backup-drill-j4wlRV`（均位于 Windows TEMP）。

限制：manifest/restore 是演练脚本自建逻辑；依赖合成身份、显式停写和可捕获同步错误；不证明断电原子性、跨进程锁、fsync 耐久性、备份真实性、生产性能或真实宿主功能。重复事件验证使用合成 JSON，不是生产事件格式全覆盖。

## 3. 回归与取证

证据目录：`C:/Users/Administrator/AppData/Local/Temp/phase12-closeout-20261124-171930/`。

- 首批 round-1/round-2 exit 1，round-3 exit 0，不能称为首批稳定通过。失败来自全树守卫：差异点名本会话正在修改的 V09-03 和新增演练脚本；不是在未取证时推断他人改动。保留原始失败日志，不删除或改写。
- 停止工作区编辑后，重新执行三个完整 frozen-round：各 91/91，通过，无失败/跳过/取消，exit 0。耗时 68034.5747 / 61957.2456 / 58144.3679 ms。
- frozen-before.json 与 frozen-after.json SHA256 完全相同：39E2123B99087C408141C0FD6D8E629B3288383E3FD30A69A8D7FF3659E16EF5。范围为四个关系/兼容/身份源码、运行器/夹具、两份修订文档和演练脚本的 sha256、mtime、长度。
- relation-store / loop-store / legacy-adapters / project-identity 自本次操作前至独立复核时 sha256 与 mtime 均未变；本次没有修订插件生产实现。
- check-contract-enum-parity：4/4 MATCH，exit 0；verify-round2-consistency：11/11，exit 0。既有文档检查较弱，不能替代恢复演练或人工语义审阅。
- 演练三轮包装命令曾因 PowerShell 引号解析 SyntaxError 退出 1，未运行演练；改用直接 PowerShell 循环后连三轮通过，该命令错误不隐去。

## 4. 候选准备结论

可进入候选范围评审，但**不是已批准打包、不是已冻结可发布包**。

package.json 声明候选输入含 src、lib/client.js、cordis.patch.yml 等。已记录 28 个相关输入文件的 sha256/mtime/长度到 TEMP 的 candidate-inputs-observed.json，并再次核对变化数 0；这是一个时点快照，没有全仓互斥锁，也没有保证其他会话后续不改动。

工作树包含大量此前已有的 modified/untracked 文件，不能用干净 git 状态或空 diff 证明交付边界。已有 0.5.7 tgz 未由本次生成，未证明与当前源码相同，不应直接拿来部署。

后续门槛：确认阶段二/阶段三候选范围（同一 src 通配会带入后续模块）→ 生成新包并清点内容/复核输入哈希与构建产物 → 经用户明确授权安装及重启 → 核实实际加载版本 → 专用验收项目完成宿主/GUI 场景 → 用户业务签收。

本次没有真实宿主 S4、GUI 渲染或生产恢复成功的主张。

## 5. 工作区证据副本

独立演练结构化结果已复制为 `stage12-drill-evidence.json`（SHA256 `9BE792466ED21B0C1F5D8C1D8532C72CF7064FADACD88EA9A97DB68CADB517D0`），冻结指纹复制为 `stage12-frozen-fingerprints.json`，均位于本报告同目录。日志与 TEMP 数据保留供进一步核验。

证据持久化第一次 PowerShell JSON 合并命令长时间无输出，主动取消；未产生目标文件（glob 核实）。随后直接复制既有证据成功，不把取消命令描述成成功操作。
