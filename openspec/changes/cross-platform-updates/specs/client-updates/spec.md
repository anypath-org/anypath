# Spec Delta

## Purpose
规定 AnyPath 各平台客户端如何从所选渠道发现、下载、校验和安装新版本，以及不支持应用内安装时如何提示用户手动升级。

## ADDED Requirements

### Requirement: 平台更新包
每个正式或测试版本 SHALL 在所属渠道清单中为以下平台各提供一个更新包及绑定版本号的签名：Windows x64、Windows ARM64、macOS x64、macOS ARM64、Linux x64 AppImage、Linux ARM64 AppImage、Android ARM64。安装包地址 SHALL 位于该渠道目录。

#### Scenario: 完整清单
- **WHEN** 发行者发布 `1.0.10`
- **THEN** 正式与测试清单都包含七个平台条目，每个条目的签名可用内置公钥验证且绑定 `1.0.10`

#### Scenario: 缺少平台
- **WHEN** 待发布的更新包缺少任一平台或签名
- **THEN** 发布脚本退出，线上清单不变

#### Scenario: 旧版客户端
- **WHEN** 1.0.9 Windows x64 客户端读取新清单
- **THEN** 仍按原有规则只使用 `windows-x86_64` 条目完成更新

### Requirement: 桌面应用内更新
Windows ARM64、macOS 与 Linux AppImage 客户端 SHALL 与 Windows x64 一样启动时检查、接收推送并每 30 分钟补查，下载后验证签名与版本绑定，在左下角提示安装。用户确认后安装并重启。

#### Scenario: macOS 更新
- **WHEN** macOS 用户确认安装已验签的新版本
- **THEN** 应用被替换为新版本并重新启动；应用所在目录不可写时由系统请求管理员授权，取消授权则保留当前版本

#### Scenario: AppImage 更新
- **WHEN** 以 AppImage 运行的 Linux 客户端确认安装
- **THEN** 原 AppImage 文件被替换为新版本并重新启动

#### Scenario: 校验失败
- **WHEN** 下载内容的签名无效、绑定版本不符或地址不在所选渠道目录
- **THEN** 不安装，显示失败原因，当前版本继续运行

### Requirement: Android 应用内更新
Android 客户端 SHALL 在启动时和运行期间每 30 分钟检查所选渠道，下载 APK 并验证签名与版本绑定，在左下角提示安装。用户确认后调用系统安装界面。

#### Scenario: 首次安装更新
- **WHEN** 用户确认安装，但尚未允许 AnyPath 安装未知应用
- **THEN** 打开系统中 AnyPath 的「安装未知应用」设置，用户允许后返回再次确认即可安装

#### Scenario: 系统确认
- **WHEN** 已允许安装且用户确认
- **THEN** 显示系统安装界面；用户取消时保留当前版本和待安装提示

#### Scenario: 降级或签名证书不符
- **WHEN** 清单版本不高于当前版本，或 APK 签名证书与已安装版本不同
- **THEN** 客户端不提示安装，或由系统拒绝安装且当前版本不受影响

### Requirement: 手动升级提示
以 DEB 安装的 Linux 客户端 SHALL 按所选渠道检查新版本，但不下载安装包，只提示版本号并说明从官网下载对应安装包。

#### Scenario: DEB 发现新版
- **WHEN** 正式渠道有高于当前版本的 `1.0.10`
- **THEN** 设置页显示 1.0.10 可用及官网下载说明，不出现「安装并重启」

### Requirement: 全平台更新来源
所有原生客户端的本地主窗口 SHALL 提供官方、测试版、自托管和禁用四种更新来源，保存后重新加载。本机代理设置仅在 Windows 提供。

#### Scenario: macOS 选择测试版
- **WHEN** macOS 用户选择测试版并保存
- **THEN** 客户端重启后从测试清单检查并订阅测试推送

#### Scenario: Android 保存来源
- **WHEN** Android 用户保存新的更新来源
- **THEN** 提示重新打开应用后生效，下次启动使用新来源
