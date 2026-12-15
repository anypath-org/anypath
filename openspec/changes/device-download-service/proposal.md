## Why
网盘访问、下载任务和已下载文件本是 PikPak、下载任务、本地文件三个插件的功能，但执行它们的“下载设备”仍是宿主里一条独立的单设备配对通道：只有 Windows 客户端会自动配对，顶栏对所有人显示「设备 未连接」，Mac、Linux 和服务器即使已作为账号设备在线也不能下载。1.0.10-beta.3 已有账号设备与设备服务通道，下载应成为账号设备提供的一项服务，由插件启用。

## What Changes
- 账号设备新增 `cloud` 服务（网盘列表、下载任务、已下载文件），与只读文件服务并列。桌面客户端（Windows、macOS、Linux）在启用 PikPak 插件后由本机设备提供该服务，服务器用 `anypath-agent download enable` 提供。Android 和 Web 版只查看和操控。
- 账号服务器把 `/api/state`、`/api/download`、`/api/refresh`、`/api/file` 转到账号的下载设备。账号可在「我的设备」指定下载设备；未指定时取最早加入且在线、提供该服务的设备。
- **BREAKING** 官方账号模式下客户端不再发起附属进程配对。服务器保留配对通道一个过渡期，供 1.0.10-beta.2、beta.3 的 Windows 客户端使用：账号没有提供 `cloud` 服务的在线设备时退回已配对设备。
- 顶栏状态改为「下载设备」，只在安装了需要下载设备的插件时显示；否则原生端显示本机设备网络状态。「我的设备」页在账号模式下只保留账号设备卡片，标出下载设备。
- 设置随设备保存（rclone 远端名称、自动下载目录、保存子目录），PikPak 插件设置页在任何能提供服务的桌面客户端上可编辑。

## 范围外
- 自建空间（`AGENT_KEY`、`WORKSPACES_FILE`、本地空间手动设备）的配对与下载通道不变。
- 内置或自动安装 rclone；仍由用户在下载设备上安装并配置远端。
- 多台下载设备同时工作、任务在设备间迁移、Android 充当下载设备。
- 原生端经设备网络直连预览已下载文件（仍经账号服务器转发）；插件 `devices` 权限。
- 移除服务器端的配对过渡通道，另立变更。

## Capabilities
### New Capabilities
- `device-download`：账号设备的下载服务、下载设备的选择、账号服务器路由与旧客户端过渡、界面状态。

### Modified Capabilities
- `device-mesh`（未归档，见 `openspec/changes/device-mesh`）：设备列表增加设备提供的服务，本变更只增不改其需求。

## Impact
- `cmd/agent`：下载逻辑可嵌入设备节点，`download` 子命令，`node` 协议增加 `cloud` 指令。
- `internal/mesh`：节点可挂载外部服务并向账号服务器上报服务与状态变化。
- `cmd/server`：下载设备选择与路由、设备服务列表、`state` 事件来源。
- `web/src-tauri`：`node_cloud` 指令，账号模式不再配对；`web/src`：顶栏、我的设备、PikPak 设置、首页提示。
- 文档：`docs/platform.md`、`docs/setup.md`、发行说明。
