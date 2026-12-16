# Spec Delta

## Purpose
为 Windows 用户提供可下载的安装程序和稳定的升级入口，让客户端在不影响当前使用的情况下发现新版，只在签名验证成功且用户确认后重启安装。

## ADDED Requirements

### Requirement: Windows 安装和连接
Windows x64 客户端 SHALL 提供 NSIS 安装包，官方构建打开官方空间，其他构建打开服务器列表。

#### Scenario: 首次获取
- **WHEN** 用户访问固定的 HTTPS 下载地址
- **THEN** 可下载包含 Windows x64 程序的安装包

### Requirement: 自动更新
客户端 SHALL 启动后自动检查并周期重试，通过 HTTPS 下载新版，核对固定公钥、签名和版本绑定。

#### Scenario: 验证通过
- **WHEN** 下载成功且签名与新版本匹配
- **THEN** 只在应用左下角显示非模态提示，不激活窗口，仅点击「安装并重启」才安装当前验签版本

#### Scenario: 取消、离线或验证失败
- **WHEN** 用户取消，或网络异常、版本未提升、签名无效、版本不匹配
- **THEN** 不安装、不退出当前客户端

#### Scenario: 稍后处理
- **WHEN** 用户选择「稍后」
- **THEN** 隐藏提示，本次运行自动检查不再提示该版本，设置中手动检查可恢复提示

#### Scenario: 恢复提示
- **WHEN** 下载完成时页面尚未加载或用户随后刷新页面
- **THEN** 显示当前待安装版本的一条提示，过期版本或重复选择不会触发安装

### Requirement: 统一发行
应用 SHALL 以 AnyPath 安装，标识为 org.anypath.app，Windows 程序为 AnyPath.exe。
#### Scenario: 官方更新
- **WHEN** 用户首次运行正式版
- **THEN** 工作空间地址为空，默认更新源为 releases.anypath.org，清单位于 /updates/windows/latest.json，订阅路径为 /ws/releases
#### Scenario: 旧渠道
- **WHEN** 客户端请求带命名渠道的订阅
- **THEN** 服务端拒绝请求，不向其发送正式版通知

### Requirement: 本机更新来源
Windows 客户端 SHALL 允许用户在本地主窗口选择官方、自托管或禁用更新，默认使用内置渠道，工作空间与插件不能切换来源。

#### Scenario: 切换自托管更新
- **WHEN** 用户核对 HTTPS 根地址和独立取得的发布公钥后保存
- **THEN** 验证本渠道清单格式、安装包地址和密钥标识，失败保留原配置，成功重启，仅向选定来源检查并使用指定公钥验证包与版本

#### Scenario: 禁用和恢复
- **WHEN** 用户禁用更新并重启
- **THEN** 不发起更新订阅、检查、下载或安装，仍能使用空间，重新选择官方后恢复内置地址与公钥

#### Scenario: 发布失败
- **WHEN** 签名无效或版本不符
- **THEN** 不切换线上清单，不创建正式 GitHub Release
