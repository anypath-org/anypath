# AnyPath 使用指南

Windows 版可直接从本地空间启动。部署服务与分发客户端是两个独立步骤，自托管空间无需自行发布客户端。

## 从零运行

准备 Go 1.26、Node.js 22.18 或更高版本、Python 3、Bash、curl、OpenSSL 和 rclone。首次安装依赖需要网络。运行如下命令后浏览器访问 http://127.0.0.1:8080/?local=1 可试用本地工具，访问根路径则可用终端提供的临时账号测试模拟下载。

```bash
npm ci
npm --prefix web ci
ANYPATH_SQLITE=1 npm run dev
```

开发实例使用临时数据库和隔离目录，退出后清除。个人长期使用可构建 Web 和服务，配置独立的管理员、设备和写入凭据后设置 SQLITE_PATH 指向受保护的持久文件，留空 DATABASE_URL。默认监听回环地址，外部访问使用 HTTPS 反代。生产不设置 LOCAL_HTTP。PostgreSQL 模式使用原有表，不执行自动数据库迁移。切换后端前先备份。

## 第一次连接

1. 先部署兼容的服务端。1.0.1 原生客户端只需 API。为浏览器和旧版客户端保留默认完整镜像。仅服务于 1.0.1 原生客户端时可用 `docker build --target api -t anypath-api .` 构建不带页面的镜像。在反向代理中保留原始 Host 及端口，转发公开的 `GET /workspace/info`、受保护的 `/api/` 和 `/ws/`。旧服务缺少识别接口时，仍可在浏览器直接访问旧站点。
2. 打开客户端，在本地首页输入自己的 HTTPS 根地址和可选名称。浏览器从登录页进入本地空间，也可访问 `/?local=1`。官方包默认留空。发行者可以在构建前设置 VITE_SERVER_URL 预填地址，配置更新域名不会替用户选择工作空间。
3. 已连接的用户可以在设置里分享空间，也可以在本地列表中点击分享。接收方可以打开 `anypath://join` 邀请链接，或在「扫码加入」中使用相机、选择二维码图片或粘贴链接。二维码在本机生成和解析，只携带名称和地址。核对域名再连接，并使用目标空间的账号登录。打开邀请不会自动连接或开启设备。
4. 最多保存 32 个空间。可重命名、打开或移除，改变地址需另加空间。移除清除本机入口及原生客户端保存的对应会话。浏览器会话独立，需单独退出。不同服务请使用独立域名和密钥，同一主机的不同端口共享浏览器 Cookie 范围，端口单独命名只防止会话互相覆盖。
5. 原生客户端默认恢复上次成功连接的空间，可在列表下关闭。浏览器主动进入本地模式时始终留在本地。探测不携带登录信息，6 秒超时后保留本地工具和重试入口。断网期间无法使用远程数据及下载服务。

## Windows 自动配对

编辑可信空间，勾选「登录后自动配对此电脑」并连接。已有有效登录时直接配对，否则在 5 分钟内完成管理员登录。空间管理员可读取专用下载目录。启用 PikPak 后还可浏览网盘并发起下载。请先在本机安装 rclone 并配置网盘账号。1.0.4 起，自动配对和手动启动都会读取「PikPak → 设置」中为该服务地址保存的下载规则。

Windows 在已授权的空间登录成功后启动内置设备，原生层向配对接口发送临时凭据的摘要。服务端配对授权保存在内存中，随对应登录退出或到期而失效。切换空间或返回本地会停止该空间自动启动的设备，进行中的下载可能中断，取消勾选并保存可停止下次自动配对。超时、重新登录或服务器重启后请返回本地并重新打开空间。每台电脑同时运行一个内置设备，手动启动的设备需在本地「我的设备」停止。

## 使用体验

- 桌面客户端会在本机记住主窗口的位置、大小和最大化状态，所有空间共用。最小化后退出，下次打开仍会显示窗口。断开外接屏后，窗口会移回可用屏幕。部分 Linux 窗口管理器（如 Wayland 环境）可能由系统决定窗口位置。

