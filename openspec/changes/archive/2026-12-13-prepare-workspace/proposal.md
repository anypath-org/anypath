# Proposal

## Why
已有 MVP 需要可复现的开发与构建入口。用户还需要在桌面和手机上快速判断设备、下载和看板的状态。

## What Changes
- 保存 Git 基线，统一版本、检查、构建以及开发与生产配置。
- 提供响应式个人空间、主题与快捷导航，复用现有数据和操作。

## Capabilities
### New Capabilities
- workspace-ui: 首页与各模块入口、个性化、状态反馈。

### Modified Capabilities
无。已有 API 和同步模式保持不变。

## Impact
影响 Web 和 Tauri 共用界面、工程脚本及部署说明。Windows 代理协议不变。真实部署、安装包签名、断点续传及在线修改 Syncthing 配置不在本次范围。
