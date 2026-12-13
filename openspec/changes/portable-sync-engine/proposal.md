## Why
现有文件同步插件只显示说明，用户需要在各端单独安装、配置并维护 Syncthing。

## What Changes
桌面本地空间按需下载并管理独立的同步组件。增加设备配对、目录方向、进度和冲突处理入口。保留现有外部实例、CLI 及网页指南。

## Capabilities
### New Capabilities

### Modified Capabilities
- file-sync: 桌面插件管理的同步服务和操作面板

## Impact
涉及 Tauri 宿主、插件中心、文件同步页和本机数据。外部依赖来自 Syncthing 官方发布。