- 浏览器登录页提供本地空间入口。浏览器需先加载网页，原生客户端内置资源，可在断网时冷启动。插件配置和笔记按来源及本地、远程模式区分，使用浏览器本地存储，清理站点数据会删除这些信息。不要把密钥写入笔记。
- 1.0.3 起，首页、我的设备和插件中心位于侧栏上方，设置固定在底部。分隔线下显示当前空间已启用且适用于本平台的插件。插件多时可在该区域滚动。Windows 使用键盘图标打开按键重映射。
- 桌面直接拖动图标，窄屏展开导航后拖动右侧手柄，也可聚焦插件按钮后按 Alt + ↑ 或 Alt + ↓。顺序保存在本设备的当前空间，停用后再启用可恢复原位置。卸载再安装则排到末尾。
- 1.0.1 原生应用从本地加载完整界面。使用标题栏「切换空间」返回本地，再选择其他服务器。工作空间的数据和插件存储按 HTTPS 来源分开。Windows 通过当前用户的凭据管理器保存会话，其他平台在进程内保留会话。退出登录后重新连接需要验证身份。
- 1.0.0 升级前请备份旧远程页面内的插件数据。旧网页的登录会话和浏览器本地插件数据不会自动迁移。服务端记录、账号与设备下载目录沿用原配置。
- 原生层按会话提供仅限本机的随机媒体地址，按需转发文件流和 Range 请求。切换或退出会关闭旧地址。
- 1.0.4 起，在「我的设备」设置设备显示名称并管理连接。自动配对的空间可选择「关闭自动配对」，确认后立即断开设备，可能中断任务。手动启动的设备在本地空间停止。
- 在 Windows 客户端「PikPak → 设置」填写目标服务地址和已有的 rclone 远端名称，默认 pikpak。其他账号使用 2 至 64 位英文、数字、下划线或短横线，首字符为英文或数字，需要 rclone 支持通过 listremotes --type pikpak --exact 列出该账号。只在 rclone 配置密码。保存子目录留空沿用原路径。开启自动下载后，填写网盘相对目录，例如 视频/收藏。首次启用会检查现有文件，以后每五分钟扫描。旧版只在进程内生效的自动下载目录需重新填写。
- 本机设置按服务来源隔离。手动启动受本地空间的插件开关控制，自动配对受所在空间控制。停用、撤销或卸载 PikPak 后，内置设备停止网盘扫描和新增下载。已入队任务继续使用原来源与目标，共享文件仍可访问。设备设置独立保留，重新启用后恢复。浏览器和其他未配对客户端只能查看状态，无法修改该电脑的设置。独立 Agent 继续使用环境变量。下载任务标签依赖已启用且获授权的下载任务插件。
- 如需手动接入，在本地「我的设备」输入服务地址及仅供设备使用的 AGENT_KEY 后启动。密钥通过子进程管道传递，不写入设置，重启需重新输入。下载位于应用数据目录的 downloads 下，按服务来源摘要分隔。启用 HTTP 代理时，设备连接沿用该代理。网盘访问沿用 rclone 配置。只向信任的服务授权，管理员可查看及下载设备目录内容。
- 后台进程启动不代表已连接，远程「我的设备」展示连接结果。每个空间当前只有一个活动下载设备，新连接接替旧连接。不要为同一空间同时运行内置和独立 Agent。需要退出应用后继续下载时选择独立部署。
- 桌面 Ctrl 或 Cmd 加 K 搜索可用页面。手机使用左上角菜单。PikPak、本地文件、下载任务、数据看板、文件同步和 Windows 按键重映射是随客户端内置的六个独立签名包，出现在插件中心的内置市场。1.0.10-beta.2 起新空间不再预装，侧栏只显示用户安装的插件；已保存插件配置的空间保持原样，1.0.2 之前的旧开关配置仍迁移为这六个包。插件按空间保存，卸载后可从内置市场重新安装。桌面本地空间管理远程入口，登录后在目标空间管理实际功能。
- 没有记录详情组件启用并获得授权时，使用会话探测接口，停止拉取记录。设备页仍接收设备状态。停用或卸载不会中断已发起的下载或独立安装的 Syncthing。按键映射作用于本机，停用、撤权或卸载会关闭当前全局映射，规则保留，恢复后需手动开启。
- Android、Mac 和 Linux 可通过 Web 使用同一空间。桌面原生构建在 web 目录运行 npm run tauri -- build，需目标系统的 Tauri 工具链。Android 在安装 Android SDK、NDK、JDK 和对应 Rust 目标后运行 npm run tauri -- android init 与 npm run tauri -- android build。移动端签名和商店分发由发行者管理。自建空间的内置下载设备和全局热键只有 Windows 提供；官方账号空间中各桌面平台的账号设备都可作为下载设备。Windows、macOS、Linux AppImage 和 Android 发行包支持应用内更新。

## 本机同步组件

桌面客户端的本地空间管理一份独立的 Syncthing。从插件市场安装文件同步时，确认安装即授权本机下载和启动；从旧版迁移的预装插件需点击「启用本机同步」。服务跟随本机插件，切换到远程空间仍然运行。远程空间的插件开关只影响指南。浏览器和移动端不启动进程。

