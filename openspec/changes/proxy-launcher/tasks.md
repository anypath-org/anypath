## 1. 插件程序（plugins 仓库 `launcher-service/`）

- [x] 1.1 应用与代理地址的保存：`store.go`。测试在 `launcher_test.go`（地址校验、沿用宿主地址、增改删、重启后可读）。验收：`go test ./...`
- [x] 1.2 启动方案：`launch.go`（环境变量、启动参数、Squirrel）、`mac.go`、`win.go`（命令行与脚本的生成、进程列表解析、内核判断）。先写测试。验收：`go test ./...`
- [x] 1.3 本机接口与 `run` 命令：`service.go`、`main.go`，系统操作隔在 `system_*.go` 后面，用假系统测试已在运行、没有地址、快捷方式的增删。验收：`go test ./...`、`go vet ./...`
- [x] 1.4 三个目标交叉编译；`native.mjs` 支持部分目标与 Windows 无控制台窗口。验收：`build.mjs programs` 成功，「文件」「网盘」的构建不受影响

## 2. 界面（plugins 仓库 `launcher/`）

- [x] 2.1 清单、`index.html`、`main.js`、`style.css`、`build.mjs`。先写 `local.test.mjs`（隔离框架 + 真实程序 + 假系统）。验收：测试通过，电脑与手机宽度截图核对

## 3. 文档与验收

- [x] 3.1 plugins 的 README，主仓库 `docs/platform.md`。验收：`npm run spec:check`、plugins `check.mjs`
- [ ] 3.2 真机：macOS 启动 Discord、Codex 并创建快捷方式；Windows 同样（含 Squirrel 应用）——用户本人操作
- [x] 3.3 上架 1.0.0（用户 2026-12-19 授权）。程序为交叉编译产物，未做 Developer ID 与 Windows 代码签名，与「文件」「网盘」相同

## 4. 应用图标（用户 2026-12-19 提出）

- [x] 4.1 列表在名称前显示应用图标：`launcher-service` 的 `Icon`、`GET /local/apps/<编号>/icon` 与缓存，`launcher/main.js`。测试 `TestIcon`、`local.test.mjs`。验收：`go test -race ./...`、界面测试与截图
- [x] 4.2 上架 1.0.1（用户 2026-12-19 授权）
- [ ] 4.3 真机核对 macOS、Windows 上的图标——用户本人操作

## 5. 插件图标（用户 2026-12-19 指出与按键重映射相同）

- [x] 5.1 客户端图标名单加入 `rocket`（`web/src/platform/sdk.ts`、`modules.ts`），同步 plugins、registry、website、plugin-template 的 SDK 副本。测试 `packages/sdk-js/test.mjs`。验收：`npm run platform:test`
- [x] 5.2 `launcher/manifest.json` 图标改为 `rocket`，版本 1.0.2。验收：`build.mjs manifest` 通过
- [x] 5.3 先发含新图标的客户端，再上架 1.0.2：旧客户端不认识这个图标名，会把整个包当作无效（用户 2026-12-19 授权；macOS arm64 1.0.10-beta.33 先发，Windows 仍为 beta.32）

## 6. 内核识别（用户 2026-12-19 指出 Codex 被判为原生应用）

- [x] 6.1 `mac.go`、`win.go` 改为按 Chromium 必带的文件判断，不再只看框架名。测试 `TestMacChromiumSignals`、`TestWindowsChromiumSignals`。验收：`go test -race ./...`
- [x] 6.2 已添加的 Chromium 内核应用没开启动参数时，列表提示并可一键加上（`flagMissing`）。测试 `TestFlagMissing`、`local.test.mjs`。验收：界面测试与截图
- [x] 6.3 上架 1.0.3（用户 2026-12-19 授权）
- [ ] 6.4 真机确认 Codex 被识别为 Chromium 内核——用户本人操作
