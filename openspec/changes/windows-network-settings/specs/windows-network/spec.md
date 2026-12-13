# Spec Delta
## Purpose
在 Windows 电脑上单独控制 AnyPath 的联网方式，让网络较慢的用户也能看到更新进度和停滞后的可操作提示。
## ADDED Requirements
### Requirement: 本机 HTTP 代理
客户端 SHALL 提供可配置地址的 HTTP 代理开关，默认关闭，配置只保存在本机。
#### Scenario: 启用
- **WHEN** 用户填写有效代理，验证站点连接成功后保存并重启
- **THEN** 网页、接口、WebSocket、更新清单和安装包通过该代理连接 anypath.invalid，保持 TLS 和签名校验
#### Scenario: 配置无效
- **WHEN** 地址格式错误或代理连接失败
- **THEN** 提示原因，保留现有配置且不重启
#### Scenario: 停用
- **WHEN** 用户关闭并保存重启
- **THEN** 取消客户端指定的代理，保留地址便于重新启用，支持离线恢复
### Requirement: 更新进度
客户端 SHALL 在设置中显示检查、下载、验签、完成和失败等状态。
#### Scenario: 已在下载
- **WHEN** 用户在后台下载期间进入设置或再次检查
- **THEN** 看到已下载字节和可用的总量及百分比，不重复排队
#### Scenario: 网络停滞
- **WHEN** 请求长时间没有任何进展
- **THEN** 显示失败和重试入口，仍持续传输的慢速下载允许超过三分钟