宿主通过固定命令管理组件，插件包无权传入可执行文件、下载来源、管理地址或 API 密钥。每次启动校验程序 SHA-256，缺失、损坏或版本变化时从 GitHub 下载对应归档，校验后只提取固定程序并原子替换。版本跟随客户端内置目录，禁用 Syncthing 自行升级。支持 Windows、macOS 和 Linux 的 x64、ARM64。Windows 的应用 HTTP 代理也适用于组件下载，本机 API 直连。

维护者更新目录时，将官方发布包、sha256sum.txt.asc 和 release-key.gpg 放入隔离目录。使用 Python 3 与 sqv 运行 `python3 scripts/pin-syncthing.py 归档目录 v2.2.0`，核对发布者指纹和输出后更新 `web/src-tauri/plugin-runtime/syncthing.json`。运行 `cargo test --locked --manifest-path web/src-tauri/Cargo.toml -p anypath-plugin-runtime -- --include-ignored` 验证安装和临时设备传输。可用 ANYPATH_TEST_ARCHIVES 指定测试归档目录，此入口仅编译进测试。

## 多个独立空间

单空间保留现有环境变量。多空间模式下设置 WORKSPACES_FILE 指向只能由服务用户读取的 JSON 数组，反向代理保留 Host，逐个配置 TLS。每项包含 Host、SQLite、Username、PasswordHash、AdminKey、WriteKey、AgentKey，可选 AgentURL 仅填受信任的私网备用设备地址。每个空间使用单独的完整域名、独立 SQLite 文件和独立管理员。通过 scripts/password-hash.mjs 生成摘要，每种密钥至少 32 字节，不跨空间复用。文件模式不读取默认管理员或数据库配置。未知主机返回 404。版本通知由同一发行渠道提供。

每个空间提供独立登录、数据、写入令牌与设备连接。这一版没有同一空间的多成员角色、计费或跨账号共享。服务端配置文件不得放进静态目录或版本库。

## 官方账号空间

账号模式用于 `https://space.anypath.org`：开放注册，一个邮箱账号对应一个空间，客户端登录后才能使用。取舍见 [0008 官方账号空间](decisions/0008-official-accounts.md)。

服务端设置 `ACCOUNTS_DATABASE` 指向只能由服务用户读写的 SQLite 文件即进入账号模式。此时不得再设置 `WORKSPACES_FILE`、`ADMIN_*`、`WRITE_KEY`、`AGENT_KEY`、`AGENT_URL`、`SQLITE_PATH` 或 `DATABASE_URL`，否则拒绝启动。发信使用 SMTP：

| 变量 | 说明 |
| --- | --- |
| `SMTP_HOST` | 如 Cloudflare 的 `smtp.mx.cloudflare.net` |
| `SMTP_PORT` | `465`（隐式 TLS，默认）或 `587`（STARTTLS），不支持明文 |
| `SMTP_USERNAME` | Cloudflare 固定为 `api_token` |
| `SMTP_PASSWORD_FILE` | 存放密码或 API Token 的文件，权限 600；也可用 `SMTP_PASSWORD` |
| `MAIL_FROM` | 如 `AnyPath <noreply@anypath.org>` |
| `CLIENT_IP_HEADER` | 反向代理写入的客户端地址头，如 `X-Forwarded-For`；只在代理会覆盖该头时设置 |

验证码 10 分钟有效、最多试 5 次；同一邮箱 60 秒一封、每小时 5 封，同一 IP 每小时 20 封；登录失败按邮箱和 IP 限流。会话 30 天未使用失效。每个账号在设置页生成自己的 AI 写入密钥，没有共享的静态设备密钥。网盘与下载由账号的下载设备提供（见下文“下载设备”），没有在线的下载设备时返回 503。反向代理须对所有转发关闭缓冲（`proxy_buffering off`），与隐私政策中“文件不落盘”一致。

官方实例用 `compose.space.yaml` 单独部署：`docker compose -p anypath-space --env-file ~/.config/anypath/space.env -f compose.space.yaml up -d --build`，监听 `127.0.0.1:17843`，数据在命名卷 `anypath-space_accounts`。`space.anypath.org` 只做 DNS 解析、不走 Cloudflare 代理，文件内容只经本机转发。

