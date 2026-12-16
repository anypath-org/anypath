## Context

决策见 [0012 空间是信任与组网的边界](../../../docs/decisions/0012-space-boundary.md)，组网见 [0009](../../../docs/decisions/0009-device-mesh.md)。

现状：
- `cmd/server/main.go`：设置 `ACCOUNTS_DATABASE` 时运行账号模式（`accounts.go`），否则运行单管理员或 `WORKSPACES_FILE` 多工作空间模式（`platform.go`、`auth.go`）。
- 账号模式强制要求 SMTP（`newSMTPMailer` 缺项即报错）；邮件文案写死「AnyPath 官方空间」。
- 组网由 `MESH_CONTROL_URL`、`MESH_API_URL`、`MESH_API_KEY(_FILE)` 启用；中继写在 `deploy/headscale/config.yaml`（内置新加坡区域，`urls`、`paths` 为空）。
- `/workspace/info` 返回固定的 `{"application":"anypath","pairing":1,"accounts":1}`。
- 客户端 `accountMode` 只在 `active.origin === accountsServer` 时为真（浏览器同源时按 `/workspace/info` 探测）；设备节点只在官方账号空间启动，节点目录已按空间来源摘要区分。

## Goals / Non-Goals

**Goals:** 一套服务端模式；自建空间开箱即有登录、设备与组网；中继随空间配置下发；最小部署不需要发信。

**Non-Goals:** 管理后台、仅邀请注册、多个自建空间之间互通、自建空间的插件市场（沿用官方市场）、配额与计费。

## Decisions

### 1. 配置文件格式与加载
TOML（`github.com/BurntSushi/toml`）。`internal/config` 增加 `Load(path)`，由 `ANYPATH_CONFIG` 指定。顶层键是环境变量名的小写形式，不分节，文档与环境变量共用一张配置表；同一项两者都设置时以环境变量为准。密钥项（`smtp_password`、`mesh_api_key`）另有 `_file` 形式。中继是唯一的表数组。示例：

```toml
name = "我的空间"
accounts_database = "/data/anypath.db"
registration = "open"        # open | closed；未配置发信时强制关闭

smtp_host = "smtp.example.com"
smtp_port = 465
smtp_username = "noreply@example.com"
smtp_password_file = "/run/secrets/smtp"
mail_from = "我的空间 <noreply@example.com>"

mesh_control_url = "https://mesh.example.com"
mesh_api_url = "http://headscale:8080"
mesh_api_key_file = "/run/secrets/mesh-api-key"

[[relays]]
region = "cn"
name = "内地"
host = "relay.example.cn"
port = 443
stun_port = 3478
```

备选：按 `[mail]`、`[mesh]` 分节。需要另一张键名映射表，文档和排错时两套名字对不上，放弃。YAML 需要新依赖；JSON 不便注释。

### 2. 中继下发
AnyPath 服务端把 `[[relays]]` 生成 Headscale 的 DERP 地图文件，写入与 Headscale 共享的卷；Headscale 配置 `derp.paths` 指向该文件、`automatically_add_embedded_derp_region: true` 保留服务器自带中继，并开启定时刷新。服务端在启动和收到 `SIGHUP` 时重新生成，校验失败时保留旧文件。

已验证（2026-12-16，Headscale 0.29.8 本机容器，`TestRelayReloadLive`）：`auto_update_enabled` 的定时任务会重读 `paths` 并推送给已入网设备，无需重启，新增中继在一个 `update_frequency` 内到达。注意两点：Headscale 用 yaml.v3 读入 `tailcfg.DERPMap`，区域键必须是不加引号的整数，所以文件是 YAML 而非 JSON；文件解析失败时定时任务静默进入指数退避，最长约 15 分钟不再刷新，因此服务端只写入校验过的地图。启动时文件缺失 Headscale 会退出，compose 让 Headscale 在服务端健康后启动。

备选：AnyPath 自己实现控制面下发中继。重复 Headscale 的功能，放弃。

### 3. 发信可选与注册策略
`accountConfig.Mail` 允许为空。为空时 `POST /api/account/code`、`register`、`reset` 返回 403，新设备提醒跳过。邮件文案模板用 `name` 替换「AnyPath 官方空间」。官方部署配置 `name = "AnyPath 官方空间"`，文案不变。

### 4. 命令行账号管理
`anypath-server account add <邮箱>`、`reset <邮箱>`、`list`、`remove <邮箱>`，直接操作数据库（与运行中的服务共用 SQLite，使用现有事务）。密码从终端无回显读取或从标准输入读取一行。`reset` 和 `remove` 删除会话与设备凭据，并调用控制面删除节点。

