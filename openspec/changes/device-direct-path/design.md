## Context

组网用内嵌 `tsnet`（[0009](../../../docs/decisions/0009-device-mesh.md)）。本机代理 `internal/mesh/proxy.go` 原在拨通对端后立即用 `PeerStatus.CurAddr` 判断线路：有值为直连，否则为中继。`magicsock` 对新会话先经中继发包，同时向对端各候选地址发 disco ping，收到 pong 后才有可信的直连地址（`trustUDPAddrDuration` 6.5 秒，会话 45 秒无流量后停止心跳）。所以拨通时刻读到的经常是中继。

Android 节点只在前台运行，每次回到前台重新入网；首页组件每次挂载清空连接方式，并用 `Promise.all` 等所有设备探测完。

Windows 客户端以 `currentUser` 模式安装，不提权；设备程序 `anypath-agent.exe` 在随机 UDP 端口收发组网流量，安装包未添加防火墙规则。

## Goals / Non-Goals

- 目标：连接方式标注与真实路径一致；回到首页不闪「在线」；用户能看到无法直连的原因并知道如何处理；Windows 尽量自动放行。
- 非目标：改变打洞或中继策略、固定组网端口、后台常驻 Android 节点、在客户端里直接修改对端电脑的防火墙。

## Decisions

### 线路在响应后判断，必要时主动探测
代理改在 `ReverseProxy.ModifyResponse` 中设置 `X-AnyPath-Route`：对端响应头到达时至少已过一次中继往返，局域网 disco pong 通常早已返回。若此时仍无 `CurAddr` 且同一设备 30 秒内未探测过，调用 `LocalClient.Ping(PingDisco)`（超时 1 秒），它同时向中继和全部候选直连地址发 ping，局域网的 pong 先到即返回直连地址。30 秒冷却避免每个经中继的请求都多等 1 秒。

判断逻辑抽到 `internal/mesh/path.go`，以只含 `Status`、`Ping` 的接口注入，便于用假客户端做确定性测试；本机两节点的集成测试另验证首个请求即标为直连。

### `/net/{id}` 探测接口
放在本机代理（同一令牌），不经插件服务：它只描述本机到对端的路径。最多 5 次 disco ping、每次 2 秒，拿到直连即停。返回：

| 字段 | 含义 |
| --- | --- |
| `mesh` | 本机组网状态 |
| `peer` | 对端是否在组网成员中 |
| `online` | 对端是否连着组网控制面 |
| `route` | `direct`、`relay` 或 `server` |
| `endpoint`、`latency` | 直连地址、毫秒 |
| `relay` | 中继区域代码 |
| `lan` | 可能在同一局域网 |

`lan` 是启发式判断：双方公告的地址中有相同的公网 IPv4（同一出口），或有同一 /24 的私网 IPv4。只用于给出更贴切的提示，不影响选路。`tsnet` 的状态只列本机的公告地址，对端的 `PeerStatus.Addrs` 总是空的，所以对端地址取自 `WhoIs` 返回的网络映射节点（`Node.Endpoints`）。

`selfTun`、`peerTun` 表示一方公告了 `198.18.0.0/15` 的地址。Clash、Surge 等代理的虚拟网卡（fake-IP 模式）默认用这一段；Android 上这类 VPN 会接管应用发往局域网的 UDP，使打洞失败。这一段既不算局域网也不算公网，避免两台都开代理的设备被误判为同一出口。其他代理（如 sing-box 默认的 `172.19.0.0/30`）无法可靠识别，仍用通用提示。

### 防火墙状态由对端自报
手机无法检查 PC 的防火墙，所以 Windows 设备在 `/svc/info` 中报告 `firewall`。检查方式为 `netsh advfirewall firewall show rule name="AnyPath-Device-Network"` 的退出码（无需管理员，结果缓存 1 分钟）。只认本项目添加的规则名；用户自建的其他放行规则不计入，此时提示可能误报，提示文案用「可能」。

### 安装包添加规则
Tauri NSIS 钩子 `NSIS_HOOK_POSTINSTALL`：规则已存在或 `HKCU\Software\AnyPath\FirewallAsked` 已记录时跳过；否则记录该值，并用 `ExecShellWait runas` 以管理员运行 `cmd /c`，先删除该程序的全部入站规则（包括用户取消 Windows 防火墙提示时系统生成的阻止规则），再添加 `dir=in action=allow protocol=udp profile=any` 的规则。UAC 被拒绝时安装照常完成。已安装的用户在下次应用内更新时询问一次。

不改成 `perMachine` 安装：那会让每次更新都要求管理员权限，并改变安装目录。卸载时不删除规则（删除同样需要提权），遗留规则只指向已不存在的程序，无害。

备选的「首次运行时在应用内请求提权」需要额外的 Rust 提权代码，且组网由设备程序在后台启动，时机不好向用户解释，未采用。

### 首页
模块级 `Map` 按空间来源保存各设备上次的服务和连接方式，组件挂载时读入；`listDevices` 新增逐台回调，每台设备返回即更新。「连接中」只在会主动探测（启用组网，且原生客户端本机已入网）、该设备在线、尚无已知连接方式、本次打开首页后尚未返回结果时显示，用灰色圆点。

## Risks / Trade-offs

- 主动探测多发少量 disco 包；冷却期内经中继的请求不再探测，标注可能比真实路径慢最多 30 秒更新。
- `lan` 判断可能误判（多层 NAT、IPv6-only）；只影响提示文案。
- 安装时多一次 UAC 询问，可能让用户困惑；文案在 UAC 中显示为「Windows 命令处理程序」。拒绝后只能按检测结果的提示手动放行。
- 本次无法在 Windows 与 Android 真机上验证；只能用本机两节点、模拟代理和 `makensis` 编译检查覆盖。
