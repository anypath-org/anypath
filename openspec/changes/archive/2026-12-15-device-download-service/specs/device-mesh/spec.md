# Spec Delta

## ADDED Requirements

### Requirement: 设备服务列表
账号服务器 SHALL 记录每台在线设备提供的服务，并在设备列表中返回。设备提供的服务变化时 MUST 通知账号内已连接的客户端。

#### Scenario: 开启下载服务
- **WHEN** 在线设备开启下载服务
- **THEN** 设备列表中该设备的服务包含 `cloud`，「我的设备」随即更新
