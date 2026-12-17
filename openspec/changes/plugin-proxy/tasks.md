## 1. 设备程序

- [x] 1.1 先写失败测试：`internal/plugins/verify_test.go`（`network`）、`host_test.go`（跟随、走代理、直连的环境变量，只重启改动的插件，`proxy` 无地址时停止）、`cmd/agent/plugin_test.go`（`plugin network`）
- [x] 1.2 实现 `internal/plugins/{verify,host}.go`、`cmd/agent/{host,plugin}.go`。验收：`go test ./...`、`go vet ./...`

## 2. 原生层

- [x] 2.1 `proxy.rs` 扩到 Linux，拆出可测的保存规则（是否需要验证、清空、无效地址）和启动时的规范化并先写测试；`node.rs` 把 `proxy` 换成地址；`Cargo.toml`、`lib.rs`、`workspace.rs`、`updates/desktop.rs`、能力文件同步。验收：`cargo test -p app --lib`，`cargo check --target x86_64-pc-windows-gnu`，`node scripts/official-release.test.mjs`；macOS 由 CI 构建确认

## 3. 页面

- [x] 3.1 先写失败测试：`web/proxy.test.mjs`（地址与开关分开、Linux 入口与原生探测）、新建 `web/plugin-proxy.test.mjs`（选项显示条件、只传选择、升级保留、无地址时禁用）并入 `platform:test`
- [x] 3.2 实现 `updates.tsx`、`sdk.ts`、`modules.ts`、`native.ts`、`market.tsx`、`workspaces.ts`、`style.css`。验收：3.1 通过，`npm --prefix web run build`、lint

## 4. 文档与验收

- [x] 4.1 更新 `docs/setup.md`、`docs/platform.md`。验收：`npm run check`、`npm run spec:check`
- [x] 4.2 `npm run platform:test`、`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`、`npm run review`；电脑和手机宽度截图；用真实 HTTP 代理验证插件程序请求经过代理
- [ ] 4.3 真机：Windows、macOS 只存地址后 AnyPath 直连、插件走代理（待有联网的原生插件）

## 记录

- 2026-12-17：1.1、2.1、3.1 的测试均先确认失败再实现。`go test ./...`、`go vet ./...`、`cargo test -p app --lib`（11 项）、`cargo check --target x86_64-pc-windows-gnu`、`npm run check`、`platform:test`、`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`、`npm run review`、`spec:check`、web lint 通过。macOS 编译待 CI 构建确认。
- 4.2 真实代理：临时插件程序用 Go 默认客户端请求 `https://releases.anypath.org`，经本机 CONNECT 代理计数，跟随 0 条、走代理 1 条、直连不再增加，三次均返回 200（临时测试未入库）。
- 真实 Linux 调试版客户端（xvfb）：只存地址时代理没有收到任何连接；打开开关后更新请求经过代理；启动页显示「网络代理」入口。未在该客户端里点击保存。
- 看过设置页（1080、380 宽浅色）与插件详情（1080 浅色、380 深色）截图。
- 源码包白名单补登 `logos.tsx`、`replace.test.mjs`（此前两次变更遗漏，脱敏源码包缺文件）和 `plugin-proxy.test.mjs`。
- 目前没有声明 `network` 的正式插件，选项要等第一个联网插件（PikPak）才会出现。plugins、registry、website、plugin-template 仓库的 SDK 副本在上架该插件时同步。
- 2026-12-17：随 macOS arm64 测试版 1.0.10-beta.27 发布。CI 运行 50046797676（提交 7cfa08b）构建，摘要、标识与 arm64 架构核对通过，更新包签名后推送测试渠道，`scripts/verify-channel.mjs` 通过；DMG 在下载站 `clients/1.0.10-beta.27/`，线上摘要 47514947…91dd770 一致；正式渠道仍为 1.0.9。仅 ad-hoc 签名，未公证，4.3 真机仍未验证。Windows 与 Android 仍为 beta.22。
