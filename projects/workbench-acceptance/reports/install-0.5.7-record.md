# 候选包 0.5.7 安装记录

**日期**：2026-11-24
**执行**：本轮会话（Captain）
**授权**：用户于 13:34 回复「我已经重启了」；随后在 13:41 选择「先不重启，先看证据」

---

## 一、结论先说

| 事项 | 状态 |
|---|---|
| 候选包是否已装进宿主配置 | ✅ **已安装**，`dsh-agent-team @ 0.5.7` |
| 装进去的字节是否就是这一轮改出来的 | ✅ **逐字节一致**，26 个文件零差异 |
| 宿主是否已经加载 0.5.7 | ❌ **没有** —— 当前进程 13:32:20 启动，早于 13:38 的安装 |
| 界面上「查看交付并验收」是否已出现 | ❌ **还没有**，需要再重启一次 DSH |

**所以：你 13:32 那次重启装不上 0.5.7 —— 那一刻 0.5.7 还没装进配置。
你重启之后我才装的。现在需要再重启一次，宿主才会加载它。**

---

## 二、装之前的状态（取证）

宿主把插件装在：

```
%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team
```

宿主配置 `profiles\web\package.json` 里是这样引用它的：

```json
"dsh-agent-team": "file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.6.tgz"
```

**`file:` 指向一个 tarball**。所以"安装"＝把这条指向改到新 tarball ＋ 重新装依赖。

装之前的实测：

| 项目 | 装之前 |
|---|---|
| 已装版本 | **0.5.6**（25 个文件） |
| `src/index.js` 有 `task-acceptance` 路由吗 | **没有** |
| `src/index.js` 有 `acceptanceError` 吗 | **没有** |
| `src/manager-store.js` 有跨进程锁 `acquireLock` 吗 | **没有** |
| `src/core.js` 有 8.3 规范路径修复吗 | **没有** |

也就是说：**你重启之后跑着的，仍���是完全没有这一轮任何改动的旧版本。**

---

## 三、安装动作（可回滚）

1. **备份**：`profiles\web\package.json`、`pnpm-lock.yaml`、`pnpm-workspace.yaml`
   → `%TEMP%\dsh-profile-web-backup-20261124-133615\`

2. **改指向**：用 Node（不是 PowerShell）把 `package.json` 里的
   `dsh-agent-team-0.5.6.tgz` 换成 `dsh-agent-team-0.5.7.tgz`。
   > 为什么要用 Node：路径里有中文。PowerShell 按 GBK 读这个文件会把
   > `D:/技术研发部/...` 显示成 `D:/鎶€鏈冨爺鍙戦儴/...`，一旦写回，路径就废了。
   > Node 读写 UTF-8，路径原样保留。

3. **装依赖**：`pnpm install --no-frozen-lockfile`（在 `profiles\web` 下）→ 退出码 0，
   日志里明确写着 `dsh-agent-team 0.5.7`。
   > 附带的 peer dependency 警告（缺 `@deepseek-ai/cordis` 等）在旧的 0.5.6
   > 和 `dsh-dev-workbench` 上**同样存在**，不是这次引入的。

4. **核对**：解包 tarball，与安装目录**逐文件逐字节比对**。

---

## 四、核对结果

**已安装的插件与发出的 tarball 完全一致：**

```
shipped  : 26 files
installed: 26 files

