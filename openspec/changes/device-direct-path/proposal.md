## Why

用户的手机、PC 和 Mini 在同一路由器下，首页却显示「组网中继」，且每次切回首页都先显示「在线」，过几秒才出现连接方式。原因有三：

1. 首页每次挂载都清空连接方式，要等所有设备探测完（最慢的设备超时 5 秒）才一起显示。
2. 本机代理在刚连上对端时就读取线路。组网刚建立时首包先走中继、后台再打洞，此时读到的是「中继」；本机复现中两次有一次首个请求标为中继，半秒后即为直连。Android 每次回到前台都重新入网，回首页后的首次探测几乎总落在这个时刻。
3. 真的无法直连时用户无从判断原因。Windows 安装包没有为设备程序添加防火墙放行规则，用户也看不到对端是否同一局域网、卡在哪一步。

## What Changes

- 首页记住每个空间各设备上次的连接方式（应用运行期间），切回首页立即显示；每台设备探测完成即更新，不等其他设备。在线但尚未得知连接方式时显示「连接中」，探测失败再显示「在线」。
- 本机代理在收到对端响应后再判断线路；尚无直连地址时主动发一次组网探测（最多 1 秒，同一设备 30 秒内只探测一次），探测走直连即标为「直连」。
- 本机代理新增 `GET /net/{设备ID}`（同样需要令牌）：主动探测对端并返回线路、直连地址与延迟、中继区域、双方是否可能在同一局域网、本机与对端是否在组网中。
- 设备的 `/svc/info` 在 Windows 上增加 `firewall` 字段（`allowed` 或 `missing`），表示设备程序的入站放行规则是否存在。
- 首页其他在线设备的「···」菜单新增「检测连接」（仅原生客户端、空间启用组网且本机已入网时），显示检测结果和可能的原因与处理办法，检测后更新该设备的连接方式。
- Windows 安装包安装或更新后，若没有放行规则，经 UAC 请求一次管理员权限，为 `anypath-agent.exe` 添加入站 UDP 放行规则并删除该程序已有的入站阻止规则；只询问一次，用户拒绝后不再询问。

不改变的：组网与中继的选择顺序、账号服务器转发兜底、设备列表接口和 Web 版行为。

## Capabilities

### New Capabilities

（无）

### Modified Capabilities

- `device-mesh`：新增「准确标注连接方式」「检测设备连接」「Windows 防火墙放行」要求。
- `workspace-ui`：新增「首页连接方式即时显示」要求。

## Impact

- 设备程序：`internal/mesh/proxy.go`、`internal/mesh/node.go`、新增 `internal/mesh/path.go`、`internal/mesh/firewall_windows.go`、`internal/mesh/firewall_other.go`，测试 `internal/mesh/path_test.go`、`internal/mesh/node_test.go`
- 客户端：`web/src/platform/devices.tsx`、`web/src/platform/services.ts`、`web/src/style.css`，测试 `web/accounts.test.mjs`
- 打包：`web/src-tauri/tauri.windows.conf.json`、新增 `web/src-tauri/windows/hooks.nsh`；`docs/releasing.md` 记录安装时的 UAC 询问
- 文档：`docs/platform.md` 首页设备说明
- 官方空间与自建空间行为一致，不涉及服务端。设备程序与客户端同包发布，`/net` 失败时只显示错误。
