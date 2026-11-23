# 0.5.2 安装记录（重启前）

- 时间：2026-11-23T09:0x+08:00（Asia/Shanghai）
- 执行：Commander（session 内直接操作），账本任务 `workbench-install-052 / V08-INSTALL-001`
- 依据：`projects/workbench-v07/artifacts/V07-PKG-001-release-checklist.md` §7（A-1 替换安装）

## 1. 安装对象

| 项 | 值 |
|---|---|
| 包 | `plugin/dsh-agent-team/dsh-agent-team-0.5.2.tgz`（从 `projects/workbench-v07/artifacts/release/r3-v052b/` 复制，新文件名，未覆盖旧包） |
| size | 174805 B |
| sha256 | `D01237BF972A932E1E153FF14F273E5D4A8488E714734295AB226AD053254934` |
| 来源候选 | `r3-v052b`（唯一可安装；r2 与 r3-v052 均已作废） |

## 2. 替换前备份（六项，`artifacts/backup-20261123/`）

| # | 备份文件 | sha256 |
|---|---|---|
| 1 | `node_modules-dsh-agent-team/`（14 文件递归） | 逐文件见 `backup-20261123/`（含 `package.json=1C77D3D3…`、`src/index.js=126D4D82…`、`lib/client.js=C6FF4569…`） |
| 2 | `profile-package.json`（2447 B） | `F6DBEAABA44409B4F7B5432902A5B742375C14166C2AC49E333E0B1A16F5F0DF` |
| 3 | `pnpm-lock.yaml`（3960 B） | `F51DE64E140DC880C42326EFAD21B1D7D0D79388F68962F1FBF1EA06414BBD08` |
| 4 | `cordis.patch.yml`（55497 B） | `14071D7C6F7C79546CF2612C16A21A9D6A778DACA7BBFFED80297A2B1A36FAB4` |
| 5 | `desktop-storage.json`（99629 B） | `AA8C6EFF470C8B67E6823F2C78B8326C5304D44E81244085B3C01AEF5A7A4AFA` |
| 6 | `dsh-agent-team-0.5.1.tgz`（68195 B，lockfile 引用锚点） | `7483E976073489E7C03F7C99909B98068DFF4069A707DA48E0C3E8A5CD46857C` |

## 3. 安装命令与结果

```
& 'C:\nvm4w\nodejs\dsh.cmd' plugin --profile web add "file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.2.tgz"
```

- exit code：**0**
- 关键输出：`dsh-agent-team 0.5.2`；`Packages: +1`；`Done in 1.5s using pnpm v10.34.5`；`dsh-desktop pnpm runner: restored 3 generation projection(s) after pnpm`
- 仅有 peer dependency 警告（`@deepseek-ai/cordis`、`@deepseek-ai/dsh-client-connection` 缺失），与安装前既有状态一致，非本次引入

## 4. 落地复核（判据：逐文件 sha256，非 version）

- 候选解包文件数 **25**；落地目录 `profiles/web/node_modules/dsh-agent-team` 文件数 **25**
- 逐文件比对：**25/25 一致，0 差异**
- 落地目录无多余文件、无缺失文件
- profile `package.json` 依赖行已指向 `…/dsh-agent-team-0.5.2.tgz`
- `pnpm-lock.yaml`：importer（L12/L13）与 packages 条目（L35/L36、L82）均为新路径，`integrity: sha512-zCr530ClyM5BR4Q6HJ7pC1ttHrnNR5FmgM2BIyqO7cb6cz/idI+ByNSTCtCQAVzkzX91nbwyutrrn5zrwiq7fw==`，与候选包 integrity 一致

## 5. 未完成 / 重启前状态

- **尚未重启 DSH**：新代码未加载，运行中的宿主仍是旧 0.5.1 实例。
- 重启会中断当前全部会话（含本会话）。
- 重启后必须重做一次 **25/25 落地复核**（重启前的一致不能替代重启后的一致）。
- 重启后必须观测 `action:'command-outcome'` 的 `subscription.available` 与 `stats.claimedEvents`：这决定结局归因在真实宿主是否可达（当前 **unknown**）。

## 6. 回退方案（未执行）

1. 还原 `node_modules/dsh-agent-team/`（14 文件，逐文件 sha256 应 14/14 与备份一致）
2. 成对还原 `profile-package.json` → `package.json`，`pnpm-lock.yaml` → `pnpm-lock.yaml`
3. 还原 `cordis.patch.yml`
4. 还原 `desktop-storage.json`（或删除新写入的 registry / generation 键）
5. `dsh-agent-team-0.5.1.tgz` 始终不动（lockfile 旧 integrity 的对应物）
6. 重启后再验：判据同 §4，只看字节

## 7. 诚实边界

- 本次只完成「文件级替换 + 落地 25/25 复核」，**没有**任何运行时证据。
- 未做独立复审（验收门槛放在重启后：25/25 + subscription 检查 + GUI 观测）。
- `desktop-storage.json` 是否被改写尚未比对；重启后由宿主重新登记，届时再记录。
