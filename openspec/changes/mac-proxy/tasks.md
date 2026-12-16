## 1. 原生层

- [x] 1.1 `anypath-space` 新增探测：先在 `space/src/tests.rs` 写失败测试（成功返回原文、经 HTTP 代理、拒绝重定向与非 200、超过 64 KiB 拒绝），再实现 `probe`。验收：`cargo test -p anypath-space`
- [x] 1.2 `network.rs` 在测试构建下各平台可编译，`proxy.rs`、`workspace.rs`、`node.rs`、`updates/desktop.rs`、`lib.rs` 与 `Cargo.toml` 把代理扩到 macOS（Shift 绕过用 `CGEventSourceFlagsState`，WebView 代理仍仅 Windows），注册 `probe_workspace`。验收：`cargo test -p app --lib` 含 `network` 测试；macOS 编译由 CI 构建确认
  - 2026-12-16：实现完成，Linux 上 `cargo test -p app --lib` 9 项通过（含 `network` 两项），`cargo check --target x86_64-pc-windows-gnu` 通过。macOS 分支在 Linux 上无法编译（缺 Apple 工具链），CI 构建（提交 781011e，macOS arm64）成功，编译确认。
- [x] 1.3 权限：`capabilities/windows-network.json` 覆盖 macOS，`allow-workspaces` 加入 `probe_workspace`。验收：`node scripts/official-release.test.mjs`

- [x] 1.4 插件程序下载：先写失败测试 `TestFetchResume`、`TestHostDownloadRetry`、`TestProxied`，再实现续传、重试和 `anypath-agent host -proxy`，`node.rs` 在启用代理时传入。验收：`go test -race ./internal/plugins/ ./cmd/agent/`

## 2. 页面

- [x] 2.1 先写失败测试（`web/proxy.test.mjs`）：模拟 macOS 宿主时探测走 `probe_workspace`、登录页与服务器列表有「网络代理」入口并能保存；无 `read_proxy` 的宿主不显示入口；非 macOS 宿主仍由页面探测
- [x] 2.2 实现：`workspaces.ts` 的 macOS 原生探测，`updates.tsx` 导出入口组件并按平台调整说明，`account.tsx`、`local.tsx` 接入。验收：2.1 通过，`npm --prefix web run build`

## 3. 文档与验收

- [x] 3.1 更新 `docs/setup.md`、`docs/platform.md` 的代理说明。验收：`npm run check`
- [x] 3.2 跑 `npm run platform:test`、`ANYPATH_NATIVE_SMOKE=1 scripts/smoke.sh`、`npm run spec:check`
- [ ] 3.3 macOS 真机：启用代理后加入空间、登录、检查更新、设备加入；Shift 绕过；登录前入口。Windows 真机：登录前入口
  - 2026-12-16：1.0.10-beta.17 的 `darwin-aarch64` 已发布到测试渠道，`verify-channel.mjs` 通过，DMG 在 `clients/1.0.10-beta.17/`。没有真机，待用户确认。Windows 未发版。
