## Why

用户希望在 AnyPath 里直接用终端，支持 macOS 和 Windows（2026-12-23）。方案估算过三个阶段，用户确定做本机终端和顺手功能；远程终端以后再定。

## What Changes

- 新增官方原生插件「终端」`org.anypath.business.terminal`：多标签，选择 PowerShell、CMD、WSL、Git Bash 或系统里的其他 shell，页面关掉后会话继续。
- 分屏、常用命令、指定启动目录、走代理启动、命令跑完或程序响铃时提醒。
- 本体的图标名单加入 `terminal`。

## 不在本变更内

- 在一台设备上打开另一台设备的终端，手机和浏览器。
- 退出 AnyPath 后保留会话、录制回放、SSH 连接管理、主题市场、补全提示。

## Capabilities

### New Capabilities

- `terminal-plugin`：本机终端的会话、显示、分屏、常用命令、代理和提醒。

### Modified Capabilities

（无。）

## Impact

- 主仓库：`web/src/platform/sdk.ts`、`modules.ts` 加图标，SDK 副本同步。服务端不变，不涉及官方空间差异（0012）。
- plugins 仓库：新增 `terminal/`（界面）和 `terminal-service/`（Go 程序）。
- 发行：先发认识新图标的客户端，再上架插件。
