## 1. 程序（plugins 仓库 `quicklaunch-service/`）

- [x] 1.1 搜索 `src/search.rs`、计算 `src/calc.rs`、设置 `src/config.rs`，先写测试：拼音、多音字、首字母、短名、排序、无效目标。验收：`cargo test`
- [x] 1.2 窗口 `src/view.rs`、`src/window.rs`：网格、结果列表、输入框、组字、深浅色、中英文。验收：`cargo test`，截图核对
- [x] 1.3 系统部分 `src/sys/`：列出应用、图标、打开、独立图标、程序坞、环境隔离。验收：两个目标的 `cargo clippy -- -D warnings`
- [x] 1.4 服务与窗口进程 `src/service.rs`、`src/link.rs`：单实例、预备、更新替换、随服务退出。验收：`local.test.mjs`
- [x] 1.5 工作流 `.github/workflows/quicklaunch.yml` 与 `quicklaunch/system.test.mjs`：在 Windows、macOS 26 和 27 虚拟机上用真实按键验证焦点、搜索、打开应用、图标与程序坞。验收：全部通过。结果（2026-12-31，运行 52911437780）：Windows Server 2025、macOS 26.7.3、27.0.1 通过；固定到任务栏、由 AnyPath 启动和真实输入法测不到

## 2. 界面（plugins 仓库 `quicklaunch/`）

- [x] 2.1 插件页：打开、快捷键、图标、自定义条目，中英文。验收：`local.test.mjs` 与 `language.test.mjs` 通过，电脑与窄窗口截图核对
- [x] 2.2 `build.mjs`、清单、README。验收：`check.mjs`

## 3. 上架

- [x] 3.1 签名上架 1.0.0（Windows x64、macOS arm64）。验收：公网下载内容与签名清单一致
- [ ] 3.2 Windows 真机：固定到任务栏后打开、关闭、中文输入法、多显示器缩放。——用户本人操作
- [ ] 3.3 macOS 真机：加入程序坞、点图标打开和关闭、中文输入法。——用户本人操作

## 4. 收藏和分组（1.2.0）

- [x] 4.1 `src/config.rs`、`src/view.rs`：收藏、分组、右键菜单、分组命名，先写测试。验收：`cargo test`，截图核对（20 项测试通过，已看截图）
- [x] 4.2 `src/window.rs`、`local.test.mjs`、`system.test.mjs`：菜单键、重启后保留、真实右键。验收：本机测试和 Quicklaunch 工作流通过（工作流 52953924877：Windows Server 2025、macOS 26.7.3、27.0.1 通过）
- [x] 4.3 上架 1.2.0。验收：公网下载内容与签名清单一致（2026-12-31 已上架，已核对）

## 5. 图标边缘（1.2.1）

- [x] 5.1 `src/img.rs`、`src/sys/windows.rs`：Windows 返回的图标颜色没有乘过透明度，混合后边缘发亮、有锯齿；读取时先乘。验收：`soft_edges` 先失败后通过，Quicklaunch 工作流通过并核对 Windows 截图（工作流 53119738191：Windows Server 2025、macOS 26、27 通过）
- [x] 5.2 上架 1.2.1。验收：公网下载内容与签名清单一致（2027-01-01 已上架，已核对）

## 6. 应用管理（1.3.0）

- [x] 6.1 `src/apps.rs`、`src/view.rs`：占用空间、卸载命令的拆分、快捷方式所属的程序、卸载前确认，先写测试。验收：`cargo test`
- [x] 6.2 `src/sys/`、`src/service.rs`、`src/window.rs`：列出和卸载。验收：三个目标的 `cargo clippy -- -D warnings`
- [x] 6.3 插件页「应用管理」`quicklaunch/apps.js`，中英文。验收：`local.test.mjs`、`language.test.mjs`，截图核对
- [x] 6.4 `system.test.mjs`：Windows、macOS 26 和 27 虚拟机上真实卸载。验收：Quicklaunch 工作流通过（53138456132）
- [x] 6.5 上架 1.3.0。验收：公网下载内容与签名清单一致
- [ ] 6.6 真机：Mac 上卸载 App Store 应用和管理员安装的应用时，在访达里按 ⌘⌫ 后输入密码；Windows 上需要管理员权限的卸载。——用户本人操作

## 7. 图标样式（1.4.0）

- [x] 7.1 四个图标 `quicklaunch-service/art/`、`src/art.rs`，插件页选择，中英文。验收：`cargo test`、三个目标的 `cargo clippy -- -D warnings`、`local.test.mjs`、`language.test.mjs`，截图核对
- [x] 7.2 `src/sys/`、`system.test.mjs`：真实更换，快捷方式、固定的那一份和程序坞一起换。验收：Quicklaunch 工作流通过（53321225843：Windows、macOS 26、27 通过，已看程序坞截图）
- [x] 7.3 上架 1.4.0。验收：公网下载内容与签名清单一致（2027-01-03 已上架，已核对）
- [ ] 7.4 真机：Windows 任务栏上已固定的图标更换后的样子。——用户本人操作