客户端构建时设置 `VITE_ACCOUNTS_URL=https://space.anypath.org` 即为官方构建，`scripts/windows-build.sh` 和 `scripts/package-client.sh` 默认设置该值（审阅源码包中默认值为空）：启动后打开账号空间，未登录只显示登录、注册和找回密码，“使用自建服务器”进入原有空间管理。退出或换号时清除本机该账号的插件配置与数据。登录会话在 Windows 存入系统凭据库，在 macOS、Linux、Android 存入应用数据目录的 `sessions/`（仅本人可读写），重启后无需重新登录。未设置该变量的构建保持原有本地空间行为。用户协议与隐私政策源文件位于 `docs/legal/`。

### 设备组网

官方账号下的电脑、手机和服务器都是账号设备，可以只读访问彼此共享的目录。取舍见 [0009 设备组网](decisions/0009-device-mesh.md)。

- **加入**。客户端登录后由宿主向 `POST /api/devices` 取得设备凭据（`apd_` 开头，服务端只存摘要），凭据只写入应用数据目录，不经过页面。服务器运行 `anypath-agent login`，输入邮箱和密码；账号邮箱收到新设备提醒。每个账号最多 20 台设备。
- **共享**。默认不共享任何目录。桌面客户端在「我的设备 → 本机共享目录」添加，服务器用 `anypath-agent share add 名称 /绝对路径`、`share list`、`share remove 名称`。文件服务只读，支持 Range，拒绝越界路径和符号链接。Android 只访问其他设备，且只在前台运行。
- **常驻**。服务器先 `anypath-agent login`，再以同一用户运行 `anypath-agent run`，可用 [systemd 示例](../deploy/anypath-agent.service)。设备被移除后进程以退出码 3 结束，需要重新登录。`anypath-agent logout` 从账号移除本机并删除凭据。
- **选路**。宿主在 `127.0.0.1` 随机端口提供带令牌的代理：先经私有网络直连或自建中继，3 秒不通改经账号服务器转发（`/api/devices/{id}/svc/...`，Web 版也走这条）。转发按账号限速 `RELAY_RATE`（字节/秒，默认 262144），每月上限 `RELAY_MONTHLY`（字节，默认 20 GiB），超出返回 429。
- **移除**。「我的设备」可移除其他设备：立即断开，凭据失效，私有网络节点删除。客户端退出登录时移除本机。修改密码、重置密码、注销账号会移除全部设备。

### 下载设备

官方账号下，网盘列表、下载任务和已下载文件由一台账号设备提供，称为下载设备。1.0.10-beta.4 起它是账号设备的一项服务（`cloud`），不再需要 Windows 配对。

- **开启**。设备上须已安装 rclone 并配置 PikPak 远端，AnyPath 不接收网盘凭据。桌面客户端（Windows、macOS、Linux）启用 PikPak 插件后，本机设备即提供下载，远端名称、自动下载目录和保存子目录在「PikPak → 设置」中修改；停用或卸载插件即停止。服务器运行 `anypath-agent download enable [-remote 名称] [-auto 网盘目录] [-folder 保存子目录]`，`download disable` 停用，`download status` 查看，运行中的 `anypath-agent run` 几秒内生效。未安装 rclone 的设备不提供下载。Android 和 Web 版只使用其他设备的下载服务。
- **保存位置**。桌面客户端保存在应用数据目录的 `downloads/<服务地址摘要>`，与此前 Windows 内置设备相同，升级后已下载文件仍可见。服务器保存在设备目录的 `downloads`，可用环境变量 `DOWNLOAD_DIR` 指定绝对路径。
- **选择**。每个账号同一时间只有一台下载设备。「我的设备」中带「下载设备」标记的即当前设备，其他提供下载的设备可「设为下载设备」。未指定时取最早加入、在线且提供下载的设备。指定的设备离线时显示未连接，不会自动换用其他设备；移除该设备后恢复自动选择。非下载设备上的自动下载规则仍在本机生效。
- **路由**。`/api/state`、`/api/download`、`/api/refresh`、`/api/file` 地址不变，由账号服务器经下载设备的隧道转发，文件不落盘，不计入转发限速与月流量。发起下载和刷新只接受登录会话；私有网络对端和本机代理只能读取。
- **状态显示**。只有安装了需要下载设备的插件（PikPak、下载任务、本地文件等）时，顶栏才显示「下载设备 在线/未连接」。否则原生客户端显示本机的设备网络状态，Web 版不显示。
- **旧版本过渡**。服务器保留配对通道：账号没有在线下载设备时，已配对的 1.0.10-beta.3 及更早 Windows 客户端照常提供下载；有新设备提供下载后以新设备为准。新客户端在官方账号空间不再配对，自建空间的配对与独立 Agent 不变。

