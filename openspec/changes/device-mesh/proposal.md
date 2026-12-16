## Why
官方账号目前每个空间只能连一台设备，设备之间也没有直接通道。用户想同步服务器上的目录，需要自己安装 Syncthing、手抄设备 ID 并开 SSH 隧道。后续还计划做远程播放另一台设备上视频的插件，需要一条大带宽、支持按位置读取的设备间通道，不能经账号服务器转发全部流量。

## What Changes
- 官方账号支持多台设备同时在线，每台设备有名称、平台、能力和在线状态，可在「我的设备」页查看和吊销。
- 无界面设备（Linux 服务器）用 `anypath-agent login` 以邮箱和密码登录账号，取得设备专用凭据，不保存密码。新设备登录时发邮件提醒。
- 账号服务器旁部署 Headscale。设备登录后自动加入该账号的私有网络，只能与同账号设备互通。中继只用自建节点：海外与账号服务器同机，内地使用已备案的阿里云主机。
- 设备程序内嵌 Tailscale `tsnet`。服务器、Windows、macOS、Linux 桌面运行 Go 设备程序，Android 把 Go 编译成库嵌入应用并在前台运行。
- 设备在 `/svc/<服务名>/` 提供服务入口；文件共享改由原生插件提供，见 `file-plugins` 变更。
- 宿主在本机开放带令牌的 HTTP 代理，按“组网直连 → 组网中继 → 账号服务器转发”选路。账号服务器转发用于 Web 版和组网失败，按账号限速并设月流量上限。

## 范围外
- 自建空间（`WORKSPACES_FILE` 与单管理员模式）的多设备与组网。
- 文件同步简化（经设备通道交换 Syncthing 设备 ID 并建目录）和远程播放插件，各自另立变更。插件 `devices` 权限（列出设备、取得设备服务地址）随远程播放插件一并设计，本变更只提供宿主侧的代理地址与转发路径。
- 可写的远程文件服务、转码、社区插件使用 `devices` 权限、Android 后台常驻。
- 付费与中继流量计费。
- 阿里云主机开通和 ICP 备案由用户完成。

## Capabilities
### New Capabilities
- `device-mesh`：账号内多设备、无界面设备登录、设备组网与中继、设备服务入口、本机代理选路和账号服务器转发兜底。

### Modified Capabilities
- 无。`official-accounts` 变更中“每个空间一台设备”的限制在官方账号模式下由本能力取代，该变更尚未归档，归档时一并更新。

## Impact
- 服务端 `cmd/server`：设备表与多设备在线、设备登录接口、组网入网接口、Headscale API 客户端、设备服务转发与限流。
- 设备程序 `cmd/agent`：`login` 子命令、`internal/mesh`（`tsnet` 封装）、设备服务入口、本机代理。
- 原生端 `web/src-tauri`：macOS、Linux 新增 Go 附属进程；Android 嵌入 Go 库（宿主运行时加载）；打包与签名脚本。
- 客户端 `web/src`：「我的设备」页（设备列表、吊销、设备提供的服务）。
- 部署：`compose.space.yaml` 增加 Headscale（内置海外中继），新增内地中继部署说明，域名 `mesh.anypath.org` 与内地中继域名。
- 文档：`docs/decisions/0009-device-mesh.md`、`docs/platform.md`、`docs/releasing.md`、`NOTICE`。
