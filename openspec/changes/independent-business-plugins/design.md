## Context
原有业务入口依赖中文标题分派，已安装插件则使用稳定 ID 和签名校验。

## Goals / Non-Goals
让六个功能使用相同的安装和授权流程。保持原来的设备、预览和同步边界，不改变服务端和系统层实现。

## Decisions
见 docs/decisions/0005-business-plugins.md。使用 v2 声明组件、按需首页摘要和授权控制。快捷键仍由用户确认保存到本机。

## Risks / Trade-offs
迁移只在成功读取旧存储后写入。设备状态仍由核心设备页共用。插件停用不终止后台下载。桌面真实热键需要 Windows 验收。

## Migration Plan
保留原空间键，增加 schema 字段防止重复迁移，旧插件继续验签。独立分发 v2 目录。
