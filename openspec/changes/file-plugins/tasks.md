## 1. 决策与文档

- [x] 1.1 写 `docs/decisions/0011-plugin-boundary.md`（本体管谁能碰什么、插件管拿来做什么、服务模型），`docs/platform.md` 增加原生插件与服务权限章节。验收：`npm run spec:check`、`npm run review`（0011 已写；`docs/platform.md` 新增「设备服务权限」「API 1 原生插件」并改写设备组网段落；`spec:check`、`npm run review` 通过）

## 2. 原生插件运行环境

- [x] 2.1 `internal/plugins`：Go 端签名信封与 ECDSA 验证、`native` 清单校验（程序 URL 域名、目标平台、服务名、官方发布者）。先写 `internal/plugins/verify_test.go`，用 `packages/sdk-js/sign.mjs` 生成的测试包与篡改包。验收：`go test ./internal/plugins/...`（`go test ./internal/plugins/` 通过，含 `-race -count=3`）
- [x] 2.2 `internal/plugins`：下载程序、校验字节数与 SHA-256、原子落盘，摘要不符时不保存。验收：`go test` 覆盖规范「程序被篡改」（`fetch_test.go` 覆盖篡改与复用，通过）
- [x] 2.3 `internal/plugins`：启动、令牌、端口回报、退避重启、连续失败停止、停用与卸载、按空间切换。用测试插件程序（`internal/plugins/testdata/echo`）验证。验收：`go test` 覆盖规范「程序崩溃」「切换空间」「未启用组网的空间」（`host_test.go` 用 echo 测试插件覆盖崩溃退避、连续失败停止、切换空间、服务名冲突，通过）
- [x] 2.4 `cmd/agent` 插件宿主模式：客户端启动即运行，按当前空间启停插件；空间启用组网且有设备凭据时在同一进程启动账号节点并挂接插件服务。`web/src-tauri/src/node.rs` 改为启动时拉起宿主进程、切换空间时通知。验收：`go test ./cmd/agent/...`；`npm run platform:test` 断言切换空间时宿主收到通知（`go test ./cmd/agent/` 的 TestHostProtocol 通过；切换空间通知在 `web/accounts.test.mjs` 断言 `plugins_space`；`cargo build` Linux 桌面通过，Android 未编译检查）
- [x] 2.5 `cmd/agent`：`plugin install|list|remove|exec`，安装源为官方市场 `registry-v1.json` 与历史包。先写 `cmd/agent/plugin_test.go`（模拟市场）。验收：`go test ./cmd/agent/...`，规范「服务器安装插件」（`plugin_test.go` 模拟市场覆盖安装确认、冲突、篡改、历史包、exec、remove，通过）
- [x] 2.6 `web/src/platform/sdk.ts`：`native` 清单类型与校验、非官方发布者拒绝、Android 与浏览器显示不支持；插件页安装提示与错误状态。`web/src-tauri/src/node.rs` 把已验证包交给设备程序安装、启停。验收：`npm run platform:test` 新增用例覆盖规范「其他发布者」「Android 与浏览器」「不支持的平台」，`npm --prefix web run build`（用例放在新增的 `web/services.test.mjs`，已并入 `npm run platform:test`；`npm --prefix web run build` 通过）
- [x] 2.7 原生插件设置界面：复用网页视图，桥接增加 `anypath.local` 与 `anypath.pickDirectory`，经 `node` 通道转发到插件 `/local/`。验收：`web/webview.test.mjs` 用测试插件往返本机接口；`go test` 覆盖规范「远程访问本机接口」（本机接口与 pickDirectory 往返在 `web/services.test.mjs` 验证，网页视图调用 local 被拒；「远程访问本机接口」由 TestHostProtocol 覆盖）

## 3. 设备服务路由

