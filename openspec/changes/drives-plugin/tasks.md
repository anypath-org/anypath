## 1. 插件程序（plugins 仓库 `drives-service/`）

- [x] 1.1 账号保管：`store.go`、`vault.go`，实现 rclone 的配置存储接口。先写 `store_test.go`（落盘内容无明文、重启后可读、钥匙串读不到时不覆盖、改名与移除、令牌回写）。验收：`go test ./...`
- [x] 1.2 网盘连接：`drive.go`，四种类型的字段与校验、连接验证、按网盘代理、错误归类。先写测试（WebDAV、S3 用进程内 `rclone serve` 或假服务器，代理用计数代理）。验收：`go test ./...`
- [x] 1.3 设备服务：`service.go`，浏览、按范围读取、上传（暂存、续传、后台写入与进度）、新建、改名、删除、只读拒绝。先写 `service_test.go`。验收：`go test ./...`、`go vet ./...`
- [x] 1.4 本机接口与命令行：`local.go`、`main.go`（`add`、`list`、`remove`、`mode`，密码从标准输入读取）。先写测试。验收：`go test ./...`
- [x] 1.5 SMB 对真实 Samba 验证（容器，测试默认跳过）；五个目标交叉编译

## 2. 界面（plugins 仓库）

- [x] 2.1 `files/` 抽出 `product.js`，行为不变。验收：`files/test.mjs`、`browser.test.mjs`、`local.test.mjs`，主仓库 `scripts/files-smoke.mjs`
- [x] 2.2 `drives/`：清单、`product.js`、`local.js`（添加、修改、移除）、`build.mjs`。先写 `local.test.mjs`、`browser.test.mjs`（真实程序，后端为本地 WebDAV）。验收：测试通过，电脑与手机宽度截图核对

## 3. 文档与验收

- [x] 3.1 plugins 的 README、NOTICE，主仓库 `docs/platform.md`。验收：`npm run check`、`npm run spec:check`
- [ ] 3.2 PikPak 真实账号：登录、浏览、下载、上传，用户本人操作
- [x] 3.3 上架 1.0.0（需 1.0.10-beta.27 客户端）——需用户授权
- [ ] 3.4 真机：macOS、Windows 添加网盘，浏览和下载

## 4. 只在本机使用（用户 2026-12-18 决定）

- [x] 4.1 `drives-service/`：服务路径要求本机钥匙，其余回答不存在。先写 `TestOtherDevicesSeeNothing`。验收：`go test -race ./...`
- [x] 4.2 `drives/`、`files/main.js`：只列本机网盘，去掉设备名与连接方式；清单去掉 `platforms`，版本 1.2.0。验收：网盘与文件的全部界面测试
- [x] 4.3 上架 1.2.0——需用户授权

## 5. 不再申请设备服务权限（用户 2026-12-18 决定）

- [x] 5.1 客户端：原生插件连接本机上自己的程序不需要 `services` 权限（`web/src/platform/web/panel.tsx`、`services.ts`）。先写 `web/services.test.mjs`。验收：`npm run platform:test`
- [x] 5.2 `drives/manifest.json` 去掉权限，版本 1.2.1。验收：`drives/browser.test.mjs` 断言安装后没有权限一栏且功能正常
- [x] 5.3 客户端发布后上架 1.2.1——用户已授权

## 记录

- 2026-12-17：技术验证结果见 design.md。
- 2026-12-17：第 1、2 组和 3.1 完成。程序测试覆盖 WebDAV（进程内服务器）、S3（rclone 自带的 S3 服务器）和 SMB（Samba 4.23 容器，手动运行），`go vet`、`-race` 通过；五个目标交叉编译，27–31 MB，`build.mjs manifest` 生成的清单通过客户端 SDK 校验。界面测试 `drives/local.test.mjs`、`drives/browser.test.mjs`（浏览器与 Android 宽度，真实程序）通过，截图已核对。「文件」抽出 `product.js` 后原有测试和主仓库 `ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh` 通过。PikPak 只用不存在的账号验证到「账号或密码错误」。未验证：PikPak 真实账号的浏览与传输、阿里云等具体 S3 服务商、Windows 凭据管理器和 macOS 钥匙串的实机读写、任何真机。
- 2026-12-17（用户授权）：3.3 网盘 1.0.0 五个程序（未做 Authenticode/Developer ID 签名）上传到 `releases.anypath.org/plugins/org.anypath.business.drives/1.0.0/`，逐个下载核对字节数与 SHA-256；签名包经客户端 SDK 与 Go `plugins.Verify` 验证，`registry-v1.json`、`plugins.html` 和使用指南已上线。在 Linux 上用 `anypath-agent` 从线上市场安装，设代理方式、添加本地 WebDAV、移除均通过（占位凭据，隔离目录）。四个仓库的 SDK 副本已同步。
- 2026-12-18：4.1、4.2 完成。程序测试确认没有钥匙的列表、读取、上传、删除都返回不存在且不改动文件；界面测试在模拟的桌面宿主中运行，账号内另有一台装了「网盘」的电脑时不显示也不请求它。「文件」共用的 `main.js`、`logic.js` 行为不变，测试通过，无需重新上架。
- 2026-12-18（用户授权「上架吧」）：4.3 网盘 1.2.0 五个程序（未做 Authenticode/Developer ID 签名）上传并逐个下载核对。上架前在 Linux 隔离目录用 `anypath-agent` 和线上程序从 1.1.0 升级，账号与自动下载任务保留并继续下载。`registry-v1.json`、`plugins.html`、使用指南已上线，从线上市场安装得到 1.2.0。
- 2026-12-18（用户授权）：第 5 组完成。macOS arm64（CI 构建，提交 1fd64d5）与 Windows x64 1.0.10-beta.29 先推送测试渠道，`verify-channel.mjs v1.0.10-beta.29` 两个平台均通过，再上架网盘 1.2.1；旧客户端装 1.2.1 会打不开网盘里的文件，因此不能反过来。1.2.1 上架前在 Linux 隔离目录从 1.2.0 升级，账号与自动下载任务保留；从线上市场安装得到 1.2.1。Mac 未公证，Windows 无 Authenticode，未做真机验证。
