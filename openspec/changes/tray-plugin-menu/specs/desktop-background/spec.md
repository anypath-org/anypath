## ADDED Requirements

### Requirement: 托盘菜单插件入口
桌面客户端的托盘与菜单栏菜单 SHALL 在「打开 AnyPath」之前列出当前空间侧栏中显示的插件，顺序与侧栏一致，并用分隔线与「打开 AnyPath」「退出 AnyPath」隔开。

#### Scenario: 列出插件
- **WHEN** 用户已登录某个空间，侧栏中有番茄钟和文件两个插件
- **THEN** 菜单依次显示「番茄钟」「文件」、分隔线、「打开 AnyPath」「退出 AnyPath」

#### Scenario: 跳转插件
- **WHEN** 主窗口隐藏或在后台，用户在菜单中选择「番茄钟」
- **THEN** 主窗口显示并获得焦点，当前页面切换为番茄钟插件页

#### Scenario: 列表变化
- **WHEN** 用户安装、卸载、停用插件或在侧栏调整插件顺序
- **THEN** 菜单中的插件及顺序随之更新，无需重启

#### Scenario: 无插件或未进入空间
- **WHEN** 客户端未进入空间、未登录，或当前空间侧栏没有插件
- **THEN** 菜单只有「打开 AnyPath」和「退出 AnyPath」

#### Scenario: 图标
- **WHEN** 用户打开托盘或菜单栏菜单
- **THEN** 每个插件名称前显示与侧栏相同的图标，「打开 AnyPath」「退出 AnyPath」前也有图标，浅色和深色菜单上都能看清
