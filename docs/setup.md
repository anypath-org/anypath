# 部署、开发与测试

在主仓库根目录执行以下命令。所有域名仅作示例。

## 1. 公网 VPS

自建空间与官方空间是同一套服务端（[空间服务端](platform.md#空间服务端)）。准备一台有公网 IPv4 的服务器和 Docker Compose，把两个域名解析到它：空间地址（`DOMAIN`）和设备网络控制地址（`MESH_DOMAIN`）。开放 TCP 80、443 和 UDP 3478。空间服务器必须能从公网直接访问，中继只用于设备之间。

```bash
cp .env.example .env                          # 填写 DOMAIN、MESH_DOMAIN、PUBLIC_IPV4
cp deploy/anypath.example.toml anypath.toml   # 空间名称，可选发信与中继
chmod 644 anypath.toml
install -d -m 755 secrets
docker compose up -d --build
# 设备网络的 API 密钥，写入后重启服务
(umask 027; docker compose exec -T headscale headscale apikeys create --expiration 3650d > secrets/mesh-api-key)
sudo chgrp 65534 secrets/mesh-api-key
docker compose restart server
docker compose exec server ./server check
docker compose exec server ./server account add you@example.com
```

`check` 列出配置、发信、控制面和中继的检查结果，以及需要从公网开放的端口。`account add` 在终端提示输入两次密码；脚本中可加 `-T` 并从标准输入提供一行密码。随后在客户端添加 `https://DOMAIN` 并用邮箱登录。不要将 .env、anypath.toml 中的密钥或 secrets/ 发给 AI。

- **发信**。在 anypath.toml 填写 `smtp_*` 与 `mail_from`，密码放在 `secrets/` 下并用 `smtp_password_file` 指向 `/run/secrets/…`。配置后开放邮箱注册和找回密码，可用 `registration = "closed"` 只允许管理员添加账号。未配置时账号只能用 `account add` 添加，`account reset` 重置密码。
- **中继**。在 anypath.toml 增加 `[[relays]]` 后执行 `docker compose kill -s HUP server`，已入网设备一分钟内收到新的中继列表。未配置时使用服务器自带的中继。
- **旧部署**。设置了 `ADMIN_USERNAME`、`ADMIN_PASSWORD_HASH`、`ADMIN_KEY` 或 `WORKSPACES_FILE` 的旧服务端升级后拒绝启动，按[从旧模式迁移](platform.md#从旧模式迁移)处理。

## 2. 构建与测试

Go 1.26+、Node 22.12+ 和 pnpm 10（`corepack enable`）。以下示例使用 Linux Bash。

```bash
mkdir -p bin
go test ./...
go vet ./...
go build -o bin/anypath-agent ./cmd/agent
(cd web && pnpm install --frozen-lockfile && pnpm run build)
(cd web && PLAYWRIGHT_SKIP_BROWSER_GC=1 pnpm exec playwright install chromium --only-shell)
scripts/smoke.sh
```

集成测试需要 OpenSSL、curl 和 Chromium，服务端自动选用空闲端口（可用 `ANYPATH_PORT` 指定），多个工作树可以同时运行，用 `account add` 建立临时账号。LOCAL_HTTP=1 仅供本机测试。`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh` 另跑原生层的空间连接测试和原生插件冒烟（两台模拟设备经设备代理与服务器转发读写文件服务），需要 Rust 工具链、Go 和插件仓库：默认取主仓库同级目录下的 `plugins`（在 git 工作树中同样适用），或用 `ANYPATH_PLUGINS` 指定。GitHub CI 设 `ANYPATH_PLUGINS=skip` 跳过原生插件冒烟，改动原生插件或设备服务时须在本地运行。`anypath-agent` 是账号的设备程序，用法见[设备组网](platform.md#设备组网)。

原生客户端内置 Web 页面。官方构建启动时打开官方空间，其他构建显示服务器列表，用户按需连接自己的服务器。不要在前端构建变量中写入私人地址或密钥。macOS 双架构 DMG、Windows NSIS、Linux DEB 与 AppImage、Android APK 的构建和签名见[客户端打包与发布规范](releasing.md)。

## 3. AI 开发工作流

[项目规则](../AGENTS.md) · [现有能力](../openspec/specs/) · [路线图](../ROADMAP.md) · [架构决策](decisions/)

根目录使用 Node.js 22.12+ 和 pnpm 10（运行 `corepack enable` 后自动使用 package.json 中 `packageManager` 指定的版本）。首次检出运行 `pnpm install --frozen-lockfile`，Web 依赖仍在 web/ 独立管理（`pnpm --dir web install --frozen-lockfile`）。Codex 从 .agents/skills/ 加载项目技能，无需全局安装。打开 AnyPath 后可以直接说「为设备共享目录的写入创建提案，暂不编码」。明确指定步骤时可依次使用以下技能，后续步骤沿用同一变更名。

| 步骤 | Codex 技能 | 结果 |
| --- | --- | --- |
| 提案 | `$openspec-propose` | 明确范围、验收场景、设计和任务 |
| 实施或继续 | `$openspec-apply-change` | 结合 Superpowers 测试驱动开发，逐项更新 tasks.md |
| 验收 | `$openspec-verify-change` | 对照规范审查实现和测试覆盖 |
| 归档 | `$openspec-archive-change` | 将已验收的变化合入现有规范 |

```bash
pnpm run openspec list
pnpm run openspec list --specs
pnpm run spec:check
pnpm run workflow:test
```

最后一项在临时目录测试创建变更、读取共享清单、更新进度和归档，不调用模型。项目内包含 [OpenSpec 2.4.1](https://github.com/Fission-AI/OpenSpec) 的核心技能及 verify，以及 [Superpowers 7.1.0](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills) 的 15 个技能，保留其[许可](../.agents/SUPERPOWERS-LICENSE)。升级时保留项目作用域并确认 verify 技能仍在，复跑上述检查。根目录 pnpm-workspace.yaml 的 overrides 将 skills 的 tar 间接依赖固定为 8.1.8，升级后复查 pnpm audit 再决定是否移除此覆盖。

## 4. 本地开发与发布

首次运行 `pnpm install --frozen-lockfile && pnpm --dir web install --frozen-lockfile`。安装第 2 节中的 Go、Node、OpenSSL 和 curl。在 Linux 或 macOS 的 Bash 运行 `pnpm run dev`，使用终端显示的地址（默认 http://127.0.0.1:8080/）和临时账号及密码登录。该命令启动编译后的 Web 和 Go 服务。按 Ctrl+C 结束并清理临时文件。修改前端后可另开终端运行 `pnpm --dir web run build` 并刷新页面。开发服务默认用 8080，被占用时改用空闲端口并在终端显示地址，也可用 `ANYPATH_PORT` 指定。

- `pnpm run check` 检查版本、Go 测试与静态分析、前端类型与格式、规范及工作流。
- `pnpm run build` 生成 web/dist 和当前系统的 bin/server 和 bin/agent。
- `pnpm test` 执行 Go 测试和浏览器冒烟测试，需先安装 Playwright Chromium。
- 版本以根 package.json 的 version 为准，正式版为 X.Y.Z，测试版为 X.Y.Z-beta.N。更新后执行 `pnpm run version:sync` 同步 Web、Tauri、Cargo 和 Cargo.lock，再运行检查。pnpm 锁文件不记录项目版本，无需同步。
- 生产使用第 1 节的 Compose 配置，.env.example 仅列出字段。不要用开发密钥部署生产环境。

登录后默认打开首页，上方是账号下的设备，下方是已启用的功能。桌面用侧栏切换页面，手机点击左上角菜单。外观偏好保存在当前浏览器。

## 5. Windows x64 发布与更新

Windows 10/11 x64 使用当前用户安装，依赖 WebView2。首次启动登录官方账号，或在「切换空间」打开的服务器列表中填写 HTTPS 根地址、扫码、导入邀请链接添加自托管空间。客户端会记住上次使用的空间。服务端需支持空间识别。原生端使用内置页面，浏览器与旧客户端需要 Web 资源。发行域名及签名请按[评审指南](platform.md)配置。

### 紧凑窗口
点击侧栏左下角的齿轮打开设置，在页面底部可退出登录。桌面侧栏只显示图标，悬停查看名称；首页的功能卡片也可打开各个页面。外观和空间切换在设置页，标题栏只显示页面标题，连接出问题时才在右侧提示：离线、经服务器转发，或加入设备网络超过 8 秒时的「连接中」；设备网络正常时不显示。宽度不超过 850 像素时通过左上角菜单打开文字导航。Windows 版在页面加载完成后隐藏系统标题栏。拖动页眉空白处移动窗口，双击切换最大化，右上角可最小化、最大化或还原、关闭。登录时可拖动表单外的背景。

### 托盘与开机启动
Windows 与 Linux 客户端在系统托盘显示图标，macOS 显示在菜单栏。设置页「桌面」一节有两个开关，只作用于本机，改动立即生效：

- 「关闭窗口时保留在托盘」（macOS 为「菜单栏」）：Windows 与 macOS 默认开启，Linux 默认关闭（GNOME 等桌面无扩展时不显示托盘）。开启后关闭窗口只是隐藏，设备共享和按键映射继续运行；macOS 同时隐藏程序坞图标。Windows 与 Linux 左键单击托盘图标打开窗口，右键弹出菜单；macOS 单击菜单栏图标弹出菜单。菜单里有「打开 AnyPath」和「退出 AnyPath」，macOS 也可按 Cmd+Q 退出。进入空间后，菜单上方按侧栏顺序列出当前空间的插件，选择后打开窗口并跳到该插件页面。每一项前面有图标，插件的图标与侧栏相同。窗口隐藏时再次从开始菜单、启动台或程序坞打开 AnyPath，会显示原窗口而不是启动第二个。
- 「开机启动」：默认关闭。开启后登录系统时自动启动并只显示托盘或菜单栏图标；上一项关闭时正常显示窗口。Windows 写入当前用户的「启动」项，macOS 在 `~/Library/LaunchAgents/AnyPath.plist` 登记（macOS 13 起会提示「已添加后台项目」），Linux 写入 `~/.config/autostart/AnyPath.desktop`，AppImage 登记其自身路径。开关状态读取系统中的登记；在 Windows 任务管理器里禁用的启动项仍显示为开启。移动了 macOS 应用或 AppImage 后，关闭再打开一次开关即可更新路径。

### HTTP 代理与更新进度
Windows、macOS 与 Linux（1.0.10-beta.27 起）客户端在「设置 → HTTP 代理」填写无需认证的 HTTP 代理地址（如 `http://127.0.0.1:7890` 或 `127.0.0.1:7890`），点击「保存并重启」。地址只保存在本机，系统代理配置保持不变。登录页和服务器列表的「网络代理」打开同一设置，必须经代理才能连接空间时可在登录前配置。

「AnyPath 使用此代理」默认关闭，打开后连接空间、实时连接、更新请求和插件程序下载使用该代理。关闭时只保存地址，AnyPath 仍直连，可以只让某个原生插件走代理：在插件详情的「网络」里选「跟随 AnyPath」「走代理」或「直连」。只有声明会访问互联网的插件显示这个选项，改动只重启该插件。

启用代理或更改地址时，客户端先通过代理连接当前更新源的版本订阅，禁用更新时只检查代理端口是否可连接，验证失败时保留原配置。只关闭开关时不验证。

macOS 与 Linux 上经该代理的是空间探测、空间接口与实时连接、更新清单与安装包、版本订阅、原生插件程序的下载，以及本机设备程序到空间服务器的连接。页面自身的请求（插件市场目录、联网的网页插件）跟随系统代理：WKWebView 的应用内代理需要 macOS 14，WebKitGTK 会把访问本机设备代理的请求也送进代理。设备之间的私有网络连接不经该代理。Android 客户端没有这项设置。

代理失效时，Windows 与 macOS 可从托盘或菜单栏完全退出客户端，按住 Shift 启动来临时绕过代理，再到设置修改地址或关闭并保存；明确选了「走代理」的插件不受 Shift 影响。Linux 的界面不依赖代理，直接到设置修改。设置页区分版本检查、下载进度和验签。检查版本限时 15 秒，下载连续 45 秒未读到数据会超时，单次下载最长 30 分钟。已有任务时手动检查会显示当前进度。

可在仓库根目录执行 `rustc --test --edition=2024 web/src-tauri/src/network.rs -o bin/network-test && bin/network-test` 验证代理解析、模拟隧道与进度。

### 按键重映射
Windows 客户端 1.0.3 起，点击侧栏插件区的键盘图标，或在首页点「按键重映射」卡片。若找不到入口，请在插件中心安装并启用此插件。1.0.2 的入口位于设置页。首次使用时打开 Ctrl+Alt+A → Win+Shift+S 右边的开关即可。按下并松开 Ctrl+Alt+A 即可调用系统截图。若提示占用，请先关闭其他软件的同名热键或编辑原组合。

可以添加、修改、停用或删除最多 32 组映射。点一下原快捷键或目标快捷键，直接在键盘上按下即可录入（1.0.13 起），Esc 取消。Win+Shift+S 这类被系统占用的组合按不出来，点「手动选择」设置。主键可用 A–Z、0–9、F1–F12、空格、Tab、回车、Esc、退格、Insert、Delete、Home、End、翻页键、方向键、PrintScreen 和主键盘区标点（按美式键盘命名）。原快捷键须包含 Ctrl、Alt、Win、Shift 中的至少一个，只有 F1–F11 和 PrintScreen 可以单独使用；目标可以是单个键。原快捷键不支持 F12，两侧都不支持 Ctrl+Alt+Delete。小键盘、媒体键、CapsLock、区分左右修饰键和连续按键暂不支持。所有修改立即生效，不需要保存；按键被占用时提示原因，原来的映射不变。已启用的原组合不能重复或用作目标。切换窗口或持续按住超过三秒会取消本次触发。

映射保存在本机应用数据目录的 shortcuts.json，启动时恢复。最小化后仍全局有效，退出进程后释放。若启动时遇到冲突，该项本次停用，设置页显示原因。系统保留热键和管理员权限窗口可能无法触发。普通网页和其他平台不显示此功能。Linux 构建机可运行 `rustc --edition=2024 --test web/src-tauri/src/shortcut_rules.rs -o bin/test-shortcuts && bin/test-shortcuts` 验证组合规则。

### 线上服务

示例部署复用 Nginx 和 Certbot。站点文件见 deploy/anypath.nginx.conf。Nginx 处理 HTTPS、更新文件与证书挑战，空间反向代理到 127.0.0.1:17842，设备网络控制地址反向代理到 127.0.0.1:17844。首次部署请先将 deploy/anypath.nginx.conf 的占位域名替换为实际域名，再同步到站点配置，运行 sudo nginx -t 并重载 Nginx，确保 WebSocket 路径允许升级。Compose 以只读方式挂载发布目录，服务每两秒检查清单是否变更。其他部署需将同一目录只读挂载并把 WINDOWS_MANIFEST 指向容器内的 latest.json，测试渠道另挂载 windows-beta 目录并设置 WINDOWS_BETA_MANIFEST。线上运行以下命令更新服务。更新 Web 页面后浏览器刷新即可。1.0.1 原生客户端的页面随安装包更新。

```bash
docker compose -f compose.yaml -f compose.nginx.yaml up -d --build server headscale
```

生产变量建议存放在仓库外、仅本用户可读的文件中，此时追加 `--env-file 该文件路径`，并用 `-p` 固定项目名。

### 桌面端更新

在 Windows 本地主窗口「设置 → 软件更新」选择官方更新、自托管或禁用更新。默认使用发行包内置的官方渠道，切换工作空间不会切换软件来源。自托管需要独立配置更新清单、安装包和发布公钥，具体步骤见[平台指南](platform.md#选择更新源)。切换来源会重启客户端并清除待安装的更新。

Windows 原生进程启动时检查更新，并通过 /ws/releases 订阅版本号，无需登录。重连后接收当前版本，每 30 分钟通过 HTTPS 补查。登录后打开设置即可查看当前安装版本，点击「检查更新」可手动触发。普通浏览器隐藏该入口。仅从所选来源的固定 HTTPS 路径读取清单并下载安装包，使用插件校验签名与版本。更新就绪时只在应用左下角提示，无需登录，不激活窗口。选「稍后」后，本次运行不再自动提示该版本，可手动重新检查。选「安装并重启」后交由 NSIS 安装并重启。网络或验签错误时跳过本轮。更新签名与 Windows Authenticode 代码签名独立，当前安装程序没有 Authenticode 证书。Windows 真机的安装及跨版本重启仍需验收。

Windows x64 交叉编译、签名和更新发布须分步执行，详见[客户端打包与发布规范](releasing.md)。仅构建时运行 `pnpm run windows:build`。妥善保管原签名密钥并加密备份，更换公钥后旧客户端无法直接接受新密钥签发的更新。Windows ARM64 使用独立的手动下载入口。
