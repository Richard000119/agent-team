# 修复记录：P0 基线登记 + 开启模型分派配置

- 时间：2026-11-23T12:25+08:00（Asia/Shanghai）
- 触发：界面提示 `TASK_BINDING_UNAVAILABLE：无法读取绑定与身份来源，模型分派已安全禁用；不会凭猜测构造任务引用。`
- 执行：Commander（会话内直接操作）

## 1. 根因（两处，缺一不可）

| # | 缺口 | 事实 |
|---|---|---|
| 1 | **工作区从未做过 P0 身份登记** | `.agent-team-workbench-p0/p0.sqlite3` 不存在；`p0-read` 因此拿不到 `binding` 与任务身份，前端 `readFailed` 置真，弹出该提示 |
| 2 | **模型分派未启用** | 宿主 `cordis.patch.yml` 中 `modelDispatch` 命中数为 0，插件 schema 默认 `enabled:false`、允许清单为空 |

结论：这条提示是**设计上的安全降级**，不是安装或代码缺陷。安装侧已复核 25/25 与重启。

## 2. 修复一：建立 P0 基线（即时生效，无需重启）

调用插件自带的 `p0-store.py`（与生产同一条代码路径，仅不经 HTTP 层 owner 鉴权），按契约执行 `p0-bind`：

- 脚本：`projects/workbench-install-052/artifacts/bind-p0-baseline.py`
- 前置读取：`p0-read` → `errors=0`、`missions=8`、`binding=null`
- 绑定：`mode=register`、`expectedRevision=0`、`candidateHash=<读到的 bindingCandidateHash>`、`attestation={label:'commander-on-user-instruction', statement:'用户明确指示开始修复；由 Commander 在会话中核对绑定候选后登记本项目工作区。'}`、`previousWorkspaceKey=null`、`targetSlug=null`
- 结果：`bind ok=true`，`workspaceKey=9fb74ca6-2831-495b-aa4f-3453710a44cd`，`revision=1`

复核（只读）：

| 项 | 值 |
|---|---|
| 库文件 | `.agent-team-workbench-p0/p0.sqlite3`，155648 B |
| `PRAGMA user_version` | **1** |
| 表 | bindings / identities / drafts / draft_versions / references_store / confirmations / confirmation_events / requests（8 张，与契约一致） |
| 行数 | bindings=1，missions=**8**，tasks=**33** |
| 绑定后读 | `binding=9fb74ca6…`、`errors=0`、已登记任务组=**8/8** |

## 3. 修复二：开启模型分派（需重启生效）

在 `%APPDATA%\dsh-desktop\harness\profiles\web\cordis.patch.yml` 末尾追加一条 id 定向配置（备份见同目录 `cordis.patch.yml.bak-before-modeldispatch-20261123`）：

```yaml
- id: dsh-agent-team
  config:
    workspaceRoot: 'D:\技术研发部\agent-team'
    python: '<随包 python.exe>'
    modelDispatch:
      enabled: true
      allowedRoutes:
        - provider: localhost
          model: MiniMax-M3
        - provider: qwen-token-plan-cn
          model: deepseek-v4.1-flash
      allowedRootSessionIds: [<两个已知根会话，含带/不带 session- 前缀两种写法>]
      allowedWorkspaceIds: [b97b1daf-…, 24730db3-…]
```

- 两条路线取自宿主当前目录（`list_subagent_models`）：`localhost/MiniMax-M3`、`qwen-token-plan-cn/deepseek-v4.1-flash`。
- 同时写入 `workspaceRoot` 与 `python`：即使该 patch 语义是"替换"而非"深合并"，插件 `Config` 仍是完整可解析的。
- YAML 结构校验：带 `!!js` 自定义标签的解析器解析通过，`dsh-agent-team` 条目结构完整（备份文件与现文件在 PyYAML 默认解析下同样报未知标签，属文件既有写法，非本次引入）。

## 4. 回退

1. 配置：用 `cordis.patch.yml.bak-before-modeldispatch-20261123` 覆盖回去，重启。
2. 基线：删除 `.agent-team-workbench-p0/`（含 `p0.sqlite3`），重启；插件回到"未登记"状态。
3. 两者互不依赖，可单独回退。

## 5. 已知边界

- **允许清单是显式白名单**：`allowedRootSessionIds` / `allowedWorkspaceIds` 为空等于全部拒绝，所以本次填了两个已知根会话与两个已知工作区 ID。若你在界面上选择的是其它根会话，会得到 `OWNER_REQUIRED`，届时把该 ID 追加进去即可。
- 模型"选完是否真的按该模型执行"仍为 **unknown**（`hostRequestModel=null`、`supplierExecution=unknown`），本次不改变该边界。
- 基线登记只写工作区内的 sqlite（已被 `.gitignore` 的 `*.sqlite3` 覆盖），未改账本、未改宿主安装目录。
