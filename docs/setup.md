# 部署、开发与测试

在主仓库根目录执行以下命令。所有域名仅作示例。

## 1. 公网 VPS

把域名解析到 VPS，准备 Docker Compose 和空闲的 TCP 80、443。下载代理默认按第 2 节主动连接 VPS，无需暴露 Windows 端口。示例域名需替换。

在项目根目录首次生成配置，保管好密钥，已有部署请保留原来的数据库密码。

```bash
umask 077
(
  set -Ce
  read -rsp "管理员密码 " password
  hash=$(printf %s "$password" | node scripts/password-hash.mjs)
  {
    echo ADMIN_USERNAME=admin
    echo "ADMIN_PASSWORD_HASH=$hash"
    echo DOMAIN=files.example.com
    echo AGENT_URL=http://127.0.0.1:8091
    for key in ADMIN_KEY WRITE_KEY AGENT_KEY DB_PASSWORD; do
      echo "$key=$(openssl rand -hex 32)"
    done
  } > .env
)
docker compose up -d --build
docker compose logs --tail 50 server caddy
```

在手机或桌面浏览器打开 https://files.example.com，输入 ADMIN_USERNAME 和管理员密码。登录有效期 7 天。只向 Windows 代理提供 AGENT_KEY，只向 AI 提供 WRITE_KEY。不要将 .env、rclone 配置或同步 API 密钥发给 AI。数据库卷需独立备份。公网只开放 HTTPS 和证书验证所需端口，另保留自己的管理通道。代理的 HTTP 仅用于 Tailscale 隧道或本机回环。

已有部署升级或修改密码时，在项目根目录用 Bash 运行以下命令，将生成的摘要和 ADMIN_USERNAME 写入 .env，保留原有其他配置，重建 server。需要 Node.js。ADMIN_KEY 仅用于派生会话签名密钥，不能直接登录。修改账号或重新生成摘要会使所有旧会话失效。

```bash
(read -rsp "管理员密码 " password && printf %s "$password" | node scripts/password-hash.mjs)
```

## 2. Windows 下载