RESULT: the installed tree is byte-identical to the shipped tarball.
```

关键文件哈希（安装目录 ＝ 工作树 ＝ 候选包，三处一致）：

| 文件 | SHA-256 |
|---|---|
| `src/client.js` | `98C3AD830F80F77265CFAC43ED87D9D717ACE14A0DD6B18432AB096D91B27F3A` |
| `src/index.js` | `BB77FB3358010FB5772EF649760CF52134C29675831421B3E9F5FAB4382CEFE2` |
| `src/core.js` | `6E0D08932FFF3ABAFBAD68D92B886AE8147CA4602795FA8226AE3C7519E8C456` |
| `src/manager-store.js` | `A533CA403864C11B928436074E5EF36E48AEEC2293CCB83E0A60518AEC76F04D` |
| `lib/client.js` | `54E7120A3DD1FEA2730B9C2E782551A0EF9BC11C6CDAC4ADDF053F00BBC9E8AC` |

候选包本身：

| 项目 | 值 |
|---|---|
| 文件 | `plugin\dsh-agent-team\dsh-agent-team-0.5.7.tgz` |
| 大小 | 201 035 B |
| SHA-256 | `883679122100AEDDF534E79FF92D465EB41D6310EC608F8CD63707F7FE555EEE` |

**这一轮的改动确实在安装好的代码里：**

| 改动 | 在已装代码里？ |
|---|---|
| 验收路由 `task-acceptance` | ✅ |
| 投影失败对外公布 `acceptanceError` | ✅ |
| 跨进程互斥锁 `acquireLock` | ✅ |
| 临界窗口测试接缝 `onMutate` | ✅ |
| 8.3 规范路径展开 `canonical` | ✅ |
| 显式决定集合 `knownDecisions` | ✅ |

---

## 五、包里**没有**什么（重要）

包里 **不含**另一个执行者正在写的 4 个未复审文件：

```
src/legacy-adapters.js
src/loop-store.js
src/project-identity.js
src/relation-store.js
```

这些文件在工作区的 `src\` 里**存在**，但**刻意排除**在候选包之外。
理由：那是他人的在制品、尚未复审。把你可能装上去的东西塞进候选包，
等于让别人未验证的代码跟着你的验收路径一起上线。

> 中途我一度用工作区 `src\` 对比安装目录 `src\`，得出"0.5.7 新增了 4 个文件"的
> 结论 —— 那是**我的对比脚本错了**（比错了对象）。正确比法是
> **tarball 的 `package\` 目录 vs 安装目录**，结论是 26 vs 26、零差异。
> 这里记下来，是因为它属于本项目反复出现的那一类错误：
> **拿错了被比较的对象，就会得到一个看起来很有说服力的错误结论。**

---

## 六、还差什么

**只差一次重启。**

宿主进程 `DSH Desktop` 于 **13:32:20** 启动；0.5.7 于 **13:38** 装好。
**跑着的那个进程加载的还是 0.5.6。**

重启后应当发生：

- 「当前项目」视图出现横幅 **「待你决定：N 项」**
- 横幅下出现 **「查看交付并验收」** 按钮
- 点击 → 打开待决定任务 → 可选「接受」或「要求修改」
- 记录写入 `D:\技术研发部\agent-team\.agent-team-manager\management.json`

在重启之前，界面会显示：

> 当前后端不支持验收记录；请安装对应候选版本后再操作。此页不会伪装已保存。

这是**设计如此**，不是故障。

### 运行时探针

```
GET  /api/agent-team                    -> 401
POST /api/agent-team  action=snapshot   -> 401
```

401 表示**宿主活着、owner 门禁关着** —— 不是"插件没装"。
要探到门禁后面的插件，需要宿主凭据，本会话不使用凭据。

### 仍然无法验证的一件事

**本会话没有浏览器控制工具，所以真实浏览器里的渲染我无法验证。**
我验证的是：后端路由、状态投影、持久化、并发安全、74 个用例。
按钮点下去的实际观感，需要你重启后自己看一眼。

---

## 七、回滚方法

```powershell
# 1. 恢复指向
Copy-Item "$env:TEMP\dsh-profile-web-backup-20261124-133615\package.json" `
          "$env:APPDATA\dsh-desktop\harness\profiles\web\package.json" -Force
Copy-Item "$env:TEMP\dsh-profile-web-backup-20261124-133615\pnpm-lock.yaml" `
          "$env:APPDATA\dsh-desktop\harness\profiles\web\pnpm-lock.yaml" -Force

# 2. 重装
cd "$env:APPDATA\dsh-desktop\harness\profiles\web"
cmd /c "pnpm install --no-frozen-lockfile"

# 3. 重启 DSH
```

工作区源码**一个字都没被这次安装改动** —— 安装只动了宿主配置目录。
