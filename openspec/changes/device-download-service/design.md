## Context
`anypath-agent` 有两种互不相干的运行方式。旧方式（`cmd/agent/main.go`）以 `AGENT_KEY` 或一次性配对证明连 `/ws/agent`，每个空间一台，提供 `/api/state`、`/api/download`、`/api/refresh`、`/api/file`；账号模式下只有 Windows 客户端会自动配对。新方式（`anypath-agent node`/`run`，`internal/mesh`）以设备凭据连同一个地址，每账号多台，提供 `/svc/files`。两者在 Windows 上是两个进程。rclone 在所有平台都由用户自行安装。

## Goals / Non-Goals
- 目标：下载成为账号设备的一项服务，任何桌面客户端和服务器都能提供；Web 接口地址不变，插件与页面改动最小；旧 Windows 客户端过渡期内照常可用。
- 非目标：见 proposal 范围外。

## Decisions

### 服务挂载
`mesh.Config` 增加 `Services map[string]http.Handler` 和 `Offered func() []string`。节点把 `/svc/<名称>/` 交给对应处理器，`/svc/info` 返回当前 `Offered()`。`Node.Emit(line)` 向账号服务器的事件流写一行：`info` 表示服务列表变化，`state` 表示下载状态变化。下载逻辑留在 `cmd/agent`（`Agent`），由 `node`、`run` 构造后挂为 `cloud` 服务，旧入口继续用同一套处理器。

组网对端和本机代理只允许 `GET`/`HEAD`，所以发起下载和刷新只能经账号服务器（会话鉴权）到达设备；组网路径不增加写操作。

### 设备上的设置
设备目录保存 `cloud.json`：`account`（rclone 远端名称）、`auto`、`folder`，缺失即未开启。设备找不到 rclone 时不提供服务（`PATH` 每几秒复查一次），避免没装 rclone 的电脑被自动选为下载设备；桌面报告用 `cloudProblem` 说明原因，显示在 PikPak 设置页。下载目录默认 `<设备目录>/downloads`，桌面客户端传入原有的 `downloads/<空间摘要>`，Windows 上已下载的文件保持可见。
- 桌面：`node` 协议新增一行 `{"cloud": {...}|null}`，报告里带回当前设置。页面仍把设置存在本机 `localStorage`，插件启用且本机设备运行时下发（未保存过时用默认远端 `pikpak`，与此前 Windows 内置设备一致），停用时下发 `null`。
- 服务器：`anypath-agent download enable [-remote 名称] [-auto 目录] [-folder 目录]`、`download disable`、`download status`。
- macOS、Linux 图形程序的 `PATH` 常不含 Homebrew 目录，设备程序启动时追加 `/opt/homebrew/bin`、`/usr/local/bin`。

### 下载设备选择与路由
新增表 `downloaders(account, device)` 记录用户指定的设备（不改 `accounts` 表，沿用 `CREATE TABLE IF NOT EXISTS` 的建表方式，无需迁移语句）。设备隧道建立后服务器读取 `/svc/info` 记下服务，收到 `info` 行重读。选择规则：指定的设备在线且提供 `cloud` 时只用它，离线时视为未连接且不换用其他设备，在线但已不提供 `cloud` 时按未指定处理；否则取最早创建、在线且提供 `cloud` 的设备。`POST /api/devices/{id}/downloader` 由会话设置，设备必须属于该账号。吊销设备、修改密码和注销账号时清除对应记录。

四个接口先找下载设备，把 `/api/x` 改写为 `/svc/cloud/api/x` 经其隧道转发（设备端沿用原处理器的路径）；没有时交给原 `hub`（已配对的旧客户端），都没有则 503。下载设备的 `state` 行触发 `hub.notify("state")`。`/api/file` 与此前一样不计入转发限速和月流量：它一直经服务器转发，限制它会让现有 Windows 用户体验倒退；`/api/devices/{id}/svc/...` 的限额不变。

设备列表每项增加 `services` 和 `downloader`（当前生效的下载设备）。

### 客户端
- `open_workspace` 对账号服务器不再带 `pair`，Windows 不再为账号空间启动旧附属进程；自建空间不变。
- `node_cloud` 指令把设置写给设备进程；Android 返回不支持。
- 顶栏：`needsDevice` 为真（存在 `files` 组件或设备概况视图）时显示「下载设备 在线/未连接」并轮询 `state`；否则账号原生端显示设备网络状态，不轮询 `state`。
- 「我的设备」账号模式只显示账号设备卡片：提供下载服务的设备可「设为下载设备」，当前下载设备带标记。
- PikPak 设置页：本机设备运行且为桌面端时可编辑，其余情况只读并说明如何开启。

## Risks / Trade-offs
- 两台桌面都装了 PikPak 插件时都会提供服务，但只有一台生效，另一台的自动下载规则仍会在本机扫描网盘并下载。接受：自动下载是设备本地规则，界面在非下载设备上注明。
- 旧 Windows 客户端与新设备同时在线时以新设备为准，旧客户端上已下载的文件在界面中不可见，升级后恢复（同一下载目录）。
- 下载设备可由任何持有会话的人切换，与吊销设备同级。

## Migration Plan
1. 服务器先上线：新路由对没有新设备的账号行为不变。
2. 发布客户端 1.0.10-beta.4。Windows 升级后由账号设备提供下载，下载目录不变。
3. 回退：客户端回退到 beta.3 即恢复配对；服务器保留配对通道。
