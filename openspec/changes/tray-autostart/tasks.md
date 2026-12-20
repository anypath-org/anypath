# Tasks

## 1. 客户端原生层

- [x] 1.1 测试：`web/src-tauri/src/background.rs` 单元测试覆盖偏好文件缺失取平台默认值、损坏文件回退默认、保存后读回一致、`--autostart` 参数识别。验收：`cargo test --manifest-path web/src-tauri/Cargo.toml background` 通过
  - 4 项通过。测试与实现同批写入，未单独记录先失败的运行。
- [x] 1.2 实现：`Cargo.toml` 启用 `tray-icon`、`linux-ksni` 并加入 `tauri-plugin-autostart`；`background.rs` 实现托盘、隐藏/显示、`read_desktop`/`save_desktop`；`lib.rs` 接入关闭拦截、单实例、`Reopen` 和命令；`window_state.rs` 支持开机启动时不显示窗口，并推迟最大化到首次显示。验收：Linux `cargo test`、`cargo clippy`，`x86_64-pc-windows-gnu` 与 `x86_64-apple-darwin` 交叉 `cargo clippy` 通过
  - 三个目标均无新增警告（仅余原有的 `collapsible_if`）。macOS 目标用占位 C 编译器与占位设备程序做类型检查，未链接。

## 2. 设置页

- [x] 2.1 `web/src/updates.tsx` 增加「桌面」一节两个开关，保存失败时回滚并提示，非桌面客户端不显示。验收：新增 `web/desktop.test.mjs`（已加入 `npm run platform:test`）覆盖 Windows 保存与失败回滚、macOS「菜单栏」文案与 360 像素无横向溢出、Android 不显示；`npm --prefix web run lint`、`npm --prefix web run build`、`npm run platform:test` 通过
  - 撤掉页面改动后该测试超时失败，恢复后通过。
- [x] 2.2 `docs/setup.md` 增加「托盘与开机启动」说明，代理恢复步骤改为从托盘或菜单栏退出。

- [x] 2.3 为 `read_desktop`、`save_desktop` 登记权限（`permissions/desktop.toml`、`capabilities/desktop.json`，仅桌面本地主窗口）。beta.34 漏了这一步，设置页调用被 ACL 拒绝，「桌面」一节不显示。验收：`node scripts/official-release.test.mjs` 先失败后通过，本地完整复跑 CI platform 任务通过

## 3. 验收

- [x] 3.1 `npm run spec:check` 通过；Linux 调试版在 Xvfb、隔离 HOME 下以 `--autostart` 启动，无托盘宿主时不崩溃并持续运行，第二个实例交给首个实例后退出
- [ ] 3.2 Windows x64 与 macOS arm64 真机验证规范中全部场景（关闭隐藏、托盘恢复与退出、程序坞隐藏、再次打开、开机启动开关与重新登录、登记失败提示）
  - 受阻：当前环境为 Linux 服务器，无 Windows 与 macOS 真机。1.0.10-beta.34 已发布供真机验收：macOS arm64（CI 50514896915）与 Windows x64（本机构建，签名机）均出自提交 3f90e0d，已推测试渠道并放入下载站 `clients/1.0.10-beta.34/`，`verify-channel.mjs` 与公网摘要校验通过。beta.34 漏登记权限，设置页「桌面」一节不显示；1.0.10-beta.35 修复后重发：macOS arm64（CI 50567414442，提交 b937963）与 Windows x64（首次由 CI 构建，50569003375，提交 9b12db8，与 b937963 只差工作流）已推测试渠道并放入 `clients/1.0.10-beta.35/`，校验通过。
