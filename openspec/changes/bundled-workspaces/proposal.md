## Why
桌面连接空间会打开远程网页，界面依赖服务端部署，切换和离线体验不一致。

## What Changes
- 1.0.1 原生应用只在本地主窗口渲染页面。选择空间只切换数据源。保留独立 Web 入口。
- 原生层管理会话、授权设备、文件流和事件。沿用服务识别与现有 API，不迁移网页 Cookie。

## Capabilities
### New Capabilities
- `bundled-workspaces` 单窗口与原生空间传输。

## Impact
影响 web、Tauri、测试、发行指南。空间无需升级数据库或改变认证策略。
