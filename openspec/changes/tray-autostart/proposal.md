# Proposal

## Why

桌面客户端关闭窗口即退出，设备程序随之停止，其他设备读不到本机共享的文件夹，Windows 按键重映射也随之失效。用户需要客户端在后台常驻，并能随系统登录自动启动。

## What Changes

- Windows 和 Linux 增加系统托盘图标，macOS 增加菜单栏图标。菜单提供「打开 AnyPath」和「退出 AnyPath」。
- 关闭主窗口时默认隐藏到托盘或菜单栏，设备程序与按键映射继续运行。macOS 隐藏窗口时同时隐藏程序坞图标。
- 设置页增加「开机启动」和「关闭窗口时保留在托盘/菜单栏」两项本机设置。开机启动默认关闭。
- 随登录自动启动时不弹出窗口，只出现在托盘或菜单栏。
- 再次打开应用（启动器、程序坞、开始菜单）时显示已隐藏的窗口。

## Capabilities

### New Capabilities

- desktop-background — 桌面客户端的托盘/菜单栏常驻与开机启动。

### Modified Capabilities

无。

## 范围外

- Android 和网页版不变。
- 托盘菜单不展示空间、设备或插件状态，不提供快捷操作。
- 不提供「启动时最小化」的独立选项，不改变设备程序 `anypath-agent` 的独立服务形态。
- 不处理 Windows 任务管理器中被用户禁用的启动项（客户端仍显示已开启）。

## Impact

- 受影响平台：Windows x64/arm64、macOS x64/arm64、Linux x64/arm64 桌面客户端。
- 代码：`web/src-tauri`（托盘、窗口关闭、单实例、开机启动、新命令）、`web/src/updates.tsx` 设置页。
- 依赖：启用 Tauri `tray-icon`（Linux 用 `linux-ksni`，不依赖 appindicator 动态库），新增 `tauri-plugin-autostart`。
- 本机新增 `desktop.json` 保存托盘偏好；开机启动状态直接读取系统登记。
