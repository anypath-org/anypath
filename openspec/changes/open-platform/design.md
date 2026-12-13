## Context
沿用 React、Tauri、Go 和现有分离凭据。现网保持不变。
## Goals / Non-Goals
本地启动不依赖服务器，第三方扩展可独立发布。保留原生代码审查边界。
## Decisions
见 docs/decisions/0003-platform.md。浏览器同源访问实例，桌面内置本地入口，设备主动连接。稳定 API v1 以声明式视图和显式授权为基础。注册表随应用提供，也可从 HTTPS 加载。
## Risks / Trade-offs
私有地址及签名材料不可进入发行包。升级前验证签名、作者与版本，写入失败保留旧版。跨平台真机验收单列。
