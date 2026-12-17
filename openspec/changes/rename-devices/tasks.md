## 1. 服务端

- [x] 1.1 先在 `cmd/server/devices_test.go` 写改名测试（会话改名、列表与事件更新、空名/超长/控制字符 400、设备凭据改他人 403 改自己 204、跨账号 404），确认失败
- [x] 1.2 实现 `POST /api/devices/{id}/name`（`cmd/server/accounts.go`、`cmd/server/devices.go`）。验收：1.1 通过，`go test ./...`、`go vet ./...`

## 2. 客户端

- [x] 2.1 先在 `web/src-tauri/space/src/tests.rs` 断言 `devices/{id}/name` 放行、非法 ID 拒绝，确认失败后改 `web/src-tauri/space/src/lib.rs`。验收：`cargo test -p anypath-space`
- [x] 2.2 先在 `web/accounts.test.mjs` 写首页改名（浏览器与原生两种传输：改名保存、Esc 取消不发请求、本机菜单只有重命名），确认失败后改 `web/src/platform/devices.tsx`、`web/src/style.css`。验收：测试通过，`npm --prefix web run build`、`npm --prefix web run lint`
- [x] 2.3 更新 `docs/platform.md`。验收：`npm run check`

## 3. 验收

- [x] 3.1 `npm run platform:test`、`scripts/smoke.sh`、`npm run review`、`npm run spec:check`，查看电脑和手机宽度下改名中的卡片截图
- [ ] 3.2 部署服务端后在真机上改名（Windows、macOS、Android）

## 记录

- 2026-12-17：1.1–2.3、3.1 完成。Go 测试（405）、Rust 白名单测试、`web/accounts.test.mjs`（找不到「重命名 NAS」）均先确认失败再实现。`go test ./...`、`go vet ./...`、`cargo test -p anypath-space`、`npm run check`、`npm run platform:test`、`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`、`npm run review`、`npm run spec:check`、`npm --prefix web run lint` 通过。看过 1120 宽浅色（菜单、编辑中）与 380 宽深色的截图；全局 `form` 卡片样式曾套到改名表单上，已用 `form.device-rename` 覆盖。
- 3.2 2026-12-17（用户授权）：官方空间 `anypath-space` 已重建（提交 f1f350e，切换前备份账号库到 `~/.local/share/anypath/backup/space-accounts-20261217-171146.db`），`server check` 通过，`POST /api/devices/{id}/name` 未登录返回 401；客户端随 1.0.10-beta.26 发布。尚未真机验证。
- 2026-12-17：macOS arm64 测试版 1.0.10-beta.26（含设备改名、系统标志、文件插件合并）由 CI 运行 50018016704（提交 38377ce）构建，包体摘要与 arm64 架构核对通过，更新包签名后推送测试渠道，`scripts/verify-channel.mjs` 通过；DMG 放入下载站 `clients/1.0.10-beta.26/`，线上摘要 38ba8151…2e668f65 一致；正式渠道仍为 1.0.9。仅 ad-hoc 签名，未公证，未做真机验证。Windows 与 Android 仍为 beta.22。
