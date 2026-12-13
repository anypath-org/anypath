# PikPak 文件发现

## Purpose

由下载设备上的 rclone 读取配置的网盘范围，为手机提供可搜索的文件列表，支持手动刷新与按相对目录自动发现下载目标。

## Requirements

### Requirement: 扫描远端
代理 SHALL 在启动时、每五分钟及收到刷新信号后递归列出 REMOTE 下的文件，仅索引符合本地路径规则的文件。

#### Scenario: 刷新成功
- **WHEN** 管理员请求 POST /api/refresh 且扫描完成
- **THEN** 新索引包含远端新增的合法文件路径和大小

#### Scenario: 扫描失败
- **WHEN** rclone 列目录失败
- **THEN** 状态中返回告警，保留上次成功的索引

### Requirement: 自动下载范围
代理 SHALL 仅对 AUTO_FOLDER 目录前缀下的文件尝试自动入队，空配置关闭自动下载。

#### Scenario: 相近目录
- **WHEN** 配置目录为 inbox，远端同时存在 inbox/a 和 inbox-old/b
- **THEN** 只尝试自动下载 inbox/a
