## MODIFIED Requirements

### Requirement: 设备代理转发
VPS SHALL 优先经已认证的设备主动连接、无连接时向 AGENT_URL 转发已授权的状态、下载、刷新及文件请求，移除浏览器 Cookie，并带上设备 Bearer 密钥。

#### Scenario: 读取状态
- **WHEN** 管理员请求 GET /api/state 且设备可用
- **THEN** 返回网盘目录索引、本地文件、任务、告警和自动下载目录

#### Scenario: 设备连接失败
- **WHEN** VPS 无法连接设备代理
- **THEN** 代理接口返回 503，独立的看板读取接口仍可用

#### Scenario: 拒绝无效密钥
- **WHEN** 设备代理收到错误的 AGENT_KEY
- **THEN** 返回 401

#### Scenario: 主动连接
- **WHEN** 配置服务端地址的代理持设备密钥建立安全长连接
- **THEN** 无需监听入站端口即可处理状态、下载、刷新与文件 Range 请求，掉线后主动重连
