## Why
单地址无法切换多个自托管服务，手工填写长期设备密钥让首次接入复杂。
## What Changes
- 本地空间管理器支持保存、重命名、切换、删除、启动恢复及离线运行。
- 支持二维码及 anypath 邀请协议，登录后为已授权的 Windows 本机配对。
## Capabilities
### New Capabilities
- workspace-manager — 空间接入和设备配对。
## Impact
涉及共享页面、Tauri、Go 服务、Agent 和评审包。保持单空间一台活动下载设备、旧 Agent 及发行源独立，不部署公网。