私有网络由同一 compose 中的 Headscale 0.29.8 提供，配置在 [deploy/headscale](../deploy/headscale/config.yaml)。每个账号对应一个 Headscale 用户，访问策略只允许同用户设备互通，设备服务另以 WhoIs 核对对端。只使用自建中继（`derp.urls` 为空）：新加坡中继内嵌在 Headscale，内地中继待备案后加入 `derp.paths`。客户端节点始终显式设置控制地址，不会连接 Tailscale 官方服务。

| 变量（space.env） | 说明 |
| --- | --- |
| `MESH_CONTROL_URL` | 控制与中继的公开地址，如 `https://mesh.anypath.org`，必须 https |
| `MESH_PUBLIC_IPV4` | 本机公网 IPv4，写入中继地图 |
| `MESH_API_KEY_FILE` | 主机上存放 Headscale API 密钥的文件。服务容器以 nobody（65534）运行，文件属组设为 65534、权限 640 |
| `RELAY_RATE`、`RELAY_MONTHLY` | 可选，见上 |

首次部署：

1. 为 `mesh.anypath.org` 添加只解析、不经 Cloudflare 代理的 A 记录，申请证书。Nginx 将该域名全部转发到 `127.0.0.1:17844`，开启 `Upgrade`、关闭缓冲，读写超时 1 小时（中继长连接）。
2. 防火墙放行 UDP 3478（STUN）。直连打洞不需要服务器开放其他端口。
3. `docker compose -p anypath-space --env-file ~/.config/anypath/space.env -f compose.space.yaml up -d headscale`，再执行 `docker compose -p anypath-space -f compose.space.yaml exec headscale headscale apikeys create --expiration 3650d` 并写入 `MESH_API_KEY_FILE`（`umask 077` 写入后 `chgrp 65534`、`chmod 640`；属组不对时服务启动即退出）。
4. 备份账号数据库后 `up -d --build`。服务端启动时读取密钥；未设置三项 `MESH_*` 时 `POST /api/mesh/join` 返回 503，设备只经账号服务器转发。

## 开发插件

### API 1 独立页面

参考 [工作简报](../examples/plugins/reader.json)。声明 `apiVersion: 1`、`view: "page"`、图标和 1 至 12 个有序组件。签名命令与 v1 相同。用自己的 ID 和密钥签名，将包导入远程空间。修改记录条数或增加组件后提高版本并重新签名，导入新包即可升级。新版组合页面请声明最低客户端 1.0.7。

| 组件 | 配置与权限 |
|---|---|
| text | title 和 body 为纯文本，无需权限 |
| records | records.read，limit 为 1 至 100，empty 为空状态提示 |
| files | source 选择 cloud、local 或 tasks，分别需要 cloud.read、local.read 或 tasks.read。提供 empty 和 actions，空数组代表只读 |
| shortcuts | 仅供固定发布者的 org.anypath.business.shortcuts 在 Windows 独立面板中使用，需要 shortcuts.manage。from 和 to 只预填编辑器，保存时仍需用户确认 |

files 的 refresh 仅适用 cloud，需要 cloud.refresh。download 适用于 cloud 和 tasks，需要 download.start。preview 与 save 均需 files.open，只操作设备上已存在的文件。records 和 files 可提供 metric 作为首页统计标题，记录与任务可设置 recent 为 1 至 8，控制首页摘要。权限必须与所有组件所需的权限并集完全一致。

组合页面默认显示侧栏入口。无需常驻图标的辅助页面可以声明 `"sidebar": false`，仍可通过快捷导航打开。该字段只决定入口显示，不增加后台执行能力，不改变权限和数据访问条件。按键重映射保留固定入口。旧版宿主不识别此字段，面向旧版发行时应省略。

声明式视图不执行脚本。独立脚本视图在受限解释器中运行。原生服务、账号和设备凭据由宿主管理。默认业务包快照位于 web/src/platform/business.json。业务签名公钥指纹独立于应用更新签名，保留命名空间 org.anypath.business。自建业务发行版需在首次构建前一并替换签名包和 sdk.ts 中的 businessPublisher。普通开发者使用自己的命名空间。

### SDK v1 基础视图

SDK v1 使用声明式视图。无需给第三方 JS 开放 WebView，也不加载任意原生库。示例见 examples/plugins，接口定义见 web/src/platform/sdk.ts。可复制示例并修改 id、name、description、version。id 为小写点分名称，版本为三段数字，apiVersion 固定为 1。客户端测试版 `X.Y.Z-beta.N` 按 `X.Y.Z` 判断插件版本要求。

