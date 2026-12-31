# Spec Delta

## Purpose

让插件声明全局快捷键，由用户确认按键、宿主向系统注册，按下时把动作交给插件，插件不能读取键盘输入。先覆盖桌面客户端。

## ADDED Requirements

### Requirement: 声明快捷键
网页插件 SHALL 能在清单中用 `hotkeys` 声明 1 至 8 个动作，每个动作含标识、名称和默认按键，并 MUST 同时声明 `hotkeys` 和 `background` 权限；三者不一致的包 MUST 被拒绝。按键 SHALL 至少包含 Ctrl、Alt 或 Mod（Windows 和 Linux 为 Ctrl，macOS 为 Command）之一，加一个字母、数字或 F1–F12 键；只有 Shift 或没有修饰键的按键 MUST 被拒绝。

#### Scenario: 合法声明
- **WHEN** 清单声明 `hotkeys: [{ id: "toggle", title: "开始/暂停", key: "Ctrl+Alt+P" }]` 及 `hotkeys`、`background` 权限
- **THEN** 包通过校验

#### Scenario: 缺少权限
- **WHEN** 清单声明了 `hotkeys` 字段但没有 `hotkeys` 权限，或有权限却没有该字段
- **THEN** 包被拒绝

#### Scenario: 无修饰键
- **WHEN** 某个动作的默认按键为 `P` 或 `Shift+P`
- **THEN** 包被拒绝

### Requirement: 用户确认与改键
安装确认框 SHALL 列出每个动作的名称和本平台的实际按键。插件详情 SHALL 列出各动作的当前按键，用户可以录制新按键、恢复默认或停用单个动作。按键设置 SHALL 只保存在本机，按空间和插件区分，插件升级后保留；新版本新增的动作视为新增权限，需要重新确认。

#### Scenario: 安装时查看按键
- **WHEN** 用户在 macOS 上安装默认按键为 `Mod+Alt+P` 的插件
- **THEN** 确认框显示 `⌥⌘P` 和动作名称

#### Scenario: 修改按键
- **WHEN** 用户在插件详情中把「开始/暂停」改为 `Ctrl+Shift+9`
- **THEN** 新按键立即生效，旧按键不再触发，重启客户端后保持

#### Scenario: 停用单个动作
- **WHEN** 用户停用「跳过」动作
- **THEN** 该动作的按键不再注册，其他动作不受影响

### Requirement: 注册与冲突
桌面客户端 SHALL 在空间打开、插件已启用且已授权时注册其快捷键，切换空间、停用、卸载插件或收回权限时注销。按键已被系统、其他程序、按键重映射或本空间的其他插件占用时，该动作 SHALL 不注册，插件详情显示「已被占用」，其他动作照常注册。

#### Scenario: 切换空间
- **WHEN** 用户从空间 A 切换到空间 B
- **THEN** 空间 A 中插件的快捷键全部注销，按下不再触发

#### Scenario: 按键被占用
- **WHEN** 插件的默认按键已被按键重映射使用
- **THEN** 该动作不注册，插件详情显示已被占用并可改键，按键重映射不受影响

#### Scenario: 收回权限
- **WHEN** 用户在插件详情中收回 `hotkeys` 权限
- **THEN** 该插件的快捷键全部注销

### Requirement: 触发动作
按下已注册的快捷键时，宿主 SHALL 把动作标识交给该插件的后台实例（`anypath.onHotkey`），不论主窗口是否可见、焦点在哪个程序。插件 MUST 得不到按键内容或其他键盘输入，按键本身不再传给前台程序。

#### Scenario: 窗口隐藏在托盘
- **WHEN** AnyPath 主窗口已隐藏到托盘，用户在其他程序里按下「开始/暂停」的按键
- **THEN** 插件后台实例收到 `toggle`，前台程序收不到该按键

#### Scenario: AnyPath 的菜单打开时
- **WHEN** macOS 上 AnyPath 菜单栏图标的菜单正打开，用户按下「开始/暂停」的按键
- **THEN** 插件后台实例立即收到一次 `toggle`

#### Scenario: 读不到键盘
- **WHEN** 插件在后台实例中监听键盘事件
- **THEN** 只有在插件自己的页面获得焦点时才能收到按键，宿主不转发其他按键

### Requirement: 支持的平台
全局快捷键 SHALL 在 Windows、macOS 和 Linux（X11）桌面客户端上可用。Linux Wayland 会话、Android 和浏览器 SHALL 不注册快捷键，安装和使用插件不受影响；桌面客户端无法注册时插件详情说明原因。

#### Scenario: Wayland
- **WHEN** 用户在 Wayland 会话中运行 Linux 客户端
- **THEN** 插件详情提示当前桌面环境不支持全局快捷键，插件其他功能正常

#### Scenario: Android
- **WHEN** 声明了快捷键的插件安装在 Android 上
- **THEN** 安装成功，确认框说明快捷键只在电脑上生效