- [x] 3.1 `internal/mesh`：服务表由 `info` 与插件服务组成，服务名规则与冲突拒绝，`/svc/info` 列出服务；`X-AnyPath-Peer` 注入。验收：`go test ./internal/mesh/...` 覆盖规范「列出设备服务」「服务名冲突」（`go test ./internal/mesh/` 通过，含 testcontrol 组网测试）
- [x] 3.2 `internal/mesh/proxy.go` 与组网对端：放开 `PUT`、`POST`、`DELETE`，转发请求体与新增请求头，请求体上限 64 MiB。验收：`go test` 覆盖规范「经组网上传」「跨账号访问」（经组网 PUT 与跨账号用例通过；请求体上限 TestServiceBodyLimit）
- [x] 3.3 `cmd/server/devices.go`：转发写方法与请求体，上行限速与计入月流量。验收：`go test ./cmd/server/...` 覆盖规范「经服务器转发上传」与超限 429（`go test ./cmd/server/` 覆盖 PUT/POST/DELETE 转发、上行限速、计量与 429）
- [x] 3.4 网页插件 `services` 权限：清单字段、安装与升级比较、桥接 `devices`、`call`、`save`、`ready().platform`；桌面与 Android 经本机代理，浏览器经转发。`packages/sdk-js/anypath-web.d.ts` 与 `examples/` 同步。验收：`web/webview.test.mjs` 覆盖规范「未声明的服务」「保存大文件」「未启用组网的空间」，`npm run platform:test`（用例在 `web/services.test.mjs`；d.ts 与 `examples/device-tool` 已同步）

## 4. 文件服务插件（插件仓库 `files-service/`）

- [x] 4.1 共享配置、本机接口 `/local/shares` 与命令行 `share list|add|remove|mode`，导入旧 `shares.json`。先写测试。验收：`go test`（插件仓库）覆盖规范「远程修改共享」「服务器设置共享」「升级后」（插件仓库 `go test -race` 通过）
- [x] 4.2 读取：共享列表、目录列表、Range，隐藏回收站与临时文件。验收：`go test` 覆盖规范「按位置读取」（同上）
- [x] 4.3 写入：分块断点上传、`If-None-Match`、新建文件夹、移动改名、只读拒绝、文件名规则、越界拒绝。验收：`go test` 覆盖规范「写入」「路径安全」全部场景（同上）
- [x] 4.4 回收站：删除与覆盖入回收站、本机列出与还原、30 天清除、7 天临时文件清除。验收：`go test` 覆盖规范「还原误删」「覆盖上传」（同上）
- [ ] 4.5 设置界面（共享列表、选择目录、只读读写、回收站还原）与构建脚本：五个目标交叉编译、上传 `releases.anypath.org/plugins/`、生成并签名清单。验收：插件仓库 `check.mjs`；Linux 桌面测试版实际安装并在设置界面添加共享（受阻：设置界面、五目标交叉编译与清单生成已完成，`check.mjs` 通过；Linux 桌面测试版实际安装需图形环境和已签名上传的程序，上传须用户授权发布，未做）
  - 2026-12-16（用户授权上架）：文件服务 1.0.0 五个目标已交叉编译并上传到 `https://releases.anypath.org/plugins/org.anypath.business.fileservice/1.0.0/`，逐个下载比对摘要一致；下载站 Nginx 新增 `/plugins/` 放行。文件服务与文件管理 1.0.0 用业务发布者密钥签名，写入 registry `history/`，官网已重新构建并部署，`registry-v1.json` 含两个新包。未改动的正式构建 `anypath-agent` 在 Linux 上从线上市场安装成功（验签、下载、校验、`share add`）。与发行规范的差异：macOS 程序没有 Developer ID 签名和公证（arm64 为 Go 链接器的 ad-hoc 签名），Windows 程序未做 Authenticode 签名。桌面图形界面中的安装与设置界面添加共享仍待真机确认，本项保持未勾选。

