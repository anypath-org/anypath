## Why

应用内 HTTP 代理目前只有 Windows 客户端提供（`windows-network-settings`）。macOS 客户端的空间请求、更新和设备程序一律直连，用户网络必须经代理才能访问空间时无法使用。代理设置又只在登录后的设置页里，首次使用且必须靠代理连接空间的用户进不了设置页。用户要求在 Mac 上也加上这个配置。

## What Changes

- macOS 客户端提供与 Windows 相同的 HTTP 代理开关和地址，保存前验证、保存后重启，按住 Shift 启动可临时绕过。
- macOS 上经代理的连接：空间探测、空间接口与实时连接、更新清单与安装包、版本订阅、原生插件程序下载、设备程序到空间服务器的连接。Windows 的插件程序下载也改为经代理。
- 插件程序下载可断点续传，失败后自动重试并显示原因（用户的 Mac 下载文件服务时连接被重置，此前一次失败即停止）。页面本身（插件市场目录、联网的插件页面）仍跟随 macOS 系统代理，原因见 design.md。
- macOS 客户端加入或打开空间时的探测请求改由原生层发出，与空间接口走同一条连接路径。
- 登录页和服务器列表新增「网络代理」入口，Windows 与 macOS 共用；设置页的原位置保留。
- Linux、Android 和浏览器不变。

## Capabilities

### New Capabilities
- `client-proxy`: macOS 客户端的应用内 HTTP 代理，以及登录前的代理设置入口。

### Modified Capabilities
（无）`windows-network` 尚未归档，Windows 的既有行为不改。

## Impact

- 设备程序：`internal/plugins/fetch.go`、`host.go`，`cmd/agent/host.go`（`-proxy`）。
- 原生层：`web/src-tauri/src/proxy.rs`、`network.rs`、`workspace.rs`、`node.rs`、`updates/desktop.rs`、`lib.rs`、`web/src-tauri/space/src/lib.rs`，`Cargo.toml` 的平台依赖，`capabilities/windows-network.json` 与 `permissions/device.toml`。
- 页面：`web/src/updates.tsx`、`web/src/platform/workspaces.ts`、`account.tsx`、`local.tsx`。
- 文档：`docs/setup.md`、`docs/platform.md`。
- 不改服务端，不涉及官方空间差异（0012）。
