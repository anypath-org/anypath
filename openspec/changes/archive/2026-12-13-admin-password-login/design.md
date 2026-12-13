# Design
## Context
所有客户端共用网页和单管理员会话。
## Goals / Non-Goals
支持账号密码登录，不引入注册和多用户。
## Decisions
HTTPS 提交 JSON，配置仅存随机盐和 PBKDF2-SHA256 摘要，使用独立 ADMIN_KEY 结合账号及摘要派生会话签名密钥。登录限制并发，失败统一提示。
## Risks / Trade-offs
部署前需设置账号与摘要，缺失则拒绝启动。切换后刷新并重新登录。