## 5. 文件管理插件（插件仓库 `files/`）

  - 2026-12-16：用户在 Mac 上安装文件服务后看到「插件程序正在启动」，添加共享返回「插件未运行」。下载站日志显示该机的 `macos-arm64` 程序在截图前约一分钟才传完，判断当时仍在下载；未在该机上直接确认。已让下载期间显示「正在下载」并给出相应提示（提交 bc18a09，回归测试 `TestHostDownloading`），1.0.10-beta.16 的 `darwin-aarch64` 已发布到测试渠道，`verify-channel.mjs` 通过，DMG 在 `clients/1.0.10-beta.16/`。待用户确认下载完成后程序能启动并可添加共享。
- [x] 5.1 设备与共享列表、目录浏览、排序、面包屑、离线与转发路径提示、图片与文本预览、下载。验收：`files/browser.test.mjs`（模拟宿主与文件服务）覆盖规范「设备离线」「下载」（`files/test.mjs` 与 `files/browser.test.mjs`（真实文件服务程序）通过）
- [x] 5.2 上传队列（分块、续传、同名选择）、新建文件夹、改名、删除确认；只读共享与 Android 隐藏写操作。验收：`browser.test.mjs` 覆盖规范「上传同名文件」「经服务器转发写入」「Android 打开读写共享」（同上）

## 6. 移除本体内置文件服务

- [x] 6.1 删除 `internal/mesh/files.go`、`node_shares`、`AnyPathNodeShares`、设置页共享目录、`anypath-agent share`、「我的设备」目录浏览；「我的设备」显示设备提供的服务。改写 `device-mesh` 变更中「只读文件服务」需求指向本变更。验收：`go test ./...`、`go vet ./...`、`npm run check`、`npm run platform:test`、`npm run spec:check`（`device-mesh` 的「只读文件服务」改为「设备服务入口」并指向本变更；`go test ./...`、`go vet ./...`、`npm run check`、`npm run platform:test`、`spec:check` 均通过）

## 7. 验收与发布

