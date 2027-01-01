## Why

用户想要一个简易启动器，Windows 和 macOS 用法一致，并能单独固定在程序坞和任务栏上（2026-12-31）。macOS 26 起没有了启动台，两个系统自带的搜索也不支持拼音首字母和自定义短名。

## What Changes

- 新增官方原生插件「启动器」`org.anypath.business.quicklaunch`，带 Windows x64 和 macOS 程序。
- 启动器窗口：搜索框加应用图标网格，支持中英文名、拼音全拼和首字母、简单计算。
- 自定义条目：给网址、文件夹或文件起名字和短名。
- 独立图标：macOS 生成「启动器」应用并可加入程序坞；Windows 在开始菜单创建快捷方式，由用户固定到任务栏。AnyPath 没有运行时点图标也能用。
- 快捷键默认 `Ctrl+Alt+K`。
- 应用管理（1.3.0，2027-01-01 用户要求）：查看已安装的应用和占用空间，卸载应用。

## 不在本变更内

- 全盘文件搜索、剪贴板历史、窗口管理、第三方扩展。
- `Alt+空格`：本体的快捷键还不支持空格，另行处理。
- 打开 AnyPath 插件、连接终端服务器等条目。
- 自动固定到 Windows 任务栏：系统不允许。
- Linux 和手机。
- 批量卸载、强力卸载，以及清理 Windows 的残留文件和注册表：没有可靠的判断办法，容易误删。清理 Mac 应用留下的设置和缓存另行处理。

## Capabilities

### New Capabilities

- `quicklaunch-plugin`：启动器窗口、搜索、自定义条目和独立图标。

### Modified Capabilities

（无。）

## Impact

- plugins 仓库：新增 `quicklaunch/`（界面）、`quicklaunch-service/`（Rust 程序）和 Quicklaunch 工作流。
- 主仓库：只有本变更的规范与发行说明，本体和服务端不变，不涉及官方空间差异（0012）。
