## MODIFIED Requirements

### Requirement: 会话访问
服务端 SHALL 通过 POST /api/login 验证管理员用户名及密码，并检查受保护请求的签名与有效期。

#### Scenario: 登录成功
- **WHEN** 用户名及密码均正确
- **THEN** 返回有效期七天的 HttpOnly、SameSite=Strict 会话 Cookie，默认启用 Secure

#### Scenario: 未登录
- **WHEN** 浏览器没有有效会话就请求 GET /api/records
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
