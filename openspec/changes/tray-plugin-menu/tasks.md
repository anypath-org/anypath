# Tasks

## 1. 原生层

- [x] 1.1 测试：`background.rs` 单元测试覆盖条目校验（非 `plugin:` 前缀丢弃、去重、空名丢弃、上限 30）。验收：`cargo test --manifest-path web/src-tauri/Cargo.toml background`
  - 先因缺少 `tray_entries` 编译失败，实现后 6 项通过。
- [x] 1.2 实现：`tray_plugins` 命令重建菜单，插件项选择后 `show` 并发 `tray-open`；`lib.rs` 两处桌面命令表登记；`permissions/desktop.toml` 放行。验收：Linux `cargo test`、`cargo clippy`
  - Linux `cargo test` 26 项通过；Linux、`x86_64-pc-windows-gnu`、`x86_64-apple-darwin` 交叉 `cargo clippy` 无新增警告（仅余原有 `collapsible_if`）。macOS 目标用占位 C 编译器与占位设备程序做类型检查，未链接。`scripts/official-release.test.mjs` 权限检查通过。

## 2. 页面

- [x] 2.1 测试：新增 `web/tray.test.mjs`（已加入 `platform:test`），覆盖无插件时空列表、安装后按侧栏顺序上报、侧栏调整顺序后更新、模拟 `tray-open` 事件后切换到插件页。验收：先失败后通过
  - 实现前在等待上报列表处超时失败，实现后通过。
- [x] 2.2 实现：`sidebar.tsx` 抽出 `sidebarPlugins`；`main.tsx` 上报列表、卸载时清空、监听 `tray-open`。验收：`pnpm --dir web run lint`、`pnpm --dir web run build`、`pnpm run platform:test` 通过
- [x] 2.3 `docs/setup.md` 托盘一节补充插件入口说明

- [x] 2.4 菜单项图标：`background.rs` 校验与着色，`web/src/platform/tray-icon.ts` 绘制，`brand/menu-*.png`。验收：`background` 单元测试、`web/tray.test.mjs` 核对图标随插件和顺序变化；Windows 交叉编译通过

## 3. 验收

- [x] 3.1 `pnpm run spec:check` 通过
- [ ] 3.2 macOS arm64 与 Windows x64 真机验证全部场景
  - 受阻：当前环境为 Linux 服务器，无 Windows 与 macOS 真机，待用户真机验收。1.0.11-beta.4（提交 c8f03bc）的 macOS arm64、Windows x64（CI 51304886747）与 Android arm64（CI 51304892669）已推测试渠道并放入下载站 `clients/1.0.11-beta.4/`，`verify-channel.mjs` 与公网摘要校验通过。
