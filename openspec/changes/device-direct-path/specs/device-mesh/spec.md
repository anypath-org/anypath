## ADDED Requirements

### Requirement: 准确标注连接方式
本机代理 SHALL 在收到对端响应后再以 `X-AnyPath-Route` 标注线路（`direct`、`relay`、`server`、`local`）。经组网送达而尚无可信直连地址时，代理 SHALL 主动探测对端一次（最多 1 秒），探测经直连返回时标为 `direct`；同一设备 30 秒内 MUST NOT 重复探测。

#### Scenario: 刚连上同一局域网的设备
- **WHEN** 本机刚加入组网，首次请求一台可直连的设备
- **THEN** 该请求的响应标注为 `direct`，而不是 `relay`

#### Scenario: 确实无法直连
- **WHEN** 对端只能经中继到达
- **THEN** 响应标注为 `relay`，30 秒内的后续请求不再额外等待探测

### Requirement: 检测设备连接
本机代理 SHALL 提供 `GET /net/{设备ID}`，令牌要求与设备服务请求相同。它 SHALL 主动探测对端（最多 5 次），返回本机组网状态、对端是否在组网中及是否在线、线路（`direct`、`relay`、`server`）、直连地址与延迟、中继区域、双方是否可能在同一局域网，以及哪一方开着代理软件的虚拟网卡（TUN，地址在 `198.18.0.0/15`）。Windows 设备的 `/svc/info` SHALL 以 `firewall` 字段报告设备程序的入站放行规则是否存在（`allowed` 或 `missing`），其他系统不返回该字段。

#### Scenario: 直连成功
- **WHEN** 客户端检测一台可直连的设备
- **THEN** 返回 `route` 为 `direct`，并给出直连地址与延迟

#### Scenario: 对端不在组网中
- **WHEN** 对端设备在线但未加入组网
- **THEN** 返回 `peer` 为 false、`route` 为 `server`

#### Scenario: 缺少令牌
- **WHEN** 请求不带正确令牌
- **THEN** 返回 403

#### Scenario: Windows 设备未放行
- **WHEN** 查询一台没有放行规则的 Windows 设备的 `/svc/info`
- **THEN** 返回 `firewall` 为 `missing`

### Requirement: Windows 防火墙放行
Windows 安装包 SHALL 在安装或更新后检查名为 `AnyPath-Device-Network` 的入站规则；缺少且此前未询问过时，经 UAC 请求一次管理员权限，删除 `anypath-agent.exe` 已有的入站规则并添加允许其入站 UDP 的规则（全部网络类型）。用户拒绝时安装 MUST 照常完成，以后的安装与更新 MUST NOT 再次询问。

#### Scenario: 首次安装
- **WHEN** 用户在没有该规则的电脑上安装 AnyPath 并在 UAC 中允许
- **THEN** 防火墙中出现允许 `anypath-agent.exe` 入站 UDP 的规则，该程序原有的阻止规则被删除

#### Scenario: 拒绝授权
- **WHEN** 用户在 UAC 中拒绝
- **THEN** 安装完成，之后的更新不再询问
