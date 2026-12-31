# Proposal

## Why

托盘和菜单栏菜单只有「打开 AnyPath」和「退出 AnyPath」。用户想直接从菜单栏进入某个插件（如番茄钟、文件），现在要先打开窗口再在侧栏里找。

## What Changes

- 托盘与菜单栏菜单在「打开 AnyPath」之前列出当前空间侧栏中的插件，顺序与侧栏一致，与下方两项之间用分隔线隔开。
- 选择插件后显示并聚焦主窗口，跳转到该插件页面。
- 插件安装、卸载、停用、改名或侧栏排序变化后菜单随之更新；未进入空间、未登录或没有插件时菜单与原来一致。
- 每个菜单项前显示图标：插件用侧栏里的同一图标，「打开 AnyPath」用应用标志，「退出 AnyPath」用电源图标（2026-12-31 用户要求）。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- desktop-background — 托盘菜单增加插件入口（在 tray-autostart 尚未归档的能力上追加要求，归档顺序在其之后）。

## 范围外

- 菜单不显示未读数或插件状态，不提供插件内的快捷操作。
- 内置页面（首页、设备、插件中心、设置）不进菜单。
- Android 和网页版不变。

## Impact

- 受影响平台：Windows、macOS、Linux 桌面客户端。
- 代码：`web/src-tauri/src/background.rs`（新命令 `tray_plugins`、菜单重建、`tray-open` 事件）、`lib.rs` 命令登记、`permissions/desktop.toml`；`web/src/main.tsx` 上报列表并响应跳转，`web/src/sidebar.tsx` 抽出侧栏插件排序供复用。