| view | permissions | 运行行为 |
|---|---|---|
| records | records.summary | 只显示最近记录数，远程空间可用 |
| device | device.summary | 只显示连接与任务总数，远程空间可用 |

1.0.10-beta.2 之后的客户端不再支持 note、counter 和 calculator 视图。声明这些视图的包会被拒绝，已安装的此类插件加载时移入隔离区。需要本地存储或计算的插件请改用脚本视图。脚本视图可附带 Base64 编码的 WASM，唯一导出 run 接收两个 i32 并返回 i32，脚本通过 `anypath.calculate(a, b)` 调用。宿主只允许读取两个参数、加减乘和位运算，禁止内存、导入、循环及调用。权限与视图需要精确匹配，基础视图中的未知字段、脚本和不兼容 API 都会被拒绝。

在项目根目录生成作者专用签名密钥，用示例打包并生成静态注册表。不要把密钥放在项目目录中。以下命令拒绝覆盖已有文件。

```bash
umask 077
mkdir -p "$HOME/.config/anypath" bin
node packages/sdk-js/sign.mjs keygen "$HOME/.config/anypath/author.key"
node --experimental-strip-types packages/sdk-js/sign.mjs pack "$HOME/.config/anypath/author.key" examples/plugins/device.json bin/device.json
node --experimental-strip-types packages/sdk-js/index.mjs bin/registry.json bin/device.json
```

在插件中心选择导入插件，也可将 registry.json 放到 HTTPS 静态站点并允许相应的跨源 GET，在「切换注册表」输入地址。启用在线检查后按周期读取注册表，不携带 Cookie，不允许跳转，最多 1 MB 和 50 项。指纹应通过另一渠道与作者核对。包使用 P-256 ECDSA 和 SHA-256 签名，publisher 为 Base64 SPKI，payload 为 Base64 UTF-8 清单，signature 为 Base64 IEEE P1363 签名。内置示例是预签名快照，示例私钥不随包分发。发行者可重新签名并用 index.mjs 生成自己的 web/src/platform/catalog.json。

升级需使用相同 ID 和发布者、更高版本并重新确认。安装保留上一版本供回滚，回滚不自动恢复已撤销的权限。撤销保留本地数据，卸载清除当前插件及其数据。插件数据不上传或跨设备同步。社区包无法注册服务端代码、申请任意文件访问或执行外部进程。新增原生能力需提案、审查和重编译。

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
- `request(operation, value, callback)` 在按钮操作中请求一次能力。清单必须含对应权限名。取消返回 null。clipboard.read 读取文字，clipboard.write 复制 value 并返回 ok，file.pick 读取所选 UTF-8 文本，qr.scan 通过选图或拍摄返回二维码文字。除复制外，value 传空字符串。系统限制可能影响相机和剪贴板可用性。不要把密码、密钥交给插件。
- `calculate(a,b)` 仅在清单给出有效的受限 WASM 时可用。静态类型见 packages/sdk-js/anypath.d.ts。第三方不能注入原生代码、注册系统快捷键、调用任意系统命令或直接读取目录。

## 插件版本与兼容性

AnyPath 1.0.7 将基础插件与组合页面统一到 `apiVersion: 1`。客户端版本、API 和插件版本分别维护。旧页面先验签，再转换为 API 1 视图，签名原文保留。新清单使用 API 1。没有平台声明的普通插件默认跨平台，系统能力仍由宿主限制。Windows 快捷键只在本机插件通过校验后恢复。Web 的文件同步只显示说明。

### 用户操作

