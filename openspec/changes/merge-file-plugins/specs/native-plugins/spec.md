## ADDED Requirements

### Requirement: 原生插件仅界面安装
声明了 `platforms` 的原生插件 SHALL 能在所列平台上安装，即使该平台或架构没有本机程序；此时只运行界面，不下载程序，安装提示不出现读写本机文件的警告。未声明 `platforms` 的原生插件 MUST 保持原规则：没有本机程序时显示「不支持本机」，不能安装。界面 SHALL 通过 `anypath.ready` 的 `local` 得知本机程序是否可用；不可用时 `anypath.local` 与 `anypath.pickDirectory` 返回错误。

#### Scenario: Android 安装声明了平台的原生插件
- **WHEN** Android 用户安装 `platforms` 含 `android` 的原生插件
- **THEN** 插件安装成功，界面可打开，`local` 为假，没有程序下载

#### Scenario: 未声明平台的原生插件
- **WHEN** Android 用户在插件市场查看未声明 `platforms` 的原生插件
- **THEN** 显示不支持本机，不能安装

#### Scenario: 电脑上运行程序
- **WHEN** Windows 用户安装同一插件
- **THEN** 安装提示说明可读写本机文件，程序下载并运行，界面 `local` 为真

### Requirement: 原生插件调用设备服务
原生插件 SHALL 能申请 `services` 权限，其界面可调用清单 `services` 中声明的设备服务，授权、收回与网页插件相同。未申请该权限的原生插件 SHALL 只能调用本机上自己的程序所发布的服务，MUST NOT 看到或调用其他设备。

#### Scenario: 界面浏览其他设备
- **WHEN** 已授权 `services` 的原生插件界面调用另一台设备的 `files` 服务
- **THEN** 宿主按正常选路转发请求

#### Scenario: 只连接本机
- **WHEN** 未申请 `services` 权限的原生插件界面列出设备并调用自己的服务
- **THEN** 只得到本机，本机调用成功；调用其他设备或其他服务被拒绝，不发出请求

#### Scenario: 收回权限
- **WHEN** 用户收回该插件的设备服务权限
- **THEN** 界面调用服务返回未授权

### Requirement: 插件替换
插件清单 SHALL 可声明 `replaces`，列出由它取代的插件标识。安装声明了 `replaces` 的插件后，宿主 SHALL 从本空间移除同一发布者的被替换插件且不清除其数据；设备程序在新插件私有数据目录不存在时 SHALL 接管被替换插件的目录，接管前被替换插件的程序已停止。插件市场「发现」MUST NOT 列出已被可安装插件替换的插件；仍安装着的被替换插件 SHALL 提示改装替换它的插件。`anypath-agent plugin install` SHALL 按同样规则替换。

#### Scenario: 电脑上从两个插件升级
- **WHEN** 已装文件管理 1.1.1 和文件服务 1.0.2 的电脑把文件管理更新到 2.0.0
- **THEN** 文件服务从已安装列表消失，原有共享和回收站出现在新插件的「本机共享」中

#### Scenario: 只装了文件服务
- **WHEN** 只装了文件服务的电脑打开插件中心
- **THEN** 文件服务一行提示已并入「文件」，「发现」列出「文件」，不再单独列出文件服务；安装「文件」后共享设置保留

#### Scenario: 不同发布者
- **WHEN** 一个插件声明替换另一发布者的插件
- **THEN** 被替换插件和它的数据保持不变

#### Scenario: 服务器
- **WHEN** 管理员在装有文件服务的服务器上运行 `anypath-agent plugin install org.anypath.business.files`
- **THEN** 文件服务被移除，新插件接管其数据目录，不报服务名冲突
