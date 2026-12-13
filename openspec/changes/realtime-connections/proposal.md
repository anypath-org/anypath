# Proposal
## Why
窗口长期开启时，六小时的检查间隔让新版提示明显延迟。持续轮询看板和目录会产生大量空请求，Windows 私网入站要求也增加了远程使用的配置成本。
## What Changes
- 引入实时事件与设备主动连接，保留 HTTP 兼容通道。
- Windows 原生应用接收发版通知，支持手动检查，保留签名和确认。
- Windows 移除顶部原生菜单，版本和检查入口集中到设置页。
## Capabilities
### New Capabilities
- realtime — 通知、心跳、恢复和版本检查。
### Modified Capabilities
- devices — 设备主动连接优先，兼容原代理。
## Impact
涉及 Go 代理和服务、Web、Windows、Nginx、Compose 和发布验证。
