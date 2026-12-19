# Design

## 数据流

- Rust 新模块 `background.rs` 负责托盘、窗口隐藏/显示和本机偏好。偏好写入应用本地数据目录的 `desktop.json`（`{ "tray": bool }`），文件缺失时取平台默认值，写入采用临时文件加重命名。
- 设置页通过 `read_desktop` 读取 `{ autostart, tray }`，通过 `save_desktop` 保存。`autostart` 每次都向系统查询，不另存副本，避免与用户在系统设置里的修改不一致。
- 开机启动用 `tauri-plugin-autostart`（只用 Rust API，不开放前端权限）：Windows 写 `HKCU\…\Run`，macOS 写 `~/Library/LaunchAgents/AnyPath.plist`（LaunchAgent 模式，不触发「控制 System Events」授权），Linux 写 `~/.config/autostart/AnyPath.desktop`，AppImage 登记 `$APPIMAGE` 路径。登记的命令行附带 `--autostart`。
- 启动时若带 `--autostart` 且托盘开启，`window_state::setup` 恢复位置但不显示窗口；macOS 同时把激活策略设为 Accessory。

## 窗口生命周期

- 主窗口 `CloseRequested`：托盘开启时 `prevent_close` 并隐藏，窗口布局仍按原逻辑保存；关闭时走原有 `Destroyed → exit` 路径。
- 显示窗口统一走 `background::show`：`unminimize`、`show`、`set_focus`，macOS 先恢复 Regular 激活策略。单实例回调、托盘单击、托盘菜单和 macOS `RunEvent::Reopen` 都调用它。
- 「退出 AnyPath」调用 `app.exit(0)`，复用已有的 `ExitRequested` 中停止设备程序与保存布局的逻辑。
- macOS 托盘图标为单色模板图（`brand/tray-template.png`，44×44，`icon_as_template`），单击弹出菜单；Windows 与 Linux 用应用图标，左键单击显示窗口，右键弹出菜单。

## 取舍与风险

- Linux 托盘默认的 libappindicator 在缺少动态库时会直接 panic，改用 `linux-ksni`（纯 Rust 的 StatusNotifierItem）。GNOME 无扩展时托盘不可见，因此 Linux 默认不保留到托盘；用户开启后若看不到图标，仍可通过再次启动应用唤回窗口。
- Windows 任务管理器可以禁用 Run 项而不删除，此时客户端仍显示已开启，列为范围外。
- macOS LaunchAgent 直接登记可执行文件路径，应用被移动后登录项失效；重新打开开关即可更新。macOS 13+ 会弹出「已添加后台项目」的系统通知，属正常现象。
- 隐藏窗口不暂停 WebView，常驻期间页面中的实时连接保持，资源占用与窗口打开时一致。
