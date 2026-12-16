# Spec Delta

## Purpose
规定空间账号的注册、登录、会话与账号隔离，以及客户端登录后才能使用的入口。官方空间与自建空间相同，差异只来自配置（`self-hosted-mesh`，0012）。

## ADDED Requirements

### Requirement: 账号模式独立启用
服务端 SHALL 只以账号模式运行，需要 `ACCOUNTS_DATABASE`。设置了 `WORKSPACES_FILE` 或单管理员凭据时 MUST 拒绝启动并提示迁移，也 MUST NOT 接受静态设备密钥或回退到 `AGENT_URL`。

#### Scenario: 旧配置
- **WHEN** 配置了 `WORKSPACES_FILE` 或 `ADMIN_USERNAME`
- **THEN** 服务端拒绝启动并说明迁移方法

#### Scenario: 设备未连接
- **WHEN** 账号模式下某账号没有在线设备，客户端请求 `GET /api/state`
- **THEN** 返回 503，不访问服务器本机或其他账号的设备

### Requirement: 邮箱验证码注册
配置了发信且注册策略为开放时，服务端 SHALL 开放注册：用户提交邮箱获取 6 位验证码，再提交验证码、8 至 128 字符的密码和同意协议的确认后创建账号并登录。验证码 MUST 10 分钟内有效、只能使用一次、只存摘要、最多尝试 5 次。

#### Scenario: 注册成功
- **WHEN** 用户在有效期内提交正确验证码、合规密码并同意协议
- **THEN** 创建账号，返回会话 Cookie，进入新的空名空间

#### Scenario: 验证码错误次数过多
- **WHEN** 同一验证码已被错误提交 5 次
- **THEN** 该验证码作废，需重新获取

#### Scenario: 邮箱已注册
- **WHEN** 用户用已注册邮箱请求注册验证码
- **THEN** 接口返回与未注册时相同的结果，邮件内容改为提示该邮箱已注册

#### Scenario: 查看协议
- **WHEN** 用户在注册页点击用户协议或隐私政策
- **THEN** 打开 `https://anypath.org/terms` 或 `https://anypath.org/privacy`

#### Scenario: 未同意协议
- **WHEN** 注册请求未确认同意用户协议和隐私政策
- **THEN** 返回 400，不创建账号

### Requirement: 发送限流
服务端 SHALL 对验证码发送按邮箱限制 60 秒一次、每小时 5 次，按 IP 每小时 20 次，并对登录失败按邮箱和 IP 限流。

#### Scenario: 频繁请求验证码
- **WHEN** 同一邮箱 60 秒内第二次请求验证码
- **THEN** 返回 429 并提示剩余等待时间，不发送邮件

#### Scenario: 发信失败
- **WHEN** SMTP 发送失败
- **THEN** 返回明确错误，不记录可用的验证码

### Requirement: 登录与会话
服务端 SHALL 用邮箱和密码登录，签发随机会话令牌，Cookie 为 HttpOnly、SameSite=Strict、默认 Secure。会话 30 天未使用即失效，使用时顺延，顺延由服务端记录，不重新下发 Cookie。服务端 MUST 只保存令牌摘要，退出、重置密码和注销账号后相关会话立即失效。

#### Scenario: 登录成功
- **WHEN** 邮箱和密码正确
- **THEN** 返回会话 Cookie，后续请求进入该账号的空间

#### Scenario: 登录失败
- **WHEN** 邮箱未注册或密码错误
- **THEN** 两种情况返回相同的 401 提示

#### Scenario: 长期未使用
- **WHEN** 会话超过 30 天没有任何请求
- **THEN** 该会话返回 401，需要重新登录

#### Scenario: 重置密码
- **WHEN** 用户用重置验证码设置新密码
- **THEN** 该账号所有旧会话和设备授权失效

### Requirement: 账号空间隔离
每个账号 SHALL 拥有独立的看板记录、AI 写入密钥、设备配对与设备通道。任何接口 MUST NOT 读写其他账号的数据或转发到其他账号的设备。

#### Scenario: 读取记录
- **WHEN** 账号 A 已登录并请求 `GET /api/records`
- **THEN** 只返回账号 A 写入的记录

#### Scenario: AI 写入
- **WHEN** 使用账号 B 的写入密钥请求 `POST /api/records/{dataset}`
- **THEN** 记录只出现在账号 B 的空间，该密钥不能登录或访问其他接口

#### Scenario: 设备连接
- **WHEN** 账号 A 的客户端完成配对，设备连接 `/ws/agent`
- **THEN** 设备只服务账号 A，账号 B 的请求不会到达该设备

### Requirement: AI 写入密钥管理
已登录用户 SHALL 能生成和重新生成本账号的写入密钥，完整密钥只在生成时显示一次，重新生成后旧密钥立即失效。

#### Scenario: 重新生成
- **WHEN** 用户重新生成写入密钥
- **THEN** 旧密钥写入返回 401，新密钥写入成功

### Requirement: 注销账号
已登录用户 SHALL 能用验证码确认注销账号。注销 MUST 删除账号、会话、写入密钥和记录，并断开设备。

#### Scenario: 注销后
- **WHEN** 用户确认注销
- **THEN** 原会话和写入密钥失效，同一邮箱可以重新注册并得到空空间

### Requirement: 登录后才能使用
客户端 SHALL 在打开任何空间时检查该空间的会话，没有会话时只显示登录、空间声明可用的注册与忘记密码、配置的协议链接和「切换空间」入口，MUST NOT 提供免登录的本地空间。

#### Scenario: 首次启动
- **WHEN** 新用户第一次打开官方客户端
- **THEN** 显示官方空间的登录页，侧栏和插件中心不可用

#### Scenario: 已登录启动
- **WHEN** 会话仍有效时打开客户端
- **THEN** 直接进入该账号的空间

#### Scenario: 切换空间
- **WHEN** 用户在登录页选择「切换空间」
- **THEN** 打开空间列表，可添加地址、接受邀请并登录其他空间

### Requirement: 一个客户端一个账号
客户端 SHALL 在每个空间同时只登录一个账号。退出或切换账号时 MUST 清除本机该账号在该空间的插件配置、插件私有数据、会话和设备凭据。

#### Scenario: 退出登录
- **WHEN** 用户退出某个空间的账号
- **THEN** 本机不再保留该账号的插件和凭据，回到登录页

#### Scenario: 升级用户首次登录
- **WHEN** 升级用户首次登录且本机没有该账号的插件配置
- **THEN** 原本地空间的插件配置迁移到该账号空间（推广到任何空的空间，见 `remove-local-space`）
