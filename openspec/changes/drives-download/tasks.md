## 1. 插件程序（plugins 仓库 `drives-service/`）

- [x] 1.1 任务保存与校验：`tasks.go`，`tasks_test.go`。验收：`go test ./...`
- [x] 1.2 扫描、下载、两种方式、续传、防误删：`sync.go`、`fetch.go`、`trash.go`，先写 `sync_test.go`（真实 WebDAV，含断线、目录读取失败、变空、改名、大小写冲突）。验收：`go test -race ./...`、`go vet ./...`
- [x] 1.3 调度、暂停、进度、随网盘修改和移除联动：`runner.go`；本机接口与命令行。验收：`go test -race ./...`
- [x] 1.4 五个目标交叉编译，许可检查

## 2. 界面（plugins 仓库 `drives/`）

- [x] 2.1 「自动下载」列表、表单、网盘目录选择、本地回收站：`local.html`、`downloads.js`、`local.css`。先写 `downloads.test.mjs`（真实程序）。验收：测试通过，电脑与窄窗口截图核对

## 3. 文档与验收

- [x] 3.1 plugins README、主仓库 `docs/platform.md`。验收：`npm run check`、`npm run spec:check`
- [x] 3.2 上架 1.1.0——需用户授权
- [ ] 3.3 真机：PikPak 离线下载后自动下载到 Mac、Windows
- [x] 3.4 检查不唤醒本地磁盘：网盘没变化时不访问本地文件夹，「保持一致」不再补回本地删掉的文件，回收站清理改为每天一次（`drives-service/sync.go`、`runner.go`、`drives/downloads.js` 文案）。先改 `sync_test.go` 的 `TestMirror`、`TestMissingLocalFolder` 为失败测试。验收：`go test -race ./...`、`go vet ./...`、`drives/downloads.test.mjs`

## 4. 去掉本地回收站（2026-12-20）

- [x] 4.1 先改测试：`sync_test.go`（`TestMirror` 替换与删除后不留 `.anypath-trash`、`Removed` 只计删除、`/local/trash` 不存在；新增 `TestOldTrashRemoved`）、`service_test.go`（替换不计删除）、`drives/downloads.test.mjs`（说明无法找回、「删除 1 个」、没有回收站）。验收：Go 测试先失败（编译失败）
- [x] 4.2 实现：删除 `trash.go`，新增 `legacy.go`（启动时清理早期回收站）；`sync.go` 删除和替换直接生效；`local.go` 去掉 `/local/trash`；`runner.go` 去掉每日清理；`downloads.js`、`local.html` 去掉本地回收站并改文案。验收：`go test -race ./...`、三系统 `go vet`；`drives/local.test.mjs`、`downloads.test.mjs`、`browser.test.mjs` 通过
- [x] 4.3 上架网盘 1.4.0。2026-12-20：五个程序（未做 Authenticode/Developer ID 签名）放到 `plugins/org.anypath.business.drives/1.4.0/` 并下载比对，签名指纹 `fd499c34…`；市场与使用指南已替换（备份 `/var/www/.anypath-portal-old-drives-1.4.0-20261220-215716`）；plugins 1b8c0b9、registry、docs 已推送。未真机验证

## 记录

- 2026-12-17：第 1、2 组和 3.1 完成。`go test -race`、`go vet` 通过，覆盖 WebDAV（进程内服务器，含断线续传、服务器不支持续传、目录读取失败、目录变空、磁盘空间不足）、S3（rclone 自带服务器，含 MD5 核对）和 SMB（Samba 容器，手动运行）。文件改名跟随只用模拟的 ID 测过。界面测试 `drives/downloads.test.mjs`（真实程序）和原有的网盘、文件界面测试通过，宽窄窗口截图已核对。五个目标交叉编译 27–31 MB，清单可生成，许可检查通过。未验证：PikPak 真实账号、几十 GB 的大文件、Windows 与 macOS 实机（文件名转换、文件被占用、睡眠唤醒）。
- 2026-12-17（用户授权「上架吧」）：3.2 网盘 1.1.0 五个程序（未做 Authenticode/Developer ID 签名）上传到 `releases.anypath.org/plugins/org.anypath.business.drives/1.1.0/`，逐个下载核对字节数与 SHA-256。上架前在 Linux 隔离目录用 `anypath-agent` 和线上程序试跑：运行中从 1.0.0 升级，账号保留，自动下载新文件，移走的文件不再下载。`registry-v1.json`、`plugins.html`、使用指南已上线，从线上市场安装得到 1.1.0。
- 2026-12-18（用户「只增量更新就行了」）：3.4 完成。`TestMirror`（本地删掉后不再下载）和 `TestMissingLocalFolder`（两种方式下网盘没变化时把本地文件夹移走仍检查成功、不建文件夹；网盘有变化时报文件夹不存在、记录不变，恢复后补下）先失败后通过；`go test -race`、`go vet` 通过。临时目录和回收站读取属于无报错的访问，靠代码审查确认，没有自动化测试。系统缓存命中时读取文件信息本来就未必转动硬盘，实际休眠效果未在外接硬盘实机上测。
