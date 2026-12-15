# Spec Delta

## REMOVED Requirements

### Requirement: 区分三类密钥
**Reason**: WRITE_KEY 和 AGENT_KEY 随看板写入和设备代理删除，只剩 ADMIN_KEY。
**Migration**: 从环境变量和多空间文件中移除写入与设备密钥，旧值会被忽略。

## ADDED Requirements

### Requirement: 管理员密钥
自建模式的服务端 MUST 要求每个空间的 ADMIN_KEY 至少 32 字节，多空间之间不得复用，并 MUST NOT 依赖数据库。

#### Scenario: 密钥过短
- **WHEN** ADMIN_KEY 少于 32 字节
- **THEN** 服务端拒绝启动

#### Scenario: 旧配置
- **WHEN** 环境中仍设置 WRITE_KEY、AGENT_KEY 或 DATABASE_URL
- **THEN** 服务端忽略它们并正常启动，不连接数据库

## MODIFIED Requirements

### Requirement: 会话访问
服务端 SHALL 通过 POST /api/login 验证管理员用户名及密码，并检查受保护请求的签名与有效期。

#### Scenario: 登录成功
- **WHEN** 用户名及密码均正确
- **THEN** 返回有效期七天的 HttpOnly、SameSite=Strict 会话 Cookie，默认启用 Secure

#### Scenario: 未登录
- **WHEN** 浏览器没有有效会话就请求 GET /api/session
- **THEN** 返回 401

#### Scenario: 退出
- **WHEN** 已登录用户请求 POST /api/logout
- **THEN** 返回清除浏览器会话 Cookie 的指令

#### Scenario: 无效凭据
- **WHEN** 用户名或密码错误，或仅提交旧 Bearer 密钥
- **THEN** 返回 401 且不签发会话

#### Scenario: 凭据变更
- **WHEN** 管理员更换账号或密码摘要
- **THEN** 旧会话无法访问受保护接口

#### Scenario: 已删除的接口
- **WHEN** 已登录用户请求 /api/state、/api/records、/api/download、/api/refresh、/api/file 或 /api/pair
- **THEN** 返回 404
