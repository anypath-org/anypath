# 部署、开发与测试

在主仓库根目录执行以下命令。所有域名仅作示例。

## 1. 公网 VPS

把域名解析到 VPS，准备 Docker Compose 和空闲的 TCP 80、443。示例域名需替换。

在项目根目录首次生成配置，保管好密钥。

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
    echo "ADMIN_KEY=$(openssl rand -hex 32)"
  } > .env
)
docker compose up -d --build
docker compose logs --tail 50 server caddy
```

在手机或桌面浏览器打开 https://files.example.com，输入 ADMIN_USERNAME 和管理员密码。登录有效期 7 天。不要将 .env 发给 AI。公网只开放 HTTPS 和证书验证所需端口，另保留自己的管理通道。

1.0.10-beta.6 起自建空间只提供管理员登录、会话和版本通知，不再使用数据库，也不再读取 WRITE_KEY、AGENT_KEY、AGENT_URL、DB_PASSWORD、SQLITE_PATH 和 DATABASE_URL。Compose 不再启动 db 服务，旧的数据库卷不会被删除，确认不需要后自行清理。PikPak 下载、下载设备配对、文件同步、看板记录和 AI 写入接口已随官方插件下架一并删除，后续逐个重新设计。

已有部署升级或修改密码时，在项目根目录用 Bash 运行以下命令，将生成的摘要和 ADMIN_USERNAME 写入 .env，保留原有其他配置，重建 server。需要 Node.js。ADMIN_KEY 仅用于派生会话签名密钥，不能直接登录。修改账号或重新生成摘要会使所有旧会话失效。

```bash
(read -rsp "管理员密码 " password && printf %s "$password" | node scripts/password-hash.mjs)
```

## 2. 构建与测试## 5. 构建与测试

Go 1.26+、Node 22.12+。以下示例使用 Linux Bash。

```bash
mkdir -p bin
go test ./...
go vet ./...
go build -o bin/anypath-agent ./cmd/agent
(cd web && npm ci && npm run build)
(cd web && PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium --only-shell)
scripts/smoke.sh
```

集成测试需要 OpenSSL、curl 和本机空闲端口 8080，使用临时管理员账号和 Chromium。LOCAL_HTTP=1 仅供本机测试。`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh` 另跑原生层的空间连接测试，需要 Rust 工具链。`anypath-agent` 是官方账号的设备程序，用法见[设备组网](platform.md#设备组网)。

原生客户端内置 Web 页面，从本地空间启动，用户按需连接自己的服务器。不要在前端构建变量中写入私人地址或密钥。macOS 双架构 DMG、Windows NSIS、Linux DEB 与 AppImage、Android APK 的构建和签名见[客户端打包与发布规范](releasing.md)。

## 3. AI 开发工作流

[项目规则](../AGENTS.md) · [现有能力](../openspec/specs/) · [路线图](../ROADMAP.md) · [架构决策](decisions/)

根目录使用 Node.js 22.12+ 和 npm。首次检出运行 `npm ci`，Web 依赖仍在 web/ 独立管理。Codex 从 .agents/skills/ 加载项目技能，无需全局安装。打开 AnyPath 后可以直接说「为设备共享目录的写入创建提案，暂不编码」。明确指定步骤时可依次使用以下技能，后续步骤沿用同一变更名。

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

## 4. 本地开发与发布

首次运行 `npm ci && npm --prefix web ci`。安装第 2 节中的 Go、Node、OpenSSL 和 curl。在 Linux 或 macOS 的 Bash 运行 `npm run dev`，使用终端显示的临时账号及密码访问 http://127.0.0.1:8080/。该命令启动编译后的 Web 和 Go 服务。按 Ctrl+C 结束并清理临时文件。修改前端后可另开终端运行 `npm --prefix web run build` 并刷新页面。开发与冒烟测试共用端口，不要同时启动。

- `npm run check` 检查版本、Go 测试与静态分析、前端类型与格式、规范及工作流。
- `npm run build` 生成 web/dist 和当前系统的 bin/server 和 bin/agent。
- `npm test` 执行 Go 测试和浏览器冒烟测试，需先安装 Playwright Chromium。
- 版本以根 package.json 的 version 为准，正式版为 X.Y.Z，测试版为 X.Y.Z-beta.N。更新后执行 `npm run version:sync` 同步 Web、Tauri、Cargo 和两个 npm 锁文件，再运行检查。
- 生产使用第 1 节的 Compose 配置，.env.example 仅列出字段。不要用开发密钥部署生产环境。

登录后默认打开空间概览。使用 Ctrl+K 或 ⌘K 切换页面，手机点击左上角菜单。外观偏好保存在当前浏览器。

## 5. Windows x64 发布与更新

Windows 10/11 x64 使用当前用户安装，依赖 WebView2。首次启动可直接使用本地工具，或填写 HTTPS 根地址、扫码、导入邀请链接添加自托管空间。客户端会记住上次使用的空间。服务端需支持空间识别。原生端使用内置页面，浏览器与旧客户端需要 Web 资源。发行域名及签名请按[评审指南](platform.md)配置。

### 紧凑窗口
点击侧栏左下角的齿轮打开设置，在页面底部可退出登录。桌面侧栏只显示图标，悬停查看名称，也可按 Ctrl 或 Cmd 加 K 搜索页面，或执行“外观：深色”“切换空间”等命令。外观和空间切换在设置页，标题栏只显示页面标题和连接状态。宽度不超过 850 像素时通过左上角菜单打开文字导航。Windows 版在页面加载完成后隐藏系统标题栏。拖动页眉空白处移动窗口，双击切换最大化，右上角可最小化、最大化或还原、关闭。登录时可拖动表单外的背景。

### HTTP 代理与更新进度
在「设置 → HTTP 代理」打开开关，输入无需认证的 HTTP 代理地址（如 `http://127.0.0.1:7890` 或 `127.0.0.1:7890`），点击「保存并重启」。客户端先通过代理连接当前更新源的版本订阅，禁用更新时只检查代理端口是否可连接。验证失败时保留原配置。地址只保存在本机。默认关闭，开启后应用网页、实时连接和更新请求使用该代理。系统代理配置保持不变。

