## Context
共用 React 树，原生端与浏览器的网络环境不同。

## Goals / Non-Goals
单窗口与跨空间隔离。保留现有服务端协议，不提供离线远程数据副本。

## Decisions
见 docs/decisions/0004-bundled.md。通过独立 Rust 库测试传输。切换时重建业务组件，停止旧订阅与配对。

## Risks / Trade-offs
UI 随安装包升级。各平台媒体解码、回环网络和下载行为需实机确认。1.0.0 网页会话不自动导入。