使用 [rclone PikPak 配置说明](https://rclone.org/pikpak/) 建立名为 pikpak 的远端。使用与后台任务相同的 Windows 账号运行以下 PowerShell。将 bin/anypath-agent.exe 复制到 Windows，确保 rclone.exe 在 PATH 中。

```powershell
rclone config
rclone lsd pikpak:
$env:SERVER_URL = 'https://files.example.com'
$env:AGENT_KEY = Read-Host 'VPS 的 AGENT_KEY'
$env:DOWNLOAD_DIR = 'D:\AnyPath\Downloads'
$env:REMOTE = 'pikpak:'
$env:AUTO_FOLDER = '自动下载'
.\anypath-agent.exe
```

SERVER_URL 填自己的 HTTPS 站点根地址。代理用 AGENT_KEY 建立 /ws/agent 连接，仅处理文件、状态、下载和刷新请求。配置后不启动本地 HTTP 监听。切换时先停旧代理，沿用原来的环境变量和 rclone 配置，启动新版。要保留旧私网方式，取消 SERVER_URL，设置 AGENT_LISTEN 为 Windows 的 Tailscale 地址和端口，VPS 的 AGENT_URL 指向同一私网地址，仅允许 VPS 访问。设备断开后未送达的命令不会排队或自动重发。

登录后的浏览器订阅 /api/events，收到记录或设备通知时重新读取对应接口。进度通知最多每秒两次。连接正常时每分钟补读，断开时每 4 秒轮询，自动重连并同步。代理与页面均有心跳与退避重连。旧私网代理仍按 4 秒刷新。

使用专用 NTFS 下载目录，里面的所有普通文件均可通过管理员账号访问。不要指向整个磁盘。启动时和每 5 分钟递归扫描 REMOTE，AUTO_FOLDER 为相对目录，首次会下载该目录下全部文件，留空关闭自动下载。建议将 REMOTE 缩小到专用网盘子目录。重名文件跳过，云端文件保留，删除本地自动下载文件后会再次下载。任务串行执行，先写临时文件，验证大小后通过硬链接发布。异常退出后可在代理停止时清理 .anypath-part-* 文件。任务队列保存在内存中，重启后手动任务需重新发起，暂不支持断点续传。

验证后可用 Windows 任务计划程序在登录时启动代理，配置相同环境变量并设置失败重启。手机点击「下载到电脑」，进入「本地文件」预览或点下载图标保存。图片支持 JPEG、PNG、WebP、GIF，音视频支持浏览器可解码的 MP4、WebM、MP3，支持 Range，无转码。PikPak 到 Windows 直传。远程查看、播放和保存经 VPS 转发，受家庭上行带宽和 VPS 流量额度影响。

## 3. Mac、Windows 与 VPS 同步

### 桌面插件

1. 在本地空间点击「文件同步 → 启用本机同步」。如果已经卸载插件，在插件中心安装文件同步即可。首次下载需要能连接 GitHub，失败可重试。插件不读取或接管外部 Syncthing 的配对、端口和配置。
2. 复制本机设备 ID，在本机和对端分别添加对方。VPS 或其他无人值守的设备可以继续使用下面的独立服务。启用服务后 Syncthing 默认使用网络发现和中继，只添加受信任的设备。
3. 在两端分别添加目录，填写已存在的绝对路径、相同的文件夹 ID 和对端设备。单向下发时源端选择「仅发送」，另一端选择「仅接收」。双向同步时两端都选择「双向同步」。修改和删除可能传播到对端，先备份重要资料。
4. 进度条为本机已同步字节占比，速度来自所有连接的流量变化。「检查冲突」最多遍历五万项并列出一百个冲突副本。可打开目录手动比对和改名，不自动覆盖文件。

停用或退出应用会停止本机托管的同步进程。卸载删除专属程序和索引缓存，默认保留本机设备身份和目录规则。重装后会重新扫描原目录。选中「同时清除本机配对和同步规则」后须重新配对。卸载不删除共享文件，Syncthing 的 .stfolder 等标记也会保留。

### 独立服务

三端分别安装并启动 [Syncthing](https://docs.syncthing.net/users/foldertypes.html)，在各自本机管理页相互添加设备，VPS 分别与 Mac、Windows 配对。可使用 tcp://对端的Tailscale地址:22000 作为同步地址。管理页 8384 仅监听回环，VPS 可通过 SSH 隧道访问。首次选择空目录做验证，重要目录先备份并启用版本控制，删除可能同步到其他设备。

通过各端本机的 ST_API_KEY 创建文件夹。以下设备 ID 使用完整值，VPS 使用 bin/anypath-sync，Mac 根据芯片选择对应文件。各端 id 一致，路径可不同。先在 VPS 创建，再在各客户端创建同 ID 文件夹。若已在 GUI 接受共享，请直接在 GUI 里调整模式。

```bash
# VPS
export ST_API_KEY='本机 Syncthing API Key'
bin/anypath-sync -id docs -path /data/docs -mode sendonly -peers 'Mac设备ID,Windows设备ID'
bin/anypath-sync -id work -path /data/work -mode sendreceive -peers 'Mac设备ID,Windows设备ID'

# Mac
export ST_API_KEY='Mac Syncthing API Key'
./anypath-sync-mac-arm64 -id docs -path "$HOME/DocsSync" -mode receiveonly -peers 'VPS设备ID'
./anypath-sync-mac-arm64 -id work -path "$HOME/WorkSync" -mode sendreceive -peers 'VPS设备ID'
```

```powershell
$env:ST_API_KEY = Read-Host 'Windows Syncthing API Key'
.\anypath-sync.exe -id docs -path 'D:\DocsSync' -mode receiveonly -peers 'VPS设备ID'
.\anypath-sync.exe -id work -path 'D:\WorkSync' -mode sendreceive -peers 'VPS设备ID'
```

配置工具只新增目录。日常同步由 Syncthing 执行，状态、冲突和历史版本在它的管理页查看。

## 4. AI 数据导入

POST /api/records/{数据集名} 接收单个非空 JSON 对象，最大 1 MiB。写入成功返回 201，重复提交会产生新记录。页面显示跨数据集最新 100 条卡片。数据库保留历史记录。

```bash
curl --fail https://files.example.com/api/records/daily \
  -H "Authorization: Bearer $WRITE_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"摘要":"今天新增 3 条笔记","数量":3}'
```

## 5. 构建与测试

Go 1.26+、Node 22.12+。以下示例使用 Linux Bash。

```bash
mkdir -p bin
go test ./...
go vet ./...
go build -o bin/anypath-sync ./cmd/sync
GOOS=windows GOARCH=amd64 go build -o bin/anypath-agent.exe ./cmd/agent
GOOS=windows GOARCH=amd64 go build -o bin/anypath-sync.exe ./cmd/sync
GOOS=darwin GOARCH=arm64 go build -o bin/anypath-sync-mac-arm64 ./cmd/sync
GOOS=darwin GOARCH=amd64 go build -o bin/anypath-sync-mac-intel ./cmd/sync
(cd web && npm ci && npm run build)
(cd web && PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium --only-shell)
scripts/smoke.sh
```

集成测试需要 Docker、rclone、OpenSSL、curl 和本机空闲端口 55439、8080、8091。使用临时 PostgreSQL、模拟网盘和 Chromium。LOCAL_HTTP=1 仅供本机测试。用 ANYPATH_LEGACY=1 scripts/smoke.sh 验证私网兼容模式。

Windows 版从本地空间启动。以下适用于其余平台的 Tauri 2 壳。先在目标平台安装 Rust 及 [Tauri 构建依赖](https://v2.tauri.app/start/prerequisites/)，安卓另需 Android SDK、NDK 和签名。进入 web 目录，设置环境变量 VITE_SERVER_URL 为自己的 HTTPS 地址，再运行 npm run tauri build，安卓首次运行 npm run tauri android init 后运行 npm run tauri android build。不要把密钥放进 VITE_ 变量。原生壳尚未实机验证，手机保存文件优先使用浏览器。同步和下载工具仍需独立安装。

## 6. AI 开发工作流

[项目规则](../AGENTS.md) · [现有能力](../openspec/specs/) · [路线图](../ROADMAP.md) · [架构决策](decisions/)

根目录使用 Node.js 22.12+ 和 npm。首次检出运行 `npm ci`，Web 依赖仍在 web/ 独立管理。Codex 从 .agents/skills/ 加载项目技能，无需全局安装。打开 AnyPath 后可以直接说「为下载任务重启恢复创建提案，暂不编码」。明确指定步骤时可依次使用以下技能，后续步骤沿用同一变更名。

| 步骤 | Codex 技能 | 结果 |
| --- | --- | --- |
| 提案 | `$openspec-propose` | 明确范围、验收场景、设计和任务 |
| 实施或继续 | `$openspec-apply-change` | 结合 Superpowers 测试驱动开发，逐项更新 tasks.md |
| 验收 | `$openspec-verify-change` | 对照规范审查实现和测试覆盖 |
| 归档 | `$openspec-archive-change` | 将已验收的变化合入现有规范 |

```bash
npm run openspec -- list
npm run openspec -- list --specs
npm run spec:check
npm run workflow:test
```

最后一项在临时目录测试创建变更、读取共享清单、更新进度和归档，不调用模型。项目内包含 [OpenSpec 2.4.1](https://github.com/Fission-AI/OpenSpec) 的核心技能及 verify，以及 [Superpowers 7.1.0](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195/skills) 的 15 个技能，保留其[许可](../.agents/SUPERPOWERS-LICENSE)。升级时保留项目作用域并确认 verify 技能仍在，复跑上述检查。根目录 package.json 对 skills 的 tar 间接依赖固定为 8.1.8，升级后复查 npm audit 再决定是否移除此覆盖。

## 7. 本地开发与发布

首次运行 `npm ci && npm --prefix web ci`。安装第 5 节中的 Go、Node、Docker、rclone、OpenSSL 和 curl。在 Linux 或 macOS 的 Bash 运行 `npm run dev`，使用终端显示的临时账号及密码访问 http://127.0.0.1:8080/。该命令启动编译后的 Web、Go 服务和代理，默认使用临时 PostgreSQL 与模拟网盘。按 Ctrl+C 结束并清理临时数据。修改前端后可另开终端运行 `npm --prefix web run build` 并刷新页面。开发与冒烟测试共用端口，不要同时启动。

- `npm run check` 检查版本、Go 测试与静态分析、前端类型与格式、规范及工作流。
- `npm run build` 生成 web/dist 和当前系统的 bin/server、bin/agent、bin/sync。Windows 与 Mac 交叉编译见第 5 节。
- `npm test` 执行 Go 测试和浏览器冒烟测试，需先安装 Playwright Chromium。
- 版本以根 package.json 的 version 为准。更新 x.y.z 后执行 `npm run version:sync` 同步 Web、Tauri、Cargo 和两个 npm 锁文件，再运行检查。
- 生产使用第 1 节的 Compose 配置，.env.example 仅列出字段。不要用开发密钥或模拟目录部署生产环境。

登录后默认打开空间概览。使用 Ctrl+K 或 ⌘K 切换页面，手机点击左上角菜单。外观偏好保存在当前浏览器。浏览器同步页提供独立配置说明，原生桌面本地空间可管理托管组件。

## 8. Windows x64 发布与更新

Windows 10/11 x64 使用当前用户安装，依赖 WebView2。首次启动可直接使用本地工具，或填写 HTTPS 根地址、扫码、导入邀请链接添加自托管空间。客户端会记住上次使用的空间。服务端需支持空间识别和配对。原生端使用内置页面，浏览器与旧客户端需要 Web 资源。仅对可信空间勾选「登录后自动配对此电脑」，使用该空间的管理员账号登录即可启动内置下载 Agent。也可在「我的设备」手工启动，或使用第 2 节的独立程序。1.0.4 起，内置设备的账号、自动下载目录与保存子目录在「PikPak → 设置」里配置。第 3 节的 Syncthing 仍需独立配置。发行域名及签名请按[评审指南](platform.md)配置。

### 紧凑窗口
点击侧栏左下角的齿轮打开设置，在页面底部可退出登录。桌面侧栏只显示图标，悬停查看名称，也可按 Ctrl 或 Cmd 加 K 搜索页面。宽度不超过 850 像素时通过左上角菜单打开文字导航。Windows 版在页面加载完成后隐藏系统标题栏。拖动页眉空白处移动窗口，双击切换最大化，右上角可最小化、最大化或还原、关闭。登录时可拖动表单外的背景。

### HTTP 代理与更新进度
在「设置 → HTTP 代理」打开开关，输入无需认证的 HTTP 代理地址（如 `http://127.0.0.1:7890` 或 `127.0.0.1:7890`），点击「保存并重启」。客户端先通过代理连接当前更新源的版本订阅，禁用更新时只检查代理端口是否可连接。验证失败时保留原配置。地址只保存在本机。默认关闭，开启后应用网页、实时连接和更新请求使用该代理。系统、独立下载代理和 Syncthing 的配置保持不变。

代理失效时，完全退出客户端，按住 Shift 启动即可临时绕过代理，再到设置修改地址或关闭并保存。设置页区分版本检查、下载进度和验签。检查版本限时 15 秒，下载连续 45 秒未读到数据会超时，单次下载最长 30 分钟。已有任务时手动检查会显示当前进度。

可在仓库根目录执行 `rustc --test --edition=2024 web/src-tauri/src/network.rs -o bin/network-test && bin/network-test` 验证代理解析、模拟隧道与进度。

### 按键重映射
Windows 客户端 1.0.3 起，点击侧栏分隔线下的键盘图标，或按 Ctrl + K 搜索「按键重映射」。若找不到入口，请在插件中心安装并启用此插件。1.0.2 的入口位于设置页。首次使用时打开 Ctrl+Alt+A → Win+Shift+S 右边的开关，点击「保存映射」并核对 Windows 确认框。按下并松开 Ctrl+Alt+A 即可调用系统截图。若提示占用，请先关闭其他软件的同名热键或编辑原组合。

可以添加、修改、停用或删除最多 32 组映射。每侧选择 Ctrl、Alt、Win、Shift 中的至少一个和 A–Z、0–9、F1–F12 中的一个主键，原组合不支持 F12。修改后需保存。已启用的原组合不能重复或用作目标。切换窗口或持续按住超过三秒会取消本次触发。

映射保存在本机应用数据目录的 shortcuts.json，启动时恢复。最小化后仍全局有效，退出进程后释放。若启动时遇到冲突，该项本次停用，设置页显示原因。系统保留热键和管理员权限窗口可能无法触发。普通网页和其他平台不显示此功能。Linux 构建机可运行 `rustc --edition=2024 --test web/src-tauri/src/shortcut_rules.rs -o bin/test-shortcuts && bin/test-shortcuts` 验证组合规则。

### 线上服务

示例部署复用 Nginx 和 Certbot。站点文件见 deploy/anypath.nginx.conf。Nginx 处理 HTTPS、更新文件与证书挑战，反向代理到 127.0.0.1:17842。首次部署请先将 deploy/anypath.nginx.conf 的占位域名替换为实际域名，再同步到站点配置，运行 sudo nginx -t 并重载 Nginx，确保三个 WebSocket 路径允许升级。Compose 以只读方式挂载发布目录，服务每两秒检查清单是否变更。其他部署需将同一目录只读挂载并把 WINDOWS_MANIFEST 指向容器内的 latest.json。线上运行以下命令更新服务。更新 Web 页面后浏览器刷新即可。1.0.1 原生客户端的页面随安装包更新。

```bash
docker compose -f compose.yaml -f compose.nginx.yaml up -d --build server
```

### 桌面端更新

在 Windows 本地主窗口「设置 → 软件更新」选择官方更新、自托管或禁用更新。默认使用发行包内置的官方渠道，切换工作空间不会切换软件来源。自托管需要独立配置更新清单、安装包和发布公钥，具体步骤见[平台指南](platform.md#选择更新源)。切换来源会重启客户端并清除待安装的更新，先等待下载任务完成。

Windows 原生进程启动时检查更新，并通过 /ws/releases 订阅版本号，无需登录。重连后接收当前版本，每 30 分钟通过 HTTPS 补查。登录后打开设置即可查看当前安装版本，点击「检查更新」可手动触发。普通浏览器隐藏该入口。仅从所选来源的固定 HTTPS 路径读取清单并下载安装包，使用插件校验签名与版本。更新就绪时只在应用左下角提示，无需登录，不激活窗口。选「稍后」后，本次运行不再自动提示该版本，可手动重新检查。选「安装并重启」后交由 NSIS 安装并重启。网络或验签错误时跳过本轮。更新签名与 Windows Authenticode 代码签名独立，当前安装程序没有 Authenticode 证书。Windows 真机的安装及跨版本重启仍需验收。

交叉构建使用 Rust、MinGW-w64、NSIS、7-Zip、minisign、Node.js。首次构建前安装 Rust 目标 x86_64-pc-windows-gnu 和 web/ 依赖。构建脚本默认查找 ~/.config/anypath/anypath.key，仅本用户可读写，需另做加密备份。也可通过 TAURI_SIGNING_PRIVATE_KEY 指定原私钥文件路径，若加密则通过 TAURI_SIGNING_PRIVATE_KEY_PASSWORD 提供口令。请勿提交私钥。更换公钥后，已安装版本无法直接接受新密钥签发的包。

修改根 package.json 的 version 为更高的 x.y.z 后执行以下命令。发布操作需有权限写入本机 Nginx 目录。发布脚本会验证签名、版本、线上文件字节和清单，拒绝覆盖已发布的版本。

```bash
npm run version:sync
npm run check
npm run windows:build
npm run windows:publish
```

安装文件、签名、SHA-256 与最新清单保存在 bin/windows/版本号/。发布时仅复制这些公开文件到 /var/www/anypath/updates/windows/。先提供版本化安装包，随后切换固定下载链接和 latest.json。发布后请在 Windows 旧版本验证取消操作、确认安装、重启及再次检查时无重复提示。
