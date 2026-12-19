## Why

`anypath-agent` 登录时把平台固定报成 `server`，首页设备卡片因此显示机柜图标和「服务器」，看不出这台机器跑的是什么系统。用户希望 Linux 服务器显示 Linux 标志和「Linux」，与电脑、手机一致，不再单列「服务器」。

## What Changes

- `anypath-agent login`（浏览器授权与 `-password` 两种方式）按运行系统上报平台：Linux 为 `linux`，macOS 为 `macos`，Windows 为 `windows`；其他系统仍报 `server`。
- `anypath-agent run` 连接账号服务器（`/ws/agent`）时以请求头 `X-AnyPath-Platform` 带上同样的平台。服务端核对为已知平台后，与记录不同就更新并通知账号内客户端刷新设备列表。已用旧版 agent 登录、记录为 `server` 的设备，换新版 agent 重连后即改为实际系统，无需重新登录。
- 只有 agent 带这个请求头。桌面和 Android 客户端的设备由宿主登记，平台本来就对，不变。
- 首页、浏览器授权确认页和新设备提醒邮件都按平台字段显示，不另改界面：`linux` 显示 Linux 标志与「Linux」。`server` 仍保留为合法值，没升级的 agent 继续显示「服务器」。

不改变的：设备凭据、吊销、组网、改名，以及设备只能改自己的记录。

## Capabilities

### Modified Capabilities

- `device-mesh`：新增「设备程序上报运行系统」要求。

## Impact

- 设备程序：`cmd/agent/device.go`（测试 `cmd/agent/device_test.go`）、`internal/mesh/node.go`、`internal/mesh/tunnel.go`
- 服务端：`cmd/server/devices.go`（测试 `cmd/server/devices_test.go`）
- 文档：`docs/platform.md` 设备组网一节
- 官方空间与自建空间同一实现。服务端和 agent 都更新后已登录设备才会改为实际系统；只更新 agent 时，新登录的设备显示正确，已登录的设备仍为「服务器」，旧服务端忽略这个请求头。
