# 阶段二存储层候选包核验

状态：VERIFIED_CANDIDATE_NOT_INSTALLED。只生成隔离候选，没有安装、重启或接入宿主。该候选固定阶段二存储基线，不改变建议顺序：先验收阶段三核心，再统一宿主接线。

## 产物

目录：`projects/workbench-v10/artifacts/stage2-candidate-2026-11-24T09-50-07-365Z/`。

- `dsh-agent-team-0.5.7-stage2-storage-candidate.tgz`
- SHA256：`25464906CBD22BB9CC040C5EE1D69FE9B5C16C1E8440219CDD09E3FFDE7DA9C4`
- 大小：246188 bytes；29 个常规文件。
- `manifest.json`：源输入 SHA256+mtime、包内文件 SHA256+长度、相对 JS 引用检查、构建/语法/解包测试命令及日志。

## 范围

显式包含 project-identity、relation-store、legacy-adapters；排除 loop-store 及所有测试、脚本、业务数据、pycache、嵌套安装包。保留其余既有宿主插件模块，未新增阶段二 HTTP/GUI 接线。阶段二模块是库，不能把包存在视为已启用功能。

这里的阶段二源码包含后续修复，不是历史阶段二交付字节的重建。暂存 package.json 保留 0.5.7、main/exports/dependencies/peerDependencies/dsh 字段，仅 files 改精确清单、删除无需随包的构建脚本入口；真实 package.json 未改。同版本号不意味着与已有 0.5.7 包相同，必须按本报告哈希标识。

README 保留历史发布说明，里面的旧数量/版本不是本次依据，以 manifest 及本报告为准。cordis.patch.yml 包含本机路径，未验证其他机器。Python helper 同目录资源在包内；agent_team.py 仍依赖工作区提供，包不自包含。外部/peer依赖未安装或联网核验。

## 核验

1. node --check 构建器 exit 0；在独立 TEMP/package 拷贝显式输入，执行既有 build.mjs，核验 lib/client.js 与源码 wrapper 转换逐字一致。
2. Windows tar 离线生成标准 package/ 根目录 tgz，无 npm lifecycle 执行、无源码移除。解包常规文件与期望 29 项完全一致，逐文件与暂存字节一致。所有包内 JS 语法检查 exit 0，静态相对 JS import/from/new URL 引用目标均存在（不是完整动态依赖证明）。
3. 解包 src 被复制到独立 repository-shaped TEMP；当前测试文件放入其 test 目录，测试相对导入确实命中解包 src。固定七文件阶段二套件连续三轮：91 tests / 91 pass / 0 fail / 0 skip/cancel，均 exit 0，耗时 18241.2154 / 21535.6443 / 21561.2869 ms。
4. 测试前后解包 src 文件哈希一致；候选输入源文件哈希+mtime 与构建前一致。仅证明显式候选输入，未宣称整个工作区没有其他会话修改。
5. 主会话另执行 Get-FileHash、Get-Item、tar -tzf 复核最终包哈希、大小、内容和三轮计数，exit 0。
6. 仅全部验证完成后才把候选归档复制到最终目录；消费者须同时核对成功 manifest 和 archive SHA256，不能仅凭 tgz 存在。

## 构建过程失败记录

原始日志保留在各时间戳 artifacts 目录，不作为通过候选：

- 09:45:32Z 尝试 npm pack：Windows cmd 引号被保留进入 --pack-destination，ENOENT；未通过。
- 09:47:07Z npm pack 返回中断状态 3221225786，日志为 ^C；不定性为源码失败，不冒充成功。
- 09:49:05Z 离线 tar 首次清点检出 scripts/build.mjs 多余项，实际精确清单断言失败；修正归档排除规则后重新完整验证。失败构建的包只保留在 TEMP，不发布成功 manifest。
- 最终 09:50:07Z 批次通过所有步骤。上述是构建器缺陷修正，不是插件测试首轮失败后忽略；最终包内三轮无失败。

## 下一步

现在只完成基线候选准备，不建议直接安装。按已讨论顺序，只读验收阶段三核心交付与反例，稳定契约后统一设计宿主授权/事件/HTTP/GUI接线，再重新构建集成候选。安装、重启、真实 S4 与业务签收均未发生，不在本次结果内。