### 5. `/workspace/info` 与客户端识别
返回 `{"application":"anypath","accounts":1,"name":"…","register":bool,"reset":bool,"mesh":bool}`，移除 `pairing`。客户端添加或打开空间时读取它：`accountMode` 改为 `info.accounts === 1`；官方构建的官方地址仍预置并在服务器列表置顶。登录页按 `register`、`reset` 显示入口，协议链接按 `terms_url`、`privacy_url` 显示；未配置发信时设置页的「注销账号」改为提示联系空间管理员。登录后在任何空间登记设备并运行节点：`mesh` 为假时节点的入网请求得到 503 而停在「经服务器转发」，设备服务照常可用，「我的设备」说明未启用组网。旧的用户名登录随旧模式移除；未声明 `accounts` 的旧服务端显示升级提示。空间邀请与「扫码加入」只携带名称和地址，与服务端模式无关，保留，并在设置页对所有空间提供。

### 6. 设备节点按空间运行
`node_start` 不再限于官方地址；插件宿主进程（`file-plugins` 决策 1）在当前空间 `mesh` 为真且有设备凭据时启动节点。节点目录、设备凭据已按空间来源分开，空间之间天然隔离；Headscale 在不同空间是不同实例，跨空间不可达。

### 7. 起点检查
`anypath-server check`：校验配置完整性、`control_url` 为 HTTPS 且主机可解析、控制面 API 可用、中继主机可解析、发信可连接（若配置）。控制面配置不完整时服务端启动正常，但 `mesh` 声明为假并在日志中说明。是否能从公网访问由管理员按部署文档自查，检查命令输出需要开放的端口（443/TCP、3478/UDP）。

### 8. 部署
`compose.yaml` 改为账号模式加 Headscale（同官方 `compose.space.yaml` 结构），配置文件和密钥以挂载提供；`deploy/headscale/config.yaml` 改为通用模板，域名从环境变量或生成的配置注入。官方部署继续用环境变量，`compose.space.yaml` 加上 DERP 地图共享卷。

### 9. 消除官方分支
按「官方空间与自建空间一致」逐项处理客户端中按官方地址（`accountsServer`）判断的地方：
- 账号设置、我的设备、设备节点、退出登录清理：改为按 `info.accounts` 与 `info.mesh`。
- 设置页写死的「AnyPath 官方空间」：改用 `info.name`。
- 登录页与设置页的用户协议、隐私政策链接：改为空间配置 `terms_url`、`privacy_url`，`/workspace/info` 下发，未配置时不显示；官方部署配置为现有地址。
- 官方插件市场默认检查（`official-market-check` 只对官方空间默认开启）：改为所有空间默认开启，用户关闭后记住。
- 离开空间的按钮：官方空间「使用自建服务器」与自建空间「切换服务器」统一为「切换空间」，打开服务器列表（官方空间置顶）。
- `accountsServer` 只保留一个用途：官方构建的默认空间地址（差异表已确认）。

### 10. 其他变更
- `device-mesh`：非目标「自建空间组网」由本变更取代；中继需求改为「中继属于空间配置」。实施时修改其 design.md 与 spec.md。
- `official-accounts`：「登录后才能使用」中的官方专属表述改为对所有账号空间成立；邮件文案改用空间名称。
- `workspace-onboarding`、`bundled-workspaces`：旧配对需求改为登录后随账号登记设备；空间邀请与扫码加入与服务端模式无关，保留。
- `file-plugins`：服务发布条件改为「空间启用了设备组网」。

## Risks / Trade-offs

- [旧自建部署无法直接升级] → 启动时报错并指向迁移文档：用 `account add` 创建账号，客户端重新添加空间并登录。
- [自建部署变重：多一个 Headscale 容器和 UDP 端口] → compose 一次起好；未开放 UDP 时仍可经服务器转发，只是没有自带中继的直连辅助。
- [命令行直接写数据库与运行中服务并发] → SQLite 事务与现有忙等待设置；测试覆盖并发。
- [SMTP 凭据写进配置文件] → 支持 `_file` 形式，文档要求权限 600，不写入仓库。

## Migration Plan

1. 服务端支持配置文件、可选发信、命令行账号、`/workspace/info` 新字段（兼容旧客户端：保留 `accounts:1`）。
2. 客户端按声明识别账号空间、按空间运行节点（与 `remove-local-space` 同版或其后）。
3. 移除旧模式并发布迁移说明；官方部署更新 Headscale DERP 配置。
回滚：服务端回到上一镜像即可；客户端旧版本仍能登录官方空间。
