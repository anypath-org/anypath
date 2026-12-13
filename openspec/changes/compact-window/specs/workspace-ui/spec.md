## ADDED Requirements
### Requirement: 紧凑桌面
桌面侧栏 SHALL 只显示图标，Windows 新版 SHALL 将窗口控制并入页面。
#### Scenario: 桌面导航
- **WHEN** 用户在宽度超过 850 像素时打开工作区
- **THEN** 可通过图标导航，设置齿轮固定在侧栏底部，悬停可识别名称，当前页高亮
#### Scenario: Windows 窗口
- **WHEN** 支持无框模式的 Windows 客户端载入页面
- **THEN** 隐藏系统标题栏，支持拖动、双击切换最大化、最小化和关闭，普通浏览器不显示窗口按钮
#### Scenario: 退出登录
- **WHEN** 用户从桌面或手机进入设置
- **THEN** 可在设置页底部退出登录并返回登录页，侧栏没有退出入口