- 默认使用内置目录。每个空间可在插件中心点击「启用在线检查」连接官方目录，或在「切换注册表」读取自己的 HTTPS 目录。成功后记住地址，进入空间时和每 6 小时检查一次。恢复内置市场可停止联网检查。请求不发送 Cookie、空间地址和已安装清单。避免在地址中携带密钥。
- 「可更新」按签名发布者和 ID 选择当前客户端支持的最高版本。「显示全部平台」可查看不兼容的原因。查看版本记录和变更说明后，可逐个升级或选择「全部安全更新」。自动更新默认关闭。名称、视图改变或要求未授权权限时需逐个确认。
- 同类视图保留插件数据。改用其他视图时备份旧数据，并从空值开始。每个插件仅保留上一个签名包和一份升级前数据。手动回滚可能覆盖升级后的编辑，回滚版本不会立即被自动装回。不恢复已撤销的权限。
- Windows 内置更新安装前会检查各空间已启用的插件。预测基于目标版本、当前宿主能力和已加载目录，其他来源的空间使用内置目录。只有确认后才暂存可安全更新的包，目标版本首次打开对应空间时再次验签。无法兼容的插件自动暂停，保留数据和启用意愿。客户端或插件重新兼容后恢复。外部安装程序不经过应用内预检。
- 当前包校验失败时单独隔离并在下次加载重试。历史包损坏时放弃该回滚点。插件渲染失败时，若有兼容的回滚包且升级后数据未变化，则自动回退。整个存储不可解析时暂停写入。卸载插件会删除该插件数据。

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
- **测试版** 使用同一官方地址和公钥，从 `/updates/windows-beta/` 中本平台的清单检查，订阅本平台的 `/ws/releases/beta/<条目>`。测试渠道提供最新测试版，同号正式版发布后指向正式版。切回官方更新不会降级。
- **自托管** 填写 HTTPS 根地址，如 `https://updates.example.org`，支持非默认端口。可以手动填入上次使用的空间地址。只有部署了更新文件的服务器才能作为更新源。粘贴发行者提供的 Tauri `.pub` 文件内容，通过独立可信渠道核对公钥后勾选信任。切勿填写私钥或设备密钥。
- **禁用更新** 停止版本订阅、检查、下载和安装。可从可信的发行渠道手动下载安装包。工作空间的连接和下载不受此设置控制。

自定义更新来源要求同一 HTTPS 来源下有 `/updates/windows/latest.json`，推送地址为 `/ws/releases`。官方来源 1.0.10-beta.5 起改为每个平台一份清单 `<条目>.json` 和推送 `/ws/releases/<条目>`，各平台可单独发布，见[发行规范](releasing.md)；自定义来源不受影响。目录名沿用早期版本，清单为每个平台列出一个条目，安装包与清单位于同一目录，文件名见[发行规范](releasing.md)。例如 Windows x64 为 `AnyPath_<版本>_x64-setup.exe`，Apple Silicon 为 `AnyPath-<版本>-macOS-arm64.app.tar.gz`。缺少本机条目时检查失败。Windows 使用 HTTP 代理时，版本订阅隧道连接所选来源的主机和端口；其他平台直连。清单和安装包不跟随重定向。

各平台的安装方式不同。Windows 运行 NSIS 安装程序。macOS 替换应用后重启，应用所在目录不可写时由系统请求管理员授权。临时签名的应用更新后，系统可能要求重新授予权限。Linux AppImage 原地替换文件后重启。DEB 安装只提示新版本，需从官网下载。Android 首次安装更新需允许 AnyPath「安装未知应用」，并在系统界面确认。Android 不订阅推送，只在启动时和每 30 分钟检查。

镜像原版时同步原始安装包、原签名和对应版本，将清单中各平台的 `url` 改为镜像自身的完整安装包地址，客户端选「填入官方公钥」。自行构建的安装包需使用自己的签名公钥并保持同一应用标识。请在切换来源前确认可信发行者，签名密钥持有者可以为设备提供可执行程序。

保存自托管来源时会在 15 秒内检查清单、下载地址和签名密钥标识。检查失败保留原设置。密钥标识仅用于发现配置错误，安装前仍须通过完整签名和版本验证。配置保存在应用本地数据目录的 `update-source.json`，损坏时暂停更新，可从设置恢复。为防止误装，重启切换时会丢弃旧来源未安装的包。

## 验证和发行

```bash
(cd web && npx playwright install chromium)
npm run check
npm run platform:test
cargo test --locked --manifest-path web/src-tauri/Cargo.toml -p anypath-update-source -p anypath-space
ANYPATH_TEST_PAIR=1 ANYPATH_SQLITE=1 ANYPATH_TEST_SIDECAR=1 ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh
scripts/smoke.sh
npm run review
```

最后一个冒烟测试使用 Docker 和 PostgreSQL。两条冒烟测试串行运行。review 使用 scripts/source-files.txt 白名单，输出 bin/review 下的 ZIP 与 SHA-256 校验文件。新增文件须审核后显式加入白名单。清单不包含 Git 历史、构建缓存、下载文件、安装包或运行时配置。

官方仓库使用 releases.anypath.org 和官方验签公钥。自行发行请先运行 npm run review，解压 bin/review 中的 ZIP，进入解压后的根目录并运行 npm ci 和 npm --prefix web ci。脱敏包的发布地址是占位域名，Windows 验签公钥留空。自托管 Web 和开发模式不需要更新密钥。Windows 发行者请在新的源码目录中创建自己的 Tauri 更新签名密钥，使用以下命令绑定域名与公钥。把示例域名换成自己控制的域名。步骤会修改当前副本的发行配置、代理隧道目标、更新通知、测试和 Nginx 示例。客户端连接其他实例时不会更换可信更新源。

