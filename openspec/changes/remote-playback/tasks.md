## 1. 播放地址（Go 设备程序）

- [ ] 1.1 先写 `internal/mesh` 测试：有效播放地址可 GET/HEAD 并带 Range；改动设备、服务、路径或到期时间、超过 12 小时、用于 PUT/DELETE、换了令牌（重启）都被拒绝；`p` 不转发给服务。验收：测试先失败
- [ ] 1.2 实现 `internal/mesh/proxy.go`。验收：`go test ./...`、`go vet ./...`

## 2. 客户端外壳（Rust）

- [ ] 2.1 `web/src-tauri/src/play.rs`：签发播放地址（与 1.1 的签名互相验证的单元测试）、播放器表与查找、启动（地址作为单独参数）。验收：`cargo test`、`cargo check`
- [ ] 2.2 Android：`android-installer` 增加「用其他应用打开」命令（`ACTION_VIEW` + MIME + 选择框）。验收：`cargo check --target aarch64-linux-android` 能编译；真机见 5.3

## 3. 宿主页面与接口

- [ ] 3.1 先写 `web/services.test.mjs` 用例：`anypath.play` 的权限与原生插件本机例外、插件拿不到地址、探测失败时的原因、格式不支持时的提示、外部播放器列表与「复制播放地址」、浏览器版只有下载；`packages/sdk-js` 类型。验收：测试先失败
- [ ] 3.2 实现 `web/src/platform/web/bridge.ts`、`panel.tsx`、新增播放器组件与样式、`packages/sdk-js/anypath-web.d.ts`。验收：3.1 通过，`npm --prefix web run build`、`npm run platform:test`
- [ ] 3.3 `docs/platform.md` 补充接口与播放地址规则。验收：`npm run check`

## 4. 插件（plugins 仓库）

- [ ] 4.1 `files/` 先写测试：有 `anypath.play` 时音视频点击播放、菜单有「播放」和「下载」；没有时仍下载。验收：`files/test.mjs`、`files/browser.test.mjs` 先失败后通过
- [ ] 4.2 实现 `files/main.js`、`logic.js`；「网盘」`drives/browser.test.mjs` 增加播放本机网盘视频。验收：两套测试通过，主仓库 `ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`

## 5. 验收与发布

- [ ] 5.1 端到端：模拟设备上的 MP4 经本机代理与服务器转发两种路径播放并拖动；用 mpv 打开播放地址读取成功（Linux）。验收：记录结果
- [ ] 5.2 发 macOS arm64 与 Windows x64 测试版；客户端发布后上架「文件」「网盘」新版本——上架需用户授权
- [ ] 5.3 真机：Mac 上内置播放 MP4、用 IINA/VLC 打开 MKV；Windows 上内置播放、用 PotPlayer/VLC 打开；Android（如发版）打开方式。由用户试用
