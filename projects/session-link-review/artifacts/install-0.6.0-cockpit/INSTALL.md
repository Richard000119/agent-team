# 0.6.0-cockpit.1 安装记录（2026-11-25）

- 候选：`0.6.0-cockpit.1`（v0.6 指挥舱 IA 落地，commit 3301738 + 版本号提升）。
- 目标：`%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team`。
- 备份：`installed-before/`（安装前 0.5.8-session-link.1 全目录，40 文件）。
- 同步范围：package.json / cordis.patch.yml / README.md / LICENSE / lib/client.js / src/*.js / src/*.py / docs/*.md。
- 校验：`verify.txt` 40/40 OK，0 DIFF，0 ONLY_INSTALLED；安装后 package.json version = 0.6.0-cockpit.1；
  lib/client.js 含 `atw-cockpit` 样式 8 处。
- 生效条件：宿主只在启动时加载插件，**需重启 DSH Desktop**；重启会中断 DSH 内正在运行的会话，
  由用户选择重启时机（代为重启或手动）。
- 回滚：将 `installed-before/` 覆盖回目标目录后重启宿主。