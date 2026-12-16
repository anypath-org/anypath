## REMOVED Requirements

### Requirement: 管理员密钥
**Reason**: 单管理员与多空间文件模式移除，服务端只以账号模式运行（0012）。须在 `retire-plugins` 归档后归档本变更。
**Migration**: 从环境变量删除 `ADMIN_KEY`、`ADMIN_USERNAME`、`ADMIN_PASSWORD_HASH` 和 `WORKSPACES_FILE`，按 docs/platform.md「从旧模式迁移」用 `anypath-server account add` 创建邮箱账号。

### Requirement: 会话访问
**Reason**: 管理员用户名登录随单管理员模式移除；登录与会话由账号模式提供（`official-accounts` 与 `space-server`「统一账号模式」）。
**Migration**: 客户端在空间登录页用邮箱账号登录。
