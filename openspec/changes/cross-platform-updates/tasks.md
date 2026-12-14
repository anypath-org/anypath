## 1. 更新源与清单

- [x] 1.1 `web/src-tauri/update-source`：新增 `Target`（七个清单条目及安装包名），把 `Feed::package`、`validate_manifest` 改为按条目工作，新增 `verify_package`（签名与版本绑定）。在 `src/tests.rs` 先写失败测试，覆盖地址、渠道、缺失条目、错误签名和版本不符。验收：`cargo test -p anypath-update-source`
- [x] 1.2 `scripts/update-release.mjs`：给出条目与文件名映射，生成完整清单，验证签名的版本绑定，同时提供命令行入口。`windows-release.mjs`、`windows-release.test.mjs` 改为复用它。新增 `scripts/update-release.test.mjs` 并加入 `npm run check`。验收：脚本测试通过
- [x] 1.3 `scripts/sign-updates.sh`：在发行机汇集七个更新包，为六个新增包生成签名，并输出 `bin/updates/X.Y.Z/`。用临时密钥演练。验收：生成的清单能通过 1.2 的校验

## 2. 桌面客户端

- [x] 2.1 `Cargo.toml`、`src/lib.rs`：更新相关依赖与模块改为桌面平台编译（Linux 使用 vendored OpenSSL），非 Windows 平台注入官方 updater 配置，代理拆分为 `Network::direct()`。验收：`cargo check --target x86_64-pc-windows-gnu -p app`；Linux、macOS 的编译由 CI 试打包确认。（本机检查 Windows 目标通过；macOS、Linux 首轮试打包暴露 `cancel_shutdown` 门控和 `BundleType` 路径两处错误，已修复，CI 运行 49249004548 六个目标均编译通过；Linux 二进制不再依赖系统 libssl，内含 OpenSSL 3.6.3）
- [x] 2.2 `src/updates`：按平台选择条目，DEB 只提示，macOS/Linux 安装后重启，来源校验允许 `tauri://localhost`。验收：同 2.1，并通过 `cargo test` 中的纯函数测试。（`bundled_origins` 等 app crate 单元测试只完成编译检查，CI 不运行 app crate 测试）
- [x] 2.3 权限：新增 `capabilities/updates.json`，删除 `windows-updates.json` 与 `update-source.json`，`windows-network.json` 只保留代理读写。同步修改 `official-release.test.mjs`、`release-profile.test.mjs`。验收：相关脚本测试通过
- [x] 2.4 `update-notice.js`：允许各平台本地来源，Android 按钮文案为「安装」。验收：`node web/update-notice.test.mjs`
- [x] 2.5 `web/src/updates.tsx`：移除手动升级分支，进度轮询不再依赖代理，加入 `manual` 状态与官网下载入口，Android 保存来源后提示重新打开。`web/smoke.mjs` 与 `web/update-source.test.mjs` 先写失败用例。验收：`npm --prefix web run build`、smoke 与相关测试通过

## 3. Android

- [x] 3.1 新建插件 `web/src-tauri/android-installer`（Rust 接口、build.rs、Kotlin `fetch`/`install`、`REQUEST_INSTALL_PACKAGES`）。验收：CI 的 Android 构建通过，`aapt dump permissions` 含该权限。（CI 构建通过；APK 清单含 REQUEST_INSTALL_PACKAGES，dex 含 `org.anypath.installer.InstallerPlugin`）
- [x] 3.2 `src/updates` 的 Android 部分：定时检查、下载、`verify_package` 验签、待安装状态、授权提示。验收：`cargo check --target aarch64-linux-android -p app` 或 CI 构建通过。（本机无 NDK，以 CI 构建为准）

## 4. 打包、发布与文档

- [x] 4.1 `scripts/package-client.sh`：macOS 额外生成 `.app.tar.gz` 并校验内容。验收：CI 工件包含两个 tar.gz，解包后为 `AnyPath.app`。（两个架构的归档首项均为 `AnyPath.app/`，无 `._` 文件，含主程序 `Contents/MacOS/app`）
- [x] 4.2 `scripts/publish-updates.sh`（`windows:publish` 改为别名）：发布七个更新包，并用临时目录演练正式和测试渠道。`verify-channel.mjs` 校验全部条目，同步 `release-profile.test.mjs`。验收：演练和脚本测试通过
- [x] 4.3 下载站 Nginx（`deploy/anypath.nginx.conf`、infrastructure 示例）放行新文件名。验收：`nginx -t` 测试配置通过。（规则已用正则用例核对；`deploy/anypath.nginx.conf` 已放行整个更新目录无需改动；线上配置在获准发布时修改并运行 `nginx -t`）。线上 1.0.10-beta.1 发布时加入同一规则，`nginx -t` 通过后平滑重载
- [x] 4.4 文档：`docs/releasing.md`、`docs/platform.md`、docs 仓库软件更新说明，以及 `scripts/source-files.txt`。验收：`npm run review`、`npm run spec:check`

## 5. 试打包与验收

- [x] 5.1 用测试版号在临时分支跑全平台 Client packages，下载后完成签名演练和清单生成，结束后删除公开工件。验收：七个更新包均通过 `update-release.mjs` 验证。（1.0.10-beta.1，CI 运行 49249004548，提交 5222dc3；Windows x64 本机构建；APK 证书 757e8efa…5ff8b 与上版一致；八包检查和七个更新签名均通过；公开工件和临时分支已删除）
- [ ] 5.2 真机：macOS（Intel、Apple Silicon 各一台）从测试版 A 自动升级到测试版 B，覆盖 `/Applications` 和用户目录两种位置，确认重启后版本、本地空间和插件数据保留。待用户验收
- [ ] 5.3 真机：Windows ARM64 从 A 升级到 B，确认延后与安装。待用户验收
- [ ] 5.4 真机：Linux AppImage 从 A 升级到 B；DEB 只显示新版本提示与官网链接。待用户验收
- [ ] 5.5 真机：Android 首次授权「安装未知应用」，在系统确认页取消后可以重试，安装后数据保留。待用户验收
- [ ] 5.6 真机：Windows x64 的 1.0.9 能通过新清单升级，测试版渠道不回退。待用户验收

## 6. 测试版发布记录

- [x] 6.1 1.0.10-beta.1 已发布到测试渠道（2026-12-14）：沿用试打包产物（与发行提交仅 tasks.md 不同），`clients/1.0.10-beta.1/` 与 `clients/beta` 已上线，官网显示测试版下载区，`/updates/windows-beta/` 七个条目经 `verify-channel.mjs` 与客户端 crate 校验，`/ws/releases/beta` 推送 1.0.10-beta.1，正式渠道、`clients/current` 与 `/download` 保持 1.0.9。GitHub 预发布 14 个附件。真机验收（5.2–5.6）需再发布 1.0.10-beta.2 作为升级目标。