代理失效时，完全退出客户端，按住 Shift 启动即可临时绕过代理，再到设置修改地址或关闭并保存。设置页区分版本检查、下载进度和验签。检查版本限时 15 秒，下载连续 45 秒未读到数据会超时，单次下载最长 30 分钟。已有任务时手动检查会显示当前进度。

可在仓库根目录执行 `rustc --test --edition=2024 web/src-tauri/src/network.rs -o bin/network-test && bin/network-test` 验证代理解析、模拟隧道与进度。

### 按键重映射
Windows 客户端 1.0.3 起，点击侧栏分隔线下的键盘图标，或按 Ctrl + K 搜索「按键重映射」。若找不到入口，请在插件中心安装并启用此插件。1.0.2 的入口位于设置页。首次使用时打开 Ctrl+Alt+A → Win+Shift+S 右边的开关，点击「保存映射」并核对 Windows 确认框。按下并松开 Ctrl+Alt+A 即可调用系统截图。若提示占用，请先关闭其他软件的同名热键或编辑原组合。

可以添加、修改、停用或删除最多 32 组映射。每侧选择 Ctrl、Alt、Win、Shift 中的至少一个和 A–Z、0–9、F1–F12 中的一个主键，原组合不支持 F12。修改后需保存。已启用的原组合不能重复或用作目标。切换窗口或持续按住超过三秒会取消本次触发。

映射保存在本机应用数据目录的 shortcuts.json，启动时恢复。最小化后仍全局有效，退出进程后释放。若启动时遇到冲突，该项本次停用，设置页显示原因。系统保留热键和管理员权限窗口可能无法触发。普通网页和其他平台不显示此功能。Linux 构建机可运行 `rustc --edition=2024 --test web/src-tauri/src/shortcut_rules.rs -o bin/test-shortcuts && bin/test-shortcuts` 验证组合规则。

### 线上服务

示例部署复用 Nginx 和 Certbot。站点文件见 deploy/anypath.nginx.conf。Nginx 处理 HTTPS、更新文件与证书挑战，反向代理到 127.0.0.1:17842。首次部署请先将 deploy/anypath.nginx.conf 的占位域名替换为实际域名，再同步到站点配置，运行 sudo nginx -t 并重载 Nginx，确保 WebSocket 路径允许升级。Compose 以只读方式挂载发布目录，服务每两秒检查清单是否变更。其他部署需将同一目录只读挂载并把 WINDOWS_MANIFEST 指向容器内的 latest.json，测试渠道另挂载 windows-beta 目录并设置 WINDOWS_BETA_MANIFEST。线上运行以下命令更新服务。更新 Web 页面后浏览器刷新即可。1.0.1 原生客户端的页面随安装包更新。

```bash
docker compose -f compose.yaml -f compose.nginx.yaml up -d --build server
```

生产变量建议存放在仓库外、仅本用户可读的文件中，此时追加 `--env-file 该文件路径`，并用 `-p` 固定项目名。

### 桌面端更新

在 Windows 本地主窗口「设置 → 软件更新」选择官方更新、自托管或禁用更新。默认使用发行包内置的官方渠道，切换工作空间不会切换软件来源。自托管需要独立配置更新清单、安装包和发布公钥，具体步骤见[平台指南](platform.md#选择更新源)。切换来源会重启客户端并清除待安装的更新。

Windows 原生进程启动时检查更新，并通过 /ws/releases 订阅版本号，无需登录。重连后接收当前版本，每 30 分钟通过 HTTPS 补查。登录后打开设置即可查看当前安装版本，点击「检查更新」可手动触发。普通浏览器隐藏该入口。仅从所选来源的固定 HTTPS 路径读取清单并下载安装包，使用插件校验签名与版本。更新就绪时只在应用左下角提示，无需登录，不激活窗口。选「稍后」后，本次运行不再自动提示该版本，可手动重新检查。选「安装并重启」后交由 NSIS 安装并重启。网络或验签错误时跳过本轮。更新签名与 Windows Authenticode 代码签名独立，当前安装程序没有 Authenticode 证书。Windows 真机的安装及跨版本重启仍需验收。

Windows x64 交叉编译、签名和更新发布须分步执行，详见[客户端打包与发布规范](releasing.md)。仅构建时运行 `npm run windows:build`。妥善保管原签名密钥并加密备份，更换公钥后旧客户端无法直接接受新密钥签发的更新。Windows ARM64 使用独立的手动下载入口。
