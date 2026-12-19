## ADDED Requirements

### Requirement: 托盘与菜单栏常驻
桌面客户端 SHALL 在 Windows 和 Linux 显示系统托盘图标，在 macOS 显示菜单栏图标。菜单 SHALL 提供「打开 AnyPath」和「退出 AnyPath」。

#### Scenario: 关闭窗口后常驻
- **WHEN** 保留到托盘的设置开启，用户点击主窗口的关闭按钮或按 Alt+F4、Cmd+W
- **THEN** 主窗口隐藏而不退出，设备程序继续在线，按键重映射继续生效

#### Scenario: 从托盘恢复
- **WHEN** 窗口已隐藏，用户在 Windows 或 Linux 单击托盘图标，或在任一平台选择「打开 AnyPath」
- **THEN** 主窗口以上次的位置和大小显示并获得焦点

#### Scenario: 从托盘退出
- **WHEN** 用户选择「退出 AnyPath」，或在 macOS 按 Cmd+Q
- **THEN** 客户端退出，设备程序随之停止，托盘图标消失

#### Scenario: macOS 程序坞
- **WHEN** macOS 主窗口隐藏到菜单栏
- **THEN** 程序坞和 Cmd+Tab 中不再显示 AnyPath；窗口重新显示后两者恢复

#### Scenario: 再次打开应用
- **WHEN** 窗口已隐藏，用户从开始菜单、启动台、程序坞或桌面启动器再次打开 AnyPath
- **THEN** 不启动第二个实例，已隐藏的主窗口显示并获得焦点

#### Scenario: 关闭常驻
- **WHEN** 用户关闭保留到托盘的设置后点击主窗口的关闭按钮
- **THEN** 客户端直接退出，与旧版本行为一致

### Requirement: 开机启动
桌面客户端 SHALL 在设置页提供默认关闭的「开机启动」开关，状态以系统中的登记为准。

#### Scenario: 开启后登录
- **WHEN** 用户开启开机启动并重新登录系统
- **THEN** AnyPath 自动启动、进入上次的空间，窗口不弹出，托盘或菜单栏出现图标

#### Scenario: 常驻关闭时开机启动
- **WHEN** 开机启动开启但保留到托盘的设置关闭，用户重新登录系统
- **THEN** AnyPath 自动启动并正常显示主窗口

#### Scenario: 关闭开机启动
- **WHEN** 用户关闭开机启动并重新登录系统
- **THEN** AnyPath 不再自动启动，系统登录项中没有 AnyPath

#### Scenario: 登记失败
- **WHEN** 系统拒绝写入登录项（权限不足或目录不可写）
- **THEN** 开关恢复原状态并提示失败原因，其他设置不受影响

### Requirement: 本机设置
两项设置 SHALL 只作用于当前设备，在设置页「桌面」一节展示，修改后立即生效且无需重启。

#### Scenario: 默认值
- **WHEN** 新安装的客户端首次打开设置页
- **THEN** 开机启动为关闭；保留到托盘在 Windows 和 macOS 为开启，在 Linux 为关闭（部分桌面环境不显示托盘）

#### Scenario: 非桌面客户端
- **WHEN** 在浏览器或 Android 客户端打开设置页
- **THEN** 不显示「桌面」一节
