## Why
AnyPath 目前只能连接用户自建的 `cmd/server`，官方构建打开后进入本地空间，没有官方服务可用。用户希望提供官方空间：任何人用邮箱注册，一个账号对应一个独立空间，客户端登录后才能使用。

## What Changes
- 新增用户协议与隐私政策（`docs/legal/`），发布到 `https://anypath.org/terms` 与 `https://anypath.org/privacy`，注册时必须勾选同意。
- 新增官方账号服务：开放注册，邮箱验证码完成注册并设置密码，邮箱加密码登录，验证码重置密码，用户可注销账号。
- 官方服务只用一个域名`https://space.anypath.org`。服务端按登录会话找到账号，再进入该账号的空间，不按域名区分。
- 每个账号的看板记录、AI 写入密钥、设备配对和设备通道相互隔离。官方模式不接受静态设备密钥，也不回退到共享的本地代理。
- 官方客户端启动时先显示登录和注册页面，不再提供免登录的本地空间。登录后的使用方式与连接远程空间相同。
- 一个客户端同时只登录一个账号。退出或切换账号时清除本机该账号的插件配置、凭据和缓存。
- 自建服务器入口移到登录页的“使用自建服务器”。已保存的自建空间、邀请链接和配对流程保持不变。
- 现有 `WORKSPACES_FILE` 和单空间部署方式继续可用。账号服务通过独立配置启用。

## 范围外
- 第三方登录、手机号注册、付费、存储配额和团队共享。
- 一个空间同时连接多台设备。现有“每个空间一台设备”的限制不变。
- 在服务端统一下发或同步插件配置。
- 生产部署、DNS、证书和 Cloudflare 发信开通。上线需用户开通 Workers Paid 并授权。

## Capabilities
### New Capabilities
- `official-accounts`：官方账号注册、登录、会话、账号空间隔离，以及客户端必须登录的入口。

### Modified Capabilities
- 无。`auth` 规范描述的单管理员模式保持原样，账号模式另立能力。

## Impact
- 服务端 `cmd/server`：新增账号模式（账号库、验证码、发信、会话表、按会话路由、按账号建立设备通道），新增注册、登录、重置、注销、AI 写入密钥接口。
- 客户端 `web/src`：新增登录和注册页面，调整启动流程和空间管理入口，退出时清理账号数据。
- Tauri 原生端：官方构建关闭免登录本地入口。
- 文档：`docs/legal/terms.md`、`docs/legal/privacy.md`、`docs/platform.md`、`README.md` 部署说明，新增 `docs/decisions/0008-official-accounts.md`。
- 配置：新增 `ACCOUNTS_DATABASE`、`SMTP_HOST`、`SMTP_PORT`、`SMTP_USERNAME`、`SMTP_PASSWORD`/`SMTP_PASSWORD_FILE`、`MAIL_FROM`、`CLIENT_IP_HEADER`。真实取值只放在服务器环境文件中。
