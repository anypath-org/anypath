# AnyPath 使用指南

客户端只有官方账号空间和自建服务器空间，没有不连接服务器的本地空间（1.0.10-beta.12 起）。部署服务与分发客户端是两个独立步骤，自托管空间无需自行发布客户端。

## 从零运行

准备 Go 1.26、Node.js 22.18 或更高版本、Python 3、Bash、curl 和 OpenSSL。首次安装依赖需要网络。运行如下命令后浏览器访问 http://127.0.0.1:8080/，用终端提供的临时账号登录测试空间。

```bash
pnpm install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
pnpm run dev
```

开发实例是一个未配置发信的临时空间，用 `account add` 建立临时账号，退出后清除。长期使用按[部署、开发与测试](setup.md#1-公网-vps)部署，配置见[空间服务端](#空间服务端)。服务端不再读取 WRITE_KEY、AGENT_KEY、AGENT_URL、SQLITE_PATH 和 DATABASE_URL。默认监听回环地址，外部访问使用 HTTPS 反代。生产不设置 LOCAL_HTTP。

## 第一次连接

1. 先部署兼容的服务端。1.0.1 原生客户端只需 API。为浏览器和旧版客户端保留默认完整镜像。仅服务于 1.0.1 原生客户端时可用 `docker build --target api -t anypath-api .` 构建不带页面的镜像。在反向代理中保留原始 Host 及端口，转发公开的 `GET /workspace/info`、受保护的 `/api/` 和 `/ws/`。旧服务缺少识别接口时，仍可在浏览器直接访问旧站点。
2. 打开客户端，在服务器列表输入自己的 HTTPS 根地址和可选名称（官方构建在登录页点「切换空间」打开该列表）。浏览器直接访问空间地址，`/?local=1` 按普通地址处理。官方包默认留空。发行者可以在构建前设置 VITE_SERVER_URL 预填地址，配置更新域名不会替用户选择工作空间。
3. 已连接的用户可以在设置里分享空间，也可以在服务器列表中点击分享。接收方可以打开 `anypath://join` 邀请链接，或在「扫码加入」中使用相机、选择二维码图片或粘贴链接。二维码在本机生成和解析，只携带名称和地址。核对域名再连接，并使用目标空间的账号登录。打开邀请不会自动连接。
4. 最多保存 32 个空间。可重命名、打开或移除，改变地址需另加空间。移除清除本机入口及原生客户端保存的对应会话。浏览器会话独立，需单独退出。不同服务请使用独立域名和密钥，同一主机的不同端口共享浏览器 Cookie 范围，端口单独命名只防止会话互相覆盖。
5. 原生客户端默认恢复上次成功连接的空间，可在列表下关闭。探测不携带登录信息，6 秒超时后显示重试入口。已登录过的空间在断网时照常打开，已安装的插件和按键映射可用，顶栏显示「离线」；退出登录或会话失效后不再离线打开。

## 使用体验

- 桌面客户端会在本机记住主窗口的位置、大小和最大化状态，所有空间共用。最小化后退出，下次打开仍会显示窗口。断开外接屏后，窗口会移回可用屏幕。部分 Linux 窗口管理器（如 Wayland 环境）可能由系统决定窗口位置。

- 浏览器需先加载网页，原生客户端内置资源，可在断网时冷启动。插件配置和笔记按空间来源区分，旧版本地空间的插件在首次打开一个空的空间时迁入，使用浏览器本地存储，清理站点数据会删除这些信息。不要把密钥写入笔记。
- 1.0.3 起，首页和插件中心位于侧栏上方，设置固定在底部。首页上方列出账号下的设备（原「我的设备」页，1.0.10-beta.22 起并入首页），下方以卡片列出已启用的功能。其下显示当前空间已启用且适用于本平台的插件（1.0.10-beta.25 起不再有分隔线）。插件多时可在该区域滚动。Windows 使用键盘图标打开按键重映射。
- 桌面直接拖动图标，或按住图标片刻后拖动；触屏长按图标约半秒后拖动（窄屏展开导航后也可拖动右侧手柄），快速滑动仍是滚动，长按松开不会打开页面；也可聚焦插件按钮后按 Alt + ↑ 或 Alt + ↓。顺序保存在本设备的当前空间，停用后再启用可恢复原位置。卸载再安装则排到末尾。
- 1.0.1 原生应用从本地加载完整界面。在「设置 → 空间」点「切换空间」回到服务器列表，再选择其他服务器。工作空间的数据和插件存储按 HTTPS 来源分开。Windows 通过当前用户的凭据管理器保存会话，其他平台在进程内保留会话。退出登录后重新连接需要验证身份。
- 1.0.0 升级前请备份旧远程页面内的插件数据。旧网页的登录会话和浏览器本地插件数据不会自动迁移。
- 1.0.10-beta.22 起去掉快速前往（含 Ctrl 或 Cmd 加 K），页面从侧栏和首页的功能卡片进入。手机使用左上角菜单。随客户端内置的签名包目前只有 Windows 按键重映射，出现在插件中心的内置市场。PikPak、本地文件、下载任务、数据看板、文件同步、设备概况和导入统计已下架，1.0.10-beta.6 起对应的功能代码也从客户端、设备程序和服务端删除，后续逐个重新设计：客户端启动时把这些插件从已安装列表移除（不进入隔离区），市场不再提供，导入其签名包提示「该插件已下架」。1.0.10-beta.2 起新空间不再预装，侧栏只显示用户安装的插件；1.0.2 之前的旧开关配置只迁移出按键重映射。插件按空间保存，卸载后可从内置市场重新安装。每个空间的首页都有「我的设备」，见[设备组网](#设备组网)。
- 按键映射作用于本机，停用、撤权或卸载会关闭当前全局映射，规则保留，恢复后需手动开启。
- Android、Mac 和 Linux 可通过 Web 使用同一空间。桌面原生构建在 web 目录运行 pnpm run tauri build，需目标系统的 Tauri 工具链。Android 在安装 Android SDK、NDK、JDK 和对应 Rust 目标后运行 pnpm run tauri android init 与 pnpm run tauri android build。移动端签名和商店分发由发行者管理。全局热键只有 Windows 提供。Windows、macOS、Linux AppImage 和 Android 发行包支持应用内更新。

## 空间服务端

官方空间和自建空间运行同一个服务端，只在配置上不同（[0012 空间边界](decisions/0012-space-boundary.md)）。每个邮箱账号是空间里的一个独立账号，有自己的插件、设备和设备网络。部署步骤见[部署、开发与测试](setup.md#1-公网-vps)。

配置来自环境变量，或 `ANYPATH_CONFIG` 指向的 TOML 文件（示例 [deploy/anypath.example.toml](../deploy/anypath.example.toml)）。文件中的键是环境变量名的小写形式，两处都设置时以环境变量为准。密钥项另有 `_FILE` 形式，从文件读取。服务容器以 nobody（65534）运行，配置文件须对其可读，密钥文件属组设为 65534、权限 640。

| 配置 | 说明 |
| --- | --- |
| `ACCOUNTS_DATABASE` | 必填。SQLite 文件，只能由服务用户读写 |
| `NAME` | 空间名称，显示在登录页、设置页和邮件署名，默认 `AnyPath` |
| `REGISTRATION` | `open`（默认）或 `closed`。未配置发信时始终关闭 |
| `SMTP_HOST`、`SMTP_PORT`、`SMTP_USERNAME`、`SMTP_PASSWORD`（`SMTP_PASSWORD_FILE`）、`MAIL_FROM` | 可选的发信服务。端口 `465`（隐式 TLS，默认）或 `587`（STARTTLS）。只填一部分会拒绝启动 |
| `TERMS_URL`、`PRIVACY_URL` | 可选，注册页的用户协议与隐私政策链接（HTTPS） |
| `MESH_CONTROL_URL`、`MESH_API_URL`、`MESH_API_KEY`（`MESH_API_KEY_FILE`） | 设备网络的控制面，见[设备组网](#设备组网)。不完整时空间照常运行，只是不启用组网 |
| `DERP_MAP_FILE` | 由 `[[relays]]` 生成的中继地图，与 Headscale 共享 |
| `CLIENT_IP_HEADER` | 反向代理写入的客户端地址头，如 `X-Forwarded-For`；只在代理会覆盖该头时设置 |
| `RELAY_RATE`、`RELAY_MONTHLY` | 服务器转发的限速与月度上限，见[设备组网](#设备组网) |

未配置发信时，注册、找回密码和邮件验证的注销都关闭，登录页只显示登录，新设备提醒不发送。账号由管理员在服务器上管理，密码从终端（无回显，输入两次）或标准输入读取，不经命令行参数：

```bash
anypath-server account add 邮箱
anypath-server account reset 邮箱   # 新密码；该账号的会话与设备全部失效
anypath-server account list
anypath-server account remove 邮箱  # 删除账号、设备和设备网络节点
anypath-server check                # 检查配置、发信、控制面和中继
```

配置发信后，验证码 10 分钟有效、最多试 5 次；同一邮箱 60 秒一封、每小时 5 封，同一 IP 每小时 20 封；登录失败按邮箱和 IP 限流。会话 30 天未使用失效。邮件以空间名称署名。反向代理须对所有转发关闭缓冲（`proxy_buffering off`），与隐私政策中“文件不落盘”一致。

客户端读取 `/workspace/info` 的声明决定显示什么：`name`、`register`、`reset`、`mesh` 以及可选的 `terms_url`、`privacy_url`，不按地址区分官方空间。

### 从旧模式迁移

1.0.10-beta.12 起移除单管理员（`ADMIN_USERNAME`、`ADMIN_PASSWORD_HASH`、`ADMIN_KEY`）和多空间文件（`WORKSPACES_FILE`）两种模式，设置了这些变量的服务端会拒绝启动。旧模式不保存服务端数据，插件配置在客户端按空间地址保存，地址不变即可沿用。迁移步骤：

1. 从 `.env` 删除上述变量，按 [.env.example](../.env.example) 补充 `MESH_DOMAIN`、`PUBLIC_IPV4`，并准备 `anypath.toml`。
2. 重建服务：`docker compose up -d --build`。
3. 为原管理员创建邮箱账号：`docker compose exec server ./server account add 邮箱`。
4. 客户端在该空间的登录页用邮箱和新密码登录。旧版客户端的用户名登录不再可用。

多空间文件模式的每个主机改为各自部署一套服务端。

## 官方空间

官方空间 `https://space.anypath.org` 是官方运营的默认空间：开放注册，客户端登录后才能使用。取舍见 [0008 官方账号空间](decisions/0008-official-accounts.md)，与自建空间唯一已确认的差异见 0012 差异表。官方部署设置 `NAME=AnyPath 官方空间` 和协议链接，发信使用 Cloudflare（`SMTP_HOST=smtp.mx.cloudflare.net`，`SMTP_USERNAME=api_token`）。1.0.10-beta.6 起服务端不再提供看板记录、AI 写入密钥、配对通道和下载转发，启动时删除 `records`、`write_keys`、`downloaders` 三张表，升级前先备份账号数据库。

官方实例用 `compose.space.yaml` 单独部署：`docker compose -p anypath-space --env-file ~/.config/anypath/space.env -f compose.space.yaml up -d --build`，监听 `127.0.0.1:17843`，数据在命名卷 `anypath-space_accounts`。`space.anypath.org` 只做 DNS 解析、不走 Cloudflare 代理，文件内容只经本机转发。

2026-12-19 起官方实例所在主机（rd-test）的容器运行在无 sudo 权限的 `web` 用户的 rootless Docker 中，原 rootful Docker 已停用，上面的命令在该主机改为：

- 运行目录 `/srv/web/anypath-space`（属主 `web`）：`compose.space.yaml` 与 `deploy/headscale/` 是本仓库的副本，`.env` 合并了原 `~/.config/anypath/space.env`（`MESH_API_KEY_FILE` 指向该目录下的 `mesh-api-key`，属组为容器内的 65534），并用 `COMPOSE_FILE` 叠加 `compose.rootless.yaml`。启动与更新：`asweb env -C /srv/web/anypath-space docker compose up -d`；仓库里的 Compose 文件或 Headscale 配置有改动时先复制到该目录。
- 镜像在本仓库构建（`docker build -t anypath-space-server .`，shawn 的默认 docker context 是 `web`，镜像直接进入 rootless 环境），再到运行目录 `up -d --no-build`。`web` 读不到 `/home/shawn`，bind mount 不能指向本仓库。
- `compose.rootless.yaml` 去掉了 Headscale 的 `3478/udp` 端口发布：rootless Docker 的端口转发不保留客户端地址，STUN 会返回错误的公网地址。该端口由 `web` 用户的 `anypath-stun.service`（`/srv/web/anypath-space/stun/stun.py`）在宿主机直接应答，请求校验与应答格式同 Headscale 内置中继的 STUN；控制面与中继仍经 Nginx 到 `127.0.0.1:17844`。这两个文件目前只在该主机上，不在本仓库。
- `ap.rd.geemii.com`（`127.0.0.1:17842`，server + PostgreSQL）是早期版本的部署，本仓库当前的 `compose.yaml` 已不描述它；其 Compose 文件按迁移时运行中的容器写成，位于 `/srv/web/anypath/`。

客户端构建时设置 `VITE_ACCOUNTS_URL=https://space.anypath.org` 即为官方构建，`scripts/windows-build.sh` 和 `scripts/package-client.sh` 默认设置该值（审阅源码包中默认值为空）：启动后打开账号空间，未登录只显示登录、注册和找回密码，“切换空间”进入服务器列表，列表顶部可回到官方账号。退出或换号时清除本机该账号的插件配置与数据。登录会话在 Windows 存入系统凭据库，在 macOS、Linux、Android 存入应用数据目录的 `sessions/`（仅本人可读写），重启后无需重新登录。未设置该变量的构建启动时显示服务器列表。用户协议与隐私政策源文件位于 `docs/legal/`。

### 设备组网

每个空间里同一账号的电脑、手机和服务器都是账号设备，可以访问彼此由原生插件提供的服务（如「文件」插件共享的目录）。本体只负责设备身份、选路和转发，不内置文件服务，见 [0011 插件边界](decisions/0011-plugin-boundary.md)。设备身份按空间分开，不同空间的设备互不可见。取舍见 [0009 设备组网](decisions/0009-device-mesh.md)。

- **加入**。客户端登录后由宿主向 `POST /api/devices` 取得设备凭据（`apd_` 开头，服务端只存摘要），凭据只写入应用数据目录，不经过页面。服务器运行 `anypath-agent login`，终端显示 `<空间地址>/device?code=XXXX-XXXX` 链接和确认码（10 分钟有效）；在任意浏览器打开链接、登录账号，核对设备名称、平台和申请 IP 后选「允许」，终端随即完成登录（`-password` 改为在终端输入邮箱和密码）。两种方式都会给账号邮箱发新设备提醒。每个账号最多 20 台设备。浏览器授权仿照 OAuth 设备授权：`POST /api/device/authorize` 返回确认码与只有设备持有的轮询密钥，设备用密钥调用 `POST /api/device/poll`（等待 202、拒绝 403、过期 410），允许后在这一步才创建设备并返回凭据，只发一次；网页以会话调用 `POST /api/device/lookup` 查看、`POST /api/device/decide` 允许或拒绝，凭据不经过网页。申请只存在服务端内存，重启后需重新运行 `login`。
- **服务**。设备默认不提供任何服务。安装原生插件后，其声明的服务挂在 `/svc/<服务名>/`，`/svc/info` 列出本机服务，首页「我的设备」在每台设备的卡片上显示其服务（用对应插件的名称）和连接方式。只有空间声明 `mesh: true` 时才发布服务；未启用组网的空间里原生插件照常运行，但其他设备访问不到。Android 只访问其他设备，且只在前台运行。
- **常驻**。服务器先 `anypath-agent login`，再以同一用户运行 `anypath-agent run`，可用 [systemd 示例](../deploy/anypath-agent.service)。设备被移除后进程以退出码 3 结束，需要重新登录。设备程序按运行系统登记平台（Linux、macOS、Windows，其他系统为「服务器」），`run` 连接时以 `X-AnyPath-Platform` 带上，服务端据此更正旧版登记为「服务器」的设备。`anypath-agent logout` 从账号移除本机并删除凭据。单独放在用户目录（如 `~/.local/bin`）的 Linux 设备程序可以更新自己：`anypath-agent version` 显示版本，`anypath-agent update` 立即更新到版本对应渠道（测试版跟测试渠道，正式版跟正式渠道；开发构建需 `-channel stable|beta`），`anypath-agent update auto on|off` 开关自动更新（默认关闭，存于设备数据目录 `agent.json`）。开启后 `anypath-agent run` 启动 1 分钟后检查一次、之后每 6 小时检查，更新后停止插件和组网，以新程序原地重启。新程序须带应用内更新密钥的签名且签名绑定的版本与清单一致，只升不降。`/usr`、`/opt` 等系统目录、AppImage 中或不可写目录里的设备程序随安装包更新，不替换自己。
- **选路**。宿主在 `127.0.0.1` 随机端口提供带令牌的代理：先经私有网络直连或空间的中继，3 秒不通改经空间服务器转发（`/api/devices/{id}/svc/...`，Web 版也走这条）。方法限 GET、HEAD、PUT、POST、DELETE，请求体最多 64 MiB，宿主在请求中加入 `X-AnyPath-Peer`（对端设备标识，网页会话为 `session`），页面伪造的同名头会被丢弃。转发按账号对上下行限速 `RELAY_RATE`（字节/秒，默认 262144），上下行共计每月上限 `RELAY_MONTHLY`（字节，默认 20 GiB），超出返回 429。
- **连接方式**。代理在对端响应后以 `X-AnyPath-Route` 标注线路：`direct`（直连）、`relay`（组网中继）、`server`（经服务器转发）、`local`（本机）。新会话先走中继、后台再打洞，所以尚无直连地址时代理先探测对端一次（最多 1 秒，同一设备 30 秒内一次），避免刚连上就把可直连的设备标成中继。首页记住各设备上次的连接方式，切回首页立即显示；尚未得知时显示「连接中」。
- **检测连接**。原生客户端加入组网后，其他在线设备的「更多」菜单有「检测连接」：代理的 `GET /net/{设备ID}`（同样需要令牌）最多探测对端 5 次，返回线路、直连地址与延迟、中继区域，双方是否可能在同一局域网（相同出口 IPv4 或同一 /24 私网地址，对端地址取自网络映射），以及哪一方公告了代理软件虚拟网卡的地址（`198.18.0.0/15`，Clash、Surge 等的 TUN）；Windows 设备在 `/svc/info` 的 `firewall` 字段报告设备程序的防火墙放行规则 `AnyPath-Device-Network` 是否存在。结果在弹窗中显示线路、地址或中继区域与延迟，并说明未能直连的可能原因：对方 Windows 防火墙未放行、路由器 AP 隔离或访客网络、代理软件的虚拟网卡（TUN）接管了设备之间的流量（指明是哪台设备，提示绕过局域网或让 AnyPath 不走代理），或不在同一网络而无法打洞。
- **Windows 防火墙**。Windows 安装包在安装或更新后检查上述规则，缺少时经 UAC 询问一次，删除 `anypath-agent.exe` 的已有入站规则（包括关闭 Windows 自身防火墙提示时生成的阻止规则），再添加允许其入站 UDP 的规则；拒绝或静默安装时不添加，此后不再询问（记录在 `HKCU\Software\AnyPath` 的 `FirewallAsked`）。卸载不删除规则。
- **移除**。首页「我的设备」里设备卡片的「更多」菜单可移除其他设备：立即断开，凭据失效，私有网络节点删除。客户端退出登录时移除本机。修改密码、重置密码、注销账号会移除全部设备。
- **图标**。1.0.10-beta.26 起，设备卡片以系统标志区分平台：Mac 为苹果标志，Windows 为四格窗标，Android 为机器人，Linux 为企鹅，没有自己平台的服务器仍为机柜图形；离线设备变灰。商标归属与 Android 机器人的署名见 [NOTICE](../NOTICE)。
- **改名**。设备加入账号时，电脑取主机名，Android 取型号。1.0.10-beta.26 起，设备卡片（含本机）的「更多」菜单提供「重命名」，在卡片内输入新名称后回车或保存，Esc 取消。名称为 1–48 个字符，只改账号中的显示名称，组网主机名仍是设备 ID，重新连接不会改回主机名。接口为 `POST /api/devices/{id}/name`（请求体 `{"name": "..."}`），会话可改本账号任一设备，设备凭据只能改自己；服务端需同步更新，旧服务端上改名会提示先更新服务器。

私有网络由同一 compose 中的 Headscale 0.29.8 提供，配置模板在 [deploy/headscale](../deploy/headscale/config.yaml)。每个账号对应一个 Headscale 用户，访问策略只允许同用户设备互通，设备服务另以 WhoIs 核对对端。客户端节点始终显式设置控制地址，不会连接 Tailscale 官方服务，也不使用第三方公共中继（`derp.urls` 为空）。

中继属于空间配置。Headscale 自带的中继与控制面同址，始终可用；配置文件中的 `[[relays]]`（`region`、可选 `name`、`host`、`port` 默认 443、`stun_port` 默认 3478，0 表示不提供 STUN）由服务端写成 `DERP_MAP_FILE`，Headscale 每分钟重读并下发给已入网设备，无需更新客户端。修改后执行 `docker compose kill -s HUP server` 重新生成；配置有误时保留原地图并在日志中说明。空间服务器本身必须能从公网直接访问，登录、控制面和服务器转发都不依赖中继。

| 配置 | 说明 |
| --- | --- |
| `MESH_CONTROL_URL` | 控制与自带中继的公开地址，如 `https://mesh.anypath.org`，必须 https |
| `MESH_API_URL` | Headscale API 的内部地址，compose 中为 `http://headscale:8080` |
| `MESH_API_KEY_FILE` | 存放 Headscale API 密钥的文件，属组 65534、权限 640 |
| `PUBLIC_IPV4`（官方为 `MESH_PUBLIC_IPV4`） | 本机公网 IPv4，写入自带中继的地址 |

首次部署：

1. 为控制面域名添加 A 记录（官方 `mesh.anypath.org` 只解析、不经 Cloudflare 代理）并申请证书。Nginx 示例见 [deploy/anypath.nginx.conf](../deploy/anypath.nginx.conf)：全部转发到 `127.0.0.1:17844`，开启 `Upgrade`、关闭缓冲，读写超时 1 小时（中继长连接），`/api/` 不对外。
2. 防火墙放行 TCP 443 和 UDP 3478（STUN）。直连打洞不需要服务器开放其他端口。在 rootless Docker 中部署时 STUN 必须由宿主机进程应答，见上文官方实例的做法。
3. 启动后执行 `headscale apikeys create --expiration 3650d` 并写入 `MESH_API_KEY_FILE`（`umask 027` 写入后 `chgrp 65534`）。官方部署：`docker exec anypath-space-headscale-1 headscale apikeys create --expiration 3650d`。
4. 备份账号数据库后 `up -d --build`，再运行 `anypath-server check`。服务端启动时读取密钥；控制面配置不完整时 `/workspace/info` 声明 `mesh: false`，`POST /api/mesh/join` 返回 503，设备只经空间服务器转发，「我的设备」会说明。

## 开发插件

### API 1 独立页面

参考 [工作简报](../examples/plugins/reader.json)。声明 `apiVersion: 1`、`view: "page"`、图标和 1 至 12 个有序组件。签名命令与 v1 相同。用自己的 ID 和密钥签名，将包导入远程空间。修改文字或增加组件后提高版本并重新签名，导入新包即可升级。新版组合页面请声明最低客户端 1.0.7。

| 组件 | 配置与权限 |
|---|---|
| text | title 和 body 为纯文本，无需权限 |
| shortcuts | 仅供固定发布者的 org.anypath.business.shortcuts 在 Windows 独立面板中使用，需要 shortcuts.manage。from 和 to 只预填编辑器，保存时仍需用户确认 |

权限必须与所有组件所需的权限并集完全一致，只含 text 的页面不声明权限。

组合页面默认显示侧栏入口。无需常驻图标的辅助页面可以声明 `"sidebar": false`，仍可从首页的功能卡片打开。该字段只决定入口显示，不增加后台执行能力，不改变权限和数据访问条件。按键重映射保留固定入口。旧版宿主不识别此字段，面向旧版发行时应省略。

声明式视图不执行脚本。独立脚本视图在受限解释器中运行。原生服务、账号和设备凭据由宿主管理。默认业务包快照位于 web/src/platform/business.json。业务签名公钥指纹独立于应用更新签名，保留命名空间 org.anypath.business。自建业务发行版需在首次构建前一并替换签名包和 sdk.ts 中的 businessPublisher。普通开发者使用自己的命名空间。

### SDK v1 基础视图

SDK v1 使用声明式视图。无需给第三方 JS 开放 WebView，也不加载任意原生库。示例见 examples/plugins，接口定义见 web/src/platform/sdk.ts。可复制示例并修改 id、name、description、version。id 为小写点分名称，版本为三段数字，apiVersion 固定为 1。客户端测试版 `X.Y.Z-beta.N` 按 `X.Y.Z` 判断插件版本要求。

1.0.10-beta.6 起声明式视图只保留 page，另有 script 和 web 两种可执行视图，见下文。声明 records、device 或更早移除的 note、counter、calculator 视图的包会被拒绝，已安装的此类插件加载时移入隔离区。需要本地存储或计算的插件请改用脚本视图。脚本视图可附带 Base64 编码的 WASM，唯一导出 run 接收两个 i32 并返回 i32，脚本通过 `anypath.calculate(a, b)` 调用。宿主只允许读取两个参数、加减乘和位运算，禁止内存、导入、循环及调用。权限与视图需要精确匹配，未知字段和不兼容 API 都会被拒绝。

在项目根目录生成作者专用签名密钥，用示例打包并生成静态注册表。不要把密钥放在项目目录中。以下命令拒绝覆盖已有文件。

```bash
umask 077
mkdir -p "$HOME/.config/anypath" bin
node packages/sdk-js/sign.mjs keygen "$HOME/.config/anypath/author.key"
node --experimental-strip-types packages/sdk-js/sign.mjs pack "$HOME/.config/anypath/author.key" examples/plugins/reader.json bin/reader.json
node --experimental-strip-types packages/sdk-js/index.mjs bin/registry.json bin/reader.json
```

在插件中心选择导入插件，也可将 registry.json 放到 HTTPS 静态站点并允许相应的跨源 GET，在「插件设置 → 插件来源」输入地址。启用在线检查后按周期读取注册表，不携带 Cookie，不允许跳转，最多 1 MB 和 50 项。1.0.10-beta.28 起，下载期间只要还有数据就继续等待，15 秒没有新数据才超时（此前整份限 10 秒）。注册表的条目有两种写法。一种是完整的签名包，`index.mjs` 生成的就是这种。1.0.11-beta.17 起也可以只写简介，安装或更新时才下载签名包：

```json
{
  "manifest": { "id": "org.example.reader", "version": "1.0.0" },
  "fingerprint": "发布者公钥的 SHA-256",
  "url": "packages/org.example.reader-1.0.0.json",
  "size": 12345,
  "sha256": "签名包文件的 SHA-256"
}
```

`manifest` 是去掉 `html`、`htmlGzip`、`css`、`js`、`wasm` 的完整清单（上面只列出两个字段），可用 SDK 的 `summary()` 生成。`url` 可以相对注册表地址，必须是 HTTPS，并允许跨源 GET；签名包最大 3 MB。简介没有签名，只用于展示和查找更新：客户端下载签名包后核对大小、摘要、签名、标识、版本和发布者，有一项不符就拒绝，确认框里的权限取自签名包。

官方市场只列每个插件的最新版本，旧版本可从 `https://plugins.anypath.org/packages/<标识>-<版本>.json` 下载后导入。指纹应通过另一渠道与作者核对。包使用 P-256 ECDSA 和 SHA-256 签名，publisher 为 Base64 SPKI，payload 为 Base64 UTF-8 清单，signature 为 Base64 IEEE P1363 签名。内置示例是预签名快照，示例私钥不随包分发。发行者可重新签名并用 index.mjs 生成自己的 web/src/platform/catalog.json。

升级需使用相同 ID 和发布者、更高版本并重新确认。升级后不能退回旧版本（1.0.10-beta.29 起，此前可回滚一次）；需要旧版本时先卸载，再导入旧版本的签名包，卸载会清除插件数据。收回权限保留本地数据，卸载清除当前插件及其数据。`storage` 的数据只在本机，不上传；网页视图需要在账号的设备间共用数据时声明 `sync`，见[同步数据、后台运行、通知与快捷键](#同步数据后台运行通知与快捷键)。社区包无法注册服务端代码、申请任意文件访问或执行外部进程。新增原生能力需提案、审查和重编译。

### API 1 脚本工具

脚本工具从 AnyPath 1.0.7 开始可用。声明 `view: "script"` 和 `apiVersion: 1`。使用 Node.js 22.18 或更新版本，在主仓库根目录运行下列命令。密钥仅首次生成，后续更新保持 ID 和密钥不变，提高 version。输出文件不能预先存在。

```bash
mkdir -p dist
node --experimental-strip-types packages/sdk-js/build.mjs examples/text-tool dist/tool.json
node --experimental-strip-types packages/sdk-js/compat.mjs dist/tool.json 1.0.7 android arm64
node packages/sdk-js/sign.mjs keygen "$HOME/anypath-demo.pem"
node --experimental-strip-types packages/sdk-js/sign.mjs pack "$HOME/anypath-demo.pem" dist/tool.json dist/tool-signed.json
```

在插件中心导入 tool-signed.json，核对发布者指纹、权限并确认。浏览器需 HTTPS 或 localhost。宿主需支持 Worker、WebAssembly 和 Web Crypto。首次打开脚本工具按需加载随客户端提供的解释器。模板中的 React 和 Vue 示例仅在开发机构建阶段预渲染 HTML，界面交互使用 SDK。浏览器 DOM、框架挂载生命周期、网络和任意模块导入不可用。

| 文件 | 要求 |
|---|---|
| manifest.json | 身份、版本、说明、兼容范围、权限及可选受限 wasm |
| index.html | 初始视图，最多 16,384 个 UTF-16 代码单元 |
| style.css | 简单类选择器，最多 8,192 个代码单元 |
| main.js | 同步 JavaScript 事件处理程序，最多 40,960 个代码单元 |

合并后的 UTF-8 清单不超过 48 KiB。支持 div、span、p、strong、b、i、em、small、code、pre、br、h2 至 h4、ul、ol、li、label、input、textarea、button、output。最多 320 个节点，深度限制为 14。样式支持简单的颜色、字号、字重、对齐、圆角、内外间距和弹性布局。初始模板和动态渲染都执行相同过滤。输入框用 name 指定字段，按钮用 data-action 指定操作。

```html
<input name="name" placeholder="名字">
<button data-action="hello">打招呼</button>
```

```js
anypath.on("hello", ({ name }) => {
  anypath.render("<p>你好，" + anypath.escape(name) + "</p>");
});
```

- `anypath.template` 为初始 HTML。`render(html)` 更新视图，最多 24,576 个代码单元。`notice(text)` 显示短消息。请用 `escape` 处理任意文本。
- `storage.get()` 读取当前空间内本插件的字符串，`storage.set(text)` 最多保存 16,384 个代码单元。清单声明 storage。卸载会清除该插件的数据。
- `request(operation, value, callback)` 在按钮操作中请求一次能力。清单必须含对应权限名。取消返回 null。clipboard.read 读取文字，clipboard.write 复制 value 并返回 ok，file.pick 读取所选 UTF-8 文本，qr.scan 通过选图、粘贴截图或相机返回二维码文字。除复制外，value 传空字符串。系统限制可能影响相机和剪贴板可用性。不要把密码、密钥交给插件。
- `calculate(a,b)` 仅在清单给出有效的受限 WASM 时可用。静态类型见 packages/sdk-js/anypath.d.ts。脚本工具不能注入原生代码、注册系统快捷键、调用任意系统命令或直接读取目录；全局快捷键只对声明了 `hotkeys` 的网页视图和官方原生插件开放。

### API 1 网页视图

网页视图从 AnyPath 1.0.10 开始可用，声明 `view: "web"` 和 `apiVersion: 1`。插件提供一份完整的 HTML 文档，界面自行绘制，可用 `fetch` 和 `WebSocket` 访问任意 HTTPS、WSS 地址。AnyPath 不审查其界面和联网行为，安装确认框会向用户说明这一点，取舍见 [0010](decisions/0010-web-view-plugins.md)。

```bash
mkdir -p dist
node --experimental-strip-types packages/sdk-js/build.mjs examples/web-tool dist/note.json
node --experimental-strip-types packages/sdk-js/sign.mjs pack "$HOME/anypath-demo.pem" dist/note.json dist/note-signed.json
```

| 文件 | 要求 |
|---|---|
| manifest.json | 身份、版本、说明、兼容范围、权限，可选 `icon`：内置名称 `cloud`、`folder`、`tasks`、`chart`、`sync`、`keys`、`book`、`rocket`、`timer`、`camera`、`mail`、`terminal`、`server`，或自带的线条图标（1.0.11-beta.16 起，见下） |
| index.html | 完整文档。打包时把目录内的 `<script src>`、`<link rel="stylesheet">` 和 `<img src>` 内联，结果最多 524,288 个 UTF-16 代码单元。超过 262,144 个时签名工具以 gzip 存放（清单里 `htmlGzip` 代替 `html`），客户端验签后展开，需要 1.0.11-beta.7 及以上 |

自带图标时，`icon` 写一段 SVG 路径数据（`<path>` 的 `d`），画在 24×24 的网格上，例如 `"M4 4h16v16H4zM9 9h6v6H9z"`。以大写 `M` 开头，只能含路径命令、数字、空格、逗号、点和正负号，最多 2048 个字符。客户端用 2 像素圆头线条、不填充、跟随界面颜色来画，与内置图标一致；多个形状写在同一段里，圆和矩形也要写成路径。不接受完整的 SVG、图片和颜色。组合页面和原生插件规则相同。旧客户端会拒绝带自带图标的包。侧栏只显示图标，请避免与常用插件相似。

运行环境与限制：

- 页面在 `sandbox="allow-scripts"` 的框架中运行，来源不透明。读不到宿主页面、Cookie、`localStorage`、IndexedDB，也没有原生命令。数据请用 `anypath.storage`。框架没有 `allow-forms` 和 `allow-modals`：Windows（WebView2）和浏览器里表单不会提交、`submit` 事件不触发，`alert`、`confirm`、`prompt` 无效；用按钮的点击事件和页面内的提示代替。
- 只执行签名包内的脚本。宿主按摘要放行每段内联脚本，包外脚本、动态插入的脚本、内联事件属性、`eval`、`new Function`、Worker、动态 `import()` 和 WebAssembly 均不可用。依赖运行时编译模板的框架需预编译，多个模块需先合并为普通脚本。
- 图片和媒体可用 `https:`、`data:`、`blob:`，字体仅 `data:`，样式仅内联。不能提交表单，不能嵌套框架。页面跳转到其他地址时宿主会停止该插件。
- 页面可调用 `anypath.titleBar(left, right)`（1.0.11-beta.12 起）铺满整个内容区，连同标题栏那一行，适合终端这类需要空间的页面。宿主隐藏插件名称和留白，`left` 到 `right` 是页面在这一行空着的部分，用于拖动窗口；`showModal()` 打开的弹窗显示期间，宿主自动收起拖动区，弹窗可以伸进这一行（1.0.13-beta.2 起）。用 `--anypath-title-height`、`--anypath-title-left`、`--anypath-title-right` 避开窗口按钮、导航按钮和网络状态；宿主要在上方显示提示时恢复标题栏，三个变量变为 `0px`。
- 页面默认铺满标题栏以下的内容区，宿主不再显示第二个标题或边框，框架背景透明。宿主在根元素设置 `color-scheme`，并提供客户端配色变量 `--anypath-bg`、`--anypath-paper`、`--anypath-soft`、`--anypath-text`、`--anypath-muted`、`--anypath-line`、`--anypath-accent`、`--anypath-on-accent`、`--anypath-wash`，切换外观时同步更新。使用时写后备值，例如 `var(--anypath-bg, #fff)`，以兼容 1.0.10-beta.9 之前的客户端。页面自己设置的 `color-scheme` 须与 `anypath.theme` 一致，否则浏览器会给框架画上不透明底色。
- 客户端启动后首次打开网页视图前会检查框架能否触及原生命令，检查不通过时本次运行不加载网页视图。

宿主在文档最前注入 `anypath`，类型见 packages/sdk-js/anypath-web.d.ts：

```js
await anypath.ready;
document.documentElement.dataset.theme = anypath.theme; // light 或 dark
anypath.onTheme((theme) => {});
const saved = await anypath.storage.get();
await anypath.storage.set(JSON.stringify({ amount: 100 }));
await anypath.request("clipboard.write", "文字");
```

- `storage` 是当前空间内本插件的一段字符串，最多 65,536 个代码单元，需声明 storage。卸载时清除。
- `request` 可用 clipboard.read、clipboard.write、file.pick、qr.scan，清单须声明同名权限。每次由用户在宿主确认框中同意，取消、未声明或已有请求在等待时拒绝。
- 权限只列上述宿主能力和下一节的 `sync`、`secret`、`background`、`notifications`、`hotkeys`。界面和联网不是权限，无需也不能声明。

网页视图的签名包保存在 IndexedDB，浏览器禁用 IndexedDB 时无法安装。文件同步、调用本机程序这类需要原生能力的功能不属于网页视图。

### 同步数据、后台运行、通知与快捷键

AnyPath 1.0.12 起支持多种界面语言（现有中文和英文）：

- `anypath.language` 是界面语言 `"zh"` 或 `"en"`，页面载入时确定，切换语言会重新载入。更早的客户端没有这个字段，按中文处理。
- 接口失败时错误的 `message` 始终是中文原文，可用来判断原因；`text` 是界面语言的说法，用来显示。
- 清单可选字段 `locales` 给出其他语言的名称、简介、更新说明和快捷键标题，随清单一起签名，缺少的项用原文：`"locales": { "en": { "name": "Reader", "description": "…", "changelog": "…", "hotkeys": { "open": "Open reader" } } }`。最多 8 种语言，名称 32、简介 280、更新说明 1024、快捷键标题 40 个字符以内。更早的客户端和设备程序会拒绝带 `locales` 的包，清单应声明 `engines: { "anypath": ">=1.0.12" }`。
- 清单可选字段 `summary` 是一句短简介，显示在「已安装」的卡片上，例如 `"summary": "本机终端和 SSH 连接"`，原文 40 个字符以内，`locales` 里的译文 60 个以内。没有写时显示介绍的第一句。1.0.13 及更早的客户端和设备程序会拒绝带 `summary` 的包，清单应声明 `engines: { "anypath": ">=1.0.14" }`。

AnyPath 1.0.11 起，网页视图可以申请以下权限（官方原生插件可以申请其中的 `hotkeys`、`notifications`、`sync` 和 `secret`，后者从 1.0.11-beta.14 起，由插件的页面读写），需求见 openspec/changes/pomodoro-plugin，取舍见 [0013](decisions/0013-plugin-background.md)。旧客户端不认识这些权限，会拒绝安装包，所以清单应声明 `engines: { "anypath": ">=1.0.11" }`。

```json
{
  "permissions": ["sync", "background", "notifications", "hotkeys"],
  "hotkeys": [
    { "id": "toggle", "title": "开始/暂停", "key": "Ctrl+Alt+P" },
    { "id": "skip", "title": "跳过", "key": "Ctrl+Alt+O" }
  ]
}
```

```js
const { background, device } = await anypath.ready;
const doc = await anypath.sync.get(); // { value, revision, time, offline? }
const r = await anypath.sync.set(JSON.stringify(next), doc.revision);
anypath.sync.onChange((doc) => {});
await anypath.notify({ id: "end", at: Date.now() + 25 * 60000, title: "专注结束", body: "休息 5 分钟" });
await anypath.notify.cancel("end");
anypath.onHotkey((action) => {});
```

- **`sync`**：账号内所有设备共用的一段字符串，保存在空间服务器上（空间在 `/workspace/info` 声明 `pluginData: true`，否则报「此空间不支持同步数据」）。最多 65,536 个代码单元，每个账号最多 64 个插件的数据，每分钟最多写入 120 次。数据按发布者与插件 ID 区分，插件之间互相读不到。写入须带上次读到的版本号（首次为 0），版本不一致时 `ok` 为 false 并给出当前内容，由插件合并后重试。`time` 是服务器时间，用于校准本机时钟。断网时 `get` 返回上次读到的内容并带 `offline: true`，`set` 失败。其他设备、本机的其他实例修改或清除后触发 `onChange`。卸载插件不删除同步数据，插件详情提供「清除同步数据」；注销账号时删除。服务端接口为 `GET`、`PUT`、`DELETE /api/plugin-data/{发布者指纹前 32 位}.{插件 ID}`。
- **`secret`**：1.0.13 起，网页插件和官方原生插件都可以申请，浏览器中拒绝。请客户端加密，插件拿不到任何密钥，取舍见 [0014](decisions/0014-sync-key.md)。`secret.get()`、`secret.set(文字)` 在本机加密保存，断网可用；卸载插件和退出登录时删除。`secret.setup()` 确保本机有账号的同步密钥（所有插件共用一个），需要时由客户端请用户新建或输入。`secret.seal(文字)` 的结果交给 `sync.set`；`secret.open(密文)` 返回 `{ text, current }`，打不开时为 `null`，`current` 为 false 时应重新加密后写回。`secret.backup(文字)` 和 `secret.restore()` 用用户输入的密码导出和恢复文件。清单应声明 `engines: { "anypath": ">=1.0.13" }`。
- **`background`**：仅电脑客户端。空间打开、插件已启用且已授权时，宿主在主窗口中运行插件的一个隐藏实例，主窗口隐藏到托盘时继续运行；`ready` 中 `background` 为 true，打开插件页面时页面是另一个实例（`background` 为 false）。后台实例不能请求剪贴板、选择文件等需要确认的能力，也不能播放媒体。文档加载时出错会停止，插件详情显示原因，1 分钟后重试一次。切换空间、停用、卸载或收回权限时停止。Android 和浏览器不运行后台实例。
- **`notifications`**：仅电脑客户端。`notify` 立即显示系统通知，或用 `at`（本机时间的毫秒数）预约 24 小时内的通知；通知标题固定为插件名称，`title`（最多 64 个字符）和 `body`（最多 256 个字符）在正文中。`id` 相同的预约相互替换，省略时为 `default`；每个插件最多 16 个未到期的预约。预约只保存在客户端内存中，到点由客户端原生层显示，不依赖插件实例当时是否运行；退出客户端、切换空间、停用、卸载或收回权限时取消。电脑睡眠期间错过、但晚到不足 1 小时的通知在唤醒后补发。Android 和浏览器上调用报「系统通知只在电脑上可用」。点击通知打开插件页面待各平台验证后提供。
- **`hotkeys`**：须同时声明 `background` 和清单字段 `hotkeys`（1 至 8 个动作，`id` 符合 `^[a-z][a-z0-9-]{0,31}$`，`title` 最多 24 个字符）。按键写作 `Ctrl+Alt+P`：修饰键为 `Ctrl`、`Alt`、`Shift`、`Mod`（macOS 为 Command，其他平台为 Ctrl），必须含 `Ctrl`、`Alt` 或 `Mod` 之一，键为 A–Z、0–9 或 F1–F12。安装确认框按平台显示按键（macOS 为 `⌃⌥P` 这样的符号）。用户可以在插件详情里改键、恢复默认或停用单个动作，设置只保存在本机。按键被系统、其他程序、按键重映射或本空间的其他插件占用时该动作不注册，详情显示「已被占用」。按下时只有该插件的后台实例收到动作 `id`，插件拿不到按键内容。Windows、macOS、Linux（X11）可用；Wayland、Android 和浏览器不注册。升级时新增的动作需要用户重新确认。
- **在插件页里改键**：网页和原生插件的页面可以用 `anypath.hotkeys.list()` 读取本插件各动作当前的按键（`{id, title, key, custom, state}`，`key` 是显示用文字，停用时为 null，`custom` 表示用户改过）。1.0.13-beta.6 起，用 `record(动作 id, problem)` 等用户按下新按键，用 `disable(动作 id)` 停用，用 `reset(动作 id)` 恢复默认或重新启用，取代原来打开窗口的 `edit`，都返回最新的按键。录入时由 AnyPath 接收并保存按键，页面收不到；按 Esc、点击别处或切换窗口即取消，组合不合要求时用 `problem` 告知原因并继续等待。插件不能指定按键，读不到其他插件的按键；只在用户正在使用插件页面时接受修改，后台实例、Android 和浏览器上拒绝。
- **`device`**：本机为当前空间中本插件生成的随机标识（128 位，Base64URL），同一设备上的页面和后台实例相同，不同插件、空间、设备互不相同，卸载插件后不变，退出账号时随空间数据清除。可用来记录「哪台设备做的操作」，与账号的设备 ID 无关。

### 设备服务权限

网页视图声明 `permissions: ["services"]` 和 `services: ["files"]` 后，可以访问同账号设备上的同名服务；两者须同时出现，服务名规则为 `^[a-z][a-z0-9-]{1,31}$`，`info` 保留。升级时新增服务视为新增权限，需要重新确认。

```js
const info = await anypath.ready; // { platform: windows|macos|linux|android|web, mesh, background, device }
const devices = await anypath.devices(); // [{ id, name, platform, online, self, services, route }]
const res = await anypath.call(id, "files", "v1/资料/", { method: "GET" });
await anypath.save(id, "files", "v1/资料/大文件.zip", "大文件.zip", ({ received, total }) => {});
await anypath.play(id, "files", "v1/视频/电影.mp4", "电影.mp4");
```

- `call` 返回 `{ status, headers, body }`，`body` 为 ArrayBuffer。请求体可用字符串、ArrayBuffer 或 Blob，最多 64 MiB；只转发 Range、Content-Type、If-Match、If-None-Match 请求头；响应超过 32 MiB 时拒绝。大文件用 `save`，由宿主流式写入：桌面存到用户选择的位置，Android 存入系统「下载」文件夹（Android 10 及以上，重名时系统自动改名），浏览器交给浏览器下载，内容不经过插件。插件拿不到代理令牌、会话或设备凭据。
- 桌面与 Android 经本机代理选路，浏览器经空间服务器转发。空间未声明 `mesh` 时 `devices` 返回空列表，`call` 报「此空间未启用设备组网」。
- 只能访问清单声明的服务；未声明的服务直接拒绝，不发出请求。
- `play` 由宿主在自己的页面打开播放器并立即返回 null，权限检查与 `call` 相同，插件拿不到播放地址。播放器先确认文件可读，再按类型用 audio 或 video 播放。桌面端和 Android 由外壳为这个文件签发一个 12 小时内有效、只能读取的地址，不带代理令牌，客户端重启后失效；浏览器经空间服务器、凭会话 cookie 播放。内置播放器不支持的格式提示「无法在 AnyPath 内播放」。桌面端还列出本机装有的 IINA、VLC、mpv、PotPlayer、MPC-HC、MPC-BE 等播放器，并可复制播放地址；浏览器提供下载。

### API 1 原生插件

原生插件声明 `view: "native"`，在网页视图之外附带各平台程序，由设备程序 `anypath-agent` 运行，能读写本机文件、提供设备服务。原生程序拥有当前用户的全部权限，因此只接受 AnyPath 官方发布者签名，安装确认框会说明这一点；其他发布者的原生包在客户端和 `anypath-agent` 都会被拒绝。取舍见 [0011](decisions/0011-plugin-boundary.md)。

| 字段 | 要求 |
| --- | --- |
| `programs` | 键为 `windows-x64`、`macos-arm64`、`macos-x64`、`linux-x64`、`linux-arm64`，值为 `{url, size, sha256}`；`url` 必须以 `https://releases.anypath.org/plugins/` 开头 |
| `services` | 可选，本插件提供的设备服务名；与已安装插件重名时拒绝安装 |
| `permissions` | 可为 `storage`、`services`、`hotkeys` 和 `notifications`（后两项 1.0.11 起）。`services` 让界面调用其他设备上的同名服务，授权与网页插件相同。1.0.10-beta.29 起，界面调用本机上自己的程序不需要此权限，此时 `devices` 只返回本机 |
| `platforms` | 可选。声明后，所列平台没有本机程序时也能安装，只运行界面（1.0.10-beta.26 起） |
| `replaces` | 可选，由本插件取代的同一发布者插件标识（最多 4 个，1.0.10-beta.26 起） |
| `network` | 可选，`true` 表示程序会访问互联网；用户可为它单独选择代理（1.0.10-beta.27 起） |
| `hotkeys` | 可选，全局快捷键，格式与网页视图相同，须同时声明 `hotkeys` 权限，不需要 `background`（1.0.11 起） |
| `html` | 界面，规则同网页视图 |

- **运行**。桌面客户端启动即拉起设备程序宿主，按当前空间启停已启用的原生插件；切换空间时停止旧空间的插件。程序下载时连接中断会从已收到的位置续传，下载失败按 1 秒到 60 秒的间隔自动重试，插件页显示「正在下载」和原因；下载后核对字节数与 SHA-256，不符时不保存也不重试。桌面客户端启用应用内代理时经该代理下载。程序以环境变量 `ANYPATH_DATA`（本插件在本空间的私有目录）、`ANYPATH_LISTEN=127.0.0.1:0`（程序在标准输出第一行回报实际地址）、`ANYPATH_TOKEN`（每次请求的 `X-AnyPath-Token` 头）启动。异常退出后按 1 秒到 60 秒退避重启，10 分钟内连续失败 5 次停止，插件页显示错误。
- **路由**。宿主只把 `/svc/<服务名>/…` 转给插件，路径须为规范形式，`..`、`//` 和编码后的同类路径一律拒绝。`/local/…` 是插件的本机接口，只有本插件界面经 `anypath.local(path, { method, body })` 能访问，其他设备访问不到。界面另可用 `anypath.pickDirectory()` 让用户选择目录。`anypath.ready` 返回的 `local` 表示本机是否运行着本插件的程序；为假时这两个接口返回错误。
- **快捷键**。按键的确认、改键、停用和占用提示与网页视图相同。按下时宿主向本机程序发送 `POST /local/hotkey`，内容为 `{"action": "<动作 id>"}`；程序还没就绪时提示一次，不排队补发。插件没有启用、没有授权或已切换空间时不触发。
- **通知**。声明 `notifications` 权限的程序在标准输出上每写一行 `{"notify": {"id": "…", "title": "…", "body": "…"}}`，桌面客户端就显示一条系统通知，主窗口隐藏时也一样。通知标题固定为插件名称；`id` 最多 64 字节，`title`、`body` 的长度限制与网页视图相同；每个插件每分钟最多 10 条，多余的丢弃，不能预约。用户收回权限后立即不再显示，程序不重启。1.0.12 起可另附 `"en": {"title": "…", "body": "…"}`，客户端用英文界面时显示它：程序不知道界面语言，两种都要给。第一行仍是程序的地址，其他输出忽略；用 `anypath-agent run` 运行时不显示通知。
- **本机请求**。界面的 `anypath.local` 请求并行到达程序，一个请求未返回不影响其他请求；程序两分钟内没有回应时请求失败。1.0.12 起每个请求带有 `Accept-Language`（`zh` 或 `en`，即界面语言），程序可按它决定自己写下的文字；答给界面的文字可以照旧用中文，由界面翻译。
- **访问其他设备**。设备程序另给程序两个环境变量：`ANYPATH_PEERS`（本机出站入口，如 `http://127.0.0.1:<端口>`）和 `ANYPATH_PEERS_TOKEN`（本次运行专用的凭据，放在请求头 `X-AnyPath-Token`）。程序请求 `{ANYPATH_PEERS}/d/<设备>/<服务名>/<路径>` 即可调用账号内其他设备上的服务，响应头 `X-AnyPath-Route` 说明连接方式。只能调用清单 `services` 中声明的服务；未声明的服务返回 403，凭据无效返回 401，空间未启用设备组网或本机设备未运行时返回 503。凭据在程序停止或重启后作废。`plugin exec` 运行的命令行没有这两个变量。
- **替换**。1.0.10-beta.26 起，安装声明了 `replaces` 的插件后，本空间中同一发布者的被替换插件被移除但不删数据；设备程序先停被替换插件，再启动新插件，新插件的私有目录不存在时接管被替换插件的目录。插件中心「发现」不再列出已被可安装插件替换的插件，已安装的被替换插件提示改装新插件。`anypath-agent plugin install` 同样处理。
- **代理**。声明了 `network: true` 的插件在详情里有「网络」选项：跟随 AnyPath（默认）、走代理、直连，按空间保存在本机，升级后保留，改动只重启该插件。宿主用标准环境变量 `HTTP_PROXY`、`HTTPS_PROXY`、`NO_PROXY`（大小写各一份，回环地址不走代理）把结果交给程序，Go 默认 HTTP 客户端等会自动识别；程序可让部分请求（如大文件下载）不用代理。选「直连」时清除继承的代理变量；「跟随」而 AnyPath 未用代理时环境保持原样。选了「走代理」但没有地址时插件不启动，也不会改为直连。宿主不拦截流量，代理靠程序遵守。只支持无需认证的 HTTP 代理。
- **服务器**。无界面设备用 `anypath-agent plugin install [-y] 标识|签名包文件`、`plugin list`、`plugin remove [-purge] 标识`；`plugin exec 标识 参数…` 运行插件自带的命令行（如「文件」的 `share add --rw 名称 /路径`）。命令行程序另有环境变量 `ANYPATH_LANGUAGE`（`zh` 或 `en`，1.0.12 起），按它决定输出的语言。`plugin network 标识 follow|direct|http://主机:端口` 为联网的插件选择代理，`follow` 沿用 `anypath-agent run` 自身的环境。`anypath-agent run` 运行时会跟随安装列表变化。`plugin update [-y] [标识…]` 把已安装插件更新到插件市场中同一签名发布者、本机可运行的最高版本，旧版本程序随之删除；新版本改了名称、增加权限、改为需要联网或增加服务时逐个询问（`-y` 全部接受）。`plugin auto on|off` 开关自动更新（默认关闭，存于设备数据目录 `plugins/settings.json`，`plugin list` 末尾显示状态）：开启后 `anypath-agent run` 启动 1 分钟后检查一次、之后每 6 小时检查，只自动更新无需确认的插件，需要确认的记入日志。
- **不支持的平台**。Android 和浏览器不运行原生插件程序。未声明 `platforms` 的原生插件在这些平台和缺少本机目标的电脑上显示「不支持本机」；声明了的只安装界面，插件中心标为「网页」，安装提示不出现读写本机文件的警告。

官方「文件」（`org.anypath.business.files`）在插件仓库维护。2.0.0 起由原「文件管理」（网页插件）和「文件服务」（原生插件 `org.anypath.business.fileservice`）合并而成：在电脑上发布 `files` 服务，左侧「本机」下的「我共享的」设置共享目录，「同步到本机」管理同步任务（只读或读写；读写共享的删除和覆盖直接生效、无法找回，同步时对方删除的文件本机也直接删除）；所有平台都能浏览、下载其他设备的共享，电脑和浏览器还能上传和管理。从两个旧插件升级时，原有共享由新插件接管。2.3.0 起没有回收站，早期版本留在共享和同步文件夹中的 `.anypath-trash` 会被删除。服务器用 `anypath-agent plugin install org.anypath.business.files` 安装，`plugin exec org.anypath.business.files share add --rw 名称 /路径` 添加共享。从更早版本升级时，原「本机共享目录」会自动导入为只读共享。

官方「网盘」（`org.anypath.business.drives`，需要 1.0.10-beta.27 及以上）在插件仓库维护。程序内置 rclone 库，只编入 PikPak、S3、SMB、WebDAV。在电脑的「本机网盘」添加账号，验证通过才保存，默认只读；可浏览、预览、下载，改为读写后还可上传、改名、删除。1.2.0 起网盘只在添加它的电脑上使用：其他设备、手机和浏览器都看不到，程序对没有本机钥匙的服务请求一律回答不存在。账号加密保存在这台电脑上，密钥在 Windows 凭据管理器或 macOS 钥匙串，Linux 为插件数据目录中仅本人可读写的文件；不读写用户自己的 rclone 配置。删除 PikPak 的文件会进入它的回收站，其他类型直接删除。插件走代理时可为单个网盘选「不走代理」，SMB 始终直连。上传先在电脑上暂存，需要与文件等大的空闲空间。服务器用 `plugin exec org.anypath.business.drives add [--rw] [--direct] 名称 类型 [选项=值…]` 添加，密码按提示输入。

「网盘」1.1.0 起可在「本机网盘」设置自动下载：选网盘目录和本地文件夹，默认每 15 分钟检查一次，电脑关机或睡眠错过的会补查。「只下载新文件」时每个文件只下载一次，网盘上的修改、删除和本地的删除都不再处理；「与网盘保持一致」时网盘的修改和删除会同步到本地，被替换和删除的本地文件无法找回（1.4.0 起没有本地回收站，早期留下的 `.anypath-trash` 在启动时删除）。两种方式都不改动网盘。未完成的文件放在该文件夹的 `.anypath-download`，中断后续传，核对后才出现正式文件名。任务随空间切换启停，只能在本机设置。服务器用 `plugin exec org.anypath.business.drives download add [--mirror] [--later] [--every=分钟] 名称[:目录] 本地文件夹`，`downloads` 查看，`download remove 编号` 移除。

官方「代理启动」（`org.anypath.business.launcher`）在插件仓库维护，只支持 Windows 和 macOS。添加本机应用或「终端」后，点「启动」让它经 HTTP 代理打开：Electron、Chromium 内核的应用加启动参数 `--proxy-server`，同时设置 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`，两种方式可按应用开关；不改系统代理。应用已在运行且没有走当前代理时先询问，同意后退出并重新打开。可为每个应用创建桌面快捷方式（Windows 为 `.lnk`，macOS 为一个小 `.app`），快捷方式在 AnyPath 没有运行时也能用，并使用当时的代理地址。地址在插件里填写；不填则沿用 AnyPath 自身使用的代理，没有地址时不启动。不认启动参数也不认环境变量的应用、Windows 应用商店应用、SOCKS 和需要认证的代理不支持；Discord 语音等 UDP 流量不经 HTTP 代理。卸载插件后桌面上已创建的快捷方式失效，需手动删除。

官方「截图」（`org.anypath.business.screenshot`，需要 1.0.11 及以上）在插件仓库维护，支持 Windows x64 和 macOS。默认 `Ctrl+Alt+A` 截取区域或窗口，`Ctrl+Alt+S` 截取长内容，macOS 为 ⌃⌥A、⌃⌥S。选区后可以用矩形、箭头、画笔、文字、马赛克等标注，再复制或保存。长截图由用户自己滚动，程序把画面接成一张，最高 30,000 像素；滚得太快或画面变化太大时提示往回滚，不会猜测拼接。图片只在本机内存和用户选的目录里。macOS 需要在系统设置里允许录屏。

## 插件版本与兼容性

AnyPath 1.0.7 将基础插件与组合页面统一到 `apiVersion: 1`。客户端版本、API 和插件版本分别维护。旧页面先验签，再转换为 API 1 视图，签名原文保留。新清单使用 API 1。没有平台声明的普通插件默认跨平台，系统能力仍由宿主限制。Windows 快捷键只在本机插件通过校验后恢复。

### 用户操作

- 每个空间默认连接官方目录（官方空间 1.0.10-beta.10 起，自建空间 1.0.10-beta.12 起），进入空间时、打开插件中心时（距上次检查不到 1 分钟则跳过）和每 6 小时检查一次。可在「插件设置 → 插件来源」读取自己的 HTTPS 目录，成功后记住地址。任一空间点「恢复内置市场」即停止联网检查，重启后保持关闭。请求不发送 Cookie、空间地址和已安装清单。避免在地址中携带密钥。
- 插件中心分「已安装」和「发现」两个视图（1.0.10-beta.24 起）。已安装的插件以卡片显示短简介和启用开关，1.0.14 起分为「需要处理」「使用中」「已停用」三组，正常运行的插件不标状态，类型、平台和版本在详情中；目录中有新版本时卡片提供「更新」，列表上方汇总数量，可一次更新全部已授权插件。新版本按签名发布者和 ID 选择当前客户端支持的最高版本。「发现」列出目录中的插件，已安装的只标注不重复提供升级。点击插件打开详情，查看权限（可收回或重新授权）、版本记录和变更说明、标识、适用平台和 SHA-256，并在此停用或卸载。「检查更新」按钮和检查结果在「已安装 / 发现」一行的右侧。自动更新、「显示其他平台的插件」（可查看不兼容的原因）和插件来源收在搜索框旁的「插件设置」，在线检查关闭时可在其中重新启用。自动更新默认关闭。名称、视图改变或要求未授权权限时需逐个确认。
- 同类视图保留插件数据。改用其他视图时从空值开始，旧数据清除，安装前会提示（网页视图与原生插件互换时保留）。只保留当前版本的签名包。
- Windows 内置更新安装前会检查各空间已启用的插件。预测基于目标版本、当前宿主能力和已加载目录，其他来源的空间使用内置目录。只有确认后才暂存可安全更新的包，目标版本首次打开对应空间时再次验签。无法兼容的插件自动暂停，保留数据和启用意愿。客户端或插件重新兼容后恢复。外部安装程序不经过应用内预检。
- 当前包校验失败时单独隔离并在下次加载重试。插件渲染失败时显示提示，可更新或停用，其他插件和导航不受影响，数据保留。整个存储不可解析时暂停写入。卸载插件会删除该插件数据。

### 开发者自测

以下字段均可选。系统取值为 web、windows、macos、linux、android。架构支持 x64 和 arm64。浏览器无法确认 CPU 架构，指定架构的包不会在浏览器运行。版本范围支持一至两个以空格分隔的三段数字比较条件，可用 =、>、>=、<、<=。同一 ID 必须使用相同签名密钥，发布时递增 version。更新声明之前先在最低和最高受支持的客户端测试。

```json
{
  "platforms": ["android", "windows"],
  "architectures": ["arm64"],
  "engines": { "anypath": ">=1.0.7 <3.0.0" },
  "changelog": "优化窄屏导航"
}
```

在主仓库运行 `node --experimental-strip-types packages/sdk-js/compat.mjs examples/plugins/reader.json 1.0.7 android arm64`。省略最后两个参数可打印平台矩阵。注册表工具接受同一插件的不同版本，重复版本和发布者变化会被拒绝。计划废弃接口时，应提前至少一个客户端大版本通知开发者，并提供迁移指南。

## 选择更新源

在客户端本地主窗口打开「设置 → 软件更新」。选择来源后点击「保存来源并重启」。重启前请先完成下载。Android 无法自行重启，保存后重新打开 AnyPath 生效。工作空间、邀请链接和插件均不能自动切换软件来源。

- **官方更新** 默认使用当前发行包内置的更新地址和公钥，启动检查、实时推送和每 30 分钟补查均使用该来源。恢复官方更新无需连接之前的服务器。
- **测试版** 使用同一官方地址和公钥，从 `/updates/windows-beta/` 中本平台的清单检查，订阅本平台的 `/ws/releases/beta/<条目>`。测试渠道只提供测试版，不会收到正式版。切回官方更新不会降级，同号正式版高于测试版，可以正常升级。
- **自托管** 填写 HTTPS 根地址，如 `https://updates.example.org`，支持非默认端口。可以手动填入上次使用的空间地址。只有部署了更新文件的服务器才能作为更新源。粘贴发行者提供的 Tauri `.pub` 文件内容，通过独立可信渠道核对公钥后勾选信任。切勿填写私钥或设备密钥。
- **禁用更新** 停止版本订阅、检查、下载和安装。可从可信的发行渠道手动下载安装包。工作空间的连接不受此设置控制。

自定义更新来源要求同一 HTTPS 来源下有 `/updates/windows/latest.json`，推送地址为 `/ws/releases`。官方来源 1.0.10-beta.5 起改为每个平台一份清单 `<条目>.json` 和推送 `/ws/releases/<条目>`，各平台可单独发布，见[发行规范](releasing.md)；自定义来源不受影响。目录名沿用早期版本，清单为每个平台列出一个条目，安装包与清单位于同一目录，文件名见[发行规范](releasing.md)。例如 Windows x64 为 `AnyPath_<版本>_x64-setup.exe`，Apple Silicon 为 `AnyPath-<版本>-macOS-arm64.app.tar.gz`。缺少本机条目时检查失败。Windows 与 macOS 使用 HTTP 代理时，版本订阅隧道连接所选来源的主机和端口；其他平台直连。清单和安装包不跟随重定向。

各平台的安装方式不同。Windows 运行 NSIS 安装程序。macOS 替换应用后重启，应用所在目录不可写时由系统请求管理员授权。macOS 客户端从 1.0.13-beta.4 起用自签名证书，更新后保留系统权限；从更早的版本更新过来要重新授权一次。Linux AppImage 原地替换文件后重启。DEB 安装只提示新版本，需从官网下载。Android 首次安装更新需允许 AnyPath「安装未知应用」，并在系统界面确认。Android 不订阅推送，只在启动时和每 30 分钟检查。

镜像原版时同步原始安装包、原签名和对应版本，将清单中各平台的 `url` 改为镜像自身的完整安装包地址，客户端选「填入官方公钥」。自行构建的安装包需使用自己的签名公钥并保持同一应用标识。请在切换来源前确认可信发行者，签名密钥持有者可以为设备提供可执行程序。

保存自托管来源时会在 15 秒内检查清单、下载地址和签名密钥标识。检查失败保留原设置。密钥标识仅用于发现配置错误，安装前仍须通过完整签名和版本验证。配置保存在应用本地数据目录的 `update-source.json`，损坏时暂停更新，可从设置恢复。为防止误装，重启切换时会丢弃旧来源未安装的包。

## 验证和发行

```bash
(cd web && pnpm exec playwright install chromium)
pnpm run check
pnpm run platform:test
cargo test --locked --manifest-path web/src-tauri/Cargo.toml -p anypath-update-source -p anypath-space
ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh
pnpm run review
```

冒烟测试启动临时服务和 Chromium，不需要 Docker 或数据库。review 使用 scripts/source-files.txt 白名单，输出 bin/review 下的 ZIP 与 SHA-256 校验文件。新增文件须审核后显式加入白名单。清单不包含 Git 历史、构建缓存、下载文件、安装包或运行时配置。

官方仓库使用 releases.anypath.org 和官方验签公钥。自行发行请先运行 pnpm run review，解压 bin/review 中的 ZIP，进入解压后的根目录并运行 pnpm install --frozen-lockfile 和 pnpm --dir web install --frozen-lockfile。脱敏包的发布地址是占位域名，Windows 验签公钥留空。自托管 Web 和开发模式不需要更新密钥。Windows 发行者请在新的源码目录中创建自己的 Tauri 更新签名密钥，使用以下命令绑定域名与公钥。把示例域名换成自己控制的域名。步骤会修改当前副本的发行配置、代理隧道目标、更新通知、测试和 Nginx 示例。客户端连接其他实例时不会更换可信更新源。

```bash
mkdir -p "$HOME/.config/anypath"
(cd web && pnpm run tauri signer generate -w "$HOME/.config/anypath/anypath.key")
node scripts/configure-release.mjs updates.example.org "$HOME/.config/anypath/anypath.key.pub"
export TAURI_SIGNING_PRIVATE_KEY="$HOME/.config/anypath/anypath.key"
pnpm run windows:build
```

Windows 安装名为 AnyPath，程序名为 AnyPath.exe，应用 ID 为 org.anypath.app。测试版用户请先备份本地数据，记录快捷键和代理设置，退出并卸载测试版，再从官网下载正式版。重新连接原空间并使用原账号登录，本地设置需要重新配置。

设置 WINDOWS_MANIFEST 指向 latest.json，提供测试渠道时另设 WINDOWS_BETA_MANIFEST 指向 windows-beta/latest.json。Nginx 示例与 compose.nginx.yaml 已包含所需路径。请离线备份自己的签名密钥，后续构建沿用同一密钥。发布前核对更新域名和公钥。

发布脚本与应用更新签名仅供自行配置的发行渠道使用。评审阶段不要执行 windows:publish。首次部署、升级、卸载、断网、签名失败、权限撤销、下载中止及真实设备兼容性需要在发行前逐项确认。

## 按平台生成测试包

在仓库的 Actions 中手动运行 Client packages，选择 all、macOS、Linux 或单一目标。工作流使用仓库当前版本号，上传构建产物并保留 7 天。仓库公开后，登录 GitHub 的任何人都能下载这些未正式发行的产物，不要把它们当作发行渠道。下载后先核对每个压缩包内的 SHA256SUMS.txt。构建不会修改正式下载页、版本标签和更新清单。

- macOS 分别提供 Intel 和 Apple Silicon 的 DMG。安装时将 AnyPath 拖入 Applications。当前采用自签名证书，未做 Apple Developer ID 签名和公证，系统可能限制启动。
- Linux 每种架构提供 DEB 和 AppImage。Debian 系发行版可用 `sudo apt install ./包名.deb` 安装并解析依赖。AppImage 下载后需添加执行权限，部分环境需要 FUSE。AppImage 可在应用内更新，DEB 需手动升级。
- Windows ARM64 提供原生 NSIS 安装程序，含 ARM64 设备程序，可在应用内更新。两种架构共用应用标识，选择与设备匹配的一种安装。
- macOS 构建另生成 `.app.tar.gz` 应用内更新包，由发行机签名后发布到更新目录。
- Android 只构建 ARM64 发布版。CI 归档内是未签名 APK，不能直接安装。安装时请使用签名后的 APK。手机通过 HTTPS 连接空间。

### Android 签名与复核

维护者在签名机安装 Android SDK Build Tools，设置 APKSIGNER 为 apksigner 路径，ANYPATH_ANDROID_KEYSTORE 为 PKCS12 文件路径，ANYPATH_ANDROID_PASSWORD_FILE 为密码文件路径。默认别名为 anypath，可用 ANYPATH_ANDROID_ALIAS 指定。密钥与密码保存在仓库外，限制访问并单独备份。后续升级应保持应用标识和签名密钥不变，并提高版本号。

在项目根目录运行 `bash scripts/sign-android.sh 未签名APK路径 本地输出目录`。保留未签名文件旁的校验清单。核对输出证书指纹，确认后只分发签名包。将该 APK 和另外七个桌面文件放在同一目录，运行 `python3 scripts/check-client-packages.py 本地输出目录 版本号` 生成总校验清单。文件检查不代替真机安装和升级测试。

1.0.6 测试包已核对八份文件的校验值和目标架构。Linux x64 的 DEB 和 AppImage 在隔离的 Ubuntu 24.04 虚拟桌面通过了断网启动和窗口恢复验证。Android 签名已通过 APK v2 和 v3 校验。各平台尚未完成真机安装和升级测试。

### 统一发行流程

详见[客户端打包与发布规范](releasing.md)。其中列出六个 Actions 构建目标、Windows x64 签名机、Android 正式签名、官网与 GitHub Release 的分步验收。构建标签 `build-vX.Y.Z` 只触发打包，正式标签 `vX.Y.Z` 在官网上线并通过校验后使用。