```bash
mkdir -p "$HOME/.config/anypath"
(cd web && npm run tauri -- signer generate -w "$HOME/.config/anypath/anypath.key")
node scripts/configure-release.mjs updates.example.org "$HOME/.config/anypath/anypath.key.pub"
export TAURI_SIGNING_PRIVATE_KEY="$HOME/.config/anypath/anypath.key"
npm run windows:build
```

Windows 安装名为 AnyPath，程序名为 AnyPath.exe，应用 ID 为 org.anypath.app。测试版用户请先备份本地数据，记录快捷键和代理设置，退出并卸载测试版，再从官网下载正式版。重新连接原空间并使用原账号登录，本地设置需要重新配置。

设置 WINDOWS_MANIFEST 指向 latest.json，提供测试渠道时另设 WINDOWS_BETA_MANIFEST 指向 windows-beta/latest.json。Nginx 示例与 compose.nginx.yaml 已包含所需路径。请离线备份自己的签名密钥，后续构建沿用同一密钥。发布前核对更新域名和公钥。

发布脚本与应用更新签名仅供自行配置的发行渠道使用。评审阶段不要执行 windows:publish。首次部署、升级、卸载、断网、签名失败、权限撤销、下载中止及真实设备兼容性需要在发行前逐项确认。

## 按平台生成测试包

在仓库的 Actions 中手动运行 Client packages，选择 all、macOS、Linux 或单一目标。工作流使用仓库当前版本号，上传构建产物并保留 7 天。仓库公开后，登录 GitHub 的任何人都能下载这些未正式发行的产物，不要把它们当作发行渠道。下载后先核对每个压缩包内的 SHA256SUMS.txt。构建不会修改正式下载页、版本标签和更新清单。

- macOS 分别提供 Intel 和 Apple Silicon 的 DMG。安装时将 AnyPath 拖入 Applications。当前采用临时签名，未做 Apple Developer ID 签名和公证，系统可能限制启动。
- Linux 每种架构提供 DEB 和 AppImage。Debian 系发行版可用 `sudo apt install ./包名.deb` 安装并解析依赖。AppImage 下载后需添加执行权限，部分环境需要 FUSE。AppImage 可在应用内更新，DEB 需手动升级。
- Windows ARM64 提供原生 NSIS 安装程序，含 ARM64 下载设备，可在应用内更新。两种架构共用应用标识，选择与设备匹配的一种安装。
- macOS 构建另生成 `.app.tar.gz` 应用内更新包，由发行机签名后发布到更新目录。
- Android 只构建 ARM64 发布版。CI 归档内是未签名 APK，不能直接安装。安装时请使用签名后的 APK。手机通过 HTTPS 连接自托管空间，不运行本机桌面同步服务。

### Android 签名与复核

维护者在签名机安装 Android SDK Build Tools，设置 APKSIGNER 为 apksigner 路径，ANYPATH_ANDROID_KEYSTORE 为 PKCS12 文件路径，ANYPATH_ANDROID_PASSWORD_FILE 为密码文件路径。默认别名为 anypath，可用 ANYPATH_ANDROID_ALIAS 指定。密钥与密码保存在仓库外，限制访问并单独备份。后续升级应保持应用标识和签名密钥不变，并提高版本号。

在项目根目录运行 `bash scripts/sign-android.sh 未签名APK路径 本地输出目录`。保留未签名文件旁的校验清单。核对输出证书指纹，确认后只分发签名包。将该 APK 和另外七个桌面文件放在同一目录，运行 `python3 scripts/check-client-packages.py 本地输出目录 版本号` 生成总校验清单。文件检查不代替真机安装和升级测试。

1.0.6 测试包已核对八份文件的校验值和目标架构。Linux x64 的 DEB 和 AppImage 在隔离的 Ubuntu 24.04 虚拟桌面通过了断网启动和窗口恢复验证。Android 签名已通过 APK v2 和 v3 校验。各平台尚未完成真机安装和升级测试。

### 统一发行流程

详见[客户端打包与发布规范](releasing.md)。其中列出六个 Actions 构建目标、Windows x64 签名机、Android 正式签名、官网与 GitHub Release 的分步验收。构建标签 `build-vX.Y.Z` 只触发打包，正式标签 `vX.Y.Z` 在官网上线并通过校验后使用。