- [x] 7.1 `scripts/smoke.sh`（`ANYPATH_NATIVE_SMOKE=1`）增加：测试账号下两台模拟设备，一台装文件服务插件共享读写目录，另一台经组网和经服务器转发各上传、下载、删除、还原一次。验收：脚本通过（新增 `scripts/files-smoke.mjs`，由 `local.sh smoke` 在 `ANYPATH_NATIVE_SMOKE=1` 时运行：本机第二台服务器 + 模拟 Headscale API，两台模拟设备经「设备代理」和「网页会话的服务器转发」各上传（分两块）、下载、Range、删除、还原一次，通过。本机无真实控制面，设备代理实际回落到服务器转发；真实组网直连路径由 `go test ./internal/mesh` 的 testcontrol 用例覆盖）
- [x] 7.2 `docs/releasing.md` 增加原生插件程序的构建、签名与上传步骤；用户指南增加文件管理说明。验收：`npm run review`、网站测试（`docs/releasing.md` 新增「原生插件程序」；`../docs/guide.html` 新增「在设备之间管理文件」；`npm run review` 与 website `test.mjs`、构建通过）
- [ ] 7.3 真机：Windows、macOS 共享读写目录，Android 与浏览器查看和下载，记录直连、中继、转发路径与 Gatekeeper、Defender 表现。验收：记录写入本任务；未覆盖的平台注明（受阻：本环境无 Windows、macOS、Android 真机，未覆盖）
  - 2026-12-16：客户端 1.0.10-beta.12 的 macOS 双架构已发布到测试渠道，官方空间服务端已切换（见 self-hosted-mesh 6.2）。文件服务与文件管理插件尚未签名上传和上架，mac 上暂时无法安装。
  - 2026-12-16：用户确认 Mac（1.0.10-beta.17）上文件服务可添加共享。Android arm64 首次用含文件插件的代码构建时编译失败（`service_save` 用的 `reqwest` 未在 Android 声明），已修复（提交 d2e3fa3）；1.0.10-beta.17 的 APK 已签名（证书与此前发行一致）并放到 `clients/1.0.10-beta.17/`，未推送到更新渠道。待用户在 Android 真机上确认浏览与下载。
  - 2026-12-16：用户反馈 Android beta.17 打开数秒后闪退。在 CI 模拟器用 x86_64 原生构建和临时账号登录复现：登录后自动加入设备组网，网络库因 Android 进程没有主目录、缓存目录和可写临时目录而 panic（`logpolicy.LogsDir`）。修复为启动前把 `TS_LOGS_DIR`、`TMPDIR` 指到设备目录内（测试 `TestLibrary`）；修复后模拟器登录 12 秒显示「设备网络 已连接」，持续 60 余秒未崩溃。arm64 包经 ARM 指令翻译的模拟器无法运行设备库，真机仍待用户确认。beta.18 的 APK 已签名放到 `clients/1.0.10-beta.18/`，未推送更新渠道。临时账号、CI 变量和调试分支已清理。
  - 2026-12-16：用户确认 Android beta.18 不再闪退，但页面标题与状态栏重叠（Android 15 起内容延伸到系统栏后方）。Android 外壳改为按系统栏、刘海和键盘的边距缩进内容，底色随主题（提交 6da82d5 的前一提交）；Android 15 模拟器截图确认浅色、键盘、深色三种情况正常。1.0.10-beta.19 的 APK 已签名放到 `clients/1.0.10-beta.19/`，未推送更新渠道。真机浏览与下载仍待用户确认；用户截图中设备网络为「连接中」（手机开着 VPN），待观察。
  - 2026-12-16：用户在 Android beta.19 打开文件管理提示「当前系统无法安全运行此类插件」。原因是 Android 的命令通道不向隔离框架回送结果，隔离检查收不到答复便判为不安全。检查改为由框架带一次性标记调用，收不到答复时向原生层确认该标记未到达才放行（提交 38bab43）；Android 15 模拟器（x86_64 本机构建）确认隔离框架的调用未被执行、检查通过。Android arm64 测试包 1.0.10-beta.20（提交 f3e9f0f）已签名并上传下载站，未推送更新通道；真机上浏览与下载文件仍待用户确认。
  - 2026-12-16：按用户要求发布 Windows x64 1.0.10-beta.20（提交 b3eaa60，上一版为 beta.11）：发行机交叉编译，更新签名、版本、完整性与清单检查通过，已推送测试版更新通道并放入下载站，正式通道未变。包含 beta.12 以来的全部改动（文件插件、登录前代理入口、插件程序下载续传重试并走应用内代理）。未在 Windows 真机安装验证。
  - 2026-12-16：用户在 Windows beta.20 的文件服务设置界面点「添加共享」无反应。原因是界面依赖表单提交，而隔离框架没有 allow-forms，WebView2（Chromium）直接拦截提交且不触发事件，macOS 的 WebKit 不拦截所以此前未暴露。插件改为按钮点击与回车直接添加，并新增隔离框架内的 Chromium 回归测试（plugins 仓库 files-service/settings.test.mjs，修复前失败）。经用户授权上架文件服务 1.0.1：程序沿用 1.0.0 的同一批文件（摘要一致），只改设置界面；程序地址与市场目录均已在线核对。Windows 真机上添加共享仍待用户确认。
  - 2026-12-16：用户确认 Windows 添加共享成功、Android 能浏览 PC 的共享，但 Android 点「下载」无反应。两处原因：客户端把文件存进应用私有目录（Tauri 的 download_dir 在 Android 上不是公共下载目录），系统文件管理器看不到；传输列表在页面最底部，列表长时不可见。客户端改为先写入应用缓存，再由原生层经媒体库存入系统「下载」文件夹（提交 ffc636d，需 Android 10 及以上）；Android 15 模拟器上用临时探针确认文件出现在 /sdcard/Download、重名自动改名，未在模拟器上走完整的设备下载链路。经用户授权上架文件管理 1.0.1（传输列表固定在底部、Android 提示保存位置，新增断言修复前失败）。Android arm64 测试包 1.0.10-beta.21 已签名上传下载站，未推送更新通道；真机下载仍待用户确认。
