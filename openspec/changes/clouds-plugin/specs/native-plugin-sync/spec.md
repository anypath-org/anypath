# Spec Delta

## Purpose

让原生插件的页面使用账号的同步数据，规则与网页插件相同。

## ADDED Requirements

### Requirement: 声明同步权限
原生插件 SHALL 能声明 `sync` 权限，安装确认框 SHALL 列出该权限。

#### Scenario: 合法声明
- **WHEN** 官方签名的原生清单声明 `sync`
- **THEN** 客户端和设备程序都接受该包，插件页面可以读写本插件的同步数据

#### Scenario: 后台权限
- **WHEN** 原生清单声明 `background`
- **THEN** 包被拒绝

### Requirement: 程序不接触空间会话
宿主 MUST NOT 因 `sync` 权限把会话、设备凭据或空间地址交给插件的程序。

#### Scenario: 程序需要同步
- **WHEN** 程序要读写同步数据
- **THEN** 只能由插件页面调用 `anypath.sync`，再经本机通道交给程序
