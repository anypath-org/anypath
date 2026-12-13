# Windows 设备连接

## Purpose

为浏览器提供访问单台常在线 Windows 设备的统一入口，由 VPS 负责转发控制与文件请求，避免把代理凭据暴露给浏览器。

## Requirements

### Requirement: 设备代理转发
VPS SHALL 向 AGENT_URL 转发已授权的状态、下载、刷新及文件请求，移除浏览器 Cookie，并带上设备 Bearer 密钥。

#### Scenario: 读取状态
- **WHEN** 管理员请求 GET /api/state 且设备可用
- **THEN** 返回网盘目录索引、本地文件、任务、告警和自动下载目录

#### Scenario: 设备连接失败
- **WHEN** VPS 无法连接设备代理
- **THEN** 代理接口返回 503，独立的看板读取接口仍可用

#### Scenario: 拒绝无效密钥
- **WHEN** 设备代理收到错误的 AGENT_KEY
- **THEN** 返回 401
