## Why

用户准备做 PikPak 插件，它可能要经代理才能访问，但 AnyPath 本身不需要走代理。现在只有一个总开关：代理地址和「AnyPath 走代理」绑在一起，原生插件程序也拿不到这个地址。

## What Changes

- **设置**：「HTTP 代理」把地址和开关分开。地址可以单独保存，开关只决定 AnyPath 自身（连接空间、更新、下载插件程序）是否使用它。
- **Linux 客户端**增加同样的代理设置和登录前入口，覆盖范围与 macOS 相同。
- **插件清单**：原生插件可声明 `network: true`，表示它的程序会访问互联网。
- **每个插件单独选择**：声明了 `network` 且在本机运行程序的插件，详情里有「网络」选项：跟随 AnyPath（默认）、走代理、直连。选择按空间保存在本机，升级后保留，改动只重启这个插件。
- **交给程序**：设备程序用标准环境变量 `HTTP_PROXY`、`HTTPS_PROXY`、`NO_PROXY` 把结果交给插件程序。插件可以让部分请求（如大文件下载）不用代理。
- **服务器**：`anypath-agent plugin network 标识 follow|direct|http://主机:端口`。

不做：需要账号密码的代理和 SOCKS；网页插件单独选择代理（与主界面共用浏览器内核）；强制插件程序的全部流量经代理；PikPak 插件本身。

## Capabilities

### Modified Capabilities

- `native-plugins`：新增「插件单独选择代理」。
- `client-proxy`：新增「代理地址与开关分开」「Linux 应用内代理」。

## Impact

- Go：`internal/plugins/{verify,host}.go`、`cmd/agent/{host,plugin,device}.go`
- 原生层：`web/src-tauri/src/{proxy,node,lib,workspace}.rs`、`updates/desktop.rs`、`Cargo.toml`、`capabilities/windows-network.json`
- 页面：`web/src/updates.tsx`、`web/src/platform/{sdk.ts,modules.ts,native.ts,market.tsx,workspaces.ts}`、`web/src/style.css`
- 文档：`docs/setup.md`、`docs/platform.md`
- 不改服务端。需要新客户端。
